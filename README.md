# GoSeek Offline Maps

A Windows map app for the United States that works with no internet. Maps, search, pins, routes and photos all live on the user's own computer.

Published by JTG Ventures.

## What is in this repository

| Folder | What it holds |
|---|---|
| `app/` | The desktop app (Electron). `main/` is the app core, `renderer/` is the map window, `assets/` holds the starter map, terrain, fonts and search index, `tools/` holds build scripts. |
| `site/` | The website. Plain HTML and CSS, ready for Vercel. The pages are written by `tools/build-site.py`. |
| `tools/` | `build-site.py` builds the website pages so they share one header and footer. |

## Run the app from source

```
cd app
npm install
npm start
```

## Build the Windows version

```
cd app
node tools/package-win.mjs
```

This writes `release/GoSeek-Offline-Maps-<version>-win-x64.zip`. `node tools/build-installer.mjs` then makes the Windows installer (needs NSIS). The build is not code signed yet, so Windows shows a warning the first time.

## Deploy the website

Import this repository in Vercel. `vercel.json` already points Vercel at the `site` folder; no build step is needed. To change the wording of a page, edit `tools/build-site.py` and run `python3 tools/build-site.py`. The release notes on the What's new page are in `tools/site-changelog.html`.

Pages: Home (every feature), GPS receiver (the shop page), Checkout, Security and reliability, What's new and Download.

`site/config.js` holds the settings that change without a rebuild:

| Setting | What it does |
|---|---|
| `windowsDownloadUrl`, `version` | The installer the download buttons point to. |
| `receiverForSale` | `true` when the GPS receiver can be bought. Until then the shop page says "Coming soon" and checkout cannot take payment. |
| `receiverPrice` | Price of one receiver in US dollars, for example `'49.00'`. |
| `receiverCheckoutUrl` | Link to a hosted payment page (for example a Stripe Payment Link or a Shopify checkout link). The site never collects card details itself. |
| `receiverNote` | Optional line under the Add to cart button. |

The receiver pictures in `site/img/receiver-*.webp` are design previews. Replace them with product photos of the same names when the hardware exists.

## How privacy is enforced

- The map window loads only files that ship with the app (the `om://` scheme). Every other request is cancelled, and the browser engine is told that no internet host exists. See `app/main/main.js`.
- The only code that opens a connection is the map downloader in `app/main/packs.js` and `app/main/extract.js`, and only after the user presses a download button.
- ZIP code areas for the whole country ship inside the app (`app/assets/zip-areas.bin`, read by `app/main/zipareas.js`). The file is made on the build machine by `node tools/build-zip-areas.mjs` and is not kept in this repository.
- A map update is the same download as a first download. The new file is saved beside the old one and swapped in at the next start (`applyUpdates` in `app/main/packs.js`).
- The app never listens for connections.
- Find my location is off until the user sets a password. It runs only while turned on, turns itself off, and the position is never written to disk. A USB GPS receiver is only read from, never written to. See `app/main/location.js`.
- The installed program has the engine's script-runner and debugging switches turned off (`app/tools/package-win.mjs`).

## Rebuilding the bundled data

- Starter map: `python3 tools/build_overview.py NE_DIR assets/overview.pmtiles` (Natural Earth GeoJSON, needs tippecanoe).
- Terrain: `python3 tools/build_relief.py NE2_50M_LC_SR.tif assets/relief.pmtiles`.
- Download shapes: `python3 tools/build_regions.py NE_DIR assets/regions.json`.
- Search index: `node tools/build_search.mjs NE_DIR assets/search-base.db`.
- Icon: `node tools/build-icon.mjs`.

## Credits

Map data © OpenStreetMap contributors (ODbL). Detailed tiles and base style rules from the Protomaps basemap project. Starter map and terrain made with Natural Earth. Place names from GeoNames (CC BY 4.0), the US Cities Database and public ZIP code data. Built with MapLibre GL, PMTiles, Electron and SQLite. Icons by Lucide. Typefaces: Atkinson Hyperlegible Next and Noto Sans.
