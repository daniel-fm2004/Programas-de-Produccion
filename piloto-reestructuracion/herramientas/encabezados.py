"""Genera/actualiza el encabezado de documentación de cada módulo JS.

El encabezado indica qué hace el módulo, qué define y de qué otros módulos depende
(calculado automáticamente a partir de los nombres de primer nivel). Se puede volver a
correr cuantas veces se quiera: reemplaza el encabezado anterior.
Uso: python3 encabezados.py <carpeta-app> programa|mp
"""
import os, re, sys, textwrap
sys.path.insert(0, os.path.dirname(__file__))
from descripciones import PROGRAMA, MP

MARCA = ' * @modulo '
DEF = re.compile(r'^(?:async\s+)?(?:function\*?\s+|class\s+|const\s+|let\s+|var\s+)([A-Za-z_$][\w$]*)', re.M)

def quitar_encabezado(t):
    if t.startswith('/**\n') and MARCA in t.split('*/', 1)[0]:
        t = t.split('*/', 1)[1].lstrip('\n')
    return t

def main(base, cual):
    desc = PROGRAMA if cual == 'programa' else MP
    js = os.path.join(base, 'js')
    files = sorted(os.path.relpath(os.path.join(d, f), js) for d, _, fs in os.walk(js) for f in fs if f.endswith('.js'))
    src = {f: quitar_encabezado(open(os.path.join(js, f), encoding='utf-8').read()) for f in files}
    defs = {f: list(dict.fromkeys(DEF.findall(src[f]))) for f in files}
    owner = {n: f for f in files for n in defs[f]}
    for f in files:
        cod = re.sub(r'/\*.*?\*/', '', re.sub(r'//[^\n]*', '', src[f]), flags=re.S)
        locales = set(re.findall(r'(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)', cod)) - set(defs[f])
        palabras = set(re.findall(r'(?<![.\w$])([A-Za-z_$][\w$]*)(?!\s*:[^:])', cod)) - locales
        usa = sorted({owner[n] for n in palabras if n in owner and owner[n] != f})
        d = desc.get(f, '')
        if not d: print('sin descripción:', f)
        w = lambda s, sub=' * ': textwrap.fill(s, 110, initial_indent=' * ', subsequent_indent=sub, break_on_hyphens=False, break_long_words=False)
        h = ['/**', f'{MARCA}{f}', ' *', w(d)]
        clase = re.search(r'^class\s+(\w+)', src[f], re.M)
        metodos = re.findall(r'^  static\s+(?:async\s+)?\*?([A-Za-z_$][\w$]*)\s*\(', src[f], re.M)
        if clase: h += [' *', w(f'Clase {clase.group(1)} — métodos: ' + ', '.join(metodos), ' *         ')]
        otros = [d for d in defs[f] if not clase or d != clase.group(1)]
        if otros: h += [' *', w('Define: ' + ', '.join(otros), ' *         ')]
        if usa: h += [w('Usa:    ' + ', '.join(usa), ' *         ')]
        h += [' */', '']
        if f == 'configuracion-linea.js': h[-1:] = ['']
        open(os.path.join(js, f), 'w', encoding='utf-8').write('\n'.join(h) + src[f])
    print(len(files), 'módulos documentados')

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
