"""One Zen Board per HA: no options, the panel does the rest."""

from homeassistant.config_entries import ConfigFlow


class ZenBoardFlow(ConfigFlow, domain="zenboard"):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        return self.async_create_entry(title="Zen Board", data={})
