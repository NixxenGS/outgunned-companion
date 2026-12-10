# Outgunned Companion (online)

An unofficial fan-made companion for **Outgunned** by Two Little Mice, in two apps built from one source:
- **Director app** (`index.html`): everything the offline app does, plus **Online play** in the ☰ menu.
- **Player app** (`play/index.html`): sign in, join with a room code, make and play your own Hero, roll on the shared log, and see the parts of the Mission board the Director shares.

Secrets live in a Firestore document only the Director's account can read (`firestore.rules`), so hiding them doesn't depend on the page's code. See [SETUP.md](SETUP.md).
