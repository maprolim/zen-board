// Layout rules of the HA `sections` view, so the TV places cards where the native editor shows them.
// Values from the HA frontend (hui-sections-view / hui-grid-section).

export const SECTION = {
  minWidth: 320, // --column-min-width
  maxWidth: 500, // --column-max-width
  columnGap: 32, // --column-gap between sections
  rowGap: 24, // --row-gap between sections (8 before HA 2026)
  gridGap: 8, // --grid-gap between cards
  rowHeight: 56, // --grid-row-height
  cardColumns: 12, // card grid columns per section column
};

/** How many section columns fit in `width` px, as HA computes it. */
export function columnCount(width: number, maxColumns = 4): number {
  const fit = Math.floor((width + SECTION.columnGap) / (SECTION.minWidth + SECTION.columnGap));
  return Math.max(1, Math.min(maxColumns, fit));
}

/**
 * Widest a section column may get. HA caps it at `maxWidth`, which on a TV leaves empty bands on the sides.
 * With "fill width" (the TV profile's `fill_width`, on by default) the columns share the whole usable width.
 * The editor frame (`zenboard-tv-view.js`) applies the same rule through `--ha-view-sections-column-max-width`.
 */
export function columnMaxWidth(width: number, fillWidth = true): number {
  return fillWidth ? width : SECTION.maxWidth;
}

/** Max width of the sections grid in a box `width` px wide (HA's `.wrapper` max-width). */
export function gridMaxWidth(width: number, columns: number, fillWidth = true): number {
  return Math.min(width, columns * columnMaxWidth(width, fillWidth) + (columns - 1) * SECTION.columnGap);
}

export interface CardSize {
  columns: number; // out of 12 per section column
  rows: number | "auto";
}
type Default = { columns: number | "full"; rows: number | "auto" };

// Default sizes of the cards the TV draws (getGridOptions of each card in HA).
const DEFAULTS: Record<string, Default> = {
  tile: { columns: 6, rows: 1 },
  button: { columns: 6, rows: 2 },
  heading: { columns: "full", rows: "auto" },
  entities: { columns: 12, rows: "auto" },
};

/** Size of a card inside a section with `sectionColumns` card columns (12 × column_span). */
export function cardSize(card: any, sectionColumns: number): CardSize {
  const def = DEFAULTS[card.type] || { columns: 12, rows: "auto" };
  const g = card.grid_options || {};
  const old = card.layout_options || {}; // before HA 2024.11: grid_columns out of 4
  let columns: any = g.columns ?? (old.grid_columns != null ? old.grid_columns * 3 : def.columns);
  if (columns === "full" || typeof columns !== "number") columns = sectionColumns;
  let rows: any = g.rows ?? old.grid_rows ?? def.rows;
  if (card.type === "tile" && g.rows == null && card.vertical) rows = 2;
  if (typeof rows !== "number") rows = "auto";
  return { columns: Math.max(1, Math.min(sectionColumns, columns)), rows };
}

/** Pixel height of a card that spans `rows` grid rows. */
export function rowsHeight(rows: number): number {
  return rows * SECTION.rowHeight + (rows - 1) * SECTION.gridGap;
}
