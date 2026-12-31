# RosterX Web UI v2 — Vendored Dependencies

All third-party libraries for `/v2/` are vendored locally with pinned versions. Zero external CDNs are used at runtime and no Node build step is required on Render.

| Library | Version | Files | License | Source |
| :--- | :--- | :--- | :--- | :--- |
| **Chart.js** | `4.4.8` | `chartjs/chart.umd.min.js` | MIT (`chartjs/LICENSE.md`) | https://www.npmjs.com/package/chart.js |
| **Motion** | `12.4.7` | `motion/motion.min.js` | MIT (`motion/LICENSE.md`) | https://www.npmjs.com/package/motion |
| **Inter** (`@fontsource/inter`) | `5.1.1` | `inter/inter.css`, `inter/inter-latin-{400,500,600,700}.woff2` (Latin subset only) | OFL-1.1 (`inter/LICENSE`) | https://www.npmjs.com/package/@fontsource/inter |
| **Phosphor Icons** (`@phosphor-icons/web`) | `2.1.1` | `phosphor/regular/{style.css,Phosphor.woff2}`, `phosphor/fill/{style.css,Phosphor-Fill.woff2}` | MIT (`phosphor/LICENSE`) | https://www.npmjs.com/package/@phosphor-icons/web |
| **ExcelJS** | vendored copy | `exceljs/exceljs.min.js` | MIT (copied from `web/js/vendor/exceljs.min.js`) | https://github.com/exceljs/exceljs |
| **xlsx-style** | vendored copy | `xlsx/xlsx-style.bundle.js` | Apache-2.0 (copied from `web/js/vendor/xlsx-style.bundle.js`) | https://github.com/protobi/js-xlsx |

## Service Worker Precache
Every UI asset above (plus optional Excel export bundles on demand) is listed in `web/v2/sw.js` `STATIC_ASSETS` so the installed Mobile PWA renders offline with zero CDN fetches.

## Notes
- Phosphor CSS files were trimmed to reference only `.woff2` so browsers never attempt to download removed `.woff`/`.ttf`/`.svg` fallbacks.
- Inter font files include only the Latin unicode range for weights `400`, `500`, `600`, and `700`.
