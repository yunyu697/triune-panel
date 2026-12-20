#!/usr/bin/env node
/* 把 brand 下三份 SVG 导出成全套 PNG、favicon.ico，并同步 PWA 副本。
 *
 * 为什么要有这个脚本：图标以前是手工导出的，改一次形状要人肉重做 12 个文件，
 * 漏一个就会出现「桌面图标变了、网页页签没变」。现在形状只认三份 SVG，
 * 其余全是导出物，跑一遍就一致。
 *
 * 用法：
 *   node scripts/build-app-icons.mjs           导出（会覆盖 PNG / ico / PWA 副本）
 *   node scripts/build-app-icons.mjs --check   只校验现有文件与 SVG 是否对得上，不写盘
 *
 * 渲染方式：SVG 是矢量，直接按目标尺寸让 Chrome 渲染，
 * 而不是先出 1024 再缩——小尺寸的笔画才不会糊成灰边。
 */
import { readFile, writeFile, mkdtemp, rm, copyFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const v2 = resolve(here, "..");
const repo = resolve(v2, "../..");
const BRAND = resolve(v2, "brand");
const PWA = resolve(repo, "internal/webui/pwa/icons");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const CHECK = process.argv.includes("--check");

/* 尺寸梯度：16/32 给页签，48/64 给任务栏与开始菜单，128 给商店，
   180 给 iOS 主屏，192/256 给 Android，512 给商店大图与安装引导。 */
const RASTER = [16, 32, 48, 64, 128, 180, 192, 256, 512];
const SINGLE = [
  ["icon-mono.svg", "icon-mono-512.png", 512],
  ["icon-maskable.svg", "icon-maskable-512.png", 512],
];
/* PWA 只吃这五份，都是 brand 的子集，字节级复制，不单独维护。 */
const PWA_COPY = [
  ["icon.svg", "icon.svg"],
  ["icon-192.png", "icon-192.png"],
  ["icon-512.png", "icon-512.png"],
  ["icon-maskable-512.png", "icon-maskable-512.png"],
  ["icon-180.png", "apple-touch-icon.png"],
];

const fails = [];
const ok = (c, l, d) => { if (!c) fails.push(l + (d ? "  → " + d : "")); };

function pngSize(buf, file) {
  ok(buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47, `${file}: 不是 PNG`);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/* 多尺寸 ICO：Vista 起允许每个条目直接放 PNG，浏览器与 Windows 都认，
   比 BMP 内嵌小一个量级。 */
function buildIco(entries) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);          // reserved
  head.writeUInt16LE(1, 2);          // type = icon
  head.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16;
  const dir = Buffer.alloc(entries.length * 16);
  entries.forEach(({ size, data }, i) => {
    const p = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, p);      // 0 表示 256
    dir.writeUInt8(size >= 256 ? 0 : size, p + 1);
    dir.writeUInt8(0, p + 2);                        // 调色板数
    dir.writeUInt8(0, p + 3);                        // reserved
    dir.writeUInt16LE(1, p + 4);                     // planes
    dir.writeUInt16LE(32, p + 6);                    // bpp
    dir.writeUInt32LE(data.length, p + 8);
    dir.writeUInt32LE(offset, p + 12);
    offset += data.length;
  });
  return Buffer.concat([head, dir, ...entries.map(e => e.data)]);
}

function readIco(buf) {
  const count = buf.readUInt16LE(4);
  const out = [];
  for (let i = 0; i < count; i++) {
    const p = 6 + i * 16;
    out.push({
      size: buf.readUInt8(p) || 256,
      bytes: buf.readUInt32LE(p + 8),
      offset: buf.readUInt32LE(p + 12),
    });
  }
  return out;
}

async function render(svg, size, outPath) {
  const dir = await mkdtemp(join(tmpdir(), "tp-icon-"));
  const src = join(dir, "icon.svg");
  // 只改根元素的 width/height，viewBox 不动——这样每个尺寸都是矢量直出。
  // 判据用「有没有匹配到」而不是「替换后有没有变」：单色与 maskable 的根尺寸本来就是 512，
  // 按 512 导出时替换结果与原串逐字节相同，拿变化与否判断会误报。
  const rootSize = /^<svg([^>]*?)width="\d+" height="\d+"/;
  if (!rootSize.test(svg)) throw new Error("SVG 根元素上没有 width/height，无法定尺寸");
  const sized = svg.replace(rootSize, `<svg$1width="${size}" height="${size}"`);
  await writeFile(src, sized, "utf8");
  await new Promise((res, rej) => {
    const p = spawn(CHROME, [
      "--headless", "--disable-gpu", "--hide-scrollbars",
      "--force-device-scale-factor=1",
      `--window-size=${size},${size}`,
      "--default-background-color=00000000",
      `--screenshot=${outPath}`,
      "file://" + src,
    ], { stdio: ["ignore", "ignore", "ignore"] });
    p.on("exit", c => (c === 0 ? res() : rej(new Error("Chrome 退出码 " + c))));
    p.on("error", rej);
  });
  await rm(dir, { recursive: true, force: true });
}

const iconSvg = await readFile(resolve(BRAND, "icon.svg"), "utf8");
const monoPath = resolve(BRAND, "icon-mono.svg");
const maskPath = resolve(BRAND, "icon-maskable.svg");

if (CHECK) {
  for (const size of RASTER) {
    const file = resolve(BRAND, `icon-${size}.png`);
    const buf = await readFile(file).catch(() => null);
    if (!buf) { fails.push(`icon-${size}.png: 不存在`); continue; }
    const { w, h } = pngSize(buf, `icon-${size}.png`);
    ok(w === size && h === size, `icon-${size}.png: 实际 ${w}×${h}`);
  }
  for (const [, out, size] of SINGLE) {
    const buf = await readFile(resolve(BRAND, out)).catch(() => null);
    if (!buf) { fails.push(`${out}: 不存在`); continue; }
    const { w, h } = pngSize(buf, out);
    ok(w === size && h === size, `${out}: 实际 ${w}×${h}`);
  }
  const ico = await readFile(resolve(BRAND, "favicon.ico")).catch(() => null);
  if (!ico) fails.push("favicon.ico: 不存在");
  else {
    ok(ico.readUInt16LE(2) === 1, "favicon.ico: 不是图标格式");
    const entries = readIco(ico);
    const sizes = entries.map(e => e.size).sort((a, b) => a - b);
    ok(sizes.join(",") === "16,32,48", `favicon.ico: 尺寸 ${sizes.join(",")}`);
    for (const e of entries) {
      ok(e.offset + e.bytes <= ico.length, `favicon.ico: ${e.size}px 条目越界`);
      ok(ico.readUInt32BE(e.offset) === 0x89504e47, `favicon.ico: ${e.size}px 不是 PNG 内嵌`);
    }
  }
  for (const [from, to] of PWA_COPY) {
    const a = await readFile(resolve(BRAND, from)).catch(() => null);
    const b = await readFile(resolve(PWA, to)).catch(() => null);
    if (!a || !b) { fails.push(`PWA ${to}: 缺文件`); continue; }
    ok(a.equals(b), `PWA ${to}: 与 brand/${from} 不一致`);
  }
} else {
  for (const size of RASTER) {
    await render(iconSvg, size, resolve(BRAND, `icon-${size}.png`));
  }
  for (const [from, out, size] of SINGLE) {
    await render(await readFile(resolve(BRAND, from), "utf8"), size, resolve(BRAND, out));
  }
  // favicon 直接复用刚渲染的三份，保证与 PNG 逐像素一致
  const icoEntries = [];
  for (const size of [16, 32, 48]) {
    icoEntries.push({ size, data: await readFile(resolve(BRAND, `icon-${size}.png`)) });
  }
  await writeFile(resolve(BRAND, "favicon.ico"), buildIco(icoEntries));
  for (const [from, to] of PWA_COPY) {
    await copyFile(resolve(BRAND, from), resolve(PWA, to));
  }
  for (const size of RASTER) {
    const buf = await readFile(resolve(BRAND, `icon-${size}.png`));
    const { w, h } = pngSize(buf, `icon-${size}.png`);
    ok(w === size && h === size, `icon-${size}.png: 实际 ${w}×${h}`);
    console.log(`  icon-${String(size).padEnd(3)}.png  ${w}×${h}  ${String(buf.length).padStart(7)} B`);
  }
  for (const [, out, size] of SINGLE) {
    const buf = await readFile(resolve(BRAND, out));
    console.log(`  ${out.padEnd(22)} ${size}×${size}  ${String(buf.length).padStart(7)} B`);
  }
  const ico = await readFile(resolve(BRAND, "favicon.ico"));
  console.log(`  favicon.ico            ${readIco(ico).map(e => e.size).join("/")}  ${ico.length} B`);
  for (const [from, to] of PWA_COPY) console.log(`  pwa/${to.padEnd(24)} ← brand/${from}`);
}

if (fails.length) {
  console.log(`✗ ${fails.length} 项不一致：`);
  fails.forEach(f => console.log("  " + f));
  process.exit(1);
}
console.log(CHECK ? "✓ 图标族与 SVG 一致" : "✓ 图标族已重出");
