# Divide la plantilla monolítica app.html en módulos (paso único de la reorganización).
import re, os, json
SRC = '/home/claude/app_v29_backup.html'
DST = '/home/claude/proyecto/programa'
L = open(SRC, encoding='utf-8').read().split('\n')
line = lambda a, b: L[a-1:b]          # rango inclusivo, numeración 1-based

CSS = [  # (archivo, desde, hasta) — en el mismo orden del original (la cascada CSS depende del orden)
 ('01-variables-y-base.css', 9, 23), ('02-encabezado-y-menus.css', 24, 56), ('03-estructura-y-barra-lateral.css', 57, 80),
 ('04-componentes-comunes.css', 81, 112), ('05-calendario-zp11n.css', 113, 124), ('06-tira-de-dias.css', 125, 134),
 ('07-mot.css', 135, 159), ('08-paro-negativo-y-cdi.css', 160, 171), ('09-seguimiento-e-historico.css', 172, 182),
 ('10-schedule-adherence.css', 183, 214), ('11-variaciones.css', 215, 226), ('12-alimentacion.css', 227, 250),
 ('13-gantt.css', 251, 301), ('14-movimientos.css', 302, 343), ('15-indicadores-y-tablas.css', 344, 370),
 ('16-formularios-y-modales.css', 371, 407)]

JS = [  # (archivo, [rangos]) — orden de ensamblado
 ('nucleo/utilidades.js', [(498, 582), (1885, 1885)]),
 ('nucleo/estado.js', [(583, 694)]),
 ('nucleo/meses.js', [(1924, 1947), (2887, 2907)]),
 ('nucleo/motor.js', [(695, 848)]),
 ('interfaz/render.js', [(849, 902)]),
 ('interfaz/modal.js', [(2795, 2811)]),
 ('interfaz/modales-ordenes.js', [(2812, 2886)]),
 ('vistas/gantt.js', [(903, 1033)]),
 ('vistas/alimentacion.js', [(1034, 1098)]),
 ('vistas/movimientos.js', [(1099, 1214)]),
 ('vistas/movimientos-tapas-wipes.js', [(3367, 3447)]),
 ('vistas/cumplimiento.js', [(1215, 1388)]),
 ('vistas/variaciones/volumen.js', [(1389, 1436)]),
 ('vistas/variaciones/reparto.js', [(1485, 1509)]),
 ('vistas/variaciones/historico.js', [(1510, 1634)]),
 ('vistas/variaciones/pagina.js', [(1635, 1652)]),
 ('vistas/variaciones/formulario.js', [(1719, 1768), (1787, 1802)]),
 ('vistas/variaciones/balanceo.js', [(1653, 1718)]),
 ('vistas/variaciones/tablas.js', [(1803, 1846), (1886, 1886)]),
 ('vistas/variaciones/ejecucion.js', [(1847, 1875)]),
 ('vistas/variaciones/resaltado.js', [(1876, 1884)]),
 ('vistas/novedades.js', [(1888, 1923)]),
 ('vistas/datos.js', [(1968, 2005)]),
 ('vistas/mot.js', [(2006, 2063)]),
 ('vistas/schedule-adherence.js', [(2156, 2380), (2469, 2475)]),
 ('vistas/ruedas-y-ciclos.js', [(2381, 2468)]),
 ('vistas/reporte-cdi.js', [(2476, 2566)]),
 ('vistas/seguimiento.js', [(2567, 2749)]),
 ('vistas/configuracion.js', [(2750, 2794)]),
 ('datos-sap/mb51.js', [(2064, 2155)]),
 ('datos-sap/zp11n-carga.js', [(2959, 3269)]),
 ('datos-sap/zp11n-verificacion.js', [(1437, 1484)]),
 ('datos-sap/zp11n-archivos.js', [(1948, 1967)]),
 ('excel/importar.js', [(3270, 3296)]),
 ('excel/actualizar.js', [(3297, 3332)]),
 ('excel/importar-datos.js', [(3333, 3366)]),
 ('excel/importar-absorbentes-wipes.js', [(3448, 3581)]),
 ('excel/importar-tampones.js', [(3582, 3656)]),
 ('excel/exportar-resumen.js', [(3657, 3802)]),
 ('excel/xml-plantilla.js', [(3803, 3909)]),
 ('excel/exportar-original.js', [(3910, 4164)]),
 ('archivo/guardar-abrir.js', [(2908, 2958)]),
 ('interfaz/eventos.js', [(1769, 1786), (4165, 4374)]),
 ('principal.js', [(4375, 4410)]),
]
DROP = {497, 1887}
used = {}
for f, rs in JS:
    for a, b in rs:
        for i in range(a, b+1):
            assert i not in used, (i, f, used.get(i)); used[i] = f
miss = [i for i in range(497, 4411) if i not in used and i not in DROP]
assert not miss, miss[:20]
cu = set()
for f, a, b in CSS:
    for i in range(a, b+1): assert i not in cu; cu.add(i)
assert cu == set(range(9, 408))

def strip_banner(lines):
    """Quita los títulos /* ===== */ del monolito (cada archivo lleva su propio encabezado)."""
    out, i = [], 0
    while i < len(lines):
        if lines[i].startswith('/* ====='):
            j = i
            while not lines[j].rstrip().endswith('===== */'): j += 1
            i = j + 1; continue
        out.append(lines[i]); i += 1
    while out and not out[0].strip(): out.pop(0)
    while out and not out[-1].strip(): out.pop()
    return out

os.makedirs(DST + '/estilos', exist_ok=True)
for f, a, b in CSS:
    open(f'{DST}/estilos/{f}', 'w').write('\n'.join(line(a, b)) + '\n')
for f, rs in JS:
    p = f'{DST}/js/{f}'; os.makedirs(os.path.dirname(p), exist_ok=True)
    body = []
    for a, b in rs:
        if body: body.append('')
        body += line(a, b)
    open(p, 'w').write('\n'.join(strip_banner(body)) + '\n')
json.dump({'css': [c[0] for c in CSS], 'js': [j[0] for j in JS], 'head': line(1, 7), 'markup': line(409, 495)}, open('/tmp/split_meta.json', 'w'), ensure_ascii=False, indent=1)
print('ok', len(JS), 'módulos JS,', len(CSS), 'hojas CSS')
