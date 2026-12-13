// Builds app/ (the .wgt folder). `node build.mjs --dev`: app/ loads code pushed by dev.mjs (no reinstall).
import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const dev = process.argv.includes("--dev");
rmSync("app", { recursive: true, force: true });
mkdirSync("app");
await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  minify: !dev,
  target: "chrome63",
  format: "iife",
  outfile: "app/main.js",
  logLevel: "warning",
  nodePaths: ["node_modules"], // for core/
});
cpSync("config.xml", "app/config.xml");
cpSync("icon.png", "app/icon.png");
const html = readFileSync("index.html", "utf8");
writeFileSync("app/index.html", dev ? html.replace('<script src="main.js"></script>', '<script src="dev.js"></script>') : html);
if (dev) cpSync("dev.js", "app/dev.js");
console.log("app/ ready", dev ? "(dev)" : "", readFileSync("app/main.js").length, "bytes");
