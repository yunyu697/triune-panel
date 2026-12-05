#!/usr/bin/env node
/* 冻结 self-baseline 设计基准。
 *
 * 为什么是 self-baseline：项目没有全应用定稿设计稿，`design/source/*.html`
 * 只是 2026-11-29 的组件陈列样张（根容器 235×44），过不了 DPP §4 P1。
 * 这里把当前三皮肤的可交互稿（design/v2/panel.html）按皮肤冻结成三份静态
 * 设计文件，作为回归基准；它不是外部设计稿，DEVIATIONS.md 里明确标注。
 *
 * 用法：
 *   node design/v2/scripts/freeze-baseline.mjs          # 写 design/source/v2/
 *   node design/v2/scripts/freeze-baseline.mjs --check  # 只校验是否与当前稿一致
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const V2 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = path.resolve(V2, "..", "..");
const SRC = path.join(V2, "panel.html");
const OUT = path.join(ROOT, "design", "source", "v2");
const SKINS = ["base", "hig", "m3", "ant"];
const check = process.argv.includes("--check");

if (!fs.existsSync(SRC)) {
  console.error("✗ 缺少 design/v2/panel.html，先跑 node design/v2/scripts/build-preview.mjs");
  process.exit(2);
}
const html = fs.readFileSync(SRC, "utf8");
const stamp = new Date().toISOString().slice(0, 10);

const made = {};
for (const skin of SKINS) {
  const boot = `<script>try{localStorage.setItem("triune_skin",${JSON.stringify(skin)})}catch(e){}</script>`;
  const body = html.includes("<head>")
    ? html.replace("<head>", `<head>${boot}`)
    : boot + html;
  const file = path.join(OUT, `${skin}.html`);
  const sha = crypto.createHash("sha256").update(body).digest("hex");
  made[skin] = { file, sha, size: Buffer.byteLength(body) };
  if (check) {
    if (!fs.existsSync(file)) { console.error(`✗ 缺少 ${path.relative(ROOT, file)}`); process.exit(1); }
    const cur = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    if (cur !== sha) { console.error(`✗ ${skin}.html 与当前 panel.html 不一致（重新冻结后需跑合同）`); process.exit(1); }
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(file, body);
  }
}

const manifest = {
  baseline: "self",
  frozenAt: stamp,
  source: "design/v2/panel.html",
  note: "当前实现冻结成的回归基准，不是外部定稿设计稿；详见 design/DEVIATIONS.md",
  files: Object.fromEntries(SKINS.map(s => [`${s}.html`, { sha256: made[s].sha, bytes: made[s].size }])),
};
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
for (const s of SKINS) console.log(`${check ? "ok" : "✓"}  ${s}.html  ${(made[s].size / 1024).toFixed(0)} KB  ${made[s].sha.slice(0, 12)}…`);
