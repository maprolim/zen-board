// Zen Board Installer UI. Plain JS, no build step. Strings: English here, pt-BR in i18n/pt-BR.json.
"use strict";

const EN = {
  title: "Zen Board Installer",
  loading: "Loading...",
  intro: "Zen Board shows your Home Assistant dashboards on your Samsung TV. This add-on installs the Zen Board app on your TV and keeps it up to date: new versions, and renewing the Samsung developer certificates the app needs.",
  tvs_title: "TVs",
  discover: "Search the network",
  searching: "Searching...",
  add_ip: "Add by IP",
  no_tvs: "No TV yet. Search the network or add one by IP.",
  certs_title: "Samsung certificates",
  signin: "Sign in to Samsung",
  import: "Import .p12 files",
  export: "Export",
  import_help: "Certificates made with Tizen Studio (author.p12 and distributor.p12). The password is only used to open the file; it is not stored.",
  import_one: "Import",
  export_help: "Download a copy (.p12) protected by a password you choose.",
  download: "Download",
  password: "File password",
  new_password: "New password",
  author: "Author",
  distributor: "Distributor",
  none: "none",
  cert_line: "valid until {date} ({days} days)",
  cert_expired: "expired on {date}",
  cert_expiring: "expires soon: sign in to Samsung again and reinstall",
  cert_tvs: "TVs: {n}",
  from_samsung: "issued here",
  from_import: "imported",
  app_title: "Zen Board TV app",
  latest: "Latest release: {v}",
  latest_unknown: "Latest release: unavailable ({msg})",
  uploaded: "Local package {v} will be used.",
  use_release: "Use the release again",
  upload_label: "Use a local package instead (.wgt):",
  log_title: "Activity",
  model_ip: "{model} · {ip}",
  wired: "cable",
  wireless: "Wi-Fi",
  other_ips: "Other addresses: {ips}",
  up_to_date: "Up to date",
  off: "Not answering (turned off?)",
  off_next: "Turn the TV on, then press the button.",
  main_off: "Turn on the TV, then Check",
  ready: "Ready",
  needs_cert: "This TV is not in your Samsung certificate yet.",
  step_probe: "Looking for the TV...",
  step_read: "Reading the TV...",
  step_download: "Getting the app...",
  step_sign: "Signing the app for this TV...",
  step_send: "Sending to the TV and installing...",
  step_launch: "Opening the app on the TV...",
  result_checked: "Checked at {time}: Zen Board {v} is installed.",
  result_checked_none: "Checked at {time}: Zen Board is not installed yet. Press Install.",
  result_installed: "Installed Zen Board {v} at {time}. It is open on the TV.",
  result_failed: "Failed at {time}: {msg}",
  signin_main: "Sign in to Samsung",
  dev_ok: "Developer mode ready",
  dev_off: "Developer mode is off.",
  dev_wrong: "Developer mode points to {dev}, not to this Home Assistant ({host}).",
  dev_steps: "On the TV: open Apps, type 1 2 3 4 5 with the remote, turn Developer mode On, set Host PC IP to {host} and confirm. Then restart the TV completely (unplug it for 30 seconds, or hold the power button until it restarts).",
  installed: "Installed: {v}",
  not_installed: "Not installed",
  not_checked: "Not checked yet",
  covered: "Covered by the certificate",
  not_covered: "Not in the certificate: sign in to Samsung again",
  check: "Check",
  install: "Install",
  update: "Update to {v}",
  reinstall: "Reinstall",
  reinstall_confirm: "Reinstall removes the app from the TV first, so the TV must be linked again in the Zen Board tab. Continue?",
  forget: "Forget",
  working: "Working...",
  done_install: "Installed Zen Board {v} on {name}.",
  signin_need_tv: "No TV is ready. The certificate lists the TVs it may install on, so a TV must be on and its developer mode must point to this Home Assistant.",
  signin_check_failed: "check failed (see the log)",
  signin_steps: "Run this on the computer where you use the browser. It opens Samsung's sign-in page; sign in there with your Samsung account. Your password goes only to Samsung.",
  signin_windows: "Windows (PowerShell):",
  signin_unix: "macOS or Linux (Terminal):",
  copy: "Copy",
  copied: "Copied",
  signin_waiting: "Waiting for the Samsung sign-in...",
  signin_issuing: "Signed in. Asking Samsung for the certificates...",
  signin_done: "Certificates ready for {n} TV(s). Install or reinstall the app on your TVs.",
  signin_error: "Sign-in failed: {msg}",
  err_dev_mode_off: "Developer mode is off on this TV.",
  err_wrong_dev_ip: "The TV's developer host IP is {developer_ip}; it must be {host_ip}.",
  err_sdb_refused: "The TV refused the connection. Check developer mode and the host IP, and restart the TV completely after changing it.",
  err_no_cert: "There are no certificates yet: sign in to Samsung or import .p12 files.",
  err_cert_expired: "The {role} certificate expired: sign in to Samsung again.",
  err_duid_not_covered: "The certificate does not include this TV: sign in to Samsung again to add it.",
  err_tv_unreachable: "The TV does not answer. Turn it on, then press Check.",
  err_no_release: "Could not get the app from GitHub: {message}",
  err_bad_p12: "Could not open the file: wrong password?",
  err_install_failed: "The TV refused the install: {message}",
  err_bad_ip: "Type a valid IPv4 address, e.g. 192.168.1.50.",
};

let T = EN;
const t = (key, vars = {}) => (T[key] || EN[key] || key).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ""));
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const state = { tvs: [], status: null, release: null, busy: new Set(), step: {}, result: {} };

function log(line, cls = "") {
  const el = $("#log");
  const row = document.createElement("div");
  row.className = cls;
  row.textContent = `${new Date().toLocaleTimeString()}  ${line}`;
  el.prepend(row);
}

function errorText(body) {
  const key = "err_" + body.error;
  return T[key] || EN[key] ? t(key, body) : body.message || body.error;
}

async function api(path, options = {}) {
  const init = { ...options };
  if (init.json !== undefined) {
    init.body = JSON.stringify(init.json);
    init.headers = { "Content-Type": "application/json" };
    delete init.json;
  }
  const response = await fetch(path, init);
  const type = response.headers.get("Content-Type") || "";
  const body = type.includes("json") ? await response.json() : await response.blob();
  if (!response.ok) {
    const err = new Error(errorText(body));
    err.body = body;
    throw err;
  }
  return body;
}

function translatePage() {
  document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));
  document.querySelectorAll("[data-tp]").forEach((el) => (el.placeholder = t(el.dataset.tp)));
  document.title = t("title");
}

function fmtDate(iso) {
  return new Date(iso).toLocaleDateString();
}

function renderCerts() {
  const certs = state.status?.certificates || {};
  const rows = ["author", "distributor"].map((role) => {
    const c = certs[role];
    if (!c) return `<dt>${t(role)}</dt><dd class="muted">${t("none")}</dd>`;
    let text = c.expired ? `<span class="bad">${t("cert_expired", { date: fmtDate(c.not_after) })}</span>` : t("cert_line", { date: fmtDate(c.not_after), days: c.days_left });
    if (!c.expired && c.expiring) text += ` <span class="warn">${t("cert_expiring")}</span>`;
    if (role === "distributor") text += ` · ${t("cert_tvs", { n: c.duids.length })}`;
    text += ` · <span class="muted">${t(c.source === "samsung" ? "from_samsung" : "from_import")}</span>`;
    return `<dt>${t(role)}</dt><dd>${text}</dd>`;
  });
  $("#certs").innerHTML = `<dl>${rows.join("")}</dl>`;
}

function renderApp() {
  const el = $("#app");
  const up = state.status?.uploaded_version;
  let html = state.release?.version ? t("latest", { v: esc(state.release.version) }) : t("latest_unknown", { msg: esc(state.release?.error || "...") });
  if (up) html += `<br><span class="warn">${t("uploaded", { v: esc(up) })}</span> <button class="flat" id="drop-upload">${t("use_release")}</button>`;
  el.innerHTML = html;
  $("#drop-upload")?.addEventListener("click", async () => {
    await api("api/app/upload", { method: "DELETE" });
    await refreshStatus();
  });
}

function targetVersion() {
  return state.status?.uploaded_version || state.release?.version || null;
}

function newer(a, b) {
  const pa = String(a || "").match(/\d+/g)?.slice(0, 3).map(Number) || [];
  const pb = String(b || "").match(/\d+/g)?.slice(0, 3).map(Number) || [];
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

function tvStatus(tv) {
  if (!tv.reachable) return `<span class="muted">${t("off")}</span> ${t("off_next")}`;
  if (!tv.developer_mode) return `<span class="bad">${t("dev_off")}</span><div class="hint">${t("dev_steps", { host: esc(tv.host_ip) })}</div>`;
  if (!tv.developer_ip_ok) return `<span class="bad">${t("dev_wrong", { dev: esc(tv.developer_ip), host: esc(tv.host_ip) })}</span><div class="hint">${t("dev_steps", { host: esc(tv.host_ip) })}</div>`;
  if (tv.duid && !tv.covered) return `<span class="warn">${t("needs_cert")}</span> ${t("not_covered")}`;
  return `<span class="ok">${t("ready")}</span> · ${t("dev_ok")}`;
}

function renderTvs() {
  const el = $("#tvs");
  if (!state.tvs.length) {
    el.className = "muted";
    el.textContent = t("no_tvs");
    return;
  }
  el.className = "";
  el.innerHTML = state.tvs.map((tv) => {
    const key = tv.id || tv.ip;
    const busy = state.busy.has(key);
    const facts = [];
    if (tv.duid) facts.push(tv.installed_version ? t("installed", { v: esc(tv.installed_version) }) : t("not_installed"));
    else facts.push(`<span class="muted">${t("not_checked")}</span>`);
    const ready = tv.reachable && tv.developer_ip_ok;
    const target = targetVersion();
    const outdated = tv.installed_version && target && newer(target, tv.installed_version);
    // shortcut: a beta shares its numeric version with the installed one, so it never counts as "up to date"; show Update/Install instead.
    const current = tv.installed_version && target && !outdated && !state.release?.prerelease;
    const covered = !tv.duid || tv.covered;
    // One obvious main button per state; the rest is secondary.
    let main;
    if (!tv.reachable) main = ["check", t("main_off")];
    else if (!ready) main = ["check", t("check")];
    else if (!tv.duid) main = ["check", t("check")];
    else if (!covered) main = ["signin", t("signin_main")];
    else if (current) main = null;
    else main = ["install", outdated ? t("update", { v: esc(target) }) : t("install")];
    const dis = busy ? "disabled" : "";
    const buttons = [
      main ? `<button data-act="${main[0]}" ${dis}>${main[1]}</button>` : `<span class="ok">✓ ${t("up_to_date")}</span>`,
      main?.[0] === "check" ? "" : `<button data-act="check" class="flat" ${!ready || busy ? "disabled" : ""}>${t("check")}</button>`,
      `<button data-act="reinstall" class="flat" ${!ready || busy || !tv.installed_version || !covered ? "disabled" : ""}>${t("reinstall")}</button>`,
      `<button data-act="forget" class="danger" ${dis}>${t("forget")}</button>`,
    ];
    const addr = esc(tv.ip) + (tv.link ? ` (${t(tv.link)})` : "");
    const others = (tv.ips || []).filter((a) => a !== tv.ip);
    const res = state.result[key];
    const status = busy
      ? `<div class="working"><span class="spin"></span>${t("step_" + (state.step[key] || "probe"))}</div>`
      : res ? `<div class="result ${res.cls}">${esc(res.text)}</div>` : "";
    return `<div class="tv" data-ip="${esc(key)}">
      <b>${esc(tv.name || tv.ip)}</b> <span class="muted">${t("model_ip", { model: esc(tv.model), ip: addr })}${tv.tizen ? " · Tizen " + esc(tv.tizen) : ""}</span>
      ${others.length ? `<div class="hint">${t("other_ips", { ips: esc(others.join(", ")) })}</div>` : ""}
      <div>${tvStatus(tv)}</div>
      <div>${facts.join(" · ")}</div>
      ${status}
      <div class="row">${buttons.join("")}</div>
    </div>`;
  }).join("");
}

function upsert(tv) {
  // A check can learn the DUID (the TV's id changes): replace every row that is the same TV.
  const same = (x) => x.id === tv.id || (x.ips || []).some((a) => (tv.ips || []).includes(a));
  const i = state.tvs.findIndex(same);
  state.tvs = state.tvs.filter((x) => !same(x));
  state.tvs.splice(i < 0 ? state.tvs.length : i, 0, tv);
  renderTvs();
  return tv;
}

async function tvAction(key, act) {
  const tv = state.tvs.find((x) => (x.id || x.ip) === key);
  if (act === "signin") return startSignin();
  if (act === "forget") {
    await api(`api/tvs/${key}`, { method: "DELETE" });
    state.tvs = state.tvs.filter((x) => (x.id || x.ip) !== key);
    return renderTvs();
  }
  if (act === "reinstall" && !confirm(t("reinstall_confirm"))) return;
  state.busy.add(key);
  delete state.result[key];
  state.step[key] = "probe";
  renderTvs();
  // The server says which step it is on; the install itself is one call, so it has no percentage.
  const timer = setInterval(async () => {
    try {
      const { step } = await api(`api/tvs/${key}/progress`);
      if (step && step !== state.step[key]) { state.step[key] = step; renderTvs(); }
    } catch (_) {}
  }, 700);
  const time = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  let outcome;
  try {
    if (act === "check") {
      const fresh = await api(`api/tvs/${key}/check`, { method: "POST" });
      outcome = [fresh.id, "ok", fresh.installed_version ? t("result_checked", { v: fresh.installed_version, time: time() }) : t("result_checked_none", { time: time() })];
      upsert(fresh);
    } else {
      const source = state.status?.uploaded_version ? "upload" : "release";
      const result = await api(`api/tvs/${key}/install`, { method: "POST", json: { source, replace: act === "reinstall" } });
      result.log.forEach((line) => log(`${tv.name}: ${line}`, "muted"));
      log(t("done_install", { v: result.version, name: tv.name }), "ok");
      outcome = [result.tv.id, "ok", t("result_installed", { v: result.version, time: time() })];
      upsert(result.tv);
    }
  } catch (err) {
    (err.body?.log || []).forEach((line) => log(`${tv.name}: ${line}`, "muted"));
    log(`${tv.name}: ${err.message}`, "bad");
    outcome = [key, "bad", t("result_failed", { msg: err.message, time: time() })];
  } finally {
    clearInterval(timer);
    state.busy.delete(key);
    delete state.step[key];
  }
  state.result[outcome[0]] = { cls: outcome[1], text: outcome[2] };  // stays until the next action on this TV
  renderTvs();
}

async function loadTvs(discover) {
  const button = $("#discover");
  button.disabled = true;
  if (discover) button.textContent = t("searching");
  try {
    state.tvs = (await api(`api/tvs${discover ? "?discover=1" : ""}`)).tvs;
    renderTvs();
  } catch (err) {
    log(err.message, "bad");
  } finally {
    button.disabled = false;
    button.textContent = t("discover");
  }
}

async function refreshStatus() {
  state.status = await api("api/status");
  document.getElementById("ver").textContent = state.status.addon_version ? `v${state.status.addon_version}` : "";
  renderCerts();
  renderApp();
  renderTvs();
}

async function loadRelease() {
  try {
    state.release = await api("api/release");
  } catch (err) {
    state.release = { error: err.message };
  }
  renderApp();
  renderTvs();
}

// The installer runs in an iframe, often over plain http: the Clipboard API may be missing or refused there,
// so copy with a selected textarea first (synchronous, inside the click) and the API only as a fallback.
function copyText(text) {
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

async function startSignin() {
  const box = $("#signin-box");
  box.className = "";
  // The DUID is only known after a "Check", so run it here for every TV that is ready.
  if (!state.tvs.length) await loadTvs(true);
  if (!state.tvs.some((tv) => tv.duid)) {
    for (const tv of state.tvs.filter((x) => x.reachable && x.developer_ip_ok)) {
      try { upsert(await api(`api/tvs/${tv.ip}/check`, { method: "POST" })); } catch (err) { log(`${tv.name || tv.ip}: ${err.message}`, "bad"); }
    }
  }
  const ips = state.tvs.filter((tv) => tv.duid).map((tv) => tv.id);
  if (!ips.length) {
    const why = state.tvs.map((tv) => `${esc(tv.name || tv.ip)}: ` + (!tv.reachable ? t("off") : !tv.developer_mode ? t("dev_off") : !tv.developer_ip_ok ? t("dev_wrong", { dev: esc(tv.developer_ip), host: esc(tv.host_ip) }) : t("signin_check_failed")));
    box.innerHTML = `<p class="warn">${t("signin_need_tv")}</p>${why.map((w) => `<div class="hint">${w}</div>`).join("")}`;
    return;
  }
  let item;
  try {
    item = await api("api/certs/signin", { method: "POST", json: { tvs: ips } });
  } catch (err) {
    box.innerHTML = `<p class="bad">${esc(err.message)}</p>`;
    return;
  }
  const cmd = (id, text) => `<div class="row"><pre id="${id}" style="flex:1">${esc(text)}</pre><button class="flat" data-copy="${id}">${t("copy")}</button></div>`;
  box.innerHTML = `<p>${t("signin_steps")}</p>
    <div>${t("signin_windows")}</div>${cmd("cmd-win", item.windows)}
    <div>${t("signin_unix")}</div>${cmd("cmd-unix", item.unix)}
    <p id="signin-status" class="muted"><span class="spin"></span>${t("signin_waiting")}</p>`;
  const poll = async () => {
    let s;
    try {
      s = await api(`api/certs/signin/${item.code}`);
    } catch (err) {
      $("#signin-status").innerHTML = `<span class="bad">${esc(err.message)}</span>`;
      return;
    }
    const el = $("#signin-status");
    if (s.status === "waiting") el.innerHTML = `<span class="spin"></span>${t("signin_waiting")}`;
    if (s.status === "issuing") el.innerHTML = `<span class="spin"></span>${t("signin_issuing")}`;
    if (s.status === "done") {
      el.innerHTML = `<span class="ok">${t("signin_done", { n: s.duids.length })}</span>`;
      log(t("signin_done", { n: s.duids.length }), "ok");
      await refreshStatus();
      await loadTvs(false);
      return;
    }
    if (s.status === "error") {
      el.innerHTML = `<span class="bad">${esc(t("signin_error", { msg: s.error?.message }))}</span>`;
      return;
    }
    setTimeout(poll, 2000);
  };
  poll();
}

function wire() {
  $("#discover").addEventListener("click", () => loadTvs(true));
  $("#add").addEventListener("click", async () => {
    try {
      upsert(await api("api/tvs", { method: "POST", json: { ip: $("#ip").value.trim() } }));
      $("#ip").value = "";
    } catch (err) {
      log(err.message, "bad");
    }
  });
  $("#tvs").addEventListener("click", (e) => {
    const button = e.target.closest("button[data-act]");
    if (button) tvAction(button.closest(".tv").dataset.ip, button.dataset.act);
  });
  $("#signin").addEventListener("click", startSignin);
  $("#signin-box").addEventListener("click", (e) => {
    const id = e.target.dataset?.copy;
    if (!id) return;
    if (copyText($("#" + id).textContent)) e.target.textContent = t("copied");
  });
  $("#show-import").addEventListener("click", () => $("#import-box").classList.toggle("hidden"));
  $("#show-export").addEventListener("click", () => $("#export-box").classList.toggle("hidden"));
  $("#import-box").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    try {
      await api("api/certs/import", { method: "POST", body: new FormData(form) });
      log(`${t(form.role.value)}: ${t("import_one")} OK`, "ok");
      form.reset();
      await refreshStatus();
      await loadTvs(false);
    } catch (err) {
      log(err.message, "bad");
    }
  });
  $("#export-box").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    try {
      const blob = await api("api/certs/export", { method: "POST", json: { role: form.role.value, password: form.password.value } });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `zenboard-${form.role.value}.p12`;
      a.click();
      form.reset();
    } catch (err) {
      log(err.message, "bad");
    }
  });
  $("#upload").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const r = await api("api/app/upload", { method: "POST", body: file });
      log(t("uploaded", { v: r.version }), "warn");
      await refreshStatus();
    } catch (err) {
      log(err.message, "bad");
    }
    e.target.value = "";
  });
}

async function main() {
  // Ingress is same-origin with the HA frontend, which keeps the user's language in
  // localStorage ("selectedLanguage", JSON-encoded). Fall back to the browser language.
  let lang = "";
  try {
    lang = JSON.parse(window.parent.localStorage.getItem("selectedLanguage") || "null") || "";
  } catch (_) {
    try { lang = JSON.parse(localStorage.getItem("selectedLanguage") || "null") || ""; } catch (_2) {}
  }
  if ((lang || navigator.language || "").toLowerCase().startsWith("pt")) {
    try {
      T = { ...EN, ...(await (await fetch("static/i18n/pt-BR.json")).json()) };
    } catch (_) {
      T = EN;
    }
  }
  translatePage();
  wire();
  await refreshStatus();
  await loadTvs(false);
  loadRelease();
  loadTvs(true);
}

main();
