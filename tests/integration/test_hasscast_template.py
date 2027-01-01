"""The App's HassCast lookup, rendered by a real Home Assistant core."""

import json

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.template import Template
from pytest_homeassistant_custom_component.common import MockConfigEntry

from cinema_studio.hasscast import SCREENS_TEMPLATE

PLAY_MEDIA = 512


async def test_screens_are_found_by_integration_and_not_by_entity_id(hass: HomeAssistant) -> None:
    entities = er.async_get(hass)

    def add(domain: str, object_id: str, features: int, name: str, kind: str = "media_player"):
        entry = MockConfigEntry(domain=domain, title=f"{domain} hub")
        entry.add_to_hass(hass)
        entity = entities.async_get_or_create(
            kind, domain, object_id, suggested_object_id=object_id, config_entry=entry
        )
        hass.states.async_set(
            entity.entity_id, "idle", {"supported_features": features, "friendly_name": name}
        )

    add("hasscast", "renamed_lobby", PLAY_MEDIA | 1, 'Lobby "TV"')
    add("hasscast", "before_play_media", 20529, "Old version")
    add("hasscast", "playlist", PLAY_MEDIA, "Not a player", kind="select")
    add("cast", "hasscast_impostor", PLAY_MEDIA, "Another integration")
    hass.states.async_set("media_player.hasscast_yaml", "idle", {"supported_features": PLAY_MEDIA})

    rendered = Template(SCREENS_TEMPLATE, hass).async_render(parse_result=False)
    assert json.loads(rendered) == [
        {"entity_id": "media_player.renamed_lobby", "name": 'Lobby "TV"'}
    ]


async def test_no_screens_is_an_empty_list(hass: HomeAssistant) -> None:
    assert json.loads(Template(SCREENS_TEMPLATE, hass).async_render(parse_result=False)) == []
