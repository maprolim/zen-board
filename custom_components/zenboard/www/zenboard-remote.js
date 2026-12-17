// Pure parts of the TV block's remote (the tab draws them; the integration sends the keys to the TV).

const PLAY_PAUSE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M3,5V19L11,12M13,19H16V5H13M18,19H21V5H18"/></svg>'; // mdi play-pause
/** The keypad, in the order it is drawn: 1-9, then 0 alone. */
export const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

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
  { id: "play_pause", label: "Play / pause", glyph: PLAY_PAUSE, key: "KEY_PLAY_BACK" },
  { id: "guide", label: "Guide", glyph: "guide", key: "KEY_GUIDE" },
  ...DIGITS.map((d) => ({ id: `num_${d}`, label: `Number ${d}`, glyph: String(d), key: `KEY_${d}` })),
];

/** The app buttons under the keypad, in the order drawn: id (the integration's `button.<tv>_app_<id>`, button.py APPS), what the button
 * shows, and its name (a UI text). The last one opens the TV's own Apps screen. */
export const APPS = [
  { id: "zenboard", short: "Zen Board", label: "Zen Board" },
  { id: "netflix", short: "Netflix", label: "Netflix" },
  { id: "prime_video", short: "Prime Video", label: "Prime Video" },
  { id: "hbo_max", short: "HBO Max", label: "HBO Max" },
  { id: "disney_plus", short: "Disney+", label: "Disney+" },
  { id: "apple_tv", short: "Apple TV", label: "Apple TV" },
  { id: "youtube", short: "YouTube", label: "YouTube" },
  { id: "apps", short: "…", label: "TV apps" },
];

/** The Media Control tab's buttons, in the order drawn (rows of three): id, the `media_player` service, extra service data, label
 * (a UI text) and the mdi icon. Same keys as the Remote tab, as the entity's services, so it is what Assist and automations get. */
export const MEDIA = [
  { id: "prev", service: "media_previous_track", label: "Previous channel", icon: "skip-previous" },
  { id: "play", service: "media_play_pause", label: "Play / pause", icon: "play-pause" },
  { id: "next", service: "media_next_track", label: "Next channel", icon: "skip-next" },
  { id: "mute", service: "volume_mute", data: { is_volume_muted: true }, label: "Mute", icon: "volume-high" },
  { id: "vol_down", service: "volume_down", label: "Volume down", icon: "volume-minus" },
  { id: "vol_up", service: "volume_up", label: "Volume up", icon: "volume-plus" },
  { id: "stop", service: "media_stop", label: "Stop", icon: "stop" },
];

/** The tabs of a TV block (labels are UI texts, translated by the panel). */
export const TABS = [
  { id: "settings", label: "Settings" },
  { id: "remote", label: "Remote" },
  { id: "media", label: "Media Control" },
  { id: "calls", label: "Dashboard Calls" },
];

/** The `remote.send_command` example shown in the Remote tab's "Use in automations" footer. */
export const sendCommandYaml = (entity) =>
  `action: remote.send_command\ntarget:\n  entity_id: ${entity}\ndata:\n  command: [KEY_HOME, KEY_RIGHT, KEY_ENTER]`;

/** Copies text; true only when it really was copied. The panel often runs on plain http (by IP), where `navigator.clipboard` is missing:
 * so a selected textarea comes first (synchronous, inside the click) and the API is only the fallback. */
export function copyText(text) {
  const area = document.createElement("textarea");
  area.value = text;
  area.style.cssText = "position:fixed;opacity:0";
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* try the API */ }
  area.remove();
  if (!ok && window.isSecureContext && navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => {});
    ok = true;
  }
  return ok;
}
