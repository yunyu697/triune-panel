#!/usr/bin/env node
/* 把 brand 下三份 SVG 导出成全套 PNG、favicon.ico，并同步 PWA 副本。
 *
 * 为什么要有这个脚本：图标以前是手工导出的，改一次形状要人肉重做 12 个文件，
 * 漏一个就会出现「桌面图标变了、网页页签没变」。现在形状只认三份 SVG，
 * 其余全是导出物，跑一遍就一致。
 *
 * 用法：
 *   node scripts/build-app-icons.mjs           导出（会覆盖 PNG / ico / PWA 副本 / 界面里的 .mark）
 *   node scripts/build-app-icons.mjs --check   只校验现有文件与 SVG 是否对得上，不写盘
 *
 * --check 除了「产物与 SVG 是否同源」，还量三件肉眼才会发现的事（都在 icon-512.png 的真像素上量）：
 *   G1 标记占比：包围盒宽 / 画布宽 ∈ [0.49, 0.55]——占比一大，花瓣就往画布边缘顶，看着散
 *   G2 标记居中：包围盒中心与画布中心偏移 ≤ 6px（512 画布），不会再出现「右边靠、上边飘」
 *   G3 中环填充率：半径 100px 一圈里白色像素 ≥ 62%、且是 3 个瓣——瓣间缝宽了这里会掉下来
 * 这三条正是用户指出的「图形占比大、三形之间很分散」，以前没有任何东西能拦住它。
 *
 * 渲染方式：SVG 是矢量，直接按目标尺寸让 Chrome 渲染，
 * 而不是先出 1024 再缩——小尺寸的笔画才不会糊成灰边。
 */
import { readFile, writeFile, mkdtemp, rm, copyFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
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

/* 界面里的品牌标记（侧栏、登录页）一直是手抄的 24 视口路径，图标改形后它不会跟着变——
   于是出现「桌面图标是新花瓣、界面里还是旧花瓣」。这里把它也变成导出物：
   取 icon.svg 的 mark:start 段，整体缩到 24 视口（1024 → 24 就是 0.0234375），
   所以界面标记与图标是同一份几何，占比也一致（51.8%）。 */
const UI_MARK = [
  [resolve(repo, "internal/webui/index.html")],
  ...["base", "hig", "m3", "ant"].map(s => [resolve(repo, "design/source/v2", s + ".html")]),
];
const UI_MARK_RE = /<div class="mark"><svg class="mark-svg"[\s\S]*?<\/svg><\/div>/g;

function markSegment(svg, file) {
  const m = svg.match(/<!--mark:start-->([\s\S]*?)<!--mark:end-->/);
  if (!m) throw new Error(`${file}: 没有 mark:start / mark:end 段，无法导出界面标记`);
  return m[1];
}
/* 去掉 fill 才能比较形状：三份 SVG 只允许填充色不同 */
const shapeOnly = s => s.replace(/\sfill="[^"]*"/g, "");

/* Chrome 截图是 8bit 的 RGB/RGBA，没有透明通道以外的花样；够用的最小 PNG 解码。 */
function decodePng(buf, file) {
  let p = 8, w = 0, h = 0, depth = 0, ctype = 0;
  const idat = [];
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ctype];
  if (!w || !ch) throw new Error(`${file}: 读不出 IHDR`);
  if (depth !== 8) throw new Error(`${file}: 只支持 8bit，实际 ${depth}bit`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * ch, out = Buffer.alloc(w * h * ch);
  let prev = Buffer.alloc(stride), pos = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[pos++];
    const cur = Buffer.from(raw.subarray(pos, pos + stride));
    pos += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0;
      if (f === 1) cur[x] = (cur[x] + a) & 255;
      else if (f === 2) cur[x] = (cur[x] + b) & 255;
      else if (f === 3) cur[x] = (cur[x] + ((a + b) >> 1)) & 255;
      else if (f === 4) {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        cur[x] = (cur[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    cur.copy(out, y * stride);
    prev = cur;
  }
  return { w, h, ch, data: out };
}

/* 白色标记的几何：包围盒占比、居中偏移、指定半径一圈的白色覆盖率与瓣数 */
function markGeometry(png) {
  const { w, h, ch, data } = png;
  const white = (x, y) => {
    const i = (y * w + x) * ch;
    if (ch === 4 && data[i + 3] < 160) return false;
    return data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235;
  };
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (white(x, y)) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) throw new Error("icon-512.png: 画面里没有白色标记");
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const ring = (r) => {
    let hit = 0, trans = 0, prev = false;
    for (let a = 0; a < 720; a++) {
      const th = (a / 720) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(th) * r), y = Math.round(cy + Math.sin(th) * r);
      const on = x >= 0 && y >= 0 && x < w && y < h && white(x, y);
      if (on) hit++;
      if (on !== prev) trans++;
      prev = on;
    }
    return { cover: hit / 720, lobes: Math.round(trans / 2) };
  };
  return {
    ratio: (x1 - x0 + 1) / w,
    dx: cx - w / 2, dy: cy - h / 2,
    ring: (r) => { const { cover, lobes } = ring(r); return { cover, lobes }; },
  };
}

/* G1 占比 / G2 居中 / G3 中环填充率——三条都在真实像素上量，导出后立刻自证，
   免得又出现「PNG 出来了但标记没画上去」这种只看文件大小看不出的错。 */
function geometryChecks(png) {
  const g = markGeometry(png);
  const ratio = +g.ratio.toFixed(3);
  const mid = g.ring(100);
  ok(ratio >= 0.49 && ratio <= 0.55, "G1 标记占比超出 0.49–0.55", `实际 ${ratio}`);
  ok(Math.abs(g.dx) <= 6 && Math.abs(g.dy) <= 6, "G2 标记没对准画布中心",
    `偏移 dx=${g.dx.toFixed(1)} dy=${g.dy.toFixed(1)}`);
  ok(mid.cover >= 0.62 && mid.lobes === 3, "G3 中环太稀：花瓣之间的缝被拉开了",
    `半径100 覆盖率 ${(mid.cover * 100).toFixed(1)}% / ${mid.lobes} 瓣`);
  return { ratio, dx: g.dx, dy: g.dy, mid };
}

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

const brandMark = markSegment(iconSvg, "brand/icon.svg");
const uiMark = () => `<div class="mark"><svg class="mark-svg" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><g transform="scale(0.0234375)">${brandMark.replace(/fill="#fff"/, 'fill="currentColor"')}</g></svg></div>`;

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

  // 三份 SVG 必须是同一段形状：只允许填充色不同，否则「桌面图标与单色版不是一枚标记」
  const monoMark = markSegment(await readFile(monoPath, "utf8"), "brand/icon-mono.svg");
  const maskMark = markSegment(await readFile(maskPath, "utf8"), "brand/icon-maskable.svg");
  ok(shapeOnly(monoMark) === shapeOnly(brandMark), "brand/icon-mono.svg: 标记几何与 icon.svg 不同");
  ok(shapeOnly(maskMark).includes(shapeOnly(brandMark)), "brand/icon-maskable.svg: 标记几何与 icon.svg 不同");

  // G1–G3：在 icon-512.png 的真像素上量占比 / 居中 / 中环填充率
  const geom = geometryChecks(decodePng(await readFile(resolve(BRAND, "icon-512.png")), "icon-512.png"));
  console.log(`  标记占比 ${geom.ratio}  居中偏移 ${geom.dx.toFixed(1)},${geom.dy.toFixed(1)}  中环 ${(geom.mid.cover * 100).toFixed(1)}% / ${geom.mid.lobes} 瓣`);

  // 界面标记必须与 icon.svg 同源
  for (const [file] of UI_MARK) {
    const html = await readFile(file, "utf8").catch(() => null);
    if (html === null) { fails.push(`${file.split("/").slice(-2).join("/")}: 缺文件`); continue; }
    const hits = html.match(UI_MARK_RE) || [];
    ok(hits.length > 0, `${file.split("/").pop()}: 找不到 .mark 标记`);
    hits.forEach((h, i) => ok(h === uiMark(), `${file.split("/").pop()}: 第 ${i + 1} 个 .mark 与 icon.svg 不同源`));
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
  // 导出完立刻自证：SVG 写坏（注释里混进双连字符、标记没画上去）在文件大小上看不出来，这里会红
  const g2 = geometryChecks(decodePng(await readFile(resolve(BRAND, "icon-512.png")), "icon-512.png"));
  console.log(`  标记占比 ${g2.ratio}  居中偏移 ${g2.dx.toFixed(1)},${g2.dy.toFixed(1)}  中环 ${(g2.mid.cover * 100).toFixed(1)}% / ${g2.mid.lobes} 瓣`);
  for (const [file] of UI_MARK) {
    const html = await readFile(file, "utf8");
    const before = (html.match(UI_MARK_RE) || []).length;
    ok(before > 0, `${file.split("/").pop()}: 找不到 .mark 标记`);
    await writeFile(file, html.replace(UI_MARK_RE, uiMark()), "utf8");
    console.log(`  ${file.replace(repo + "/", "").padEnd(30)} .mark × ${before}`);
  }
}

if (fails.length) {
  console.log(`✗ ${fails.length} 项不一致：`);
  fails.forEach(f => console.log("  " + f));
  process.exit(1);
}
console.log(CHECK ? "✓ 图标族与 SVG 一致" : "✓ 图标族已重出");
