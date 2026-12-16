"""Corta las líneas de comentario (" * …") demasiado largas, con sangría colgante alineada al texto.
Ej.:  " *   MOVIMIENTOS     origen y fin del mes, bloques…"  →  la continuación queda debajo de "origen"."""
import re, sys, os, textwrap
ANCHO = 115
def cortar(t):
    out = []
    for l in t.split('\n'):
        m = re.match(r'^(\s*\*\s+)(.*)$', l)
        if not m or len(l) <= ANCHO or l.strip().startswith('* ═'):
            out.append(l); continue
        pre, txt = m.groups()
        # columna donde empieza el texto después de una etiqueta alineada ("ETIQUETA   texto")
        k = re.search(r'\S(\s{2,})\S', txt)
        hang = (k.end() - 1) if k and k.start() < 40 else (len(re.match(r'[-•@]?\s*', txt).group(0)) if txt[:1] in '-•@' else 0)
        sub = pre + ' ' * hang
        out += textwrap.wrap(txt, ANCHO - len(pre), initial_indent=pre, subsequent_indent=sub,
                             break_on_hyphens=False, break_long_words=False, drop_whitespace=True) and \
               [pre + x if i == 0 else sub + x for i, x in enumerate(textwrap.wrap(txt, ANCHO - len(sub), break_on_hyphens=False, break_long_words=False))]
    return '\n'.join(out)
if __name__ == '__main__':
    for base in sys.argv[1:]:
        for d, _, fs in os.walk(base):
            for f in fs:
                if f.endswith('.js'):
                    p = os.path.join(d, f); t = open(p).read(); n = cortar(t)
                    if n != t: open(p, 'w').write(n)
