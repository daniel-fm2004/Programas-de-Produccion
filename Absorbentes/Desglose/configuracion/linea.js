/**
 * configuracion/linea.js
 *
 * Configuración de la línea (LINE): máquinas, colores y reglas. AQUÍ se agrega o cambia una máquina.
 */
'use strict';


/*
 * CÓMO AGREGAR UNA MÁQUINA
 *   1. Copie una línea de "machines" y cambie:
 *        id     código corto y único (p. ej. "FL5")
 *        nombre como aparece en la pantalla (p. ej. "FLATPACK 5")
 *        alias  nombres con que aparece en el GANTT del Excel (para encontrar su bloque)
 *        zp     nombre de la máquina en la ZP11N de SAP
 *        copiarDe (opcional) id de la máquina más parecida, p. ej. "CF2"
 *   2. Si tiene tiempos de cambio propios, agréguela en "cambios" → "maq".
 *   3. Si su familia en el Schedule Adherence es nueva, agregue su regla en js/interfaz/interfaz.js
 *      (método famDef).
 *   4. No hace falta crearla en el Excel: si el Excel del mes no la tiene, al descargar se construyen
 *      sus bloques (SECUENCIA, MOVIMIENTOS, GANTT, DATOS y RESUMEN INDICADORES) copiando los de la
 *      máquina de copiarDe (o la anterior de la lista), con un color propio, y quedan llenos con sus
 *      órdenes.
 */
const LINE = {
  "tipo": "ABSORBENTES",
  "nombre": "Absorbentes",
  "logo": "PA",
  "zpdef": {},
  "xlsm": false,
  "syncNew": false,
  "colorFix": {},
  "xl": [
    "#5B4BB0",
    "#7566C9",
    "#5E5878"
  ],
  "alcance": "todas",
  "tiempo1": false,
  "machines": [
    {"id": "SA7", "nombre": "SARA 7", "alias": ["SARA 7", "SARA7"], "zp": "SARA 7"},
    {"id": "SI7", "nombre": "SILVIA 7", "alias": ["SILVIA 7", "SILVIA7"], "zp": "SILVIA 7"},
    {"id": "IN1", "nombre": "INCO 1", "alias": ["INCO 1", "INCO1"], "zp": "INCO 1"},
    {"id": "IN2", "nombre": "INCO 2", "alias": ["INCO 2", "INCO2"], "zp": "INCO 2"},
    {"id": "FP1", "nombre": "FLOW PACK", "alias": ["FLOW PACK", "FLOW PACK 1", "FLOWPACK"], "zp": "FLOW PACK 1"}
  ]
};
const LKEY =
  'programa' +
  LINE.nombre.replace(/\s/g, '') +
  (LINE.tipo === 'GENERAL' ? ':' + decodeURIComponent(location.pathname.split('/').pop() || '').replace(/\.html?$/i, '') : '');
document.title = 'Programa de Producción · ' + LINE.nombre;
