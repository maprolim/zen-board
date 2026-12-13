// Compatibility rules: card config + TV profile -> list of warnings (empty = ok).
// shortcut: only card type and live-video count, add per-card needs when the core declares them.

const isLiveVideo = (c) =>
  (c.type === "picture-entity" || c.type === "picture-glance") &&
  c.camera_view === "live";

export function checkView(viewConfig, profile) {
  const out = []; // { section, card, reason }
  let live = 0;
  (viewConfig.sections || []).forEach((sec, s) => {
    (sec.cards || []).forEach((card, c) => {
      const type = card.type || "";
      if (type.startsWith("custom:") || !profile.cards.includes(type)) {
        out.push({ section: s, card: c, reason: `a TV não desenha o card "${type}"` });
      } else if (isLiveVideo(card) && ++live > profile.max_live_video) {
        out.push({
          section: s,
          card: c,
          reason: `vídeo ao vivo além do limite da TV (${profile.max_live_video})`,
        });
      }
    });
  });
  return out;
}
