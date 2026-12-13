// Builds app/ (the .wgt folder). Reads config.local.json, which stays outside git (it has the token).
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";

const cfg = existsSync("config.local.json") ? JSON.parse(readFileSync("config.local.json", "utf8")) : {};
rmSync("app", { recursive: true, force: true });
mkdirSync("app");
await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  target: "chrome63",
  format: "iife",
  outfile: "app/main.js",
  define: { __CONFIG__: JSON.stringify({ haUrl: "", token: "", streamUrl: "", camera: "", ...cfg }) },
});
for (const f of ["index.html", "config.xml"]) cpSync(f, "app/" + f);
console.log("app/ ready", cfg.token ? "(with token)" : "(NO token)");
