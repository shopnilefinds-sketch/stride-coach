# Stride Coach — personal adaptive 5K + strength PWA

Static files only (no backend, no paid services). Data stays in the browser (localStorage) with JSON export/import.

## Install on iPhone as a true offline app
1. Host these files on any free static host with HTTPS (GitHub Pages, Netlify Drop, Cloudflare Pages).
   Netlify Drop: drag this folder onto https://app.netlify.com/drop — done in ~1 minute.
2. Open the URL in Safari → Share → Add to Home Screen.
3. The service worker (sw.js) caches the app so workouts can be logged offline.

## Files
- index.html — shell + styles · app.js — UI, storage, sync, timers · engine.js — deterministic training rules
- sw.js / manifest.webmanifest / icon-*.png — PWA install + offline
- test/engine.test.js (node), test/ui_test.py (Playwright journeys)

## Future
Cloud sync and optional AI coaching can attach to the storage layer (save()/initCloud in app.js) and the coach engine (coachReply in engine.js).
