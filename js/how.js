/* Mega Flag: the interactive examples of "How it works". Uses the page's helpers (app.js). */
(() => {
"use strict";

const P = window.MegaFlagPage;
if (!P) return;
const { core, DB, h, $, name, flagImg, setCodes, scoreOf, scoreTableOf, loadProfiles, profileOf } = P;
const SIDES = ["top", "right", "bottom", "left"];
const OPP = { top: "bottom", bottom: "top", left: "right", right: "left" };
const pct = v => Math.round(v * 100) + "%";
const fileOf = c => DB.flags[c].image || c;
const byName = (a, b) => name(a).localeCompare(name(b));
// demos 2 and 3 explain the method: they offer every flag, whatever flag sets are chosen
const EVERY_FLAG = Object.keys(DB.flags).sort(byName);

/** a <select> of flags */
function flagSelect(codes, value, onchange) {
  return h("select", { onchange: e => onchange(e.target.value), "aria-label": "flag" },
    codes.map(c => h("option", { value: c, selected: c === value }, name(c))));
}
/** one reading of a side as a strip of colours: horizontal, or vertical (top to bottom) */
function strip(p, vertical, cls = "") {
  const cv = vertical ? P.canvas(1, p.n) : P.canvas(p.n, 1), ctx = cv.getContext("2d");
  const img = ctx.createImageData(cv.width, cv.height);
  for (let i = 0; i < p.n; i++) img.data.set([p.rgb[3 * i], p.rgb[3 * i + 1], p.rgb[3 * i + 2], p.alpha && !p.alpha[i] ? 0 : 255], 4 * i);
  ctx.putImageData(img, 0, 0);
  cv.className = "hstrip " + (vertical ? "v " : "h ") + cls;
  return cv;
}

/* ------------------------------------------------------------------ 1. tiles */
function demoTiles() {
  const box = $("#demo-tiles");
  const codes = Object.keys(DB.flags).filter(c => DB.flags[c].tile && !DB.flags[c].shaped).sort(byName);
  let cur = codes.includes("ch") ? "ch" : codes[0];
  const out = h("div", { class: "tiles-pair" });
  const show = () => {
    const f = DB.flags[cur];
    out.replaceChildren(
      h("figure", null, h("img", { src: `data/flags/${fileOf(cur)}.png`, alt: `${name(cur)}, real proportions`, class: "orig" }),
        h("figcaption", null, `Real flag · ${ratio(f.original_aspect)}`)),
      h("span", { class: "arrow", "aria-hidden": "true" }, "→"),
      h("figure", null, h("img", { src: `data/tiles/${fileOf(cur)}.png`, alt: `${name(cur)} on its 3:2 tile`, class: "tile32" }),
        h("figcaption", null, "On its tile · 3:2")));
  };
  box.replaceChildren(h("label", { class: "demo-row" }, "Flag ", flagSelect(codes, cur, v => { cur = v; show(); })), out);
  show();
}
function ratio(a) {
  for (const [w, hh] of [[1, 1], [4, 3], [3, 2], [8, 5], [5, 3], [7, 4], [9, 5], [2, 1], [11, 28], [10, 19]]) if (Math.abs(w / hh - a) < 0.02) return `${w}:${hh}`;
  return a.toFixed(2) + ":1";
}

/* ------------------------------------------------------------------ 2. sides */
// a shaped flag is read as tools/edge_profiles.py draws it: its full height, against the left side;
// one narrower than 3:2 (Nepal) leaves the right of the tile empty, a wider one fills it
const narrowShaped = c => DB.flags[c].shaped && DB.flags[c].original_aspect < 1.5;
function demoSides() {
  const box = $("#demo-sides");
  const codes = EVERY_FLAG;   // shaped flags too: their sides are read at their own proportions
  let cur = codes.includes("kz") ? "kz" : codes[0], depth = 0;
  const view = h("div", { class: "sides-view" });
  const show = () => {
    const P0 = SIDES.map(s => profileOf(cur, s));
    if (P0.some(p => !p)) { view.replaceChildren(h("p", { class: "muted" }, "No side colours for this flag.")); return; }
    const pick = s => P0[SIDES.indexOf(s)][depth];
    const cuts = SIDES.map(s => (pick(s).cuts || []).length);
    view.replaceChildren(
      h("div", { class: "sides-grid" },
        h("span"), strip(pick("top"), false), h("span"),
        strip(pick("left"), true), h("img", { src: P.srcOf(cur), alt: name(cur), class: narrowShaped(cur) ? "narrow" : null }), strip(pick("right"), true),
        h("span"), strip(pick("bottom"), false), h("span")),
      h("p", { class: "small muted" }, `Colour changes found: ${SIDES.map((s, i) => `${s} ${cuts[i]}`).join(", ")}.`));
  };
  const depthSel = h("select", { "aria-label": "depth", onchange: e => { depth = +e.target.value; show(); } },
    h("option", { value: 0 }, "1.5% in from the edge"), h("option", { value: 1 }, "3% in from the edge"));
  box.replaceChildren(h("div", { class: "demo-row" },
    h("label", null, "Flag ", flagSelect(codes, cur, v => { cur = v; show(); })),
    h("label", null, "Read ", depthSel)), view);
  loadProfiles().then(show, () => view.replaceChildren(h("p", { class: "muted" }, "The side colours could not be loaded.")));
  view.replaceChildren(h("p", { class: "muted" }, "Loading the side colours…"));
}

/* ------------------------------------------------------------------ 3. scoring two sides */
const EXAMPLES = [
  ["sc", "right", "hu", "Stripes that line up"],
  ["sc", "right", "tj", "Same colours, stripes off"],
  ["tj", "bottom", "sa", "A darker green"],
  ["tj", "bottom", "dm", "A cross reaching the side"],
  ["by", "left", "jp", "A gradient"],
  ["fr", "right", "it", "Different colours"],
  ["np", "bottom", "cv", "Half the side empty"],
];
const DEFAULTS = { near: core.SCORE.near, lightness: core.SCORE.lightness, shift: core.SCORE.shift };
function demoScore() {
  const box = $("#demo-score");
  const codes = EVERY_FLAG;
  const st = { a: "sc", side: "right", b: "hu", ...DEFAULTS };
  const result = h("div", { class: "score-view" });
  const selA = h("span"), selB = h("span");
  const sideSel = h("select", { "aria-label": "side", onchange: e => { st.side = e.target.value; show(); } },
    ["right", "bottom", "left", "top"].map(s => h("option", { value: s }, `${s} side of`)));
  const slider = (key, label, min, max, step, fmt, help) => {
    const val = h("b");
    const input = h("input", { type: "range", min, max, step, value: st[key], "aria-label": label,
      oninput: e => { st[key] = +e.target.value; val.textContent = fmt(st[key]); show(); } });
    val.textContent = fmt(st[key]);
    return h("label", { class: "knob" }, h("span", null, label, " ", val), input, h("small", null, help));
  };
  const knobs = [
    slider("near", "Colour tolerance", 4, 40, 1, v => v, "How far apart two colours may be and still count half."),
    slider("lightness", "Weight of lightness", 0, 1, 0.05, v => pct(v), "Low: light blue goes with blue, maroon with red."),
    slider("shift", "Stripe alignment", 0, 5, 0.25, v => "×" + v, "Points off when colour changes do not line up."),
  ];
  const reset = h("button", { class: "btn small", type: "button", onclick: () => {
    Object.assign(st, DEFAULTS);
    box.querySelectorAll(".knob input").forEach((inp, i) => { inp.value = st[["near", "lightness", "shift"][i]]; inp.dispatchEvent(new Event("input")); });
  } }, "Back to the page's values");
  const setPair = (a, side, b) => {
    Object.assign(st, { a, side, b });
    selA.replaceChildren(flagSelect(codes, a, v => { st.a = v; show(); }));
    selB.replaceChildren(flagSelect(codes, b, v => { st.b = v; show(); }));
    sideSel.value = side;
    show();
  };
  const show = () => {
    const A = profileOf(st.a, st.side), B = profileOf(st.b, OPP[st.side]);
    if (!A || !B) { result.replaceChildren(h("p", { class: "muted" }, "No side colours for this pair.")); return; }
    // the sliders change only this example: the scores the page uses are kept
    const keep = { near: core.SCORE.near, lightness: core.SCORE.lightness, shift: core.SCORE.shift };
    Object.assign(core.SCORE, { near: st.near, lightness: st.lightness, shift: st.shift });
    let r;
    try { r = core.sideScore(A, B); } finally { Object.assign(core.SCORE, keep); }
    const t = P.opt.threshold / 100;
    const vertical = st.side === "top" || st.side === "bottom";
    const first = st.side === "right" || st.side === "bottom" ? st.a : st.b, second = first === st.a ? st.b : st.a;
    const bar = (label, v, cls, note) => h("div", { class: "bd-row" }, h("span", null, label),
      h("span", { class: "bd-bar" }, h("i", { class: cls, style: `width:${Math.max(0, Math.min(1, v)) * 100}%` })),
      h("b", null, note || pct(v)));
    result.replaceChildren(
      h("div", { class: "score-top" },
        h("div", { class: "pair-flags big" + (vertical ? " vertical" : "") }, flagImg(first), flagImg(second)),
        h("div", { class: "score-strips" },
          h("span", null, `${name(st.a)} (${st.side})`), strip(A[r.depths[0]], false),
          h("span", null, `${name(st.b)} (${OPP[st.side]})`), strip(B[r.depths[1]], false),
          h("small", { class: "muted" }, vertical ? "left → right" : "top → bottom"))),
      h("div", { class: "breakdown" },
        bar("Colour agreement", r.colour, "c"),
        bar("Stripes off", r.shift, "s", r.shift > 0.005 ? "−" + pct(r.shift) : "0%"),
        r.gradient ? bar("As a gradient", r.gradient, "g") : null,
        bar("Score", r.score, r.score >= t ? "ok" : "no"),
        h("p", { class: "verdict " + (r.score >= t ? "ok" : "no") },
          r.score >= t ? `Reaches the ${P.opt.threshold}% threshold: these sides may touch.` : `Below the ${P.opt.threshold}% threshold.`)));
  };
  box.replaceChildren(
    h("div", { class: "chips" }, EXAMPLES.filter(([a, , b]) => DB.flags[a] && DB.flags[b]).map(([a, side, b, label]) =>
      h("button", { class: "chip", type: "button", onclick: () => setPair(a, side, b) }, label))),
    h("div", { class: "demo-row" }, h("label", null, "The ", sideSel, " "), selA, h("span", null, "against"), selB),
    result,
    h("div", { class: "knobs" }, knobs, reset));
  result.replaceChildren(h("p", { class: "muted" }, "Loading the side colours…"));
  loadProfiles().then(() => setPair(st.a, st.side, st.b), () => result.replaceChildren(h("p", { class: "muted" }, "The side colours could not be loaded.")));
}

/* ------------------------------------------------------------------ 4. the threshold */
function demoThreshold() {
  const box = $("#demo-threshold");
  let t = P.opt.threshold, data = null, set = null;
  const BINS = 40, H = 170, PAD = { l: 44, r: 10, t: 10, b: 26 };
  const cv = h("canvas", { class: "hist", role: "img" });
  const summary = h("p", { class: "small" }), val = h("b");
  const note = h("p", { class: "small muted axis-note" }, "Pairs of sides by score (square-root scale). Blue: may touch.");
  const input = h("input", { type: "range", min: 50, max: 99, step: 1, value: t, "aria-label": "threshold",
    oninput: e => { t = +e.target.value; draw(); } });
  const use = h("button", { class: "btn small", type: "button", onclick: () => {
    const main = $("#threshold"); main.value = t; main.dispatchEvent(new Event("change"));
  } }, "Use it for the mega flag");
  const collect = () => {
    if (set === P.opt.set && data) return;
    set = P.opt.set;
    const T = scoreTableOf(), codes = setCodes(), idx = codes.map(c => T.index.get(c)).filter(i => i !== undefined), n = T.codes.length;
    const vals = [];
    for (const i of idx) for (const j of idx) if (i !== j) { vals.push(T.right[i * n + j]); vals.push(T.bottom[i * n + j]); }
    const counts = new Array(BINS).fill(0);
    for (const v of vals) counts[Math.min(BINS - 1, Math.floor(v * BINS))]++;
    data = { vals, counts, codes };
  };
  let bars = [];
  const draw = () => {
    collect();
    val.textContent = t + "%";
    // no flag chosen, or only one: no pair of sides to score
    cv.hidden = note.hidden = !data.vals.length;
    if (!data.vals.length) {
      summary.textContent = data.codes.length ? "Choose more flags: one flag alone has no pair of sides to score." : "Choose some flags first: the histogram shows the scores of the flags chosen.";
      return;
    }
    const W = Math.max(280, box.clientWidth), dpr = devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b, bw = pw / BINS;
    // square-root scale: the low scores are far more numerous
    const max = Math.sqrt(Math.max(...data.counts)), y = c => PAD.t + ph - Math.sqrt(c) / max * ph;
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue("--accent").trim() || "#1f6fd1", text2 = css.getPropertyValue("--text-2").trim() || "#5f6570";
    // grid and axes (recessive)
    ctx.font = "11px system-ui, sans-serif"; ctx.fillStyle = text2; ctx.strokeStyle = "#e6e8ed"; ctx.lineWidth = 1;
    for (const c of [100, 1000, 5000, 20000]) {
      if (Math.sqrt(c) > max) continue;
      const yy = Math.round(y(c)) + .5;
      ctx.beginPath(); ctx.moveTo(PAD.l, yy); ctx.lineTo(W - PAD.r, yy); ctx.stroke();
      ctx.textAlign = "right"; ctx.fillText(c >= 1000 ? c / 1000 + "k" : c, PAD.l - 6, yy + 4);
    }
    ctx.textAlign = "center";
    for (let p = 0; p <= 100; p += 20) ctx.fillText(p + "%", PAD.l + p / 100 * pw, H - 8);
    bars = [];
    data.counts.forEach((c, i) => {
      const x0 = PAD.l + i * bw + 1, x1 = PAD.l + (i + 1) * bw - 1, top = y(c);
      ctx.fillStyle = i / BINS >= t / 100 - 1e-9 ? accent : "#c9ced8";
      if (c) {
        const r = Math.min(4, (x1 - x0) / 2, PAD.t + ph - top);
        ctx.beginPath(); ctx.moveTo(x0, PAD.t + ph); ctx.lineTo(x0, top + r); ctx.quadraticCurveTo(x0, top, x0 + r, top);
        ctx.lineTo(x1 - r, top); ctx.quadraticCurveTo(x1, top, x1, top + r); ctx.lineTo(x1, PAD.t + ph); ctx.fill();
      }
      bars.push({ x0: PAD.l + i * bw, x1: PAD.l + (i + 1) * bw, c, lo: i / BINS, hi: (i + 1) / BINS });
    });
    // the threshold
    const tx = Math.round(PAD.l + t / 100 * pw) + .5;
    ctx.strokeStyle = "#14213d"; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(tx, PAD.t); ctx.lineTo(tx, PAD.t + ph); ctx.stroke(); ctx.setLineDash([]);
    const ok = data.vals.filter(v => v >= t / 100).length;
    const weak = new Set([...core.scoreAdjacency(scoreTableOf(), new Set(data.codes), t / 100).weak].map(k => k.split(" ").slice(0, 2).join(" "))).size;
    cv.setAttribute("aria-label", `Histogram of ${data.vals.length} side pair scores; ${ok} reach ${t}%`);
    summary.innerHTML = `<b>${ok.toLocaleString("en-US")}</b> of ${data.vals.length.toLocaleString("en-US")} pairs of sides (${(ok / data.vals.length * 100).toFixed(1)}%) reach ${t}%. ` +
      `${weak} side${weak === 1 ? "" : "s"} reach it with nothing and take their best match instead.`;
  };
  cv.addEventListener("mousemove", ev => {
    const r = cv.getBoundingClientRect(), x = ev.clientX - r.left;
    const b = bars.find(b => x >= b.x0 - 2 && x < b.x1 + 2);
    if (b) P.showTip(`<b>${pct(b.lo)} to ${pct(b.hi)}</b><br>${b.c.toLocaleString("en-US")} pairs of sides`, ev); else P.hideTip();
  });
  cv.addEventListener("mouseleave", P.hideTip);
  box.replaceChildren(h("div", { class: "demo-row" }, h("label", { class: "grow" }, "Threshold ", val, input), use), cv, note, summary);
  draw();
  $("#sets").addEventListener("megaflag:set", () => { data = null; draw(); });
  $("#threshold").addEventListener("change", () => { t = P.opt.threshold; input.value = t; draw(); });
  addEventListener("resize", () => draw());
}

/* ------------------------------------------------------------------ 5. the search */
function demoSearch() {
  $("#demo-search").replaceChildren(h("button", { class: "btn", type: "button", onclick: () => {
    const set = (id, v) => { const e = $(id); e.value = v; e.dispatchEvent(new Event("change")); };
    set("#rows", 4); set("#cols", 4); set("#watch-on", "30");
    if ($("#nolimit").checked) { $("#nolimit").checked = false; $("#nolimit").dispatchEvent(new Event("change")); }
    $(".maker").scrollIntoView({ behavior: "smooth" });
    $("#go").click();
  } }, "Watch a search on a 4 × 4 grid"));
}

/* ------------------------------------------------------------------ 6. different layouts */
function demoSimilar() {
  const box = $("#demo-similar");
  const st = { a: 0, b: 1 };
  const show = () => {
    const run = P.getRun(), ties = run && run.ties && !run.pool ? run.ties : [];
    if (ties.length < 2) {
      box.replaceChildren(h("p", { class: "muted" }, "Make a mega flag with more than one layout to compare two of them here."));
      return;
    }
    st.a = Math.min(st.a, ties.length - 1); st.b = Math.min(st.b, ties.length - 1);
    const A = ties[st.a], B = ties[st.b];
    const pa = core.layoutParts(A), pb = core.layoutParts(B);
    const share = (x, y) => { let i = 0, j = 0, both = 0; while (i < x.length && j < y.length) { if (x[i] === y[j]) { both++; i++; j++; } else if (x[i] < y[j]) i++; else j++; } const all = x.length + y.length - both; return all ? both / all : 1; };
    const f = share(pa.flags, pb.flags), jn = share(pa.joins, pb.joins), c = share(pa.cells, pb.cells);
    const W = core.SIMILARITY, total = W.flags * f + W.joins * jn + W.cells * c;
    const pick = key => h("input", { type: "range", min: 1, max: ties.length, value: st[key] + 1, "aria-label": "layout " + key,
      oninput: e => { st[key] = +e.target.value - 1; show(); } });
    const row = (label, v, w) => h("tr", null, h("td", null, label), h("td", null, pct(v)), h("td", { class: "muted" }, `× ${w}`));
    box.replaceChildren(
      h("div", { class: "sim-grids" },
        h("figure", null, mini(A), h("figcaption", null, `Layout ${st.a + 1} `, pick("a"))),
        h("figure", null, mini(B), h("figcaption", null, `Layout ${st.b + 1} `, pick("b")))),
      h("table", { class: "sim-table" },
        row("Flags both use", f, W.flags), row("Touching pairs both have", jn, W.joins), row("Cells with the same flag", c, W.cells),
        h("tr", { class: "total" }, h("td", null, "Similarity"), h("td", null, pct(total)), h("td"))),
      h("p", { class: "small muted" }, run.similarLimit != null
        ? `This search found more than 100 layouts: it lists those less than ${pct(run.similarLimit)} alike, best first (${ties.length} listed).`
        : `This search lists all its ${ties.length} layouts.`));
  };
  const mini = pl => {
    const xs = pl.map(p => p[0]), ys = pl.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
    const cols = Math.max(...xs) - x0 + 1;
    const g = h("div", { class: "mini-grid", style: `grid-template-columns: repeat(${cols}, 1fr)` });
    for (const [x, y, code] of pl) {
      const im = flagImg(code); im.style.gridColumn = x - x0 + 1; im.style.gridRow = y - y0 + 1; im.title = name(code);
      g.append(im);
    }
    return g;
  };
  show();
  document.addEventListener("megaflag:run", () => { st.a = 0; st.b = 1; show(); });
}

/* ------------------------------------------------------------------ start when the section comes near */
let started = false;
const start = () => {
  if (started) return;
  started = true;
  for (const f of [demoTiles, demoSides, demoScore, demoThreshold, demoSearch, demoSimilar]) {
    try { f(); } catch (e) { console.error(e); }
  }
};
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: "400px" });
  io.observe($("#how"));
} else start();
})();
