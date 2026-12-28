"""Fechas de MOVIMIENTOS (Wipes) calculadas como la herramienta, SIN desligarse de la hoja SECUENCIA.

SECUENCIA no se toca. MOVIMIENTOS sigue leyendo de ella:
  - el MOT de cada día  → SECUENCIA columna D (MOTD) con sus fechas de la columna B;
  - los minutos de producción de la orden → la fila resumen de SECUENCIA (+5, como la columna TIEMPO);
  - el inicio de la primera orden de cada máquina → la fila resumen de SECUENCIA (+1), fórmula original.
Cambian dos fórmulas:
  FECHA INICIAL (desde la 2.ª orden) = FECHA FINAL de la orden anterior + cambio (familia / referencia), contando
                  el cambio solo en minutos de MOT (si cae fuera de turno, sigue al día siguiente a las 06:00);
  FECHA FINAL   = FECHA INICIAL + minutos de producción, contados sobre el MOT de cada día (día de 06:00 a 06:00;
                  antes de las 06:00 del día 1 solo si ese día tiene MOT).
Además el TIPO CAMBIO compara el FID sin espacios sobrantes.
Uso: python fechas_movimientos.py ENTRADA.xlsm SALIDA.xlsm
"""
import re, sys, zipfile, shutil, os, openpyxl

src, dst = sys.argv[1], sys.argv[2]
tmp = dst + '.d'
shutil.rmtree(tmp, ignore_errors=True)
with zipfile.ZipFile(src) as z:
    names = z.namelist()
    z.extractall(tmp)


def ruta_hoja(nombre):
    wbx = open(f'{tmp}/xl/workbook.xml', encoding='utf-8').read()
    rels = open(f'{tmp}/xl/_rels/workbook.xml.rels', encoding='utf-8').read()
    rid = re.search(r'<sheet [^>]*name="%s"[^>]*r:id="([^"]+)"' % re.escape(nombre), wbx).group(1)
    m = (re.search(r'<Relationship [^>]*Id="%s"[^>]*Target="([^"]+)"' % rid, rels)
         or re.search(r'<Relationship [^>]*Target="([^"]+)"[^>]*Id="%s"' % rid, rels))
    return f'{tmp}/xl/' + m.group(1).replace('/xl/', '').lstrip('/')


# filas de días de cada bloque de SECUENCIA, por su fila resumen
wb = openpyxl.load_workbook(src, read_only=True)
colB = [r[0] for r in wb['SECUENCIA'].iter_rows(min_row=1, min_col=2, max_col=2, values_only=True)]
wb.close()
SEC = {}
for i, v in enumerate(colB, 1):
    if v == 'DIA MES':
        t = i - 1
        S = next((k for k in range(i + 1, min(i + 120, len(colB) + 1)) if colB[k - 1] == f'=B{t}'), None)
        if S:
            SEC[S] = (i + 1, S - 2)

L = lambda n: '_xlpm.' + n
f_, m_, d_, e_, s_, p_, c_, t_, x_, cb_, k_ = (L(z) for z in ('f', 'm', 'd', 'e', 's', 'p', 'c', 't', 'x', 'cb', 'k'))


def acumulado(fecha):
    # minuto de MOT acumulado (desde las 06:00 del día 1) que corresponde a una fecha y hora
    return (f'SUMIFS({m_},{f_},"<"&{d_})+IFERROR(MIN(({fecha}-{d_}-0.25)*1440,INDEX({m_},MATCH({d_},{f_},0))),'
            f'IF(INDEX({m_},1)>1,({fecha}-{d_}-0.25)*1440-1440,0))')


def a_fecha(v, inicio):
    # minuto de MOT acumulado → fecha y hora (inicio: salta al día siguiente con MOT; fin: se queda en el día)
    eps = '+0.000001' if inicio else '-0.000001'
    return (f'{cb_},SUMIFS({m_},{f_},"<="&{f_}),{k_},_xlfn.XMATCH({v}{eps},{cb_},1),'
            f'IF({v}<{"0" if inicio else "=0"},INDEX({f_},1)+0.25+{v}/1440,'
            f'INDEX({f_},{k_})+0.25+({v}-(INDEX({cb_},{k_})-INDEX({m_},{k_})))/1440)')


def f_final(r, S, rf, rm):
    p = f'INDEX(SECUENCIA!${S}:${S},1,MATCH(MOVIMIENTOS!$G{r},SECUENCIA!${S}:${S},0)+5)'
    return (f'IF($H{r}="","",_xlfn.LET({s_},O{r},{p_},{p},{f_},{rf},{m_},{rm},{d_},INT({s_}-0.25),'
            f'{t_},{acumulado(s_)}+{p_},{a_fecha(t_, False)}))')


def f_inicial(r, rf, rm, cf, cr):
    return (f'IF($H{r}="","",_xlfn.LET({e_},P{r-1},{f_},{rf},{m_},{rm},{d_},INT({e_}-0.25),'
            f'{x_},{acumulado(e_)}+IF(M{r}="FAMILIA",{cf},IF(M{r}="REFERENCIA",{cr},0)),{a_fecha(x_, True)}))')


esc = lambda t: t.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')
p = ruta_hoja('MOVIMIENTOS')
x = open(p, encoding='utf-8').read()
celda = r'<c r="%s%d"([^>]*?)>(<f t="array"[^>]*>([^<]*INDEX\(SECUENCIA[^<]*)</f>)(?:<v>[^<]*</v>|<v/>)?</c>'
nI = nF = 0
primera_de = {}   # fila resumen de SECUENCIA -> ya pasó la primera orden
filas = sorted({int(n) for n in re.findall(r'<c r="P(\d+)"', x)})
for r in filas:
    mf = re.search(celda % ('P', r), x)
    if not mf:
        continue
    S = int(re.search(r'SECUENCIA!\$(\d+):', mf.group(3)).group(1))
    if S not in SEC:
        continue
    d0, d1 = SEC[S]
    rf, rm = f'SECUENCIA!$B${d0}:$B${d1}', f'SECUENCIA!$D${d0}:$D${d1}'
    st = re.search(r'\ss="(\d+)"', mf.group(1))
    st = f' s="{st.group(1)}"' if st else ''
    x = x[:mf.start()] + f'<c r="P{r}"{st}><f>{esc(f_final(r, S, rf, rm))}</f></c>' + x[mf.end():]
    nF += 1
    mi = re.search(celda % ('O', r), x)
    if mi and S in primera_de:          # la primera orden conserva su fórmula original (inicio de SECUENCIA)
        cc = re.findall(r'\$C\$\d+', mi.group(3)) or ['$C$6', '$C$8']
        st = re.search(r'\ss="(\d+)"', mi.group(1))
        st = f' s="{st.group(1)}"' if st else ''
        x = x[:mi.start()] + f'<c r="O{r}"{st}><f>{esc(f_inicial(r, rf, rm, cc[0], cc[1]))}</f></c>' + x[mi.end():]
        nI += 1
    primera_de[S] = True
# TIPO CAMBIO: FID sin espacios sobrantes ("FID-182 " = "FID-182")
x, nT = re.subn(r'IF\(([A-Z]+)(\d+)=([A-Z]+)(\d+),(&quot;|")REFERENCIA(&quot;|"),(&quot;|")FAMILIA(&quot;|")\)',
                lambda q: f'IF(TRIM({q.group(1)}{q.group(2)})=TRIM({q.group(3)}{q.group(4)}),{q.group(5)}REFERENCIA{q.group(6)},{q.group(7)}FAMILIA{q.group(8)})', x)
open(p, 'w', encoding='utf-8').write(x)

# recalcular al abrir; sin calcChain viejo
wbp = f'{tmp}/xl/workbook.xml'
w = open(wbp, encoding='utf-8').read()
w = re.sub(r'<calcPr([^>]*)/>', lambda q: '<calcPr' + re.sub(r'\s(fullCalcOnLoad|calcCompleted)="[^"]*"', '', q.group(1)) + ' fullCalcOnLoad="1"/>', w)
open(wbp, 'w', encoding='utf-8').write(w)
if 'xl/calcChain.xml' in names:
    os.remove(f'{tmp}/xl/calcChain.xml')
    names.remove('xl/calcChain.xml')
    for fp, pat in ((f'{tmp}/xl/_rels/workbook.xml.rels', r'<Relationship [^>]*calcChain[^>]*/>'),
                    (f'{tmp}/[Content_Types].xml', r'<Override [^>]*calcChain[^>]*/>')):
        txt = open(fp, encoding='utf-8').read()
        open(fp, 'w', encoding='utf-8').write(re.sub(pat, '', txt))
if os.path.exists(dst):
    os.remove(dst)
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as z:
    for n in names:
        if not n.endswith('/'):
            z.write(f'{tmp}/{n}', n)
shutil.rmtree(tmp)
print(f'FECHA FINAL: {nF} celdas · FECHA INICIAL: {nI} celdas · TIPO CAMBIO con TRIM: {nT}')
lim = lambda t: '=' + t.replace('_xlfn.', '').replace('_xlpm.', '')
S0 = min(SEC)
print('FECHA FINAL (P6):\n' + lim(f_final(6, S0, f'SECUENCIA!$B${SEC[S0][0]}:$B${SEC[S0][1]}', f'SECUENCIA!$D${SEC[S0][0]}:$D${SEC[S0][1]}')))
print('FECHA INICIAL (O6):\n' + lim(f_inicial(6, f'SECUENCIA!$B${SEC[S0][0]}:$B${SEC[S0][1]}', f'SECUENCIA!$D${SEC[S0][0]}:$D${SEC[S0][1]}', '$C$6', '$C$8')))
