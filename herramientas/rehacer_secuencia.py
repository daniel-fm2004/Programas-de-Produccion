"""Reescribe la hoja SECUENCIA de un programa de Wipes para que calcule como la herramienta:
día productivo de 06:00 a 06:00 con el MOT de cada día, arranque a las 00:00 del primer día (si tiene MOT),
el cambio ocupa tiempo de máquina y los paros duran sus días × 1440 min de máquina."""
import re, sys, zipfile, shutil, os
from openpyxl.utils import get_column_letter as L, column_index_from_string as CI
from openpyxl.formula.translate import Translator
import openpyxl

src, dst = sys.argv[1], sys.argv[2]
tmp = dst + '.d'
shutil.rmtree(tmp, ignore_errors=True)
with zipfile.ZipFile(src) as z:
    names = z.namelist(); z.extractall(tmp)

def sheet_path(name):
    wbx = open(f'{tmp}/xl/workbook.xml', encoding='utf-8').read()
    rels = open(f'{tmp}/xl/_rels/workbook.xml.rels', encoding='utf-8').read()
    rid = re.search(r'<sheet [^>]*name="%s"[^>]*r:id="([^"]+)"' % re.escape(name), wbx).group(1)
    tgt = re.search(r'<Relationship [^>]*Id="%s"[^>]*Target="([^"]+)"' % rid, rels) or re.search(r'<Relationship [^>]*Target="([^"]+)"[^>]*Id="%s"' % rid, rels)
    return f'{tmp}/xl/' + tgt.group(1).replace('/xl/', '').lstrip('/')

# ── geometría de los bloques (con openpyxl, solo lectura de fórmulas) ──
wb = openpyxl.load_workbook(src, read_only=True)
ws = wb['SECUENCIA']
G = {}
for r, row in enumerate(ws.iter_rows(min_row=1, max_row=ws.max_row, max_col=ws.max_column, values_only=True), 1):
    G[r] = row
def val(r, c):
    row = G.get(r); return row[c - 1] if row and c - 1 < len(row) else None
blocks = []
for r in G:
    b = val(r, 2)
    if isinstance(b, str) and not b.startswith('=') and val(r + 1, 2) == 'DIA MES':
        S = next(k for k in range(r + 2, r + 120) if val(k, 2) == f'=B{r}')
        days = [k for k in range(r + 2, S) if isinstance(val(k, 2), str) and val(k, 2).startswith('=')]
        n = 0
        while val(r + 1, 5 + 10 * n) == 'OP' and val(r + 1, 14 + 10 * n) == 'MVP': n += 1
        f0 = val(days[0], 7) or ''
        mv = re.search(r'MOVIMIENTOS!\$G\$(\d+):\$S\$(\d+)', f0)
        blocks.append(dict(t=r, S=S, d0=days[0], d1=days[-1], n=n, mv=mv.groups() if mv else None, name=b))
camb = {}
_mx = open(sheet_path('MOVIMIENTOS'), encoding='utf-8').read()
for f_ in re.findall(r'<f[^>]*>([^<]*INDEX\(SECUENCIA![^<]*)</f>', _mx):
    m = re.search(r'INDEX\(SECUENCIA!\$(\d+):', f_)
    cc = re.findall(r'\$C\$\d+', f_)
    if m and len(cc) >= 2 and m.group(1) not in camb: camb[m.group(1)] = cc[:2]
wb.close()
for b in blocks:
    assert b['d1'] == b['S'] - 2 and val(b['S'] - 1, 2) is None, b
    print(b['name'], 'filas', b['t'], b['S'], 'días', b['d1'] - b['d0'] + 1, 'órdenes', b['n'], 'MOV', b['mv'], 'cambio', camb.get(str(b['S'])))

# ── fórmulas nuevas ──
F = {}       # "A1" -> fórmula (sin '=') o ('s', texto)
hidden = set()
for b in blocks:
    if not b['mv']:
        print('  (sin vínculo con MOVIMIENTOS: se deja igual)', b['name']); continue
    t, S, d0, d1, n = b['t'], b['S'], b['d0'], b['d1'], b['n']
    H = S - 1                                     # fila auxiliar por orden (oculta)
    hidden.add(H)
    R = 'MOVIMIENTOS!$G$%s:$S$%s' % b['mv'] if b['mv'] else None
    cf, cr = ['MOVIMIENTOS!' + x for x in camb.get(str(S), ['$C$6', '$C$8'])]
    F[f'A{t+1}'] = '0'
    F[f'C{t+1}'] = ('s', 'INICIO DÍA')
    F[f'A{t}'] = ('s', 'MOT ACUM')
    for r in range(d0, d1 + 1):
        cap = f'IF(N($D{r})<=0.00001,0,$D{r})'
        if r == d0:
            F[f'A{r}'] = f'{cap}+IF({cap}>0,360,0)'                         # + arranque 00:00–06:00
            F[f'C{r}'] = f'$B{r}+0.25-IF({cap}>0,360,0)/1440'
        else:
            F[f'A{r}'] = f'$A{r-1}+{cap}'
            F[f'C{r}'] = f'$B{r}+0.25'
    Ar, Cr = f'$A${t+1}:$A${d1}', f'$C${t+1}:$C${d1}'
    for i in range(n):
        c0 = 5 + 10 * i
        col = lambda j: L(c0 + j)
        k = f'{col(0)}${t}'
        ex, X, B, U, V, P, ST, A = (f'{col(j)}${H}' for j in (6, 7, 2, 3, 4, 5, 0, 1))
        # fila auxiliar: cambio, acumulado inicio, acumulado fin, unidades, velocidad, minutos, existe, inicio prod
        if R:
            F[f'{col(6)}{H}'] = f'IF(ISNUMBER(VLOOKUP({k},{R},MOVIMIENTOS!$K$3,FALSE)),1,0)'
            F[f'{col(3)}{H}'] = f'IF({ex}=1,VLOOKUP({k},{R},MOVIMIENTOS!$K$3,FALSE),0)'
            F[f'{col(4)}{H}'] = f'IF({ex}=1,N(VLOOKUP({k},{R},MOVIMIENTOS!$R$3,FALSE)),0)'
            F[f'{col(0)}{H}'] = f'IF({ex}=1,IF(VLOOKUP({k},{R},MOVIMIENTOS!$M$3,FALSE)="FAMILIA",{cf},IF(VLOOKUP({k},{R},MOVIMIENTOS!$M$3,FALSE)="REFERENCIA",{cr},0)),0)'
        else:
            for j in (6, 3, 4, 0): F[f'{col(j)}{H}'] = '0'
        F[f'{col(5)}{H}'] = f'IF(AND({ex}=1,{V}>0),{U}/{V},0)'
        F[f'{col(1)}{H}'] = '0' if i == 0 else f'{L(c0-10+2)}${H}'
        F[f'{col(2)}{H}'] = f'{A}+{ST}+{P}'
        F[f'{col(7)}{H}'] = f'{A}+{ST}'
        for j in (8, 9): F[f'{col(j)}{H}'] = '0'
        for r in range(d0, d1 + 1):
            E, Jc = f'{col(0)}{r}', f'{col(5)}{r}'
            prev = f'$A{r-1}'
            F[E] = f'IF({Jc}>0.000001,{k},"")'
            F[f'{col(1)}{r}'] = f'IF({Jc}>0.000001,$C{r}+(MAX({X},{prev})-{prev})/1440,"")'
            F[f'{col(2)}{r}'] = f'IF({E}="","",VLOOKUP({E},{R},MOVIMIENTOS!$H$3,FALSE))' if R else '""'
            F[f'{col(3)}{r}'] = f'IF({E}="","",{V})'
            F[f'{col(4)}{r}'] = f'IF({E}="","",VLOOKUP({E},{R},MOVIMIENTOS!$Q$3,FALSE))' if R else '""'
            F[Jc] = f'MAX(0,MIN({B},$A{r})-MAX({X},{prev}))'
            F[f'{col(6)}{r}'] = f'IF({E}="","",{U})'
            F[f'{col(7)}{r}'] = f'IF({E}="",0,(MAX({X},{prev})-{X})*{V})'
            F[f'{col(8)}{r}'] = f'IF({E}="",0,{Jc}*{V})'
            F[f'{col(9)}{r}'] = f'IFERROR({col(4)}{r}*{Jc},0)'
        # fila resumen (la leen MOVIMIENTOS y GANTT): orden, inicio, fin, minutos de producción
        F[f'{col(0)}{S}'] = f'IF({ex}=1,{k},0)'
        F[f'{col(1)}{S}'] = (f'IF({ex}=1,IFERROR(INDEX({Cr},MATCH({X},{Ar},1)+1)+({X}-INDEX({Ar},MATCH({X},{Ar},1)))/1440,""),"")')
        if i == 0:  # la primera orden va con la fecha de arranque del programa: el día 1 a las 00:00
            F[f'{col(1)}{S}'] = f'IF({ex}=1,$B${d0},"")'
        F[f'{col(2)}{S}'] = (f'IF({ex}=1,IFERROR(INDEX({Cr},MATCH({B}-0.000001,{Ar},1)+1)+({B}-INDEX({Ar},MATCH({B}-0.000001,{Ar},1)))/1440,""),"")')
        F[f'{col(5)}{S}'] = f'{P}'
        for j in (3, 4, 6, 7, 8, 9): F[f'{col(j)}{S}'] = '0'

# ── reescritura del XML de SECUENCIA ──
p = sheet_path('SECUENCIA')
x = open(p, encoding='utf-8').read()
cellre = re.compile(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', re.S)
def esc(s): return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')
removed_si, masters = set(), {}
for m in re.finditer(r'<c r="([A-Z]+\d+)"[^>]*>(?:(?!</c>).)*?<f t="shared" ref="[^"]*" si="(\d+)"[^>]*>([^<]*)</f>', x, re.S):
    masters[m.group(2)] = (m.group(1), m.group(3))
def newcell(ref, attrs, f):
    s = re.search(r'\ss="(\d+)"', attrs); s = f' s="{s.group(1)}"' if s else ''
    if isinstance(f, tuple):
        return f'<c r="{ref}"{s} t="inlineStr"><is><t>{esc(f[1])}</t></is></c>'
    return f'<c r="{ref}"{s}><f>{esc(f)}</f></c>'
rowsF = {}
for ref in F:
    m = re.match(r'([A-Z]+)(\d+)', ref); rowsF.setdefault(int(m.group(2)), {})[m.group(1)] = F[ref]
def fix_row(mrow):
    rtag, body = mrow.group(1), mrow.group(2)
    r = int(re.search(r'\sr="(\d+)"', rtag).group(1))
    want = rowsF.get(r)
    if r in hidden and 'hidden=' not in rtag: rtag = rtag[:-1] + ' hidden="1">'
    if not want: return rtag + body + '</row>'
    rtag = re.sub(r'\sspans="[^"]*"', '', rtag)
    cells, done = [], set()
    for c in cellre.finditer(body):
        colk = c.group(1)
        if colk in want:
            fm = re.search(r'<f t="shared" ref="[^"]*" si="(\d+)"', c.group(0))
            if fm: removed_si.add(fm.group(1))
            cells.append((CI(colk), newcell(colk + str(r), c.group(3), want[colk]))); done.add(colk)
        else:
            cells.append((CI(colk), c.group(0)))
    for colk, f in want.items():
        if colk not in done: cells.append((CI(colk), newcell(colk + str(r), '', f)))
    cells.sort(key=lambda z: z[0])
    return rtag + ''.join(z[1] for z in cells) + '</row>'
x = re.sub(r'(<row\b[^>]*>)(.*?)</row>', fix_row, x, flags=re.S)
# filas auxiliares que no existían
for H in sorted(hidden):
    if f'<row r="{H}"' not in x:
        nxt = re.search(r'<row r="(\d+)"', x[x.find(f'<row r="{H+1}"') - 1:])
        cells = ''.join(newcell(colk + str(H), '', rowsF[H][colk]) for colk in sorted(rowsF[H], key=CI))
        x = x.replace(f'<row r="{H+1}"', f'<row r="{H}" hidden="1">{cells}</row><row r="{H+1}"', 1)
# hijos de fórmulas compartidas cuyo maestro se reemplazó: se escriben con su fórmula trasladada
def fix_child(m):
    ref, si = m.group(1), m.group(3)
    if si not in removed_si or si not in masters: return m.group(0)
    mref, mf = masters[si]
    tf = Translator('=' + mf, origin=mref).translate_formula(ref)[1:]
    return m.group(0).replace(f'<f t="shared" si="{si}"/>', f'<f>{tf}</f>')
x, nfix = re.subn(r'<c r="([A-Z]+\d+)"([^>]*)><f t="shared" si="(\d+)"/>', fix_child, x)
open(p, 'w', encoding='utf-8').write(x)
print('celdas nuevas', len(F), 'grupos compartidos quitados', len(removed_si))

# ── MOVIMIENTOS: la fecha inicial ya trae el cambio desde SECUENCIA (no se suma otra vez) ──
pm = sheet_path('MOVIMIENTOS')
y = open(pm, encoding='utf-8').read()
y, nm = re.subn(r'\+IF\(\$H(\d+)=&quot;&quot;,&quot;&quot;,IF\(M\1=&quot;FAMILIA&quot;,\$C\$\d+/1440,IF\(M\1=&quot;REFERENCIA&quot;,\$C\$\d+/1440,0\)\)\)', '', y)
y, nm2 = re.subn(r'\+IF\(\$H(\d+)="","",IF\(M\1="FAMILIA",\$C\$\d+/1440,IF\(M\1="REFERENCIA",\$C\$\d+/1440,0\)\)\)', '', y)
# el tipo de cambio compara el FID sin espacios sobrantes (como la herramienta): "FID-182 " = "FID-182"
y, nt = re.subn(r'IF\(([A-Z]+)(\d+)=([A-Z]+)(\d+),(&quot;|")REFERENCIA(&quot;|"),(&quot;|")FAMILIA(&quot;|")\)',
                lambda m: f'IF(TRIM({m.group(1)}{m.group(2)})=TRIM({m.group(3)}{m.group(4)}),{m.group(5)}REFERENCIA{m.group(6)},{m.group(7)}FAMILIA{m.group(8)})', y)
print('MOVIMIENTOS: tipo de cambio con TRIM', nt)
open(pm, 'w', encoding='utf-8').write(y)
print('MOVIMIENTOS: fórmulas de fecha inicial ajustadas', nm + nm2)

# ── recalcular al abrir y sin calcChain viejo ──
wbp = f'{tmp}/xl/workbook.xml'
w = open(wbp, encoding='utf-8').read()
w = re.sub(r'<calcPr([^>]*)/>', lambda m: '<calcPr' + re.sub(r'\s(fullCalcOnLoad|calcCompleted)="[^"]*"', '', m.group(1)) + ' fullCalcOnLoad="1"/>', w)
open(wbp, 'w', encoding='utf-8').write(w)
if os.path.exists(f'{tmp}/xl/calcChain.xml'):
    os.remove(f'{tmp}/xl/calcChain.xml'); names.remove('xl/calcChain.xml')
    rp = f'{tmp}/xl/_rels/workbook.xml.rels'; t2 = open(rp, encoding='utf-8').read()
    open(rp, 'w', encoding='utf-8').write(re.sub(r'<Relationship [^>]*calcChain[^>]*/>', '', t2))
    cp = f'{tmp}/[Content_Types].xml'; t3 = open(cp, encoding='utf-8').read()
    open(cp, 'w', encoding='utf-8').write(re.sub(r'<Override [^>]*calcChain[^>]*/>', '', t3))
if os.path.exists(dst): os.remove(dst)
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as z:
    for n in names:
        if not n.endswith('/'): z.write(f'{tmp}/{n}', n)
shutil.rmtree(tmp)
print('listo', dst)
