# CutStack feature inventory

What the existing app does, and where each thing lives in the redesign. A tick means it was tried in a real browser in the new version.

## Which version is newer

The local folder is newer than the copy that was online.

| | Local folder (July 2026) | Online copy (May 2026) |
|---|---|---|
| Service worker cache | v107 | v78 |
| `optimizer-worker.js` | 650 lines, tries 27 stock orders per material and scores them | one fixed stock order |
| `flat-stock-worker.js` | 5 part orders x 7 sheet orders | fewer orders |
| Wall Framing | yes | no |
| Stock type hints | yes | no |
| Part colours and diagram layers on sheets | yes | no |

Everything in the online copy is also in the local folder, so the redesign follows the local behaviour. One thing went backwards: the local `app.js` has the default board emoji saved as broken text (`ðŸªµ` instead of 🪵). The online copy has them right. The redesign uses the correct ones and repairs broken ones when it opens a project.


## Checklist

Tried in Chrome on December 30, 2026 with `tests/browser.cjs`, which clicks and types through the real page. "Both" means the online copy and the local folder have it. "Local" means only the local folder does.

### Boards

- [x] Stock table: marker, name, material, length, quantity, price (both)
- [x] Blank quantity means as many as needed (both)
- [x] Add a row, or a common length from 4 ft to 20 ft, including standard studs (both)
- [x] Parts table: number, colour, name, material, length, quantity (both)
- [x] Paste a list of parts from the clipboard, with or without materials (both). Now shows what it read before adding, and names lines it can't read
- [x] When to use: use first, use last, offcut, full size (local). Hidden until asked for
- [x] Blade width with its own unit and suggested sizes (both)
- [x] Notes at the top and end (both)

### Sheets

- [x] Sheet table: name, material, width, height, quantity, price, when to use (both; when to use is local)
- [x] Part table: number, colour, name, material, width, height, quantity, can turn, grain (both; colour is local)
- [x] Settings: blade width, edge trim, turning, aim (both)
- [x] Edge-to-edge cuts only (both). The old menu had this as its only choice, so it is now a sentence
- [x] Problems that stop the plan are listed, and each one leads to its field (both)
- [x] Labels on the drawing: all 12 kinds, and reset (local)
- [x] Different labels for one sheet (local)
- [x] Where every part sits, as a table (both)

### Wall framing (local)

- [x] Height, spacing, plate thickness, plate counts, usual material, studs under plate joints
- [x] Sections: name, length, stock to cut from, end studs
- [x] Drawing, counts and piece list
- [x] Add the pieces to the parts list, replacing earlier ones or not

### All tables

- [x] Drag to reorder, which also sets the order stock is used in (both). Now also Alt + arrow keys, and Move up and Move down in the row menu
- [x] Lock and unlock (both)
- [x] Select rows, select all, delete selected, clear all. Locked rows stay (both)
- [x] Fractions, sums and units in lengths (both). Now also feet and inches together
- [x] Select a range, copy, cut, paste, clear, fill (both)
- [x] Enter, Tab, arrows and Escape (both)
- [x] Undo and redo (both, tables only). Now covers the whole project
- [x] Material suggestions and a warning when nothing matches (both)
- [x] Choose a colour or a marker (both). The old marker picker could not be opened
- [x] Help for each column (both). Now in the menu beside each table's title

### Results

- [x] Boards used, pieces on each, leftovers, saw loss (both). Boards cut the same way are shown once
- [x] What to buy, with quantities, prices and total (both). Now first
- [x] What didn't fit, and why (both)
- [x] Sheet drawings and cut list (both). Now with numbered steps
- [x] Why this plan was chosen, and all the totals (local)
- [x] Progress and Cancel (both, boards only). Now on sheets too
- [x] Copy as text (both)
- [x] Print in black and white or in colour (chosen in the preview; black and white fills nothing, to save ink)
- [x] New: a cut sheet laid out to use as few pages as it can, on Letter or A4. Ctrl+P prints it too. It has the logo, the key numbers on top, a black heading for each section, and boards grouped by kind
- [x] Print preview (local, sheets only). Now for boards too
- [x] Fraction chart (both)

### Projects and settings

- [x] Units: inches, feet, millimetres, centimetres, metres. Everything converts (both)
- [x] Price symbol (both)
- [x] Saves as you type, and comes back after closing (both)
- [x] Named projects: save, open, rename, delete (both)
- [x] New project (both)
- [x] Sample project (both)
- [x] Projects from the old version open, including the oldest format (both)
- [x] Import and export: not in either old version. Added, because saved projects can't follow a change of address otherwise

### Around the app

- [x] Install button (both). Tested with a simulated browser offer, not a real install
- [x] Works offline (both)
- [x] How it works, changelog, privacy, support and thank-you pages (both)
- [x] Send feedback by email (both)
- [x] Light, dark or match the device: new

## Not carried over

- Visit counting and the public counters. They need a database that was never set up.
- The tip links. They were placeholders that led nowhere. `site/support.html` has one line to fill in.
- The support pop-up. The Support page has the same content.

## Where the old and new versions differ on purpose

- Plans update as you type. The old version kept showing the old plan until you pressed Calculate.
- Fractions with a unit, such as `1/2in` in a millimetre project, are read correctly. The old version misread them. Everything typed in an inch project is read the same.
- Changing the blade width's unit converts it. The old version reset it to 0.
- Looking at a value without changing it never rounds it.
- Numbers over 1,000 stay valid. The old version added a comma and then rejected it.
