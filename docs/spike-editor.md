# Editor spike: TV view in HA's native editor

> Background document (history or research), not user instructions. Current docs: [README](../README.md), [docs index](README.md).

Session B of wave 1, 2026-12-13. Code in `spikes/editor/`, screenshots in `spikes/editor/prints/`.

## Summary

**It works.** The TV view (`custom:zenboard-tv-view`) rebuilds nothing of the editor: it puts HA's native
`sections` view inside a TV frame. Adding, editing, dragging and deleting cards are HA's own.
HA's frontend builds the sections for any view that has `sections:` in its config, whatever its type,
and that is what makes wrapping the native view possible.

Recommendation: **go on with the custom view that wraps `sections`.** The alternative ("plain sections +
a frame some other way") is not needed. The only defect found (card menus out of place) has a
local fix, listed below.

## Where it was tested

- **The author's production HA** (2026.12.2), with their authorization. The PC is limited: it has no Docker or WSL, and
  installing both would weigh too much. The `docker-compose.yml` in `spikes/editor/` is for whoever has Docker.
- What went into HA: the files `www/zenboard/zenboard-tv-view.js` and `zenboard-check.js`, a dashboard
  resource (`/local/zenboard/zenboard-tv-view.js?v=9`) and a `zenboard-<tv>` dashboard (admin only), with a TV
  view and a plain `sections` view with the same cards, to compare. No restart and no `configuration.yaml` edit.
- **Cleanup done** at the end of the test: dashboard, resource and both files removed. Only the empty folder
  `www/zenboard/` is left (HA's tool does not delete folders; it takes no space).
- The Python integration (`spikes/editor/zenboard/`) **did not run**: HA's tool does not write to
  `custom_components`. The view uses a built-in fake profile when the `zenboard/profile` command does not exist.

## Results

| Check | TV view | Plain `sections` | How it was seen |
|---|---|---|---|
| 16:9 frame, 1920×1080 content scaled | Works | n/a | screenshots 00, 01 |
| Configurable zoom and safe border (`zenboard: {zoom, safe_area}` on the view) | Works (zoom 1.5, border 10%) | n/a | screenshot 05 |
| "End of the TV screen" line in edit mode | Works | n/a | screenshot 01 |
| Add a card through the picker (by entity and by card) | Works, saved | Same | Markdown added to section 1 |
| Edit a card (pencil → visual editor → Save) | Works, saved | Same | `text_only: true` written to the config |
| Drag and drop **inside** a section | Works, saved | Same | Markdown moved before the map |
| Drag **between** sections | Works, saved (the author's test with a mouse in Chrome) | Not tested with a mouse | Camera moved from Cameras to Living room; confirmed in the config. The simulated drag of Claude's browser does not work for this case (failed in both views) |
| Cards inside the safe border | Works (after the fix in item 4 below) | n/a | screenshot 06 (author's Chrome) |
| Scrolling inside the safe border (cards beyond the screen) | Works, with the mouse wheel; the whole TV fits in the window | n/a | screenshots 07, 08 |
| Widths per section (e.g. 2/4, 1/4, 1/4) | Works: `max_columns: 4` on the view and `column_span` on each section | Same | screenshot 07 |
| Delete a card (⋮ menu → Delete, with Undo) | Works, saved | Same | Map deleted |
| Card menus (⋮) | **Opens tiny and out of place** (top left corner) | Normal | screenshot 03 |
| Live incompatibility warning | Works: a band at the top and a red outline on the card; updates when adding, moving or deleting | n/a | screenshots 02, 04 |

### Compatibility warnings

- The rule lives in `zenboard-check.js` (pure function, with a test: `node spikes/editor/test-check.mjs`).
  Today it flags two cases: a card type not on the profile's list (or `custom:`) and live video above `max_live_video`.
- The view runs the rule on every config change and shows the result in two places: a band with the list
  (section and card) and a dashed outline on the card. The Zen Board tab (`zenboard-panel.js`) uses the same function
  to list the warnings, but it did not run because it depends on the integration.
- The card picker still offers everything, as already decided: the warning blocks nothing.

### Defects and limits found

1. **Menus inside the frame are out of place.** The scale uses CSS `zoom`, and the card's ⋮ menu is
   positioned as if there were no scale. The dialogs (card picker and editor) do not suffer from it, because
   they open outside the frame. Fixes to try in wave 3, in order: (a) in edit mode, draw the frame
   and the end-of-screen line over the content at real size, without scaling; (b) compensate the scale in the menus.
2. **Fragile points (internal details of HA's frontend):**
   - The view forces `hui-sections-view` to load by creating a hidden `hui-view`.
   - The outline uses `hui-section._cards`, which is a private field.
   - Both have a `shortcut:` comment in the code. They break if HA renames these pieces; it can be detected
     by a test per HA version.
3. **Small scale on a narrow screen.** In Claude's browser pane (≈650 px), the 1920 px TV shows at
   ~0.34× and the edit controls get tiny. On a common monitor (≈1600 px usable) it is ~0.8×. Defect 1, option (a), solves this too.
4. **Cards outside the safe border: fixed in the spike.** The author saw in Chrome the cards going past the red rectangle
   and decided: the usable editing space has to be inside the TV's aspect ratio. Fixes made:
   - the screen gets an inset equal to the safe border, so the sections only spread inside it;
   - the view's header and footer ("Add title / badge / footer"), which only show in edit mode and
     which the TV does not draw, are hidden inside the frame (style injected into `hui-sections-view`; `shortcut:` in the code);
   - the area inside the safe border has its own scrolling (the author's request): what goes past the screen shows by scrolling,
     as the TV will do with the D-pad. The frame is limited to the window's height, so the whole TV stays visible.
   Left over: each section's bar (≡ ⋮) and the "+" button still take a little height, only in edit mode.
   The "add section" block is at the end of the scroll.
5. **Creating the dashboard from Python has no public API.** HA's dashboard collection is not in `hass.data`.
   Chosen path: the Zen Board tab creates the dashboard through the public WebSocket (`lovelace/dashboards/create`
   + `lovelace/config/save`), as admin. Code in `zenboard-panel.js`, not run yet.

### How to make cards wider, narrower or more compact

All through HA's native editor; the TV view changes nothing here.

- **Section width in the row:** in the view settings, "Max number of sections wide" (`max_columns`, e.g. 4).
  On each section, pencil → width (`column_span`): 2 of 4 takes half, 1 of 4 takes a quarter.
  The author's example ("row 1 takes 2/4, rows 2 and 3 take 1/4"): three sections side by side with `column_span` 2, 1 and 1.
- **Card width and height inside the section:** card → pencil → **Layout** tab. Each section is a grid of 12 columns
  per "quarter" of width (a 2/4 section has 24). The card takes N columns (`grid_options.columns`) and N rows
  (`grid_options.rows`, 56 px each). Smaller card = more cards per row.
- **Compact cards:** the `tile` without extra features is the shortest; `heading` with the subtitle style too.
- **TV zoom** (`zenboard.zoom`) changes everything at once: with zoom 1.5 the 1920 px TV becomes 1280 px usable and
  fewer sections fit per row (3 instead of 4).

## How to reproduce

With the production HA (as in this spike) or with any test HA:

1. Copy `spikes/editor/zenboard/www/zenboard-tv-view.js` and `zenboard-check.js` to `config/www/zenboard/`.
2. Settings → Dashboards → Resources: add `/local/zenboard/zenboard-tv-view.js?v=9` as a "JavaScript module".
3. Create a dashboard and, in the YAML editor, put in a view like this:
   ```yaml
   views:
     - title: TV
       path: tv
       type: custom:zenboard-tv-view
       zenboard: { tv: living_room, zoom: 1, safe_area: 0.05 }
       sections:
         - type: grid
           cards:
             - { type: heading, heading: Living room }
             - { type: map, entities: [zone.home] }   # triggers a warning
   ```
4. Open the view and enter edit mode. Drag a card from one section to another with the mouse and check that it
   is still there after reloading.

With Docker: in `spikes/editor/`, run `docker compose up -d` and open `http://localhost:8123`. That path also loads
the integration (Zen Board tab, profile over WebSocket and the warnings in the tab).

## Still missing

- Drag between sections with a real mouse (5 minutes of the author's time, or a Playwright test).
- Run the Python integration: sidebar tab, `zenboard/profile` and creating the dashboard from the tab.
  Needs an HA where `custom_components` can be copied (Samba/File editor on the author's HA, or Docker).
- ~~Fix defect 1~~: fixed in wave 4 (session G) with option (b): the view undoes the frame's zoom on HA's dropdown
  popup (`wa-popup`) when it opens.
- Look of the scrollbar inside the frame (the author accepted the current version, "we can improve this in the future"):
  the bar sits inside the safe border and shrinks with the frame's scale.
