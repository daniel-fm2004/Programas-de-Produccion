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

# columnas de MOVIMIENTOS según el encabezado del primer bloque (cambian entre versiones del Excel)
wb = openpyxl.load_workbook(src, read_only=True)
from openpyxl.utils import get_column_letter as CL
hdr = next(r for r in wb['MOVIMIENTOS'].iter_rows(min_row=1, max_row=60, values_only=True) if 'REFERENCIA' in r)
wb.close()
col = lambda name: CL(next(i for i, v in enumerate(hdr) if isinstance(v, str) and v.strip().upper().startswith(name)) + 1)
cREF, cTIPO, cINI, cFIN = col('REFERENCIA'), col('TIPO CAMBIO'), col('FECHA INICIAL'), col('FECHA FINAL')
cNUM = CL(hdr.index('REFERENCIA'))
print('columnas: #', cNUM, 'REF', cREF, 'TIPO', cTIPO, 'INICIAL', cINI, 'FINAL', cFIN)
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
    p = f'INDEX(SECUENCIA!${S}:${S},1,MATCH(MOVIMIENTOS!${cNUM}{r},SECUENCIA!${S}:${S},0)+5)'
    return (f'IF(${cREF}{r}="","",_xlfn.LET({s_},{cINI}{r},{p_},{p},{f_},{rf},{m_},{rm},{d_},INT({s_}-0.25),'
            f'{t_},{acumulado(s_)}+{p_},{a_fecha(t_, False)}))')


def f_inicial(r, rf, rm, cf, cr):
    return (f'IF(${cREF}{r}="","",_xlfn.LET({e_},{cFIN}{r-1},{f_},{rf},{m_},{rm},{d_},INT({e_}-0.25),'
            f'{x_},{acumulado(e_)}+IF({cTIPO}{r}="FAMILIA",{cf},IF({cTIPO}{r}="REFERENCIA",{cr},0)),{a_fecha(x_, True)}))')


CAMBIO = {}
esc = lambda t: t.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')
p = ruta_hoja('MOVIMIENTOS')
x = open(p, encoding='utf-8').read()
celda_any = r'<c r="%s%d"([^>]*?)(?:/>|>(.*?)</c>)'
nI = nF = 0
primera_de = {}   # fila resumen de SECUENCIA -> ya pasó la primera orden
quitados = set()  # fórmulas compartidas cuyo maestro se reemplaza
masters = {m.group(2): (m.group(1), m.group(3)) for m in re.finditer(
    r'<c r="([A-Z]+\d+)"[^>]*>(?:(?!</c>).)*?<f t="shared" ref="[^"]*" si="(\d+)"[^>]*>([^<]*)</f>', x, re.S)}
def reemplazar(colk, r, formula_txt):
    global x
    m = re.search(celda_any % (colk, r), x, re.S)
    if not m:
        return False
    fm = re.search(r'<f t="shared"[^>]*ref="[^"]*"[^>]*si="(\d+)"', m.group(0)) or re.search(r'<f t="shared" ref="[^"]*" si="(\d+)"', m.group(0))
    if fm:
        quitados.add(fm.group(1))
    st = re.search(r'\ss="(\d+)"', m.group(1))
    st = f' s="{st.group(1)}"' if st else ''
    x = x[:m.start()] + f'<c r="{colk}{r}"{st}><f>{esc(formula_txt)}</f></c>' + x[m.end():]
    return True
filas = sorted({int(n) for n in re.findall(r'<c r="%s(\d+)"' % cFIN, x)})
for r in filas:
    mf = re.search(celda_any % (cFIN, r), x, re.S)
    if not mf or not mf.group(2):
        continue
    ms = re.search(r'INDEX\(SECUENCIA!\$(\d+):', mf.group(2))
    if not ms or int(ms.group(1)) not in SEC:
        continue
    S = int(ms.group(1))
    d0, d1 = SEC[S]
    rf, rm = f'SECUENCIA!$B${d0}:$B${d1}', f'SECUENCIA!$D${d0}:$D${d1}'
    mi = re.search(celda_any % (cINI, r), x, re.S)
    cc = re.findall(r'\$C\$\d+', (mi.group(2) or '') if mi else '')
    if len(cc) < 2:
        cc = CAMBIO.get(S, ['$C$6', '$C$8'])
    CAMBIO[S] = cc[:2]
    nF += reemplazar(cFIN, r, f_final(r, S, rf, rm))
    # la primera orden de cada máquina arranca el primer día del mes a las 00:00 (primera fecha de SECUENCIA)
    fo = f'IF(${cREF}{r}="","",SECUENCIA!$B${d0})' if S not in primera_de else f_inicial(r, rf, rm, cc[0], cc[1])
    nI += reemplazar(cINI, r, fo)
    primera_de[S] = True
# hijos de fórmulas compartidas cuyo maestro se reemplazó (fuera de las filas de órdenes): fórmula explícita
from openpyxl.formula.translate import Translator
def hijo(m):
    ref, si = m.group(1), m.group(3)
    if si not in quitados or si not in masters:
        return m.group(0)
    mref, mf_ = masters[si]
    tf = Translator('=' + mf_.replace('&amp;', '&').replace('&quot;', '"').replace('&lt;', '<').replace('&gt;', '>'), origin=mref).translate_formula(ref)[1:]
    return m.group(0).replace(f'<f t="shared" si="{si}"/>', f'<f>{esc(tf)}</f>')
x, nh = re.subn(r'<c r="([A-Z]+\d+)"([^>]*)><f t="shared" si="(\d+)"/>', hijo, x)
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
print(f'FECHA FINAL ({cFIN}6):\n' + lim(f_final(6, S0, f'SECUENCIA!$B${SEC[S0][0]}:$B${SEC[S0][1]}', f'SECUENCIA!$D${SEC[S0][0]}:$D${SEC[S0][1]}')))
print(f'FECHA INICIAL ({cINI}6):\n' + lim(f_inicial(6, f'SECUENCIA!$B${SEC[S0][0]}:$B${SEC[S0][1]}', f'SECUENCIA!$D${SEC[S0][0]}:$D${SEC[S0][1]}', '$C$6', '$C$8')))
