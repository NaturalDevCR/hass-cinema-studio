"""Shared cached entity lifecycle and Cinema Studio device metadata."""

from __future__ import annotations

from homeassistant.core import callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.update_coordinator import BaseCoordinatorEntity

from . import CinemaStudioConfigEntry
from .const import DOMAIN
from .coordinator import CinemaStudioCoordinator


@callback
def async_get_studio_device(registry: dr.DeviceRegistry, entry_id: str) -> dr.DeviceEntry | None:
    """Return this entry's Cinema Studio device.

    Scoped to the config entry because device identifiers are no longer unique
    across entries; ``async_get_device`` is deprecated (removed in 2027.8) and
    its replacements don't exist on the oldest Home Assistant we support.
    """
    identifier = (DOMAIN, entry_id)
    return next(
        (
            device
            for device in dr.async_entries_for_config_entry(registry, entry_id)
            if identifier in device.identifiers
        ),
        None,
    )


class CinemaStudioEntity(BaseCoordinatorEntity[CinemaStudioCoordinator]):
    """Expose cached data, including while Studio is disconnected."""

    _attr_has_entity_name = True

    def __init__(self, entry: CinemaStudioConfigEntry, suffix: str) -> None:
        super().__init__(entry.runtime_data.coordinator)
        self.entry = entry
        self.manager = entry.runtime_data.manager
        self._attr_unique_id = f"{entry.entry_id}_{suffix}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name="Cinema Studio",
            entry_type=DeviceEntryType.SERVICE,
            sw_version=self.coordinator.data.app_version,
        )

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self._update_state()
        self.async_on_remove(self.manager.async_add_listener(self.async_refresh_state))

    @callback
    def _handle_coordinator_update(self) -> None:
        """Refresh the shared device version as well as entity state."""
        registry = dr.async_get(self.hass)
        device = async_get_studio_device(registry, self.entry.entry_id)
        version = self.coordinator.data.app_version
        if device is not None and device.sw_version != version:
            registry.async_update_device(device.id, sw_version=version)
        self.async_refresh_state()

    @callback
    def async_refresh_state(self) -> None:
        """Refresh HA attribute caches before writing a new state."""
        self._update_state()
        self.async_write_ha_state()

    @callback
    def _update_state(self) -> None:
        """Populate platform-specific state attributes from the runtime."""
        raise NotImplementedError

    async def async_update(self) -> None:
        if self.enabled:
            await self.coordinator.async_request_refresh()
