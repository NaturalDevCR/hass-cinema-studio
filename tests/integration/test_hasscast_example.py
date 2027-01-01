"""The HassCast script of docs/automations.md, run by a real Home Assistant core."""

import asyncio
import re
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed

SCREENS = ["media_player.reception", "media_player.bar"]
CLIP = {
    "clip_id": "c1",
    "title": "T" * 120,
    "media_content_id": "media-source://media_source/local/cinema-studio/renders/c1/c1-r1.mp4",
    "media_content_type": "video",
    "duration": 20.0,
}


def example() -> dict[str, Any]:
    text = (Path(__file__).parents[2] / "docs/automations.md").read_text(encoding="utf-8")
    blocks = [b for b in re.findall(r"```yaml\n(.*?)```", text, re.S) if "cinema_on_hasscast" in b]
    assert len(blocks) == 1
    return yaml.safe_load(blocks[0])


async def settle() -> None:
    """Let the script advance; ``async_block_till_done`` would wait for its whole run."""
    for _ in range(50):
        await asyncio.sleep(0)


@pytest.fixture
async def played(hass: HomeAssistant) -> list[ServiceCall]:
    calls: list[ServiceCall] = []

    async def select(_: ServiceCall) -> dict[str, Any]:
        return CLIP

    async def play(call: ServiceCall) -> None:
        calls.append(call)
        show(hass, "buffering", "media-source://media_source/local/previous.mp4")

    hass.services.async_register(
        "cinema_studio", "select_next_clip", select, supports_response=SupportsResponse.OPTIONAL
    )
    hass.services.async_register("media_player", "play_media", play)
    config = example()
    config["script"]["cinema_on_hasscast"]["variables"]["screens"] = SCREENS
    assert await async_setup_component(hass, "script", config)
    await hass.services.async_call("script", "turn_on", {"entity_id": "script.cinema_on_hasscast"})
    await settle()
    return calls


def show(hass: HomeAssistant, state: str, content: str, screens: list[str] = SCREENS) -> None:
    for screen in screens:
        hass.states.async_set(screen, state, {"media_content_id": content})


def running(hass: HomeAssistant) -> bool:
    state = hass.states.get("script.cinema_on_hasscast")
    assert state is not None
    return state.state == "on"


async def later(hass: HomeAssistant, seconds: float) -> None:
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=seconds))
    await settle()


async def test_waits_for_the_conversion_and_then_for_the_clip(
    hass: HomeAssistant, played: list[ServiceCall]
) -> None:
    assert len(played) == 1  # one action, so the screens start together
    data = played[0].data
    assert data["entity_id"] == SCREENS
    assert data["media"] == {
        "media_content_id": CLIP["media_content_id"],
        "media_content_type": "video",
    }
    assert data["extra"] == {"title": "T" * 100, "loop": False, "sound": True}
    await later(hass, 1800)
    assert running(hass)  # still buffering after half an hour
    show(hass, "playing", CLIP["media_content_id"])
    await settle()
    await later(hass, 16)
    assert running(hass)  # confirmed: this is the delay, not the 15 second timeout
    await later(hass, 21)
    assert not running(hass)


async def test_a_numeric_title_stays_text(
    hass: HomeAssistant, played: list[ServiceCall], monkeypatch: pytest.MonkeyPatch
) -> None:
    await hass.services.async_call("script", "turn_off", {"entity_id": "script.cinema_on_hasscast"})
    await settle()
    monkeypatch.setitem(CLIP, "title", "1917")
    await hass.services.async_call("script", "turn_on", {"entity_id": "script.cinema_on_hasscast"})
    await settle()
    assert played[1].data["extra"]["title"] == "1917"
    await hass.services.async_call("script", "turn_off", {"entity_id": "script.cinema_on_hasscast"})


async def test_stops_when_a_screen_shows_something_else(
    hass: HomeAssistant, played: list[ServiceCall]
) -> None:
    show(hass, "playing", CLIP["media_content_id"], SCREENS[:1])
    show(hass, "playing", "media-source://media_source/local/other.mp4", SCREENS[1:])
    await settle()
    assert running(hass)
    await later(hass, 16)
    assert not running(hass)
