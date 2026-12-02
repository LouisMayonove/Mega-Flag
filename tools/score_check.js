// Check the match scores against known cases, to tune core.SCORE (then run
// tools/score_table.js again).
//
//     node tools/score_check.js [set] [threshold]   (default: iso 0.8)
//
// Scores every pair of touching sides live from data/profiles.js and prints how many pairs
// reach the threshold, the sides that nothing reaches it with, and the reference cases with
// their score and their rank among all the flags that could touch that side.
global.window = global; global.self = global;
const ROOT = require("path").resolve(__dirname, "..");
require(ROOT + "/data/db.js"); require(ROOT + "/data/profiles.js");
const { MegaFlagCore } = require(ROOT + "/js/core.js");
const core = MegaFlagCore(), DB = window.MEGAFLAG_DB, PR = window.MEGAFLAG_PROFILES;
const [set = "iso", th = "0.8"] = process.argv.slice(2);
const threshold = +th;
const nm = c => DB.flags[c].name;

// [a, side of a, b, should match?, why]
const REFERENCE = [
  ["za", "left", "jm", true, "South Africa's hoist next to Jamaica's fly"],
  ["kz", "left", "so", true, "Kazakhstan's sky blue hoist (ornament just inside) next to Somalia's"],
  ["lc", "right", "as", true, "Saint Lucia's light blue next to American Samoa's blue"],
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
  ["tj", "bottom", "sa", true, "Tajikistan's green next to Saudi Arabia's darker green"],
  ["tj", "bottom", "dm", false, "Tajikistan's plain green next to Dominica's cross reaching the side"],
  ["tj", "bottom", "ng", false, "Tajikistan's plain green next to Nigeria's three stripes (not a gradient)"],
  ["sc", "right", "tj", false, "Seychelles' equal thirds next to Tajikistan's 2:3:2 stripes"],
  ["sc", "right", "hu", true, "Seychelles' equal thirds next to Hungary's"],
];

const codes = DB.sets[set].filter(c => PR.flags[c]);
const cache = new Map();
const profileOf = (c, s) => {
  const k = c + " " + s;
  if (!cache.has(k)) cache.set(k, PR.flags[c][s].map(core.decodeProfile));
  return cache.get(k);
};
const t0 = Date.now();
const T = core.scoreTable(codes, profileOf);
const { adj, weak } = core.scoreAdjacency(T, new Set(codes), threshold);
const pairs = Object.values(adj).reduce((n, a) => n + a.right.length + a.bottom.length, 0);
const weakSides = new Set([...weak].map(k => k.split(" ").slice(0, 2).join(" ")));
console.log(`${set}, threshold ${threshold}: ${codes.length} flags scored in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`${pairs} pairs of sides can touch; ${weakSides.size} sides take their best match (nothing reaches the threshold)`);
const all = [];
for (const a of codes) for (const b of codes) if (a !== b) for (const s of ["right", "bottom"]) all.push(core.pairScore(T, a, s, b));
all.sort((a, b) => a - b);
const pct = p => all[Math.min(all.length - 1, Math.floor(p * all.length))].toFixed(2);
console.log(`scores: median ${pct(0.5)}, 90% ${pct(0.9)}, 99% ${pct(0.99)}`);
console.log("\nreference cases (rank: place among all the flags that could touch that side):");
for (const [a, s, b, want, why] of REFERENCE) {
  if (!codes.includes(a) || !codes.includes(b)) { console.log(`  (not in the set) ${why}`); continue; }
  const v = core.pairScore(T, a, s, b);
  const others = codes.filter(o => o !== a).map(o => core.pairScore(T, a, s, o)).sort((x, y) => y - x);
  const rank = others.findIndex(x => x <= v + 1e-9) + 1;
  // a side with nothing above the threshold takes its best match: that does not make it a match
  const weak = v < threshold && adj[a][s].includes(b);
  const ok = want ? v >= threshold || weak : v < threshold;
  console.log(`  ${ok ? "ok " : "BAD"} ${want ? "should   " : "shouldn't"} ${v.toFixed(2)} rank ${rank}/${others.length}  ${why}${weak ? " (a best match)" : ""}`);
}
