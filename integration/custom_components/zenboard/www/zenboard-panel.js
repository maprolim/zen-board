// Zen Board sidebar panel: link TVs by code, edit their profile, create their dashboard, unlink.
import { checkView } from "./zenboard-check.js";

const ERRORS = {
  bad_code: "Código errado ou expirado. Confira o código na TV.",
  locked: "Muitos códigos errados seguidos. Espere 1 minuto e tente de novo.",
};
const ASPECTS = ["", "16:9", "16:10", "21:9", "4:3"];
// TV names come from an unauthenticated request: always escape them.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const dashPath = (tv) => `zenboard-${tv.id.replace(/_/g, "-")}`;

const newDashboard = (tv) => ({
  views: [{
    title: tv.name, path: "tv", type: "custom:zenboard-tv-view", zenboard: { tv: tv.id },
    sections: [{ type: "grid", cards: [{ type: "heading", heading: tv.name }] }],
  }],
});

class ZenboardPanel extends HTMLElement {
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._load();
  }

  _ws(msg) { return this._hass.callWS(msg); }

  async _load(note = "") {
    let tvs = [];
    try {
      tvs = await this._ws({ type: "zenboard/tvs" });
    } catch (e) {
      note = `Erro ao ler as TVs: ${e.message}`;
    }
    this._render(tvs, note);
    for (const tv of tvs) this._warnings(tv);
  }

  _render(tvs, note) {
    this.innerHTML = `
      <style>
        .zb { padding: 16px 24px; max-width: 960px; color: var(--primary-text-color);
              font-family: var(--ha-font-family-body, Roboto, sans-serif); }
        .card { background: var(--card-background-color); border-radius: 12px; padding: 16px; margin: 12px 0;
                box-shadow: var(--ha-card-box-shadow, 0 1px 3px rgba(0,0,0,.2)); }
        .row { display: flex; gap: 12px; flex-wrap: wrap; align-items: end; }
        label { display: flex; flex-direction: column; font-size: 13px; gap: 4px; color: var(--secondary-text-color); }
        input, select { font: inherit; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--divider-color);
                        background: var(--primary-background-color); color: var(--primary-text-color); }
        input.code { font-size: 22px; letter-spacing: 4px; width: 9em; text-transform: uppercase; }
        button { font: inherit; padding: 8px 14px; border-radius: 8px; border: 0; cursor: pointer;
                 background: var(--primary-color); color: var(--text-primary-color, #fff); }
        button.ghost { background: transparent; color: var(--primary-color); border: 1px solid var(--primary-color); }
        button.danger { background: var(--error-color, #c00); }
        .muted { color: var(--secondary-text-color); font-size: 13px; }
        .note { padding: 8px 12px; border-radius: 8px; background: var(--secondary-background-color); }
        .note:empty { display: none; }
        .warn { color: var(--warning-color, #b70); font-size: 13px; white-space: pre-line; }
        h1 { font-size: 24px; margin: 8px 0; } h2 { font-size: 18px; margin: 0 0 4px; }
      </style>
      <div class="zb">
        <h1>Zen Board</h1>
        <div class="note" id="note">${esc(note)}</div>
        <div class="card">
          <h2>Linkar uma TV</h2>
          <p class="muted">Abra o Zen Board na TV: ela mostra um código. Digite o código aqui.</p>
          <form class="row" id="link">
            <label>Código da TV<input class="code" name="code" required autocomplete="off" maxlength="8"></label>
            <label>Nome (opcional)<input name="name" maxlength="40" placeholder="ex.: Sala"></label>
            <button>Linkar</button>
          </form>
        </div>
        ${tvs.length ? "" : `<p class="muted">Nenhuma TV linkada ainda.</p>`}
        ${tvs.map((tv) => this._tvCard(tv)).join("")}
      </div>`;
    this.querySelector("#link").onsubmit = (ev) => this._link(ev);
    for (const tv of tvs) {
      const el = this.querySelector(`[data-tv="${tv.id}"]`);
      el.querySelector("form").onsubmit = (ev) => this._saveOverrides(ev, tv);
      el.querySelector(".create")?.addEventListener("click", () => this._createDashboard(tv));
      el.querySelector(".unlink").onclick = () => this._unlink(tv);
    }
  }

  _tvCard(tv) {
    const p = tv.profile, e = tv.effective, o = tv.overrides;
    const facts = [p.model, p.tizen && `Tizen ${p.tizen}`, p.chromium && `Chromium ${p.chromium}`,
      p.resolution && `${p.resolution[0]}×${p.resolution[1]}`, p.memory_mb && `${p.memory_mb} MB`]
      .filter(Boolean).join(" · ") || "a TV não informou detalhes";
    return `
      <div class="card" data-tv="${esc(tv.id)}">
        <h2>${esc(tv.name)} <span class="muted">(${esc(tv.id)})</span></h2>
        <div class="muted">${esc(facts)}. Linkada em ${esc(new Date(tv.linked_at).toLocaleString())}.</div>
        <div class="muted">Na TV: tela lógica ${e.resolution[0]}×${e.resolution[1]}, zoom ${e.zoom},
          borda segura ${Math.round(e.safe_area * 100)}%.</div>
        <form class="row" style="margin:12px 0">
          <label>Proporção<select name="aspect">${ASPECTS.map((a) =>
            `<option value="${a}" ${(o.aspect || "") === a ? "selected" : ""}>${a || "a da TV"}</option>`).join("")}
          </select></label>
          <label>Zoom<input name="zoom" type="number" step="0.05" min="0.5" max="4" value="${o.zoom ?? ""}"
            placeholder="${p.zoom ?? 1} (TV)" style="width:7em"></label>
          <label>Borda segura (%)<input name="safe" type="number" step="0.5" min="0" max="20"
            value="${o.safe_area != null ? o.safe_area * 100 : ""}"
            placeholder="${Math.round((p.safe_area ?? 0.05) * 100)} (TV)" style="width:7em"></label>
          <button class="ghost">Salvar perfil</button>
        </form>
        <div class="row">
          ${tv.dashboard
            ? `<a href="/${esc(tv.dashboard)}/tv?edit=1"><button type="button">Desenhar dashboard</button></a>
               <span class="muted">/${esc(tv.dashboard)}</span>`
            : `<button type="button" class="create">Criar dashboard ${esc(dashPath(tv))}</button>`}
          <span style="flex:1"></span>
          <button type="button" class="danger unlink">Desfazer link</button>
        </div>
        <div class="warn"></div>
      </div>`;
  }

  async _link(ev) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const msg = { type: "zenboard/link", code: f.get("code") };
    if (f.get("name").trim()) msg.name = f.get("name").trim();
    try {
      const tv = await this._ws(msg);
      this._load(`TV "${tv.name}" linkada. Agora crie o dashboard dela.`);
    } catch (e) {
      this.querySelector("#note").textContent = ERRORS[e.code] || `Erro: ${e.message}`;
    }
  }

  async _saveOverrides(ev, tv) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const num = (v, k = 1) => (v === "" ? null : Number(v) / k);
    try {
      await this._ws({ type: "zenboard/update", tv: tv.id, overrides: {
        aspect: f.get("aspect") || null, zoom: num(f.get("zoom")), safe_area: num(f.get("safe"), 100),
      } });
      this._load(`Perfil de "${tv.name}" salvo. Recarregue o dashboard para ver a moldura nova.`);
    } catch (e) {
      this.querySelector("#note").textContent = `Erro: ${e.message}`;
    }
  }

  async _createDashboard(tv) {
    const url_path = dashPath(tv);
    try {
      const existing = (await this._ws({ type: "lovelace/dashboards/list" })).find((d) => d.url_path === url_path);
      if (existing) {
        if (!confirm(`O dashboard /${url_path} já existe. Usar ele para esta TV, sem mudar nada nele?`)) return;
      } else {
        // The TV's own user is not admin, so the dashboard cannot be admin-only.
        await this._ws({ type: "lovelace/dashboards/create", url_path, title: `TV ${tv.name}`,
          icon: "mdi:television", show_in_sidebar: true, require_admin: false, mode: "storage" });
        await this._ws({ type: "lovelace/config/save", url_path, config: newDashboard(tv) });
      }
      await this._ws({ type: "zenboard/update", tv: tv.id, dashboard: url_path });
      this._load(`Dashboard /${url_path} pronto. Clique em "Desenhar dashboard".`);
    } catch (e) {
      this.querySelector("#note").textContent = `Erro ao criar o dashboard: ${e.message}`;
    }
  }

  async _unlink(tv) {
    if (!confirm(`Desfazer o link de "${tv.name}"? A TV perde o acesso ao Home Assistant na hora.`)) return;
    const dropDash = tv.dashboard && confirm(`Apagar também o dashboard /${tv.dashboard}? (Cancelar mantém o dashboard.)`);
    try {
      await this._ws({ type: "zenboard/unlink", tv: tv.id });
      if (dropDash) {
        const d = (await this._ws({ type: "lovelace/dashboards/list" })).find((x) => x.url_path === tv.dashboard);
        if (d) await this._ws({ type: "lovelace/dashboards/delete", dashboard_id: d.id });
      }
      this._load(`Link de "${tv.name}" desfeito${dropDash ? " e dashboard apagado" : ""}.`);
    } catch (e) {
      this.querySelector("#note").textContent = `Erro: ${e.message}`;
    }
  }

  async _warnings(tv) {
    if (!tv.dashboard) return;
    const box = this.querySelector(`[data-tv="${tv.id}"] .warn`);
    try {
      const cfg = await this._ws({ type: "lovelace/config", url_path: tv.dashboard });
      const warns = cfg.views.flatMap((v) => (v.type === "custom:zenboard-tv-view" ? checkView(v, tv.effective) : []));
      box.textContent = warns.length
        ? `⚠ ${warns.length} card(s) não aparecem na TV:\n` +
          warns.map((w) => `seção ${w.section + 1}, card ${w.card + 1}: ${w.reason}`).join("\n")
        : "";
    } catch {
      box.textContent = "Dashboard sem configuração ainda.";
    }
  }
}

customElements.define("zenboard-panel", ZenboardPanel);
