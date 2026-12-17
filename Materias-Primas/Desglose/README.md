# Programador de Materias Primas

Esta carpeta es el programador de materias primas completo, separado en archivos y orientado a objetos. **Se abre con
doble clic en `index.html`** (Edge o Chrome), sin internet. Esa página es corta: solo carga los estilos, la configuración, las librerías y el código de esta carpeta, así que un cambio aquí se ve al volver a abrirla. La carpeta `Desglose/` debe estar siempre al lado de `Programa_Materias_Primas.html`.

## Estructura

```
Desglose/
├── estilos.css         TODOS los estilos en un solo archivo
└── js/
    ├── nucleo/         utilidades.js · modelo.js (plan, simulación, validaciones) · sesion.js
    ├── interfaz/       interfaz.js
    ├── vistas/         gantt, cumplimiento, alimentación, movimientos, pedidos, CDI, historial, indicadores
    ├── sap/            datos-sap.js (ZP11N)
    ├── excel/          xml-excel.js · copia-e-importacion.js
    ├── archivo/        archivo.js (abrir, exportar, guardado automático)
    └── principal.js    arranque
```

Cada archivo de `js/` es una **clase con métodos estáticos** (16 clases, 183 métodos).

| Archivo | Clase | Métodos | Qué hace |
|---|---|---|---|
| `js/nucleo/utilidades.js` | `Util` | 18 | fechas y utilidades generales. |
| `js/excel/xml-excel.js` | `ExcelXml` | 8 | abrir el Excel como ZIP y leer o escribir sus hojas en XML. |
| `js/nucleo/modelo.js` | `Modelo` | 13 | constantes del modelo, plan de materias primas, simulación de la secuencia y validaciones. |
| `js/excel/copia-e-importacion.js` | `ExcelArchivos` | 10 | copia exacta del Excel con los cambios e importación de pedidos. |
| `js/nucleo/sesion.js` | `Sesion` | 10 | guardado automático, la sesión de trabajo y la fachada del motor que usa la interfaz. |
| `js/sap/datos-sap.js` | `DatosSap` | 19 | ZP11N y vínculo con SAP. |
| `js/interfaz/interfaz.js` | `Interfaz` | 47 | utilidades de pantalla, mensajes, estado, indicadores de la barra, celdas editables, arrastrar órdenes, menú contextual, programar, barra de avance, barra lateral SAP, alertas y escenarios. |
| `js/vistas/indicadores.js` | `Indicadores` | 30 | ajustes compartidos, seguimiento, Schedule Adherence, alertas, actualizar y lectura MHTML. |
| `js/vistas/gantt.js` | `Gantt` | 2 | hoja GANTT. |
| `js/vistas/cumplimiento.js` | `Cumplimiento` | 2 | hoja de cumplimiento. |
| `js/vistas/alimentacion.js` | `Alimentacion` | 6 | hoja de alimentación. |
| `js/vistas/movimientos.js` | `Movimientos` | 1 | hoja de movimientos. |
| `js/vistas/pedidos-clientes.js` | `Pedidos` | 5 | pedidos de clientes. |
| `js/vistas/reporte-cdi.js` | `ReporteCdi` | 4 | programado al CDI. |
| `js/vistas/historial.js` | `Historial` | 1 | historial de cambios. |
| `js/archivo/archivo.js` | `Archivo` | 7 | abrir, exportar y guardado automático. |
| `js/principal.js` | — | — | Arranque de la aplicación. |
