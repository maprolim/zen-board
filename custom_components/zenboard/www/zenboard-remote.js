// Pure parts of the TV block's power button and remote (the tab draws them; Home Assistant's samsungtv does the work).

/** The remote buttons: id, label (a UI text, translated by the tab), glyph, and the key of `remote.send_command`.
 *  Volume and mute go through the media_player instead (see commandFor). */
export const BUTTONS = [
  { id: "vol_up", label: "Volume up", glyph: "🔊+" },
  { id: "vol_down", label: "Volume down", glyph: "🔉−" },
  { id: "mute", label: "Mute", glyph: "🔇" },
  { id: "ch_up", label: "Channel up", glyph: "CH+", key: "KEY_CHUP" },
  { id: "ch_down", label: "Channel down", glyph: "CH−", key: "KEY_CHDOWN" },
  { id: "up", label: "Up", glyph: "▲", key: "KEY_UP" },
  { id: "left", label: "Left", glyph: "◀", key: "KEY_LEFT" },
  { id: "ok", label: "OK", glyph: "OK", key: "KEY_ENTER" },
  { id: "right", label: "Right", glyph: "▶", key: "KEY_RIGHT" },
  { id: "down", label: "Down", glyph: "▼", key: "KEY_DOWN" },
  { id: "back", label: "Back", glyph: "↩", key: "KEY_RETURN" },
  { id: "home", label: "Home", glyph: "⌂", key: "KEY_HOME" },
];

/** On is anything but off: a TV that HA cannot reach (standby on Wi-Fi) counts as off, and can be woken. */
export const isOn = (state) => !!state && !["off", "unavailable", "unknown"].includes(state);

/** The TV's samsungtv entities: its media_player and the remote of the same device (null when not found).
 *  With one samsungtv TV in HA that is it; with several, the one named like the Zen Board TV. */
export function findTv(tvName, entities, states) {
  const players = Object.values(entities || {}).filter((e) => e.platform === "samsungtv" && e.entity_id.startsWith("media_player."));
  const name = (e) => String(states?.[e.entity_id]?.attributes?.friendly_name || e.name || "").trim().toLowerCase();
  const player = players.length === 1 ? players[0] : players.find((e) => name(e) === String(tvName).trim().toLowerCase());
  if (!player) return null;
  const remote = Object.values(entities).find((e) => e.platform === "samsungtv" && e.device_id === player.device_id
    && e.entity_id.startsWith("remote."));
  return { player: player.entity_id, remote: remote?.entity_id || null };
}

/** [domain, service, data] of a button; power is the same call the doorbell uses to wake the TV (it sends Wake-on-LAN). */
export function commandFor(id, tv, on, muted) {
  if (id === "power") return ["media_player", on ? "turn_off" : "turn_on", { entity_id: tv.player }];
  if (id === "vol_up" || id === "vol_down") return ["media_player", `volume_${id.slice(4)}`, { entity_id: tv.player }];
  if (id === "mute") return ["media_player", "volume_mute", { entity_id: tv.player, is_volume_muted: !muted }];
  const key = BUTTONS.find((b) => b.id === id)?.key;
  return key && tv.remote ? ["remote", "send_command", { entity_id: tv.remote, command: key }] : null;
}
