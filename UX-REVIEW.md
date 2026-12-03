# UX review: remarks and changes needed

Review of the live site (louismayonove.github.io/Mega-Flag), desktop at 1456 px wide, 2026-12-03.
Checked: the intro wall, a 5×5 search with default settings, the cell picker, the Settings panel and the flag detail in Explore.
Phone layout: see "Phone (390 px wide)" below. Not checked: a real phone, Fill the gaps, the upside-down option, the How it works examples.

Tick items off as they are done. Priority: **P1** fix soon, **P2** clear improvement, **P3** polish.

---

## What works (keep it)

- **The page starts with the idea itself.** A grid of flags sliding by in colour order, one big button. No instructions needed.
- **The search is fun to watch.** Flags appear on the grid while it runs and the status shows the best so far ("Searching… from Austria: 18 · best 25"). The 15 seconds feel short.
- **The results look good.** Long runs of one colour (red flags running into the Egypt / Iraq stripes) are the payoff.
- **The cell picker** is the best part of the app: flags that fit come first with their scores, "6 fit, best first" in the search field, flags below the threshold listed apart and shown fainter, Pin / Remove, Escape closes it.
- **The threshold preview** ("Weakest accepted" / "Best refused", each with a real pair of flags) makes an abstract % concrete. Other settings should get the same treatment.
- **The writing** is calm and exact. How it works has examples to play with at every step.
- **The look** is neutral, so the flags carry the colour.

---

## Bugs

### [x] P1: "None above the threshold" shown when many flags match
- **Where:** Explore → a flag's detail → a side. `js/app.js:1035`
- **Seen:** Albania, *Above 54 flags*: the list is mostly 87–100%, yet the text above it reads "None above the threshold: best matches."
- **Cause:** the condition is `nWeak` (true if *any* flag in the list is weak). Here the one weak flag is Portugal (56%, dashed outline), listed only because nothing else reaches Portugal's *bottom* side, so Albania is Portugal's best match.
- **Fix:** show the message only when every flag in the list is weak (`nWeak === list.length`). When only some are, say what they are instead, for example: "Dashed: below the threshold, but the best this flag has on its own side."

### [x] P1: rounding makes scores contradict the threshold
- **Where:** `js/app.js:662` (status), `:879`, `:882` (picker), `:1031`, `:1032` (Explore chips), `:1104`, `:1123`, `:1145`, `:1146` (threshold preview).
- **Seen:** with the threshold at 70%, Montenegro shows **70** under "Below the threshold". The threshold preview shows "Weakest accepted: 70%" next to "Best refused: 70%".
- **Fix:** one helper for showing scores. Within 1 point of the threshold, show one decimal place (69.6%), or always round a refused score down and an accepted one up. Use it everywhere.

---

## The maker (top of the page)

### [x] P1: no way to share or keep a mega flag
- Reloading the page loses the layout, the pins and every setting.
- **Change:** put the layout in the URL hash (flag codes per cell, plus pins, size, threshold, categories, rotation) and rebuild it on load. Add a **Copy link** button next to Download.
- **Change:** save the settings in `localStorage` and restore them on load. Keep "reset" links to go back to the defaults.

- **Done:** the address holds the layout, pins, threshold, categories, colours, "only rectangular" and "upside down" (`#s=5x5&f=…&p=…`), updated after every change. Opening such a link rebuilds the mega flag. **Copy link** button. **Reset every setting** at the bottom of the panel. *Later changed:* settings are no longer kept between visits, and the address is no longer updated after every change: the link is made by **Copy link**, and an opened link is cleared from the address so that a reload starts afresh.
### [x] P1: Settings sit below the button they control
- You open Settings, change something, then scroll back up past the settings to press **Make a mega flag**. When open, the panel is taller than the screen.
- **Change:** put the settings most people change in one short row *above* the button: size (rows × columns, or no limit), categories (a summary such as "Countries + Territories · 247 flags" that opens the full list), upside down, and the threshold slider. Everything else goes under **Advanced**.
- **Alternative:** repeat the button at the bottom of the open panel.

- **Changed after feedback (2026-12-03):** one Make button right under the grid, then the two most important settings always in view (size and the flag categories, as pills), then everything else in one **More settings** fold (colours and shapes, matching, search, filling the gaps). The second, sticky Make button was removed.
### [x] P2: weak joins counted but not shown
- The result line says "· 1 below 70%" but nothing on the grid shows *which* join it is, unless "Mark weak joins and filled gaps" is turned on in Settings.
- **Change:** make "1 below 70%" a button that highlights those joins (outline, or a pulse). Consider turning the marks on by default while the cursor is over the grid.

- **Done:** "1 below 70%" is a button that marks the weak joins on the mega flag (and unmarks them).
### [x] P2: cells show a name but not their joins
- On desktop, hovering a cell already shows its name and "click to change or pin" (`js/app.js:757`). It doesn't show how well the cell matches its neighbours, and on touch screens there's no hover at all.
- **Change:** add the four join scores to that tooltip (↑ 96 · → 88 · ↓ 100 · ← 91), and highlight the weakest join of the cell under the cursor.
- **Option:** "Download with names": a PNG with a small key under it, or names in the corners of the cells. The PNG can't tell anyone which flags are in it.

- **Done:** the tooltip shows ↑ → ↓ ← scores (weak ones in orange), and a bar shows the cell's weakest join (orange below the threshold, green above). **Download with names** link next to Download: a key under the flag, row by row.
### [x] P2: no undo
- Clear the grid, Remove, Fill the gaps and a new search all throw away the current layout with no way back.
- **Change:** a short history of layouts. Ctrl+Z / Ctrl+Shift+Z, plus an undo button that appears after a destructive action ("Grid cleared · Undo").

- **Done:** Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y), an Undo button, and a toast with Undo after placing, removing, clearing, filling or unpinning. A new search can be undone too.
### [x] P2: the picker covers the action buttons
- The picker opens below and to the right of the click. On the lower rows it covers "Download" and the hint.
- **Change:** place it on the side of the cell with the most room, or dock it beside the grid on wide screens.

- **Done:** it opens beside the cell, on the side with room (below or above if neither), and the cell is outlined.
### [x] P3: a 15-second search with no way to keep going
- **Change:** on the result, a **Keep searching** button that continues the same search (or runs another 15 s with the current best as the bound). Then the "Search for" menu could go into Advanced.

- **Done:** **Keep searching** runs another search with the same settings and keeps the bigger result; the status adds up the time ("best in 10 s (another search found nothing bigger)").
### [x] P3: blank cells while the intro loads
- On a fresh load the intro grid shows plain colour blocks until the images arrive.
- **Change:** wait for the first visible images before starting the slide, or fade each flag in over its block.

- **Done:** the strip waits for the first flags in view (2.5 s at most) and each image fades in over its colour block.
### [x] P3: the grid can't be used from the keyboard
- The grid is a canvas: Escape closes the picker, but there's no way to move between cells or open one from the keyboard.
- **Change:** make the canvas focusable, move between cells with the arrow keys, open the picker with Enter, pin with P and remove with Delete. Announce the cell ("Row 2, column 3: Japan") in a live region.

- **Done:** as described; the cell is outlined and announced in a live region.
---

## Settings panel

### [x] P2: unbalanced layout
- "Mega flag" and "Search" are tall boxes that are mostly empty (they stretch to the height of "Flags"). "Filling the gaps" sits alone in its row. "Matching" (the most important setting) is last and full width.
- **Change:** order by importance: Flags · Matching · Mega flag in the first row, then Advanced (Search + Filling the gaps) closed by default. Use `align-items: start` so boxes keep their own height.

- **Done:** four even boxes in More settings: Colours and shapes · Matching · Search · Filling the gaps.
### [x] P2: colour filters have no names
- "Mostly in" shows bare dots with counts (85, 5, 17…). The faded purple shows **0**.
- **Change:** show the name beside the dot, or at least in a `title` and `aria-label` ("Red · 85 flags"). Hide colours with 0 flags in the chosen categories (or disable them, with a tooltip saying why).

- **Done:** names beside the dots, `aria-label`s, colours with no flag hidden.
### [x] P3: category labels wrap badly
- "European regions", "States and provinces" and "Unrecognised states and micronations" wrap onto 2–3 lines in a 2-column list.
- **Change:** one column, or shorter labels ("Unrecognised & micronations").

- **Done:** the Flags box is wider on desktop and the list is one column on phones. Labels unchanged.
### [x] P3: preview the other settings like the threshold
- "Made-up flags: accurate ↔ simple" gives no idea of what it does. Show a small example of a made-up flag that redraws as the slider moves (the code in `js/fictional.js` can draw one).

- **Done:** a 3×3 example with a gap in the middle, refilled as the slider, the canton option or the threshold change, with a caption naming the design.
---

## Explore the flags

### [x] P2: two meanings of "Below"
- In the flag detail, "**Below** 50 flags" (the side) sits right above "**Below** the threshold:" (the score).
- **Change:** name the sides by position ("Over it", "Right of it", "Under it", "Left of it") or with arrows (↑ → ↓ ←), and rename "Below the threshold" to "Not quite" or "Under 70%".

- **Done:** sides are "↑ Above it", "→ Right of it", "↓ Under it", "← Left of it"; the score list is "Not quite (under 70%)", in Explore and in the picker.
### [x] P2: the detail wastes space
- "The real flag" and "on its tile" look the same for most flags (Albania), so they take 2 × 240 px for nothing.
- **Change:** show both only when the tile differs (stretched, padded, cropped). Otherwise show one image, with the caption "already 3:2".
- The empty column under "Match scores (%). Click one to compare. / Close" could hold the flag's facts instead: category, main colours, which of its sides nothing reaches.

- **Note:** the two images were already shown only when the flag is not 3:2 (Albania is 7:5). **Done:** the empty column now lists the category, the main colours and the sides nothing reaches.
### [x] P2: Explore and the maker don't connect
- **Change:** in the flag detail, add **Make a mega flag with it**: pin the flag in the middle cell, scroll to the maker and start the search. From a compared pair: "Make one with both".
- **Change:** in the maker's picker, a link "See in Explore" for the selected flag.

- **Done:** all three.
### [x] P3: too many filters for a browsing panel
- Search, category, colour, shape, matches, sort (6 orders) and sort direction, all at the same level.
- "Marked for review" (shape) and "A side nothing reaches" (matches) look like your own data-checking tools.
- **Change:** keep search, category, colour and sort in view. Move shape and matches behind a "More filters" link, or show them only with `?debug` in the URL.

- **Done:** shape and matches are behind **More filters** (with a count when in use).
### [x] P3: the detail opens far from the flag you clicked
- The detail opens above the whole grid. Clicking a flag far down the grid scrolls you away from it.
- **Change:** open the detail as a row inside the grid, under the clicked flag's row, or as a side panel.

- **Done:** the detail is a row of the grid, under the clicked flag's row.
---

## Unneeded in the main settings (move to Advanced or remove)

- [x] **Start from** a given flag: moved to Advanced (kept, not removed).
- [x] **Watch the search** (full speed / slowed down / step by step): moved to Advanced with its speeds. *Not done:* making it the demo of How it works step 5.
- [x] **Allow a Union Jack canton**: very specific. Advanced.
- [x] **Made-up flags: accurate ↔ simple**: Advanced, with a preview (see above).
- [x] **Search for** 5 s / 15 s / 1 min / 5 min: Advanced once **Keep searching** exists.

---

## Phone (390 px wide)

Checked by loading the live site in a 390 × 780 frame on desktop Chrome, with a mouse, not on a real phone: a 5×5 search, the picker, Settings, Explore and a flag detail.

### What works
- Nothing overflows sideways: the header, the grid, the buttons and the settings all fit the width.
- The 5×5 result fills the width (cells about 64 × 43 px, fine to tap), and the stats and buttons wrap cleanly under it.
- The picker fits the screen, and its search field only gets focus on devices with a mouse (`js/app.js:905`), so a phone keyboard doesn't jump up. Good call, keep it.
- Settings switch to one column and stay readable.

### [x] P1: Explore shows only 2 flags per row
- `.flag-grid` uses `minmax(104px, 1fr)`, which leaves room for only 2 columns at 390 px. 247 flags make about 124 rows, a very long scroll, and more with more categories turned on.
- **Change:** under 640 px, use `minmax(72px, 1fr)` with smaller `.tile img` (64 × 43) to get 4 columns, or drop the names under the flags and show the name on tap.

- **Done:** 4 per row at 390 px.
### [x] P1: Settings are 2½ screens long, with the button far above
- The desktop problem ("settings below the button") is much worse on a phone: after changing the size or the threshold, you scroll back up 2–3 screens to press **Make a mega flag**.
- **Change:** a sticky **Make a mega flag** bar at the bottom of the screen while Settings are open, or the short-settings row from the maker section above.

- **Done:** size and categories sit right under the button, so changing them needs no scrolling back. (The sticky second button was removed at your request.)
### [x] P2: the picker covers the cell you're editing
- The picker takes most of the screen and hides the cell and its neighbours, so you choose a flag without seeing where it goes.
- **Change:** on narrow screens, open it as a bottom sheet (fixed to the bottom, about 55% of the height), scroll the grid so the cell stays visible above it, and outline the cell.

- **Done:** a bottom sheet (55% of the height); the page scrolls so the outlined cell shows above it.
### [x] P2: the flag detail starts with a screen of duplicates
- "The real flag" and "on its tile" are stacked, each about 245 px wide, so the first screen of the detail is two identical Albanias. The whole detail is about 5 screens long and "Close" is only at the top.
- **Change:** one image when the tile is the same as the flag (see Explore above). Make the four sides tabs (↑ → ↓ ←) on narrow screens, so the detail fits about one screen. Close button sticky, or "Back to the flags" at the bottom.

- **Done:** images side by side at half width, sides as tabs, "Back to the flags" at the bottom.
### [x] P2: the Explore filters fill the first screen
- Search, then 4 drop-downs stacked one per line at uneven widths, then Sort. That's about 400 px of controls before the first flag.
- **Change:** search plus one "Filters" button that opens the drop-downs (count of active filters on the button). Or 2 drop-downs per line at equal widths.

- **Done:** two drop-downs a line, shape and matches behind More filters (about 185 px instead of 400).
### [x] P2: Download on a phone
- A PNG download ends up in Files / Downloads, which is not where people want it on a phone.
- **Change:** where `navigator.canShare({ files })` works, the button becomes **Share** and opens the system share sheet with the PNG (and the link, once there is one).

- **Done** (not tried on a phone): on touch screens that can share files, the button says **Share Mega-Flag** and opens the share sheet with the PNG and the link.
### [x] P3: the header takes a fifth of the first screen
- Title, two-line tagline and links: about 165 px of 780. On a phone the result sits under it, and the grid starts lower than it needs to.
- **Change:** under 640 px, a one-line tagline (or none) and smaller padding.

- **Done:** about 123 px instead of 165.
### [x] P3: small tap targets
- Checkboxes are about 16 px. The Explore score chips are 36 × 24 px, tightly packed. The sort-direction button is about 30 px.
- **Change:** at least 40 px tall rows on touch screens (`@media (pointer: coarse)`): bigger checkbox labels, more space between chips.

- **Done:** with `pointer: coarse`.
### [x] P3: bigger grids won't be tappable
- 5×5 is fine, but a 10×10 grid would have cells of about 32 × 21 px, and "No size limit" smaller still.
- **Change:** on touch screens, let the grid scroll or pinch-zoom past a minimum cell size (~44 px wide), or cap the default size on phones.

- **Done:** on touch screens cells stay at least 48 px wide and the grid scrolls sideways.
### [x] P3: hover-only information
- The names of the score chips in Explore and the cell tooltips on the grid are hover-only. On a phone they only show up by tapping (which opens the comparison or the picker).
- **Change:** fine for the grid (the picker shows the name). In Explore, show the name in the comparison panel header (already done) and consider a long-press tooltip.

- **Done:** score chips have `aria-label`s; tapping one opens the comparison with both names. No long-press tooltip.
---

## Not checked (do next)

- [ ] **On a real phone** (iOS Safari and Android Chrome): touch, the on-screen keyboard over the picker and the Explore search, the time a search takes on a phone CPU with fewer Web Workers, memory with every category on.
- [ ] **Fill the gaps**: is it clear which cells hold made-up flags, and can one be undone?
- [ ] **Flags may be upside down**: is a turned flag visible in the grid, the picker and the PNG?
- [ ] **No size limit**: how a very wide or tall result fits on screen, and how big the PNG gets.
- [x] **Accessibility** (done: focus rings on every button, chip and tile; `aria-label`s on the colours and score chips; names as `alt` on the detail images. Contrast checked: `--text-2` is about 5.9:1 on white, the orange note about 5.3:1, both pass AA): text contrast (`--text-2` on white, the orange `.status .note`), focus rings on `.colour` chips and `.tile`, `alt` text (flag images use `alt=""`; the tiles in Explore and the picker should name their flag).
