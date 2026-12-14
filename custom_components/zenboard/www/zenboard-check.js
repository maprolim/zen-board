// Compatibility rules: card config + TV profile -> list of warnings (empty = ok).
// shortcut: only card/badge/header types and live-video count, add per-card needs when the core declares them.
import { t } from "./zenboard-i18n.js?v=0.3.0";

const isLiveVideo = (c) =>
  (c.type === "picture-entity" || c.type === "picture-glance") &&
  c.camera_view === "live";

export function checkView(viewConfig, profile) {
  const out = []; // { section, card, reason }
  let live = 0;
  (viewConfig.sections || []).forEach((sec, s) => {
    (sec.cards || []).forEach((card, c) => {
      const type = card.type || "";
      if (!profile.cards.includes(type)) {
        out.push({ section: s, card: c, reason: t('the TV does not draw the "{type}" card', { type }) });
      } else if (isLiveVideo(card) && ++live > profile.max_live_video) {
        out.push({
          section: s,
          card: c,
          reason: t("live video beyond the TV's limit ({max})", { max: profile.max_live_video }),
        });
      }
    });
  });
  out.push(...checkViewParts(viewConfig, profile));
  return out;
}

// The view's top area and the rest of what sits outside the sections. Items have `where` instead of section/card.
// A profile without `badges`/`header` (an app from before they were drawn) draws none of them.
function checkViewParts(view, profile) {
  const out = [];
  (view.badges || []).forEach((b, i) => {
    const type = (typeof b === "string" ? "entity" : b?.type) || "entity";
    if (!(profile.badges || []).includes(type)) {
      out.push({ where: t("badge {n}", { n: i + 1 }), reason: t('the TV does not draw the "{type}" badge', { type }) });
    }
  });
  const header = view.header?.card?.type;
  if (header && !(profile.header || []).includes(header)) {
    out.push({ where: t("header"), reason: t('the TV does not draw the "{type}" header card', { type: header }) });
  }
  if (view.footer) out.push({ where: t("footer"), reason: t("the TV does not draw the view footer") });
  if (view.background) out.push({ where: t("background"), reason: t("the TV does not draw the view background") });
  return out;
}

// One line per warning, for the tab and the TV view.
export const describe = (w) => w.where
  ? t("view {where}: {reason}", w)
  : t("section {section}, card {card}: {reason}", { section: w.section + 1, card: w.card + 1, reason: w.reason });

export const TV_VIEW = "custom:zenboard-tv-view";

// Indexes of sections views that lost the TV view type (e.g. changed in HA's view settings dialog, which lists no
// custom types): those that carry `zenboard.tv`, or, with no TV view left, the first one, which the TV falls back to.
export function lostViews(config) {
  const views = config.views || [];
  const lost = views.flatMap((v, i) => (v.sections && v.type !== TV_VIEW && v.zenboard?.tv ? [i] : []));
  if (lost.length || views.some((v) => v.type === TV_VIEW)) return lost;
  const i = views.findIndex((v) => v.sections);
  return i < 0 ? [] : [i];
}

// Same config with the lost views typed as TV views again; sections, cards, badges and header stay as they are.
export function restoreViews(config, tvId) {
  const lost = lostViews(config);
  return { ...config, views: (config.views || []).map((v, i) => (lost.includes(i)
    ? { ...v, type: TV_VIEW, zenboard: { ...v.zenboard, tv: v.zenboard?.tv || tvId } } : v)) };
}

// Why a source view cannot be copied to the TV, or "" if it can.
export function cannotCopy(view) {
  if (view.strategy) return t("it is generated automatically and has no stored cards");
  if (!view.sections) return t('it is a "{type}" view: only sections views map to the TV grid', { type: view.type || "masonry" });
  return "";
}

// TV dashboard config with its TV view's content replaced by the source view's sections, badges, header and columns.
export function copyIntoTv(config, source, tvId) {
  const views = config.views || [];
  let i = views.findIndex((v) => v.type === TV_VIEW);
  if (i < 0) i = lostViews(config)[0] ?? 0;
  const { sections, badges, header, max_columns, ...keep } = views[i] || { title: "TV", path: "tv" };
  const copy = JSON.parse(JSON.stringify({ sections: source.sections, badges: source.badges, header: source.header,
    max_columns: source.max_columns })); // drops the keys the source does not have
  const view = { ...keep, type: TV_VIEW, zenboard: { ...keep.zenboard, tv: tvId }, ...copy };
  return { ...config, views: Object.assign([...views], { [i]: view }) };
}
