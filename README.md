# Mega Flag

The world's flags, tiled on a grid so that every pair of touching flags has matching edges. How big can it get?

Open the page and every flag slides by on five rows, in the order of its colours, until you make a mega flag. Under it, one big **Make a mega flag** button makes another; **Settings**, below the button, has which flags to use (countries and territories by default), the size (5 × 5) or no size limit, the match threshold (70%), how long to search, a fixed start flag, a view of the search at work, and the made-up flags for the gaps. When the search stops before the time is up, no bigger mega flag exists for those settings. Click any cell of the mega flag to place, replace or remove a flag, or to pin the one there (flags are offered best match first); pinned flags (blue dot) stay where they are when you make a new mega flag, and the search fills the rest around them. **Clear the grid** starts from an empty grid. **Fill the gaps** fills empty cells with flags already in the mega flag where one fits, then with made-up flags (stripes, crosses, triangles, blocks) drawn to match their neighbours. Below the mega flag, **Explore the flags** shows which flags can sit next to each flag, with their match scores, and compares the colours of any two touching sides.

## Run it

- **Online**: on GitHub Pages (Settings → Pages → deploy from the main branch, root folder).
- **Locally**: `python -m http.server` in this folder, then open http://localhost:8000. Opening `index.html` straight from disk also works.

It is a static site: no build step, no dependencies.

## How it works

1. **Tiles**: each flag is brought to a 3:2 tile (tools/refit.py widens or narrows only plain background so emblems keep their shape, and stretches flags with a pattern across them, such as Qatar or the Union Jack).
2. **Sides**: each side is stored as 40 real colours at two depths just inside the border (data/profiles.js, from tools/edge_profiles.py).
3. **Match scores**: core.sideScore scores two touching sides from 0 to 1 by perceptual colour distance (OKLab, lightness weighted less than hue), comparing each colour with the closest one up to 5% along the side, then taking points off where the stripes do not line up, and weighting the corners less; a plain side next to a side mixing its colour with one other scores as a gradient. Every pair is scored ahead of time into data/scores.js (`node tools/score_table.js`); `node tools/score_check.js` checks known cases.
4. **Matching**: two flags can touch where their score reaches the threshold (70% by default). A side that nothing reaches it with takes its best-scoring flags, so every side has a neighbour; those joins are marked in orange.
5. **Search**: flags placed by hand are kept where they are and the search grows around them; otherwise branch and bound, from every flag in turn, in a random order for each run, on parallel Web Workers. It branches on the most constrained cell, tries the best-scoring flags first, and drops branches that cannot beat the best found so far; among equally big layouts it keeps the one whose joins score best. Flags with exactly the same neighbours are searched as one.
6. **Gap filling**: first flags already in the mega flag, then made-up designs, drawn from each flag reduced to a palette of up to 7 colours, scored on how well their edges match and how simple they are.

## Layout

```
index.html          the page
css/style.css       styles
js/core.js          colours, edges, matching and the search (no DOM; also the Web Worker code)
js/fictional.js     made-up flags for the gaps
js/app.js           the page's behaviour
data/db.js          the flags: names, sets, colour edges (for the made-up flags) and a small pixel grid of each
data/shallow.js     every colour edge read a second time, closer to the border (to spot corner wedges)
data/scores.js      the match score of every pair of touching sides
data/profiles.js    the real colours along every side (loaded when Explore compares two sides)
data/tiles/         flags that are not 3:2, refitted to 3:2
data/flags/         flag images
tools/              scripts that rebuild data/ from the flag images
```

Flag images: [flagcdn.com](https://flagcdn.com) (lipis/flag-icons) and Wikimedia Commons.
