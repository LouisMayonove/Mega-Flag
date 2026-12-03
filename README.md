# Mega Flag

The world's flags tiled on a grid so that every pair of touching flags has matching edges. How big can it get?

**[▶ Try it online](https://louismayonove.github.io/Mega-Flag/)**

## How it works

1. **Tiles.** Every flag is brought to a 3:2 tile. Where its edge is plain background, only the background is widened or narrowed, so emblems keep their shape. Flags with a pattern across them, such as Qatar or the Union Jack, are stretched. Flags that are not rectangles or would be stretched a lot were reviewed by hand: kept, padded, cropped or left out.
2. **Sides.** Each side is read as 40 real colours just inside the border, at two depths.
3. **Scores.** Two touching sides score from 0 to 100% by perceptual colour distance (OKLab, lightness weighted less than hue). Each colour is compared with the closest one up to 5% along the side. Points are then taken off where stripes don't line up and where a shaped flag leaves a hole. The corners count less. A plain side next to a side mixing its colour with one other scores as a gradient.
4. **Threshold.** Two flags may touch where their score reaches the threshold (70% by default). A side that nothing reaches it with takes its best match, so every flag can be used.
5. **Search.** Branch and bound from every start flag, on parallel Web Workers. It fills the most constrained cell first, tries the best-scoring flags first, and drops branches that can't beat the best found. Among equally big mega flags, the one whose joins score best wins. With flags allowed upside down, each flag whose sides change when turned gets a twin with its sides read backwards, and a flag and its twin are never both used.
6. **Layouts.** Layouts are compared by the flags, touching pairs and cells they share. Only layouts different enough from a better one are listed, at most 100.
7. **Gaps.** Empty cells are filled with real flags where one fits, or with made-up flags in the colours of the flags around them. Every colour boundary reaching a gap is traced into the neighbour's colour grid to find its angle, and the made-up flag's lines continue it: straight across, joined to another boundary, or closed into a band or a triangle (a blue side between three yellow ones becomes a blue triangle on yellow). Each design is scored by how many lines it takes, how far its lines turn from the boundaries they continue and, for every join, how far its side score falls short of the threshold; no thin wedges, no shallow crossings. A region touching two shades of one colour (light and dark blue; same hue, not red and orange) takes their average, for a smooth step between them. All touching gaps are chosen together (beam search per gap, branch and bound over the group, then local improvement).

The page's own *How it works* section walks through each step with examples and sliders.

## Features

- Every flag slides by in colour order until you make a mega flag
- Choose any mix of flag categories, in four groups (a group's name switches it all on or off). The same flag under different names is used once
  - **Countries** by continent: Africa, the Americas, Asia, Europe, Oceania. Continents follow one rule, the UN geoscheme: Turkey, Cyprus and the Caucasus are in Asia, Russia in Europe
  - **Regions** (states, provinces, counties…) by the continent of their country; each continent's menu chooses its countries one by one: Europe (UK nations and counties, France, Germany, Italy, Spain, Switzerland, Austria, the Benelux, Poland, Sweden, Norway, Finland, Portugal, Czechia, Russia), the Americas (US states, Canada, Brazil, Mexico, Argentina), Asia (Japan), Oceania (Australia)
  - **Other places**: territories, disputed states (Taiwan, Kosovo, Abkhazia…), micronations, historical
  - **Symbols**: organisations, pride, signal flags, racing flags, other (black, white, pirate and triangular flags)
- Optionally let the search turn flags upside down (half turns only: a quarter turn would not fit the 3:2 cells); each flag is still used once, either way up
- Emoji mode: only the flags that exist as emoji, and the mega flag as emoji text to copy and paste
- Keep only the flags mostly in the colours you pick (red, blue, white…)
- Any grid size, or no size limit
- Click a cell to place, replace, remove or pin a flag; the next search keeps pinned flags
- Browse up to 100 different layouts, keep searching for a bigger one, fill the gaps and download the result as a PNG (with a key of the flags' names if you like)
- Every change can be undone (Ctrl+Z); **Copy link** gives a link that opens the mega flag with its settings. Otherwise every visit starts from the default settings
- Use the grid from the keyboard: arrow keys, Enter to change a flag, P to pin, Delete to remove
- *Explore the flags*: the best neighbours of any flag on each side, the two sides' colours compared, and a mega flag made around a flag or a pair
- Watch the search at work, at full speed or step by step

## Run locally

No build step and no dependencies. Serve the folder with any static server:

```sh
python -m http.server
```

Then open http://localhost:8000.

## Code overview

```
index.html, css/style.css   page and layout
js/core.js                  match scores, the search (also runs in Web Workers), layout similarity
js/app.js                   the page: intro, search runs, editing, Explore
js/how.js                   the interactive How it works examples
js/fictional.js             made-up flags for the gaps
data/db.js                  the flags: names, sets, colour grids
data/profiles.js            the colours along every side
data/scores.js              the score of every pair of touching sides
data/scores_rot.js          the same for flags upside down (loaded only when that option is on)
data/flags/, data/tiles/    flag images, and 3:2 tiles of the flags that are not 3:2
data/fixed/                 3:2 tiles chosen by hand in review (used in place of data/tiles)
tools/import_flags.py       adds flags from Wikidata and Wikimedia Commons, with their credits
tools/read_flags.py         reads every flag's colours, edges and tile (needs the Python flag pipeline)
tools/edge_profiles.py      the colours along every side -> data/profiles.js
tools/score_table.js        every side score -> data/scores.js, data/scores_rot.js
tools/same_flags.py         groups flags that are the same under different names
tools/review_flags.py       marks flags to check by hand: not rectangles, or stretched a lot
tools/review_app.py         a local page to decide what to do with them
tools/apply_review.py       applies those decisions (tools/review_decisions.json)
tools/score_check.js        checks the scores against known cases
```

## Adding flags

```sh
python tools/import_flags.py --write <groups>          # see the file for the groups
cd <flag pipeline folder> && uv run python <this folder>/tools/read_flags.py
uv run --with numpy --with pillow python tools/edge_profiles.py
node tools/score_table.js
uv run --with numpy --with pillow python tools/same_flags.py --write
python tools/review_flags.py --write
python tools/review_app.py                             # decide, then:
uv run --with numpy --with pillow python tools/apply_review.py   # and read_flags onwards again
```

Then raise the `?v=` version on the script and data links in `index.html` (and on `data/scores_rot.js` in `js/app.js`), so browsers load the new data.

After changing the scoring in `js/core.js`, rebuild the scores and check known cases:

```sh
node tools/score_table.js
node tools/score_check.js
```

## License

[MIT](LICENSE). Flag images come from [flagcdn.com](https://flagcdn.com) ([lipis/flag-icons](https://github.com/lipis/flag-icons), MIT) and [Wikimedia Commons](https://commons.wikimedia.org); the Commons page, licence and author of each are in `data/db.js` and shown in *Explore the flags*. Some organisation flags are protected emblems (the Olympic rings, the Red Cross); they are shown here for a non-commercial project only.
