"""HassCast screens: discovery, play options and playback confirmation."""

from __future__ import annotations

import asyncio
import json
import os
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from cinema_studio import hasscast
from cinema_studio.hasscast import PlaybackChecks, PlayOptions, Screen, find_screens, play_extra
from cinema_studio.supervisor import SupervisorError

pytestmark = pytest.mark.studio

SCREEN = "media_player.lobby"
MEDIA = "media-source://media_source/local/cinema-studio/renders/c1/c1-r1.mp4"
OTHER = "media-source://media_source/local/promos/summer.mp4"


class FakeCore:
    """Answers templates and plays back a list of entity states; the last one repeats."""

    available = True

    def __init__(self, *states: dict[str, Any] | SupervisorError, rendered: str = "[]") -> None:
        self.states = list(states)
        self.rendered = rendered
        self.reads = 0

    async def render_template(self, template: str) -> str:
        return self.rendered

    async def entity_state(self, entity_id: str) -> dict[str, Any]:
        assert entity_id == SCREEN
        self.reads += 1
        state = self.states.pop(0) if len(self.states) > 1 else self.states[0]
        if isinstance(state, SupervisorError):
            raise state
        return state


def state(name: str, content: str | None = None) -> dict[str, Any]:
    return {"state": name, "attributes": {"media_content_id": content} if content else {}}


@pytest.fixture
async def checks(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[PlaybackChecks]:
    monkeypatch.setattr(hasscast, "POLL_INTERVAL", 0.005)
    monkeypatch.setattr(hasscast, "START_TIMEOUT", 0.05)
    monkeypatch.setattr(hasscast, "PREPARE_TIMEOUT", 5.0)
    running = PlaybackChecks()
    yield running
    await running.close()


async def finish(checks: PlaybackChecks, playback_id: str) -> str:
    async with asyncio.timeout(3):
        while (status := checks.status(playback_id)) in ("starting", "preparing"):
            await asyncio.sleep(0.002)
    assert status is not None
    return status


# --- discovery -------------------------------------------------------------------------------


async def test_find_screens_sorts_by_name():
    rows = [{"entity_id": "media_player.b", "name": "pool"}, {"entity_id": SCREEN, "name": "Lobby"}]
    found = await find_screens(FakeCore(rendered=json.dumps(rows)))  # type: ignore[arg-type]
    assert found == [
        Screen(entity_id=SCREEN, name="Lobby"),
        Screen(entity_id="media_player.b", name="pool"),
    ]


@pytest.mark.parametrize("rendered", ["", "oops", "{}", '[{"name": "x"}]'])
async def test_find_screens_rejects_unexpected_answers(rendered: str):
    with pytest.raises(SupervisorError, match="HassCast"):
        await find_screens(FakeCore(rendered=rendered))  # type: ignore[arg-type]


# --- options ---------------------------------------------------------------------------------


def test_play_extra_carries_the_options_and_the_title():
    assert play_extra("Movie", PlayOptions()) == {"title": "Movie", "loop": False, "sound": True}
    options = PlayOptions(loop=True, sound=False, duration=600)
    assert play_extra("Movie", options) == {
        "title": "Movie",
        "loop": True,
        "sound": False,
        "duration": 600,
    }


def test_play_extra_respects_the_hasscast_title_limit():
    assert play_extra("x" * 140, PlayOptions())["title"] == "x" * 100
    assert "title" not in play_extra("   ", PlayOptions())


@pytest.mark.parametrize("duration", [4, 86401, 7.5])
def test_duration_limits(duration: float):
    with pytest.raises(ValidationError):
        PlayOptions.model_validate({"duration": duration})


# --- confirmation ----------------------------------------------------------------------------


async def test_playing_this_content_confirms(checks: PlaybackChecks):
    core = FakeCore(state("playing", MEDIA))
    assert await finish(checks, checks.start(core, SCREEN, MEDIA)) == "playing"  # type: ignore[arg-type]


async def test_buffering_is_valid_and_extends_the_wait(checks: PlaybackChecks):
    # HassCast still reports the previous content while it prepares the new one. 40 reads at
    # 5 ms outlast the 50 ms start timeout several times over.
    core = FakeCore(*[state("buffering", OTHER)] * 40, state("playing", MEDIA))
    playback = checks.start(core, SCREEN, MEDIA)  # type: ignore[arg-type]
    async with asyncio.timeout(3):
        while checks.status(playback) != "preparing":
            await asyncio.sleep(0.002)
    assert await finish(checks, playback) == "playing"
    assert core.reads == 41


async def test_buffering_has_an_overall_limit(
    checks: PlaybackChecks, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(hasscast, "PREPARE_TIMEOUT", 0.1)
    core = FakeCore(state("buffering"))
    assert await finish(checks, checks.start(core, SCREEN, MEDIA)) == "unconfirmed"  # type: ignore[arg-type]


@pytest.mark.parametrize("shown", [state("playing", OTHER), state("idle"), state("unavailable")])
async def test_anything_else_is_not_a_confirmation(checks: PlaybackChecks, shown: dict[str, Any]):
    core = FakeCore(shown)
    assert await finish(checks, checks.start(core, SCREEN, MEDIA)) == "unconfirmed"  # type: ignore[arg-type]


async def test_a_failed_read_is_retried(checks: PlaybackChecks):
    core = FakeCore(SupervisorError("restarting"), state("playing", MEDIA))
    assert await finish(checks, checks.start(core, SCREEN, MEDIA)) == "playing"  # type: ignore[arg-type]


async def test_the_copy_stays_fresh_until_playback_is_confirmed(
    checks: PlaybackChecks, tmp_path: Path
):
    copy = tmp_path / "copy.mp4"
    copy.write_bytes(b"x")
    os.utime(copy, (1, 1))
    core = FakeCore(*[state("buffering")] * 5, state("playing", MEDIA))
    await finish(checks, checks.start(core, SCREEN, MEDIA, copy))  # type: ignore[arg-type]
    # Housekeeping removes copies an hour after this moment.
    assert time.time() - copy.stat().st_mtime < 60


async def test_a_missing_copy_does_not_stop_the_check(checks: PlaybackChecks, tmp_path: Path):
    core = FakeCore(state("playing", MEDIA))
    playback = checks.start(core, SCREEN, MEDIA, tmp_path / "gone.mp4")  # type: ignore[arg-type]
    assert await finish(checks, playback) == "playing"


async def test_old_checks_are_forgotten_and_close_stops_the_rest(checks: PlaybackChecks):
    core = FakeCore(state("buffering"))
    first = checks.start(core, SCREEN, MEDIA)  # type: ignore[arg-type]
    for _ in range(hasscast.MAX_CHECKS):
        last = checks.start(core, SCREEN, MEDIA)  # type: ignore[arg-type]
    assert checks.status(first) is None and checks.status(last) == "starting"
    await checks.close()
    reads = core.reads
    await asyncio.sleep(0.02)
    assert core.reads == reads
