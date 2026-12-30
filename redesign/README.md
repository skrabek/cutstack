# CutStack redesign

A new version of CutStack built on GitHub's Primer design system. The files in `site/` are the whole app. They work from any folder, offline, with nothing loaded from elsewhere.

## Open it

From the CutStack folder, with Node installed:

    node redesign/server.js

Then open http://127.0.0.1:4190/cutstack/

## What is here

| | |
|---|---|
| `site/` | The app. Plain HTML, CSS and JavaScript, ready to copy to a web server. |
| `FEATURES.md` | Every feature of the old app, and proof it works here. |
| `server.js` | Serves `site/` on this computer only. |
| `stamp.mjs` | Run after any change in `site/`. It updates the file list and version in `sw.js`, so offline copies update. `--check` only checks. |
| `tests/logic.test.cjs` | Compares the new code with the old app's code. `node --test redesign/tests/logic.test.cjs` |
| `tests/browser.cjs` | Tries every feature in Chrome. It needs `playwright-core`; see the top of the file. |

There is no build step. Primer's own token files, icons and font are copied into `site/`, unchanged and with their licences. `@primer/css` is no longer being developed, and Primer's React components would need a build, so the components here are written in plain CSS from Primer's published values.

`optimizer-worker.js` and `flat-stock-worker.js` are exact copies of the ones in the main folder.

## Bringing over old projects

Browsers keep saved projects separately for each address. Projects saved at the old address don't appear at a new one by themselves.

The old page at skrabek.com/cutstack has been removed, but its projects are still in the browser they were made in. In that browser open https://skrabek.com, open the console (F12) and paste this. It saves a file with every project.

    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith("cutlist-pwa"))))]));
    a.download = "cutstack-projects.json"; a.click();

In the new version, open the menu at the top right, choose Import a file, and pick that file.

This reads only the browser it is run in.

## Left out on purpose

- **Visit counting** (`site-metrics.js`, `metrics/`). It needs a database that was never set up.
- **Tip links.** The old ones were placeholders. Add real Stripe links in the `TIPS` line in `site/support.html`.

## Publishing it

Live at https://projects.skrabek.com/cutstack/ since 30 December 2026, as part of the `projects-site` project. That site's build takes `redesign/site/`, stops if there are changes that aren't committed here, adds the shared bar, and runs `stamp.mjs --built` on its own copy so offline copies update. So: change `site/`, run `stamp.mjs`, commit, then build and deploy there.

The pages already name `https://projects.skrabek.com/cutstack/` as their address.
