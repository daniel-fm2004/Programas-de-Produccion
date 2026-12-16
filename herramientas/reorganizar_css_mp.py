# Paso único: reparte y comenta las hojas CSS de Materias primas (mismo orden = misma cascada).
import os, re, textwrap
D = '/home/claude/proyecto/materias-primas/estilos'
CAPAS = ('Las hojas 15 a 18 son capas de tema que se aplicaron después y SOBRESCRIBEN colores y espacios '
         'de las anteriores: si un estilo no cambia, revisar primero esas capas.')
A = 'archivo'
SPEC = {
'01-variables-y-base.css': [(1,A,'variables-y-base|Variables de color y reglas base: tipografía, botones (normal, primario, acento, ícono, pequeño, fantasma), campos y utilidades de texto. '+CAPAS),
  (1,'c','Variables'),(33,'c','Reglas base'),(43,'c','Botones'),(92,'c','Campos de texto y listas'),(101,'c','Utilidades: texto tenue, pequeño, números alineados a la derecha, píldoras')],
'02-barra-superior.css': [(1,A,'barra-superior|Barra superior: título, pestañas, acciones y menús desplegables.'),
  (2,'c','Barra'),(14,'c','Marca'),(41,'c','Pestañas'),(68,'c','Acciones y menús desplegables'),
  (116,A,'pantalla-inicial|Pantalla inicial: zona para arrastrar el .xlsm del mes.'),
  (138,A,'area-de-trabajo|Área de trabajo: tarjetas por máquina (KPI) y barra de herramientas con filtros.'),
  (141,'c','Tarjetas por máquina'),(190,'c','Barra de herramientas y filtros (chips)')],
'03-hojas-tipo-excel.css': [(1,A,'hojas-tablas|Hojas con aspecto de Excel: bloques por máquina, tabla .xl, bandas de encabezado y estados de fila (seleccionada, con error, movida, paro).'),
  (2,'c','Bloque por máquina'),(42,'c','Tabla tipo Excel'),(88,'c','Colores de las bandas de encabezado'),(103,'c','Columnas fijas'),(113,'c','Estados de fila'),(128,'c','Columna de secuencia con asa de arrastre'),(144,'c','Celdas calculadas, atenuadas, de descripción; filas de paro, hueco y "agregar"'),(180,'c','Destello al cambiar una fila'),
  (192,A,'celdas-editables|Celdas editables: clic para editar, Enter / Tab / Esc.'),
  (224,A,'gantt|Hoja GANTT: días (fin de semana, hoy, fuera del mes), barras de orden, fila de real y de paro.'),
  (291,'c','Etiquetas de estado, muestras de color y medidores'),
  (343,A,'movimientos|Hoja Movimientos: bloque con calendario de capacidad a la derecha y botones por fila.'),
  (387,A,'alimentacion|Hoja Alimentación: filas madre (macro) e hijas.'),
  (412,A,'arrastrar-ordenes|Arrastrar órdenes con clic sostenido: fantasma, línea de destino y bloque receptor.'),
  (462,A,'panel-de-alertas|Panel lateral de alertas: filtro por nivel y lista (error, aviso, info).'),
  (547,A,'ventanas-y-mensajes|Ventana modal, ventana "programar", mensajes, indicador "procesando", menú contextual y atajos.'),
  (684,A,'avance-de-ordenes|Barra de avance de cada orden (en curso, terminada, cerrada).'),
  (723,A,'cumplimiento|Hoja Cumplimiento: tarjetas, medidores y marcas de bien / mal.'),
  (796,A,'fuentes-sap|Panel de fuentes de SAP: tarjetas, interruptores y porcentaje grande.'),
  (922,A,'alimentacion-del-gantt|Alimentación del GANTT: órdenes madre (SE) y su reparto a las hijas.')],
'04-barra-lateral.css': [(1,A,'barra-lateral|Barra lateral izquierda: pestañas y fuentes de datos (programa, ZP11N2, pedidos). Se puede contraer (body.navmin).'),
  (2,'c','Ancho de la barra'),(55,'c','Pestañas'),(92,'c','Fuentes de datos'),(149,'c','Barra contraída: solo íconos'),(174,'c','Ajustes del encabezado y del cajón de alertas con la barra')],
'05-pedidos.css': [(1,A,'pedidos|Hoja Pedidos de clientes: resumen, botones de acción por pedido y ventana emergente.')],
'06-tema-colores-por-maquina.css': [(1,A,'tema-colores-por-maquina|CAPA DE TEMA 1: un color por máquina (atributos data-mk / data-m / data-mf) y estilo general más vivo.')],
'07-tema-naranja-claro.css': [(1,A,'tema-naranja-claro|CAPA DE TEMA 2: tema naranja claro (sobrescribe la capa 1).')],
'08-paleta-sobria.css': [(1,A,'paleta-sobria|CAPA DE TEMA 3: paleta sobria de naranjas planos; las máquinas quedan solo como acento.')],
'09-pulido-visual.css': [(1,A,'pulido-visual|CAPA DE TEMA 4: más espacio y menos ruido visual (tarjetas compactas, tablas livianas, scroll fino).')],
'10-seguimiento-y-schedule-adherence.css': [(1,A,'seguimiento-y-schedule-adherence|Indicadores compartidos con los otros programas: máquina fuera del indicador, alertas, tablero diario del S.A y ventana "¿cómo se calcula?".'),
  (1,'c','Máquina que no afecta indicadores'),(9,'c','Alertas'),(41,'c','Resumen del S.A'),(65,'c','Tablero diario: una columna por día y una tarjeta por orden'),(132,'c','Ventana "¿cómo se calcula?"')],
}
salida, actual = [], None
for f in sorted(SPEC):
    L = open(os.path.join(D, f)).read().rstrip('\n').split('\n')
    marcas = {}
    for n, k, txt in SPEC[f]: marcas.setdefault(n, []).append((k, txt))
    for i, linea in enumerate(L, 1):
        es_titulo = bool(re.match(r'^/\*.*\*/$', linea)) and not linea.startswith('/* ──')
        for k, txt in marcas.get(i, []):
            if k == A:
                nombre, desc = txt.split('|', 1)
                actual = [nombre, desc, []]; salida.append(actual)
            else:
                actual[2] += ['', f'/* ── {txt} ── */']
        if es_titulo:
            if i in marcas: continue                       # lo reemplaza el encabezado o comentario nuevo
            t = re.sub(r'^/\*[\s=-]*|[\s=-]*\*/$', '', linea).strip()
            actual[2] += ['', f'/* ── {t[0].upper() + t[1:]} ── */']; continue
        actual[2].append(linea)
for n in [x for x in os.listdir(D) if x.endswith('.css')]: os.remove(os.path.join(D, n))
for i, (nombre, desc, ls) in enumerate(salida, 1):
    arch = f'{i:02d}-{nombre}.css'
    cab = f'/* ═══ {arch} ═══\n' + textwrap.fill(desc, 100, initial_indent=' * ', subsequent_indent=' * ') + '\n */\n'
    while ls and not ls[0].strip(): ls.pop(0)
    open(os.path.join(D, arch), 'w').write(cab + '\n'.join(ls) + '\n')
print([f'{i:02d}-{s[0]}' for i, s in enumerate(salida, 1)])
