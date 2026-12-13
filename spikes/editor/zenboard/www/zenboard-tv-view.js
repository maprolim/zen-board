// custom:zenboard-tv-view — wraps the native sections view inside a TV frame.
// The native view keeps add/edit/drag/delete; Zen Board only adds the frame and the warnings.
import { checkView } from "./zenboard-check.js";

// Same fake profile as the integration's PROFILES["living_room"].
const FAKE_PROFILE = {
  name: "Living room (QN55Q80R, fake, no integration)",
  resolution: [1920, 1080], zoom: 1.0, safe_area: 0.05, chromium: 63, max_live_video: 1,
  cards: ["heading", "tile", "entities", "button", "glance", "grid", "thermostat", "picture-entity", "markdown"],
};

const FORWARD = ["hass", "lovelace", "narrow", "index", "path", "isStrategy", "cards", "badges", "sections"];

// hui-sections-view is lazy-loaded by HA only when some view uses it.
// shortcut: render a throwaway hui-view of type sections to trigger that import; breaks if HA renames it.
async function ensureSectionsView(hass) {
  if (customElements.get("hui-sections-view")) return;
  const probe = document.createElement("hui-view");
  probe.hass = hass;
  probe.lovelace = { config: { views: [{ type: "sections", sections: [] }] }, editMode: false };
  probe.index = 0;
  probe.style.display = "none";
  document.body.appendChild(probe);
  await customElements.whenDefined("hui-sections-view");
  probe.remove();
}

class ZenboardTvView extends HTMLElement {
  constructor() {
    super();
    this._props = {};
    this.attachShadow({ mode: "open" }).innerHTML = `
      <style>
        :host { display: block; padding: 8px; box-sizing: border-box; }
        .warn { margin: 0 0 8px; padding: 8px 12px; border-radius: 8px;
                background: var(--warning-color, #ffa600); color: #000; font-size: 14px; }
        .warn:empty { display: none; }
        .info { font-size: 12px; color: var(--secondary-text-color); margin-bottom: 4px; }
        /* The whole TV fits in the browser window; cards scroll inside it. */
        .frame { position: relative; width: 100%; aspect-ratio: var(--zb-ratio); overflow: hidden;
                 max-width: calc((100vh - 170px) * var(--zb-ratio)); margin: 0 auto;
                 outline: 3px solid #222; border-radius: 6px; background: var(--primary-background-color); }
        .screen { position: absolute; top: 0; left: 0; box-sizing: border-box; }
        /* Cards beyond the screen scroll inside the safe area, as on the TV. */
        .scroll { height: 100%; overflow-y: auto; }
        /* Line drawn just outside the safe area, so the scrollbar sits fully inside it. */
        .safe { position: absolute; inset: calc(var(--zb-safe-y) - 4px) calc(var(--zb-safe-x) - 4px);
                border: 2px dashed rgba(255, 0, 0, .6); pointer-events: none; z-index: 5; }
      </style>
      <div class="info"></div>
      <div class="warn"></div>
      <div class="frame"><div class="screen"><div class="scroll"><slot></slot></div></div><div class="safe"></div></div>`;
    this._frame = this.shadowRoot.querySelector(".frame");
    this._screen = this.shadowRoot.querySelector(".screen");
    new ResizeObserver(() => this._layout()).observe(this._frame);
  }

  setConfig(config) {
    this._config = config;
    this._inner?.setConfig(config);
    this._loadProfile();
  }

  async _loadProfile() {
    if (!this._hass || this._profileFor === this._config?.zenboard?.tv) return;
    this._profileFor = this._config?.zenboard?.tv;
    try {
      this._profile = await this._hass.callWS({ type: "zenboard/profile", tv: this._profileFor || "living_room" });
    } catch (e) {
      // shortcut: without the integration installed (frontend-only test) use the fake profile.
      console.warn("zenboard: profile over WS unavailable, using the fake one", e);
      this._profile = FAKE_PROFILE;
    }
    this._layout();
  }

  async _ensureInner() {
    if (this._inner || this._creating) return;
    this._creating = true;
    await ensureSectionsView(this._hass);
    this._inner = document.createElement("hui-sections-view");
    this._inner.setConfig(this._config);
    FORWARD.forEach((k) => k in this._props && (this._inner[k] = this._props[k]));
    this.appendChild(this._inner); // light DOM child, slotted into the frame
    // The TV draws no view header/footer; in edit mode HA's "add title/badge/footer" blocks would eat TV space.
    // shortcut: styles HA's private shadow DOM; replace if HA renames hui-view-header/footer.
    await this._inner.updateComplete;
    const css = new CSSStyleSheet();
    css.replaceSync("hui-view-header, hui-view-footer { display: none !important; }");
    this._inner.shadowRoot.adoptedStyleSheets = [...this._inner.shadowRoot.adoptedStyleSheets, css];
    this._layout();
  }

  // TV size in CSS px = resolution / zoom; the editor shows it scaled to the frame width.
  _layout() {
    const p = this._profile;
    if (!p || !this._inner) return;
    const zb = this._config?.zenboard || {};
    const zoom = zb.zoom ?? p.zoom;
    const safe = zb.safe_area ?? p.safe_area;
    const [w, h] = p.resolution;
    const tvW = w / zoom, tvH = h / zoom;
    const scale = this._frame.clientWidth / tvW;
    this.style.setProperty("--zb-ratio", `${w} / ${h}`);
    this.style.setProperty("--zb-safe-x", `${safe * 100}%`);
    this.style.setProperty("--zb-safe-y", `${safe * 100}%`);
    // CSS zoom, not transform: hit testing and drag coordinates stay right.
    // Cards are laid out only inside the safe area, as the TV will draw them.
    Object.assign(this._screen.style, {
      width: `${tvW}px`, height: `${tvH}px`, zoom: scale,
      padding: `${safe * tvH}px ${safe * tvW}px`,
    });
    this.shadowRoot.querySelector(".info").textContent =
      `${p.name} — ${w}×${h}, zoom ${zoom}, borda segura ${Math.round(safe * 100)}%`;
    this._markCards();
  }

  _markCards() {
    const p = this._profile;
    const view = this._props.lovelace?.config?.views?.[this._props.index];
    if (!p || !view) return;
    const warnings = checkView(view, p);
    this.shadowRoot.querySelector(".warn").textContent = warnings.length
      ? `⚠ ${warnings.length} card(s) do not show on the TV: ` +
        warnings.map((w) => `section ${w.section + 1}, card ${w.card + 1}: ${w.reason}`).join("; ")
      : "";
    const bad = new Set(warnings.map((w) => `${w.section}:${w.card}`));
    (this._props.sections || []).forEach((sec, s) =>
      // shortcut: hui-section._cards is private in HA's frontend; replace if it breaks.
      (sec._cards || []).forEach((hc, c) => {
        const card = hc.closest(".card") || hc; // hui-card is display:inline; outline its grid cell
        const hit = bad.has(`${s}:${c}`);
        card.style.outline = hit ? "3px dashed var(--error-color, red)" : "";
        card.style.outlineOffset = hit ? "2px" : "";
        card.title = hit ? warnings.find((w) => w.section === s && w.card === c).reason : "";
      })
    );
  }
}

FORWARD.forEach((k) =>
  Object.defineProperty(ZenboardTvView.prototype, k, {
    get() { return this._props[k]; },
    set(v) {
      this._props[k] = v;
      if (this._inner) this._inner[k] = v;
      if (k === "hass") { this._hass = v; this._loadProfile(); this._ensureInner(); }
      if (k === "lovelace" || k === "sections") requestAnimationFrame(() => this._layout());
    },
  })
);

customElements.define("zenboard-tv-view", ZenboardTvView);
