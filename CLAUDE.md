# Outgunned Companion (GitHub Pages site + source)

Built for NixxenGM (Director of a biweekly Outgunned prison-escape campaign). Single-file vanilla JS apps, no build tools beyond `dev/build.py`.

## Layout
- `index.html` (Director, APP_MODE 'gm') and `play/index.html` (player, APP_MODE 'play') are **generated**. Never edit by hand.
- `dev/src/original.html` is NixxenGM's offline app as uploaded (Dec 10, 2026). `dev/tools/patch_original.py` turns it into `dev/src/app.html` with exact, asserted replacements (hooks for the online layer, plus a few fixes). Edit `app.html` directly from now on, or re-run the patcher only on a fresh upload.
- `dev/src/online.js` is the online layer (Firebase compat SDK 10.12.2 from `vendor/`, gstatic fallback).
- `firestore.rules` must be pasted into the Firebase console by hand. `firebase-config.js` holds the project settings.

## Build and test
```
cd dev && python build.py
cd test && npm install
node smoke.mjs        # Director app offline, every tab
npm run rules         # 57 security-rule checks on the Firestore emulator (needs Java)
npm run e2e           # Director + players in jsdom against the Auth and Firestore emulators
```

## Online model (see the header of online.js)
- `og_tables/{tid}`: what players may see (`json` = netPub). `secret/main`: Director only (netSecret). `board/main`: players may edit (netBoard). `heroes/{id}` with `owner`. `rolls/{id}` shared log. `members/{uid}`.
- `og_codes/{CODE}` room codes (get-only). `og_users/{uid}` lists an account's campaigns for other devices.
- Each part syncs as a JSON string; `NET.seen[key]` suppresses echoes; a part is written only after its first snapshot (`NET.got`) so a fresh device never overwrites live data with blanks.
- Log entries carry `priv` on the Director's device when they must not be shared (secret rolls, enemy/Weak Spot/Reaction tables).
- Player app: Heroes owned by others render inside `<fieldset disabled>`; local changes to them are reverted on the next sync scan.
