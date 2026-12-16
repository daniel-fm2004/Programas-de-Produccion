# Programas de producción · Essity

## Carpetas del repositorio

| Carpeta | Qué tiene |
|---|---|
| `programas-html/` | **Los programas listos para usar**, como se han venido trabajando: Tampones, Absorbentes, Wipes y Materias primas, un `.html` cada uno. Son los mismos que están en el Drive. |
| `piloto-reestructuracion/` | **Piloto del código orientado a objetos**: el mismo programa con cada módulo convertido en una clase, sus 3 programas compilados en `dist/` y un README con las pruebas que se hicieron. |
| `programa/`, `materias-primas/`, `herramientas/`, `recursos/`, `docs/` | Código fuente de la versión de trabajo, herramientas de construcción y documentación (manual y guía técnica). |

La rama `version-estable` guarda una copia completa de la versión anterior a estos cambios.

Al construir localmente, los archivos salen en `dist/`; en el repositorio se publican en `programas-html/`.

Código fuente de las herramientas de planeación de la planta. Cada herramienta se entrega
como **un solo archivo .html**, que funciona sin internet y sin instalar nada. Para trabajar
en el código, ese archivo está dividido en módulos pequeños y comentados.

| Herramienta | Carpeta del código | Archivo que se entrega |
|---|---|---|
| Programa de Tampones | `programa/` (plantilla común) | `programas-html/Programa_Tampones.html` |
| Programa de Absorbentes | `programa/` (plantilla común) | `programas-html/Programa_Absorbentes.html` |
| Programa de Wipes | `programa/` (plantilla común) | `programas-html/Programa_Wipes.html` |
| Programador de Materias primas | `materias-primas/` | `programas-html/ProgramadorMP.html` |

---

## Documentación

- `docs/Guia_tecnica_del_codigo.pdf`: arquitectura, módulos, fórmulas y mantenimiento.
- `docs/Manual_de_usuario.pdf`: uso de cada pestaña.

Se generan desde `docs/fuente/` con `npm run guias`; el catálogo de módulos de la guía técnica se
lee del código cada vez.

## 1. Estructura de carpetas

```
proyecto/
├── README.md                    ← este documento
├── package.json                 ← librerías (SheetJS, JSZip, ExcelJS) y comandos npm
├── .prettierrc.json             ← formato del código (Prettier)
├── .eslintrc.json               ← revisión de errores (ESLint)
├── herramientas/
│   ├── construir_programas.py   ← genera los .html finales en dist/
│   ├── ensamblar.py             ← une index.html + estilos + módulos en un solo HTML
│   ├── revisar.py               ← revisión con ESLint de todos los módulos juntos
│   ├── encabezados.py           ← (re)genera el encabezado de cada módulo
│   ├── descripciones.py         ← texto del encabezado de cada módulo
│   ├── comentar.py              ← inserta documentación (funciones, secciones, líneas) sin tocar el código
│   ├── reflow_banners.py        ← rearma el texto de los títulos de sección
│   ├── cortar_comentarios.py    ← corta comentarios largos con sangría alineada
│   └── solo_comentarios.js      ← verifica que un cambio de documentación no tocó el código
├── recursos/
│   ├── semillas/                ← programa inicial (SEED) y configuración (LINE) de cada línea
│   ├── iconos/                  ← ícono de cada programa
│   └── plantillas/              ← Excel base de Tampones (para "Descargar Excel")
├── programa/                    ← plantilla común de Tampones, Absorbentes y Wipes
│   ├── index.html               ← ÍNDICE: estructura HTML + orden de estilos y módulos
│   ├── estilos/                 ← 22 hojas CSS (una por zona o pestaña)
│   └── js/
│       ├── configuracion-linea.js
│       ├── nucleo/              ← utilidades, estado, meses, motor de cálculo
│       ├── interfaz/            ← render general, modales, eventos
│       ├── vistas/              ← una por pestaña (GANTT, Movimientos, Cumplimiento…)
│       │   └── variaciones/     ← la pestaña más grande, dividida por responsabilidad
│       ├── datos-sap/           ← MB51 y ZP11N
│       ├── excel/               ← importar, actualizar y descargar Excel
│       ├── archivo/             ← guardar / abrir el .json de trabajo
│       └── principal.js         ← arranque
├── materias-primas/
│   ├── index.html
│   ├── estilos/                 ← 23 hojas CSS (las 19 a 22 son capas de tema)
│   └── js/
│       ├── motor/               ← sin interfaz: Excel/ZIP, modelo, simulación, sesión, ZP11N2
│       ├── interfaz/            ← utilidades, API interna, estado y componentes
│       ├── indicadores/         ← seguimiento, Schedule Adherence, alertas (iguales a los otros programas)
│       ├── hojas/               ← una por pestaña
│       ├── archivo/
│       └── principal.js
└── dist/                        ← resultado (no se edita a mano)
```

## 2. Cómo se construye

```bash
npm install                                        # una vez: descarga las librerías de Excel
python3 herramientas/construir_programas.py        # genera los 4 archivos en dist/
python3 herramientas/construir_programas.py wipes  # solo uno
npm run formato                                    # formatea el código con Prettier
npm run revisar                                    # busca errores con ESLint
npm run guias                                      # genera las guías PDF de docs/ (Playwright + pdfplumber + pypdf)
```

`index.html` es el índice del código: tiene un `<link rel="stylesheet">` por hoja de estilos y
un `<script src>` por módulo, **en el orden en que se cargan**. Al ensamblar, cada uno se
reemplaza por su contenido y el HTML final conserva la misma separación:

```html
<style data-hoja="estilos/13-gantt.css"> … </style>
<script data-libreria="xlsx.full.min.js"> … </script>      ← librerías externas, no se editan
<!-- ── Vistas (una por pestaña del menú lateral) ── -->
<script data-modulo="js/vistas/gantt.js">
/** @modulo vistas/gantt.js … */
'use strict';
…
</script>
```

Así, en el .html que se entrega se ve qué módulo es cada bloque, y en las herramientas de
desarrollo del navegador (F12) cada error indica el bloque donde ocurrió.

Para las tres líneas, `construir_programas.py` además:
1. cambia el tono de color de la plantilla (rosado → morado en Absorbentes, verde en Wipes);
2. inyecta el ícono, las librerías, la semilla `SEED`, la configuración `LINE` y, en Tampones,
   el Excel base en base64.

## 3. Cómo funciona el programa (Tampones · Absorbentes · Wipes)

### Objetos de estado (`nucleo/estado.js`)

| Objeto | Qué guarda | Dónde vive |
|---|---|---|
| `LINE` | Configuración de la línea: tipo, máquinas, colores, reglas | Se inyecta al construir |
| `WS` | Espacio de trabajo: todos los meses, histórico de variaciones, ruedas y ciclos | IndexedDB del navegador y archivo .json |
| `S` | El mes activo (`WS.meses[WS.activo]`): máquinas, órdenes, catálogo, ZP11N, BD, variaciones… | Dentro de `WS` |
| `UI` | Estado de la pantalla: pestaña, filtros, formularios abiertos | Memoria |
| `C` | Resultado del cálculo: `C.ord[id]` (por orden) y `C.maq[id]` (por máquina) | Se recalcula en cada `render()` |

### Flujo de un cambio

```
clic del usuario ──► interfaz/eventos.js (delegación sobre document)
                          │
                          ▼
                    mutate(fn, 'Descripción', {log})      nucleo/estado.js
                     ├─ guarda copia para Deshacer
                     ├─ aplica el cambio sobre S
                     ├─ registra la novedad
                     └─ persist() + render()
                                    │
                                    ▼
                    C = compute()                         nucleo/motor.js
                                    │
                                    ▼
                    renderXxx(main) de la pestaña activa  vistas/*.js
```

Reglas para mantener el orden:
- **Todo cambio de datos pasa por `mutate()`**, para que funcionen Deshacer, Novedades y el guardado.
- Las vistas leen `S` y `C` y devuelven HTML; no deben modificar datos (la única excepción
  es la foto diaria automática del Schedule Adherence, que no entra a Deshacer).
- Los eventos se registran en `interfaz/eventos.js` con atributos `data-*`; las vistas no
  agregan manejadores sueltos (excepto gráficas o arrastre, que se enlazan tras dibujar).
- Las funciones compartidas van en `nucleo/utilidades.js`; no se duplican en cada módulo.

### Datos de SAP
- **ZP11N** (`datos-sap/zp11n-*.js`): producción diaria por OP. Se concilia la secuencia de
  SAP con la del programa antes de cargar.
- **MB51 / BD** (`datos-sap/mb51.js`): fechas reales de inicio y fin por OP. Acepta Excel y
  .MHTML; filtra por almacén (Absorbentes 255, Wipes 282).

## 4. Cómo funciona Materias primas

Está dividido en **motor** e **interfaz**, que se comunican solo por `Engine` (fachada) a
través de `api('/api/…')`. El motor lee y escribe el Excel original directamente (ZIP + XML,
sin librerías), y `Session` guarda operaciones, deshacer y escenarios. La interfaz recibe el
estado `ST` y lo dibuja por hojas.

## 5. Encabezado de cada módulo

Todos los archivos `.js` empiezan con un encabezado como este:

```js
/**
 * @modulo vistas/seguimiento.js
 *
 * Pestaña Seguimiento y alertas: días de adelanto/atraso por máquina…
 *
 * Define: segMaq, segExplica, segDiasTxt, segAlertas, segSpark, renderSeg, segBadge
 * Usa:    nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, …
 */
```

«Define» y «Usa» se calculan solos. Después de agregar o mover funciones, correr
`npm run encabezados`. La descripción se edita en `herramientas/descripciones.py`.

## 6. Cómo está comentado el código

- **El HTML** se divide en secciones numeradas con títulos grandes: 1. Estilos, 2. Estructura,
  3. Librerías, 4. Configuración y 5. Aplicación (con sus grupos 5.1, 5.2…). Dentro de la estructura,
  cada zona de la pantalla lleva su comentario.
- **Cada hoja CSS** empieza con un título que dice qué parte de la pantalla estiliza, y separa sus
  grupos de reglas con `/* ── grupo ── */`. Las variables de color tienen su significado al lado.
- **Cada módulo JS** empieza con su ficha (`@modulo`, descripción, Define, Usa).
- **Títulos de sección** (`/* ═══ … ═══ */`) explican la lógica de cada bloque. En los cálculos
  (motor, cumplimiento, seguimiento, Schedule Adherence, variaciones, ZP11N, tapas, CDI) incluyen
  la fórmula y, cuando ayuda, un ejemplo con números.
- **Cada función** tiene su descripción `/** … */`, con `@param` / `@returns` cuando no es obvio.
- **Las líneas con fórmulas** llevan un comentario corto de qué calculan.

Para documentar sin riesgo: `python3 herramientas/comentar.py <carpeta-js> <spec.py>` y después
`node herramientas/solo_comentarios.js <copia-antes> <carpeta-js>`, que compara el código sin
comentarios y avisa si algo distinto a un comentario cambió.

## 7. Agregar algo nuevo

- **Una pestaña nueva:** crear `js/vistas/mi-vista.js` (empezando con `'use strict';`) con
  `function renderMiVista(main)`, agregar su `<script src>` en `index.html`, agregar el botón `data-tab` en el menú lateral y la entrada en
  el mapa de `render()` (`interfaz/render.js`).
- **Un estilo:** en la hoja CSS de esa zona; el orden de los `<link>` en `index.html` importa (cascada).
- **Orden de los módulos:** cada módulo es un bloque `<script>` propio, así que el código que
  se ejecuta al cargar solo puede usar lo definido en módulos anteriores (las funciones se
  pueden llamar entre módulos en cualquier orden una vez cargada la página). Por eso
  `interfaz/eventos.js` y `principal.js` van al final.
- **Algo que cambia datos:** siempre dentro de `mutate()`.
