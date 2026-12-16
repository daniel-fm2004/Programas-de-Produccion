"""Ayuda para mover/eliminar definiciones de primer nivel entre módulos (formato Prettier)."""
import re
def _span(lines, name):
    pat = re.compile(r'^(?:async\s+)?(?:function\s+|const\s+|let\s+)' + re.escape(name) + r'\b')
    i = next(k for k, l in enumerate(lines) if pat.match(l))
    a = i
    while a > 0 and lines[a-1].startswith('//'): a -= 1            # comentarios pegados arriba
    j = i + 1
    while j < len(lines) and (lines[j] == '' and False or (lines[j][:1] in (' ', '}', ')', ']') and lines[j] != '')):
        j += 1
    return a, j
def sacar(path, name):
    L = open(path).read().split('\n'); a, b = _span(L, name)
    blk = L[a:b]; del L[a:b]; open(path, 'w').write('\n'.join(L)); return blk
def agregar(path, blk, despues_de=None):
    L = open(path).read().split('\n')
    if despues_de:
        a, b = _span(L, despues_de); L[b:b] = blk
    else:
        while L and L[-1] == '': L.pop()
        L += blk + ['']
    open(path, 'w').write('\n'.join(L))
