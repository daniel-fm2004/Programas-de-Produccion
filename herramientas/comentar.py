"""Inserta documentación en los módulos JS sin tocar el código.

Se usa con un archivo de especificación (Python) que define:
  DOC    = {'ruta/modulo.js': {'nombreFuncion': 'Descripción…\\n@param … (líneas)', …}}
  LINEA  = {'ruta/modulo.js': [('texto único de la línea', 'comentario'), …]}
            el comentario se pone en la línea anterior, con la misma sangría.
            Si el comentario empieza con '>>', se agrega al final de la misma línea.
  SECCION= {'ruta/modulo.js': [('nombreFuncion', 'TÍTULO', 'explicación opcional'), …]}
            banner de sección antes de la documentación de esa función.
Uso: python3 comentar.py <carpeta-js> <spec.py>
"""
import re, sys, os, textwrap, runpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from reflow_banners import reflow

def doc_block(texto, ancho=110):
    assert '*/' not in texto, 'el texto no puede contener */'
    if '\n' not in texto.strip() and len(texto.strip()) <= ancho - 7:
        return ['/** ' + texto.strip() + ' */']
    out = ['/**']
    for par in texto.strip('\n').split('\n'):
        if not par.strip():
            out.append(' *'); continue
        sang = len(par) - len(par.lstrip())
        pre = ' * ' + ' ' * sang
        if '   ' in par.strip():
            out.append(' * ' + par.rstrip()); continue                    # líneas alineadas: tal cual
        out += textwrap.wrap(par.strip(), ancho, initial_indent=pre, subsequent_indent=pre + ('  ' if par.lstrip().startswith(('-', '•', '@')) else ''),
                             break_on_hyphens=False, break_long_words=False) or [pre.rstrip()]
    out.append(' */')
    return out

def banner(tit, exp):
    L = ['/* ' + '═' * 100, ' * ' + tit]
    for par in (exp or '').split('\n'):
        if par.strip() and (par.startswith(' ') or '   ' in par.strip()):
            L.append(' *    ' + par.rstrip())                          # líneas alineadas: tal cual
        elif par.strip():
            L += textwrap.wrap(par.strip(), 100, initial_indent=' *    ', subsequent_indent=' *    ', break_on_hyphens=False)
        elif exp: L.append(' *')
    L.append(' * ' + '═' * 100 + ' */')
    return L

def aplicar(base, spec):
    S = runpy.run_path(spec)
    DOC, LIN, SEC = S.get('DOC', {}), S.get('LINEA', {}), S.get('SECCION', {})
    for f in sorted(set(DOC) | set(LIN) | set(SEC)):
        p = os.path.join(base, f)
        L = open(p, encoding='utf-8').read().split('\n')
        # 1) comentarios de línea (primero: no cambian la búsqueda de definiciones)
        for clave, com in LIN.get(f, []):
            idx = [i for i, l in enumerate(L) if clave in l and not l.lstrip().startswith(('//', '*', '/*'))]
            assert len(idx) == 1, f'{f}: "{clave}" aparece {len(idx)} veces'
            i = idx[0]
            if com.startswith('>>'):
                L[i] = L[i] + ' // ' + com[2:].strip()
            else:
                sang = re.match(r'\s*', L[i]).group(0)
                nuevas = [sang + '// ' + x for x in textwrap.wrap(com, 110 - len(sang), break_on_hyphens=False)]
                L[i:i] = nuevas
        # 2) documentación por función y banners de sección
        def buscar(nombre):
            if '.' in nombre:                                            # método: Clase.metodo
                cl, me = nombre.split('.', 1)
                i0 = next(i for i, l in enumerate(L) if re.match(r'^(?:class\s+|const\s+|let\s+)' + re.escape(cl) + r'(?![\w$])', l))
                pm = re.compile(r'^  (?:static\s+)?(?:async\s+)?(?:get\s+|set\s+)?' + re.escape(me) + r'\s*\(')
                return next(i for i in range(i0 + 1, len(L)) if pm.match(L[i]))
            pat = re.compile(r'^(?:async\s+)?(?:function\*?\s+|class\s+|const\s+|let\s+)' + re.escape(nombre) + r'(?![\w$])')
            idx = [i for i, l in enumerate(L) if pat.match(l)]
            assert len(idx) == 1, f'{f}: definición "{nombre}" aparece {len(idx)} veces'
            return idx[0]
        for nombre, texto in DOC.get(f, {}).items():
            i = buscar(nombre)
            sang = re.match(r'\s*', L[i]).group(0)
            a = i
            while a > 0 and L[a - 1].strip().startswith('//') and L[a - 1].startswith(sang + '//'): a -= 1   # comentarios // pegados: se integran
            previos = [l.strip()[2:].strip() for l in L[a:i]]
            if a > 0 and L[a - 1].rstrip().endswith('*/') and not L[a - 1].lstrip().startswith('/* ═'):
                continue                                                 # ya documentada
            extra = ('\n' + '\n'.join(previos)) if previos and not texto.startswith('!') else ''
            bloque = [sang + x for x in doc_block(texto.lstrip('!') + extra, 110 - len(sang))]
            if a > 0 and L[a - 1].strip() and not L[a - 1].rstrip().endswith('{'):
                bloque = [''] + bloque                                   # una línea en blanco antes, para separar
            L[a:i] = bloque
        for nombre, tit, exp in SEC.get(f, []):
            i = buscar(nombre)
            while i > 0 and (L[i - 1].startswith((' *', '/**')) or L[i - 1].startswith('//')): i -= 1
            L[i:i] = [''] + banner(tit, exp) + ['']
        open(p, 'w', encoding='utf-8').write(reflow('\n'.join(L)))
        print('ok', f)

if __name__ == '__main__':
    aplicar(sys.argv[1], sys.argv[2])
