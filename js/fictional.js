/* Made-up flags: fill the gaps of a mega flag with plausible flags drawn from as few
 * lines as possible, in the colours of the flags around them.
 *
 * A design is a stack of painted layers:
 *   stripes  horizontal or vertical stripes (a plain field has none)
 *   then at most one of: a canton, a cross, a hoist or fly triangle, a diagonal
 *   division, a diagonal band, a saltire; and optionally a Union Jack canton.
 * Lines and edges sit on a few positions only: simple fractions of the flag (1/2, 1/3,
 * 1/4, 1/5...) and the colour changes along the touching sides of the neighbours. Stripes
 * and bands are never thinner than MIN_BAND, neighbouring regions always differ clearly
 * in colour, and a design has at most MAX_COLOURS colours.
 *
 * Colours: the colours along the touching sides of the real neighbours, grouped in
 * OKLab (no fixed palette). Every region takes one of them.
 *
 * Cost of a whole filling (lower is better):
 *     E = lambda * sum over made-up flags of L(design)  +  sum over joins of J(score)
 *   L  description length: 1 per straight line (a stripe boundary, a diagonal), 1.25 per
 *      thick line (a band, one arm of a cross), 2 per canton or triangle, plus 0.15 per
 *      colour after the first and 0.1 per position that is not a simple fraction;
 *   J  for each join of a made-up flag (with a real flag or another made-up one):
 *      max(0, threshold - side score) + 0.05 * (1 - side score), the side score being
 *      core.sideScore, the score the search uses for real flags. Past the threshold a
 *      closer match is worth almost nothing, so the simplest design that matches wins.
 *   lambda grows with the "simple" setting.
 * Real flags of the chosen set can fill a gap too (where they reach the threshold with
 * every real neighbour, as the search would allow them): they cost slightly less than
 * any made-up flag, so a real flag that fits is preferred.
 *
 * All the gaps are chosen together, for each group of touching gaps:
 *   1. candidates: for each gap, every layout above, coloured by the colours its
 *      neighbours show where it touches them; the best ones kept;
 *   2. the best combination of candidates (branch and bound, joins between gaps included);
 *   3. local improvement: each gap is designed again with all its neighbours, made-up
 *      ones included, as fixed sides; a new design is kept only if it lowers E.
 */
function MegaFlagFictional(core) {
  "use strict";
  const SIDES = core.SIDES, OPP = core.OPPOSITE;
  const STEP = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
  const ASPECT = 1.5;                       // width / height
  const MIN_BAND = 0.1;                     // narrowest stripe or band, in flag heights
  const MAX_COLOURS = 4;
  const MIN_CONTRAST = 12;                  // OKLab x 100 between touching regions
  const CLUSTER_RADIUS = 10;                // OKLab x 100: samples this close are one colour
  const CANON = [0.2, 0.25, 1 / 3, 0.4, 0.5, 0.6, 2 / 3, 0.75, 0.8];
  const SNAP = 0.03;                        // a neighbour's colour change this close to a simple fraction uses it
  const SAMPLES = 40, DEPTHS = [0.025, 0.04], SUB = 4;   // side readings, as tools/edge_profiles.py reads real flags
  const RW = 18, RH = 12;                   // raster for touching regions and hidden layers
  const KEEP = 40;                          // candidates per gap for the joint choice
  const PRESCORE = 150;                     // candidates scored exactly per gap
  const NODES = 300000;                     // branch and bound budget per group of gaps
  const LINES = { rect: 2, cross: 2.5, tri: 2, half: 1, diag: 1.25, saltire: 2.5 };
  const UJ_RGB = { blue: [1, 33, 105], white: [255, 255, 255], red: [200, 16, 46] };
  const UJ = { blue: -1, white: -2, red: -3 };
  const registry = new Map();               // id -> made-up flag
  let counter = 0;

  /* ---------------- colours ---------------- */
  const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  function lab(r, g, b) {
    const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [100 * (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s),
            100 * (1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s),
            100 * (0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)];
  }
  const dist = (a, b, kL = 1) => Math.hypot(kL * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);
  /** the colours of the touching sides: their samples grouped in OKLab, [{rgb, lab, n}] */
  function clusterColours(profiles) {
    const pts = [];
    for (const prof of profiles) for (const p of prof) for (let i = 0; i < p.n; i++) {
      if (p.alpha && !p.alpha[i]) continue;
      pts.push({ lab: [p.lab[3 * i], p.lab[3 * i + 1], p.lab[3 * i + 2]], rgb: [p.rgb[3 * i], p.rgb[3 * i + 1], p.rgb[3 * i + 2]] });
    }
    let C = [];
    for (const q of pts) if (!C.some(c => dist(c.lab, q.lab) < CLUSTER_RADIUS)) C.push({ lab: q.lab.slice() });
    for (let pass = 0; pass < 3; pass++) {
      const acc = C.map(() => ({ lab: [0, 0, 0], rgb: [0, 0, 0], n: 0 }));
      for (const q of pts) {
        let b = 0;
        for (let k = 1; k < C.length; k++) if (dist(C[k].lab, q.lab) < dist(C[b].lab, q.lab)) b = k;
        for (let k = 0; k < 3; k++) { acc[b].lab[k] += q.lab[k]; acc[b].rgb[k] += q.rgb[k]; }
        acc[b].n++;
      }
      C = acc.filter(a => a.n).map(a => ({ lab: a.lab.map(v => v / a.n), rgb: a.rgb.map(v => Math.round(v / a.n)), n: a.n }));
      // merge colours that came out too close
      for (let i = 0; i < C.length; i++) for (let j = C.length - 1; j > i; j--) if (dist(C[i].lab, C[j].lab) < CLUSTER_RADIUS) {
        const n = C[i].n + C[j].n;
        C[i] = { lab: C[i].lab.map((v, k) => (v * C[i].n + C[j].lab[k] * C[j].n) / n), rgb: C[i].rgb.map((v, k) => Math.round((v * C[i].n + C[j].rgb[k] * C[j].n) / n)), n };
        C.splice(j, 1);
      }
    }
    // a colour seen on a few samples only is a detail; a rare colour between two much more
    // common ones is samples straddling a boundary between them (black and orange read as
    // brown). A real stripe colour (orange between red and yellow) covers far more samples.
    const total = pts.length;
    C = C.filter(c => c.n >= Math.max(4, 0.03 * total)).sort((a, b) => b.n - a.n);
    const between = (c, a, b) => {
      const ab = a.lab.map((v, k) => b.lab[k] - v), ac = c.lab.map((v, k) => v - a.lab[k]);
      const t = ab.reduce((s, v, k) => s + v * ac[k], 0) / ab.reduce((s, v) => s + v * v, 0);
      if (t <= 0.1 || t >= 0.9) return false;
      return c.n < 0.4 * Math.min(a.n, b.n) && dist(c.lab, a.lab.map((v, k) => v + t * ab[k])) < CLUSTER_RADIUS;
    };
    return C.filter((c, i) => !C.some((a, j) => j < i && C.some((b, k) => k < i && k !== j && between(c, a, b)))).slice(0, 8);
  }

  /* ---------------- geometry ---------------- */
  // u, v: 0..1 across the width and the height. Slots: stripes 0..cuts.length, then one per
  // layer; the Union Jack's own colours are UJ.blue, UJ.white, UJ.red.
  const DIAG_NORM = Math.hypot(1 / ASPECT, 1);
  function inLayer(L, u, v) {
    switch (L.t) {
      case "rect": return u >= L.x0 && u < L.x1 && v >= L.y0 && v < L.y1;
      case "cross": return (u >= L.x0 && u < L.x1) || (v >= L.y0 && v < L.y1);
      case "tri": { const x = L.side === "left" ? u : 1 - u; return x < L.d * (1 - Math.abs(2 * v - 1)); }
      case "half": return L.dir === "/" ? u + v > 1 : u > v;
      case "diag": return Math.abs(L.dir === "/" ? u + v - 1 : v - u) / DIAG_NORM < L.w / 2;
      case "saltire": return Math.abs(u + v - 1) / DIAG_NORM < L.w / 2 || Math.abs(v - u) / DIAG_NORM < L.w / 2;
    }
    return false;
  }
  /** the Union Jack at (x, y) in a canton W x H (flag heights), as UJ colours */
  function ujAt(x, y, W, H) {
    const u = H / 30, cx = W / 2, cy = H / 2;
    const dx = Math.abs(x - cx), dy = Math.abs(y - cy);
    if (dx < 3 * u || dy < 3 * u) return UJ.red;
    if (dx < 5 * u || dy < 5 * u) return UJ.white;
    const len = Math.hypot(W, H), left = x < cx, top = y < cy, off = 1.5 * u;
    // the upper hoist and lower fly quarters show the "\" diagonal, the others the "/" one;
    // the red stripe is counterchanged: below the white in the hoist, above it in the fly
    const d = left === top ? (x * H - y * W) / len : (x * H + y * W - W * H) / len;
    const red = top ? -off : off;
    if (Math.abs(d - red) < u) return UJ.red;
    if (Math.abs(d) < 3 * u) return UJ.white;
    return UJ.blue;
  }
  function slotAt(g, u, v) {
    if (g.uj) {
      const u0 = g.uj[1] === "l" ? 0 : 0.5, v0 = g.uj[0] === "t" ? 0 : 0.5;
      if (u >= u0 && u < u0 + 0.5 && v >= v0 && v < v0 + 0.5) return ujAt((u - u0) * ASPECT, v - v0, 0.5 * ASPECT, 0.5);
    }
    for (let i = g.over.length - 1; i >= 0; i--) if (inLayer(g.over[i], u, v)) return g.over[i].s;
    const t = g.dir === "h" ? v : u;
    let k = 0;
    while (k < g.cuts.length && t >= g.cuts[k]) k++;
    return k;
  }
  const slotCount = g => g.cuts.length + 1 + g.over.length;
  // where a side is read: sample j of SAMPLES, at depth d, sub-position k
  function sidePoint(side, j, d, k) {
    const t = (j + (k + 0.5) / SUB) / SAMPLES;
    return side === "top" ? [t, d] : side === "bottom" ? [t, 1 - d] : side === "left" ? [d, t] : [1 - d, t];
  }

  /* ---------------- description length ---------------- */
  const isCanon = p => CANON.some(c => Math.abs(c - p) < 1e-9);
  /** stripes: the cheaper of a line per boundary, or a field with each other stripe
   *  painted on it (a half-plane at a border, a band inside) */
  function stripeLines(seq) {
    let best = seq.length - 1;
    for (const bg of new Set(seq)) {
      let p = 0;
      seq.forEach((c, i) => { if (c !== bg) p += i === 0 || i === seq.length - 1 ? 1 : 1.25; });
      best = Math.min(best, p);
    }
    return best;
  }
  function lines(g, col) {
    let n = stripeLines(col.slice(0, g.cuts.length + 1));
    for (const L of g.over) n += LINES[L.t];
    if (g.uj) n += 1;
    return n;
  }
  function positionCost(g) {
    let n = 0;
    for (const c of g.cuts) if (!isCanon(c)) n++;
    for (const L of g.over) if (L.t === "rect" || L.t === "cross")
      for (const p of [L.x0, L.x1, L.y0, L.y1]) if (p > 0 && p < 1 && !isCanon(p)) n++;
    return 0.1 * n;
  }
  function descriptionLength(g, col, posCost = positionCost(g)) {
    return lines(g, col) + 0.15 * (new Set(col).size - 1) + posCost;
  }

  /* ---------------- layouts ---------------- */
  /** positions for lines across one axis: simple fractions, and the neighbours' colour
   *  changes (snapped to a simple fraction when close) */
  // Busy neighbours (signal flags, ornate borders) change colour many times along a side:
  // only the changes seen most often become positions, which keeps the layouts few
  const MAX_EXTRA = 5;
  function positions(changes) {
    const extra = [];                       // [position, how many changes at it]
    for (const p of changes) {
      if (p < 0.08 || p > 0.92 || CANON.some(q => Math.abs(q - p) < SNAP)) continue;
      const e = extra.find(([q]) => Math.abs(q - p) < SNAP);
      if (e) e[1]++; else extra.push([p, 1]);
    }
    extra.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    return CANON.concat(extra.slice(0, MAX_EXTRA).map(([p]) => p)).sort((a, b) => a - b);
  }
  /** sets of up to maxCuts positions with every stripe at least minW wide */
  function cutSets(P, minW, maxCuts) {
    const out = [[]];
    const rec = (start, cur) => {
      for (let i = start; i < P.length; i++) {
        const p = P[i], prev = cur.length ? cur[cur.length - 1] : 0;
        if (p - prev < minW - 1e-9 || 1 - p < minW - 1e-9) continue;
        const next = cur.concat(p);
        out.push(next);
        if (next.length < maxCuts) rec(i + 1, next);
      }
    };
    rec(0, []);
    return out;
  }
  function layouts(X, Y, ujCorners) {
    const out = [];
    const hSets = cutSets(Y, MIN_BAND, 4), vSets = cutSets(X, MIN_BAND / ASPECT, 4);
    const hBases = hSets.filter(c => c.length <= 2);
    for (const cuts of hSets) out.push({ dir: "h", cuts, over: [] });
    for (const cuts of vSets) if (cuts.length) out.push({ dir: "v", cuts, over: [] });
    const over = (base, ...layers) => {
      const s0 = base.cuts.length + 1;
      return { dir: base.dir, cuts: base.cuts, over: layers.map((L, i) => ({ ...L, s: s0 + i })) };
    };
    const plain = { dir: "h", cuts: [] };
    // cross (centred or Nordic): arms equally thick
    const vBands = [], hBands = [];
    for (const a of X) for (const b of X) if (b > a && a >= 0.15 && b <= 0.85) { const w = (b - a) * ASPECT; if (w >= MIN_BAND && w <= 0.35) vBands.push([a, b, w]); }
    for (const a of Y) for (const b of Y) if (b > a && a >= 0.15 && b <= 0.85) { const w = b - a; if (w >= MIN_BAND && w <= 0.35) hBands.push([a, b, w]); }
    for (const [x0, x1, wv] of vBands) for (const [y0, y1, wh] of hBands)
      if (Math.abs(wv - wh) <= 0.04) out.push(over(plain, { t: "cross", x0, x1, y0, y1 }));
    // canton, its lower (or upper) edge on a stripe boundary
    for (const corner of ["tl", "tr", "bl", "br"]) {
      const left = corner[1] === "l", top = corner[0] === "t";
      for (const x of X) {
        if (left ? x < 0.25 || x > 0.55 : x < 0.45 || x > 0.75) continue;
        for (const y of Y) {
          if (top ? y < 0.3 || y > 0.65 : y < 0.35 || y > 0.7) continue;
          const rect = { t: "rect", x0: left ? 0 : x, x1: left ? x : 1, y0: top ? 0 : y, y1: top ? y : 1 };
          for (const base of hBases) if (!base.length || base.includes(y)) out.push(over({ dir: "h", cuts: base }, rect));
        }
      }
    }
    // triangle on the hoist or the fly
    for (const side of ["left", "right"]) for (const d of [1 / 3, 0.4, 0.5])
      for (const cuts of hBases) out.push(over({ dir: "h", cuts }, { t: "tri", side, d }));
    // diagonals
    for (const dir of ["/", "\\"]) {
      out.push(over(plain, { t: "half", dir }));
      for (const w of [0.15, 0.25]) {
        out.push(over(plain, { t: "diag", dir, w }));
        out.push(over(plain, { t: "half", dir }, { t: "diag", dir, w }));
      }
    }
    for (const w of [0.15, 0.25]) out.push(over(plain, { t: "saltire", w }));
    // Union Jack canton, where a neighbour shows one
    for (const corner of ujCorners) {
      for (const cuts of hBases) out.push({ dir: "h", cuts, over: [], uj: corner });
      for (const cuts of cutSets(X, MIN_BAND / ASPECT, 2)) if (cuts.length) out.push({ dir: "v", cuts, over: [], uj: corner });
    }
    return out;
  }

  /* ---------------- the Union Jack in a neighbour's side ---------------- */
  function full(runs) {
    const r = runs.map(x => x.slice());
    r[r.length - 1][2] = 1;
    return r;
  }
  /** If one half of an edge is a Union Jack (red, white and blue runs packed into that
   *  half), which half: "start" or "end"; otherwise null. */
  function ujHalf(runs) {
    if (!runs || runs.length < 3) return null;
    const cs = new Set(runs.map(x => x[0]));
    if (!cs.has("red") || !cs.has("blue") || (runs.length < 4 && !cs.has("white") && !(runs[0][0] === "blue" && runs[2][0] === "blue"))) return null;
    const inner = full(runs).slice(0, -1).map(x => x[2]);
    if (inner.every(b => b <= 0.55)) return "start";
    if (inner.every(b => b >= 0.45)) return "end";
    return null;
  }

  /* ---------------- scoring ---------------- */
  /** the side readings of a coloured design: {side: [depth 0, depth 1]} */
  /** what a layout shows where it is read, cached: {n slots, vote: {side: slot at each
   *  sample}, read: {side: [slots at every sub-sample, per depth]}, adj (touching slots),
   *  hidden (a layer that barely shows), posCost} */
  const geomCache = new Map();
  function geomInfo(g) {
    const key = JSON.stringify(g);
    let I = geomCache.get(key);
    if (I) return I;
    if (geomCache.size > 30000) geomCache.clear();
    const n = slotCount(g), vote = {}, read = {};
    for (const side of SIDES) {
      vote[side] = Int8Array.from({ length: SAMPLES }, (_, j) => { const [u, v] = sidePoint(side, j, DEPTHS[0], (SUB - 1) / 2); return slotAt(g, u, v); });
      read[side] = DEPTHS.map(d => {
        const a = new Int8Array(SAMPLES * SUB);
        for (let j = 0; j < SAMPLES; j++) for (let k = 0; k < SUB; k++) { const [u, v] = sidePoint(side, j, d, k); a[j * SUB + k] = slotAt(g, u, v); }
        return a;
      });
    }
    // touching slots and their areas, on a coarse raster
    const area = new Int32Array(n), adj = Array.from({ length: n }, () => new Uint8Array(n)), R = new Int8Array(RW * RH);
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      const s = slotAt(g, (x + 0.5) / RW, (y + 0.5) / RH);
      R[y * RW + x] = s;
      if (s >= 0) area[s]++;
    }
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      const a = R[y * RW + x];
      for (const b of [x + 1 < RW ? R[y * RW + x + 1] : -9, y + 1 < RH ? R[(y + 1) * RW + x] : -9])
        if (a >= 0 && b >= 0 && a !== b) adj[a][b] = adj[b][a] = 1;
    }
    let hidden = false;
    for (let s = 0; s < n; s++) if (area[s] < 0.02 * RW * RH && !SIDES.some(side => vote[side].includes(s))) hidden = true;
    I = { n, vote, read, adj, hidden, posCost: positionCost(g) };
    geomCache.set(key, I);
    return I;
  }
  /** the side readings of a coloured design: {side: [depth 0, depth 1]} */
  function profilesOf(g, col, ujCol, C) {
    const I = geomInfo(g), rgbOf = s => C[s >= 0 ? col[s] : ujCol[-s - 1]].rgb;
    const out = {};
    for (const side of SIDES) out[side] = I.read[side].map(slots => {
      const rgb = new Uint8Array(SAMPLES * 3);
      for (let j = 0; j < SAMPLES; j++) {
        let r = 0, gg = 0, b = 0;
        for (let k = 0; k < SUB; k++) { const c = rgbOf(slots[j * SUB + k]); r += c[0]; gg += c[1]; b += c[2]; }
        rgb[3 * j] = Math.round(r / SUB); rgb[3 * j + 1] = Math.round(gg / SUB); rgb[3 * j + 2] = Math.round(b / SUB);
      }
      return core.profileFromRGB(rgb);
    });
    return out;
  }

  /**
   * Candidate designs for one gap. fixed: {side: neighbour readings [depth 0, depth 1]} (the
   * neighbours' sides that touch it); C: the colours; open: sides facing other gaps;
   * ujCorners: corners where a Union Jack canton may go; J, lambda: the costs.
   * Returns [{g, col, ujCol, prof, own, joins, cost}] sorted by cost (own = lambda * L,
   * joins = cost of the joins with the fixed sides).
   */
  function candidates(fixed, C, open, ujCorners, J, lambda) {
    const sides = SIDES.filter(s => fixed[s]);
    const W = Array.from({ length: SAMPLES }, (_, i) => {   // corners count less, as in core.sideScore
      const pos = Math.min(i + 0.5, SAMPLES - i - 0.5) / SAMPLES;
      return pos >= core.SCORE.corner ? 1 : core.SCORE.cornerWeight + (1 - core.SCORE.cornerWeight) * pos / core.SCORE.corner;
    });
    const Wsum = W.reduce((a, b) => a + b, 0);
    // cost of colour c at sample j of side s: 1 - similarity to the neighbour's colour there
    const near2 = core.SCORE.near ** 2, kL = core.SCORE.lightness;
    const miss = {};
    for (const s of sides) {
      const p = fixed[s][0];
      miss[s] = Array.from({ length: SAMPLES }, (_, j) => {
        if (p.alpha && !p.alpha[j]) return C.map(() => 0);
        const q = [p.lab[3 * j], p.lab[3 * j + 1], p.lab[3 * j + 2]];
        return C.map(c => 1 - 1 / (1 + dist(c.lab, q, kL) ** 2 / near2));
      });
    }
    const contrast = C.map(a => C.map(b => dist(a.lab, b.lab) >= MIN_CONTRAST));
    // the Union Jack's colours: the neighbours' shades of them
    let ujCol = null;
    if (ujCorners.length) {
      ujCol = ["blue", "white", "red"].map(k => {
        const t = lab(...UJ_RGB[k]);
        let b = -1;
        C.forEach((c, i) => { if (dist(c.lab, t) < 30 && (b < 0 || dist(c.lab, t) < dist(C[b].lab, t))) b = i; });
        return b;
      });
      if (ujCol.includes(-1)) { ujCol = null; ujCorners = []; }
    }
    // changes of colour along the neighbours' sides: positions for lines
    const changes = axis => sides.filter(s => (axis === "x") === (s === "top" || s === "bottom"))
      .flatMap(s => (fixed[s][0].cuts || []).map(c => (c + 0.5) / SAMPLES));
    const X = positions(changes("x")), Y = positions(changes("y"));

    const pre = [];
    for (const g of layouts(X, Y, ujCorners)) {
      const I = geomInfo(g);
      if (I.hidden) continue;
      const n = I.n, adj = I.adj;
      // votes for the colour of every slot; samples on the Union Jack have their own colours
      const vote = sides.map(() => Array.from({ length: n }, () => new Float64Array(C.length)));
      const fixedMiss = new Float64Array(sides.length);
      const hits = new Int32Array(n);
      sides.forEach((s, si) => {
        for (let j = 0; j < SAMPLES; j++) {
          const slot = I.vote[s][j];
          if (slot < 0) { fixedMiss[si] += W[j] * miss[s][j][ujCol[-slot - 1]]; continue; }
          hits[slot]++;
          for (let c = 0; c < C.length; c++) vote[si][slot][c] += W[j] * miss[s][j][c];
        }
      });
      // colourings: slots on a fixed side take one of the colours they show best; the others any colour
      const total = Array.from({ length: n }, (_, s) => C.map((_, c) => vote.reduce((t, vs) => t + vs[s][c], 0)));
      const order = [...Array(n).keys()].sort((a, b) => hits[b] - hits[a]);
      const opts = order.map(s => hits[s] ? [...C.keys()].sort((a, b) => total[s][a] - total[s][b]).slice(0, 3) : [...C.keys()]);
      const col = new Array(n), found = [];
      let leaves = 0;
      const rec = k => {
        if (leaves > 60) return;
        if (k === n) {
          leaves++;
          if (new Set(col).size > MAX_COLOURS) return;
          let joins = 0;
          sides.forEach((s, si) => { let m = fixedMiss[si]; for (let t = 0; t < n; t++) m += vote[si][t][col[t]]; joins += J(1 - m / Wsum); });
          const own = lambda * descriptionLength(g, col, I.posCost);
          found.push({ col: col.slice(), own, cost: own + joins });
          return;
        }
        const s = order[k];
        for (const c of opts[k]) {
          let ok = true;
          for (let t = 0; t < k && ok; t++) if (adj[s][order[t]] && !contrast[c][col[order[t]]]) ok = false;
          if (!ok) continue;
          col[s] = c;
          rec(k + 1);
        }
        col[s] = undefined;
      };
      rec(0);
      found.sort((a, b) => a.cost - b.cost);
      for (const f of found.slice(0, 3)) pre.push({ g, ...f });
    }
    pre.sort((a, b) => a.cost - b.cost);
    // scored exactly, as real flags are
    const out = pre.slice(0, PRESCORE).map(p => {
      const prof = profilesOf(p.g, p.col, ujCol, C);
      let joins = 0;
      for (const s of sides) joins += J(core.sideScore(prof[s], fixed[s]).score);
      return { g: p.g, col: p.col, ujCol, prof, own: p.own, joins, cost: p.own + joins };
    }).sort((a, b) => a.cost - b.cost);
    if (!open.length) return out.slice(0, KEEP);
    // keep variety on the sides facing other gaps, for the joint choice
    const sig = c => open.map(s => [0.1, 0.3, 0.5, 0.7, 0.9].map(t => {
      const [u, v] = sidePoint(s, Math.floor(t * SAMPLES), DEPTHS[0], 0), sl = slotAt(c.g, u, v);
      return sl >= 0 ? c.col[sl] : "u" + sl;
    }).join()).join("|");
    const seen = new Set(), kept = [], rest = [];
    for (const c of out) { const k = sig(c); if (seen.has(k)) rest.push(c); else { seen.add(k); kept.push(c); } }
    return kept.concat(rest).slice(0, KEEP).sort((a, b) => a.cost - b.cost);
  }

  /* ---------------- the joint choice ---------------- */
  /** branch and bound over the gaps of one group: order[i] = cell, cands[i] = its candidates
   *  (cost = own + joins with fixed sides), pair(i, a, j, b) = cost of the join between
   *  candidate a of cell i and candidate b of an earlier cell j. Returns the chosen indices. */
  function bestCombination(cands, before, pair) {
    const n = cands.length;
    const minRest = new Float64Array(n + 1);
    for (let i = n - 1; i >= 0; i--) minRest[i] = minRest[i + 1] + (cands[i].length ? cands[i][0].cost : 0);
    // a first solution: one cell at a time
    const pick = new Int32Array(n);
    let bestCost = 0;
    for (let i = 0; i < n; i++) {
      let b = 0, bc = Infinity;
      cands[i].forEach((c, a) => {
        let t = c.cost;
        for (const j of before[i]) t += pair(i, a, j, pick[j]);
        if (t < bc) { bc = t; b = a; }
      });
      pick[i] = b; bestCost += bc;
    }
    const best = pick.slice(), cur = new Int32Array(n);
    let nodes = 0;
    const rec = (i, acc) => {
      if (i === n) { if (acc < bestCost - 1e-9) { bestCost = acc; best.set(cur); } return; }
      for (let a = 0; a < cands[i].length; a++) {
        if (++nodes > NODES) return;
        const c = cands[i][a];
        if (acc + c.cost + minRest[i + 1] >= bestCost - 1e-9) break;     // sorted by cost: none better after
        let t = acc + c.cost;
        for (const j of before[i]) t += pair(i, a, j, cur[j]);
        if (t + minRest[i + 1] >= bestCost - 1e-9) continue;
        cur[i] = a;
        rec(i + 1, t);
      }
    };
    rec(0, 0);
    return best;
  }

  /**
   * grid: rows of codes (null = gap).
   * opts: {simplicity (0..1), threshold (0..1), cantons (bool),
   *        profileOf(code, side) -> readings [depth 0, depth 1] of a real flag's side,
   *        edgesOf(code) -> {side: runs} (to see a Union Jack in a neighbour's side),
   *        real: {codes, reuse (bool), fits(code, side, neighbour) -> bool}: real flags that may fill a gap}.
   * Returns {grid, fakes: [ids], unfilled: [{x, y, reason}], reused: [{x, y, code}]}.
   */
  async function fillGaps(grid, opts, onProgress) {
    const rows = grid.length, cols = grid[0].length;
    const cur = grid.map(r => r.slice());
    const tau = opts.threshold != null ? opts.threshold : 0.7;
    const a = Math.min(1, Math.max(0, opts.simplicity || 0));
    const lambda = 0.01 + 0.5 * Math.pow(a, 1.5);
    const J = s => Math.max(0, tau - s) + 0.05 * (1 - s);
    const unfilled = [], fakes = [], reused = [];
    const gaps = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (!cur[y][x]) gaps.push(y * cols + x);
    const total = gaps.length;
    let done = 0;
    const tick = async () => { done++; if (onProgress) { onProgress(Math.min(done, total), total); await new Promise(r => setTimeout(r, 0)); } };
    if (!opts.profileOf) {
      for (const k of gaps) unfilled.push({ x: k % cols, y: Math.floor(k / cols), reason: "the colours of the flags' sides could not be loaded" });
      return { grid: cur, fakes, unfilled, reused };
    }
    const nbOf = (k, s) => {
      const x = k % cols + STEP[s][0], y = Math.floor(k / cols) + STEP[s][1];
      return x < 0 || y < 0 || x >= cols || y >= rows ? -1 : y * cols + x;
    };
    const isGap = new Set(gaps);
    const uses = new Map();
    for (const row of cur) for (const c of row) if (c) uses.set(c, (uses.get(c) || 0) + 1);

    // groups of touching gaps
    const groups = [], seen = new Set();
    for (const k0 of gaps) {
      if (seen.has(k0)) continue;
      const g = [k0];
      seen.add(k0);
      for (let i = 0; i < g.length; i++) for (const s of SIDES) {
        const nk = nbOf(g[i], s);
        if (nk >= 0 && isGap.has(nk) && !seen.has(nk)) { seen.add(nk); g.push(nk); }
      }
      groups.push(g);
    }

    for (const group of groups) {
      const realSides = k => {
        const out = {};
        for (const s of SIDES) {
          const nk = nbOf(k, s);
          if (nk < 0 || isGap.has(nk)) continue;
          const p = opts.profileOf(cur[Math.floor(nk / cols)][nk % cols], OPP[s]);
          if (p) out[s] = p;
        }
        return out;
      };
      const C = clusterColours(group.flatMap(k => Object.values(realSides(k))));
      if (C.length < 1) {
        for (const k of group) { unfilled.push({ x: k % cols, y: Math.floor(k / cols), reason: "no colours around it" }); await tick(); }
        continue;
      }
      // corners where a Union Jack canton may go: next to a Union Jack half-side of a real
      // neighbour, and not next to another gap
      const ujCornersOf = k => {
        if (!opts.cantons || !opts.edgesOf) return [];
        const out = [];
        for (const corner of ["tl", "tr", "bl", "br"]) {
          const cs = [corner[0] === "t" ? "top" : "bottom", corner[1] === "l" ? "left" : "right"];
          if (cs.some(s => { const nk = nbOf(k, s); return nk >= 0 && isGap.has(nk); })) continue;
          const shows = cs.some(s => {
            const nk = nbOf(k, s);
            if (nk < 0) return false;
            const e = opts.edgesOf(cur[Math.floor(nk / cols)][nk % cols]);
            const h = e && ujHalf(e[OPP[s]]);
            const along = s === "top" || s === "bottom" ? corner[1] === "l" : corner[0] === "t";
            return h === (along ? "start" : "end");
          });
          if (shows) out.push(corner);
        }
        return out;
      };
      // real flags that may fill gap k: they fit every real neighbour
      const realCands = (k, fixed, pickedNb) => {
        const real = opts.real;
        if (!real || !real.reuse || !real.codes) return [];
        const nbs = SIDES.map(s => [s, nbOf(k, s)]).filter(([, nk]) => nk >= 0 && !isGap.has(nk));
        if (!nbs.length) return [];
        const out = [];
        for (const code of real.codes) {
          if (!nbs.every(([s, nk]) => real.fits(code, s, cur[Math.floor(nk / cols)][nk % cols]))) continue;
          const prof = {};
          if (SIDES.some(s => !(prof[s] = opts.profileOf(code, s)))) continue;
          let joins = 0;
          for (const s of Object.keys(fixed)) joins += J(core.sideScore(prof[s], fixed[s]).score);
          const own = -0.05 + 0.01 * (uses.get(code) || 0);
          out.push({ code, prof, own, joins, cost: own + joins });
        }
        return out.sort((x, y) => x.cost - y.cost).slice(0, 20);
      };

      // 1. candidates for every gap, from its real neighbours
      const order = [];
      {
        const nReal = k => SIDES.filter(s => { const nk = nbOf(k, s); return nk >= 0 && !isGap.has(nk); }).length;
        const start = group.reduce((b, k) => nReal(k) > nReal(b) ? k : b, group[0]);
        const inG = new Set(group), q = [start], vis = new Set([start]);
        while (q.length) {
          const k = q.shift();
          order.push(k);
          for (const s of SIDES) { const nk = nbOf(k, s); if (inG.has(nk) && !vis.has(nk)) { vis.add(nk); q.push(nk); } }
        }
      }
      const idx = new Map(order.map((k, i) => [k, i]));
      const cands = [];
      for (const k of order) {
        const fixed = realSides(k);
        const open = SIDES.filter(s => isGap.has(nbOf(k, s)));
        const list = candidates(fixed, C, open, ujCornersOf(k), J, lambda).concat(realCands(k, fixed));
        cands.push(list.sort((x, y) => x.cost - y.cost));
        await tick();
      }
      // 2. the best combination
      const before = order.map((k, i) => SIDES.map(s => [s, nbOf(k, s)]).filter(([, nk]) => idx.has(nk) && idx.get(nk) < i));
      const pairCache = new Map();
      const sideOf = order.map((k, i) => new Map(before[i].map(([s, nk]) => [idx.get(nk), s])));
      const pair = (i, ai, j, bj) => {
        const key = i + "," + ai + "," + j + "," + bj;
        let v = pairCache.get(key);
        if (v == null) {
          const s = sideOf[i].get(j);
          v = J(core.sideScore(cands[i][ai].prof[s], cands[j][bj].prof[OPP[s]]).score);
          pairCache.set(key, v);
        }
        return v;
      };
      const chosenIdx = bestCombination(cands, before.map(b => b.map(([, nk]) => idx.get(nk))), pair);
      const chosen = order.map((k, i) => cands[i][chosenIdx[i]]);

      // 3. local improvement: each gap designed again with all its neighbours fixed
      const allSides = i => {
        const k = order[i], fixed = realSides(k);
        for (const s of SIDES) { const nk = nbOf(k, s); if (idx.has(nk) && chosen[idx.get(nk)]) fixed[s] = chosen[idx.get(nk)].prof[OPP[s]]; }
        return fixed;
      };
      const local = (c, fixed) => { let t = c.own; for (const s of Object.keys(fixed)) t += J(core.sideScore(c.prof[s], fixed[s]).score); return t; };
      if (order.length > 1) {
        for (let round = 0; round < 3; round++) {
          let improved = false;
          for (let i = 0; i < order.length; i++) {
            const fixed = allSides(i), k = order[i];
            const now = local(chosen[i], fixed);
            const alt = candidates(fixed, C, [], ujCornersOf(k), J, lambda).concat(realCands(k, fixed));
            let best = null, bc = now - 1e-6;
            for (const c of alt) { const t = local(c, fixed); if (t < bc) { bc = t; best = c; } }
            if (best) { chosen[i] = best; improved = true; }
            if (onProgress) { onProgress(total, total); await new Promise(r => setTimeout(r, 0)); }
          }
          if (!improved) break;
        }
      }

      // the gaps filled
      order.forEach((k, i) => {
        const c = chosen[i], x = k % cols, y = Math.floor(k / cols);
        if (!c) { unfilled.push({ x, y, reason: "no design could be built" }); return; }
        if (c.code) {
          cur[y][x] = c.code; uses.set(c.code, (uses.get(c.code) || 0) + 1);
          reused.push({ x, y, code: c.code });
        }
      });
      order.forEach((k, i) => {
        const c = chosen[i], x = k % cols, y = Math.floor(k / cols);
        if (!c || c.code) return;
        const fixed = allSides(i);
        const scores = Object.keys(fixed).map(s => core.sideScore(c.prof[s], fixed[s]).score);
        const id = "~" + (++counter);
        registry.set(id, {
          id, design: { g: c.g, col: c.col, ujCol: c.ujCol }, colours: C, profiles: c.prof,
          name: `Made-up flag ${fakes.length + 1}`, kind: describeDesign(c.g, c.col),
          exact: scores.every(v => v >= tau), score: scores.length ? Math.min(...scores) : 1, lines: lines(c.g, c.col),
        });
        cur[y][x] = id;
        fakes.push(id);
      });
    }
    return { grid: cur, fakes, unfilled, reused };
  }

  /* ---------------- describing and drawing ---------------- */
  const LAYER_NAME = { rect: "a canton", cross: "a cross", half: "divided diagonally", diag: "a diagonal band", saltire: "a saltire" };
  function describeDesign(g, col) {
    const n = g.cuts.length + 1;
    const parts = g.over.map(L => L.t === "tri" ? (L.side === "left" ? "a hoist triangle" : "a fly triangle") : LAYER_NAME[L.t]);
    if (g.uj) parts.push("a Union Jack canton");
    let text = n === 1 ? "plain field" : `${n} ${g.dir === "h" ? "horizontal" : "vertical"} stripes`;
    if (n === 1 && parts[0] === "divided diagonally") text = parts.shift();
    if (parts.length) text += " with " + parts.join(" and ");
    const L = lines(g, col);
    return `${text[0].toUpperCase() + text.slice(1)} · ${L} line${L === 1 ? "" : "s"}`;
  }
  const renderCache = new Map();
  function render(f, w, h) {
    const key = f.id + "|" + w + "x" + h;
    if (renderCache.has(key)) return renderCache.get(key);
    if (renderCache.size > 300) renderCache.clear();
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d"), img = ctx.createImageData(w, h), px = img.data;
    const { g, col, ujCol } = f.design, C = f.colours, S = 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, gg = 0, b = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const s = slotAt(g, (x + (sx + 0.5) / S) / w, (y + (sy + 0.5) / S) / h);
        const c = C[s >= 0 ? col[s] : ujCol[-s - 1]].rgb;
        r += c[0]; gg += c[1]; b += c[2];
      }
      const k = (y * w + x) * 4;
      px[k] = r / (S * S); px[k + 1] = gg / (S * S); px[k + 2] = b / (S * S); px[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    renderCache.set(key, cv);
    return cv;
  }

  return {
    fillGaps,
    isFake: c => typeof c === "string" && c[0] === "~",
    get: id => registry.get(id),
    draw: (ctx, id, x, y, w, h) => {
      const f = registry.get(id);
      if (!f) return;
      const t = ctx.getTransform(), scale = Math.max(1, Math.hypot(t.a, t.b));
      ctx.drawImage(render(f, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))), x, y, w, h);
    },
    baseCode: () => null,
    // for tests and tools
    _internals: { candidates, clusterColours, layouts, positions, descriptionLength, lines, slotAt, ujAt },
  };
}
if (typeof module !== "undefined") module.exports = { MegaFlagFictional };
