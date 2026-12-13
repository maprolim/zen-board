// Development on the TV over remote DevTools, without reinstalling (needs the dev build installed once).
//   node dev.mjs <port> push            build and run the new code on the TV (kept until "unpush")
//   node dev.mjs <port> unpush          back to the installed code
//   node dev.mjs <port> eval "<js>"     run JS in the app, print the result
//   node dev.mjs <port> key <code>...   press remote keys (37-40 arrows, 13 OK, 10009 Back)
//   node dev.mjs <port> logs [s]        print the app's console for s seconds (default 10)
// Port: `sdb shell 0 debug ZenBoardTV.ZenBoard` prints it; then `sdb forward tcp:<port> tcp:<port>`.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [port, cmd, ...args] = process.argv.slice(2);
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.method === "Runtime.consoleAPICalled")
    console.log("tv:", msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(" "));
  if (msg.method === "Runtime.exceptionThrown") console.log("tv ERROR:", JSON.stringify(msg.params.exceptionDetails).slice(0, 800));
  pending.get(msg.id)?.(msg);
};
const send = (method, params = {}) =>
  new Promise((ok) => {
    pending.set(++id, ok);
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => ok({ error: "timeout " + method }), 8000); // never hang on a TV that does not answer
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.exceptionDetails ? "ERROR " + JSON.stringify(r.result.exceptionDetails).slice(0, 800) : r.result?.result?.value;
};
const wait = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
await new Promise((ok) => (ws.onopen = ok));

if (cmd === "push") {
  execSync("node build.mjs --dev", { stdio: "inherit" });
  const code = readFileSync("app/main.js", "utf8");
  await send("Runtime.enable");
  console.log(await evaluate(`localStorage.setItem("zb_dev", ${JSON.stringify(code)}); setTimeout(() => location.reload(), 50); "pushed"`));
  await wait(Number(args[0] || 6));
} else if (cmd === "unpush") {
  console.log(await evaluate(`localStorage.removeItem("zb_dev"); location.reload(); "ok"`));
} else if (cmd === "eval") {
  console.log(JSON.stringify(await evaluate(args.join(" ")), null, 1));
} else if (cmd === "key") {
  // Keys are scheduled inside the app and read back later: an evaluate that waits on a key handler
  // (Back, above all) can stall on the TV, and Input.dispatchKeyEvent gets no reply there.
  const codes = args.map(Number);
  await evaluate(`window.__keys = []; (function next(list) {
    if (!list.length) return;
    const code = list[0], e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "keyCode", { get: () => code });
    (document.activeElement || document.body).dispatchEvent(e);
    setTimeout(() => {
      const a = document.activeElement, r = a.getBoundingClientRect(), s = document.querySelector(".zb-safe");
      window.__keys.push(code + ": " + (a.innerText || a.tagName).split("\\n").join(" / ").slice(0, 30) + " @" + Math.round(r.left) + "," + Math.round(r.top) + (s ? " scroll=" + Math.round(s.scrollTop) : "") + (document.querySelector(".zb-modal") ? " [janela]" : ""));
      next(list.slice(1));
    }, 250);
  })(${JSON.stringify(codes)}); 1`);
  await wait(codes.length * 0.3 + 0.5);
  console.log(await evaluate(`window.__keys.join("\\n")`));
} else if (cmd === "logs") {
  await send("Runtime.enable");
  await wait(Number(args[0] || 10));
}
ws.close();
