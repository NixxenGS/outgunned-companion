# One-time conversion: dev/src/original.html (NixxenGM's offline app) -> dev/src/app.html (shared source
# for the Director app and the player app). Every replacement must match exactly once.
import sys, pathlib

src = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
out_path = pathlib.Path(sys.argv[2])

def rep(old, new, count=1):
    global src
    n = src.count(old)
    if n != count:
        raise SystemExit(f'expected {count} match(es), found {n}: {old[:90]!r}')
    src = src.replace(old, new)

# --- mode, storage key, player view ---
rep("const STORE_KEY = 'outgunned-companion.v1';",
    "const APP_MODE = '__APP_MODE__'; // 'gm' = Director app, 'play' = player app (set by dev/build.py)\n"
    "const STORE_KEY = APP_MODE === 'play' ? 'outgunned-companion.play.v1' : 'outgunned-companion.v1';")
rep("const isPlayer = () => S.settings.view === 'player';",
    "const isPlayer = () => APP_MODE === 'play' || S.settings.view === 'player';")
# save() also tells the online layer something changed
rep("localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { toast('Could not save: storage is full or blocked'); } }, 150); }",
    "localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { toast('Could not save: storage is full or blocked'); } if (typeof netAfterSave === 'function') netAfterSave(); }, 150); }")

# --- shell: the player app shows its sign-in / join screen until a campaign is open ---
rep("function render() {\n",
    "function render() {\n  if (typeof netDeferRender === 'function' && netDeferRender()) return;\n")
rep("  const tabs = TABS.filter(t => !(t.dir && isPlayer()));",
    "  if (APP_MODE === 'play' && !netPlayReady()) { $('#tabs').innerHTML = ''; $('#camp').innerHTML = ''; $('#viewtag').className = 'viewtag pl'; $('#viewtag').textContent = 'Player'; $('#main').innerHTML = netHomeView(); renderDrawer(); renderModal(); return; }\n"
    "  const tabs = TABS.filter(t => !(t.dir && isPlayer()));")
rep("$('#camp').innerHTML = `<b>${esc(C().name)}</b>`;",
    "$('#camp').innerHTML = `<b>${esc(C().name)}</b>${netCampBadge(C())}`;")
rep("function renderDrawer() {\n",
    "function renderDrawer() {\n  if (APP_MODE === 'play') { $('#drawer').innerHTML = netPlayDrawer(); return; }\n")
# Director drawer: Online section right after the campaign block
rep("  <h4>Play mode</h4>",
    "  ${netGmPanel()}\n\n  <h4>Play mode</h4>")
rep("S.ui.tab === 'roll' && !MODAL && !/INPUT",
    "S.ui.tab === 'roll' && !MODAL && (APP_MODE !== 'play' || netPlayReady()) && !/INPUT")

# --- deleting a campaign that is online closes it for the players too ---
rep("      delete S.campaigns[S.active];",
    "      netCloseCampaign(C());\n      delete S.campaigns[S.active];")

# --- import: the player app only takes Heroes, and an imported Hero becomes yours ---
rep("          const h = fixHero(d.hero); h.id = uid();",
    "          const h = fixHero(d.hero); h.id = uid(); delete h.owner;")
rep("        } else if (d.kind === 'outgunned-campaign' && d.campaign) {",
    "        } else if (APP_MODE === 'play') { throw new Error('player app takes Heroes only');\n        } else if (d.kind === 'outgunned-campaign' && d.campaign) {\n          delete d.campaign.net;")

# --- log: entries get an id and time; private ones never leave the Director's device ---
rep("function logRoll(who, text) { const c = C(); c.log.unshift({ t: now(), who, text }); c.log = c.log.slice(0, 60); }",
    "function logRoll(who, text, priv = false) {\n"
    "  const c = C(); const e = { id: uid(), at: Date.now(), t: now(), who, text };\n"
    "  if (APP_MODE !== 'play' && (priv || (RC().secret && SECRET_ROLL))) e.priv = true;\n"
    "  c.log.unshift(e); c.log = c.log.slice(0, 60);\n"
    "  if (!e.priv) netLog(c, e);\n"
    "}\n"
    "let SECRET_ROLL = false; // true only while the Roll tab's own dice are being logged")
rep("logRoll(ROLL.label, `${p.final}d → ", "SECRET_ROLL = true; logRoll(ROLL.label, `${p.final}d → ")
rep("const res = evaluate(ROLL); logRoll(ROLL.label, `${free ? 'Free re-roll' : 'Re-roll'} → ${setsText(res.gs)}`);",
    "const res = evaluate(ROLL); SECRET_ROLL = true; logRoll(ROLL.label, `${free ? 'Free re-roll' : 'Re-roll'} → ${setsText(res.gs)}`); SECRET_ROLL = false;")
rep("const res = evaluate(ROLL); logRoll(ROLL.label, `All In → ${setsText(res.gs)}`);",
    "const res = evaluate(ROLL); SECRET_ROLL = true; logRoll(ROLL.label, `All In → ${setsText(res.gs)}`); SECRET_ROLL = false;")
# Director-only tool results and enemy notes stay private
rep("logRoll('Weak Spot', `${a},${b}: ${t}`);", "logRoll('Weak Spot', `${a},${b}: ${t}`, true);")
rep("logRoll('Reaction', `${v}: ${x[0]} → ${x[1]}`);", "logRoll('Reaction', `${v}: ${x[0]} → ${x[1]}`, true);")
rep("logRoll('Chase threat', `${v}: ${x[0]} → driver ${x[1]}, others ${x[2]}`);", "logRoll('Chase threat', `${v}: ${x[0]} → driver ${x[1]}, others ${x[2]}`, true);")
rep("logRoll(e.name, `uses ${d.s}`);", "logRoll(e.name, `uses ${d.s}`, true);")
rep("logRoll(e.name, `Weak Spot ${a}-${b}: ${e.weak}`);", "logRoll(e.name, `Weak Spot ${a}-${b}: ${e.weak}`, true);")
rep("  'log-clear': () => { C().log = []; },",
    "  'log-clear': () => { netClearLog(C()); C().log = []; },")
src = src.replace("SECRET_ROLL = true; logRoll(ROLL.label, `${p.final}d → ", "SECRET_ROLL = true; logRoll(ROLL.label, `${p.final}d → ", 1)
# end of the first roll's log line: switch SECRET_ROLL back off right after it
import re
m = re.search(r"SECRET_ROLL = true; logRoll\(ROLL\.label, `\$\{p\.final\}d → [^\n]*?\);", src)
if not m: raise SystemExit('first roll log line not found')
src = src[:m.end()] + " SECRET_ROLL = false;" + src[m.end():]

# Roll tab: Director's secret-roll switch; log shows a lock on private entries; players can't clear the shared log
rep('<button class="chip ${r.free ? \'on\' : \'\'}" data-act="toggle" data-path="@ui.R.free">↻ Free Re-roll</button>',
    '<button class="chip ${r.free ? \'on\' : \'\'}" data-act="toggle" data-path="@ui.R.free">↻ Free Re-roll</button>\n'
    '      ${isPlayer() ? \'\' : `<button class="chip ${r.secret ? \'on\' : \'\'}" data-act="toggle" data-path="@ui.R.secret" title="Your rolls stay off the players\' log">🔒 Secret roll</button>`}')
rep("${C().log.length ? '<button class=\"btn xs ghost\" data-act=\"log-clear\">Clear</button>' : ''}",
    "${C().log.length && !(APP_MODE === 'play' && C().net) ? '<button class=\"btn xs ghost\" data-act=\"log-clear\">Clear</button>' : ''}")
rep("<b>${esc(l.who)}</b> · ${esc(l.text)}</div>",
    "${l.priv ? '<span title=\"Only you see this\">🔒 </span>' : ''}<b>${esc(l.who)}</b> · ${esc(l.text)}</div>")

# --- Heroes: who plays each one; other players' Heroes are read-only in the player app ---
rep('<option value="">Anyone (set dice)</option>${hs.map(',
    '<option value="">Anyone (set dice)</option>${hs.filter(x => netCanEditHero(x)).map(')
rep("<select data-change=\"roul-hero\">${hs.map(",
    "<select data-change=\"roul-hero\">${hs.filter(x => netCanEditHero(x)).map(")
rep("  const savers = hs.filter(x => x.id !== h.id && x.spotlight > 0);",
    "  const savers = hs.filter(x => x.id !== h.id && x.spotlight > 0 && netCanEditHero(x));")
rep("<div class=\"tiny muted\" style=\"text-align:right\">⚡${h.adrenaline}<br>★${h.spotlight}</div></button>",
    "<div class=\"tiny muted\" style=\"text-align:right\">⚡${h.adrenaline}<br>★${h.spotlight}${netOwnerTag(h)}</div></button>")
rep("  return `<div class=\"heroes-layout ${cur ? 'open' : ''}\">${list}<div class=\"hl-sheet\">${cur ? heroSheet(cur) : ",
    "  return `<div class=\"heroes-layout ${cur ? 'open' : ''}\">${list}<div class=\"hl-sheet\">${cur ? netHeroSheet(cur) : ")
rep("        <button class=\"btn\" data-act=\"hero-export\" data-id=\"${h.id}\">Export this Hero (share with the Director)</button>",
    "        ${netHeroMenu(h)}\n        <button class=\"btn\" data-act=\"hero-export\" data-id=\"${h.id}\">Export this Hero (share with the Director)</button>\n        ${netCanEditHero(h) ? `")
rep("        <button class=\"btn warn\" data-act=\"hero-del\" data-id=\"${h.id}\">Delete Hero</button>\n      </div>`); return false;",
    "        <button class=\"btn warn\" data-act=\"hero-del\" data-id=\"${h.id}\">Delete Hero</button>` : ''}\n      </div>`); return false;")

# --- Mission: no Heat-event text in player tooltips; Supporting Characters' Grit is the Director's ---
rep("${m.heatEvents[i + 1] ? ' · ' + esc(m.heatEvents[i + 1]) : ''}",
    "${m.heatEvents[i + 1] && !pl ? ' · ' + esc(m.heatEvents[i + 1]) : ''}")
rep('<button class="box ${n <= s.grit ? \'on\' : \'\'}" data-act="pip" data-path="${P}.grit" data-i="${n}"></button>',
    '<button class="box ${n <= s.grit ? \'on\' : \'\'}" ${pl && C().net ? \'disabled\' : `data-act="pip" data-path="${P}.grit" data-i="${n}"`}></button>')
# A Heat event can be shown to the players when it happens
rep("${n.t}${n.act && C().heroes.length ?",
    "${n.t}${n.custom && C().net ? `<div class=\"mt\"><button class=\"btn sm\" data-act=\"heat-reveal\" data-lv=\"${n.lv}\">Show the players</button></div>` : ''}${n.act && C().heroes.length ?")

rep("const h = deep(heroById(d.id)); h.id = uid(); h.name += ' (copy)';",
    "const h = deep(heroById(d.id)); h.id = uid(); delete h.owner; h.name += ' (copy)';")

rep("const c = deep(C()); c.id = uid(); c.name += ' (copy)';",
    "const c = deep(C()); c.id = uid(); delete c.net; c.name += ' (copy)';")

# Fix carried over from the offline app: the roller's starting difficulty was 'c', which isn't a difficulty, so the
# very first Roll on a fresh device crashed. Start at Critical, and repair saved settings that still hold 'c'.
rep("diff: 'c', dbl: false", "diff: 'critical', dbl: false")
rep("  return S.ui.R;\n}", "  if (S.ui.R.diff && !LEVELS.some(l => l.id === S.ui.R.diff)) S.ui.R.diff = 'critical';\n  return S.ui.R;\n}")

# --- online layer goes in right before the app starts ---
rep("\nrender();\n</script>", "\n/*@@ONLINE@@*/\nrender();\nnetBoot();\n</script>")

out_path.write_text(src, encoding='utf-8')
print('ok', len(src))
