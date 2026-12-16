"""Revisa el código con ESLint sobre la aplicación ensamblada (los módulos comparten ámbito global,
así que se revisan juntos para que ESLint vea todas las definiciones)."""
import os, re, subprocess, sys, tempfile
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RAIZ, 'herramientas'))
from ensamblar import ensamblar

errores = 0
for app in ('programa', 'materias-primas'):
    html = ensamblar(os.path.join(RAIZ, app), librerias=False)
    # todos los módulos juntos (comparten el ámbito global); cada uno marcado para ubicar los avisos
    partes = re.findall(r'<script data-modulo="([^"]+)">\n(.*?)\n</script>', html, re.S)
    codigo = '"use strict";\n' + '\n'.join(f'/* ▼▼ {r} ▼▼ */\n' + re.sub(r"^'use strict';$", '', c, flags=re.M) for r, c in partes if not r.endswith('configuracion-linea.js'))
    bloques = [codigo]
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as f:
        f.write(codigo); tmp = f.name
    print(f'── {app}')
    r = subprocess.run(['npx', 'eslint', '--no-eslintrc', '-c', os.path.join(RAIZ, '.eslintrc.json'), '--rule',
                        '{"no-unmodified-loop-condition":"off"}', '-f', 'unix', tmp], cwd=RAIZ, capture_output=True, text=True)
    # traduce la línea del archivo ensamblado al módulo de origen
    lineas = bloques[-1].split('\n'); origen = []
    actual, base = '?', 0
    for i, l in enumerate(lineas, 1):
        m = re.match(r'/\* ▼▼ (\S+) ▼▼ \*/', l)
        if m: actual, base = m.group(1), i
        origen.append((actual, i - base))
    for l in r.stdout.splitlines():
        m = re.match(r'.*?:(\d+):(\d+): (.*)', l)
        if m:
            f_, n = origen[int(m.group(1)) - 1]
            print(f'  {f_}:{n}: {m.group(3)}'); errores += '[Error' in l
    os.unlink(tmp)
sys.exit(1 if errores else 0)
