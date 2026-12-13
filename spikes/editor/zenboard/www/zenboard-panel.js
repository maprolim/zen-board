// Zen Board sidebar panel (spike): creates the TV dashboard and lists compatibility warnings.
import { checkView } from "./zenboard-check.js";

const URL_PATH = "zenboard-living-room";

const sections = () => [
  {
    type: "grid",
    cards: [
      { type: "heading", heading: "Living room" },
      { type: "tile", entity: "light.bed_light" },
      { type: "tile", entity: "light.ceiling_lights" },
      { type: "map", entities: ["device_tracker.demo_paulus"] }, // not in the fake profile
    ],
  },
  {
    type: "grid",
    cards: [
      { type: "heading", heading: "Cameras" },
      { type: "picture-entity", entity: "camera.demo_camera", camera_view: "live" },
      { type: "picture-entity", entity: "camera.demo_camera", camera_view: "live" }, // over the limit
    ],
  },
];

const DASHBOARD = {
  views: [
    { title: "TV", path: "tv", type: "custom:zenboard-tv-view", zenboard: { tv: "living_room" }, sections: sections() },
    { title: "Sections normal", path: "normal", type: "sections", sections: sections() },
  ],
};

class ZenboardPanel extends HTMLElement {
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._render();
  }

  async _render() {
    this.innerHTML = `<div style="padding:24px;font-family:var(--paper-font-body1_-_font-family, sans-serif);color:var(--primary-text-color)">
      <h1>Zen Board</h1><p id="profile">Loading profile…</p>
      <button id="create">Create dashboard ${URL_PATH}</button>
      <a href="/${URL_PATH}/tv?edit=1">Desenhar dashboard</a>
      <pre id="out"></pre></div>`;
    const out = this.querySelector("#out");
    const profile = await this._hass.callWS({ type: "zenboard/profile", tv: "living_room" });
    this.querySelector("#profile").textContent = `TV: ${profile.name}`;
    this.querySelector("#create").onclick = async () => {
      try {
        await this._hass.callWS({
          type: "lovelace/dashboards/create",
          url_path: URL_PATH, title: "Living room TV", icon: "mdi:television",
          show_in_sidebar: true, require_admin: false, mode: "storage",
        });
        await this._hass.callWS({ type: "lovelace/config/save", url_path: URL_PATH, config: DASHBOARD });
        out.textContent = "Created.";
      } catch (e) {
        out.textContent = `Error: ${e.message}`;
      }
    };
    try {
      const cfg = await this._hass.callWS({ type: "lovelace/config", url_path: URL_PATH });
      const warns = cfg.views.flatMap((v) => (v.type === "custom:zenboard-tv-view" ? checkView(v, profile) : []));
      out.textContent = warns.length
        ? "Warnings:\n" + warns.map((w) => `- section ${w.section + 1}, card ${w.card + 1}: ${w.reason}`).join("\n")
        : "No warnings.";
    } catch {
      out.textContent = "Dashboard does not exist yet.";
    }
  }
}

customElements.define("zenboard-panel", ZenboardPanel);
