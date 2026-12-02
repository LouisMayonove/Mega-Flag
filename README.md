# Mega Flag

Tile world flags on a grid so that every pair of touching flags has matching edges. How big can it get?

This is the web version of the Python project `mega_flag`. It is a static site with no build step and no dependencies, ready for GitHub Pages.
The app opens on the **Search** page, which works straight away with the Python defaults. A strip at its top shows what the search uses (flag set, colour strictness and edges, matching tolerance); each item links to an optional tab where you can look at that step and change its parameters:

| Tab | What it shows | Parameters |
|---|---|---|
| **Flags** | every flag of the chosen set, as the original image, simplified, or as the stored 24×36 pixel grid; number of neighbours | flag set, colour strictness, filter, sort |
| **Colours & edges** | original vs. simplified flag with the edge sample points, the colour runs read on each side, a table of runs per strictness level, colour share, a pixel probe and a map of the classifier (hue strip + saturation/value square) | all hue / saturation / value thresholds, number of samples, insets, shortest run, shortest partial edge, dropping corner wedges, plus re-extracting all flags with them |
| **Matching** | the neighbours on each side of a flag, a side-by-side comparison of two edges with the tolerance bands, the distribution of neighbour counts, and groups of interchangeable flags | boundary tolerance, self matches |
| **Search** (main page) | progress, a live view of the running search (the grid each worker is on, the best mega flag so far, a chart you can click to look back), an optional slow motion that shows every step, the best score from each start flag, and the resulting mega flag (original / simplified / pixel, PNG and JSON download, ‹ › to switch between mega flags with the same flag count, up to 24 per start flag; a random flag order drawn for every run, so runs stopped early explore different mega flags, with a seed to repeat one), and a button that fills the gaps: first with real flags used again where one matches every neighbour (green dotted outline), then with fictional flags (dark dotted outline, orange when the edges only approximately match), with a slider that balances accurate edges against simple designs and an optional Union Jack canton | mode (rect / center), algorithm (dfs / bfs / bnb), rectangle or bounding box and its position, live view and slow motion, max states, time limit, max flags, start flags, pruning, grouping, workers |
| **Gallery** | the results saved by the Python program (`output/*.json`) | load any of them into the search |

`js/core.js` is a line-by-line port of `flag_db.py`, `adjacency.py` and `megaflag.py`. It was checked against the Python and gives:
the same pixel classification (float32 arithmetic included), the same edge runs, the same adjacency at all three strictness levels, and the same dfs / bfs / bnb results (score, arrangement and number of states) when rect mode uses the "first flag in corner" option.

One difference is on purpose. In rect mode `megaflag.py` pins the first flag to the top-left cell, so it misses mega flags with a gap there. By default the web version lets the mega flag sit anywhere in the rectangle and checks the width as flags are placed. The start flag is the first flag in reading order, so each arrangement is still searched only once. Choose "first flag in corner" to get the Python behaviour.

The search runs in parallel Web Workers.

## Run it

- **GitHub Pages**: push the repository, then go to *Settings → Pages → Deploy from a branch*, and pick the branch and folder `/ (root)`.
- **Locally**: `python -m http.server` in this folder, then open http://localhost:8000.

You can also open `index.html` straight from disk. Browsers then block reading image pixels, so the simplified views use the stored pixel grid and re-extraction is turned off.

## Update the data

After rebuilding `data/flags.json` with the Python project (`uv run flag_db.py`), run:

```
python tools/build_data.py "path/to/mega_flag"
```

This copies the flag images to `data/flags/`, the database to `data/db.js`, and the saved results to `data/gallery.js`. Then, from the Python project's folder:

```
uv run python "path/to/Mega-Flag/tools/shallow_edges.py" .
```

This reads every edge again at half the inset into `data/shallow.js`. The app compares the two readings to drop *corner wedges*: a short run at the end of an edge that narrows towards the border, like the rays of the Seychelles flag converging on a corner. It is on by default and can be turned off (the Python reading) under Colours & edges → Edge reading.

## Layout

```
index.html          page
css/style.css       styles
js/core.js          algorithms (no DOM), also the Web Worker code
js/app.js           user interface and visualisations
data/               flag images, database and gallery (generated)
tools/build_data.py imports the data from the Python project
tools/shallow_edges.py edges at half the inset, for dropping corner wedges
```

Flag images: [flagcdn.com](https://flagcdn.com) (lipis/flag-icons) and Wikimedia Commons.
