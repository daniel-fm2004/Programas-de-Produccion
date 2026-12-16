# Divide ProgramadorMP.html (Materias primas) en módulos, sin cambiar el orden del código.
import os, re, json
SRC = '/home/claude/mp/ProgramadorMP_backup4.html'
DST = '/home/claude/proyecto/materias-primas'
L = open(SRC, encoding='utf-8').read().split('\n')
CSS = [('01-variables-y-base.css', 11, 34), ('02-barra-superior.css', 35, 75), ('03-hojas-tipo-excel.css', 76, 276),
       ('04-barra-lateral.css', 277, 313), ('05-pedidos.css', 314, 344), ('06-tema-colores-por-maquina.css', 345, 521),
       ('07-tema-naranja-claro.css', 522, 586), ('08-paleta-sobria.css', 587, 676), ('09-pulido-visual.css', 677, 785),
       ('10-seguimiento-y-schedule-adherence.css', 786, 795)]
JS = [
 ('motor/fechas-y-utilidades.js', 896, 943), ('motor/zip.js', 944, 1012), ('motor/xml-hojas-excel.js', 1013, 1131),
 ('motor/constantes-del-modelo.js', 1132, 1150), ('motor/modelo-plan.js', 1151, 1380), ('motor/simulacion-secuencia.js', 1381, 1423),
 ('motor/validaciones.js', 1424, 1483), ('motor/copia-exacta-excel.js', 1484, 1619), ('motor/importar-pedidos.js', 1620, 1658),
 ('motor/guardado-automatico.js', 1659, 1699), ('motor/sesion.js', 1700, 2201), ('motor/fachada-engine.js', 2202, 2303),
 ('motor/zp11n2-y-vinculo-sap.js', 2304, 2562),
 ('interfaz/utilidades.js', 2563, 2588), ('interfaz/api-y-mensajes.js', 2589, 2637), ('interfaz/estado.js', 2638, 2680),
 ('indicadores/ajustes-compartidos.js', 2681, 2699), ('indicadores/seguimiento.js', 2700, 2745),
 ('indicadores/schedule-adherence.js', 2746, 2838), ('indicadores/seguimiento-y-alertas.js', 2839, 2875),
 ('indicadores/actualizar.js', 2876, 2885), ('indicadores/lectura-mhtml.js', 2886, 2900), ('hojas/reporte-cdi.js', 2901, 2980),
 ('interfaz/kpis-y-barra.js', 2981, 3000), ('interfaz/celdas-editables.js', 3001, 3057), ('interfaz/arrastrar-ordenes.js', 3058, 3152),
 ('interfaz/menu-contextual.js', 3153, 3195), ('interfaz/popover-programar.js', 3196, 3295), ('interfaz/barra-de-avance.js', 3296, 3313),
 ('hojas/cumplimiento.js', 3314, 3370), ('hojas/gantt.js', 3371, 3458), ('hojas/alimentacion.js', 3459, 3657),
 ('hojas/movimientos.js', 3658, 3718), ('hojas/pedidos-clientes.js', 3719, 3883), ('interfaz/barra-lateral-sap.js', 3884, 3917),
 ('interfaz/alertas.js', 3918, 3928), ('interfaz/escenarios.js', 3929, 3953), ('archivo/abrir-y-exportar.js', 3954, 3992),
 ('archivo/guardado-automatico.js', 3993, 4010), ('hojas/historial.js', 4011, 4074), ('principal.js', 4075, 4109)]
prev = 895
for f, a, b in JS: assert a == prev + 1, (f, a, prev); prev = b
assert [c[1] for c in CSS][0] == 11 and all(CSS[i][2] + 1 == CSS[i+1][1] for i in range(len(CSS)-1))
def limpiar(ls):
    out = []; i = 0
    while i < len(ls):
        s = ls[i]
        if s.startswith('/* ====') and not s.rstrip().endswith('*/'):           # bloque de título multilínea
            while not ls[i].rstrip().endswith('*/'): i += 1
            i += 1; continue
        if s.strip() == '"use strict";': i += 1; continue                         # directiva repetida (solo vale la primera)
        if i == 0 and re.match(r'^// (=|-){6,}', s): i += 1; continue             # marcador de sección (lo reemplaza el encabezado)
        out.append(s); i += 1
    while out and not out[0].strip(): out.pop(0)
    while out and not out[-1].strip(): out.pop()
    return out
os.makedirs(DST + '/estilos', exist_ok=True)
for f, a, b in CSS: open(f'{DST}/estilos/{f}', 'w').write('\n'.join(L[a-1:b]) + '\n')
for f, a, b in JS:
    p = f'{DST}/js/{f}'; os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'w').write('\n'.join(limpiar(L[a-1:b])) + '\n')
json.dump({'head': L[0:9], 'markup': L[797:893], 'css': [c[0] for c in CSS], 'js': [j[0] for j in JS]}, open('/tmp/mp_meta.json', 'w'), ensure_ascii=False)
print('ok')
