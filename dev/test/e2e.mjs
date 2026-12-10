// End-to-end: real built apps in jsdom, real Firebase SDK (vendor/), Firestore + Auth emulators with the real rules.
import { JSDOM, ResourceLoader, VirtualConsole } from 'jsdom';
import http from 'http'; import fs from 'fs'; import path from 'path'; import util from 'util';
const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''); const PORT = 8123;
const CFG = `window.OG_FIREBASE = { apiKey: 'demo-key', authDomain: 'demo-og.firebaseapp.com', projectId: 'demo-og', appId: 'demo' };
window.OG_EMULATOR = { auth: 'http://127.0.0.1:9099', host: '127.0.0.1', port: 8080 };`;
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0].split('#')[0]);
  if (u.endsWith('/firebase-config.js')) { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end(CFG); }
  let f = path.join(ROOT, u); if (f.endsWith('/')) f += 'index.html';
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); fs.createReadStream(f).pipe(r);
}).listen(PORT, '127.0.0.1');
// load the real security rules into the emulator, so every check below runs against them
{ const rr = await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-og:securityRules', { method: 'PUT', body: JSON.stringify({ rules: { files: [{ content: fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8') }] } }) });
  if (!rr.ok) { console.log('could not load rules', rr.status, await rr.text()); process.exit(1); } }
class Loader extends ResourceLoader { fetch(url, o) { return url.startsWith(`http://127.0.0.1:${PORT}/`) ? super.fetch(url, o) : null; } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, passes = 0;
const check = (name, cond, extra = '') => { if (cond) { passes++; console.log('  ok  ', name); } else { fails++; console.log('  FAIL', name, extra); } };
async function until(name, fn, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) { } await sleep(150); } check('timed out: ' + name, false); return false; }
async function open(pathname, label) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Could not load (link|img)|Not implemented: (window.scrollTo|HTMLCanvas)/.test(e.message)) console.log(`[${label} jsdomError]`, e.message.slice(0, 200)); });
  vc.on('error', (...a) => console.log(`[${label} error]`, ...a.map(x => String(x).slice(0, 200))));
  const dom = await JSDOM.fromURL(`http://127.0.0.1:${PORT}${pathname}`, { runScripts: 'dangerously', resources: new Loader(), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = fetch; w.Headers = Headers; w.Request = Request; w.Response = Response; w.TextEncoder = util.TextEncoder; w.TextDecoder = util.TextDecoder; w.scrollTo = () => { }; } });
  const w = dom.window; w.$e = s => w.eval(s);
  return w;
}
const ev = (w, s) => w.eval(s);
const SECRETS = ['His daughter is his weakness', 'Guards become aware of the breakout', 'Guards call reinforcements', 'DIRECTOR-ONLY-NOTE', 'Hothead with outside connections', 'Warden Pike', 'Riot Squad Alpha'];
const leaks = (txt) => SECRETS.filter(s => txt.includes(s));

console.log('Director sets up the campaign');
const D = await open('/', 'director');
ev(D, `(() => { const c = C(); c.name = 'Prison Break'; const m = c.mission;
  m.title = 'Escape Blackwater Penitentiary'; m.heat = 3;
  Object.assign(m.villain, { name: 'Keith Dotson', tag: 'Warden-owning billionaire', strong: ['Untouchable', 'Unlimited funding'], weak: 'His daughter is his weakness', rightHand: 'Warden Pike' });
  m.heatEvents = { 6: 'Guards become aware of the breakout', 9: 'Guards call reinforcements', 12: 'Players make a run for it' };
  m.notes = 'DIRECTOR-ONLY-NOTE: the tunnel is flooded';
  m.supports = [{ id: 'ruzo', name: 'Ruzo', help: 'Outside connections', flaw: 'Hothead with outside connections', flawKnown: false, attrs: { brawn: 4, nerves: 3, smooth: 3, focus: 3, crime: 5 }, grit: 0 },
                { id: 'jesse', name: 'Jesse', help: 'Excellent driver', flaw: 'Hates Ruzo', flawKnown: true, attrs: { brawn: 3, nerves: 4, smooth: 3, focus: 4, crime: 3 }, grit: 0 }];
  c.enemies = [{ id: 'e1', name: 'Riot Squad Alpha', type: 'goon' }];
  logRoll('Old', 'rolled before going online'); save(); })()`);
ev(D, `ACT['net-start']()`);
await until('director app connects', () => ev(D, `NET.status`) === 'signedout');
await ev(D, `NET.auth.createUserWithEmailAndPassword('director@test.dev', 'secret123')`);
await until('director online', () => ev(D, `NET.status`) === 'online');
ev(D, `netHost()`);
await until('campaign hosted with a room code', () => ev(D, `!!(C().net && C().net.code)`));
const code = ev(D, `C().net.code`); const tid = ev(D, `C().net.tid`);
await until('director pushed secret doc', () => ev(D, `!!NET.seen['${tid}/secret']`));
check('drawer shows room code', D.document.querySelector('#drawer').textContent.includes(ev(D, `netCodeFmt(C().net.code)`)));

console.log('Player joins from the link');
const P = await open('/play/#code=' + code, 'player');
await until('player app shows sign-in', () => ev(P, `NET.status`) === 'signedout');
check('sign-in screen shown, no tabs', P.document.querySelector('#tabs').children.length === 0 && P.document.body.textContent.includes('Sign in with Google'));
await ev(P, `NET.auth.createUserWithEmailAndPassword('slick@test.dev', 'secret123')`);
await until('player joined and campaign open', () => ev(P, `netPlayReady() && C().name === 'Prison Break'`));
await until('player received mission', () => ev(P, `C().mission.villain.name === 'Keith Dotson' && C().mission.heat === 3`));
check('player sees Strong Spots', ev(P, `C().mission.villain.strong.join()`) === 'Untouchable,Unlimited funding');
check('player sees revealed Flaw (Jesse)', ev(P, `C().mission.supports.find(s => s.id === 'jesse').flaw`) === 'Hates Ruzo');
check('player does NOT get hidden Flaw (Ruzo)', ev(P, `C().mission.supports.find(s => s.id === 'ruzo').flaw`) === '');
check('player has no Fight or Chase tab', !P.document.querySelector('[data-tab="fight"]') && !P.document.querySelector('[data-tab="chase"]'));
check('old pre-online roll stayed private', !ev(P, `JSON.stringify(C().log)`).includes('rolled before going online'));
ev(P, `S.ui.tab = 'mission'; render();`);
check('Mission tab shows villain', P.document.querySelector('#main').textContent.includes('Keith Dotson'));

console.log('Player makes a Hero and rolls');
ev(P, `(() => { const h = newHero(); h.name = 'Slick Vance'; C().heroes.push(h); save(); })()`);
await until('director sees player Hero', () => ev(D, `C().heroes.some(h => h.name === 'Slick Vance')`));
check('Hero belongs to the player', ev(D, `C().heroes.find(h => h.name === 'Slick Vance').owner`) === ev(P, `netMe()`));
ev(P, `(() => { const r = RC(); r.heroId = C().heroes[0].id; startRoll(); save(); })()`);
await until('director sees player roll', () => ev(D, `C().log.some(e => String(e.who).includes('Slick Vance'))`));
ev(D, `(() => { RC().heroId = null; RC().secret = true; startRoll(); ROLL.label; save(); })()`);
const secretLabel = ev(D, `C().log[0].who + '|' + C().log[0].text`);
check('director secret roll marked private', ev(D, `C().log[0].priv === true`));
ev(D, `(() => { RC().secret = false; logRoll('Director', 'open roll 4d'); save(); })()`);
await until('player sees open director roll', () => ev(P, `C().log.some(e => e.text === 'open roll 4d')`));
check('player does NOT see secret roll', !ev(P, `C().log.some(e => (e.who + '|' + e.text) === ${JSON.stringify(secretLabel)})`));

console.log('Shared board and Heat');
ev(P, `C().mission.villain.known = 'He visits his daughter on Sundays'; C().mission.contacts.push({ name: 'Laundry guy', what: 'has keys', where: 'Block C' }); save();`);
await until('director sees player clue', () => ev(D, `C().mission.villain.known === 'He visits his daughter on Sundays' && C().mission.contacts.length === 1`));
check('director weak spot untouched by board sync', ev(D, `C().mission.villain.weak`) === 'His daughter is his weakness');
ev(D, `(() => { const m = C().mission; const b = m.heat; m.heat = 6; heatCrossed(b, 6); save(); })()`);
check('heat modal offers Show the players', D.document.querySelector('[data-act="heat-reveal"]') !== null);
await until('player sees Heat 6', () => ev(P, `C().mission.heat === 6`));
check('player has not seen Heat 6 event yet', !ev(P, `JSON.stringify(S)`).includes('Guards become aware'));
ev(D, `ACT['heat-reveal']({ lv: '6' }); save(); closeModal();`);
await until('player sees revealed Heat event', () => ev(P, `C().log.some(e => e.text === 'Guards become aware of the breakout')`));
SECRETS.splice(SECRETS.indexOf('Guards become aware of the breakout'), 1);   // revealed on purpose now

console.log('Ownership');
ev(D, `(() => { const h = newHero(); h.name = 'Guard Informant'; C().heroes.push(h); save(); })()`);
await until('player sees Director Hero', () => ev(P, `C().heroes.some(h => h.name === 'Guard Informant')`));
const gid = ev(P, `C().heroes.find(h => h.name === 'Guard Informant').id`);
ev(P, `S.ui.tab = 'heroes'; S.ui.hero = '${gid}'; render();`);
check('other Hero opens read-only', !!P.document.querySelector('fieldset.og-ro[disabled]'));
ev(P, `(() => { const h = C().heroes.find(h => h.id === '${gid}'); h.name = 'HACKED'; save(); })()`);
await sleep(1200);
check('player local edit to Director Hero is undone', ev(P, `C().heroes.find(h => h.id === '${gid}').name`) === 'Guard Informant');
check('Director Hero unchanged', ev(D, `C().heroes.find(h => h.id === '${gid}').name`) === 'Guard Informant');
check('roll picker lists only own Heroes', ev(P, `(() => { S.ui.tab = 'roll'; render(); return [...document.querySelectorAll('select[data-change="roll-hero"] option')].map(o => o.textContent).join('|'); })()`) === 'Anyone (set dice)|Slick Vance');
ev(D, `(() => { const h = C().heroes.find(h => h.id === '${gid}'); h.owner = '${ev(P, `netMe()`)}'; save(); })()`);
await until('handed-over Hero becomes editable', () => ev(P, `netCanEditHero(C().heroes.find(h => h.id === '${gid}'))`));
ev(P, `(() => { const h = C().heroes.find(h => h.id === '${gid}'); h.grit = 4; save(); })()`);
await until('player edit to handed-over Hero reaches Director', () => ev(D, `C().heroes.find(h => h.id === '${gid}').grit === 4`));

console.log('Secrets stay out of the player app');
const pState = ev(P, `JSON.stringify(S) + JSON.stringify(localStorage)`) + P.document.body.textContent;
ev(P, `S.ui.tab = 'mission'; render();`);
const pAll = pState + P.document.documentElement.outerHTML;
check('no secret text anywhere in player app (state, storage, page)', leaks(pAll).length === 0, leaks(pAll).join(', '));
let denied = '';
try { await ev(P, `NET.db.collection('og_tables').doc('${tid}').collection('secret').doc('main').get()`); denied = 'READ ALLOWED'; } catch (e) { denied = e.code; }
check('player reading secret doc directly is refused', /permission-denied/.test(denied), denied);
let tdoc = await ev(P, `NET.db.collection('og_tables').doc('${tid}').get().then(d => JSON.stringify(d.data()))`);
check('campaign doc players can read holds no secrets', leaks(tdoc).length === 0, leaks(tdoc).join(', '));

console.log('Director on a second device');
const D2 = await open('/', 'director2');
ev(D2, `ACT['net-start']()`);
await until('second device ready', () => ev(D2, `NET.status`) === 'signedout');
await ev(D2, `NET.auth.signInWithEmailAndPassword('director@test.dev', 'secret123')`);
await until('second device gets campaign with secrets', () => ev(D2, `Object.values(S.campaigns).some(c => c.net && c.mission.villain.weak === 'His daughter is his weakness' && c.mission.heatEvents[9] === 'Guards call reinforcements' && c.heroes.length === 2)`), 20000);
check('Ruzo hidden Flaw on second Director device', ev(D2, `Object.values(S.campaigns).find(c => c.net).mission.supports.find(s => s.id === 'ruzo').flaw`) === 'Hothead with outside connections');

console.log('Joining off, removal, closing');
ev(D, `ACT['net-open']({ val: 'false' })`);
await sleep(800);
const P2 = await open('/play/#code=' + code, 'player2');
await until('p2 sign-in', () => ev(P2, `NET.status`) === 'signedout');
await ev(P2, `NET.auth.createUserWithEmailAndPassword('late@test.dev', 'secret123')`);
await until('late player is turned away', () => /isn't taking new players/.test(ev(P2, `NET.msg`)));
check('late player has no campaign', !ev(P2, `netPlayReady()`));
ev(D, `(() => { const c = C(); netCloseCampaign(c); delete S.campaigns[S.active]; S.active = Object.keys(S.campaigns)[0] || (() => { const n = newCampaign('x'); S.campaigns[n.id] = n; return n.id; })(); save(); render(); })()`);
await until('player is sent home when campaign closes', () => !ev(P, `netPlayReady()`) && ev(P, `netCamps().length === 0`));

console.log(`\n${passes} passed, ${fails} failed`);
srv.close(); process.exit(fails ? 1 : 0);
