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
  "tipo": "WIPES",
  "nombre": "Wipes",
  "logo": "PW",
  "zpdef": {},
  "xlsm": false,
  "syncNew": false,
  "colorFix": {},
  "xl": [
    "#1E8C70",
    "#2FA584",
    "#4E6F66"
  ],
  "alcance": "todas",
  "cambios": {
    "fam": 130,
    "ref": 60,
    "maq": {
      "CF2": {
        "fam": 110,
        "ref": 50
      }
    }
  },
  "machines": [
    {"id": "FL4", "nombre": "FLATPACK 4", "alias": ["FLATPACK 4", "FP4"], "zp": "FLATPACK 4"},
    {"id": "FL3", "nombre": "FLATPACK 3", "alias": ["FLATPACK 3", "FP3"], "zp": "FLATPACK 3"},
    {"id": "CF2", "nombre": "CROSSFOLDING 2", "alias": ["CROSSFOLDING", "CROSSFOLDING 2", "CF2"], "zp": "CROSSFOLDING 2"},
    {"id": "SC3", "nombre": "SACHET 3", "alias": ["SACHET", "SACHET 3", "SCH3"], "zp": "SACHET 3"},
    {"id": "SO1", "nombre": "SOFIA 1", "alias": ["SOFIA 1", "SF1"], "zp": "SOFIA 1"}
  ]
};
const LKEY =
  'programa' +
  LINE.nombre.replace(/\s/g, '') +
  (LINE.tipo === 'GENERAL' ? ':' + decodeURIComponent(location.pathname.split('/').pop() || '').replace(/\.html?$/i, '') : '');
document.title = 'Programa de Producción · ' + LINE.nombre;
