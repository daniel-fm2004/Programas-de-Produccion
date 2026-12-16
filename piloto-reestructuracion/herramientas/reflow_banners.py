"""Rearma el texto de los banners de sección (/* ═══ … ═══ */): une las líneas de un mismo párrafo y
las vuelve a cortar a 110 caracteres; las líneas con sangría extra o columnas alineadas (tablas,
fórmulas) se dejan tal cual. Un párrafo termina en una línea que acaba en "." o ":"."""
import re, sys, os, textwrap

def reflow(t):
    out, L, i = [], t.split('\n'), 0
    while i < len(L):
        l = L[i]
        if re.match(r'^\s*/\* ═{20,}$', l):
            sang = re.match(r'\s*', l).group(0)
            j = i + 1
            while not re.match(r'^\s*\* ═{20,} \*/$', L[j]): j += 1
            tit, body = L[i + 1], [re.sub(r'^\s*\*', '', b) for b in L[i + 2:j]]
            ind = [len(b) - len(b.lstrip()) for b in body if b.strip()]
            base = min(ind) if ind else 0
            nuevo, par = [], []
            pre = sang + ' *    '
            def flush():
                if par:
                    nuevo.extend(textwrap.wrap(' '.join(par), 110 - len(sang), initial_indent=pre, subsequent_indent=pre,
                                               break_on_hyphens=False, break_long_words=False))
                    par.clear()
            for b in body:
                if not b.strip():
                    flush(); nuevo.append(sang + ' *'); continue
                txt = b[base:].rstrip()
                if txt.startswith(' ') or '   ' in txt:
                    flush(); nuevo.append(pre + txt)
                else:
                    par.append(txt.strip())
                    if txt.endswith(('.', ':')): flush()
            flush()
            out += [l, tit] + nuevo + [L[j]]
            i = j + 1
            continue
        out.append(l); i += 1
    return '\n'.join(out)

if __name__ == '__main__':
    for base in sys.argv[1:]:
        for d, _, fs in os.walk(base):
            for f in fs:
                if f.endswith('.js'):
                    p = os.path.join(d, f); t = open(p).read(); n = reflow(t)
                    if n != t: open(p, 'w').write(n)
