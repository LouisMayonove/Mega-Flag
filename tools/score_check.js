// Check the match scores (core.sideScore) against the matching by colour runs and against
// known cases, to tune core.SCORE.
//
//     node tools/score_check.js [set] [strictness]      (default: iso loose)
//
// Prints how today's exact matches score, the best-scoring pairs that do not match today,
// the exact matches that score worst, and the reference cases with their score and their
// rank among all candidates for that side.
global.window = global; global.self = global;
const ROOT = require("path").resolve(__dirname, "..");
require(ROOT + "/data/db.js"); require(ROOT + "/data/shallow.js"); require(ROOT + "/data/profiles.js");
const { MegaFlagCore } = require(ROOT + "/js/core.js");
const core = MegaFlagCore(), DB = window.MEGAFLAG_DB, SH = window.MEGAFLAG_SHALLOW, PR = window.MEGAFLAG_PROFILES;
const [set = "iso", level = "loose"] = process.argv.slice(2);
const SIDES = ["top", "right", "bottom", "left"], OPP = { top: "bottom", bottom: "top", left: "right", right: "left" };
const nm = c => DB.flags[c].name;
const edgesOf = c => {
  const f = DB.flags[c], o = {};
  for (const s in f.edges[level]) o[s] = SH[c] ? core.dropCornerWedges(f.edges[level][s], SH[c][level][s]) : f.edges[level][s];
  return o;
};

// [a, side of a, b, should match?, why]
const REFERENCE = [
  ["za", "left", "jm", true, "South Africa's hoist next to Jamaica's fly"],
  ["kz", "left", "so", true, "Kazakhstan's sky blue hoist (ornament just inside) next to Somalia's"],
  ["lc", "right", "as", true, "Saint Lucia's light blue next to American Samoa's blue (same colour when relaxed)"],
  ["lk", "right", "me", true, "Sri Lanka's gold border next to Montenegro's"],
  ["by", "left", "jp", true, "Belarus' ornament next to plain white (gradient)"],
  ["by", "left", "ca", true, "Belarus' ornament next to plain red (gradient)"],
  ["mz", "top", "ly", true, "Mozambique's teal green next to Libya's green"],
  ["at", "right", "lv", true, "Austria next to Latvia (red vs maroon, white)"],
  ["fr", "right", "it", false, "France's red next to Italy's green"],
  ["kn", "right", "tz", false, "Saint Kitts and Tanzania: same design, opposite sides"],
  ["ru", "right", "nl", false, "Russia (white, blue, red) next to the Netherlands (red, white, blue)"],
  ["th", "right", "cr", false, "Thailand next to Costa Rica: colours swapped"],
  ["de", "right", "ee", false, "Germany next to Estonia: different stripes"],
  ["jp", "right", "bd", false, "Japan's white next to Bangladesh's green"],
];

const codes = DB.sets[set].filter(c => DB.flags[c] && PR.flags[c]);
const prof = {};
for (const c of codes) { prof[c] = {}; for (const s of SIDES) prof[c][s] = PR.flags[c][s].map(core.decodeProfile); }
const exact = core.restrict(core.buildAdjacency(Object.keys(DB.flags), edgesOf, 0.05, true), new Set(codes));

const t0 = Date.now();
const all = [];          // [score, a, side, b, exact?] for right/left and bottom/top pairs
const bySide = new Map(); // "a side" -> [[score, b]]
for (const a of codes) for (const s of ["right", "bottom"]) for (const b of codes) {
  if (a === b) continue;
  const r = core.sideScore(prof[a][s], prof[b][OPP[s]], level);
  const ex = exact[a][s].includes(b);
  all.push([r.score, a, s, b, ex, r]);
  for (const [x, xs, y] of [[a, s, b], [b, OPP[s], a]]) {
    const k = x + " " + xs;
    if (!bySide.has(k)) bySide.set(k, []);
    bySide.get(k).push([r.score, y]);
  }
}
for (const v of bySide.values()) v.sort((p, q) => q[0] - p[0]);
const pct = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const f2 = x => x.toFixed(2);
const line = ([sc, a, s, b, ex, r]) => `${f2(sc)}  ${nm(a)} (${s}) | ${nm(b)}  agree ${f2(r.agree)} gradient ${f2(r.gradient)}${ex ? "  [exact today]" : ""}`;

console.log(`${set} ${level}: ${codes.length} flags, ${all.length} pairs of touching sides scored in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const ex = all.filter(p => p[4]).map(p => p[0]).sort((a, b) => a - b);
const no = all.filter(p => !p[4]).map(p => p[0]).sort((a, b) => a - b);
console.log(`\nexact today (${ex.length}): min ${f2(ex[0])}  10% ${f2(pct(ex, 0.1))}  median ${f2(pct(ex, 0.5))}`);
console.log(`not matching today (${no.length}): median ${f2(pct(no, 0.5))}  99% ${f2(pct(no, 0.99))}  max ${f2(no[no.length - 1])}`);
for (const t of [0.6, 0.7, 0.8, 0.9]) {
  console.log(`  score >= ${t}: ${all.filter(p => p[4] && p[0] >= t).length} of the exact matches, ${all.filter(p => !p[4] && p[0] >= t).length} others`);
}
console.log("\nbest scores that do not match today:");
for (const p of all.filter(p => !p[4]).sort((a, b) => b[0] - a[0]).slice(0, 15)) console.log("  " + line(p));
console.log("\nexact matches that score worst:");
for (const p of all.filter(p => p[4]).sort((a, b) => a[0] - b[0]).slice(0, 15)) console.log("  " + line(p));
console.log("\nreference cases (rank: place among all the flags that could touch that side):");
for (const [a, s, b, want, why] of REFERENCE) {
  if (!prof[a] || !prof[b]) { console.log(`  (not in the set) ${why}`); continue; }
  const r = core.sideScore(prof[a][s], prof[b][OPP[s]], level);
  const list = bySide.get(a + " " + s) || [];
  const rank = list.findIndex(([, o]) => o === b) + 1;
  console.log(`  ${want ? "should   " : "shouldn't"} ${f2(r.score)} (agree ${f2(r.agree)}, gradient ${f2(r.gradient)}) rank ${rank}/${list.length}  ${why}`);
}
