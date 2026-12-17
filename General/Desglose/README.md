# Programa de producción · General (líneas de negocio)

Esta carpeta es el programa general para líneas de negocio nuevas, separado en archivos y orientado a objetos. **Se abre con doble clic en `../Programa_General.html`** (Edge o Chrome), sin internet ni instalación. Esa página es corta: solo carga los estilos, la configuración, las librerías y el código de esta carpeta, así que un cambio aquí se ve al volver a abrirla. La carpeta `Desglose/` debe estar siempre al lado de `Programa_General.html`.

## Estructura

```
Desglose/
├── estilos.css         TODOS los estilos en un solo archivo (con los colores de la línea)
├── icono.svg
├── configuracion/
│   ├── linea.js        reglas base; las máquinas NO van aquí (se arman en el programa)
│   ├── semilla.js      mes vacío con que arranca la primera vez
├── librerias/          SheetJS (leer Excel), JSZip (abrir el Excel por dentro), ExcelJS (crear Excel)
└── js/
    ├── nucleo/         utilidades.js · estado.js · motor.js
    ├── interfaz/       interfaz.js · eventos.js
    ├── vistas/         una clase por pestaña (gantt, movimientos, cumplimiento, variaciones, mot…)
    ├── sap/            datos-sap.js (MB51 y ZP11N)
    ├── excel/          importar.js · exportar.js · exportar-general.js · calendario-paros.js · crear-maquina.js
    ├── general/        linea-negocio.js (la línea de negocio y sus máquinas)
    ├── archivo/        archivo.js (guardar y abrir el .json)
    └── principal.js    arranque
```

## Dónde cambio…

| Quiero cambiar | Archivo |
|---|---|
| Nombre, siglas y color de la línea | En el programa: pestaña **Línea de negocio** (se guarda con el trabajo) |
| Agregar una máquina | En el programa: **Línea de negocio** → ＋ Máquina, o **Traer máquinas desde un Excel** (se eligen cuáles; se pueden juntar de varios Excel) |
| Referencias, velocidades, %ME, conteos | En el programa: pestañas **Datos** y **Configuración** |
| Cómo se traen las máquinas de un Excel | `js/general/linea-negocio.js` → `LineaNegocio.lnDetectar()` y `lnTraer()` |
| El Excel que se descarga (RESUMEN, DATOS, MOVIMIENTOS, SECUENCIA, GANTT, MOT) | `js/excel/exportar-general.js` → `ExportarGeneral.exportarGeneral()` |
| Tiempos de cambio por defecto de la línea o de una máquina | `configuracion/linea.js` → `"cambios"` |
| Colores, tamaños, cómo se ve algo | `estilos.css` (las variables de color están al comienzo) |
| Qué hace un botón | buscar su `data-act` en `js/interfaz/eventos.js`: ahí está el método que llama |
| El cálculo de inicio y fin de las órdenes | `js/nucleo/motor.js` → `Motor.compute()` |
| Cualquier cosa de variaciones | `js/vistas/variaciones.js` → clase `Variaciones` |
| Familias de máquinas del Schedule Adherence | `js/interfaz/interfaz.js` → `Interfaz.famDef()` |
| Reglas del Schedule Adherence | `js/vistas/schedule-adherence.js` |
| CVP e indicadores | `js/vistas/cumplimiento.js` |
| Leer el Excel del programa | `js/excel/importar.js` |
| Descargar el Excel con los cambios (paro negativo, fórmulas) | `js/excel/exportar.js` |
| Calendario de paros de SharePoint | `js/excel/calendario-paros.js` |
| Cómo se construye en el Excel una máquina que no tiene bloques | `js/excel/crear-maquina.js` → `CrearMaquina.crearMaquinasExcel()` |
| ZP11N y MB51 de SAP | `js/sap/datos-sap.js` |

## Cómo está organizado el código

Cada archivo de `js/` es una **clase con métodos estáticos**, y se llama con el nombre de la clase:
`Variaciones.varDownload()`, `Motor.compute()`, `Interfaz.render()`. En total 23 clases y 347 métodos.

Los datos viven en cuatro variables globales: `S` (el mes: órdenes, máquinas, MOT, variaciones), `UI` (la pantalla),
`C` (el cálculo, sale de `Motor.compute()`) y `LINE` (la configuración de la línea). Todo cambio a `S` pasa por
`Estado.mutate()`, que guarda una copia para deshacer, anota el cambio en Novedades, guarda y vuelve a dibujar.

| Archivo | Clase | Métodos | Qué hace |
|---|---|---|---|
| `configuracion/linea.js` | — | — | Configuración de la línea (LINE): máquinas, colores y reglas. AQUÍ se agrega o cambia una máquina. |
| `js/nucleo/utilidades.js` | `Util` | 29 | herramientas sin estado (buscar en la página, formatos de números y fechas, conversiones). |
| `js/nucleo/estado.js` | `Estado` | 18 | datos del mes (S), de la pantalla (UI) y de todos los meses (WS); guardar en el navegador, mutate() (la única puerta para cambiar los datos), deshacer y rehacer, crear y eliminar meses. |
| `js/nucleo/motor.js` | `Motor` | 18 | calendario productivo, minutos disponibles por día y compute(), que calcula inicio, fin, plan y real de cada orden (resultado en C). |
| `js/interfaz/interfaz.js` | `Interfaz` | 19 | render() dibuja la pestaña activa; ventanas emergentes (modal) y las de órdenes (programar referencia, agregar paro, editar día, dividir orden); familias de máquinas e indicadores. |
| `js/vistas/gantt.js` | `Gantt` | 5 | pestaña GANTT, barras por máquina y día, plan contra real. |
| `js/vistas/alimentacion.js` | `Alimentacion` | 5 | programado contra real por día y orden. |
| `js/vistas/movimientos.js` | `Movimientos` | 16 | secuencia de órdenes por máquina, arrastrar para reordenar, y columnas propias de Wipes (ciclo, mordaza, doblez, tela, tapas). |
| `js/vistas/cumplimiento.js` | `Cumplimiento` | 11 | CVP, Schedule Adherence al corte, proyección de cierre y conciliación con la ZP11N. |
| `js/vistas/variaciones.js` | `Variaciones` | 54 | TODO lo de variaciones. Volumen, reglas de reparto, histórico, página y sub-pestañas, formulario, balanceo entre máquinas, tablas con comentarios, ejecución y resaltado. |
| `js/vistas/novedades.js` | `Novedades` | 2 | historial de cambios del mes. |
| `js/vistas/datos.js` | `VistaDatos` | 2 | parámetros y velocidades por referencia y máquina. |
| `js/vistas/mot.js` | `Mot` | 9 | minutos disponibles por día y máquina, paros y regímenes. |
| `js/vistas/schedule-adherence.js` | `ScheduleAdherence` | 29 | S.A semana a semana, niveles, razones, pasar OP a una semana. |
| `js/vistas/ruedas-y-ciclos.js` | `RuedasCiclos` | 17 | ruedas y ciclos por SKU, reglas por máquina. |
| `js/vistas/reporte-cdi.js` | `ReporteCdi` | 5 | programado al CDI, máquina por día, descargable. |
| `js/vistas/seguimiento.js` | `Seguimiento` | 8 | adelanto o atraso por máquina, proyección y alertas. |
| `js/vistas/arbol-perdidas.js` | `ArbolPerdidas` | 30 | consulta de PLAIN amarrada a las OP y tablero de pérdidas. |
| `js/vistas/configuracion.js` | `VistaConfiguracion` | 1 | catálogo de referencias, máquinas y razones. |
| `js/sap/datos-sap.js` | `DatosSap` | 23 | datos de SAP. MB51 (fechas reales por OP) y ZP11N (producción real): carga, verificación y lista de archivos cargados. |
| `js/excel/importar.js` | `ImportarExcel` | 13 | leer el Excel del programa (Absorbentes, Wipes y Tampones), la hoja DATOS y actualizar sin perder lo trabajado. |
| `js/excel/calendario-paros.js` | `CalendarioParos` | 6 | lee el CALENDARIO V5 de SharePoint y aplica los paros al MOT. |
| `js/excel/crear-maquina.js` | `CrearMaquina` | 39 | si el Excel del mes no tiene una máquina de la app, construye sus bloques copiando los de una máquina modelo, con un color propio, y corre todas sus referencias (Absorbentes, Wipes y Tampones). |
| `js/excel/exportar.js` | `ExportarExcel` | 20 | devolver el Excel original con los cambios (escritura directa en su XML, fórmulas del paro negativo) y el Excel resumen cuando no hay Excel base. |
| `js/archivo/archivo.js` | `Archivo` | 7 | guardar y abrir el archivo .json con todos los meses. |
| `js/interfaz/eventos.js` | — | — | Todos los manejadores de clic, cambio y teclado. Cada botón tiene un data-act; aquí se decide qué método llama. |
| `js/principal.js` | — | — | Arranque de la aplicación: carga lo guardado (o la semilla) y dibuja la pantalla. |

## Importante

Tampones, Absorbentes y Wipes **usan el mismo código** (solo cambian `configuracion/` y los colores). Un cambio en
`js/` o en `estilos.css` debe hacerse en las tres carpetas.

## Un programa por línea de negocio

Cada copia de `Programa_General.html` con otro nombre (p. ej. `Programa_INCO.html`, `Programa_FEMPRO.html`) guarda sus datos aparte en el navegador. Así cada línea de negocio tiene su propio programa, con su nombre y su color, usando la misma carpeta `Desglose/`.
