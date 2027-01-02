# RosterX v2.23.1 · Build 283

## Highlights
- **Clean Root URL (`/`)**: Updated admin redirects and links in `web/login.html` and `web/js/userPortal.js` to route to `/` (and `/#diagnostics`) instead of `/index.html`, and added a `history.replaceState` normalization in `web/index.html` so direct visits to `/index.html` cleanly display `https://rosterx.online/` while preserving query parameters and URL hashes.
