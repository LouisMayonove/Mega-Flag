# Mega Flag

The world's flags, tiled on a grid so that every pair of touching flags has matching edges. How big can it get?

Open the page and a mega flag is made straight away. Choose which flags to use, the size of the grid and how long to search, then press **Make a mega flag**. When the search stops before the time is up, no bigger mega flag exists for those settings. **Edit by hand** lets you place, swap or remove flags yourself (only flags that match all their neighbours are offered); **Continue the search** keeps every flag on the grid where it is and adds as many as it can around them. **Fill the gaps** fills empty cells with flags already in the mega flag where one fits, then with made-up flags (stripes, crosses, triangles, blocks) drawn to match their neighbours. **More options** has colour matching, no size limit, a fixed start flag, the look of the flags, the gap filling, and a view of the search at work. Below the mega flag, **Explore the flags** shows how each flag's edges are read and which flags can sit next to it.

## Run it

- **Online**: on GitHub Pages (Settings → Pages → deploy from the main branch, root folder).
- **Locally**: `python -m http.server` in this folder, then open http://localhost:8000. Opening `index.html` straight from disk also works, but the browser then hides image pixels, so "as the matching sees them" uses a coarser picture of each flag.

It is a static site: no build step, no dependencies.

## How it works

1. **Colours**: each flag is brought to a 3:2 tile (tools/refit.py widens or narrows only plain background so emblems keep their shape, and stretches flags with a pattern across them, such as Qatar or the Union Jack); its pixels are reduced to a palette of up to 11 colours.
2. **Edges**: each side is read just inside the border as a sequence of colour runs. Short runs are noise; runs that narrow towards a corner (diagonals meeting there) are dropped.
3. **Matching**: two flags can touch when the touching sides have the same colours in the same order, with the colour changes within 5% of each other.
4. **Search**: flags placed by hand are kept where they are and the search grows around them; otherwise branch and bound, from every flag in turn, in a random order for each run, on parallel Web Workers. It branches on the most constrained cell and drops branches that cannot beat the best found so far. Flags with exactly the same neighbours are searched as one.
5. **Match scores (experimental)**: each side is also stored as 40 real colours at two depths (data/profiles.js, from tools/edge_profiles.py). core.sideScore scores two touching sides from 0 to 1 by perceptual colour distance (OKLab, lightness weighted less when matching is relaxed), allowing colour changes 5% apart and weighting the corners less; a plain side next to a side mixing its colour with one other scores as a gradient. The scores are only shown in Explore for now (under each side of a flag) and checked with `node tools/score_check.js`.
6. **Gap filling**: first flags already in the mega flag, then made-up designs scored on how well their edges match and how simple they are.

## Layout

```
index.html          the page
css/style.css       styles
js/core.js          colours, edges, matching and the search (no DOM; also the Web Worker code)
js/fictional.js     made-up flags for the gaps
js/app.js           the page's behaviour
data/db.js          the flags: names, sets, edges and a small pixel grid of each
data/shallow.js     every edge read a second time, closer to the border (to spot corner wedges)
data/profiles.js    the real colours along every side (match scores; loaded when Explore needs them)
data/tiles/         flags that are not 3:2, refitted to 3:2
data/flags/         flag images
tools/              scripts that rebuild data/ from the flag images
```

Flag images: [flagcdn.com](https://flagcdn.com) (lipis/flag-icons) and Wikimedia Commons.
