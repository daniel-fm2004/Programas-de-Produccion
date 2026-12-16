# Paso único: reparte y comenta las hojas CSS de la plantilla (mismo orden de reglas = misma cascada).
import os, re
D = '/home/claude/proyecto/programa/estilos'
SPEC = {  # archivo original: [(línea, 'archivo'|'c', texto)]
'01-variables-y-base.css': [(1,'archivo','01-variables-y-base.css|Paleta de colores y reglas base. Las variables (--nombre) se usan en todas las hojas: cambiar un color aquí lo cambia en toda la aplicación. Al construir, los tonos rosados se convierten al color de cada línea (morado Absorbentes, verde Wipes).'),
  (1,'c','Variables de color y medidas'),(27,'c','Reglas base: tamaño de caja, página completa, tipografía y controles de formulario')],
'02-encabezado-y-menus.css': [(1,'archivo','02-encabezado-y-menus.css|Barra superior de la aplicación: marca de la línea, mes activo, estado de guardado, botones y menús desplegables.'),
  (2,'c','Barra superior'),(16,'c','Marca: logo, nombre de la línea y nombre editable del espacio de trabajo'),(54,'c','Indicador "Guardado" (punto verde / pendiente)'),(72,'c','Botones del encabezado'),(100,'c','Menús desplegables (Más opciones, meses)'),(119,'c','Lista de meses guardados'),(159,'c','Etiquetas de novedades y de archivos ZP11N (dentro de ventanas)'),(186,'c','Opciones del menú "Más opciones"')],
'03-estructura-y-barra-lateral.css': [(1,'archivo','03-estructura-y-barra-lateral.css|Distribución de la pantalla: barra lateral fija a la izquierda y área de trabajo a la derecha.'),(1,'c','Distribución en dos columnas'),(6,'c','Barra lateral'),(27,'c','Pestañas (la activa lleva una marca a la izquierda)'),(80,'c','Filtro de máquinas (chips)'),(113,'c','Botones Cargar ZP11N / Cargar BD / Descargar Excel'),(157,'c','Área de trabajo')],
'04-componentes-comunes.css': [(1,'archivo','04-componentes-comunes.css|Piezas reutilizadas por todas las pestañas: títulos, barras de herramientas, botones, selectores segmentados, tarjetas, etiquetas de estado y leyendas.'),
  (1,'c','Título de cada pestaña'),(8,'c','Barra de herramientas y botones (.btn normal, primario, fantasma, pequeño, peligro)'),(54,'c','Selector segmentado (botones unidos, uno activo)'),(75,'c','Tarjetas (encabezado + cuerpo)'),(100,'c','Textos auxiliares y etiquetas de estado: verde = bien, rojo = mal, ámbar = atención, azul = información'),(151,'c','Leyendas de colores')],
'05-calendario-zp11n.css': [(1,'archivo','05-calendario-zp11n.css|Ventana de carga de la ZP11N: pasos, resumen y calendario con los días que trae el archivo (para elegir el rango a cargar).')],
'06-tira-de-dias.css': [(1,'archivo','06-tira-de-dias.css|Pestaña Alimentación: tira de días para elegir qué fecha digitar (gris = futuro, borde = sábado-domingo-lunes que se digitan a mano).'),(64,'c','Valores negativos y celdas con fórmula del real (Tampones)')],
'07-mot.css': [(1,'archivo','07-mot.css|Pestaña MOT: calendario de minutos disponibles por máquina y día (gris = sin turno, rojo = paro programado).'),
  (49,'c','Botón extra pequeño (lo usan MOT y el control de tapas)'),
  (54,'archivo','08-movimientos-tapas-wipes.css|Wipes · Movimientos: tarjeta de control de tapas (parámetros, requerimiento por orden y faltantes) y columnas de DATOS por orden.'),
  (135,'c','Estado de las tapas por orden: falta (rojo) / parcial (ámbar)'),
  (147,'archivo','09-ruedas-y-ciclos.css|Ventana Ruedas y ciclos: reglas por máquina (con quién se puede balancear, qué solo admite aumentos).'),
  (175,'archivo','10-variaciones-balanceo.css|Variaciones · Balanceo de línea: interruptor, dos paneles (una máquina cada uno), capacidad disponible, órdenes bloqueadas por CTEC y resumen del balanceo.'),
  (233,'c','Filas: bloqueada (OP en cierre técnico) / seleccionada para balancear'),
  (259,'archivo','11-movimientos-columnas-datos.css|Movimientos: columnas de rueda/ciclo y de datos que cambiaron respecto al Excel.')],
'08-paro-negativo-y-cdi.css': [(1,'archivo','12-paro-negativo.css|Celda de paro negativo (horas a favor) en el GANTT.'),
  (9,'archivo','13-reporte-cdi.css|Pestaña Reporte CDI: matriz máquina × día con columnas fijas a la izquierda (stk = sticky) y filas de máquina / referencia / total.')],
'09-seguimiento-e-historico.css': [(1,'archivo','14-seguimiento.css|Pestaña Seguimiento y alertas: tabla por máquina y tarjetas de alerta (alta = rojo, media = ámbar, info = azul).'),
  (39,'archivo','15-historico-variaciones.css|Histórico de variaciones: fila abierta, eventos y línea de tiempo con puntos de color por tipo de evento.')],
'10-schedule-adherence.css': [(1,'archivo','16-schedule-adherence.css|Pestaña Schedule Adherence: semanas, alertas "Ojo planta", ventana "¿Cómo se calcula?", niveles general/familia/máquina y tablero diario con una tarjeta por orden.'),
  (2,'c','Selector de semanas (en curso / futura)'),(13,'c','Avisos de la semana'),(35,'c','Ventana "¿Cómo se calcula?" (explicación paso a paso de atrasos y adelantos)'),(155,'c','Alertas "Ojo planta"'),(177,'c','Tabla de niveles: general (negrita) y familia'),(184,'c','Contadores cumple / incumple / en riesgo'),(203,'c','Tablero diario: una columna por día y una tarjeta por orden (verde cumple, rojo incumple, ámbar en riesgo, gris excluida)'),(278,'c','Máquinas que no afectan los indicadores (casilla desmarcada)'),(284,'c','Botones de semana con su estado (cerrada / lista)'),(315,'c','Tabla de detalle')],
'11-variaciones.css': [(1,'archivo','17-variaciones.css|Pestaña Variaciones y su resaltado en Movimientos y GANTT.')],
'12-alimentacion.css': [(1,'archivo','18-alimentacion.css|Pestaña Alimentación: tabla programado vs real por orden y día. Colores de la celda real: azul = viene de ZP11N, ámbar = digitado a mano, rojo = falta dato.')],
'13-gantt.css': [(1,'archivo','19-gantt.css|Pestaña GANTT: tabla con columnas fijas (stk) y una columna por día. Filas por orden: plan (pl), real (rc), razón (rz); al final capacidad (cap) y totales (tot).'),
  (2,'c','Contenedor y encabezados de tres filas'),(50,'c','Encabezados por grupo de columnas'),(65,'c','Columnas fijas a la izquierda (orden, OP, referencia…)'),(89,'c','Descripción, números y etiquetas'),(106,'c','Celdas de día: fin de semana, hoy y fuera del mes'),(129,'c','Plan: alistamiento (setup, con raya) y paro'),(148,'c','Fila de plan (rp) y fila de real (rr)'),(154,'c','Real: digitado, de ZP11N (azul), manual (ámbar), cumple / bajo'),(185,'c','OP corregida'),(204,'c','Razón del árbol de pérdidas'),(211,'c','Fila de capacidad (paro / sin capacidad) y totales'),(237,'c','Marcas de bien / mal y tipo de orden'),(251,'c','Grupos de columnas que se pueden ocultar (previsto, real, indicadores)'),(260,'c','Ícono de advertencia')],
'14-movimientos.css': [(1,'archivo','20-movimientos.css|Pestaña Movimientos: tabla de secuencia por máquina (arrastrar para reordenar), celdas editables, calendario de capacidad y ocupación.'),
  (1,'c','Tabla de secuencia y efecto de arrastre'),(44,'c','Asa de arrastre y celdas editables'),(79,'c','Anchos de columna (OP, referencia, cajas, cambio)'),(91,'c','Zona para soltar cuando la máquina no tiene órdenes'),(103,'c','Calendario de capacidad por día (fin de semana, paro, sin capacidad, fuera del mes)'),(166,'c','Desplegable del calendario'),(185,'c','Barra de ocupación de la máquina'),(199,'c','Botones con ícono (editar, eliminar)')],
'15-indicadores-y-tablas.css': [(1,'archivo','21-indicadores-graficas-y-tablas.css|Tarjetas de indicadores (KPI), tablas estándar (.t), gráficas SVG y tooltip.'),
  (2,'c','Tarjetas de indicadores'),(33,'c','Tabla estándar'),(77,'c','Cuadrícula de dos columnas y gráficas'),(116,'c','Tooltip que sigue al mouse'),(137,'c','Marca ✓ / ✗')],
'16-formularios-y-modales.css': [(1,'archivo','22-formularios-y-modales.css|Ventanas emergentes, formularios, mensajes breves (toast), tablas de configuración y la versión para imprimir.'),
  (2,'c','Ventana emergente (overlay + modal)'),(47,'c','Formularios: campos, ayudas y notas'),(104,'c','Mensaje breve en la esquina'),(125,'c','Tablas de configuración y matriz de cambios (mx)'),(168,'c','Zona para arrastrar archivos y vista previa del mapeo de columnas'),(207,'c','Impresión: oculta barras y botones')],
}
ORDEN = sorted(SPEC)
salida = {}  # archivo nuevo -> líneas
actual = None
for f in ORDEN:
    L = open(os.path.join(D, f)).read().rstrip('\n').split('\n')
    marcas = {}
    for n, k, txt in SPEC[f]: marcas.setdefault(n, []).append((k, txt))
    for i, linea in enumerate(L, 1):
        for k, txt in marcas.get(i, []):
            if k == 'archivo':
                nombre, desc = txt.split('|', 1)
                actual = nombre; salida[actual] = [f'/* {nombre}', ' * ' + desc, ' */']
            else:
                salida[actual] += ['', f'/* ── {txt} ── */']
        if re.match(r'^/\* -{5,} .* -{5,} \*/$', linea): continue   # títulos viejos
        salida[actual].append(linea)
for n in [x for x in os.listdir(D) if x.endswith('.css')]: os.remove(os.path.join(D, n))
for n, ls in salida.items():
    open(os.path.join(D, n), 'w').write('\n'.join(ls) + '\n')
print(list(salida))
