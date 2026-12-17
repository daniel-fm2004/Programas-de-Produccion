/**
 * configuracion/linea.js
 *
 * Configuración de la línea (LINE): máquinas, colores y reglas. AQUÍ se agrega o cambia una máquina.
 */
'use strict';


/*
 * CÓMO AGREGAR UNA MÁQUINA
 *   En Tampones las máquinas salen de los bloques del Excel del programa. Para una máquina nueva:
 *   1. Agregue después de "xl" una lista "machines" con la máquina, p. ej.
 *        "machines": [{"id": "K4", "nombre": "KOALA 4", "alias": ["KOALA 4", "K4"], "copiarDe": "K1"}]
 *      id = su código en MOVIMIENTOS; copiarDe = la máquina más parecida.
 *   2. Cargue el Excel del mes: la máquina aparece sin órdenes. Al descargar se construyen sus bloques
 *      (SECUENCIA, MOVIMIENTOS, GANTT, DATOS y RESUMEN INDICADORES) con otro color.
 *   3. Si su nombre en la ZP11N de SAP es distinto, agréguelo en "zpdef" (código → nombre en SAP).
 *   4. Si su familia en el Schedule Adherence es nueva, agregue su regla en js/interfaz/interfaz.js
 *      (método famDef).
 */
const LINE = {
  "tipo": "TAMPONES",
  "nombre": "Tampones",
  "logo": "PT",
  "zpdef": {
    "K1": "Maquina Tampones",
    "K2": "Tampones Aplicador",
    "K3": "MAQUINA TAMPONES DIGITAL # 2"
  },
  "xlsm": true,
  "syncNew": false,
  "colorFix": {
    "#db2777": "#2f6fd6"
  },
  "xl": [
    "#B8467A",
    "#D0628F",
    "#8A5F74"
  ]
};
const LKEY =
  'programa' +
  LINE.nombre.replace(/\s/g, '') +
  (LINE.tipo === 'GENERAL' ? ':' + decodeURIComponent(location.pathname.split('/').pop() || '').replace(/\.html?$/i, '') : '');
document.title = 'Programa de Producción · ' + LINE.nombre;
