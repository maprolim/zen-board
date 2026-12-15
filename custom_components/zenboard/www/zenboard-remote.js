// Pure parts of the TV block's remote (the tab draws them; the integration sends the keys to the TV).

/** The remote buttons: id, label (a UI text, translated by the tab), glyph, and the Samsung remote key (`zenboard/key`). */
export const BUTTONS = [
  { id: "vol_up", label: "Volume up", glyph: "+", key: "KEY_VOLUP" },
  { id: "vol_down", label: "Volume down", glyph: "−", key: "KEY_VOLDOWN" },
  { id: "mute", label: "Mute", glyph: "🔇", key: "KEY_MUTE" },
  { id: "ch_up", label: "Channel up", glyph: "+", key: "KEY_CHUP" },
  { id: "ch_down", label: "Channel down", glyph: "−", key: "KEY_CHDOWN" },
  { id: "up", label: "Up", glyph: "▲", key: "KEY_UP" },
  { id: "left", label: "Left", glyph: "◀", key: "KEY_LEFT" },
  { id: "ok", label: "OK", glyph: "OK", key: "KEY_ENTER" },
  { id: "right", label: "Right", glyph: "▶", key: "KEY_RIGHT" },
  { id: "down", label: "Down", glyph: "▼", key: "KEY_DOWN" },
  { id: "back", label: "Back", glyph: "↩", key: "KEY_RETURN" },
  { id: "home", label: "Home", glyph: "⌂", key: "KEY_HOME" },
];

/** The tabs of a TV block (labels are UI texts, translated by the panel). */
export const TABS = [
  { id: "settings", label: "Settings" },
  { id: "remote", label: "Remote" },
  { id: "doorbell", label: "Doorbell" },
];
