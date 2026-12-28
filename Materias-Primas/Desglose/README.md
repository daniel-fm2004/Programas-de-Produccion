# Programador de Materias Primas

Esta carpeta es el programador de materias primas completo, separado en archivos y orientado a objetos. **Se abre con
doble clic en `Programa_Materias_Primas.html`** (Edge o Chrome), sin internet. Esa página es corta: solo carga los estilos y el código de esta carpeta, así que un cambio aquí se ve al volver a abrirla. La carpeta `Desglose/` debe estar siempre al lado de `Programa_Materias_Primas.html`.

## Estructura

```
Desglose/
├── estilos.css         TODOS los estilos en un solo archivo
├── js/
│   ├── nucleo/         utilidades.js · modelo.js (plan, simulación, validaciones) · sesion.js
│   │                   modelo-secuencia.js (exporta el estado al corte y lee la propuesta del modelo)
│   ├── interfaz/       interfaz.js
│   ├── vistas/         gantt, cumplimiento, alimentación, movimientos, pedidos, CDI, historial,
│   │                   indicadores y propuesta de secuencia
│   ├── sap/            produccion-planta.js (archivo INFO PRODUCCIÓN) · datos-sap.js (reparto a las hijas)
│   ├── excel/          xml-excel.js · copia-e-importacion.js
│   ├── archivo/        archivo.js (abrir, exportar, guardado automático)
│   └── principal.js    arranque
└── modelo/             modelo_rl_mp.py (GRU + PPO + máscara), politica_mp.json, macro de Outlook y su README
```

Cada archivo de `js/` es una **clase con métodos estáticos** (19 clases, 194 métodos).

| Archivo | Clase | Métodos | Qué hace |
|---|---|---|---|
| `js/nucleo/utilidades.js` | `Util` | 18 | fechas y utilidades generales. |
| `js/excel/xml-excel.js` | `ExcelXml` | 8 | abrir el Excel como ZIP y leer o escribir sus hojas en XML. |
| `js/nucleo/modelo.js` | `Modelo` | 13 | constantes del modelo, plan de materias primas, simulación de la secuencia y validaciones. |
| `js/excel/copia-e-importacion.js` | `ExcelArchivos` | 10 | copia exacta del Excel con los cambios e importación de pedidos. |
| `js/nucleo/sesion.js` | `Sesion` | 10 | guardado automático, la sesión de trabajo y la fachada del motor que usa la interfaz. |
| `js/sap/datos-sap.js` | `DatosSap` | 21 | reparto de la producción real (archivo de la planta o ZP11N2) entre las órdenes hijas del programa. |
| `js/sap/produccion-planta.js` | `Produccion` | 2 | lectura del archivo de producción de la planta (INFO PRODUCCIÓN del mes). |
| `js/nucleo/modelo-secuencia.js` | `ModeloSecuencia` | 4 | propuesta heurística dentro de la app (prioridad difusa + genético) y armado del estado para el modelo híbrido. |
| `js/nucleo/modelo-rl.js` | `ModeloRL` | — | modelo híbrido en la app: simulador, máscara de acciones y política GRU + PPO entrenada en Python. |
| `js/interfaz/interfaz.js` | `Interfaz` | 49 | utilidades de pantalla, mensajes, estado, indicadores de la barra, celdas editables, arrastrar órdenes, menú contextual, programar, barra de avance, barra lateral SAP, alertas y escenarios. |
| `js/vistas/indicadores.js` | `Indicadores` | 30 | ajustes compartidos, seguimiento, Schedule Adherence, alertas, actualizar y lectura MHTML. |
| `js/vistas/gantt.js` | `Gantt` | 2 | hoja GANTT. |
| `js/vistas/cumplimiento.js` | `Cumplimiento` | 2 | hoja de cumplimiento. |
| `js/vistas/alimentacion.js` | `Alimentacion` | 6 | hoja de alimentación. |
| `js/vistas/movimientos.js` | `Movimientos` | 1 | hoja de movimientos. |
| `js/vistas/pedidos-clientes.js` | `Pedidos` | 5 | pedidos de clientes. |
| `js/vistas/reporte-cdi.js` | `ReporteCdi` | 4 | programado al CDI. |
| `js/vistas/historial.js` | `Historial` | 1 | historial de cambios. |
| `js/vistas/propuesta-modelo.js` | `Propuesta` | 1 | hoja Propuesta de secuencia (resultado del modelo por máquina). |
| `js/archivo/archivo.js` | `Archivo` | 7 | abrir, exportar y guardado automático. |
| `js/principal.js` | — | — | Arranque de la aplicación. |

## Modelo de secuenciación (Python)

Lo único que corre por fuera del HTML es el entrenamiento, en `modelo/`: hoja **Propuesta de secuencia → Modelo
avanzado → Exportar estado para entrenar** (varios cortes) → `python modelo/modelo_rl_mp.py entrenar --estados
estado_rl_*.json --salida politica_mp.json` → **Cargar política entrenada…**. Detalle en `modelo/README.md`.
