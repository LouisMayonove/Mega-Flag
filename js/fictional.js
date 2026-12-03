/* Fictional flags: fill the gaps of a mega flag with made-up flags whose edges
 * match their neighbours.
 *
 * Regularisation: for each gap many designs are scored with
 *     cost = (1 - a) * mismatch + a * complexity
 * mismatch   = mean over the fixed sides of the share of the shared edge whose
 *              colour differs (a boundary shifted by less than the tolerance
 *              does not count), 0 = perfect match;
 * complexity = c / (c + 2) with c = 0.5 * (colours - 1) + 0.35 * boundary length
 *              (in flag heights) + 0.3 * (regions - 1) + 0.8 * thinness of slivers,
 *              measured on the drawn design, + 0.6 for free-form layouts (blocks,
 *              nearest edge) which look less like a flag; 0 = plain field;
 * a (0..1) is the simplicity weight. a = 0 keeps the most accurate design (the
 * simplest among equally accurate ones); larger a accepts edges that differ
 * from the neighbours in exchange for simpler flags.
 * Candidates are the designs below, built from every subset of the fixed sides,
 * from the sides reduced to their main colour, and plain fields; optionally also
 * with a Union Jack canton in one corner. A canton is only kept where a neighbour
 * shows a Union Jack on a side it touches (that side matches almost exactly and
 * the design matches better than without it), is scored with the
 * complexity of the design without it, and is never placed next to a gap that is
 * still to be filled.
 *
 * Each gap has up to four fixed sides: the facing edge of each neighbour
 * (colour runs). Designs are tried in order:
 *   1. flag-like templates whose parameters are read off the fixed sides:
 *      horizontal stripes, vertical stripes, quartered / cross;
 *   2. fallback: every pixel takes the colour of the nearest fixed side
 *      (gives stripes, triangles and saltire-like divisions), with a central
 *      emblem over the point where the divisions meet.
 * A central emblem never reaches the sampled border, so it does not change
 * the edges. Every design is drawn, read back with the same colour
 * classification and edge extraction as the real flags, and kept only if
 * its edges match every neighbour.
 * Gaps are filled most constrained first; fictional neighbours count as
 * neighbours for the gaps filled after them.
 */
function MegaFlagFictional(core, PAL, hooks) {
  // hooks.gridOf(code): a real flag's 24 x 36 letter grid (for scoring designs built on it);
  // hooks.drawReal(ctx, code, x, y, w, h, style): draw a real flag in the page's view style
  "use strict";
  hooks = hooks || {};
  const SIDES = core.SIDES, OPP = core.OPPOSITE;
  const STEP = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
  const VW = 180, VH = 120;                 // verification canvas (3:2)
  const SW = 60, SH = 40;                   // scoring canvas
  const registry = new Map();               // id -> fictional flag
  let counter = 0;

  // while one made-up flag is drawn: its colours in the shades of its neighbours (name -> [r, g, b])
  let shades = null;
  const rgb = n => `rgb(${(shades && shades[n] || PAL[n]).join(",")})`;
  const paletteAt = level => [...new Set(core.NAMES.map(n => core.fold(n, level)))];
  function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
  function rng(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------- reading the fixed sides ---------------- */
  // a partial edge (last run ends before 1) only fixes its own span: extend it
  function full(runs) {
    if (!runs) return runs;
    const r = runs.map(x => x.slice());
    r[r.length - 1][2] = 1;
    return r;
  }
  // colour of a one-run edge; null if the side is free; false if it has several runs
  function single(runs) { return runs == null ? null : runs.length === 1 ? runs[0][0] : false; }
  // two opposite sides that must show the same runs (both ends of the same stripes)
  function pair(a, b, tol) {
    if (a && b) {
      if (!core.edgesMatch(a, b, tol)) return undefined;
      return full(a[a.length - 1][2] >= b[b.length - 1][2] ? a : b);
    }
    return full(a || b) || null;
  }
  // an edge with 2+ runs seen as  first | middle runs | last
  function split(runs) {
    if (!runs || runs.length < 2) return null;
    const r = full(runs);
    return { first: r[0][0], a: r[0][2], mid: r.slice(1, -1), b: r[r.length - 1][1], last: r[r.length - 1][0] };
  }
  function division(e1, e2, tol) {
    const s1 = split(e1), s2 = split(e2);
    if (s1 && s2) {
      if (Math.abs(s1.a - s2.a) > tol || Math.abs(s1.b - s2.b) > tol ||
          s1.mid.map(r => r[0]).join() !== s2.mid.map(r => r[0]).join()) return undefined;
      return s1;
    }
    return s1 || s2 || null;
  }

  /* ---------------- templates ---------------- */
  function fitH(req, tol, pick) {
    const S = pair(req.left, req.right, tol);
    if (S === undefined) return null;
    const t = single(req.top), b = single(req.bottom);
    if (t === false || b === false) return null;
    let stripes = S;
    if (!stripes) {
      if (!t && !b) return null;
      if (t && b) stripes = t === b ? [[t, 0, 1 / 3], [pick([t]), 1 / 3, 2 / 3], [t, 2 / 3, 1]] : [[t, 0, 0.5], [b, 0.5, 1]];
      else if (t) stripes = [[t, 0, 0.5], [pick([t]), 0.5, 1]];
      else stripes = [[pick([b]), 0, 0.5], [b, 0.5, 1]];
    }
    if (t && stripes[0][0] !== t) return null;
    if (b && stripes[stripes.length - 1][0] !== b) return null;
    return { kind: "h", stripes };
  }
  function fitV(req, tol, pick) {
    const S = pair(req.top, req.bottom, tol);
    if (S === undefined) return null;
    const l = single(req.left), r = single(req.right);
    if (l === false || r === false) return null;
    let stripes = S;
    if (!stripes) {
      if (!l && !r) return null;
      if (l && r) stripes = l === r ? [[l, 0, 1 / 3], [pick([l]), 1 / 3, 2 / 3], [l, 2 / 3, 1]] : [[l, 0, 0.5], [r, 0.5, 1]];
      else if (l) stripes = [[l, 0, 0.5], [pick([l]), 0.5, 1]];
      else stripes = [[pick([r]), 0, 0.5], [r, 0.5, 1]];
    }
    if (l && stripes[0][0] !== l) return null;
    if (r && stripes[stripes.length - 1][0] !== r) return null;
    return { kind: "v", stripes };
  }
  // four quarters, optionally separated by a vertical and a horizontal bar (a cross)
  function fitQuad(req, tol, pick) {
    const vd = division(req.top, req.bottom, tol), hd = division(req.left, req.right, tol);
    if (!vd || !hd) return null;
    const Q = [null, null, null, null];     // top-left, top-right, bottom-left, bottom-right
    const set = (i, c) => { if (c == null) return true; if (Q[i] && Q[i] !== c) return false; Q[i] = c; return true; };
    const ends = runs => { if (!runs) return [null, null]; const r = full(runs); return [r[0][0], r[r.length - 1][0]]; };
    const [t0, t1] = ends(req.top), [b0, b1] = ends(req.bottom), [l0, l1] = ends(req.left), [r0, r1] = ends(req.right);
    if (!(set(0, t0) && set(1, t1) && set(2, b0) && set(3, b1) && set(0, l0) && set(2, l1) && set(1, r0) && set(3, r1))) return null;
    Q[3] = Q[3] || Q[0]; Q[0] = Q[0] || Q[3]; Q[1] = Q[1] || Q[2]; Q[2] = Q[2] || Q[1];
    for (let i = 0; i < 4; i++) if (!Q[i]) Q[i] = pick(Q.filter(Boolean));
    return { kind: "quad", q: Q, v: { a: vd.a, b: vd.b, mid: vd.mid }, h: { a: hd.a, b: hd.b, mid: hd.mid } };
  }
  /* Templates with a parametric family: parameters are read off the fixed sides
   * in every plausible way and the scoring keeps the best. */
  const first = runs => runs ? runs[0][0] : null;
  const last = runs => runs ? runs[runs.length - 1][0] : null;
  const opts = (...xs) => [...new Set(xs.filter(x => x != null))];
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  // horizontal stripes for the fly part: the right edge, or built from the top and bottom colours
  function flyStripes(req, pick) {
    const out = [];
    if (req.right) out.push(full(req.right));
    const top = req.top ? last(req.top) : null, bot = last(req.bottom);
    if (top && bot) out.push(top === bot ? [[top, 0, 1]] : [[top, 0, 0.5], [bot, 0.5, 1]]);
    else if (top || bot) out.push([[top || bot, 0, 1]]);
    if (!out.length) { const a = pick([]), c = pick([a]); out.push([[a, 0, 0.5], [c, 0.5, 1]]); }
    return out;
  }
  // hoist triangle (Czechia, Cuba, Sudan): triangle on the hoist over horizontal stripes
  function fitTri(req, pick) {
    const out = [];
    const tc = req.left ? opts(first(req.left), req.left.length > 1 ? null : first(req.left)) : [pick([])];
    for (const stripes of flyStripes(req, pick)) for (const colour of tc) for (const depth of [0.45, 0.5])
      if (!(stripes.length === 1 && stripes[0][0] === colour)) out.push({ kind: "tri", colour, depth, stripes });
    return out;
  }
  // vertical band on the hoist (UAE, Benin, Madagascar), horizontal stripes on the rest
  function fitBand(req, pick) {
    const out = [];
    const bc = req.left ? opts(first(req.left)) : opts(first(req.top), first(req.bottom));
    if (!bc.length) bc.push(pick([]));
    const widths = new Set([0.25, 0.33]);
    for (const e of [req.top, req.bottom]) if (e && e.length > 1) widths.add(clamp(Math.round(e[0][2] * 100) / 100, 0.12, 0.5));
    for (const stripes of flyStripes(req, pick)) for (const colour of bc) for (const width of widths)
      if (!(stripes.length === 1 && stripes[0][0] === colour)) out.push({ kind: "band", colour, width, stripes });
    return out;
  }
  // diagonal bend (Congo, Tanzania, Namibia): two triangles, optionally with a band along the diagonal.
  // "/" runs from the lower hoist to the upper fly, "\" from the upper hoist to the lower fly.
  function fitBend(req, pick) {
    const out = [];
    const R = SIDES.reduce((o, k) => (o[k] = req[k] ? full(req[k]) : null, o), {});
    const bandOf = (runs, atStart) => {                 // band colour and width from a 2+ run edge
      if (!runs || runs.length < 2) return null;
      const r = atStart ? runs[0] : runs[runs.length - 1];
      return [r[0], clamp(Math.round(2 * (r[2] - r[1]) * 100) / 100, 0.06, 1)];
    };
    for (const dir of ["/", "\\"]) {
      // A: region at the hoist end of the top edge for "/", (upper-left); C: the opposite region
      let A, C, bands;
      if (dir === "/") {
        A = opts(first(R.top), first(R.left)); C = opts(last(R.bottom), last(R.right));
        bands = [bandOf(R.top, false), bandOf(R.left, false), bandOf(R.bottom, true), bandOf(R.right, true)];
      } else {
        A = opts(last(R.top), first(R.right)); C = opts(last(R.left), first(R.bottom));
        bands = [bandOf(R.top, true), bandOf(R.right, false), bandOf(R.left, true), bandOf(R.bottom, false)];
      }
      if (!A.length) A.push(pick([]));
      if (!C.length) C.push(pick(A));
      const bs = [[null, 0]];
      const seen = new Set();
      for (const b of bands) if (b && !seen.has(b.join())) { seen.add(b.join()); bs.push(b); }
      for (const a of A) for (const c of C) for (const [m, bw] of bs) {
        if (a === c && !m) continue;
        if (m && (m === a || m === c)) continue;
        out.push({ kind: "bend", dir, a, c, m, bw: m ? bw : 0 });
      }
    }
    return out;
  }

  /* ---------------- rectangular blocks: Potts labelling of a grid ----------------
   * The gap is cut into a grid whose lines are every colour change on the fixed
   * sides plus a coarse even grid (its step is the smallest block size, which
   * keeps the solution from using hairline slivers). Each cell gets one of the
   * colours of the fixed sides, minimising
   *   sum over cells on a fixed side: W * length  if it differs from the neighbour there
   * + sum over adjacent cells with different colours: length of their shared border
   * (a Potts model). The minimum is found with alpha-expansion: for each colour in
   * turn, a minimum cut decides which cells switch to it; repeated until no change.
   */
  function minCut(n, s, t, edges) {
    // Dinic max-flow; returns the nodes on the source side of a minimum cut
    const head = new Int32Array(n).fill(-1), to = [], cap = [], next = [];
    const addEdge = (u, v, c) => {
      to.push(v); cap.push(c); next.push(head[u]); head[u] = to.length - 1;
      to.push(u); cap.push(0); next.push(head[v]); head[v] = to.length - 1;
    };
    for (const [u, v, c] of edges) if (c > 0) addEdge(u, v, c);
    const level = new Int32Array(n), it = new Int32Array(n);
    const bfs = () => {
      level.fill(-1); level[s] = 0;
      const q = [s];
      for (let k = 0; k < q.length; k++) for (let e = head[q[k]]; e >= 0; e = next[e])
        if (cap[e] > 1e-12 && level[to[e]] < 0) { level[to[e]] = level[q[k]] + 1; q.push(to[e]); }
      return level[t] >= 0;
    };
    const dfs = (u, f) => {
      if (u === t) return f;
      for (; it[u] >= 0; it[u] = next[it[u]]) {
        const e = it[u], v = to[e];
        if (cap[e] > 1e-12 && level[v] === level[u] + 1) {
          const d = dfs(v, Math.min(f, cap[e]));
          if (d > 0) { cap[e] -= d; cap[e ^ 1] += d; return d; }
        }
      }
      return 0;
    };
    while (bfs()) { it.set(head); while (dfs(s, Infinity) > 0); }
    return level.map(l => l >= 0);           // reachable from s in the residual graph
  }
  function cuts(boundaries, step) {
    const out = [0, 1];
    const near = (x, d) => out.some(y => Math.abs(y - x) < d);
    for (const b of boundaries) if (b > 0.02 && b < 0.98 && !near(b, 0.02)) out.push(b);
    for (let k = 1; k * step < 1 - 1e-9; k++) if (!near(k * step, step / 2)) out.push(k * step);
    return out.sort((a, b) => a - b);
  }
  function fitGrid(req, nx, ny) {
    const fixed = SIDES.filter(s => req[s]);
    if (!fixed.length) return null;
    const R = {};
    for (const s of fixed) R[s] = full(req[s]);
    const labels = [...new Set(fixed.flatMap(s => R[s].map(x => x[0])))];
    if (labels.length < 2) return null;                       // a plain field covers it
    const inner = s => R[s] ? R[s].slice(0, -1).map(x => x[2]) : [];
    const xs = cuts([...inner("top"), ...inner("bottom")], 1 / nx);
    const ys = cuts([...inner("left"), ...inner("right")], 1 / ny);
    const C = xs.length - 1, Rw = ys.length - 1, N = C * Rw, W = 20;
    const cw = c => (xs[c + 1] - xs[c]) * 1.5, rh = r => ys[r + 1] - ys[r];   // lengths in flag heights
    // data costs: data[i][l]
    const data = Array.from({ length: N }, () => new Float64Array(labels.length));
    const want = (i, colour, len) => labels.forEach((l, k) => { if (l !== colour) data[i][k] += W * len; });
    for (let c = 0; c < C; c++) {
      const mid = (xs[c] + xs[c + 1]) / 2;
      if (R.top) want(c, runAt(R.top, mid), cw(c));
      if (R.bottom) want((Rw - 1) * C + c, runAt(R.bottom, mid), cw(c));
    }
    for (let r = 0; r < Rw; r++) {
      const mid = (ys[r] + ys[r + 1]) / 2;
      if (R.left) want(r * C, runAt(R.left, mid), rh(r));
      if (R.right) want(r * C + C - 1, runAt(R.right, mid), rh(r));
    }
    const pairs = [];
    for (let r = 0; r < Rw; r++) for (let c = 0; c < C; c++) {
      if (c + 1 < C) pairs.push([r * C + c, r * C + c + 1, rh(r)]);
      if (r + 1 < Rw) pairs.push([r * C + c, (r + 1) * C + c, cw(c)]);
    }
    // start: each cell takes its cheapest colour
    const f = new Int32Array(N);
    for (let i = 0; i < N; i++) { let b = 0; for (let k = 1; k < labels.length; k++) if (data[i][k] < data[i][b]) b = k; f[i] = b; }
    const energy = () => { let e = 0; for (let i = 0; i < N; i++) e += data[i][f[i]]; for (const [p, q, w] of pairs) if (f[p] !== f[q]) e += w; return e; };
    let E = energy();
    for (let round = 0; round < 6; round++) {
      let improved = false;
      for (let a = 0; a < labels.length; a++) {
        // binary problem: x = 0 keep the current colour, x = 1 switch to a
        const S = N, T = N + 1, edges = [];
        const lin = new Float64Array(N);         // coefficient of x_p
        for (let i = 0; i < N; i++) {
          edges.push([S, i, data[i][a]]);          // paid when x = 1
          edges.push([i, T, data[i][f[i]]]);       // paid when x = 0
        }
        for (const [p, q, w] of pairs) {
          const A = f[p] !== f[q] ? w : 0, B = f[p] !== a ? w : 0, Cc = a !== f[q] ? w : 0, D = 0;
          // E = A + (Cc - A) x_p + (D - Cc) x_q + (B + Cc - A - D)(1 - x_p) x_q
          lin[p] += Cc - A; lin[q] += D - Cc;
          edges.push([p, q, B + Cc - A - D]);
        }
        for (let i = 0; i < N; i++) {
          if (lin[i] >= 0) edges.push([S, i, lin[i]]); else edges.push([i, T, -lin[i]]);
        }
        const inS = minCut(N + 2, S, T, edges);
        const old = f.slice();
        for (let i = 0; i < N; i++) if (!inS[i]) f[i] = a;
        const E2 = energy();
        if (E2 < E - 1e-9) { E = E2; improved = true; } else f.set(old);
      }
      if (!improved) break;
    }
    return { kind: "grid", xs, ys, cells: Array.from(f, k => labels[k]) };
  }

  // fallback: nearest fixed side
  function fitNearest(req) {
    const sides = {};
    for (const s of SIDES) sides[s] = req[s] ? full(req[s]) : null;
    return { kind: "nearest", sides };
  }
  function randomDesign(pick, r) {
    const a = pick([]), b = pick([a]), c = pick([b]);
    return { kind: r() < 0.5 ? "h" : "v", stripes: [[a, 0, 1 / 3], [b, 1 / 3, 2 / 3], [c, 2 / 3, 1]] };
  }
  function withEmblem(d, pick, r) {
    const used = new Set();
    if (d.stripes) d.stripes.forEach(s => used.add(s[0]));
    if (d.q) d.q.forEach(c => used.add(c));
    if (d.sides) for (const s of SIDES) if (d.sides[s]) d.sides[s].forEach(x => used.add(x[0]));
    const shapes = ["disc", "star", "diamond"];
    return { ...d, emblem: { shape: shapes[Math.floor(r() * shapes.length)], colour: pick([...used]), size: 0.13 + r() * 0.07 } };
  }
  const KIND = { h: "horizontal stripes", v: "vertical stripes", quad: "quartered / cross", nearest: "built from its neighbours' edges",
                 tri: "hoist triangle", band: "hoist band", bend: "diagonal bend", grid: "rectangular blocks" };
  const CORNER = { tl: ["top", "left"], tr: ["top", "right"], bl: ["bottom", "left"], br: ["bottom", "right"] };
  const CORNER_NAME = { tl: "top-left", tr: "top-right", bl: "bottom-left", br: "bottom-right" };
  const kindOf = d => (d.kind === "real" ? `${hooks.nameOf ? hooks.nameOf(d.code) : d.code} as a base` : d.kind === "h" && d.stripes.length === 1 ? "plain field" : KIND[d.kind]) +
    (d.emblem ? " with an emblem" : "") + (d.canton ? `, Union Jack canton (${CORNER_NAME[d.canton]})` : "");
  // canton rectangle as fractions of the flag: a quarter, in the given corner
  const cantonRect = c => [c[1] === "l" ? 0 : 0.5, c[0] === "t" ? 0 : 0.5, 0.5, 0.5];

  /* ---------------- drawing ---------------- */
  const nearestCache = new Map();
  function runAt(runs, t) {
    for (const [c, , e] of runs) if (t < e) return c;
    return runs[runs.length - 1][0];
  }
  function nearestCanvas(d, w, h) {
    const key = JSON.stringify(d.sides) + "|" + w + "x" + h;
    if (nearestCache.has(key)) return nearestCache.get(key);
    if (nearestCache.size > 400) nearestCache.clear();
    const cv = canvas(w, h), ctx = cv.getContext("2d"), img = ctx.createImageData(w, h), px = img.data;
    const S = d.sides;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w, v = (y + 0.5) / h;
      let best = Infinity, col = "white";
      if (S.top && v < best) { best = v; col = runAt(S.top, u); }
      if (S.bottom && 1 - v < best) { best = 1 - v; col = runAt(S.bottom, u); }
      if (S.left && u < best) { best = u; col = runAt(S.left, v); }
      if (S.right && 1 - u < best) { best = 1 - u; col = runAt(S.right, v); }
      const c = PAL[col], k = (y * w + x) * 4;
      px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    nearestCache.set(key, cv);
    return cv;
  }
  /** Union Jack in the rectangle (x, y, w, h), in the palette's blue, white and red */
  function unionJack(ctx, x, y, w, h) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.translate(x, y);
    const u = h / 30;                                   // the flag's unit: 30 units high
    ctx.fillStyle = rgb("blue"); ctx.fillRect(0, 0, w, h);
    const bar = (x0, y0, x1, y1, width, colour) => {
      ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.lineCap = "butt";
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    };
    // white saltire
    bar(0, 0, w, h, 6 * u, rgb("white")); bar(w, 0, 0, h, 6 * u, rgb("white"));
    // red saltire, counterchanged: in each quarter the red stripe lies on one side of the diagonal
    const len = Math.hypot(w, h), off = 1.5 * u;
    const nx = -h / len * off, ny = w / len * off;      // normal of the "\" diagonal
    const quarter = (qx, qy, fn) => { ctx.save(); ctx.beginPath(); ctx.rect(qx * w / 2, qy * h / 2, w / 2, h / 2); ctx.clip(); fn(); ctx.restore(); };
    quarter(0, 0, () => bar(0 - nx, 0 - ny, w - nx, h - ny, 2 * u, rgb("red")));
    quarter(1, 1, () => bar(0 + nx, 0 + ny, w + nx, h + ny, 2 * u, rgb("red")));
    const mx = h / len * off, my = w / len * off;       // normal of the "/" diagonal
    quarter(1, 0, () => bar(w - mx, 0 + my, 0 - mx, h + my, 2 * u, rgb("red")));
    quarter(0, 1, () => bar(w + mx, 0 - my, 0 + mx, h - my, 2 * u, rgb("red")));
    // St George's cross
    ctx.fillStyle = rgb("white"); ctx.fillRect(w / 2 - 5 * u, 0, 10 * u, h); ctx.fillRect(0, h / 2 - 5 * u, w, 10 * u);
    ctx.fillStyle = rgb("red"); ctx.fillRect(w / 2 - 3 * u, 0, 6 * u, h); ctx.fillRect(0, h / 2 - 3 * u, w, 6 * u);
    ctx.restore();
  }
  function star(ctx, cx, cy, R) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? R * 0.42 : R, a = -Math.PI / 2 + i * Math.PI / 5;
      ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
    ctx.closePath(); ctx.fill();
  }
  const LETTERS = "ROYGBWKLMPV";
  function drawLetterGrid(ctx, g, w, h) {
    const gh = g.length, gw = g[0].length;
    for (let r = 0; r < gh; r++) {
      const y0 = Math.round(r / gh * h), y1 = Math.round((r + 1) / gh * h);
      let c0 = 0;
      for (let c = 1; c <= gw; c++) {
        if (c < gw && g[r][c] === g[r][c0]) continue;      // one rectangle per run of a row
        const k = LETTERS.indexOf(g[r][c0]);
        if (k >= 0) {
          ctx.fillStyle = rgb(core.NAMES[k]);
          ctx.fillRect(Math.round(c0 / gw * w), y0, Math.round(c / gw * w) - Math.round(c0 / gw * w) + 0.5, y1 - y0 + 0.5);
        }
        c0 = c;
      }
    }
  }
  function drawDesign(ctx, d, x, y, w, h, style) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.translate(x, y);
    const X = t => Math.round(t * w), Y = t => Math.round(t * h);
    // blocks overlap by half a pixel (clipped at the flag's border): at fractional device
    // positions, rectangles that only touch leave faint seams between them
    const rect = (c, x0, y0, x1, y1) => {
      ctx.fillStyle = rgb(c);
      ctx.fillRect(X(x0), Y(y0), X(x1) - X(x0) + (x1 < 1 ? 0.5 : 0), Y(y1) - Y(y0) + (y1 < 1 ? 0.5 : 0));
    };
    if (d.kind === "h") for (const [c, a, b] of d.stripes) rect(c, 0, a, 1, b);
    else if (d.kind === "v") for (const [c, a, b] of d.stripes) rect(c, a, 0, b, 1);
    else if (d.kind === "quad") {
      const { v, h: hz, q } = d;
      rect(q[0], 0, 0, v.a, hz.a); rect(q[1], v.b, 0, 1, hz.a);
      rect(q[2], 0, hz.b, v.a, 1); rect(q[3], v.b, hz.b, 1, 1);
      for (const [c, a, b] of v.mid) rect(c, a, 0, b, 1);          // vertical bar
      for (const [c, a, b] of hz.mid) rect(c, 0, a, 1, b);         // horizontal bar
      if (!v.mid.length && v.a !== v.b) { rect(q[0], v.a, 0, v.b, hz.a); rect(q[2], v.a, hz.b, v.b, 1); }
      if (!hz.mid.length && hz.a !== hz.b) { rect(q[0], 0, hz.a, v.a, hz.b); rect(q[1], v.b, hz.a, 1, hz.b); }
    } else if (d.kind === "real") {
      // a real flag as the base (with a canton on top): the page draws it in its view style;
      // for scoring, its simplified letter grid
      if (style && hooks.drawReal) hooks.drawReal(ctx, d.code, 0, 0, w, h, style);
      else drawLetterGrid(ctx, hooks.gridOf(d.code), w, h);
    } else if (d.kind === "grid") {
      const C = d.xs.length - 1;
      d.cells.forEach((c, i) => rect(c, d.xs[i % C], d.ys[Math.floor(i / C)], d.xs[i % C + 1], d.ys[Math.floor(i / C) + 1]));
    } else if (d.kind === "tri" || d.kind === "band") {
      for (const [c, a, b] of d.stripes) rect(c, 0, a, 1, b);
      ctx.fillStyle = rgb(d.colour);
      if (d.kind === "band") ctx.fillRect(0, 0, X(d.width), h);
      else { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(d.depth * w, h / 2); ctx.lineTo(0, h); ctx.closePath(); ctx.fill(); }
    } else if (d.kind === "bend") {
      const poly = (colour, pts) => { ctx.fillStyle = rgb(colour); ctx.beginPath(); pts.forEach(([u, v]) => ctx.lineTo(u * w, v * h)); ctx.closePath(); ctx.fill(); };
      const k = d.bw / 2;
      ctx.fillStyle = rgb(d.m || d.a); ctx.fillRect(0, 0, w, h);
      if (d.dir === "/") {
        poly(d.a, [[0, 0], [1 - k, 0], [0, 1 - k]]);                 // u + v < 1 - k
        poly(d.c, [[1, k], [1, 1], [k, 1]]);                         // u + v > 1 + k
      } else {
        poly(d.a, [[k, 0], [1, 0], [1, 1 - k]]);                     // v < u - k (upper fly)
        poly(d.c, [[0, k], [0, 1], [1 - k, 1]]);                     // v > u + k (lower hoist)
      }
    } else if (d.kind === "nearest") {
      ctx.drawImage(nearestCanvas(d, Math.max(1, Math.round(w)), Math.max(1, Math.round(h))), 0, 0, w, h);
    }
    if (d.canton) {
      const [fx, fy, fw, fh] = cantonRect(d.canton);
      unionJack(ctx, Math.round(fx * w), Math.round(fy * h), Math.round((fx + fw) * w) - Math.round(fx * w), Math.round((fy + fh) * h) - Math.round(fy * h));
    }
    if (d.emblem) {
      const R = d.emblem.size * h, cx = w / 2, cy = h / 2;
      ctx.fillStyle = rgb(d.emblem.colour);
      if (d.emblem.shape === "disc") { ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill(); }
      else if (d.emblem.shape === "star") star(ctx, cx, cy, R * 1.25);
      else { ctx.beginPath(); ctx.moveTo(cx, cy - R * 1.2); ctx.lineTo(cx + R * 1.2, cy); ctx.lineTo(cx, cy + R * 1.2); ctx.lineTo(cx - R * 1.2, cy); ctx.closePath(); ctx.fill(); }
    }
    ctx.restore();
  }

  /* ---------------- checking with the real pipeline ---------------- */
  // Reading pixels back from a canvas has a large fixed cost, so designs are drawn
  // side by side on one atlas and read with a single getImageData.
  let atlas = null;
  function readDesigns(designs, level, params, w, h) {
    const per = Math.max(1, Math.min(designs.length, Math.floor(4096 / w)));
    const W = per * w, H = Math.ceil(designs.length / per) * h;
    if (!atlas || atlas.canvas.width < W || atlas.canvas.height < H) {
      const cv = canvas(Math.max(W, atlas ? atlas.canvas.width : 0), Math.max(H, atlas ? atlas.canvas.height : 0));
      atlas = cv.getContext("2d", { willReadFrequently: true });
    }
    atlas.clearRect(0, 0, W, H);
    designs.forEach((d, i) => drawDesign(atlas, d, (i % per) * w, Math.floor(i / per) * h, w, h));
    const all = core.classifyPixels(atlas.getImageData(0, 0, W, H).data, params);
    const pts = core.edgeSamplePoints(w, h, false, params), lut = core.foldLut(level);
    // read the way the flags' edges are read, corner wedges included
    const pts2 = params.cornerWedges ? core.edgeSamplePoints(w, h, false, { ...params, edgeInset: params.edgeInset / 2 }) : null;
    return designs.map((d, i) => {
      const ox = (i % per) * w, oy = Math.floor(i / per) * h, cls = new Int8Array(w * h);
      for (let y = 0; y < h; y++) cls.set(all.subarray((oy + y) * W + ox, (oy + y) * W + ox + w), y * w);
      // the edges at one strictness level, as extractFlag reads them
      const edges = {};
      for (const side of SIDES) {
        edges[side] = core.finishEdge(core.toRuns(pts[side].map(([x, y]) => lut[cls[y * w + x]]), params.minRun), params.minPartial);
        if (pts2) edges[side] = core.dropCornerWedges(edges[side], core.toRuns(pts2[side].map(([x, y]) => lut[cls[y * w + x]]), 0));
      }
      return { cls, edges };
    });
  }
  function readDesign(d, level, params, w, h) { return readDesigns([d], level, params, w, h)[0]; }

  /* ---------------- the sides read as the real flags' sides are (tools/edge_profiles.py) ---------------- */
  // 40 colours along each side, at two depths, each the mean of its stretch over a band two
  // pixels deep: scored against the neighbours with core.sideScore, like real flags
  const PW = 120, PH = 80, DEPTHS = [0.015, 0.03], SAMPLES = 40;
  let patlas = null;
  function profilesOf(designs, withShades) {
    const per = Math.max(1, Math.min(designs.length, Math.floor(4096 / PW)));
    const W = per * PW, H = Math.ceil(designs.length / per) * PH;
    if (!patlas || patlas.canvas.width < W || patlas.canvas.height < H) {
      const cv = canvas(Math.max(W, patlas ? patlas.canvas.width : 0), Math.max(H, patlas ? patlas.canvas.height : 0));
      patlas = cv.getContext("2d", { willReadFrequently: true });
    }
    const AW = patlas.canvas.width;
    patlas.clearRect(0, 0, W, H);
    shades = withShades;
    try { designs.forEach((d, i) => drawDesign(patlas, d, (i % per) * PW, Math.floor(i / per) * PH, PW, PH)); }
    finally { shades = null; }
    const data = patlas.getImageData(0, 0, AW, H).data;
    return designs.map((d, i) => {
      const ox = (i % per) * PW, oy = Math.floor(i / per) * PH, out = {};
      for (const side of SIDES) {
        const vertical = side === "left" || side === "right", len = vertical ? PH : PW;
        out[side] = DEPTHS.map(depth => {
          const k = Math.round(depth * (vertical ? PW : PH)), rgbs = new Uint8Array(SAMPLES * 3);
          for (let j = 0; j < SAMPLES; j++) {
            const a = Math.round(j * len / SAMPLES), b = Math.round((j + 1) * len / SAMPLES), sum = [0, 0, 0];
            let m = 0;
            for (let t = a; t < b; t++) for (let band = 0; band < 2; band++) {
              const x = side === "left" ? k + band : side === "right" ? PW - k - 2 + band : t;
              const y = side === "top" ? k + band : side === "bottom" ? PH - k - 2 + band : t;
              const q = 4 * ((oy + y) * AW + ox + x);
              sum[0] += data[q]; sum[1] += data[q + 1]; sum[2] += data[q + 2]; m++;
            }
            for (let c = 0; c < 3; c++) rgbs[3 * j + c] = Math.round(sum[c] / Math.max(1, m));
          }
          return core.profileFromRGB(rgbs);
        });
      }
      return out;
    });
  }
  /** the neighbours' shades of the palette colours: each sample of their touching sides goes to
   *  the nearest palette colour, and each colour takes the mean of its samples */
  function shadesOf(reqProfiles, palette) {
    const sum = {}, cnt = {};
    for (const prof of Object.values(reqProfiles)) {
      const p = prof[0];
      for (let i = 0; i < p.n; i++) {
        if (p.alpha && !p.alpha[i]) continue;
        const c = [p.rgb[3 * i], p.rgb[3 * i + 1], p.rgb[3 * i + 2]];
        let best = null, bd = Infinity;
        for (const n of palette) {
          const d = PAL[n].reduce((t, v, k) => t + (v - c[k]) ** 2, 0);
          if (d < bd) { bd = d; best = n; }
        }
        sum[best] = (sum[best] || [0, 0, 0]).map((v, k) => v + c[k]);
        cnt[best] = (cnt[best] || 0) + 1;
      }
    }
    const out = {};
    for (const n of Object.keys(sum)) if (cnt[n] >= 2) out[n] = sum[n].map(v => Math.round(v / cnt[n]));
    return out;
  }
  /** how badly a design's sides match the neighbours: the mean of 1 - side score (core.sideScore) */
  function profileMismatch(prof, reqProfiles) {
    let t = 0, n = 0;
    for (const [s, want] of Object.entries(reqProfiles)) { t += 1 - core.sideScore(prof[s], want).score; n++; }
    return n ? t / n : 0;
  }
  // scores of designs at the scoring size; designs recur from gap to gap
  const scoreCache = new Map();
  let cacheParams = null;
  function scoreDesigns(designs, level, params) {
    if (params !== cacheParams) { scoreCache.clear(); cacheParams = params; }   // new colour parameters
    if (scoreCache.size > 20000) scoreCache.clear();
    const keys = designs.map(d => level + JSON.stringify(d));
    const todo = designs.filter((d, i) => !scoreCache.has(keys[i]));
    if (todo.length) readDesigns(todo, level, params, SW, SH).forEach(({ cls, edges }, i) =>
      scoreCache.set(level + JSON.stringify(todo[i]), { edges, cx: complexity(cls, SW, SH, level, todo[i].canton) }));
    return keys.map(k => scoreCache.get(k));
  }
  function edgesOfDesign(d, level, params) { return readDesign(d, level, params, VW, VH).edges; }
  /** 0 = plain field; grows with the number of colours and the length of the boundaries */
  function complexity(cls, w, h, level, canton) {
    const lut = core.foldLut(level), n = w * h;
    let mx0 = -1, my0 = -1, mx1 = -1, my1 = -1;          // canton area (with a 1-pixel margin) is not counted
    if (canton) {
      const [fx, fy, fw, fh] = cantonRect(canton);
      mx0 = Math.round(fx * w) - 1; my0 = Math.round(fy * h) - 1; mx1 = Math.round((fx + fw) * w) + 1; my1 = Math.round((fy + fh) * h) + 1;
    }
    const masked = (x, y) => x >= mx0 && x < mx1 && y >= my0 && y < my1;
    const col = new Int8Array(n), counts = new Map();
    for (let p = 0; p < n; p++) { col[p] = lut[cls[p]]; if (!masked(p % w, Math.floor(p / w))) counts.set(col[p], (counts.get(col[p]) || 0) + 1); }
    // colours under 1% of the flag are anti-aliasing at the boundaries: merge them into a neighbour
    const minor = c => (counts.get(c) || 0) < 0.01 * n;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (minor(col[p])) col[p] = x ? col[p - 1] : y ? col[p - w] : col[p];
    }
    let hd = 0, vd = 0, bp = 0, colours = 0;
    for (const [c, k] of counts) if (k >= 0.01 * n) colours++;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (masked(x, y)) continue;
      const p = y * w + x, c = col[p];
      const dl = x && !masked(x - 1, y) && col[p - 1] !== c, du = y && !masked(x, y - 1) && col[p - w] !== c;
      if (dl) hd++;
      if (du) vd++;
      if (dl || du) bp++;
    }
    // boundary length: differing neighbour pairs overcount a diagonal by sqrt 2 and boundary
    // pixels undercount it by sqrt 2; their geometric mean is right for any direction
    const length = Math.sqrt((hd + vd) * bp) / h;
    // regions: every separate area counts, and thin ones (slivers) count more.
    // thickness of a region = 2 * area / perimeter (the width of a stripe, half the side of a square)
    const comp = new Int32Array(n).fill(-1), stack = [];
    let regions = 0, thin = 0;
    for (let p0 = 0; p0 < n; p0++) {
      if (comp[p0] >= 0 || masked(p0 % w, Math.floor(p0 / w))) continue;
      let area = 0, per = 0;
      comp[p0] = p0; stack.push(p0);
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = Math.floor(p / w);
        area++;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const qx = x + dx, qy = y + dy, q = qy * w + qx;
          if (qx < 0 || qy < 0 || qx >= w || qy >= h || masked(qx, qy) || col[q] !== col[p]) { per++; continue; }
          if (comp[q] < 0) { comp[q] = p0; stack.push(q); }
        }
      }
      if (area < 0.01 * n) continue;                           // noise
      regions++;
      const t = 2 * area / per / h;                            // in flag heights
      if (t < 0.16) thin += (0.16 - t) / 0.16;
    }
    const c = 0.5 * Math.max(0, colours - 1) + 0.35 * length + 0.3 * Math.max(0, regions - 1) + 0.8 * thin;
    return c;                                    // raw; normalised to 0..1 with the layout prior
  }
  /** share of the required edge whose colour is not found within +-tol on the design's edge */
  function sideMismatch(have, want, tol) {
    if (!have) return 1;
    const end = want[want.length - 1][2], N = 60;
    let bad = 0;
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N * end, c = runAt(want, t);
      if (runAt(have, t) !== c && runAt(have, Math.max(0, t - tol)) !== c && runAt(have, Math.min(0.9999, t + tol)) !== c) bad++;
    }
    return bad / N;
  }
  function mismatch(edges, req, tol) {
    let sum = 0, n = 0;
    for (const s of SIDES) if (req[s]) { sum += sideMismatch(edges[s], req[s], tol); n++; }
    return n ? sum / n : 0;
  }
  // an edge reduced to its main colour
  function mainColour(runs) {
    const len = new Map();
    for (const [c, a, b] of runs) len.set(c, (len.get(c) || 0) + b - a);
    let best = null, bl = -1;
    for (const [c, l] of len) if (l > bl) { best = c; bl = l; }
    return [[best, 0, 1]];
  }
  /** If one half of an edge is a Union Jack (4+ runs with red, white and blue, all packed
   *  into that half), which half: "start" or "end"; otherwise null. */
  function ujHalf(runs) {
    // with corner wedges dropped the white tip of the diagonal at the corner is gone: blue, red, blue
    if (!runs || runs.length < 3) return null;
    const cs = new Set(runs.map(x => x[0]));
    if (!cs.has("red") || !cs.has("blue") || (runs.length < 4 && !cs.has("white") && !(runs[0][0] === "blue" && runs[2][0] === "blue"))) return null;
    const inner = full(runs).slice(0, -1).map(x => x[2]);
    if (inner.every(b => b <= 0.55)) return "start";
    if (inner.every(b => b >= 0.45)) return "end";
    return null;
  }
  /** the edge as it is outside the half at `half`, extended over that half */
  function outsideHalf(runs, half) {
    const r = full(runs).map(x => x.slice());
    const part = half === "start" ? r.filter(x => x[2] > 0.5 + 1e-9) : r.filter(x => x[1] < 0.5 - 1e-9);
    if (!part.length) return r;
    if (half === "start") part[0][1] = 0; else part[part.length - 1][2] = 1;
    return part;
  }
  function candidatesFor(orig, tol, pick, r, cantons, openSides, realBases) {
    // A Union Jack half-edge can only be reproduced by a canton: every other design sees that
    // half as a continuation of the rest of the edge (it is then scored as a mismatch there),
    // instead of extruding its thin red, white and blue runs across the flag.
    const uj = {}, req = {};
    for (const s of SIDES) {
      if (!orig[s]) continue;
      uj[s] = ujHalf(orig[s]);
      req[s] = uj[s] ? outsideHalf(orig[s], uj[s]) : orig[s];
    }
    const fixed = SIDES.filter(s => req[s]);
    const out = new Map();
    const add = d => { if (d) { const k = JSON.stringify(d); if (!out.has(k)) out.set(k, d); } };
    // parametric templates first (they win ties against the fallback), from the full sides and from the sides reduced to their main colour
    const mainAll = {};
    for (const s of fixed) mainAll[s] = mainColour(req[s]);
    for (const v of fixed.length ? [req, mainAll] : [req])
      for (const f of [fitTri, fitBand, fitBend]) f(v, pick).forEach(add);
    // rectangular blocks, coarse and fine
    for (const v of fixed.length ? [req, mainAll] : []) for (const [nx, ny] of [[3, 2], [4, 3]]) add(fitGrid(v, nx, ny));
    const variants = [];
    for (let m = 1; m < (1 << fixed.length); m++) {             // every non-empty subset of the fixed sides
      const sub = {};
      fixed.forEach((s, i) => { if (m & (1 << i)) sub[s] = req[s]; });
      variants.push(sub);
      const main = {};
      for (const s in sub) main[s] = mainColour(sub[s]);
      variants.push(main);
    }
    for (const v of variants) {
      for (const f of [fitH, fitV, fitQuad]) add(f(v, tol, pick));
      add(fitNearest(v));
    }
    if (fixed.length) {
      const near = fitNearest(req);
      add(withEmblem(near, pick, r));                           // hides the point where the divisions meet
    }
    const colours = new Set();
    for (const s of fixed) req[s].forEach(x => colours.add(x[0]));
    if (!colours.size) colours.add(pick([]));
    for (const c of colours) add({ kind: "h", stripes: [[c, 0, 1]] });   // plain field
    if (!fixed.length) add(randomDesign(pick, r));
    if (cantons) {
      // a canton on the corner of each Union Jack half-edge, over every kind of design built
      // from the sides as they are outside the canton
      const corners = new Set();
      for (const s of fixed) if (uj[s]) {
        const along = uj[s] === "start" ? 0 : 1;                // which end of the side
        if (s === "top" || s === "bottom") corners.add((s === "top" ? "t" : "b") + (along ? "r" : "l"));
        else corners.add((along ? "b" : "t") + (s === "left" ? "l" : "r"));
      }
      for (const corner of corners) {
        // not next to a gap filled later: that flag would have to match the canton
        if (CORNER[corner].some(s => openSides.has(s))) continue;
        const bases = [...new Set(fixed.flatMap(s => req[s].map(x => x[0])))].map(c => ({ kind: "h", stripes: [[c, 0, 1]] }));
        for (const f of [fitH, fitV, fitQuad]) bases.push(f(req, tol, pick));
        for (const f of [fitTri, fitBand, fitBend]) bases.push(...f(req, pick));
        bases.push(fitGrid(req, 3, 2), fitGrid(req, 4, 3), fitNearest(req));
        // real flags whose edges match the sides outside the canton (e.g. the Netherlands
        // with a Union Jack in a corner)
        if (realBases) bases.push(...realBases(req));
        for (const b of bases) if (b) add({ ...b, canton: corner });
      }
    }
    return [...out.values()];
  }
  function matches(edges, req, tol) {
    for (const s of SIDES) if (req[s] && !core.edgesMatch(edges[s], req[s], tol)) return false;
    return true;
  }

  /**
   * grid: rows of codes (null = gap).
   * opts: {level, tolerance, params, simplicity (0..1), cantons (bool), edgesOf(code) -> {side: runs},
   *        real: {codes, reuse (bool), allowSelf, fits(code, side, neighbour) -> bool}: real flags to
   *        use again first (where `fits` accepts every placed neighbour), and as canton bases}.
   * First wave: real flags used again wherever one fits every placed neighbour.
   * Second wave: fictional flags.
   * Returns {grid, fakes: [ids], unfilled: [{x, y, reason}]}.
   */
  async function fillGaps(grid, opts, onProgress) {
    const rows = grid.length, cols = grid[0].length;
    const cur = grid.map(r => r.slice());
    const palette = paletteAt(opts.level);
    const edgesOf = c => registry.has(c) ? registry.get(c).edges : opts.edgesOf(c);
    // the side colours of a flag (real, or made up here): [depth 0, depth 1], or null
    const profileOf = (c, s) => registry.has(c) ? registry.get(c).profiles[s] : opts.profileOf ? opts.profileOf(c, s) : null;
    const pending = new Set(), unfilled = [], fakes = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (!cur[y][x]) pending.add(y * cols + x);
    const total = pending.size;
    let n = 0;

    // ---- first wave: real flags used again, wherever one matches every placed neighbour ----
    const reused = [];
    const real = opts.real;
    if (real && real.reuse) {
      const uses = new Map();
      for (const row of cur) for (const c of row) if (c) uses.set(c, (uses.get(c) || 0) + 1);
      const fitsAt = k => {                    // real flags matching all neighbours of gap k
        const x = k % cols, y = Math.floor(k / cols), need = [], nbs = [], toGaps = [];
        for (const s of SIDES) {
          const nx = x + STEP[s][0], ny = y + STEP[s][1];
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          if (!cur[ny][nx]) { toGaps.push(s); continue; }
          const e = real.fits ? null : edgesOf(cur[ny][nx])[OPP[s]];
          if (!real.fits && e == null) return { n: -1, list: [] };
          need.push([s, e, cur[ny][nx]]); nbs.push(cur[ny][nx]);
        }
        if (!need.length) return { n: 0, list: [] };
        const list = real.codes.filter(c => {
          if (!real.allowSelf && nbs.includes(c)) return false;
          const own = opts.edgesOf(c);
          // a flag that allows nothing on a side would leave the gap there unfillable
          const ok = real.fits ? need.every(([s, , nb]) => real.fits(c, s, nb)) : need.every(([s, e]) => core.edgesMatch(own[s], e, opts.tolerance));
          return ok && toGaps.every(s => own[s] != null);
        });
        return { n: need.length, list };
      };
      const cache = new Map();
      for (const k of pending) cache.set(k, fitsAt(k));
      for (;;) {
        let bestK = -1;
        for (const [k, v] of cache) if (v.list.length && (bestK < 0 || v.n > cache.get(bestK).n || (v.n === cache.get(bestK).n && k < bestK))) bestK = k;
        if (bestK < 0) break;
        // the least used of the matching flags, so the reuse is spread out
        const list = cache.get(bestK).list;
        let code = list[0];
        for (const c of list) if ((uses.get(c) || 0) < (uses.get(code) || 0)) code = c;
        const x = bestK % cols, y = Math.floor(bestK / cols);
        cur[y][x] = code; uses.set(code, (uses.get(code) || 0) + 1);
        reused.push({ x, y, code });
        pending.delete(bestK); cache.delete(bestK);
        for (const s of SIDES) {               // the neighbours' options changed
          const nk = (y + STEP[s][1]) * cols + x + STEP[s][0];
          if (cache.has(nk)) cache.set(nk, fitsAt(nk));
        }
        n++;
        if (onProgress && n % 8 === 0) { onProgress(n, total); await new Promise(res => setTimeout(res, 0)); }
      }
    }
    // real flags as a base under a canton: the simplest few whose edges match `req` exactly
    const realBases = real && real.codes ? req => {
      const sides = SIDES.filter(s => req[s]);
      return real.codes.filter(c => {
        const g = hooks.gridOf && hooks.gridOf(c);
        if (!g || g.some(row => row.includes("."))) return false;      // shaped flags
        const own = opts.edgesOf(c);
        return sides.every(s => core.edgesMatch(own[s], req[s], opts.tolerance));
      }).sort((a, b) => SIDES.reduce((t, s) => t + (opts.edgesOf(a)[s] || []).length, 0) - SIDES.reduce((t, s) => t + (opts.edgesOf(b)[s] || []).length, 0))
        .slice(0, 6).map(code => ({ kind: "real", code }));
    } : null;

    // ---- second wave: fictional flags ----
    while (pending.size) {
      // most constrained gap first (ties: reading order)
      let pickCell = -1, pickReq = null, pickN = -1;
      for (const k of [...pending].sort((a, b) => a - b)) {
        const x = k % cols, y = Math.floor(k / cols);
        const req = {};
        let nc = 0, blocked = false;
        for (const s of SIDES) {
          const nx = x + STEP[s][0], ny = y + STEP[s][1];
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || !cur[ny][nx]) continue;
          const e = edgesOf(cur[ny][nx])[OPP[s]];
          if (e == null) { blocked = true; break; }
          req[s] = e; nc++;
        }
        if (blocked) { pending.delete(k); unfilled.push({ x, y, reason: "a neighbour allows nothing on that side" }); continue; }
        if (nc > pickN) { pickCell = k; pickReq = req; pickN = nc; }
      }
      if (pickCell < 0) break;
      pending.delete(pickCell);
      const x = pickCell % cols, y = Math.floor(pickCell / cols);
      const r = rng((x + 1) * 7919 + (y + 1) * 104729 + total);
      const pick = avoid => {
        const choices = palette.filter(c => !avoid.includes(c));
        const from = choices.length ? choices : palette;
        return from[Math.floor(r() * from.length)];
      };
      const a = Math.min(1, Math.max(0, opts.simplicity || 0));
      let best = null;
      const openSides = new Set(SIDES.filter(s => {
        const nx = x + STEP[s][0], ny = y + STEP[s][1];
        return nx >= 0 && ny >= 0 && nx < cols && ny < rows && pending.has(ny * cols + nx);
      }));
      const cands = candidatesFor(pickReq, opts.tolerance, pick, r, opts.cantons, openSides, realBases), scores = scoreDesigns(cands, opts.level, opts.params);
      // the neighbours' real side colours: designs are drawn in their shades and scored as real flags are
      const reqProfiles = {};
      for (const s of Object.keys(pickReq)) {
        const nb = cur[y + STEP[s][1]][x + STEP[s][0]], p = profileOf(nb, OPP[s]);
        if (p) reqProfiles[s] = p;
      }
      const byProfile = Object.keys(pickReq).length > 0 && Object.keys(reqProfiles).length === Object.keys(pickReq).length;
      const gapShades = byProfile ? shadesOf(reqProfiles, palette) : null;
      const misOf = (designs, sc) => byProfile
        ? profilesOf(designs, gapShades).map(p => profileMismatch(p, reqProfiles))
        : sc.map(v => mismatch(v.edges, pickReq, opts.tolerance));
      const candMis = misOf(cands, scores);
      const plain = new Map();                         // designs without a canton -> {mis, cx}
      // free-form layouts look less like a flag than stripes, bands or a real flag of the
      // same measured complexity: a small extra cost for being an unusual layout
      // (blocks, nearest edge); a hoist band or triangle is one more element than plain stripes;
      // a real flag is the most flag-like base and wins ties
      const PRIOR = { grid: 0.6, nearest: 0.6, band: 0.2, tri: 0.2, real: -0.02 };
      const withPrior = d => PRIOR[d.kind] || 0;
      const cxOf = (d, raw) => { const c = raw + withPrior(d); return c / (c + 2); };
      cands.forEach((d, i) => { if (!d.canton) plain.set(JSON.stringify(d), { mis: candMis[i], cx: cxOf(d, scores[i].cx) }); });
      // bases of canton designs that are not candidates themselves (real flags): scored for comparison only
      const missing = [];
      for (const d of cands) if (d.canton) { const { canton, ...base } = d; if (!plain.has(JSON.stringify(base))) missing.push(base); }
      if (missing.length) {
        const sc = scoreDesigns(missing, opts.level, opts.params), mis = misOf(missing, sc);
        sc.forEach((v, i) => plain.set(JSON.stringify(missing[i]), { mis: mis[i], cx: cxOf(missing[i], v.cx) }));
      }
      for (let i = 0; i < cands.length; i++) {
        const d = cands[i];
        let mis, cx;
        if (d.canton) {
          // a canton needs a reason: a neighbour shows a Union Jack where the canton touches it.
          // At least one side it touches is a Union Jack half-edge (see ujHalf) that the canton
          // reproduces closely (88%: ensigns draw it in slightly different proportions), and the
          // whole design matches better than without
          // the canton; the other side it touches counts as ordinary mismatch. It is scored with
          // the complexity of the design without it, so it can never win by hiding complexity.
          const { canton, ...base } = d, b = plain.get(JSON.stringify(base));
          const touched = CORNER[canton].filter(s => pickReq[s]);
          if (!b || !touched.some(s => sideMismatch(scores[i].edges[s], pickReq[s], opts.tolerance) <= 0.12 && ujHalf(pickReq[s]))) continue;
          mis = candMis[i];
          if (mis >= b.mis - 0.02) continue;
          cx = b.cx;
        } else ({ mis, cx } = plain.get(JSON.stringify(d)));
        const cost = (1 - a) * mis + a * cx + 1e-4 * cx;
        if (opts.trace) opts.trace({ x, y, kind: d.kind, code: d.code, canton: d.canton, mis, cx, cost });
        if (!best || cost < best.cost - 1e-9) best = { d, cost, cx };
      }
      if (best) {
        const edges = edgesOfDesign(best.d, opts.level, opts.params);      // full-size read: what neighbours see
        const profiles = profilesOf([best.d], gapShades)[0];
        // exact: every side reaches the threshold (with side colours), or matches (without)
        const exact = byProfile && opts.threshold != null
          ? Object.entries(reqProfiles).every(([s, want]) => core.sideScore(profiles[s], want).score >= opts.threshold)
          : matches(edges, pickReq, opts.tolerance);
        const id = "~" + (++counter);
        registry.set(id, { id, design: best.d, edges, profiles, shades: gapShades, name: `Fictional flag ${fakes.length + 1}`, kind: kindOf(best.d),
                           exact, mismatch: byProfile ? profileMismatch(profiles, reqProfiles) : mismatch(edges, pickReq, opts.tolerance), complexity: best.cx });
        cur[y][x] = id;
        fakes.push(id);
      } else unfilled.push({ x, y, reason: "no design could be built" });
      n++;
      if (onProgress && n % 2 === 0) { onProgress(n, total); await new Promise(res => setTimeout(res, 0)); }
    }
    return { grid: cur, fakes, unfilled, reused };
  }

  return {
    fillGaps,
    isFake: c => typeof c === "string" && c[0] === "~",
    get: id => registry.get(id),
    draw: (ctx, id, x, y, w, h, style = "original") => {
      const f = registry.get(id);
      if (!f) return;
      shades = f.shades;
      try { drawDesign(ctx, f.design, x, y, w, h, style); } finally { shades = null; }
    },
    baseCode: id => { const f = registry.get(id); return f && f.design.kind === "real" ? f.design.code : null; },
  };
}
