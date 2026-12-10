/* ===================== ONLINE PLAY (Firebase) =====================
   Shared by the Director app (APP_MODE 'gm') and the player app (APP_MODE 'play').
   Firestore layout (security rules in firestore.rules):
     og_tables/{tid}                 { gm, gmName, name, open, closed, code, json, at }   json = what players may see
     og_tables/{tid}/secret/main     { json, at }                    Director only: Weak Spots, Heat events, notes, NPCs, Fight, Chase
     og_tables/{tid}/board/main      { json, by, at }                shared notes players can edit: found Weak Spots, clues, Shots, Ride, Plan B
     og_tables/{tid}/heroes/{hid}    { owner, ownerName, name, json, at }   players edit their own; the Director edits all
     og_tables/{tid}/rolls/{rid}     { by, who, text, at }           shared roll log
     og_tables/{tid}/members/{uid}   { name, joined }
     og_codes/{CODE}                 { table, gm, name, at }          room code -> campaign; get only, never listed
     og_users/{uid}                  { tables: { tid: { role, name, at } } }   finds your campaigns on any device
   Secrets never go into a document players can read, so hiding them doesn't depend on the page's code. */
const OG_FB_VER = '10.12.2';
const NET_ROOT = APP_MODE === 'play' ? '../' : '';
const NET_CODE_AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const NET = { got: {}, status: 'off', err: '', user: null, app: null, auth: null, db: null, subs: {}, members: {}, seen: {}, heroOwner: {}, rollIds: {},
  loading: null, timer: null, pendingRender: false, pendingCode: '', authMode: 'in', msg: '', busy: false, warned: {} };

const netMe = () => (NET.user && NET.user.uid) || '';
const netLive = c => !!(c && c.net && !c.net.gone && NET.status === 'online' && c.net.uid === netMe() && NET.db);
const netIsGM = c => !!(c && c.net && c.net.role === 'gm');
function netRand(n, al) { const a = new Uint32Array(n); crypto.getRandomValues(a); return Array.from(a, x => al[x % al.length]).join(''); }
const netCodeNorm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const netCodeFmt = c => { c = netCodeNorm(c); return c.length === 6 ? c.slice(0, 3) + '-' + c.slice(3) : c; };
function netName() {
  if (S.netName) return S.netName;
  const u = NET.user; if (!u) return 'Player';
  return (u.displayName || (u.email || '').split('@')[0] || 'Player').slice(0, 40);
}
function netPlayReady() { const c = C(); return NET.status === 'online' && !S.ui.home && !!c && netLive(c); }
function netCamps() { return Object.values(S.campaigns).filter(c => c.net && !c.net.gone && c.net.uid === netMe()); }

/* ---------- what each document holds ---------- */
function netPub(c) {
  const m = c.mission, v = m.villain;
  return { name: c.name, oneHero: !!c.oneHero, mission: { title: m.title, showdown: m.showdown, heat: m.heat,
    villain: { name: v.name, tag: v.tag, strong: v.strong },
    supports: m.supports.map(s => Object.assign({}, s, { flaw: s.flawKnown ? s.flaw : '' })) } };
}
function netSecret(c) {
  const m = c.mission, v = m.villain;
  return { weak: v.weak, rightHand: v.rightHand, heatEvents: m.heatEvents, notes: m.notes, supports: m.supports, timeout: m.timeout,
    enemies: c.enemies, fight: c.fight, chase: c.chase };
}
function netBoard(c) { const m = c.mission; return { known: m.villain.known, contacts: m.contacts, shots: m.shots, ride: m.ride, planB: m.planB }; }
function applyPub(c, d) {
  const m = c.mission, v = m.villain, p = d.mission || {};
  c.name = d.name || c.name; c.oneHero = !!d.oneHero;
  m.title = p.title || ''; m.showdown = !!p.showdown; m.heat = p.heat || 0;
  if (p.villain) { v.name = p.villain.name || ''; v.tag = p.villain.tag || ''; v.strong = p.villain.strong || []; }
  if (!netIsGM(c)) m.supports = p.supports || [];   // the Director's own copy (with hidden Flaws) comes from the secret document
}
function applySecret(c, d) {
  const m = c.mission, v = m.villain;
  v.weak = d.weak || ''; v.rightHand = d.rightHand || ''; m.heatEvents = d.heatEvents || {}; m.notes = d.notes || '';
  m.supports = d.supports || []; m.timeout = d.timeout || null;
  c.enemies = d.enemies || []; c.fight = Object.assign(newCampaign().fight, d.fight || {}); c.chase = Object.assign(newChase(), d.chase || {});
}
function applyBoard(c, d) {
  const m = c.mission;
  m.villain.known = d.known || ''; m.contacts = d.contacts || []; m.shots = d.shots || [];
  m.ride = Object.assign(newCampaign().mission.ride, d.ride || {}); m.planB = Object.assign({ bullet: false, backup: false, bluff: false }, d.planB || {});
}

/* ---------- loading Firebase ---------- */
function netCfg() {
  const w = window.OG_FIREBASE; if (w && w.apiKey && w.projectId) return w;
  try { return JSON.parse(localStorage.getItem('og.fbcfg') || 'null'); } catch (e) { return null; }
}
function netParseCfg(text) {
  const out = {};
  ['apiKey', 'authDomain', 'projectId', 'appId', 'storageBucket', 'messagingSenderId'].forEach(k => {
    const m = String(text || '').match(new RegExp(k + '["\']?\\s*:\\s*["\']([^"\']+)["\']')); if (m) out[k] = m[1].trim();
  });
  if (out.projectId && !out.authDomain) out.authDomain = out.projectId + '.firebaseapp.com';
  return out.apiKey && out.projectId ? out : null;
}
function netScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.async = false; s.onload = () => res(); s.onerror = () => { s.remove(); rej(new Error(src)); }; document.head.appendChild(s); });
}
async function netLoadSdk() {
  if (window.firebase && firebase.firestore && firebase.auth) return;
  const files = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'];
  const bases = (/^https?:/.test(location.protocol) ? [NET_ROOT + 'vendor/'] : []).concat(['https://www.gstatic.com/firebasejs/' + OG_FB_VER + '/']);
  for (const b of bases) {
    try { for (const f of files) { if (f.includes('app-') && window.firebase) continue; await netScript(b + f); } if (window.firebase && firebase.firestore && firebase.auth) return; } catch (e) { /* next source */ }
  }
  throw new Error('sdk');
}

/* ---------- connecting and accounts ---------- */
function netFail(msg) { NET.status = 'error'; NET.err = msg; NET.loading = null; netRefresh(); return false; }
function netAuthMsg(e) {
  const c = (e && e.code) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'That email and password don\'t match an account.';
  if (c.includes('email-already-in-use')) return 'There\'s already an account with that email. Sign in instead.';
  if (c.includes('weak-password')) return 'Use a password of at least 6 characters.';
  if (c.includes('invalid-email') || c.includes('missing-email')) return 'That email address doesn\'t look right.';
  if (c.includes('missing-password')) return 'Type your password.';
  if (c.includes('too-many-requests')) return 'Too many tries. Wait a few minutes and try again.';
  if (c.includes('popup-blocked')) return 'Your browser blocked the Google window. Allow pop-ups for this site and try again.';
  if (c.includes('operation-not-allowed') || c.includes('admin-restricted')) return 'That sign-in method is turned off in Firebase (Authentication → Sign-in method).';
  if (c.includes('unauthorized-domain')) return 'This site isn\'t an authorized domain in Firebase (Authentication → Settings → Authorized domains).';
  if (c.includes('operation-not-supported')) return 'Google sign-in needs the hosted site, not a file opened from your computer. Use email and password, or open the web address.';
  if (c.includes('network')) return 'No connection to Firebase. Check your internet connection.';
  return (e && e.message) || 'Could not sign in.';
}
function netConnect() {
  if (NET.loading) return NET.loading;
  NET.loading = (async () => {
    if (window.OG_FIREBASE === undefined && /^https?:/.test(location.protocol)) { try { await netScript(NET_ROOT + 'firebase-config.js'); } catch (e) { } }
    const cfg = netCfg();
    if (!cfg) { NET.status = 'setup'; NET.loading = null; netRefresh(); return false; }
    NET.status = 'connecting'; NET.err = ''; netRefresh();
    try { await netLoadSdk(); } catch (e) { return netFail('Couldn\'t load the online service. Check your internet connection and try again.'); }
    try {
      // separate app names keep the Director's and a player's sign-in apart when both apps are open in one browser
      const name = APP_MODE === 'play' ? 'og-play' : 'og-director';
      NET.app = (firebase.apps || []).find(a => a.name === name) || firebase.initializeApp(cfg, name);
      NET.auth = NET.app.auth(); NET.db = NET.app.firestore();
      if (window.OG_EMULATOR) { NET.auth.useEmulator(OG_EMULATOR.auth); NET.db.settings({ host: OG_EMULATOR.host + ':' + OG_EMULATOR.port, ssl: false, experimentalForceLongPolling: true, experimentalAutoDetectLongPolling: false, merge: true }); }   // local testing only
    } catch (e) { return netFail('Those Firebase settings didn\'t work: ' + e.message); }
    return await new Promise(resolve => {
      let first = true; const done = v => { if (first) { first = false; resolve(v); } };
      NET.auth.onAuthStateChanged(async user => {
        if (user && user.isAnonymous) { try { await NET.auth.signOut(); } catch (e) { } return; }
        if (!user) { NET.user = null; NET.status = 'signedout'; netUnwatchAll(); if (APP_MODE === 'play') netWipeLocal(); done(true); render(); return; }
        NET.user = user; NET.status = 'online'; NET.err = '';
        try { await netOnUser(); } catch (e) { NET.err = netErrMsg(e); }
        done(true); render();
      });
    });
  })();
  return NET.loading;
}
function netErrMsg(e) {
  const c = (e && e.code) || '';
  if (c.includes('permission-denied')) return 'Firebase refused it. Did you publish the security rules?';
  if (c.includes('unavailable')) return 'Can\'t reach Firebase right now. Changes will sync when the connection is back.';
  return (e && e.message) || String(e);
}
function netWipeLocal() {   // the player app keeps nothing that isn't the signed-in account's
  S.campaigns = {}; S.active = null; S.netUid = ''; S.netName = ''; S.ui.home = true; S.ui.hero = null;
  NET.seen = {}; NET.members = {}; NET.heroOwner = {}; NET.rollIds = {};
  netEnsureActive(); try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { }
}
function netEnsureActive() {   // the player app always has a placeholder so C() works on the home screen
  if (APP_MODE !== 'play') return;
  if (!S.campaigns[S.active]) { const ids = Object.keys(S.campaigns); if (ids.length) S.active = ids[0]; else { const c = newCampaign('Not joined yet'); c.placeholder = true; S.campaigns[c.id] = c; S.active = c.id; } }
}
async function netOnUser() {
  const me = netMe();
  if (S.netUid && S.netUid !== me) {   // a different account signed in on this device
    netUnwatchAll();
    if (APP_MODE === 'play') netWipeLocal();
  }
  S.netUid = me;
  if (APP_MODE === 'play') Object.values(S.campaigns).forEach(c => { if (c.placeholder && Object.keys(S.campaigns).length > 1) delete S.campaigns[c.id]; });
  const snap = await NET.db.collection('og_users').doc(me).get();
  const tables = (snap.exists && snap.data().tables) || {};
  const want = APP_MODE === 'play' ? 'player' : 'gm';
  for (const [tid, T] of Object.entries(tables)) {
    if (!T || T.role !== want) continue;
    if (!Object.values(S.campaigns).some(c => c.net && c.net.tid === tid && c.net.uid === me)) {
      const c = newCampaign(T.name || 'Campaign'); c.net = { tid, role: want, uid: me };
      S.campaigns[c.id] = c;
    }
  }
  netCamps().forEach(netWatch);
  if (APP_MODE === 'play') { Object.values(S.campaigns).forEach(c => { if (c.placeholder && netCamps().length) delete S.campaigns[c.id]; }); netEnsureActive(); if (!netLive(C())) S.ui.home = true; }
  save();
  if (NET.pendingCode) { const code = NET.pendingCode; NET.pendingCode = ''; netJoin(code); }
}
async function netSignIn(kind) {
  if (NET.busy) return; NET.busy = true; NET.msg = ''; netRefresh();
  const em = ($('#net-email') || {}).value || '', pw = ($('#net-pw') || {}).value || '';
  try {
    if (kind === 'google') { const p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); await NET.auth.signInWithPopup(p); }
    else if (kind === 'up') { const r = await NET.auth.createUserWithEmailAndPassword(em.trim(), pw); const nm = (($('#net-name') || {}).value || '').trim(); if (nm) { S.netName = nm.slice(0, 40); try { await r.user.updateProfile({ displayName: S.netName }); } catch (e) { } } }
    else if (kind === 'reset') { await NET.auth.sendPasswordResetEmail(em.trim()); NET.msg = 'Check your email for a link to set a new password.'; }
    else await NET.auth.signInWithEmailAndPassword(em.trim(), pw);
  } catch (e) { if (!/popup-closed-by-user|cancelled-popup-request/.test(e.code || '')) NET.msg = netAuthMsg(e); }
  NET.busy = false; netRefresh();
}
function netAuthForm(intro) {
  const up = NET.authMode === 'up';
  return `${intro ? `<p class="small muted" style="margin:0 0 10px">${intro}</p>` : ''}
    <button class="btn" style="width:100%" data-act="net-google" ${NET.busy ? 'disabled' : ''}>Sign in with Google</button>
    <div class="hr"></div>
    ${up ? `<label class="f">Your name</label><input id="net-name" autocomplete="nickname" placeholder="What the table calls you">` : ''}
    <label class="f ${up ? 'mt' : ''}">Email</label><input id="net-email" type="email" autocomplete="email">
    <label class="f mt">Password</label><input id="net-pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}">
    <div class="row mt"><button class="btn pri" data-act="net-email-go" ${NET.busy ? 'disabled' : ''}>${up ? 'Create account' : 'Sign in'}</button>
      <button class="btn ghost sm" data-act="net-mode">${up ? 'I have an account' : 'Create an account'}</button>
      ${up ? '' : '<button class="btn ghost sm" data-act="net-reset">Forgot password</button>'}</div>
    ${NET.msg ? `<div class="banner mt">${esc(NET.msg)}</div>` : ''}`;
}

/* ---------- live sync ---------- */
function netBase(c) { return NET.db.collection('og_tables').doc(c.net.tid); }
function netUnwatch(tid) { Object.keys(NET.got).forEach(k => { if (k.startsWith(tid + '/')) delete NET.got[k]; }); (NET.subs[tid] || []).forEach(u => { try { u(); } catch (e) { } }); delete NET.subs[tid]; }
function netUnwatchAll() { Object.keys(NET.subs).forEach(netUnwatch); }
function netWatch(c) {
  const tid = c.net.tid; if (NET.subs[tid]) return;
  const base = netBase(c), gm = netIsGM(c), K = tid + '/';
  const subs = NET.subs[tid] = [];
  const one = (key, apply) => doc => {
    if (!NET.got[K + key]) { NET.got[K + key] = true; netAfterSave(); }   // only write a part once its current version has been read
    if (doc.metadata.hasPendingWrites || !doc.exists) return;
    const d = doc.data(); if (typeof d.json !== 'string' || d.json === NET.seen[K + key]) return;
    NET.seen[K + key] = d.json; try { apply(JSON.parse(d.json), d); } catch (e) { console.warn(e); } netChanged();
  };
  subs.push(base.onSnapshot(doc => {
    if (!doc.exists) { netGone(c, 'removed'); return; }
    const d = doc.data(); c.net.code = d.code; c.net.open = d.open !== false; c.net.gm = d.gm;
    if (d.closed && !gm) { netGone(c, 'closed'); return; }
    one('pub', x => applyPub(c, x))(doc); netChanged();
  }, e => netWatchErr(c, e)));
  subs.push(base.collection('board').doc('main').onSnapshot(one('board', x => applyBoard(c, x)), e => netWatchErr(c, e)));
  if (gm) subs.push(base.collection('secret').doc('main').onSnapshot(one('secret', x => applySecret(c, x)), e => netWatchErr(c, e)));
  subs.push(base.collection('members').onSnapshot(qs => {
    const m = {}; qs.forEach(d => m[d.id] = (d.data().name || 'Player')); NET.members[tid] = m;
    if (!gm && !m[netMe()]) { netGone(c, 'removed'); return; }
    netChanged();
  }, e => netWatchErr(c, e)));
  subs.push(base.collection('heroes').onSnapshot(qs => {
    const own = NET.heroOwner[tid] = NET.heroOwner[tid] || {};
    if (!NET.got[K + 'heroes']) { NET.got[K + 'heroes'] = true; netAfterSave(); }
    qs.docChanges().forEach(ch => {
      const id = ch.doc.id, d = ch.doc.data(), key = K + 'h/' + id;
      if (ch.type === 'removed') { delete own[id]; delete NET.seen[key]; c.heroes = c.heroes.filter(h => h.id !== id); if (S.ui.hero === id) S.ui.hero = null; return; }
      own[id] = d.owner;
      if (ch.doc.metadata.hasPendingWrites || d.json === NET.seen[key]) return;
      NET.seen[key] = d.json;
      let h; try { h = fixHero(JSON.parse(d.json)); } catch (e) { return; }
      h.id = id; h.owner = d.owner;
      const i = c.heroes.findIndex(x => x.id === id);
      if (i >= 0) c.heroes[i] = h; else c.heroes.push(h);
    });
    netChanged();
  }, e => netWatchErr(c, e)));
  subs.push(base.collection('rolls').orderBy('at', 'desc').limit(60).onSnapshot(qs => {
    const shared = []; const ids = NET.rollIds[tid] = [];
    qs.forEach(d => { const x = d.data(); ids.push(d.id); shared.push({ id: d.id, at: x.at, t: new Date(x.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), who: x.who, text: x.text }); });
    c.log = shared.concat(c.log.filter(e => e.priv)).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 60);
    netChanged();
  }, e => netWatchErr(c, e)));
}
function netWatchErr(c, e) {
  if ((e.code || '').includes('permission-denied') && !netIsGM(c)) { netGone(c, 'removed'); return; }
  if (!NET.warned[c.net.tid]) { NET.warned[c.net.tid] = 1; toast('Online sync stopped: ' + esc(netErrMsg(e)), 5000); }
}
function netGone(c, why) {
  if (!c.net || c.net.gone) return;
  netUnwatch(c.net.tid);
  if (APP_MODE === 'play') {
    const name = c.name; delete S.campaigns[c.id]; netEnsureActive(); if (!netLive(C())) S.ui.home = true;
    toast(why === 'closed' ? `The Director closed <b>${esc(name)}</b>.` : `You're no longer in <b>${esc(name)}</b>.`, 4500);
  } else { c.net.gone = true; toast(`<b>${esc(c.name)}</b> is no longer online.`, 4500); }
  save(); render();
}
let NET_CHG_T = null;
function netChanged() { clearTimeout(NET_CHG_T); NET_CHG_T = setTimeout(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { } netRefresh(); }, 30); }
function netEditing() { const a = document.activeElement; return !!a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && !!a.closest('#main, #drawer, #modal'); }
function netRefresh() { if (netEditing()) { NET.pendingRender = true; return; } render(); }
function netDeferRender() { NET.pendingRender = false; return false; }
document.addEventListener('focusout', () => { if (NET.pendingRender) setTimeout(() => { if (NET.pendingRender && !netEditing()) render(); }, 0); });

function netAfterSave() { clearTimeout(NET.timer); NET.timer = setTimeout(netScan, 250); }
function netPut(ref, key, obj, extra, merge) {
  const json = JSON.stringify(obj);
  if (NET.seen[key] === json) return null;
  NET.seen[key] = json;
  return ref.set(Object.assign({ json, at: Date.now() }, extra || {}), merge ? { merge: true } : undefined)
    .catch(e => { delete NET.seen[key]; netSyncErr(e); });
}
function netSyncErr(e) { if (!NET.warned.sync) { NET.warned.sync = 1; setTimeout(() => delete NET.warned.sync, 15000); toast('Couldn\'t save online: ' + esc(netErrMsg(e)), 5000); } }
function netScan() {
  const me = netMe();
  netCamps().forEach(c => {
    if (!netLive(c)) return;
    const base = netBase(c), tid = c.net.tid, K = tid + '/', gm = netIsGM(c);
    const own = NET.heroOwner[tid] = NET.heroOwner[tid] || {};
    let fixed = false;
    c.heroes.forEach((h, i) => {
      if (!h.owner) h.owner = me;
      const key = K + 'h/' + h.id;
      if (!gm && h.owner !== me) {   // someone else's Hero: put back any local change
        if (NET.seen[key] && JSON.stringify(h) !== NET.seen[key]) { c.heroes[i] = Object.assign(fixHero(JSON.parse(NET.seen[key])), { id: h.id, owner: own[h.id] }); fixed = true; }
        return;
      }
      own[h.id] = h.owner;
      netPut(base.collection('heroes').doc(h.id), key, h, { owner: h.owner, ownerName: netOwnerName(c, h.owner), name: String(h.name || '').slice(0, 80) });
    });
    if (NET.got[K + 'heroes']) Object.keys(own).forEach(id => {
      if (c.heroes.some(h => h.id === id)) return;
      if (gm || own[id] === me) { delete own[id]; delete NET.seen[K + 'h/' + id]; base.collection('heroes').doc(id).delete().catch(netSyncErr); }
    });
    if (NET.got[K + 'board']) netPut(base.collection('board').doc('main'), K + 'board', netBoard(c), { by: me });
    if (gm && NET.got[K + 'pub']) netPut(base, K + 'pub', netPub(c), { name: String(c.name || '').slice(0, 80) }, true);
    if (gm && NET.got[K + 'secret']) netPut(base.collection('secret').doc('main'), K + 'secret', netSecret(c));
    if (fixed) render();
  });
}
function netLog(c, e) {
  if (!netLive(c)) return;
  netBase(c).collection('rolls').doc(e.id).set({ by: netMe(), who: String(e.who || '').slice(0, 80), text: String(e.text || '').slice(0, 500), at: e.at }).catch(netSyncErr);
}
function netClearLog(c) {
  if (!netLive(c) || !netIsGM(c)) return;
  const b = NET.db.batch(); (NET.rollIds[c.net.tid] || []).forEach(id => b.delete(netBase(c).collection('rolls').doc(id))); b.commit().catch(netSyncErr);
}

/* ---------- Director: put a campaign online ---------- */
async function netNewCode(c, tid) {
  for (let i = 0; i < 4; i++) {
    const code = netRand(6, NET_CODE_AL);
    try { await NET.db.collection('og_codes').doc(code).set({ table: tid, gm: netMe(), name: String(c.name || '').slice(0, 80), at: Date.now() }); return code; }
    catch (e) { if (!(e.code || '').includes('permission-denied') || i === 3) throw e; }   // taken: try another
  }
}
async function netHost() {
  const c = C(), me = netMe(); if (c.net && !c.net.gone) return;
  NET.busy = true; netRefresh();
  try {
    const tid = netRand(20, 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    const ref = NET.db.collection('og_tables').doc(tid);
    await ref.set({ gm: me, gmName: netName(), name: String(c.name || '').slice(0, 80), open: true, closed: false, code: '', json: JSON.stringify(netPub(c)), at: Date.now() });
    await ref.collection('members').doc(me).set({ name: netName(), joined: Date.now() });
    const code = await netNewCode(c, tid);
    await ref.update({ code });
    await NET.db.collection('og_users').doc(me).set({ tables: { [tid]: { role: 'gm', name: String(c.name || '').slice(0, 80), at: Date.now() } } }, { merge: true });
    c.net = { tid, role: 'gm', uid: me, code, open: true, gm: me };
    c.log.forEach(e => { if (!e.priv) e.priv = true; });   // what was rolled before going online stays yours
    netWatch(c); save(); netScan();
    toast(`<b>${esc(c.name)}</b> is online. Room code <b>${netCodeFmt(code)}</b>.`, 5000);
  } catch (e) { toast('Couldn\'t put the campaign online: ' + esc(netErrMsg(e)), 6000); }
  NET.busy = false; render();
}
async function netCloseCampaign(c) {
  if (!netLive(c) || !netIsGM(c)) return;
  const tid = c.net.tid, code = c.net.code; netUnwatch(tid);
  try {
    await netBase(c).update({ closed: true, open: false });
    if (code) await NET.db.collection('og_codes').doc(code).delete();
    await NET.db.collection('og_users').doc(netMe()).update({ ['tables.' + tid]: firebase.firestore.FieldValue.delete() });
  } catch (e) { netSyncErr(e); }
}
const netOwnerName = (c, uid) => !uid ? '' : uid === (c.net && (c.net.gm || (netIsGM(c) && c.net.uid))) ? 'Director' : ((NET.members[c.net.tid] || {})[uid] || 'A player');

/* ---------- player: join with a room code ---------- */
async function netJoin(raw) {
  const code = netCodeNorm(raw); NET.msg = '';
  if (code.length !== 6) { NET.msg = 'Room codes have 6 letters and numbers, like ABC-123.'; netRefresh(); return; }
  NET.busy = true; netRefresh();
  try {
    const cd = await NET.db.collection('og_codes').doc(code).get();
    if (!cd.exists) { NET.msg = 'No campaign has that room code. Check it with your Director.'; return; }
    const d = cd.data(), me = netMe();
    const have = netCamps().find(c => c.net.tid === d.table);
    if (have) { S.active = have.id; S.ui.home = false; return; }
    try { await NET.db.collection('og_tables').doc(d.table).collection('members').doc(me).set({ name: netName(), joined: Date.now() }); }
    catch (e) { NET.msg = (e.code || '').includes('permission-denied') ? 'That campaign isn\'t taking new players right now. Ask your Director to turn joining on.' : netErrMsg(e); return; }
    await NET.db.collection('og_users').doc(me).set({ tables: { [d.table]: { role: 'player', name: d.name || 'Campaign', at: Date.now() } } }, { merge: true });
    Object.values(S.campaigns).forEach(c => { if (c.placeholder) delete S.campaigns[c.id]; });
    const c = newCampaign(d.name || 'Campaign'); c.net = { tid: d.table, role: 'player', uid: me, gm: d.gm };
    S.campaigns[c.id] = c; S.active = c.id; S.ui.home = false; S.ui.tab = 'heroes'; S.ui.hero = null;
    netWatch(c); save();
    toast(`You joined <b>${esc(c.name)}</b>. Tap <b>New Hero</b> to make your character.`, 5000);
  } catch (e) { NET.msg = netErrMsg(e); }
  finally { NET.busy = false; render(); }
}
async function netLeave(c) {
  const tid = c.net.tid, me = netMe(); netUnwatch(tid);
  try {
    await NET.db.collection('og_tables').doc(tid).collection('members').doc(me).delete();
    await NET.db.collection('og_users').doc(me).update({ ['tables.' + tid]: firebase.firestore.FieldValue.delete() });
  } catch (e) { /* already gone */ }
  delete S.campaigns[c.id]; netEnsureActive(); S.ui.home = true; save(); render();
}

/* ---------- Heroes: who plays each one ---------- */
function netCanEditHero(h) {
  const c = C(); if (APP_MODE !== 'play' || !c || !c.net) return true;
  return !h.owner || h.owner === netMe();
}
function netOwnerTag(h) { const c = C(); if (!c.net || !h.owner) return ''; return `<br><span class="tiny" style="color:var(--blue)">${esc(netOwnerName(c, h.owner))}</span>`; }
function netHeroSheet(h) {
  if (netCanEditHero(h)) return heroSheet(h);
  return `<div class="banner blue" style="margin-bottom:12px"><div class="row sp nw"><span>Played by <b>${esc(netOwnerName(C(), h.owner))}</b>. You can look, but only they and the Director can change it.</span><button class="btn sm ghost" data-act="hero-close">Close</button></div></div>
    <fieldset class="og-ro" disabled>${heroSheet(h)}</fieldset>`;
}
function netHeroMenu(h) {
  const c = C(); if (APP_MODE === 'play' || !netLive(c)) return '';
  const mem = NET.members[c.net.tid] || {};
  const opts = [[netMe(), 'Director (you)']].concat(Object.entries(mem).filter(([u]) => u !== netMe()).map(([u, n]) => [u, n]));
  if (h.owner && !opts.some(o => o[0] === h.owner)) opts.push([h.owner, 'A player who left']);
  return `<div class="field"><label class="f">Played by</label><select data-change="hero-owner" data-id="${h.id}">${opts.map(([u, n]) => `<option value="${u}" ${(h.owner || netMe()) === u ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
    <p class="tiny muted" style="margin:4px 0 0">The player you pick can edit this Hero from their phone.</p></div>`;
}
CHANGE['hero-owner'] = (v, ds) => { const h = heroById(ds.id); if (h) { h.owner = v; toast(`${esc(h.name || 'Hero')} now belongs to <b>${esc(netOwnerName(C(), v))}</b>`); } closeModal(); };

/* ---------- screens ---------- */
function netCampBadge(c) {
  if (!c || !c.net || c.net.gone) return '';
  const on = netLive(c);
  return ` <span class="og-dot ${on ? 'on' : ''}" title="${on ? 'Online: syncing' : 'Offline: changes sync when you reconnect'}"></span>${on && netIsGM(c) && c.net.code ? ` <span class="tiny muted">${netCodeFmt(c.net.code)}</span>` : ''}`;
}
function netStatusBlock(intro) {
  if (NET.status === 'off' || NET.status === 'connecting') return `<p class="small muted">Connecting…</p>`;
  if (NET.status === 'setup') return APP_MODE === 'play'
    ? `<p class="small">This site isn't connected to its online service yet. Ask your Director.</p>`
    : `<p class="small muted" style="margin:0 0 6px">Firebase isn't set up for this site yet. Paste your Firebase web app's <code>firebaseConfig</code> here (or put it in firebase-config.js):</p>
       <textarea id="net-cfg" style="min-height:90px" placeholder="apiKey: &quot;…&quot;, projectId: &quot;…&quot;, …"></textarea><div class="row mt"><button class="btn sm pri" data-act="net-cfg-save">Save</button></div>`;
  if (NET.status === 'error') return `<div class="banner red">${esc(NET.err)}</div><button class="btn sm" data-act="net-retry">Try again</button>`;
  if (NET.status === 'signedout') return netAuthForm(intro);
  return '';
}
function netGmPanel() {
  const c = C();
  let body;
  if (NET.status === 'off') body = `<p class="tiny muted" style="margin:0 0 8px">Put a campaign online and your players join from their phones with a room code. Your secrets stay on your side.</p><button class="btn sm" data-act="net-start">Set up online play</button>`;
  else if (NET.status !== 'online') body = netStatusBlock('Sign in to put campaigns online. Use the same account on every device you run games from.');
  else {
    const who = `<div class="mitem"><span class="small">Signed in as <b>${esc(netName())}</b></span><button class="btn xs ghost" data-act="net-signout">Sign out</button></div>`;
    if (!c.net || c.net.gone) body = who + `<button class="btn sm pri" data-act="net-host" ${NET.busy ? 'disabled' : ''}>Put “${esc(c.name)}” online</button>
      <p class="tiny muted" style="margin:6px 0 0">Players see the Mission, Heat, Villain's name and Strong Spots, revealed Flaws, the clue board, everyone's Heroes and the shared roll log. Weak Spots, Heat events, Right hand, hidden Flaws, Director Notes, Fight and Chase stay with you.</p>`;
    else if (c.net.uid !== netMe()) body = who + `<p class="small">This campaign is online under another account. Sign in with that account to sync it.</p>`;
    else {
      const mem = NET.members[c.net.tid] || {};
      const players = Object.entries(mem).filter(([u]) => u !== netMe());
      body = who + `<div class="og-code">${netCodeFmt(c.net.code || '')}</div>
        <div class="row"><button class="btn sm" data-act="net-copy-link">Copy player link</button><button class="btn sm ghost" data-act="net-newcode">New code</button></div>
        <div class="mitem mt"><span>Let new players join</span>${seg('@ui.netOpenDummy', String(c.net.open !== false), [['true', 'Yes'], ['false', 'No']], 'net-open')}</div>
        <label class="f mt">Players (${players.length})</label>
        ${players.length ? players.map(([u, n]) => `<div class="mitem"><span>${esc(n)}</span><button class="btn xs ghost" data-act="net-kick" data-uid="${u}">Remove</button></div>`).join('') : '<p class="tiny muted" style="margin:0">Nobody has joined yet. Send them the link or the code.</p>'}`;
    }
  }
  return `<h4>Online play</h4>${body}`;
}
function netHomeView() {
  const card = inner => `<div style="max-width:440px;margin:24px auto"><div class="card">${inner}</div></div>`;
  if (NET.status !== 'online') return card(`<h3>Welcome to the table</h3>${netStatusBlock('Sign in to join your Director\'s campaign. The same account works on any device.')}`);
  const camps = netCamps();
  return card(`<h3>Hi, ${esc(netName())}</h3>
    ${camps.length ? `<label class="f">Your campaigns</label><div class="camplist">${camps.map(c => `<button data-act="net-open-camp" data-id="${c.id}"><span>${esc(c.name)}</span><span class="tiny muted">${c.heroes.filter(h => h.owner === netMe()).map(h => esc(h.name || 'Hero')).join(', ') || 'no Hero yet'}</span></button>`).join('')}</div>` : ''}
    <label class="f ${camps.length ? 'mt' : ''}">Join a campaign</label>
    <div class="row nw"><input id="net-code" placeholder="Room code" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:2px;font-weight:800" value="${esc(netCodeFmt(NET.pendingCode))}"><button class="btn pri" data-act="net-join" ${NET.busy ? 'disabled' : ''}>Join</button></div>
    ${NET.msg ? `<div class="banner mt">${esc(NET.msg)}</div>` : ''}
    <p class="tiny muted" style="margin:10px 0 0">Your Director has the code. Signed in as ${esc((NET.user && NET.user.email) || netName())}.</p>`);
}
function netPlayDrawer() {
  const ready = netPlayReady(), c = C();
  return `<div class="row sp"><div class="brand">OUT<span>GUNNED</span></div><button class="iconbtn" data-act="menu">✕</button></div>
  ${NET.status === 'online' ? `<h4>Campaign</h4>
    ${ready ? `<p style="margin:0 0 8px"><b>${esc(c.name)}</b></p>` : ''}
    <div class="row"><button class="btn sm" data-act="net-home">${ready ? 'All campaigns / join' : 'Campaigns'}</button>${ready ? '<button class="btn sm warn" data-act="net-leave">Leave this campaign</button>' : ''}</div>
    <label class="f mt">Your name at the table</label><input value="${esc(netName())}" id="net-myname" maxlength="40">
    <div class="row mt"><button class="btn sm ghost" data-act="net-name-save">Save name</button><button class="btn sm ghost" data-act="net-signout">Sign out</button></div>` : ''}
  <h4>Display</h4>
  <div class="mitem"><span>Dice faces</span>${seg('@settings.dice', S.settings.dice, [['pips', 'Pips'], ['numbers', 'Numbers']])}</div>
  <div class="mitem"><span>Theme</span>${seg('@settings.theme', S.settings.theme, [['dark', 'Dark'], ['light', 'Light']])}</div>
  <div class="mitem"><span>Text size</span>${seg('@settings.size', S.settings.size, [['normal', 'Normal'], ['large', 'Large']])}</div>
  <div class="mitem"><span>Dice animation</span>${seg('@settings.anim', String(S.settings.anim), [['true', 'On'], ['false', 'Off']], 'setbool')}</div>
  ${ready ? `<h4>Data</h4><p class="tiny muted" style="margin:0 0 8px">Your Hero saves online. You can also bring in a Hero file you exported earlier.</p><div class="row"><button class="btn sm" data-act="import">Import a Hero file</button></div>` : ''}
  <h4>About</h4>
  <p class="tiny muted">Unofficial fan-made companion for <b>Outgunned</b> by Two Little Mice. Rules text is summarized; check the core rulebook for the full rules. v${APP_VERSION}</p>`;
}

/* ---------- actions ---------- */
Object.assign(ACT, {
  'net-start': () => { netConnect(); return false; },
  'net-retry': () => { NET.loading = null; netConnect(); return false; },
  'net-google': () => { netSignIn('google'); return false; },
  'net-email-go': () => { netSignIn(NET.authMode === 'up' ? 'up' : 'in'); return false; },
  'net-reset': () => { netSignIn('reset'); return false; },
  'net-mode': () => { NET.authMode = NET.authMode === 'up' ? 'in' : 'up'; NET.msg = ''; },
  'net-signout': () => { NET.auth && NET.auth.signOut(); closeDrawer(); return false; },
  'net-cfg-save': () => { const cfg = netParseCfg(($('#net-cfg') || {}).value); if (!cfg) { toast('That doesn\'t look like a firebaseConfig. It needs apiKey and projectId.'); return false; } localStorage.setItem('og.fbcfg', JSON.stringify(cfg)); NET.loading = null; netConnect(); return false; },
  'net-host': () => { netHost(); return false; },
  'net-copy-link': () => {
    const c = C(); const root = /^https?:/.test(location.protocol) ? location.origin + location.pathname.replace(/[^/]*$/, '') : 'https://nixxengs.github.io/outgunned-companion/';
    const link = root + 'play/#code=' + netCodeNorm(c.net.code);
    (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast('Player link copied')).catch(() => infoPop('Player link', `<p style="word-break:break-all">${esc(link)}</p>`));
    return false;
  },
  'net-newcode': () => {
    const c = C(); const old = c.net.code;
    netNewCode(c, c.net.tid).then(code => netBase(c).update({ code }).then(() => { c.net.code = code; if (old) NET.db.collection('og_codes').doc(old).delete().catch(() => { }); toast(`New room code <b>${netCodeFmt(code)}</b>. The old one stopped working.`); render(); })).catch(netSyncErr);
    return false;
  },
  'net-open': d => { const c = C(); const open = d.val === 'true'; c.net.open = open; netBase(c).update({ open }).catch(netSyncErr); },
  'net-kick': d => {
    const c = C(); const n = (NET.members[c.net.tid] || {})[d.uid] || 'This player';
    confirmBox('Remove player?', `<b>${esc(n)}</b> loses access to this campaign. Their Heroes stay, and you can hand them to someone else.`, 'Remove', () => { netBase(c).collection('members').doc(d.uid).delete().catch(netSyncErr); });
    return false;
  },
  'net-join': () => { netJoin(($('#net-code') || {}).value); return false; },
  'net-open-camp': d => { S.active = d.id; S.ui.home = false; S.ui.hero = null; closeDrawer(); },
  'net-home': () => { S.ui.home = true; NET.msg = ''; closeDrawer(); },
  'net-leave': () => { const c = C(); confirmBox('Leave campaign?', `You'll stop seeing <b>${esc(c.name)}</b>. Your Hero stays with the Director. You can join again with the room code.`, 'Leave', () => netLeave(c)); return false; },
  'net-name-save': () => {
    const v = (($('#net-myname') || {}).value || '').trim().slice(0, 40); if (!v) return false;
    S.netName = v; netCamps().forEach(c => { if (netLive(c)) netBase(c).collection('members').doc(netMe()).set({ name: v }, { merge: true }).catch(netSyncErr); });
    toast('Name saved');
  },
  'heat-reveal': d => { const ev = M().heatEvents[d.lv]; if (!ev) return false; logRoll(`Heat ${d.lv}`, ev); toast('Shown on the players\' roll log'); },
});

function netBoot() {
  const st = document.createElement('style');
  st.textContent = `.og-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--dim);vertical-align:middle;margin-left:4px}.og-dot.on{background:var(--green)}
  .og-code{font-family:var(--disp);font-size:34px;letter-spacing:4px;text-align:center;padding:8px;margin:4px 0 8px;background:var(--s2);border:1px solid var(--line);border-radius:10px}
  fieldset.og-ro{border:0;padding:0;margin:0;min-width:0}fieldset.og-ro .backbtn,fieldset.og-ro [data-act="hero-more"]{display:none}`;
  document.head.appendChild(st);
  const m = /[#&]code=([A-Za-z0-9-]+)/.exec(location.hash || ''); if (m) { NET.pendingCode = netCodeNorm(m[1]); history.replaceState(null, '', location.pathname + location.search); }
  if (APP_MODE === 'play') {
    Object.values(S.campaigns).forEach(c => { if (!c.net) delete S.campaigns[c.id]; });
    S.settings.view = 'player'; S.ui.home = S.ui.home !== false ? true : false; netEnsureActive();
    render(); netConnect();
  } else if (Object.values(S.campaigns).some(c => c.net && !c.net.gone) || S.netUid) netConnect();
}
