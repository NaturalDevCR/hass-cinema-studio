"""HassCast screens (Google TV through Home Assistant): discovery, options and confirmation.

A screen is a ``media_player`` of the ``hasscast`` integration. HassCast reads the file from
/media itself, and answers ``play_media`` after at most ten seconds: a longer preparation goes on
in the background while the screen is ``buffering``.
"""

from __future__ import annotations

import asyncio
import logging
import os
import uuid
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, cast

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from .supervisor import SupervisorClient, SupervisorError

_LOGGER = logging.getLogger(__name__)

# Above the 32 seconds that the HassCast integration itself waits for its app.
CALL_TIMEOUT = 45.0
POLL_INTERVAL = 2.0
# How long a screen may show something else before the check gives up. Buffering renews it.
START_TIMEOUT = 30.0
# Converting a long 4K clip is slow, but a check must end at some point.
PREPARE_TIMEOUT = 2 * 3600.0
MAX_CHECKS = 20
# HassCast refuses longer titles.
_TITLE_LIMIT = 100

# The registry decides which players are HassCast screens, because users rename entities. 512 is
# MediaPlayerEntityFeature.PLAY_MEDIA, which HassCast has since its integration 0.6.0.
SCREENS_TEMPLATE = """
{%- set ns = namespace(found=[]) -%}
{%- for player in states.media_player -%}
{%- set entry = config_entry_id(player.entity_id) -%}
{%- if entry and config_entry_attr(entry, 'domain') == 'hasscast'
  and player.attributes.get('supported_features', 0) | int(0) | bitwise_and(512) -%}
{%- set ns.found = ns.found + [{'entity_id': player.entity_id, 'name': player.name}] -%}
{%- endif -%}
{%- endfor -%}
{{ ns.found | to_json }}
""".strip()

type PlaybackStatus = Literal["starting", "preparing", "playing", "unconfirmed"]


class Screen(BaseModel):
    entity_id: str
    name: str


class PlayOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    loop: bool = False
    sound: bool = True
    duration: int | None = Field(default=None, ge=5, le=86400)


_SCREENS = TypeAdapter(list[Screen])


async def find_screens(supervisor: SupervisorClient) -> list[Screen]:
    """Every HassCast screen that accepts ``play_media``, by name."""
    rendered = await supervisor.render_template(SCREENS_TEMPLATE)
    try:
        screens = _SCREENS.validate_json(rendered)
    except ValidationError as exc:
        raise SupervisorError("Home Assistant did not return the HassCast screens") from exc
    return sorted(screens, key=lambda screen: screen.name.casefold())


def play_extra(title: str, options: PlayOptions) -> dict[str, Any]:
    """The ``extra`` of ``media_player.play_media`` for a HassCast screen."""
    extra = options.model_dump(exclude_none=True)
    if name := title.strip()[:_TITLE_LIMIT].strip():
        extra["title"] = name
    return extra


@dataclass
class _Check:
    status: PlaybackStatus
    task: asyncio.Task[None] | None = None


class PlaybackChecks:
    """Follows what was sent to a screen until it plays; remembers the latest checks only."""

    def __init__(self) -> None:
        self._checks: OrderedDict[str, _Check] = OrderedDict()

    def start(
        self,
        supervisor: SupervisorClient,
        entity_id: str,
        media_content_id: str,
        copy: Path | None = None,
    ) -> str:
        """Check in the background; ``copy`` is a temporary file to keep until it plays."""
        while len(self._checks) >= MAX_CHECKS:
            _, oldest = self._checks.popitem(last=False)
            if oldest.task is not None:
                oldest.task.cancel()
        playback_id = uuid.uuid4().hex
        check = self._checks[playback_id] = _Check("starting")
        check.task = asyncio.create_task(
            self._follow(check, supervisor, entity_id, media_content_id, copy),
            name=f"cinema-studio-playback-{playback_id}",
        )
        return playback_id

    def status(self, playback_id: str) -> PlaybackStatus | None:
        check = self._checks.get(playback_id)
        return check.status if check is not None else None

    async def close(self) -> None:
        tasks = [check.task for check in self._checks.values() if check.task is not None]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def _follow(
        self,
        check: _Check,
        supervisor: SupervisorClient,
        entity_id: str,
        media_content_id: str,
        copy: Path | None,
    ) -> None:
        loop = asyncio.get_running_loop()
        limit = loop.time() + PREPARE_TIMEOUT
        deadline = loop.time() + START_TIMEOUT
        while loop.time() < min(deadline, limit):
            if copy is not None:
                _keep(copy)
            try:
                state = await supervisor.entity_state(entity_id)
            except SupervisorError as exc:
                _LOGGER.debug("Could not read %s: %s", entity_id, exc)
            else:
                # While it prepares, a screen still reports the content that it showed before.
                if state.get("state") == "buffering":
                    check.status = "preparing"
                    deadline = loop.time() + START_TIMEOUT
                elif state.get("state") == "playing" and _content(state) == media_content_id:
                    check.status = "playing"
                    return
            await asyncio.sleep(POLL_INTERVAL)
        check.status = "unconfirmed"
        _LOGGER.warning("%s did not confirm the playback of %s", entity_id, media_content_id)


def _content(state: dict[str, Any]) -> object:
    attributes: object = state.get("attributes")
    if not isinstance(attributes, dict):
        return None
    return cast("dict[str, object]", attributes).get("media_content_id")


def _keep(copy: Path) -> None:
    """Restart the age of a test copy, so housekeeping does not delete it while it is needed."""
    try:
        os.utime(copy)
    except OSError as exc:
        _LOGGER.warning("Could not keep the test copy %s: %s", copy, exc)
