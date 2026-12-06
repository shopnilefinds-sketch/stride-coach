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

## Coach (v2)
Rule-based, offline. Understands plain requests and changes, e.g. “I want to run today”, “I'd rather bike”,
“my call was cancelled, I'm off”, “I'm off tomorrow”, “I ran 25 minutes yesterday”, “can't get to the gym”,
“hip is sore 3/10”, “am I on track for the 5K?”. Nothing changes until you tap Apply. Hip caution and in-hospital
call days always override a requested run.

## Logging (v2)
“✓ Did it all as planned — finish” marks everything done in one tap; “✓ All sets” per exercise.
Post-call days default to light work but show “Run instead”. In the last 10 days (and on Jan 31) the app offers a
5K run/walk at your current stage. Progress shows a best-case 5K outlook.

## Future
Cloud sync and optional AI coaching can attach to the storage layer (save()/initCloud in app.js) and the coach engine (coachReply in engine.js).
