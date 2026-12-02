/* Mega Flag web app: user interface and visualisations.
 * The algorithms themselves are in core.js (a port of the Python project). */
(() => {
"use strict";

const DB = window.MEGAFLAG_DB;
const GALLERY = window.MEGAFLAG_GALLERY || [];
const core = MegaFlagCore();
const { SIDES, NAMES, LEVELS, DEFAULT_PARAMS } = core;
const ALL_CODES = Object.keys(DB.flags);
const PAL = DB.palette;                                    // name -> [r, g, b]
const LETTER_TO_NAME = Object.fromEntries(Object.entries(DB.letters).map(([n, l]) => [l, n]));
const GAP = "#808080";                                     // render.py GAP_COLOUR
const LEVEL_INFO = { loose: "7 colours", medium: "9 colours", strict: "11 colours" };
const OPP = core.OPPOSITE;

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(k));
  return e;
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const rgbCss = n => n === core.NONE ? "transparent" : `rgb(${PAL[n].join(",")})`;
const fmt = n => n.toLocaleString("en-US");
const Fictional = MegaFlagFictional(core, PAL, {
  gridOf: c => fdata(c) && fdata(c).grid,
  nameOf: c => DB.flags[c] ? DB.flags[c].name : c,
  drawReal: (ctx, c, x, y, w, h, style) => drawFlag(ctx, c, style, x, y, w, h),
});
const name = c => DB.flags[c] ? DB.flags[c].name : Fictional.isFake(c) && Fictional.get(c) ? Fictional.get(c).name : c;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function canvas(w, hgt) { const c = document.createElement("canvas"); c.width = w; c.height = hgt; return c; }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function rafThrottle(fn) {
  let queued = false;
  return () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fn(); }); };
}
function download(filename, blobOrUrl) {
  const url = typeof blobOrUrl === "string" ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  const a = h("a", { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  if (typeof blobOrUrl !== "string") setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* tooltip */
const tip = $("#tooltip");
function showTip(html, ev) {
  tip.innerHTML = html;
  tip.classList.add("show");
  const pad = 14, r = tip.getBoundingClientRect();
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
function hideTip() { tip.classList.remove("show"); }

/* ------------------------------------------------------------------ */
/* state                                                               */
/* ------------------------------------------------------------------ */
const state = {
  set: "iso",
  strictness: "loose",
  params: { ...DEFAULT_PARAMS },
  paramsVersion: 0,
  appliedParams: { ...DEFAULT_PARAMS },   // parameters the edges in use were extracted with
  custom: null,        // re-extracted flag data {code: {edges, colors, grid}} or null
  customId: 0,
  customDiff: 0,
  tolerance: DEFAULT_PARAMS.tolerance,
  allowSelf: true,
  selected: "fr",
  tab: "search",
};
/* The reference edges with corner wedges dropped (see core.dropCornerWedges): data/shallow.js
   holds every edge read again at half the inset by tools/shallow_edges.py. */
const SHALLOW = window.MEGAFLAG_SHALLOW || {};
const WEDGED = {};
for (const [c, f] of Object.entries(DB.flags)) {
  if (!SHALLOW[c]) { WEDGED[c] = f; continue; }
  const edges = {};
  for (const l of Object.keys(f.edges)) {
    edges[l] = {};
    for (const s of Object.keys(f.edges[l])) edges[l][s] = core.dropCornerWedges(f.edges[l][s], SHALLOW[c][l] && SHALLOW[c][l][s]);
  }
  WEDGED[c] = { ...f, edges };
}
const refData = c => (state.appliedParams.cornerWedges ? WEDGED : DB.flags)[c];
const fdata = c => (state.custom && state.custom[c]) || refData(c);
const edgesOf = (c, lvl) => fdata(c).edges[lvl];
const setCodes = () => DB.sets[state.set];

const adjCache = new Map();
function adjKey(level) {
  return [state.custom ? "c" + state.customId : "ref" + (state.appliedParams.cornerWedges ? "w" : ""), level, state.tolerance, state.allowSelf].join("|");
}
function fullAdj(level = state.strictness) {
  const key = adjKey(level);
  if (!adjCache.has(key)) {
    if (adjCache.size > 24) adjCache.clear();
    adjCache.set(key, core.buildAdjacency(ALL_CODES, c => edgesOf(c, level), state.tolerance, state.allowSelf));
  }
  return adjCache.get(key);
}
function setAdj() {
  const key = adjKey(state.strictness) + "|" + state.set;
  if (!adjCache.has(key)) adjCache.set(key, core.restrict(fullAdj(), new Set(setCodes())));
  return adjCache.get(key);
}
function neighbourCount(adj, c) {
  const s = new Set();
  for (const side of SIDES) for (const o of adj[c][side]) s.add(o);
  return s.size;
}

/* ------------------------------------------------------------------ */
/* images: loading, fitting to the 3:2 tile, simplified rendering      */
/* ------------------------------------------------------------------ */
const imgPromises = new Map();
const imgReady = new Map();
let canRead = null;                   // can pixels be read back? (false on file://)
const fileOf = c => DB.flags[c].image || c;

function loadImg(c) {
  const file = fileOf(c);
  if (!imgPromises.has(file)) {
    imgPromises.set(file, new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => {
        if (canRead === null) {
          try { const t = canvas(1, 1).getContext("2d"); t.drawImage(im, 0, 0, 1, 1); t.getImageData(0, 0, 1, 1); canRead = true; }
          catch (e) { canRead = false; onCannotRead(); }
        }
        imgReady.set(file, im);
        resolve(im);
      };
      im.onerror = () => reject(new Error("cannot load " + file));
      im.src = `data/flags/${file}.png`;
    }));
  }
  return imgPromises.get(file);
}
async function ensureImgs(codes) {
  await Promise.all([...new Set(codes)].filter(c => c && DB.flags[c]).map(c => loadImg(c).catch(() => null)));
}

/* trim transparent margins + detect shaped flags (flag_db.trim / is_shaped) */
const geomCache = new Map();
function geom(c) {
  const file = fileOf(c);
  if (geomCache.has(file)) return geomCache.get(file);
  const im = imgReady.get(file);
  let g = { bx: 0, by: 0, bw: im.naturalWidth, bh: im.naturalHeight, shaped: !!DB.flags[c].shaped };
  if (canRead) {
    const W = im.naturalWidth, H = im.naturalHeight;
    const cv = canvas(W, H), ctx = cv.getContext("2d");
    ctx.drawImage(im, 0, 0);
    const a = ctx.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (a[(y * W + x) * 4 + 3] >= 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 >= 0) g = { bx: x0, by: y0, bw: x1 - x0 + 1, bh: y1 - y0 + 1 };
    const k = Math.max(2, Math.floor(Math.min(g.bw, g.bh) / 100));
    let n = 0, transparent = 0;
    const alpha = (x, y) => a[((g.by + y) * W + g.bx + x) * 4 + 3];
    for (let x = 0; x < g.bw; x++) { for (const y of [k, g.bh - 1 - k]) { n++; if (alpha(x, y) < 128) transparent++; } }
    for (let y = 0; y < g.bh; y++) { for (const x of [k, g.bw - 1 - k]) { n++; if (alpha(x, y) < 128) transparent++; } }
    g.shaped = transparent / n > 0.05;
  }
  geomCache.set(file, g);
  return g;
}

/* fit_to_canvas: stretch to the tile; shaped flags keep their proportions, left-aligned */
function drawFitted(ctx, c, x, y, w, hgt) {
  const im = imgReady.get(fileOf(c));
  if (!im) return;
  const g = geom(c);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const ww = g.shaped ? Math.min(w, Math.round(g.bw * hgt / g.bh)) : w;
  ctx.drawImage(im, g.bx, g.by, g.bw, g.bh, x, y, ww, hgt);
}
function fittedImageData(c, w, hgt) {
  const cv = canvas(w, hgt), ctx = cv.getContext("2d", { willReadFrequently: true });
  drawFitted(ctx, c, 0, 0, w, hgt);
  return ctx.getImageData(0, 0, w, hgt);
}
function paintClasses(cls, w, hgt, level) {
  const lut = core.foldLut(level);
  const rgba = [...NAMES.map(n => [...PAL[n], 255]), [0, 0, 0, 0]];
  const cv = canvas(w, hgt), ctx = cv.getContext("2d");
  const img = ctx.createImageData(w, hgt), d = img.data;
  for (let p = 0; p < cls.length; p++) {
    const col = rgba[lut[cls[p]]];
    d[p * 4] = col[0]; d[p * 4 + 1] = col[1]; d[p * 4 + 2] = col[2]; d[p * 4 + 3] = col[3];
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

const tileCache = new Map();
function pixelCanvas(c, level) {
  const key = `px|${c}|${level}|${state.custom ? state.customId : "ref"}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const grid = fdata(c).grid;
  const cv = canvas(grid[0].length, grid.length), ctx = cv.getContext("2d");
  const img = ctx.createImageData(cv.width, cv.height), d = img.data;
  let p = 0;
  for (const row of grid) for (const ch of row) {
    const n = LETTER_TO_NAME[ch];
    if (n === core.NONE) { d[p + 3] = 0; }
    else { const col = PAL[core.fold(n, level)]; d[p] = col[0]; d[p + 1] = col[1]; d[p + 2] = col[2]; d[p + 3] = 255; }
    p += 4;
  }
  ctx.putImageData(img, 0, 0);
  tileCache.set(key, cv);
  return cv;
}
function simplifiedCanvas(c, w, hgt, level) {
  const key = `s|${c}|${w}|${hgt}|${level}|${state.paramsVersion}`;
  if (tileCache.has(key)) return tileCache.get(key);
  if (tileCache.size > 3000) tileCache.clear();
  const data = fittedImageData(c, w, hgt);
  const cv = paintClasses(core.classifyPixels(data.data, state.params), w, hgt, level);
  tileCache.set(key, cv);
  return cv;
}
/** Draw one flag tile; images must already be loaded (ensureImgs). */
function drawFlag(ctx, c, style, x, y, w, hgt, level = state.strictness) {
  if (Fictional.isFake(c)) { Fictional.draw(ctx, c, x, y, w, hgt, style); return; }
  if (style === "pixel" || (style === "simplified" && !canRead)) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(pixelCanvas(c, level), x, y, w, hgt);
    ctx.imageSmoothingEnabled = true;
  } else if (style === "simplified") {
    ctx.drawImage(simplifiedCanvas(c, Math.max(1, Math.round(w)), Math.max(1, Math.round(hgt)), level), x, y, w, hgt);
  } else {
    drawFitted(ctx, c, x, y, w, hgt);
  }
}
async function flagThumb(c, style, w = 150, hgt = 100, level) {
  const cv = canvas(w, hgt);
  if (style !== "pixel") await ensureImgs([c]);
  drawFlag(cv.getContext("2d"), c, style, 0, 0, w, hgt, level);
  return cv;
}
function miniFlag(c, onClick, onHover) {
  const cv = canvas(48, 32);
  flagThumb(c, "original", 48, 32).then(t => cv.getContext("2d").drawImage(t, 0, 0));
  const e = h("div", { class: "mini", title: `${name(c)} (${c})` }, cv, c);
  if (onClick) e.addEventListener("click", () => onClick(c));
  if (onHover) {
    e.addEventListener("mouseenter", () => onHover(c));
  }
  return e;
}

function onCannotRead() {
  const msg = "This page was opened from disk, so the browser does not let it read image pixels. " +
    "The simplified views use the stored 24×36 pixel grid, and re-extraction is off. " +
    "Open the page through a web server (GitHub Pages, or `python -m http.server`) to use them.";
  const p = $("#c-apply-msg");
  p.textContent = msg;
  $("#c-apply").disabled = true;
}

/* ------------------------------------------------------------------ */
/* small SVG chart kit                                                 */
/* ------------------------------------------------------------------ */
const SVGNS = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function niceStep(max, target = 5) {
  const raw = Math.max(max, 1) / target, p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}
function barPath(x, y, w, hh, r) {
  r = Math.max(0, Math.min(r, w / 2, hh));
  return `M${x},${y + hh}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hh}Z`;
}
const chartRedraws = new Map();
window.addEventListener("resize", debounce(() => chartRedraws.forEach(fn => fn()), 150));

/** Vertical bar chart. items: [{value, ...}]. */
function barChart(container, items, o) {
  const draw = () => {
    container.innerHTML = "";
    const W = Math.max(container.clientWidth, 260), H = o.height || 200;
    const m = { l: 40, r: 8, t: 10, b: o.xTitle ? 38 : 24 };
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, height: H }, container);
    const max = o.yMax || Math.max(1, ...items.map(d => d.value));
    const step = niceStep(max, 4), top = Math.ceil(max / step) * step;
    const y = v => m.t + (H - m.t - m.b) * (1 - v / top);
    const g = s("g", { class: "grid" }, svg), ax = s("g", { class: "axis" }, svg);
    for (let v = 0; v <= top + 1e-9; v += step) {
      s("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, g);
      s("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end" }, ax).textContent = fmt(Math.round(v));
    }
    s("line", { x1: m.l, x2: W - m.r, y1: y(0), y2: y(0) }, ax);
    const n = Math.max(items.length, 1), band = (W - m.l - m.r) / n;
    const gap = band > 8 ? 2 : band > 3 ? 1 : 0, bw = Math.max(band - gap, 0.6);
    items.forEach((d, i) => {
      const x = m.l + i * band + gap / 2;
      if (d.value > 0) s("path", { d: barPath(x, y(d.value), bw, y(0) - y(d.value), bw > 6 ? 4 : 0), fill: o.fill ? o.fill(d, i) : "var(--accent)" }, svg);
      const hit = s("rect", { x: m.l + i * band, y: m.t, width: band, height: H - m.t - m.b, fill: "transparent", style: o.onClick ? "cursor:pointer" : "" }, svg);
      hit.addEventListener("mousemove", ev => o.tip && showTip(o.tip(d, i), ev));
      hit.addEventListener("mouseleave", hideTip);
      if (o.onClick) hit.addEventListener("click", () => o.onClick(d, i));
    });
    (o.xLabels || []).forEach(({ i, label }) => {
      s("text", { x: m.l + (i + 0.5) * band, y: H - m.b + 15, "text-anchor": "middle" }, ax).textContent = label;
    });
    if (o.xTitle) s("text", { x: m.l + (W - m.l - m.r) / 2, y: H - 4, "text-anchor": "middle" }, ax).textContent = o.xTitle;
  };
  draw();
  chartRedraws.set(container, draw);
}

/** Line chart, series: [{name, color, values}]. Returns {setMarker(i)}. */
function lineChart(container, series, o) {
  let marker = 0, svg, markLine, W, H, m, x, n;
  const draw = () => {
    container.innerHTML = "";
    const legend = h("div", { class: "legend" }, series.map(sr => h("span", null, h("i", { class: "line", style: `background:${sr.color}` }), sr.name)));
    container.append(legend);
    W = Math.max(container.clientWidth, 260); H = o.height || 170;
    m = { l: 40, r: 10, t: 10, b: 30 };
    svg = s("svg", { viewBox: `0 0 ${W} ${H}`, height: H }, container);
    n = Math.max(...series.map(sr => sr.values.length));
    const max = Math.max(1, ...series.flatMap(sr => sr.values));
    const step = niceStep(max, 4), top = Math.ceil(max / step) * step;
    x = i => m.l + (W - m.l - m.r) * (n <= 1 ? 0 : i / (n - 1));
    const y = v => m.t + (H - m.t - m.b) * (1 - v / top);
    const g = s("g", { class: "grid" }, svg), ax = s("g", { class: "axis" }, svg);
    for (let v = 0; v <= top + 1e-9; v += step) {
      s("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, g);
      s("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end" }, ax).textContent = v;
    }
    s("text", { x: m.l, y: H - 8, "text-anchor": "start" }, ax).textContent = "step 1";
    s("text", { x: W - m.r, y: H - 8, "text-anchor": "end" }, ax).textContent = `step ${fmt(n)}`;
    if (o.xTitle) s("text", { x: (W + m.l) / 2, y: H - 8, "text-anchor": "middle" }, ax).textContent = o.xTitle;
    for (const sr of series) {
      // downsample long series to ~2 points per pixel
      const every = Math.max(1, Math.floor(sr.values.length / ((W - m.l - m.r) * 2)));
      let d = "";
      for (let i = 0; i < sr.values.length; i += every) d += (d ? "L" : "M") + x(i).toFixed(1) + "," + y(sr.values[i]).toFixed(1);
      s("path", { d, fill: "none", stroke: sr.color, "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    }
    markLine = s("line", { y1: m.t, y2: H - m.b, stroke: "var(--text)", "stroke-width": 1, "stroke-dasharray": "3 3" }, svg);
    const hover = s("line", { y1: m.t, y2: H - m.b, stroke: "var(--text-2)", "stroke-width": 1, opacity: 0 }, svg);
    const hit = s("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent", style: "cursor:pointer" }, svg);
    const idxAt = ev => {
      const r = svg.getBoundingClientRect();
      const px = (ev.clientX - r.left) * W / r.width;
      return Math.max(0, Math.min(n - 1, Math.round((px - m.l) / (W - m.l - m.r) * (n - 1))));
    };
    hit.addEventListener("mousemove", ev => {
      const i = idxAt(ev);
      hover.setAttribute("x1", x(i)); hover.setAttribute("x2", x(i)); hover.setAttribute("opacity", 1);
      showTip(o.tip(i), ev);
    });
    hit.addEventListener("mouseleave", () => { hover.setAttribute("opacity", 0); hideTip(); });
    hit.addEventListener("click", ev => o.onClick && o.onClick(idxAt(ev)));
    setMarker(marker);
  };
  function setMarker(i) {
    marker = i;
    if (markLine) { markLine.setAttribute("x1", x(i)); markLine.setAttribute("x2", x(i)); }
  }
  draw();
  chartRedraws.set(container, draw);
  return { setMarker };
}

/* ------------------------------------------------------------------ */
/* tabs and global controls                                            */
/* ------------------------------------------------------------------ */
const dirty = new Set(["flags", "colours", "matching", "search", "gallery"]);
const renderers = {};
function invalidate(...tabs) {
  (tabs.length ? tabs : Object.keys(renderers)).forEach(t => dirty.add(t));
  if (dirty.has(state.tab) && renderers[state.tab]) { dirty.delete(state.tab); renderers[state.tab](); }
}
function showTab(tab) {
  if (!renderers[tab] && tab !== "about") tab = "search";
  state.tab = tab;
  $$("#tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".tab").forEach(t => t.classList.toggle("active", t.id === "tab-" + tab));
  if (location.hash !== "#" + tab) history.replaceState(null, "", "#" + tab);
  if (dirty.has(tab) && renderers[tab]) { dirty.delete(tab); renderers[tab](); }
  chartRedraws.forEach((fn, el) => { if (el.closest(".tab.active")) fn(); });
}
$$("#tabs button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));
$$(".back-to-search").forEach(b => b.addEventListener("click", () => { showTab("search"); scrollTo(0, 0); }));
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));

function initGlobals() {
  const gs = $("#g-set"), gl = $("#g-strict");
  for (const [k, v] of Object.entries(DB.sets)) gs.append(h("option", { value: k }, `${k} (${v.length} flags)`));
  for (const l of LEVELS) gl.append(h("option", { value: l }, `${l} – ${LEVEL_INFO[l]}`));
  gs.value = state.set; gl.value = state.strictness;
  gs.addEventListener("change", () => { state.set = gs.value; fixSelected(); fillFlagSelects(); invalidate(); });
  gl.addEventListener("change", () => { state.strictness = gl.value; invalidate(); });
  updateSourceBadge();
}
function updateSourceBadge() {
  const b = $("#g-source");
  b.classList.toggle("custom", !!state.custom);
  b.textContent = state.custom
    ? `Edges: re-extracted in browser (${state.customDiff} differ)`
    : "Edges: reference database (Python)" + (state.appliedParams.cornerWedges ? ", corner wedges dropped" : "");
  $("#c-revert").hidden = !state.custom;
}
function fixSelected() {
  const codes = setCodes();
  if (!codes.includes(state.selected)) state.selected = codes.includes("fr") ? "fr" : codes[0];
}
function fillFlagSelects() {
  const codes = setCodes().slice().sort((a, b) => name(a).localeCompare(name(b)));
  for (const sel of $$(".flag-select")) {
    const keep = sel.value;
    sel.innerHTML = "";
    for (const c of codes) sel.append(h("option", { value: c }, `${name(c)} (${c})`));
    sel.value = codes.includes(keep) ? keep : state.selected;
  }
  $("#c-flag").value = state.selected;
  $("#m-flag").value = state.selected;
}
function selectFlag(c, tab) {
  state.selected = c;
  $("#c-flag").value = c; $("#m-flag").value = c;
  dirty.add("colours"); dirty.add("matching");
  if (tab) showTab(tab); else invalidate(state.tab);
}

/* ------------------------------------------------------------------ */
/* TAB 1: flags                                                        */
/* ------------------------------------------------------------------ */
let flagsStyle = "original", flagsToken = 0;
function initFlags() {
  $$("#flags-style button").forEach(b => b.addEventListener("click", () => {
    $$("#flags-style button").forEach(x => x.classList.toggle("on", x === b));
    flagsStyle = b.dataset.v; renderFlags();
  }));
  $("#flags-filter").addEventListener("input", debounce(renderFlags, 120));
  $("#flags-sort").addEventListener("change", renderFlags);
}
async function renderFlags() {
  const token = ++flagsToken;
  const q = $("#flags-filter").value.trim().toLowerCase();
  const adj = setAdj();
  let codes = setCodes().filter(c => !q || c.includes(q) || name(c).toLowerCase().includes(q));
  const sort = $("#flags-sort").value;
  const deg = Object.fromEntries(codes.map(c => [c, neighbourCount(adj, c)]));
  if (sort === "name") codes.sort((a, b) => name(a).localeCompare(name(b)));
  else if (sort === "degree") codes.sort((a, b) => deg[b] - deg[a] || (a < b ? -1 : 1));
  $("#flags-count").textContent = `${codes.length} flags`;
  const grid = $("#flags-grid");
  grid.innerHTML = "";
  const cards = codes.map(c => {
    const cv = canvas(150, 100);
    const card = h("div", { class: "flag-card", title: `${name(c)} – click for colours & edges` },
      cv,
      h("div", { class: "name" }, name(c)),
      h("div", { class: "code" }, h("span", null, c), h("span", { title: "different neighbours at these settings" }, `${deg[c]} nb`)),
      fdata(c).shaped ? h("span", { class: "badge" }, "shaped") : null);
    card.addEventListener("click", () => selectFlag(c, "colours"));
    grid.append(card);
    return [c, cv];
  });
  for (let i = 0; i < cards.length; i += 24) {
    if (token !== flagsToken) return;
    const batch = cards.slice(i, i + 24);
    if (flagsStyle !== "pixel") await ensureImgs(batch.map(b => b[0]));
    if (token !== flagsToken) return;
    for (const [c, cv] of batch) drawFlag(cv.getContext("2d"), c, flagsStyle, 0, 0, 150, 100);
    await sleep(0);
  }
}

/* ------------------------------------------------------------------ */
/* TAB 2: colours & edges                                              */
/* ------------------------------------------------------------------ */
const PARAM_SPEC = [
  ["Hue boundaries (degrees)", [
    ["hueOrange", "orange from", 0, 360, 1], ["hueYellow", "yellow from", 0, 360, 1],
    ["hueGreen", "green from", 0, 360, 1], ["hueBlue", "blue from", 0, 360, 1],
    ["huePurple", "purple from", 0, 360, 1], ["hueRed", "red again from", 0, 360, 1]]],
  ["Shades", [
    ["lightblueLum", "light blue: luminance >", 0, 1, 0.005], ["maroonV", "maroon: value <", 0, 1, 0.005],
    ["pinkV", "pink: value ≥", 0, 1, 0.005], ["pinkS", "pink: saturation <", 0, 1, 0.005]]],
  ["Greys", [
    ["greyS", "grey: saturation <", 0, 1, 0.005], ["whiteV", "white: value ≥", 0, 1, 0.005],
    ["blackV", "black: value <", 0, 1, 0.005]]],
  ["Edge reading", [
    ["edgeSamples", "samples per edge", 10, 400, 1], ["edgeInset", "inset from border", 0, 0.2, 0.005],
    ["shapedInset", "inset, shaped flags", 0, 0.2, 0.005], ["minRun", "shortest run kept", 0, 0.2, 0.005],
    ["minPartial", "shortest partial edge", 0, 1, 0.01],
    ["cornerWedges", "drop corner wedges (1 = on; Python: 0)", 0, 1, 1]]],
];
let colourView = null;   // {code, data, cls, shaped, extraction}

function initColours() {
  const box = $("#c-params");
  for (const [title, items] of PARAM_SPEC) {
    const grp = h("div", { class: "param-group" });
    const groupReset = h("button", { class: "reset-link", title: "Reset this group to the Python defaults",
      onclick: () => grp.querySelectorAll(".param").forEach(r => r._set(DEFAULT_PARAMS[r.dataset.key])) }, "↺ reset group");
    grp.append(h("h4", null, h("span", null, title), groupReset));
    grp._reset = groupReset;
    for (const [key, label, min, max, step] of items) {
      const range = h("input", { type: "range", min, max, step, value: state.params[key] });
      const num = h("input", { type: "number", min, max, step, value: +state.params[key].toFixed(4) });
      const reset = h("button", { class: "reset-one", title: `Reset to the Python default (${+DEFAULT_PARAMS[key].toFixed(4)})` }, "↺");
      const row = h("div", { class: "param", "data-key": key }, h("div", { class: "plabel" }, h("label", null, label), reset), num, range);
      const set = v => {
        if (!isFinite(v)) return;
        state.params[key] = v;
        range.value = v; num.value = +(+v).toFixed(4);
        state.paramsVersion++;
        // the reference database comes in both readings: no re-extraction needed
        if (key === "cornerWedges" && !state.custom && differs(v, state.appliedParams.cornerWedges)) {
          state.appliedParams.cornerWedges = v; tileCache.clear(); updateSourceBadge(); invalidate();
        }
        updateParamUI();
        paramsChanged();
      };
      range.addEventListener("input", () => set(+range.value));
      num.addEventListener("change", () => set(+num.value));
      reset.addEventListener("click", () => set(DEFAULT_PARAMS[key]));
      row._set = set;
      grp.append(row);
    }
    box.append(grp);
  }
  $("#c-reset").addEventListener("click", () => {
    $$("#c-params .param").forEach(r => r._set(DEFAULT_PARAMS[r.dataset.key]));
    if (state.custom) revertToReference();
  });
  $("#c-apply").addEventListener("click", reextractAll);
  $("#c-revert").addEventListener("click", revertToReference);
  updateParamUI();
  $("#c-flag").addEventListener("change", e => selectFlag(e.target.value));
  const step = d => {
    const codes = [...$("#c-flag").options].map(o => o.value);
    const i = codes.indexOf(state.selected);
    selectFlag(codes[(i + d + codes.length) % codes.length]);
  };
  $("#c-prev").addEventListener("click", () => step(-1));
  $("#c-next").addEventListener("click", () => step(1));
  $("#c-probe-hue").addEventListener("input", e => { probe.hue = +e.target.value; drawClassifier(); });
  for (const id of ["#c-orig", "#c-simp"]) {
    $(id).addEventListener("mousemove", onProbe);
  }
}
function revertToReference() {
  state.custom = null; state.customId++;
  state.appliedParams = { ...DEFAULT_PARAMS, cornerWedges: state.params.cornerWedges };
  $("#c-apply-msg").textContent = "Back to the reference database built by Python.";
  updateSourceBadge(); updateParamUI(); tileCache.clear(); invalidate();
}
const differs = (a, b) => Math.abs(a - b) > 1e-9;
/** parameters moved since the edges in use were extracted (preview only) */
const pendingParams = () => Object.keys(DEFAULT_PARAMS).filter(k => k !== "tolerance" && differs(state.params[k], state.appliedParams[k]));
function updateParamUI() {
  for (const row of $$("#c-params .param")) {
    const k = row.dataset.key;
    row.classList.toggle("changed", differs(state.params[k], DEFAULT_PARAMS[k]));
    row.classList.toggle("pending", differs(state.params[k], state.appliedParams[k]));
  }
  for (const grp of $$("#c-params .param-group")) grp._reset.hidden = !grp.querySelector(".param.changed");
  const anyChanged = Object.keys(DEFAULT_PARAMS).some(k => k !== "tolerance" && differs(state.params[k], DEFAULT_PARAMS[k]));
  $("#c-reset").disabled = !anyChanged && !state.custom;
  const pending = pendingParams();
  const note = $("#c-pending");
  note.hidden = !pending.length;
  if (pending.length) {
    note.innerHTML = `<b>Preview only.</b> ${pending.length} parameter${pending.length > 1 ? "s" : ""} changed (marked with a dot). ` +
      `The flag on the left uses them, but matching and search still use the ${state.custom ? "previously re-extracted" : "reference"} edges. ` +
      `Re-extract all flags (about 15 s) to use the new parameters.`;
  }
  const apply = $("#c-apply");
  if (canRead !== false) apply.disabled = !pending.length;
  apply.textContent = pending.length ? "Re-extract all flags with these parameters" : "Edges are up to date with these parameters";
  if (state.tab === "search") renderPipe();
}
const paramsChanged = rafThrottle(() => {
  dirty.add("flags"); dirty.add("gallery"); dirty.add("search");
  if (state.tab === "colours") renderColours();
});

async function renderColours() {
  const c = state.selected;
  $$(".lvl-name").forEach(e => { e.textContent = state.strictness; });
  const f = DB.flags[c];
  $("#c-meta").textContent = `${c} · sets: ${f.sets.join(", ")}${f.shaped ? " · shaped" : ""}${f.alias_of ? ` · same image as ${f.alias_of}` : ""} · original aspect ${f.original_aspect}`;
  await ensureImgs([c]);
  if (c !== state.selected) return;
  const W = 600, H = 400;
  const o = $("#c-orig").getContext("2d");
  o.clearRect(0, 0, W, H);
  drawFitted(o, c, 0, 0, W, H);
  const g = geom(c);
  let extraction, cls = null, data = null;
  if (canRead) {
    data = fittedImageData(c, W, H);
    cls = core.classifyPixels(data.data, state.params);
    extraction = core.extractFlag(cls, W, H, g.shaped, state.params);
  } else {
    extraction = fdata(c);
  }
  colourView = { code: c, data, cls, shaped: g.shaped, extraction };
  // simplified + sample points
  const sctx = $("#c-simp").getContext("2d");
  sctx.clearRect(0, 0, W, H);
  if (cls) sctx.drawImage(paintClasses(cls, W, H, state.strictness), 0, 0);
  else { sctx.imageSmoothingEnabled = false; sctx.drawImage(pixelCanvas(c, state.strictness), 0, 0, W, H); }
  const pts = core.edgeSamplePoints(W, H, g.shaped, state.params);
  sctx.lineWidth = 1;
  for (const side of SIDES) {
    for (const [x, y] of pts[side]) {
      sctx.beginPath(); sctx.arc(x + 0.5, y + 0.5, 2.4, 0, Math.PI * 2);
      sctx.fillStyle = "rgba(255,255,255,.95)"; sctx.fill();
      sctx.strokeStyle = "rgba(0,0,0,.75)"; sctx.stroke();
    }
  }
  drawEdgeDiagram(c, extraction.edges[state.strictness], cls ? paintClasses(cls, W, H, state.strictness) : pixelCanvas(c, state.strictness));
  renderRunsTable(c, extraction.edges);
  renderShare(extraction.colors);
  drawClassifier();
}

function edgeText(runs) {
  if (runs == null) return "none – nothing may touch this side";
  return runs.map(([col, a, b]) => `${col} ${a}–${b}`).join(", ");
}
function drawEdgeDiagram(c, edges, flagCanvas) {
  const box = $("#c-edges");
  box.innerHTML = "";
  const W = 680, H = 460, fx = 70, fy = 50, fw = 540, fh = 360, bt = 22, gap = 8;
  const cv = canvas(W, H);
  cv.style.width = "100%";
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(flagCanvas, fx, fy, fw, fh);
  ctx.strokeStyle = "#c9ccd3"; ctx.strokeRect(fx - 0.5, fy - 0.5, fw + 1, fh + 1);
  const hatch = (() => {
    const p = canvas(8, 8), pc = p.getContext("2d");
    pc.fillStyle = "#eef0f3"; pc.fillRect(0, 0, 8, 8);
    pc.strokeStyle = "#b5bbc6"; pc.beginPath(); pc.moveTo(0, 8); pc.lineTo(8, 0); pc.stroke();
    return ctx.createPattern(p, "repeat");
  })();
  const geomFor = {
    top: { x: fx, y: fy - gap - bt, len: fw, horiz: true },
    bottom: { x: fx, y: fy + fh + gap, len: fw, horiz: true },
    left: { x: fx - gap - bt, y: fy, len: fh, horiz: false },
    right: { x: fx + fw + gap, y: fy, len: fh, horiz: false },
  };
  const hits = [];
  ctx.font = "11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  for (const side of SIDES) {
    const gm = geomFor[side], runs = edges[side];
    const rect = (a, b) => gm.horiz ? [gm.x + a * gm.len, gm.y, (b - a) * gm.len, bt] : [gm.x, gm.y + a * gm.len, bt, (b - a) * gm.len];
    if (runs == null) {
      ctx.fillStyle = hatch; ctx.fillRect(...rect(0, 1));
      hits.push({ r: rect(0, 1), html: `<b>${side}</b>: no edge<br><span class="tt-muted">nothing may be placed on this side</span>` });
      ctx.fillStyle = "#5f6570"; ctx.textAlign = "center";
      const [x, y, w, hh] = rect(0, 1);
      ctx.save(); ctx.translate(x + w / 2, y + hh / 2); if (!gm.horiz) ctx.rotate(-Math.PI / 2);
      ctx.fillText("✕  nothing may touch this side", 0, 0); ctx.restore();
      continue;
    }
    const end = runs[runs.length - 1][2];
    if (end < 1) {
      ctx.fillStyle = hatch; ctx.fillRect(...rect(end, 1));
      hits.push({ r: rect(end, 1), html: `<b>${side}</b> ${end}–1: transparent<br><span class="tt-muted">partial edge: only the solid part has to match</span>` });
    }
    runs.forEach(([col, a, b], k) => {
      const r = rect(a, b);
      ctx.fillStyle = rgbCss(col);
      ctx.fillRect(r[0], r[1], r[2], r[3]);
      ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.strokeRect(r[0] + 0.5, r[1] + 0.5, r[2] - 1, r[3] - 1);
      hits.push({ r, html: `<b>${side}</b> run ${k + 1}: <b>${col}</b><br>${a} → ${b} <span class="tt-muted">(${Math.round((b - a) * 100)}% of the side)</span>` });
    });
    // boundary labels
    ctx.fillStyle = "#5f6570";
    const marks = runs.slice(0, -1).map(r => r[2]).concat(end < 1 ? [end] : []);
    for (const v of marks) {
      if (gm.horiz) {
        ctx.textAlign = "center";
        const x = gm.x + v * gm.len, y = side === "top" ? gm.y - 9 : gm.y + bt + 10;
        ctx.fillText(v.toFixed(3), x, y);
        ctx.fillRect(x - 0.5, side === "top" ? gm.y - 3 : gm.y + bt, 1, 3);
      } else {
        ctx.textAlign = side === "left" ? "right" : "left";
        const y = gm.y + v * gm.len, x = side === "left" ? gm.x - 4 : gm.x + bt + 4;
        ctx.fillText(v.toFixed(3), x, y);
      }
    }
  }
  ctx.fillStyle = "#5f6570"; ctx.textAlign = "left";
  cv.addEventListener("mousemove", ev => {
    const b = cv.getBoundingClientRect(), x = (ev.clientX - b.left) * W / b.width, y = (ev.clientY - b.top) * H / b.height;
    const hit = hits.find(({ r }) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]);
    if (hit) showTip(hit.html, ev); else hideTip();
  });
  cv.addEventListener("mouseleave", hideTip);
  box.append(cv);
}

function runChips(runs) {
  if (runs == null) return h("span", { class: "none-edge" }, "none – nothing may touch");
  const wrap = h("span");
  for (const [col, a, b] of runs) wrap.append(h("span", { class: "chip" }, h("i", { style: `background:${rgbCss(col)}` }), `${col} ${a}–${b}`));
  return wrap;
}
function renderRunsTable(c, edges) {
  const ref = DB.flags[c].edges;
  const t = h("table", null, h("tr", null, h("th", null, "side"), LEVELS.map(l => h("th", null, l + (l === state.strictness ? " (current)" : "")))));
  for (const side of SIDES) {
    t.append(h("tr", null, h("th", null, side), LEVELS.map(l => {
      const same = JSON.stringify(edges[l][side]) === JSON.stringify(ref[l][side]);
      return h("td", { class: l === state.strictness ? "cur" : null },
        runChips(edges[l][side]),
        same ? null : h("span", { class: "diff", title: "Reference database: " + edgeText(ref[l][side]) }));
    })));
  }
  const box = $("#c-runs");
  box.innerHTML = "";
  box.append(t);
  if (!canRead) box.append(h("p", { class: "small muted" }, "Showing the stored edges (pixels cannot be read when the page is opened from disk)."));
}
function renderShare(colors) {
  const folded = {};
  for (const [n, v] of Object.entries(colors)) { const k = core.fold(n, state.strictness); folded[k] = (folded[k] || 0) + v; }
  const items = Object.entries(folded).sort((a, b) => b[1] - a[1]);
  const total = items.reduce((a, [, v]) => a + v, 0) || 1;
  const bar = h("div", { class: "share-bar" });
  for (const [n, v] of items) {
    const seg = h("div", { style: `flex:${v};background:${rgbCss(n)};${n === "white" ? "box-shadow:inset 0 0 0 1px #d0d4db" : ""}` });
    seg.addEventListener("mousemove", ev => showTip(`<b>${n}</b>: ${(v / total * 100).toFixed(1)}% of the flag`, ev));
    seg.addEventListener("mouseleave", hideTip);
    bar.append(seg);
  }
  const legend = h("div", { class: "legend" }, items.map(([n, v]) => h("span", null, h("i", { style: `background:${rgbCss(n)}` }), `${n} ${(v / total * 100).toFixed(1)}%`)));
  const box = $("#c-share");
  box.innerHTML = "";
  box.append(bar, legend);
}

/* pixel probe + classifier map */
const probe = { hue: 220, s: null, v: null };
function hsv2rgb(hh, ss, vv) {
  const f = (n) => { const k = (n + hh / 60) % 6; return vv - vv * ss * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}
function onProbe(ev) {
  if (!colourView || !colourView.data) return;
  const cv = ev.currentTarget, b = cv.getBoundingClientRect();
  const x = Math.min(599, Math.max(0, Math.floor((ev.clientX - b.left) * 600 / b.width)));
  const y = Math.min(399, Math.max(0, Math.floor((ev.clientY - b.top) * 400 / b.height)));
  const d = colourView.data.data, k = (y * 600 + x) * 4;
  const box = $("#c-probe");
  box.classList.remove("muted");
  if (d[k + 3] < 128) { box.innerHTML = `<p>(${x}, ${y}): transparent → <b>none</b></p>`; return; }
  const [r, g, bb] = [d[k], d[k + 1], d[k + 2]];
  const c = core.hsv(r, g, bb);
  const fine = NAMES[core.classifyHSV(c.h, c.s, c.v, c.lum, state.params)];
  const folded = core.fold(fine, state.strictness);
  box.innerHTML = `
    <div class="swatches"><div class="sw" style="background:rgb(${r},${g},${bb})"></div>→<div class="sw" style="background:${rgbCss(folded)}"></div>
      <div><b>${folded}</b>${fine !== folded ? `<br><span class="muted small">${fine} merged at ${state.strictness}</span>` : ""}</div></div>
    <table>
      <tr><td>pixel</td><td>(${x}, ${y})</td></tr>
      <tr><td>rgb</td><td>${r}, ${g}, ${bb}</td></tr>
      <tr><td>hue</td><td>${c.h.toFixed(1)}°</td></tr>
      <tr><td>saturation</td><td>${c.s.toFixed(3)}</td></tr>
      <tr><td>value</td><td>${c.v.toFixed(3)}</td></tr>
      <tr><td>luminance</td><td>${c.lum.toFixed(3)}</td></tr>
    </table>`;
  probe.hue = Math.round(c.h) % 360; probe.s = c.s; probe.v = c.v;
  $("#c-probe-hue").value = probe.hue;
  drawClassifier();
}
function drawClassifier() {
  $("#c-probe-hue-v").textContent = probe.hue + "°";
  const P = state.params, lvl = state.strictness;
  const lut = core.foldLut(lvl);
  const cin = $("#c-hue-in").getContext("2d"), cout = $("#c-hue-out").getContext("2d");
  for (let x = 0; x < 720; x++) {
    const rgb = hsv2rgb(x / 2, 1, 1);
    cin.fillStyle = `rgb(${rgb})`; cin.fillRect(x, 0, 1, 22);
    cout.fillStyle = rgbCss(NAMES[lut[core.classify(...rgb, P)]]); cout.fillRect(x, 0, 1, 22);
  }
  for (const c of [cin, cout]) {
    c.fillStyle = "#14213d"; c.fillRect(probe.hue * 2 - 1, 0, 3, 22);
    c.fillStyle = "#fff"; c.fillRect(probe.hue * 2, 0, 1, 22);
  }
  const sv = $("#c-sv").getContext("2d"), N = 200;
  const img = sv.createImageData(N, N);
  for (let yy = 0; yy < N; yy++) for (let xx = 0; xx < N; xx++) {
    const rgb = hsv2rgb(probe.hue, xx / (N - 1), 1 - yy / (N - 1));
    const col = PAL[NAMES[lut[core.classify(...rgb, P)]]];
    const k = (yy * N + xx) * 4;
    img.data[k] = col[0]; img.data[k + 1] = col[1]; img.data[k + 2] = col[2]; img.data[k + 3] = 255;
  }
  sv.putImageData(img, 0, 0);
  if (probe.s != null) {
    const x = probe.s * (N - 1), y = (1 - probe.v) * (N - 1);
    sv.lineWidth = 2;
    sv.strokeStyle = "#000"; sv.beginPath(); sv.arc(x, y, 6, 0, Math.PI * 2); sv.stroke();
    sv.strokeStyle = "#fff"; sv.beginPath(); sv.arc(x, y, 4, 0, Math.PI * 2); sv.stroke();
  }
  sv.fillStyle = "rgba(255,255,255,.85)"; sv.fillRect(2, 2, 62, 14);
  sv.fillStyle = "#191919"; sv.font = "10px system-ui"; sv.fillText("↑ value", 5, 12);
}

async function reextractAll() {
  if (!canRead) return;
  const btn = $("#c-apply"), bar = $("#c-progress"), msg = $("#c-apply-msg");
  btn.disabled = true; bar.hidden = false;
  const custom = {};
  let diff = 0, done = 0;
  const t0 = performance.now();
  for (const c of ALL_CODES) {
    await loadImg(c).catch(() => null);
    const g = geom(c);
    const data = fittedImageData(c, 600, 400);
    const ex = core.extractFlag(core.classifyPixels(data.data, state.params), 600, 400, g.shaped, state.params);
    custom[c] = { ...DB.flags[c], ...ex, shaped: g.shaped };
    for (const l of LEVELS) for (const side of SIDES) {
      if (JSON.stringify(ex.edges[l][side]) !== JSON.stringify(refData(c).edges[l][side])) diff++;
    }
    done++;
    if (done % 8 === 0) { bar.firstElementChild.style.width = (done / ALL_CODES.length * 100) + "%"; msg.textContent = `Re-extracting… ${done}/${ALL_CODES.length}`; await sleep(0); }
  }
  state.custom = custom; state.customId++; state.customDiff = diff;
  state.appliedParams = { ...state.params };
  tileCache.clear();
  bar.hidden = true;
  updateParamUI();
  msg.textContent = `${ALL_CODES.length} flags re-extracted in ${((performance.now() - t0) / 1000).toFixed(1)} s. ` +
    `${diff} of ${ALL_CODES.length * 12} edges (sides × strictness levels) differ from the reference database. Matching and search now use these edges.`;
  updateSourceBadge();
  invalidate();
}

/* ------------------------------------------------------------------ */
/* TAB 3: matching                                                     */
/* ------------------------------------------------------------------ */
function initMatching() {
  const tol = $("#m-tol");
  tol.value = state.tolerance;
  tol.addEventListener("input", () => {
    state.tolerance = +tol.value;
    $("#m-tol-v").textContent = state.tolerance.toFixed(3);
    updateMatchReset(); renderMatchingDebounced(); dirty.add("flags"); dirty.add("search");
  });
  $("#m-self").addEventListener("change", e => { state.allowSelf = e.target.checked; updateMatchReset(); invalidate(); });
  $("#m-reset").addEventListener("click", () => {
    state.tolerance = DEFAULT_PARAMS.tolerance; state.allowSelf = true;
    tol.value = state.tolerance; $("#m-self").checked = true;
    updateMatchReset(); invalidate();
  });
  updateMatchReset();
  $("#m-flag").addEventListener("change", e => selectFlag(e.target.value));
}
function updateMatchReset() {
  $("#m-reset").disabled = !differs(state.tolerance, DEFAULT_PARAMS.tolerance) && state.allowSelf;
}
const renderMatchingDebounced = debounce(() => renderMatching(), 60);

function typeGroups(adj) {
  const groups = new Map();
  for (const c of Object.keys(adj).sort()) {
    const sig = SIDES.map(sd => [...new Set(adj[c][sd])].sort().join(",")).join("|");
    if (!groups.has(sig)) groups.set(sig, []);
    groups.get(sig).push(c);
  }
  return [...groups.values()];
}
function renderMatching() {
  const adj = setAdj(), codes = setCodes();
  $("#m-tol-v").textContent = state.tolerance.toFixed(3);
  // stats
  let links = 0, isolated = 0, degSum = 0;
  const deg = {};
  for (const c of codes) {
    for (const sd of SIDES) links += adj[c][sd].length;
    deg[c] = neighbourCount(adj, c); degSum += deg[c];
    if (SIDES.every(sd => adj[c][sd].length === 0)) isolated++;
  }
  const groups = typeGroups(adj);
  const tiles = [
    [fmt(codes.length), "flags in the set"],
    [fmt(Math.floor(links / 2)), "matching pairs of edges"],
    [(degSum / codes.length).toFixed(1), "neighbours per flag, on average"],
    [fmt(isolated), "flags that match nothing"],
    [fmt(groups.length), "groups of interchangeable flags"],
  ];
  $("#m-stats").innerHTML = "";
  for (const [v, l] of tiles) $("#m-stats").append(h("div", { class: "tile" }, h("div", { class: "v" }, v), h("div", { class: "l" }, l)));
  renderCompass(adj);
  // histogram
  const max = Math.max(0, ...Object.values(deg));
  const bin = Math.max(1, Math.ceil((max + 1) / 40));
  const bins = Array.from({ length: Math.floor(max / bin) + 1 }, (_, i) => ({ lo: i * bin, hi: i * bin + bin - 1, value: 0, codes: [] }));
  for (const c of codes) { const b = bins[Math.floor(deg[c] / bin)]; b.value++; b.codes.push(c); }
  const label = b => b.lo === b.hi ? `${b.lo}` : `${b.lo}–${b.hi}`;
  const step = Math.max(1, Math.ceil(bins.length / 8));
  barChart($("#m-hist"), bins, {
    height: 190, xTitle: "different neighbours",
    xLabels: bins.map((b, i) => ({ i, label: b.lo })).filter((_, i) => i % step === 0),
    tip: b => `<b>${label(b)} neighbours</b><br>${b.value} flag${b.value === 1 ? "" : "s"}`,
    onClick: b => {
      const list = $("#m-hist-list");
      list.innerHTML = "";
      list.append(h("div", { class: "small muted", style: "width:100%" }, `${b.value} flags with ${label(b)} neighbours:`));
      b.codes.forEach(c => list.append(miniFlag(c, c2 => selectFlag(c2))));
    },
  });
  // interchangeable groups
  const gbox = $("#m-groups");
  gbox.innerHTML = "";
  const big = groups.filter(g => g.length > 1).sort((a, b) => b.length - a.length).slice(0, 12);
  if (!big.length) gbox.append(h("p", { class: "muted small" }, "Every flag has its own set of neighbours."));
  for (const g of big) {
    const row = h("div", { class: "group-row" }, h("div", { class: "n" }, g.length));
    const flags = h("div", { class: "mini-flags" });
    g.slice(0, 10).forEach(c => flags.append(miniFlag(c, c2 => selectFlag(c2))));
    if (g.length > 10) flags.append(h("span", { class: "muted small" }, `+${g.length - 10}`));
    row.append(flags);
    gbox.append(row);
  }
}
async function renderCompass(adj) {
  const c = state.selected;
  const box = $("#m-compass");
  box.innerHTML = "";
  const center = h("div", { class: "center" });
  const ccv = canvas(300, 200);
  center.append(ccv, h("div", null, h("b", null, name(c)), " ", h("span", { class: "muted" }, `(${c})`)));
  box.append(center);
  flagThumb(c, "original", 300, 200).then(t => ccv.getContext("2d").drawImage(t, 0, 0));
  const arrows = { top: "↑ above", right: "→ to the right", bottom: "↓ below", left: "← to the left" };
  for (const side of SIDES) {
    const list = adj[c][side];
    const panel = h("div", { class: "side " + side }, h("h4", null, `${arrows[side]} · ${list.length}`));
    const flags = h("div", { class: "mini-flags" });
    if (edgesOf(c, state.strictness)[side] == null) flags.append(h("span", { class: "muted small" }, "no edge: nothing may be placed here"));
    else if (!list.length) flags.append(h("span", { class: "muted small" }, "no flag matches this edge"));
    list.forEach(o => flags.append(miniFlag(o, o2 => selectFlag(o2), o2 => renderCompare(c, side, o2))));
    panel.append(flags);
    box.append(panel);
  }
}
async function renderCompare(a, side, b) {
  const box = $("#m-compare");
  box.classList.remove("muted");
  box.innerHTML = "";
  const lvl = state.strictness, tol = state.tolerance;
  const ea = edgesOf(a, lvl)[side], eb = edgesOf(b, lvl)[OPP[side]];
  // the two flags placed next to each other
  const horiz = side === "left" || side === "right";
  const fw = 180, fh = 120;
  const pair = canvas(horiz ? fw * 2 : fw, horiz ? fh : fh * 2);
  await ensureImgs([a, b]);
  const pctx = pair.getContext("2d");
  const first = side === "left" || side === "top" ? b : a, second = first === a ? b : a;
  drawFlag(pctx, first, "simplified", 0, 0, fw, fh);
  drawFlag(pctx, second, "simplified", horiz ? fw : 0, horiz ? 0 : fh, fw, fh);
  pctx.strokeStyle = "#f47230"; pctx.lineWidth = 3; pctx.beginPath();
  if (horiz) { pctx.moveTo(fw, 0); pctx.lineTo(fw, fh); } else { pctx.moveTo(0, fh); pctx.lineTo(fw, fh); }
  pctx.stroke();
  pair.style.maxWidth = "100%";
  // the two edges, unrolled, with the tolerance around A's boundaries
  const W = 620, rowH = 26, H = 2 * rowH + 64, x0 = 110, len = W - x0 - 10;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}` });
  const rows = [[`${a} ${side}`, ea, 18], [`${b} ${OPP[side]}`, eb, 18 + rowH + 16]];
  if (ea) for (const [, , e] of ea.slice(0, -1)) {
    s("rect", { x: x0 + (e - tol) * len, y: 10, width: 2 * tol * len, height: 2 * rowH + 22, fill: "#257de0", opacity: 0.14 }, svg);
  }
  for (const [label, runs, y] of rows) {
    s("text", { x: 0, y: y + rowH / 2 + 4, "font-size": 12, fill: "#191919" }, svg).textContent = label;
    if (!runs) continue;
    for (const [col, st, en] of runs) {
      s("rect", { x: x0 + st * len + 1, y, width: Math.max((en - st) * len - 2, 1), height: rowH, rx: 3, fill: rgbCss(col), stroke: "rgba(0,0,0,.3)" }, svg);
    }
  }
  s("text", { x: x0, y: H - 6, "font-size": 11, fill: "#5f6570" }, svg).textContent =
    side === "left" || side === "right" ? "top → bottom" : "left → right";
  // explanation
  let why;
  if (ea && eb) {
    const end = Math.min(ea[ea.length - 1][2], eb[eb.length - 1][2]);
    const A = end < 1 ? core.crop(ea, end, tol) : ea, B = end < 1 ? core.crop(eb, end, tol) : eb;
    const worst = A.length === B.length ? Math.max(0, ...A.map((r, k) => Math.abs(r[2] - B[k][2]))) : NaN;
    why = `Same colour order (${A.map(r => r[0]).join(" → ")}). The largest boundary difference is ${worst.toFixed(3)}, within the tolerance of ${tol.toFixed(3)}` +
      (end < 1 ? `. Only the first ${end} of the side is compared, because one edge is partial.` : ".");
  }
  box.append(h("div", { class: "fig-row" },
    h("div", null, pair, h("p", { class: "small muted" }, `${name(first)} + ${name(second)}, simplified, at ${lvl} strictness`)),
    h("div", { style: "flex:1;min-width:300px", class: "compare-svg" }, svg,
      h("p", { class: "small" }, why || ""),
      h("p", { class: "small muted" }, "The blue bands show the boundary tolerance around each colour change of the first edge."))));
}

/* ------------------------------------------------------------------ */
/* worker pool                                                          */
/* ------------------------------------------------------------------ */
const WORKER_SRC = MegaFlagCore.toString() + "\n(" + MegaFlagWorkerMain.toString() + ")(self);";
let workerUrl = null;
function makeWorker() {
  try {
    if (!workerUrl) workerUrl = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
    return new Worker(workerUrl);
  } catch (e) {
    return new InlineWorker();     // no Web Workers: run on the page, one start flag at a time
  }
}
function InlineWorker() {
  const inner = { postMessage: d => setTimeout(() => this.onmessage && this.onmessage({ data: d })) };
  MegaFlagWorkerMain(inner);
  this.postMessage = d => setTimeout(() => inner.onmessage && inner.onmessage({ data: d }));
  this.terminate = () => { this.onmessage = null; inner.onmessage = null; };
}
function runPool(nWorkers, cfg, adj, starts, hooks) {
  let next = 0, done = 0, globalBest = 0, finished = false;
  const workers = [];
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  const finish = ok => { if (finished) return; finished = true; workers.forEach(w => w.terminate()); resolve(ok); };
  const assign = w => {
    if (finished) return;
    if (next >= starts.length) return;
    const id = next++;
    w.postMessage({ type: "search", id, start: starts[id], globalBest, live: hooks.live || null });
  };
  const n = Math.max(1, Math.min(nWorkers, starts.length));
  for (let k = 0; k < n; k++) {
    const w = makeWorker();
    w.onmessage = e => {
      const m = e.data;
      if (finished) return;
      if (m.type === "ready") assign(w);
      else if (m.type === "snap") { hooks.onSnap && hooks.onSnap(k, m); }
      else if (m.type === "improve") {
        globalBest = Math.max(globalBest, m.score);
        hooks.onImprove && hooks.onImprove(m);
      }
      else if (m.type === "best") { if (m.score > globalBest) { globalBest = m.score; hooks.onBest && hooks.onBest(m.score); } }
      else if (m.type === "result") {
        done++;
        globalBest = Math.max(globalBest, m.res.score);
        hooks.onResult(m.id, m.res);
        if (done === starts.length) finish(true); else assign(w);
      } else if (m.type === "error") { finished = true; workers.forEach(x => x.terminate()); reject(new Error(m.message)); }
    };
    w.onerror = ev => { if (!finished) { finished = true; workers.forEach(x => x.terminate()); reject(new Error(ev.message || "worker error")); } };
    w.postMessage({ type: "init", cfg, adj });
    workers.push(w);
  }
  return { promise, stop: () => finish(false) };
}

/* ------------------------------------------------------------------ */
/* result viewer (search results and gallery)                          */
/* ------------------------------------------------------------------ */
const rvPrefs = { style: "original", codes: false, lines: true, size: 300, simplicity: 0.3, cantons: true, reuse: true };
function asText(grid) {
  const w = Math.max(2, ...grid.flat().map(c => c ? c.length : 2));
  return grid.map(r => r.map(c => (c || "..").padEnd(w)).join(" ")).join("\n");
}

function mountResult(box, res) {
  // res: {grid, strictness, info: [[label, value]], complete, json, filename}
  box.classList.remove("muted");
  box.innerHTML = "";
  const rows = res.grid.length, cols = res.grid[0].length;
  const score = res.grid.flat().filter(Boolean).length;
  const gaps = rows * cols - score;
  const filled = res.filled;                    // {grid, fakes, unfilled} once gaps are filled
  const grid = filled ? filled.grid : res.grid;
  const approx = filled ? filled.fakes.filter(id => !Fictional.get(id).exact).length : 0;
  const reusedAt = new Set(filled ? filled.reused.map(u => u.y + "," + u.x) : []);
  // real flags the first fill wave placed that the search did not use: proof that it was capped
  const inSearch = new Set(res.grid.flat().filter(Boolean));
  const added = filled ? [...new Set(filled.reused.map(u => u.code).filter(c => !inSearch.has(c)))] : [];
  const nReused = filled ? filled.reused.filter(u => inSearch.has(u.code)).length : 0;
  const nav = res.nav;
  const navBox = nav ? h("span", { class: "tie-nav", title: "Other mega flags with the same number of flags, found by the search (from this start flag and the others). " +
      "Branch and bound skips branches that can only equal the best, so there may be more." },
    h("button", { class: "btn small", onclick: () => nav.go(nav.k - 1), "aria-label": "previous solution" }, "‹"),
    h("span", null, `solution ${nav.k + 1} of ${nav.n}`),
    h("button", { class: "btn small", onclick: () => nav.go(nav.k + 1), "aria-label": "next solution" }, "›")) : null;
  const info = h("div", { class: "rv-info" },
    h("span", null, h("b", null, score), " flags"),
    navBox,
    h("span", null, `${rows} × ${cols}`),
    ...(res.info || []).map(([k, v]) => h("span", { class: "muted" }, `${k}: `, h("span", { style: "color:var(--text)" }, v))),
    res.complete === true ? h("span", { class: "pill", title: "Every start flag was searched completely: no bigger mega flag exists" }, "exhaustive")
      : res.complete === false ? h("span", { class: "pill warn", title: res.capped
          ? `${res.capped} of ${res.starts} start flags hit the state or time limit. A bigger mega flag that begins with one of them may have been missed: raise the limit to search them completely.`
          : "The search hit the state or time limit: a bigger mega flag may exist" },
        res.capped ? `stopped early: ${res.capped} of ${res.starts} start flags` : "stopped early") : null,
    added.length ? h("span", { class: "pill warn", title: `${added.map(c => name(c)).join(", ")}: real flag${added.length > 1 ? "s" : ""} not in the mega flag that fit${added.length > 1 ? "" : "s"} a gap. ` +
        "So a bigger mega flag exists; the search was stopped before it found it (raise the state or time limit)." },
      `${added.length} unused flag${added.length > 1 ? "s" : ""} fit${added.length > 1 ? "" : "s"} a gap`) : null,
    nReused ? h("span", { class: "pill reused", title: "Real flags of the mega flag used again where they match all their neighbours" }, `+ ${nReused} reused`) : null,
    filled ? h("span", { class: "pill fict" }, `+ ${filled.fakes.length} fictional`) : null,
    filled && approx ? h("span", { class: "pill warn", title: "Edges that do not fully match their neighbours: the simplicity setting accepted a simpler design" },
      `${approx} approximate`) : null,
    filled && filled.unfilled.length ? h("span", { class: "pill warn", title: filled.unfilled.map(u => `row ${u.y + 1}, column ${u.x + 1}: ${u.reason}`).join("\n") },
      `${filled.unfilled.length} gap${filled.unfilled.length > 1 ? "s" : ""} could not be filled`) : null);
  const fill = async () => {
    btnFill.disabled = true; btnFill.textContent = "Filling…"; simInput.disabled = true;
    res.filled = await Fictional.fillGaps(res.grid, {
      level: res.strictness, tolerance: state.tolerance, params: state.appliedParams, simplicity: rvPrefs.simplicity, cantons: rvPrefs.cantons,
      real: { codes: setCodes(), reuse: rvPrefs.reuse, allowSelf: state.allowSelf },
      edgesOf: c => fdata(c).edges[res.strictness],
    }, (n, t) => { btnFill.textContent = `Filling… ${n}/${t}`; });
    mountResult(box, res);
  };
  const btnFill = gaps ? h("button", { class: "btn" + (filled ? "" : " primary"), title: "Fill every gap with a made-up flag that matches its neighbours", onclick: () => {
    if (res.filled) { res.filled = null; mountResult(box, res); return; }
    fill();
  } }, filled ? "Remove fictional flags" : "Fill gaps with fictional flags") : null;
  const simLabel = v => v === 0 ? "most accurate" : v === 1 ? "simplest" : v < 0.5 ? "mostly accurate" : v === 0.5 ? "balanced" : "mostly simple";
  const simValue = h("b", null, simLabel(rvPrefs.simplicity));
  const simInput = h("input", { type: "range", min: 0, max: 1, step: 0.05, value: rvPrefs.simplicity,
    title: "Balance between fictional flags whose edges match their neighbours exactly and simpler fictional flags",
    oninput: e => { simValue.textContent = simLabel(+e.target.value); },
    onchange: e => { rvPrefs.simplicity = +e.target.value; if (res.filled) fill(); } });
  const chkReuse = gaps ? h("label", { class: "check", title: "Before making fictional flags, fill every gap where a real flag matches all its neighbours with that flag again" },
    h("input", { type: "checkbox", checked: rvPrefs.reuse, onchange: e => { rvPrefs.reuse = e.target.checked; if (res.filled) fill(); } }), "reuse real flags first") : null;
  const chkCanton = gaps ? h("label", { class: "check", title: "Let fictional flags have a Union Jack canton in one corner, where the edges it touches allow it" },
    h("input", { type: "checkbox", checked: rvPrefs.cantons, onchange: e => { rvPrefs.cantons = e.target.checked; if (res.filled) fill(); } }), "Union Jack canton") : null;
  const simBox = gaps ? h("label", { class: "check sim", title: simInput.title }, "accurate", simInput, "simple", h("span", { class: "muted" }, " · "), simValue) : null;
  const jsonOut = () => {
    if (!filled) return res.json;
    const fict = {};
    for (const id of filled.fakes) {
      const f = Fictional.get(id);
      fict[id] = { name: f.name, design: f.design, edges: f.edges, exact_match: f.exact,
                   edge_mismatch: Math.round(f.mismatch * 1000) / 1000, complexity: Math.round(f.complexity * 1000) / 1000 };
    }
    return { ...res.json, grid_with_fictional: grid, reused_flags: filled.reused, fictional_simplicity: rvPrefs.simplicity, fictional_cantons: rvPrefs.cantons, fictional: fict, unfilled_gaps: filled.unfilled };
  };
  const seg = h("div", { class: "seg" }, ["original", "simplified", "pixel"].map(v =>
    h("button", { "data-v": v, class: rvPrefs.style === v ? "on" : null, onclick: () => { rvPrefs.style = v; mountResult(box, res); } }, v)));
  const chkCodes = h("label", { class: "check" }, h("input", { type: "checkbox", checked: rvPrefs.codes, onchange: e => { rvPrefs.codes = e.target.checked; draw(); } }), "codes");
  const chkLines = h("label", { class: "check" }, h("input", { type: "checkbox", checked: rvPrefs.lines, onchange: e => { rvPrefs.lines = e.target.checked; draw(); } }), "grid lines");
  const sizeSel = h("select", { onchange: e => { rvPrefs.size = +e.target.value; } },
    [150, 300, 600].map(v => h("option", { value: v, selected: rvPrefs.size === v }, `${v} px / flag`)));
  const btnPng = h("button", { class: "btn", onclick: async () => {
    const cv = await renderMega(grid, rvPrefs.style, rvPrefs.size, res.strictness, false, rvPrefs.lines, 1, reusedAt);
    cv.toBlob(b => download((res.filename || "megaflag") + (filled ? "_fictional" : "") + `_${rvPrefs.style}_${rvPrefs.size}.png`, b));
  } }, "Download PNG");
  const btnJson = res.json ? h("button", { class: "btn", onclick: () =>
    download((res.filename || "megaflag") + (filled ? "_fictional" : "") + ".json", new Blob([JSON.stringify(jsonOut(), null, 1)], { type: "application/json" })) }, "Download JSON") : null;
  const bar = h("div", { class: "rv-bar" }, seg, chkCodes, chkLines, btnFill, chkReuse, simBox, chkCanton, h("span", { class: "grow" }), sizeSel, btnPng, btnJson);
  const stage = h("div", { class: "rv-stage" });
  const pre = h("pre", null, asText(grid));
  box.append(info, bar, stage, pre);
  let tw = 0;
  async function draw() {
    const avail = Math.max(stage.clientWidth - 24, 200);
    tw = Math.max(16, Math.min(150, Math.floor(avail / cols)));
    const cv = await renderMega(grid, rvPrefs.style, tw, res.strictness, rvPrefs.codes, rvPrefs.lines, devicePixelRatio || 1, reusedAt);
    cv.style.width = cols * tw + "px";
    stage.innerHTML = "";
    stage.append(cv);
    cv.addEventListener("mousemove", ev => {
      const r = cv.getBoundingClientRect();
      const x = Math.floor((ev.clientX - r.left) / r.width * cols), y = Math.floor((ev.clientY - r.top) / r.height * rows);
      const c = grid[y] && grid[y][x];
      const where = `<span class="tt-muted">row ${y + 1}, column ${x + 1}</span>`;
      if (c && Fictional.isFake(c)) {
        const f = Fictional.get(c);
        showTip(`<b>${esc(name(c))}</b> (fictional)<br>${esc(f.kind)}<br>` +
          (f.exact ? "edges match every neighbour" : `approximate: ${Math.round(f.mismatch * 100)}% of its shared edges differ`) +
          `<br>simplicity: ${Math.round((1 - f.complexity) * 100)}%<br>${where}`, ev);
      }
      else if (c && reusedAt.has(y + "," + x)) showTip(`<b>${esc(name(c))}</b> (${c})<br>` + (inSearch.has(c)
        ? "reused: used again to fill a gap" : "fills a gap; not in the mega flag the search found, which was stopped early") + `<br>${where}`, ev);
      else if (c) showTip(`<b>${esc(name(c))}</b> (${c})<br>${where}`, ev);
      else showTip(`<span class="tt-muted">gap</span>${filled ? "<br>could not be filled" : ""}`, ev);
    });
    cv.addEventListener("mouseleave", hideTip);
  }
  draw();
}
async function renderMega(grid, style, tw, strictness, labels, lines, scale = 1, reusedAt = null) {
  const rows = grid.length, cols = grid[0].length, th = Math.round(tw * 2 / 3);
  const codes = grid.flat().filter(Boolean).map(c => Fictional.isFake(c) ? Fictional.baseCode(c) : c).filter(Boolean);
  if (style !== "pixel") await ensureImgs(codes);
  const cv = canvas(Math.round(cols * tw * scale), Math.round(rows * th * scale));
  const ctx = cv.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = GAP; ctx.fillRect(0, 0, cols * tw, rows * th);
  grid.forEach((row, y) => row.forEach((c, x) => {
    if (!c) return;
    if (DB.flags[c] || Fictional.isFake(c)) drawFlag(ctx, c, style, x * tw, y * th, tw, th, strictness);
  }));
  if (lines) {
    ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = 1 / scale;
    for (let x = 1; x < cols; x++) { ctx.beginPath(); ctx.moveTo(x * tw, 0); ctx.lineTo(x * tw, rows * th); ctx.stroke(); }
    for (let y = 1; y < rows; y++) { ctx.beginPath(); ctx.moveTo(0, y * th); ctx.lineTo(cols * tw, y * th); ctx.stroke(); }
    // fictional flags: dotted outline (dark and light dashes, visible on any colour)
    const dash = Math.max(2, tw / 30);
    ctx.lineWidth = Math.max(1.5, tw / 75);
    grid.forEach((row, y) => row.forEach((c, x) => {
      const reused = reusedAt && reusedAt.has(y + "," + x);
      if (!Fictional.isFake(c) && !reused) return;
      const i = ctx.lineWidth;
      // green: a real flag used again; dark: fictional; orange: fictional, edges approximate
      const dark = reused ? "rgba(30,140,70,.95)" : Fictional.get(c).exact ? "rgba(20,33,61,.95)" : "rgba(244,114,48,.95)";
      for (const [colour, offset] of [[dark, 0], ["rgba(255,255,255,.95)", dash]]) {
        ctx.setLineDash([dash, dash]); ctx.lineDashOffset = offset; ctx.strokeStyle = colour;
        ctx.strokeRect(x * tw + i, y * th + i, tw - 2 * i, th - 2 * i);
      }
    }));
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
  }
  if (labels) {
    ctx.font = `600 ${Math.max(9, Math.min(14, tw / 5))}px ui-monospace, monospace`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    grid.forEach((row, y) => row.forEach((c, x) => {
      if (!c) return;
      const tx = x * tw + tw / 2, ty = y * th + th / 2, w = ctx.measureText(c).width + 6;
      ctx.fillStyle = "rgba(20,33,61,.8)"; ctx.fillRect(tx - w / 2, ty - 8, w, 16);
      ctx.fillStyle = "#fff"; ctx.fillText(c, tx, ty + 0.5);
    }));
  }
  return cv;
}

/* ------------------------------------------------------------------ */
/* TAB 4: search                                                       */
/* ------------------------------------------------------------------ */
const sState = { mode: "rect", search: "bnb", anchor: "free", running: null, results: [], starts: [], shown: -1, cfg: null, meta: null,
                 ties: [], tie: -1 };   // ties: distinct mega flags with the best score, [{i (start index), placements}]
function segValue(id, onChange) {
  $$(`#${id} button`).forEach(b => b.addEventListener("click", () => {
    $$(`#${id} button`).forEach(x => x.classList.toggle("on", x === b));
    onChange(b.dataset.v);
  }));
}
function setSeg(id, v) { $$(`#${id} button`).forEach(x => x.classList.toggle("on", x.dataset.v === v)); }
const numOrNull = v => (v === "" || v == null || isNaN(+v)) ? null : +v;

function initSearch() {
  $("#s-workers").value = Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2));
  segValue("s-mode", v => { sState.mode = v; syncModeFields(true); updateCli(); });
  segValue("s-search", v => { sState.search = v; syncModeFields(false); updateCli(); });
  segValue("s-anchor", v => { sState.anchor = v; syncModeFields(false); updateCli(); });
  $$("#s-form input").forEach(i => i.addEventListener("input", updateCli));
  $("#s-run").addEventListener("click", runSearch);
  $("#s-stop").addEventListener("click", () => sState.running && sState.running.stop());
  $("#l-follow").addEventListener("click", () => { live.pinned = null; liveRedraw(); liveChartRedraw(); });
  $("#s-reset").addEventListener("click", () => {
    sState.mode = "rect"; sState.search = "bnb"; sState.anchor = "free";
    setSeg("s-mode", "rect"); setSeg("s-search", "bnb"); setSeg("s-anchor", "free");
    syncModeFields(true);
    $("#s-states").value = 20000; $("#s-time").value = ""; $("#s-maxflags").value = ""; $("#s-starts").value = "";
    $("#s-prune").checked = true; $("#s-group").checked = true; $("#s-ties").checked = true;
    $("#s-shuffle").checked = true; $("#s-seed").value = "";
    $("#s-live").checked = true; $("#s-slow").value = "0";
    $("#s-workers").value = Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2));
    updateCli();
  });
  syncModeFields(false);
}
function syncModeFields(modeChanged) {
  $("#s-form").classList.toggle("is-bnb", sState.search === "bnb");
  const rect = sState.mode === "rect";
  $("#s-form").classList.toggle("is-rect", rect);
  $("#s-anchor-help").textContent = sState.anchor === "free"
    ? "The mega flag may sit anywhere inside the rectangle (recommended)."
    : "Python behaviour: the start flag is pinned to the top-left cell, so mega flags with a gap there are missed.";
  $("#s-size-label").textContent = rect ? "Rectangle (rows × cols)" : "Bounding box limit (optional)";
  if (modeChanged) {
    $("#s-rows").value = rect ? 5 : ""; $("#s-cols").value = rect ? 5 : "";
    $("#s-rows").placeholder = $("#s-cols").placeholder = rect ? "" : "∞";
  }
}
function getCfg() {
  const starts = $("#s-starts").value.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  const ms = numOrNull($("#s-states").value);
  return {
    flag_set: state.set, strictness: state.strictness, mode: sState.mode, search: sState.search, rect_anchor: sState.anchor,
    reuse_flags: false, max_states: ms ? ms : null, time_limit: numOrNull($("#s-time").value) || null,
    max_flags: numOrNull($("#s-maxflags").value), max_rows: numOrNull($("#s-rows").value), max_cols: numOrNull($("#s-cols").value),
    starts: starts.length ? starts : null, workers: Math.max(1, numOrNull($("#s-workers").value) || 1),
    prune: $("#s-prune").checked, group_flags: $("#s-group").checked, find_ties: $("#s-ties").checked,
    random_order: $("#s-shuffle").checked, seed: $("#s-shuffle").checked ? numOrNull($("#s-seed").value) : null, verbose: false,
  };
}
function updateCli() {
  const c = getCfg();
  const parts = ["uv run megaflag.py", `--set ${c.flag_set}`, `--strictness ${c.strictness}`, `--mode ${c.mode}`, `--search ${c.search}`];
  if (c.max_rows != null) parts.push(`--max-rows ${c.max_rows}`);
  if (c.max_cols != null) parts.push(`--max-cols ${c.max_cols}`);
  parts.push(`--max-states ${c.max_states || 0}`);
  if (c.time_limit) parts.push(`--time-limit ${c.time_limit}`);
  if (c.max_flags != null) parts.push(`--max-flags ${c.max_flags}`);
  if (c.reuse_flags) parts.push("--reuse");
  if (c.starts) parts.push(`--start ${c.starts.join(" ")}`);
  if (c.search === "bnb" && !c.group_flags) parts.push("--no-group");
  parts.push(`--workers ${c.workers}`);
  let txt = parts.join(" ");
  const notes = [];
  if (c.mode === "rect" && c.rect_anchor === "free") notes.push("# rectangle 'anywhere' is web-only: megaflag.py pins the first flag to the top-left cell");
  if (c.random_order) notes.push("# random flag order: web only, megaflag.py always tries the flags in the same order");
  if (c.search === "bnb" && c.find_ties) notes.push("# tied solutions: web only, megaflag.py keeps the first mega flag it finds");
  if (c.search === "bnb" && !c.prune) notes.push("# prune=False: set Config(prune=False) in Python (no CLI flag)");
  if (Math.abs(state.tolerance - DEFAULT_PARAMS.tolerance) > 1e-9) notes.push(`# boundary tolerance ${state.tolerance}: set BOUNDARY_TOLERANCE in adjacency.py and rebuild`);
  if (!state.allowSelf) notes.push("# self matches off: set ALLOW_SELF = False in adjacency.py and rebuild");
  if (state.custom) notes.push("# edges were re-extracted in the browser with custom parameters");
  if (notes.length) txt += "\n" + notes.join("\n");
  $("#s-cli").textContent = txt;
}
/** The strip at the top of the search page: what the search runs on, with links to change it. */
function renderPipe() {
  const adj = setAdj(), codes = setCodes();
  let links = 0;
  for (const c of codes) for (const sd of SIDES) links += adj[c][sd].length;
  const changed = pendingParams().length > 0;
  const tolCustom = Math.abs(state.tolerance - DEFAULT_PARAMS.tolerance) > 1e-9 || !state.allowSelf;
  const steps = [
    ["flags", "1 · Flags", `<b>${state.set}</b> set, ${codes.length} flags`, false],
    ["colours", "2 · Colours & edges", `<b>${state.strictness}</b> strictness (${LEVEL_INFO[state.strictness]}), ` +
      (state.custom ? "<b>edges re-extracted in the browser</b>" : "edges from the Python database") +
      (changed ? " · <b>changed colour parameters not applied yet</b>" : ""), !!state.custom || changed],
    ["matching", "3 · Matching", `tolerance <b>${state.tolerance.toFixed(3)}</b>${state.allowSelf ? "" : ", no self matches"} → ${fmt(Math.floor(links / 2))} matching pairs`, tolCustom],
  ];
  const box = $("#s-pipe");
  box.innerHTML = "";
  steps.forEach(([tab, title, desc, custom]) => {
    box.append(h("button", { class: "pipe-step" + (custom ? " custom" : ""), onclick: () => { showTab(tab); scrollTo(0, 0); } },
      h("span", { class: "t" }, title), h("span", { class: "d", html: desc }), h("span", { class: "chg" }, "look / change →")));
    box.append(h("span", { class: "pipe-arrow" }, "→"));
  });
  box.append(h("div", { class: "pipe-step here" }, h("span", { class: "t" }, "4 · Search"),
    h("span", { class: "d" }, "settings and results below")));
}
function renderSearchSide() {
  renderPipe();
  updateCli();
  if (sState.results.length) drawStartChart();
}

function searchStatus(text) { $("#s-status").textContent = text; }
async function runSearch() {
  const cfg = getCfg();
  // a new random order for every run, unless a seed was entered
  if (cfg.random_order && cfg.seed == null) cfg.seed = Math.floor(Math.random() * 2 ** 31);
  const adj = setAdj();
  let probeSearch;
  try { probeSearch = new core.MegaFlagSearch(cfg, adj); }
  catch (e) { searchStatus("Error: " + e.message); return; }
  const starts = cfg.starts || probeSearch.defaultStarts();
  const unknown = starts.filter(c => !adj[c]);
  if (unknown.length) { searchStatus(`These start flags are not in the set '${state.set}': ${unknown.join(", ")}`); return; }
  sState.cfg = cfg; sState.starts = starts; sState.results = new Array(starts.length); sState.shown = -1; sState.ties = []; sState.tie = -1;
  sState.meta = { set: state.set, strictness: state.strictness, tolerance: state.tolerance, allowSelf: state.allowSelf, custom: !!state.custom };
  $("#s-run").disabled = true; $("#s-stop").disabled = false;
  const t0 = performance.now();
  let done = 0, liveBest = 0;
  const bar = $("#s-progress").firstElementChild;
  const workers = Math.min(cfg.workers, starts.length);
  let over = false;
  const redraw = rafThrottle(() => {
    if (over) return;
    bar.style.width = (done / starts.length * 100) + "%";
    const best = bestResult();
    searchStatus(`${done}/${starts.length} start flags · ${workers} worker${workers > 1 ? "s" : ""} · ${((performance.now() - t0) / 1000).toFixed(1)} s` +
      (liveBest > (best ? best.score : 0) ? ` · best so far: ${liveBest} flags` : best ? ` · best so far: ${best.score} flags (from ${best.start})` : ""));
    drawStartChart();
  });
  const liveOn = $("#s-live").checked;
  const slow = +$("#s-slow").value || 0;
  if (liveOn) liveStart(cfg, workers); else $("#l-wrap").hidden = true;
  const run = runPool(workers, cfg, adj, starts, {
    live: liveOn ? { interval: 100, delay: slow } : null,
    onSnap: liveOn ? liveOnSnap : null,
    onImprove: m => { liveBest = Math.max(liveBest, m.score); if (liveOn) liveOnImprove(m); redraw(); },
    onResult: (id, res) => { sState.results[id] = res; done++; redraw(); },
    onBest: sc => { liveBest = Math.max(liveBest, sc); redraw(); },
  });
  sState.running = run;
  let ok;
  try { ok = await run.promise; }
  catch (e) { searchStatus("Error: " + e.message); ok = null; }
  over = true;
  sState.running = null;
  if (liveOn) liveEnd();
  $("#s-result-title").textContent = "Result";
  $("#s-run").disabled = false; $("#s-stop").disabled = true;
  bar.style.width = (done / starts.length * 100) + "%";
  drawStartChart();
  if (ok === null) return;
  const best = bestResult();
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  if (!best) {
    searchStatus(`Stopped after ${secs} s before any start flag finished.`);
    if (liveOn && live.best) { $("#s-result-title").textContent = "Best mega flag found before stopping"; mountLiveBest("stopped early"); }
    return;
  }
  const allComplete = sState.results.every(r => r && r.complete);
  searchStatus(`${ok ? "Done" : "Stopped"}: ${done}/${starts.length} start flags in ${secs} s. Biggest mega flag: ${best.score} flags, ` +
    `${best.rows}×${best.cols}, start ${best.start}${ok && allComplete ? " (exhaustive)" : " (capped search)"}.`);
  collectTies(best.score);
  showStartResult(sState.results.indexOf(best));
}
function runCompleteness() {
  const done = sState.results.filter(Boolean);
  const capped = done.filter(r => !r.complete).length + (sState.starts.length - done.length);
  return { complete: capped === 0, capped, starts: sState.starts.length };
}
/** Every distinct mega flag with the best score, from all start flags, in start order. */
function collectTies(score) {
  const ties = [], seen = new Set();
  sState.results.forEach((r, i) => {
    if (!r || r.score !== score) return;
    for (const pl of r.alts || [r.placements]) {
      const k = core.placementKey(pl);
      if (!seen.has(k)) { seen.add(k); ties.push({ i, placements: pl }); }
    }
  });
  sState.ties = ties;
}
/** first start (in start order) with the highest score, like megaflag.run() */
function bestResult() {
  let best = null;
  for (const r of sState.results) if (r && (!best || r.score > best.score)) best = r;
  return best;
}
function drawStartChart() {
  const items = sState.starts.map((c, i) => ({ code: c, i, res: sState.results[i], value: sState.results[i] ? sState.results[i].score : 0 }));
  const best = bestResult();
  const yMax = sState.cfg.mode === "rect" ? sState.cfg.max_rows * sState.cfg.max_cols : undefined;
  const n = items.length, step = Math.max(1, Math.ceil(n / 10));
  const box = $("#s-chart");
  barChart(box, items, {
    height: 200, yMax: yMax && Math.max(yMax, best ? best.score : 0),
    xTitle: n > 1 ? "start flags, in order" : "",
    xLabels: items.filter((_, i) => i % step === 0).map(d => ({ i: d.i, label: d.code })),
    fill: d => d.i === sState.shown ? "var(--accent-2)" : d.res && !d.res.complete ? "#9cc3ef" : "var(--accent)",
    tip: d => d.res
      ? `<b>${esc(name(d.code))}</b> (${d.code})<br>${d.res.score} flags, ${d.res.rows}×${d.res.cols}<br><span class="tt-muted">${fmt(d.res.states)} states · ${(d.res.ms / 1000).toFixed(2)} s · ${d.res.complete ? "exhaustive" : "capped"}</span>`
      : `<b>${esc(name(d.code))}</b> (${d.code})<br><span class="tt-muted">waiting…</span>`,
    onClick: d => d.res && showStartResult(d.i),
  });
  const legend = h("div", { class: "legend", style: "margin-top:6px" },
    h("span", null, h("i", { style: "background:var(--accent)" }), "searched completely"),
    h("span", null, h("i", { style: "background:#9cc3ef" }), "stopped by the state / time limit"),
    h("span", null, h("i", { style: "background:var(--accent-2)" }), "shown below"));
  box.append(legend);
}
function showStartResult(i, tie) {
  const r = sState.results[i];
  if (!r) return;
  if (tie == null) tie = sState.ties.findIndex(t => t.i === i);
  sState.shown = i; sState.tie = tie;
  drawStartChart();
  const cfg = sState.cfg, meta = sState.meta;
  // one of the tied mega flags of this start, or its own best
  const placements = tie >= 0 ? sState.ties[tie].placements : r.placements;
  const res = { ...r, placements };
  if (cfg.mode !== "rect") {
    res.cols = Math.max(...placements.map(p => p[0])) + 1;
    res.rows = Math.max(...placements.map(p => p[1])) + 1;
  }
  const grid = core.toGrid(res);
  const n = sState.ties.length;
  const nav = tie >= 0 && n > 1 ? { k: tie, n, score: res.score, go: k => { const t = sState.ties[(k + n) % n]; showStartResult(t.i, (k + n) % n); } } : null;
  const used = [...new Set(res.placements.map(p => p[2]))].sort();
  const json = {
    config: { ...cfg, verbose: false }, score: res.score, rows: res.rows, cols: res.cols, start: res.start,
    complete: runCompleteness().complete, start_complete: res.complete, grid, names: Object.fromEntries(used.map(c => [c, name(c)])),
    ...(nav ? { tied_solution: tie + 1, tied_solutions_found: n } : {}),
    web: { boundary_tolerance: meta.tolerance, allow_self: meta.allowSelf, edges: meta.custom ? "re-extracted in browser" : "reference" },
  };
  mountResult($("#s-result"), {
    // the whole run, not this start flag alone
    grid, strictness: meta.strictness, json, nav, ...runCompleteness(),
    filename: `megaflag_${meta.set}_${meta.strictness}_${cfg.mode}_${cfg.search}${cfg.reuse_flags ? "_reuse" : ""}${nav ? "_" + (tie + 1) : ""}`,
    info: [["start", `${name(res.start)} (${res.start})`], ["states", fmt(res.states)], ["set", meta.set], ["strictness", meta.strictness],
      ...(cfg.seed != null ? [["seed", String(cfg.seed)]] : [])],
  });
}

/* ---------------- live view of the running search ---------------- */
const live = { workers: [], focus: 0, view: null, cfg: null, best: null, pinned: null, running: false, globalBest: 0 };
const LIVE_HISTORY = 2000;

/** Area of the grid to draw. Rect: the whole region the search may use. Center: grows with what is seen. */
function liveInitialView(cfg) {
  const R = cfg.max_rows || 5, C = cfg.max_cols || 5;
  if (cfg.mode === "rect" && cfg.rect_anchor === "corner") return { x0: 0, y0: 0, x1: C - 1, y1: R - 1, fixed: true };
  if (cfg.mode === "rect") return { x0: -(C - 1), y0: 0, x1: C - 1, y1: R - 1, fixed: true };
  return { x0: -2, y0: -2, x1: 2, y1: 2, fixed: false };
}
function liveStart(cfg, nWorkers) {
  Object.assign(live, { cfg, view: liveInitialView(cfg), best: null, pinned: null, running: true, focus: 0, globalBest: 0,
    workers: Array.from({ length: nWorkers }, () => ({ start: null, snap: null, prev: null, history: [] })) });
  $("#l-wrap").hidden = false;
  $("#s-result-title").textContent = "Best mega flag so far (live)";
  $("#s-result").classList.add("muted");
  $("#s-result").textContent = "Waiting for the first result…";
  const seg = $("#l-workers");
  seg.innerHTML = "";
  for (let k = 0; k < nWorkers; k++) {
    seg.append(h("button", { "data-k": k, class: k === 0 ? "on" : null, onclick: () => {
      live.focus = k; live.pinned = null;
      $$("#l-workers button").forEach(b => b.classList.toggle("on", +b.dataset.k === k));
      liveRedraw(); liveChartRedraw();
    } }, `worker ${k + 1}`));
  }
  liveRedraw(); liveChartRedraw();
}
function liveOnSnap(k, m) {
  const w = live.workers[k];
  if (!w) return;
  if (w.start !== m.start) { w.start = m.start; w.prev = null; } else w.prev = w.snap;
  m.snap.start = m.start;
  m.snap.globalBest = Math.max(live.globalBest, m.snap.best);
  w.snap = m.snap;
  w.history.push(m.snap);
  if (w.history.length > LIVE_HISTORY) w.history.splice(0, LIVE_HISTORY / 4);
  if (!live.view.fixed) {
    const v = live.view;
    for (const arr of [m.snap.placed, m.snap.open, m.snap.dead]) for (const [x, y] of arr) {
      if (x < v.x0) v.x0 = x; if (x > v.x1) v.x1 = x; if (y < v.y0) v.y0 = y; if (y > v.y1) v.y1 = y;
    }
  }
  liveRedraw();
  liveChartRedraw();
}
function liveOnImprove(m) {
  live.globalBest = Math.max(live.globalBest, m.score);
  if (live.best && live.best.score >= m.score) return;
  live.best = m;
  liveBestRedraw();
}
const liveBestRedraw = rafThrottle(() => { if (live.running) mountLiveBest("search still running"); });
function mountLiveBest(status) {
  const b = live.best;
  if (!b) return;
  const cfg = live.cfg;
  let rows, cols;
  if (cfg.mode === "rect") { rows = cfg.max_rows; cols = cfg.max_cols; }
  else { rows = Math.max(...b.placements.map(p => p[1])) + 1; cols = Math.max(...b.placements.map(p => p[0])) + 1; }
  mountResult($("#s-result"), {
    grid: core.toGrid({ rows, cols, placements: b.placements }), strictness: sState.meta.strictness,
    info: [["start", `${name(b.start)} (${b.start})`], ["status", status]],
  });
}
const liveRedraw = rafThrottle(() => {
  const w = live.workers[live.focus];
  if (!w) return;
  let snap = w.snap, prev = w.prev, label = "";
  if (live.pinned != null && w.history[live.pinned]) {
    snap = w.history[live.pinned]; prev = w.history[live.pinned - 1] || null;
    label = `showing an earlier step (${fmt(live.pinned + 1)} of ${fmt(w.history.length)} recorded)`;
  }
  $("#l-follow").hidden = live.pinned == null || !live.running;
  $$("#l-workers button").forEach((b, k) => {
    const st = live.workers[k] && live.workers[k].start;
    b.textContent = `worker ${k + 1}${st ? " · " + st : ""}`;
  });
  if (!snap) { $("#l-stats").textContent = "Starting…"; return; }
  drawLiveFrame(snap, prev);
  const cfg = live.cfg;
  const stats = [["start flag", `${name(snap.start)} (${snap.start})`], ["flags placed", snap.size], ["open cells", snap.open.length],
    ["ruled out", snap.dead.length], cfg.search === "bnb" ? null : ["frontier", fmt(snap.frontier)],
    [cfg.search === "bnb" ? "nodes" : "states seen", fmt(snap.states)], ["best from this start", snap.best]].filter(Boolean);
  $("#l-stats").innerHTML = stats.map(([k, val]) => `<span>${k}: <b>${esc(val)}</b></span>`).join("") +
    (label ? `<span class="muted">${label}</span>` : "");
});
let liveChart = null, liveChartAt = 0;
const liveChartRedraw = rafThrottle(() => {
  const now = performance.now();
  if (live.running && now - liveChartAt < 400) { setTimeout(liveChartRedraw, 400); return; }
  liveChartAt = now;
  const w = live.workers[live.focus];
  if (!w || !w.history.length) { $("#l-chart").innerHTML = ""; liveChart = null; return; }
  const hist = w.history;
  liveChart = lineChart($("#l-chart"), [
    { name: "flags in the state shown", color: "#257de0", values: hist.map(s => s.size) },
    { name: "best so far, all start flags", color: "#f47230", values: hist.map(s => s.globalBest) },
  ], {
    height: 150,
    tip: i => `<b>${hist[i].start}</b> · snapshot ${fmt(i + 1)}<br>flags placed: ${hist[i].size}<br>best so far: ${hist[i].globalBest}<br><span class="tt-muted">click to show this step</span>`,
    onClick: i => { live.pinned = i; liveRedraw(); },
  });
  liveChart.setMarker(live.pinned != null ? live.pinned : hist.length - 1);
});
function liveEnd() {
  live.running = false;
  $("#l-follow").hidden = true;
  liveRedraw(); liveChartRedraw();
}
function drawLiveFrame(t, prev) {
  const v = live.view, cfg = live.cfg;
  const cols = v.x1 - v.x0 + 1, rows = v.y1 - v.y0 + 1;
  const cv = $("#l-canvas"), stage = cv.parentElement;
  const avail = Math.max(stage.clientWidth - 24, 240);
  const tw = Math.max(14, Math.min(110, Math.floor(avail / cols))), th = Math.round(tw * 2 / 3);
  const dpr = devicePixelRatio || 1, W = cols * tw, H = rows * th;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + "px";
  }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#f8f9fb"; ctx.fillRect(0, 0, W, H);
  const px = x => (x - v.x0) * tw, py = y => (y - v.y0) * th;
  // free rect: row 0 left of the start flag is outside the search
  if (cfg.mode === "rect" && cfg.rect_anchor !== "corner") {
    ctx.fillStyle = "#eceef2";
    ctx.fillRect(px(v.x0), py(0), (0 - v.x0) * tw, th);
  }
  ctx.strokeStyle = "#e1e4ea"; ctx.lineWidth = 1;
  for (let x = 0; x <= cols; x++) { ctx.beginPath(); ctx.moveTo(x * tw + 0.5, 0); ctx.lineTo(x * tw + 0.5, H); ctx.stroke(); }
  for (let y = 0; y <= rows; y++) { ctx.beginPath(); ctx.moveTo(0, y * th + 0.5); ctx.lineTo(W, y * th + 0.5); ctx.stroke(); }
  for (const [x, y] of t.dead) {
    ctx.fillStyle = "#c9ccd3"; ctx.fillRect(px(x) + 1, py(y) + 1, tw - 1, th - 1);
    ctx.strokeStyle = "#8a909b"; ctx.beginPath();
    ctx.moveTo(px(x) + tw * .35, py(y) + th * .3); ctx.lineTo(px(x) + tw * .65, py(y) + th * .7);
    ctx.moveTo(px(x) + tw * .65, py(y) + th * .3); ctx.lineTo(px(x) + tw * .35, py(y) + th * .7); ctx.stroke();
  }
  ctx.font = `600 ${Math.max(9, Math.min(15, tw / 4))}px system-ui, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const [x, y, n] of t.open) {
    ctx.fillStyle = "#e3effc"; ctx.fillRect(px(x) + 1, py(y) + 1, tw - 1, th - 1);
    ctx.setLineDash([3, 3]); ctx.strokeStyle = "#257de0"; ctx.strokeRect(px(x) + 2.5, py(y) + 2.5, tw - 4, th - 4); ctx.setLineDash([]);
    ctx.fillStyle = "#134a8a"; ctx.fillText(n, px(x) + tw / 2, py(y) + th / 2);
  }
  // flag images arrive asynchronously: draw what is loaded, redraw when the rest is
  const missing = t.placed.map(p => p[2]).filter(c => !imgReady.has(fileOf(c)));
  if (missing.length) ensureImgs(missing).then(liveRedraw);
  for (const [x, y, c] of t.placed) drawFlag(ctx, c, "original", px(x) + 1, py(y) + 1, tw - 1, th - 1, cfg.strictness);
  const prevSet = new Set(prev ? prev.placed.map(p => p[0] + "," + p[1] + "," + p[2]) : []);
  for (const [x, y, c] of t.placed) {
    if (prev && !prevSet.has(x + "," + y + "," + c)) {
      ctx.strokeStyle = "#f47230"; ctx.lineWidth = 3; ctx.strokeRect(px(x) + 2, py(y) + 2, tw - 3, th - 3); ctx.lineWidth = 1;
    }
    if (x === 0 && y === 0) {
      ctx.fillStyle = "rgba(20,33,61,.85)"; ctx.fillRect(px(x) + 2, py(y) + 2, 14, 13);
      ctx.fillStyle = "#fff"; ctx.font = "600 10px system-ui"; ctx.fillText("S", px(x) + 9, py(y) + 9);
    }
  }
  if (cfg.mode === "rect" && cfg.rect_anchor === "corner") { ctx.strokeStyle = "#14213d"; ctx.lineWidth = 2; ctx.strokeRect(1, 1, W - 2, H - 2); ctx.lineWidth = 1; }
  cv.onmousemove = ev => {
    const r = cv.getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / r.width * cols) + v.x0, y = Math.floor((ev.clientY - r.top) / r.height * rows) + v.y0;
    const p = t.placed.find(q => q[0] === x && q[1] === y);
    const o = t.open.find(q => q[0] === x && q[1] === y);
    const d = t.dead.find(q => q[0] === x && q[1] === y);
    if (p) showTip(`<b>${esc(name(p[2]))}</b> (${p[2]})${x === 0 && y === 0 ? "<br>start flag" : ""}${cfg.search === "bnb" && cfg.group_flags ? '<br><span class="tt-muted">stands for its group of interchangeable flags</span>' : ""}`, ev);
    else if (o) showTip(`open cell: <b>${o[2]}</b> candidate flag${o[2] === 1 ? "" : "s"} match every placed neighbour`, ev);
    else if (d) showTip("ruled out: no flag can go here in this branch", ev);
    else hideTip();
  };
  cv.onmouseleave = hideTip;
}

/* ------------------------------------------------------------------ */
/* TAB 5: gallery                                                      */
/* ------------------------------------------------------------------ */
function galleryTitle(g) {
  const c = g.config;
  return `${c.flag_set} · ${c.strictness} · ${c.mode} · ${c.search}${c.reuse_flags ? " · reuse" : ""}`;
}
let galleryToken = 0;
async function renderGallery() {
  const token = ++galleryToken;
  const list = $("#g-list");
  list.innerHTML = "";
  const items = GALLERY.slice().sort((a, b) => b.score - a.score);
  if (!items.length) list.append(h("p", { class: "muted" }, "No saved results. Run tools/build_data.py to import output/*.json."));
  const cards = items.map(g => {
    const thumb = h("div", { class: "thumb" });
    const card = h("div", { class: "g-card" }, thumb,
      h("h4", null, galleryTitle(g)),
      h("p", null, `${g.score} flags · ${g.rows}×${g.cols} · start ${g.start} · ${g.complete ? "exhaustive" : "capped"}`),
      h("p", null, g.file));
    card.addEventListener("click", () => openGallery(g));
    list.append(card);
    return [g, thumb];
  });
  for (const [g, thumb] of cards) {
    if (token !== galleryToken) return;
    const cols = g.grid[0].length;
    const tw = Math.max(4, Math.min(60, Math.floor(230 / cols)));
    const cv = await renderMega(g.grid, "original", tw, g.config.strictness, false, false, Math.min(2, devicePixelRatio || 1));
    cv.style.width = cols * tw + "px";
    thumb.append(cv);
  }
}
function openGallery(g) {
  const det = $("#g-detail");
  det.hidden = false;
  const view = $("#g-view");
  const loadBtn = h("button", { class: "btn primary", onclick: () => loadIntoSearch(g.config) }, "Load these settings into Search");
  mountResult(view, {
    grid: g.grid, strictness: g.config.strictness, complete: g.complete, json: g, filename: g.file.replace(/\.json$/, ""),
    info: [["start", `${name(g.start)} (${g.start})`], ["set", g.config.flag_set], ["strictness", g.config.strictness], ["search", `${g.config.mode} / ${g.config.search}`], ["max states", g.config.max_states ? fmt(g.config.max_states) : "∞"]],
  });
  view.prepend(h("div", { class: "rv-bar" }, h("h3", { style: "margin:0" }, galleryTitle(g)), h("span", { class: "grow" }), loadBtn));
  det.scrollIntoView({ behavior: "smooth", block: "start" });
}
function loadIntoSearch(c) {
  state.set = c.flag_set; state.strictness = c.strictness;
  $("#g-set").value = c.flag_set; $("#g-strict").value = c.strictness;
  fixSelected(); fillFlagSelects();
  sState.mode = c.mode; sState.search = c.search;
  sState.anchor = c.rect_anchor || "corner";        // Python results: first flag in the corner
  setSeg("s-mode", c.mode); setSeg("s-search", c.search); setSeg("s-anchor", sState.anchor);
  syncModeFields(false);
  $("#s-rows").value = c.max_rows ?? ""; $("#s-cols").value = c.max_cols ?? "";
  $("#s-states").value = c.max_states ?? 0; $("#s-time").value = c.time_limit ?? "";
  $("#s-maxflags").value = c.max_flags ?? ""; $("#s-starts").value = (c.starts || []).join(" ");
  $("#s-prune").checked = c.prune !== false; $("#s-group").checked = c.group_flags !== false; $("#s-ties").checked = !!c.find_ties;
  $("#s-shuffle").checked = !!c.random_order; $("#s-seed").value = c.random_order && c.seed != null ? c.seed : "";
  dirty.add("flags"); dirty.add("colours"); dirty.add("matching"); dirty.add("gallery");
  showTab("search");
  invalidate("search");
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */
Object.assign(renderers, { flags: renderFlags, colours: renderColours, matching: renderMatching, search: renderSearchSide, gallery: renderGallery });
initGlobals();
fixSelected();
fillFlagSelects();
initFlags();
initColours();
initMatching();
initSearch();
if (location.protocol === "file:") {
  // pixels cannot be read from file:// images in most browsers: find out early
  loadImg(state.selected).catch(() => null);
}
showTab(location.hash.slice(1) || "search");
})();
