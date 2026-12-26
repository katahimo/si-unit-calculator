// Chrome 拡張のビルド。`pnpm extension:build` で extension/dist に展開版、`pnpm extension:zip` で
// ウェブストアへ出す zip も作る。計算は lib/ をそのまま束ねるので、アプリと答えが食い違わない。
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { zipSync } from "fflate";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "dist");
const { themeColors } = createRequire(import.meta.url)("../theme.config.js");

rmSync(dist, { force: true, recursive: true });
mkdirSync(dist, { recursive: true });
cpSync(path.join(here, "public"), dist, { recursive: true });

// 配色はアプリの theme.config.js が唯一の情報源。
const variables = Object.entries(themeColors).map(([name, { dark, light }]) => `  --${name}: light-dark(${light}, ${dark});`);
writeFileSync(path.join(dist, "theme.css"), `:root {\n  color-scheme: light dark;\n${variables.join("\n")}\n}\n`);

await build({
  alias: { "@": path.join(here, "..") },
  bundle: true,
  charset: "utf8",
  define: { "process.env.NODE_ENV": '"production"' },
  entryPoints: { background: path.join(here, "src/background.ts"), panel: path.join(here, "src/main.tsx") },
  format: "iife",
  jsx: "automatic",
  logLevel: "info",
  minify: true,
  outdir: dist,
  target: "chrome123",
  tsconfigRaw: {},
});

if (process.argv.includes("--zip")) {
  const { version } = JSON.parse(readFileSync(path.join(dist, "manifest.json"), "utf8"));
  const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  const contents = Object.fromEntries(files.map((entry) => {
    const file = path.join(entry.parentPath, entry.name);
    return [path.relative(dist, file).split(path.sep).join("/"), readFileSync(file)];
  }));
  const target = path.join(here, `unitcalc-extension-${version}.zip`);
  writeFileSync(target, zipSync(contents, { level: 9 }));
  console.log(`zip: ${target}`);
}
