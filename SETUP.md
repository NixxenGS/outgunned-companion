# Setup

Two free services: **GitHub Pages** serves the two apps, and **Firebase** (free Spark plan, no billing account) handles sign-in and live sync.

## 1. GitHub
1. Create a **public** repository named `outgunned-companion` (GitHub Pages is free only for public repos).
2. Upload everything in this folder to it, keeping the folders (`play/`, `vendor/`, `dev/`).
3. **Settings → Pages:** Source **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.

A minute later:
- Director app: `https://nixxengs.github.io/outgunned-companion/`
- Player app: `https://nixxengs.github.io/outgunned-companion/play/`

## 2. Firebase
1. Create a project at https://console.firebase.google.com (any name, e.g. *outgunned-companion*). Google Analytics isn't needed.
2. **Authentication → Get started → Sign-in method:** enable **Google** and **Email/Password** (leave "Email link" off).
3. **Authentication → Settings → Authorized domains → Add domain:** `nixxengs.github.io`
4. **Firestore Database → Create database:** production mode, a location near your group.
5. **Firestore Database → Rules:** replace everything with the contents of [`firestore.rules`](firestore.rules), then press **Publish**. Do this again whenever that file changes. *These rules are what keep your secrets from players.*
6. **Project settings (gear) → General → Your apps → Web (`</>`):** register an app (no Hosting needed), copy its `firebaseConfig` values into [`firebase-config.js`](firebase-config.js) and commit.

## 3. Run a session
1. Open the Director app, open **☰ → Online play → Set up online play**, and sign in.
2. Pick your campaign and press **Put "…" online**. You get a room code and a **Copy player link** button.
3. Players open the link (or the player app and type the code), sign in with Google or email, and make their Hero with **New Hero**.

## What players can see
| Players see | Only the Director sees |
| - | - |
| Mission title, Showdown, Heat number | What your Heat events at each level say (until you press **Show the players**) |
| Villain's name, who they are, Strong Spots | Weak Spots, Right hand |
| "Weak Spots we've found", Contacts & Clues, Shots, Heroes' Ride, Plan B (players can edit these) | Director Notes |
| Supporting Characters, and a Flaw once you set it to *players know* | Hidden Flaws |
| Everyone's Heroes (they edit only their own) | Fight tab, Chase tab, Enemies |
| Shared roll log | 🔒 Secret rolls, enemy and Weak Spot table rolls |

## Free plan limits
50,000 reads and 20,000 writes a day, 1 GiB stored. A group of five for an evening uses a small fraction.

## Troubleshooting
| You see | Fix |
| - | - |
| "That sign-in method is turned off" | Step 2.2 |
| "This site isn't an authorized domain" | Step 2.3 |
| "Firebase refused it. Did you publish the security rules?" | Step 2.5, press **Publish** |
| Player app says the site isn't connected | Step 2.6 (`firebase-config.js` still says `null`) |
| "No campaign has that room code" | Check the code. **New code** makes the old one stop working. |
| "That campaign isn't taking new players" | Director: **Let new players join → Yes** |
