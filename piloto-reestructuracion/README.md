# Piloto de reestructuración orientada a objetos

Versión piloto de los programas de producción (Tampones, Absorbentes y Wipes) con el código organizado en clases.
**Hace exactamente lo mismo que la versión de trabajo** (carpeta `programas-html/` del repositorio): solo cambia cómo
está ordenado el código.

## Qué cambió

- Cada archivo de `programa/js` es ahora **una clase** y sus funciones son **métodos estáticos** de esa clase.
  Antes había 349 funciones sueltas en el ámbito global; ahora cada una vive en su clase y se llama con su
  nombre: `Gantt.renderGantt()`, `Motor.recalc()`, `ExportarOriginal.paroNegSecuencia()`, `Render.render()`…
- Al leer una llamada se sabe de inmediato en qué archivo está la función (la clase indica el módulo).
- Los datos compartidos siguen igual: `S` (estado del programa), `UI` (estado de la pantalla), `C` (cálculo),
  `LINE` (configuración de la línea).
- El encabezado de cada archivo lista la clase y sus métodos, y de qué otros módulos depende.
- La conversión se hizo con `herramientas/transformar_a_clases.js`, que usa un analizador de ámbitos: cada llamada
  se resolvió con el analizador, no con buscar y reemplazar, así que una variable local con el mismo nombre que una
  función no se tocó.

## Cómo se verificó

| Prueba | Resultado |
|---|---|
| Revisión con ESLint (referencias sin definir, etc.) | sin errores |
| 219 pantallas y ventanas de los 3 programas (con y sin Excel de diciembre) comparadas texto a texto con la versión de trabajo | idénticas (solo cambian la hora del registro, como entre dos corridas de la misma versión) |
| Descarga del Excel de Absorbentes con paro negativo (SECUENCIA, MOVIMIENTOS, GANTT) | las 203 189 fórmulas iguales |
| Variaciones: registrar, comentar (planta y planner), descargar | igual |
| 1 113 clics al azar en los 3 programas | sin errores |

## Estructura

```
programa/            código fuente (index.html, js/, estilos/)
  clases.json        mapa clase → archivo → métodos
herramientas/        construir_programas.py, ensamblar.py, encabezados.py, revisar.py, transformar_a_clases.js
recursos/            semillas, plantillas, iconos y librerías de cada línea
dist/                los 3 programas compilados del piloto (un .html cada uno, funcionan sin internet)
```

Construir: `python3 herramientas/construir_programas.py tampones absorbentes wipes` (salida en `dist/`).
El programador de materias primas no hace parte del piloto.

## Clases

| Clase | Archivo | Métodos | Ejemplos |
|---|---|---|---|
| `Util` | `js/nucleo/utilidades.js` | 29 | `$`, `$$`, `esc`, `clone`, `uid`, `n0` … |
| `Estado` | `js/nucleo/estado.js` | 15 | `mesKeyOf`, `mesRef`, `mesNombre`, `normalize`, `rebuildZP`, `persist` … |
| `Meses` | `js/nucleo/meses.js` | 3 | `monthsModal`, `deleteMonth`, `newMonthModal` |
| `Motor` | `js/nucleo/motor.js` | 18 | `startDate`, `dayStart`, `dayIndexOf`, `inMonth`, `maqById`, `findCat` … |
| `Render` | `js/interfaz/render.js` | 14 | `render`, `renderMesMenu`, `renderFilter`, `visMaqs`, `kpiDef`, `kpiOn` … |
| `Modal` | `js/interfaz/modal.js` | 1 | `modal` |
| `ModalesOrdenes` | `js/interfaz/modales-ordenes.js` | 4 | `addOrderModal`, `addParoModal`, `editDayModal`, `splitModal` |
| `Eventos` | `js/interfaz/eventos.js` | 2 | `oDesc`, `posOf` |
| `Gantt` | `js/vistas/gantt.js` | 5 | `renderGantt`, `planSrcTag`, `fM`, `ckMark`, `mesLabel` |
| `Alimentacion` | `js/vistas/alimentacion.js` | 5 | `isManualDay`, `aliDefaultRange`, `aliPending`, `aliStrip`, `renderAli` |
| `Movimientos` | `js/vistas/movimientos.js` | 6 | `renderMov`, `refOptions`, `bindDrag`, `moveOrder`, `posOfId`, `moveStep` |
| `MovimientosTapasWipes` | `js/vistas/movimientos-tapas-wipes.js` | 10 | `mvDxCols`, `mvDxLbl`, `tapaOn`, `tapaRef`, `tapaReq`, `tapaNew` … |
| `Cumplimiento` | `js/vistas/cumplimiento.js` | 11 | `corteIdx`, `cumpAlCorte`, `sumRange`, `weeks`, `renderCump`, `conciliacionReal` … |
| `VariacionesVolumen` | `js/vistas/variaciones/volumen.js` | 10 | `parseVolMaq`, `MM`, `ppMaq`, `volInfo`, `dispHtml`, `volCardHtml` … |
| `VariacionesReparto` | `js/vistas/variaciones/reparto.js` | 4 | `varEstado`, `ordStarted`, `varCandidates`, `varReparto` |
| `VariacionesHistorico` | `js/vistas/variaciones/historico.js` | 17 | `vhAll`, `ymAdd`, `ymName`, `ymShort`, `vhFind`, `vhUpsert` … |
| `VariacionesPagina` | `js/vistas/variaciones/pagina.js` | 1 | `renderVar` |
| `VariacionesFormulario` | `js/vistas/variaciones/formulario.js` | 4 | `varFormHtml`, `varFormPreview`, `varFormBind`, `varSave` |
| `VariacionesBalanceo` | `js/vistas/variaciones/balanceo.js` | 5 | `balPool`, `vbHtml`, `vbRefresh`, `balSave`, `varExecBal` |
| `VariacionesTablas` | `js/vistas/variaciones/tablas.js` | 8 | `repTxt`, `varComHtml`, `varRow`, `varCursoHtml`, `varHistHtml`, `varRegistroHtml` … |
| `VariacionesEjecucion` | `js/vistas/variaciones/ejecucion.js` | 2 | `varExec`, `varRevert` |
| `VariacionesResaltado` | `js/vistas/variaciones/resaltado.js` | 3 | `varHLMatch`, `varBadge`, `varBanner` |
| `Novedades` | `js/vistas/novedades.js` | 2 | `renderNov`, `exportLog` |
| `VistaDatos` | `js/vistas/datos.js` | 2 | `dxW`, `renderDatos` |
| `Mot` | `js/vistas/mot.js` | 9 | `REG`, `regimen`, `renderMot`, `weekReg`, `motSet`, `motRegimen` … |
| `ScheduleAdherence` | `js/vistas/schedule-adherence.js` | 29 | `saN1Options`, `saN2Options`, `saTieneN2`, `saCfg`, `saCierres`, `saWeeks` … |
| `RuedasCiclos` | `js/vistas/ruedas-y-ciclos.js` | 17 | `RC_NOM`, `rcHasRueda`, `rcRows`, `rcKey`, `rcOf`, `rcTouch` … |
| `ReporteCdi` | `js/vistas/reporte-cdi.js` | 5 | `cdiData`, `cdiDay`, `cdiFmt`, `renderCdi`, `cdiDownload` |
| `Seguimiento` | `js/vistas/seguimiento.js` | 8 | `planOrdMaq`, `segMaq`, `segExplica`, `segDiasTxt`, `segAlertas`, `segSpark` … |
| `ArbolPerdidas` | `js/vistas/arbol-perdidas.js` | 30 | `plState`, `plParse`, `plUnir`, `plMapaAuto`, `plMapa`, `plRef` … |
| `VistaConfiguracion` | `js/vistas/configuracion.js` | 1 | `renderCfg` |
| `Mb51` | `js/datos-sap/mb51.js` | 6 | `fechaTip`, `bdIndex`, `bdParse`, `mhtmlSheets`, `bdFromWorkbook`, `bdModal` |
| `Zp11nCarga` | `js/datos-sap/zp11n-carga.js` | 13 | `zpMachineValues`, `zpMachineValuesInfo`, `zpDefaultMachineMap`, `readSheetMatrix`, `detectHeader`, `guessMap` … |
| `Zp11nVerificacion` | `js/datos-sap/zp11n-verificacion.js` | 3 | `zpCalDraw`, `zpCheckHtml`, `zpFilterRange` |
| `Zp11nArchivos` | `js/datos-sap/zp11n-archivos.js` | 1 | `zpFilesModal` |
| `Importar` | `js/excel/importar.js` | 1 | `handleImportX` |
| `Actualizar` | `js/excel/actualizar.js` | 2 | `actualizarDesdeExcel`, `deshacerActualizacion` |
| `ImportarDatos` | `js/excel/importar-datos.js` | 6 | `dxVal`, `dxCols`, `dxAux`, `dxCambios`, `dxLote`, `cxDif` |
| `ImportarAbsWipes` | `js/excel/importar-absorbentes-wipes.js` | 3 | `importGeneric`, `restorePX`, `planSig` |
| `ImportarTampones` | `js/excel/importar-tampones.js` | 1 | `importWorkbook` |
| `CalendarioParos` | `js/excel/calendario-paros.js` | 6 | `calDb`, `calCargar`, `calElegirSinPermiso`, `calAplicar`, `calDetalleHtml`, `calBotones` |
| `ExportarResumen` | `js/excel/exportar-resumen.js` | 1 | `exportExcel` |
| `XmlPlantilla` | `js/excel/xml-plantilla.js` | 12 | `getTemplate`, `colName`, `colIdx`, `xmlEsc`, `toSerial`, `numOrStr` … |
| `ExportarOriginal` | `js/excel/exportar-original.js` | 7 | `pickTemplate`, `noTemplateModal`, `exportOriginalGen`, `paroNegSecuencia`, `paroNegFx`, `exportOriginal` … |
| `Archivo` | `js/archivo/guardar-abrir.js` | 7 | `fileName`, `abToB64`, `b64ToAb`, `buildSaveData`, `saveFile`, `openFile` … |
| `Principal` | `js/principal.js` | 0 |  |

`interfaz/eventos.js`, `principal.js` y `configuracion-linea.js` no definen funciones: registran los eventos de la
pantalla, arrancan la aplicación y guardan la configuración de la línea.

## Si algo falla

El piloto no reemplaza a la versión de trabajo. Los programas que se usan en planta siguen en `programas-html/`, y
la rama `version-estable` del repositorio guarda la versión anterior completa.
