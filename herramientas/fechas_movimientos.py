"""Cambia solo la FECHA FINAL de MOVIMIENTOS (Wipes): fin = FECHA INICIAL (que ya trae el cambio) + TIEMPO
PRODUCCIÓN, contado sobre el MOT de cada día (día productivo de 06:00 a 06:00; antes de las 06:00 del día 1 solo
si ese día tiene MOT). No toca SECUENCIA ni otras fórmulas."""
import re, sys, zipfile, shutil, os, openpyxl
src, dst = sys.argv[1], sys.argv[2]
CON_INICIAL = len(sys.argv) > 3 and sys.argv[3] == 'inicial'
tmp = dst + '.d'; shutil.rmtree(tmp, ignore_errors=True)
with zipfile.ZipFile(src) as z: names = z.namelist(); z.extractall(tmp)
wbx = open(f'{tmp}/xl/workbook.xml', encoding='utf-8').read()
rels = open(f'{tmp}/xl/_rels/workbook.xml.rels', encoding='utf-8').read()
rid = re.search(r'<sheet [^>]*name="MOVIMIENTOS"[^>]*r:id="([^"]+)"', wbx).group(1)
tgt = (re.search(r'<Relationship [^>]*Id="%s"[^>]*Target="([^"]+)"' % rid, rels) or re.search(r'<Relationship [^>]*Target="([^"]+)"[^>]*Id="%s"' % rid, rels)).group(1)
p = f'{tmp}/xl/' + tgt.replace('/xl/', '').lstrip('/')
# bloques y rango de fechas del MOT (con los valores guardados)
wb = openpyxl.load_workbook(src, read_only=True, data_only=True); ws = wb['MOVIMIENTOS']
rows = list(ws.iter_rows(min_row=1, max_row=ws.max_row, min_col=1, max_col=22, values_only=True))
hdr = [i + 1 for i, r in enumerate(rows) if r[7] == 'REFERENCIA']
blk = []
for j, h in enumerate(hdr):
    fin = (hdr[j + 1] - 1) if j + 1 < len(hdr) else len(rows)
    fechas = [i + 1 for i in range(h - 1, fin) if hasattr(rows[i][20], 'year')]
    if not fechas: continue
    f1 = fechas[0]
    while f1 < fin and hasattr(rows[f1][20], 'year'): f1 += 1   # solo la lista seguida de fechas del MOT
    blk.append((h, fin, fechas[0], f1))
wb.close()
def formula(r, f0, f1):
    v = lambda n: '_xlpm.' + n
    s, pm, f, m, d, c, t, cb, k = (v(x) for x in ('s', 'p', 'f', 'm', 'd', 'c', 't', 'cb', 'k'))
    return (f'IF($H{r}="","",_xlfn.LET({s},O{r},{pm},IFERROR(K{r}/R{r},N(N{r})),{f},$U${f0}:$U${f1},{m},$V${f0}:$V${f1},'
            f'{d},INT({s}-0.25),'
            f'{c},SUMIFS({m},{f},"<"&{d})+IFERROR(MIN(({s}-{d}-0.25)*1440,INDEX({m},MATCH({d},{f},0))),IF(INDEX({m},1)>0,({s}-{d}-0.25)*1440-1440,0)),'
            f'{t},{c}+{pm},{cb},SUMIFS({m},{f},"<="&{f}),{k},_xlfn.XMATCH({t}-0.000001,{cb},1),'
            f'IF({t}<=0,INDEX({f},1)+0.25+{t}/1440,INDEX({f},{k})+0.25+({t}-(INDEX({cb},{k})-INDEX({m},{k})))/1440)))')
def cum(e, f, m, d):
    # minuto de máquina acumulado (desde el día 1 a las 06:00) que corresponde a la fecha e
    return (f'SUMIFS({m},{f},"<"&{d})+IFERROR(MIN(({e}-{d}-0.25)*1440,INDEX({m},MATCH({d},{f},0))),'
            f'IF(INDEX({m},1)>0,({e}-{d}-0.25)*1440-1440,0))')
def formula_ini(r, f0, f1, cf, cr, primera):
    if primera: return f'IF($H{r}="","",$U${f0})'
    v = lambda n: '_xlpm.' + n
    e, f, m, d, x, cb, k = (v(z) for z in ('e', 'f', 'm', 'd', 'x', 'cb', 'k'))
    return (f'IF($H{r}="","",_xlfn.LET({e},P{r-1},{f},$U${f0}:$U${f1},{m},$V${f0}:$V${f1},{d},INT({e}-0.25),'
            f'{x},{cum(e, f, m, d)}+IF(M{r}="FAMILIA",{cf},IF(M{r}="REFERENCIA",{cr},0)),'
            f'{cb},SUMIFS({m},{f},"<="&{f}),{k},_xlfn.XMATCH({x}+0.000001,{cb},1),'
            f'IF({x}<0,INDEX({f},1)+0.25+{x}/1440,INDEX({f},{k})+0.25+({x}-(INDEX({cb},{k})-INDEX({m},{k})))/1440)))')
esc = lambda t: t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace(chr(34), "&quot;")
x = open(p, encoding='utf-8').read()
n = 0
if CON_INICIAL:
    for h, fin, f0, f1 in blk:
        primera = True
        for r in range(h + 1, fin + 1):
            mm = re.search(r'<c r="O%d"([^>]*?)>(<f t="array"[^>]*>([^<]*INDEX\(SECUENCIA[^<]*)</f>)(?:<v>[^<]*</v>|<v/>)?</c>' % r, x)
            if not mm: continue
            cc = re.findall(r'\$C\$\d+', mm.group(3)) or ['$C$6', '$C$8']
            st = re.search(r'\ss="(\d+)"', mm.group(1)); st = f' s="{st.group(1)}"' if st else ''
            new = f'<c r="O{r}"{st}><f>{esc(formula_ini(r, f0, f1, cc[0], cc[1], primera))}</f></c>'
            x = x[:mm.start()] + new + x[mm.end():]; primera = False
for h, fin, f0, f1 in blk:
    for r in range(h + 1, fin + 1):
        m = re.search(r'<c r="P%d"([^>]*?)>(<f t="array"[^>]*>[^<]*INDEX\(SECUENCIA[^<]*</f>)(?:<v>[^<]*</v>|<v/>)?</c>' % r, x)
        if not m: continue
        st = re.search(r'\ss="(\d+)"', m.group(1)); st = f' s="{st.group(1)}"' if st else ''
        new = f'<c r="P{r}"{st}><f>{formula(r, f0, f1).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace(chr(34), "&quot;")}</f></c>'
        x = x[:m.start()] + new + x[m.end():]; n += 1
if CON_INICIAL:
    # el tipo de cambio compara el FID sin espacios sobrantes ("FID-182 " = "FID-182"), como la herramienta
    x, nt = re.subn(r'IF\(([A-Z]+)(\d+)=([A-Z]+)(\d+),(&quot;|")REFERENCIA(&quot;|"),(&quot;|")FAMILIA(&quot;|")\)',
                    lambda q: f'IF(TRIM({q.group(1)}{q.group(2)})=TRIM({q.group(3)}{q.group(4)}),{q.group(5)}REFERENCIA{q.group(6)},{q.group(7)}FAMILIA{q.group(8)})', x)
    print('TIPO CAMBIO con TRIM:', nt)
open(p, 'w', encoding='utf-8').write(x)
w = open(f'{tmp}/xl/workbook.xml', encoding='utf-8').read()
w = re.sub(r'<calcPr([^>]*)/>', lambda mm: '<calcPr' + re.sub(r'\s(fullCalcOnLoad|calcCompleted)="[^"]*"', '', mm.group(1)) + ' fullCalcOnLoad="1"/>', w)
open(f'{tmp}/xl/workbook.xml', 'w', encoding='utf-8').write(w)
if 'xl/calcChain.xml' in names:
    os.remove(f'{tmp}/xl/calcChain.xml'); names.remove('xl/calcChain.xml')
    for fp, pat in ((f'{tmp}/xl/_rels/workbook.xml.rels', r'<Relationship [^>]*calcChain[^>]*/>'),
                    (f'{tmp}/[Content_Types].xml', r'<Override [^>]*calcChain[^>]*/>')):
        txt = open(fp, encoding='utf-8').read()          # leer ANTES de abrir para escribir
        open(fp, 'w', encoding='utf-8').write(re.sub(pat, '', txt))
if os.path.exists(dst): os.remove(dst)
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as z:
    for nn in names:
        if not nn.endswith('/'): z.write(f'{tmp}/{nn}', nn)
shutil.rmtree(tmp)
print('bloques', blk, 'celdas FECHA FINAL cambiadas', n)
limp = lambda t: '=' + t.replace('_xlfn.', '').replace('_xlpm.', '')
print('FECHA FINAL (P6):\n' + limp(formula(6, blk[0][2], blk[0][3])))
if CON_INICIAL: print('FECHA INICIAL (O6):\n' + limp(formula_ini(6, blk[0][2], blk[0][3], '$C$6', '$C$8', False)))
