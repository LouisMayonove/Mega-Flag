/* Fictional flags: fill the gaps of a mega flag with made-up flags whose edges
 * match every neighbour.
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
function MegaFlagFictional(core, PAL) {
  "use strict";
  const SIDES = core.SIDES, OPP = core.OPPOSITE;
  const STEP = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
  const VW = 180, VH = 120;                 // verification canvas (3:2)
  const registry = new Map();               // id -> fictional flag
  let counter = 0;

  const rgb = n => `rgb(${PAL[n].join(",")})`;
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
  function withEmblem(d, pick, r, always) {
    if (!always && r() < 0.5) return d;
    const used = new Set();
    if (d.stripes) d.stripes.forEach(s => used.add(s[0]));
    if (d.q) d.q.forEach(c => used.add(c));
    if (d.sides) for (const s of SIDES) if (d.sides[s]) d.sides[s].forEach(x => used.add(x[0]));
    const shapes = ["disc", "star", "diamond"];
    return { ...d, emblem: { shape: shapes[Math.floor(r() * shapes.length)], colour: pick([...used]), size: 0.13 + r() * 0.07 } };
  }
  const KIND = { h: "horizontal stripes", v: "vertical stripes", quad: "quartered / cross", nearest: "built from its neighbours' edges" };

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
  function star(ctx, cx, cy, R) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? R * 0.42 : R, a = -Math.PI / 2 + i * Math.PI / 5;
      ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
    ctx.closePath(); ctx.fill();
  }
  function drawDesign(ctx, d, x, y, w, h) {
    ctx.save();
    ctx.translate(x, y);
    const X = t => Math.round(t * w), Y = t => Math.round(t * h);
    const rect = (c, x0, y0, x1, y1) => { ctx.fillStyle = rgb(c); ctx.fillRect(X(x0), Y(y0), X(x1) - X(x0), Y(y1) - Y(y0)); };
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
    } else if (d.kind === "nearest") {
      ctx.drawImage(nearestCanvas(d, Math.max(1, Math.round(w)), Math.max(1, Math.round(h))), 0, 0, w, h);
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
  function edgesOfDesign(d, level, params) {
    const cv = canvas(VW, VH), ctx = cv.getContext("2d", { willReadFrequently: true });
    drawDesign(ctx, d, 0, 0, VW, VH);
    const cls = core.classifyPixels(ctx.getImageData(0, 0, VW, VH).data, params);
    return core.extractFlag(cls, VW, VH, false, params).edges[level];
  }
  function matches(edges, req, tol) {
    for (const s of SIDES) if (req[s] && !core.edgesMatch(edges[s], req[s], tol)) return false;
    return true;
  }

  /**
   * grid: rows of codes (null = gap). opts: {level, tolerance, params, edgesOf(code) -> {side: runs}}.
   * Returns {grid, fakes: [ids], unfilled: [{x, y, reason}]}.
   */
  async function fillGaps(grid, opts, onProgress) {
    const rows = grid.length, cols = grid[0].length;
    const cur = grid.map(r => r.slice());
    const palette = paletteAt(opts.level);
    const edgesOf = c => registry.has(c) ? registry.get(c).edges : opts.edgesOf(c);
    const pending = new Set(), unfilled = [], fakes = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (!cur[y][x]) pending.add(y * cols + x);
    const total = pending.size;
    let n = 0;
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
      const candidates = [];
      if (pickN === 0) candidates.push(withEmblem(randomDesign(pick, r), pick, r, false));
      else {
        const fits = [fitH, fitV, fitQuad].map(f => f(pickReq, opts.tolerance, pick)).filter(Boolean);
        for (const d of fits) candidates.push(withEmblem(d, pick, r, false), d);
        const near = fitNearest(pickReq);
        candidates.push(withEmblem(near, pick, r, true), near);
      }
      let placed = false;
      for (const d of candidates) {
        const edges = edgesOfDesign(d, opts.level, opts.params);
        if (!matches(edges, pickReq, opts.tolerance)) continue;
        const id = "~" + (++counter);
        registry.set(id, { id, design: d, edges, name: `Fictional flag ${fakes.length + 1}`, kind: KIND[d.kind] });
        cur[y][x] = id;
        fakes.push(id);
        placed = true;
        break;
      }
      if (!placed) unfilled.push({ x, y, reason: "no design matched every neighbour" });
      n++;
      if (onProgress && n % 4 === 0) { onProgress(n, total); await new Promise(res => setTimeout(res, 0)); }
    }
    return { grid: cur, fakes, unfilled };
  }

  return {
    fillGaps,
    isFake: c => typeof c === "string" && c[0] === "~",
    get: id => registry.get(id),
    draw: (ctx, id, x, y, w, h) => { const f = registry.get(id); if (f) drawDesign(ctx, f.design, x, y, w, h); },
  };
}
