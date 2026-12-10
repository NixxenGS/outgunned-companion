import { JSDOM, VirtualConsole } from 'jsdom'; import fs from 'fs';
let errs = [];
const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/scrollTo|Could not load/.test(e.message)) errs.push(e.message.slice(0, 200)); });
const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const dom = new JSDOM(html, { url: 'file:///C:/games/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.scrollTo = () => { }; } });
const w = dom.window, ev = s => w.eval(s);
for (const t of ['roll', 'heroes', 'fight', 'chase', 'mission', 'rules']) { ev(`S.ui.tab='${t}'; render();`); if (!w.document.querySelector('#main').innerHTML.length) errs.push('empty ' + t); }
ev(`S.ui.tab='roll'; render(); ACT['roll-go']({}); render();`);
const lr = ev(`C().log[0] && C().log[0].text`);
ev(`ACT['hero-new'](); ACT['b-blank'](); save(); render();`);
ev(`S.settings.view='player'; render(); S.settings.view='director'; render();`);
ev(`renderDrawer();`);
const drawer = w.document.querySelector('#drawer').textContent;
console.log('offline roll logged:', !!lr, '| heroes:', ev('C().heroes.length'), '| drawer has Online play:', drawer.includes('Online play'), '| firebase loaded:', typeof w.firebase);
console.log(errs.length ? 'ERRORS ' + errs.join(' || ') : 'no errors');
setTimeout(() => process.exit(errs.length ? 1 : 0), 500);
