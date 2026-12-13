// Usage: node cdp.mjs <port>  (after `sdb forward tcp:<port> tcp:<port>`)
// Reads the app's window.__report and saves a screenshot in shots/.
import { mkdirSync, writeFileSync } from "node:fs";

const port = process.argv[2];
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  pending.get(msg.id)?.(msg);
};
const send = (method, params = {}, ms = 20000) =>
  new Promise((ok) => {
    pending.set(++id, ok);
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => ok({ error: `timeout ${ms} ms in ${method}` }), ms);
  });
await new Promise((ok) => (ws.onopen = ok));

const r = await send("Runtime.evaluate", { expression: "JSON.stringify(window.__report)", returnByValue: true });
mkdirSync("shots", { recursive: true });
const report = r.result?.result?.value ?? JSON.stringify(r);
writeFileSync("shots/report.json", report);
console.log(report);

await send("Page.enable");
await send("Page.bringToFront");
const shot = await send("Page.captureScreenshot", { format: "png" }, 30000);
if (shot.result?.data) {
  const f = `shots/tv-${Date.now()}.png`;
  writeFileSync(f, Buffer.from(shot.result.data, "base64"));
  console.log("screenshot:", f);
} else console.log("screenshot failed:", JSON.stringify(shot.error ?? shot));
ws.close();
