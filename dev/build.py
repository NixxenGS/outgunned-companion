# Builds the two published apps from one source:
#   ../index.html       Director app (APP_MODE 'gm')
#   ../play/index.html  player app   (APP_MODE 'play')
# Edit dev/src/app.html and dev/src/online.js, then run:  python build.py
import pathlib
here = pathlib.Path(__file__).resolve().parent
app = (here / 'src' / 'app.html').read_text(encoding='utf-8')
online = (here / 'src' / 'online.js').read_text(encoding='utf-8')
assert app.count('/*@@ONLINE@@*/') == 1 and app.count('__APP_MODE__') == 1
for mode, out in (('gm', here.parent / 'index.html'), ('play', here.parent / 'play' / 'index.html')):
    html = app.replace('/*@@ONLINE@@*/', online).replace('__APP_MODE__', mode)
    if mode == 'play':
        html = html.replace('<title>Outgunned Companion</title>', '<title>Outgunned · Player</title>')
    out.parent.mkdir(exist_ok=True)
    out.write_text(html, encoding='utf-8')
    print('wrote', out.relative_to(here.parent), len(html))
