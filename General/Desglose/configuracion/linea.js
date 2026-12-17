/**
 * configuracion/linea.js
 *
 * Configuración de la línea (LINE): máquinas, colores y reglas. AQUÍ se agrega o cambia una máquina.
 */
'use strict';


/*
 * PROGRAMA GENERAL (LÍNEAS DE NEGOCIO)
 *   Aquí no se escriben máquinas: la línea de negocio (nombre, siglas, color) y sus máquinas se
 *   arman dentro del programa, en la pestaña "Línea de negocio" (js/general/linea-negocio.js):
 *   1. ponerle nombre, siglas y color a la línea;
 *   2. traer máquinas desde uno o varios Excel de programa (se eligen cuáles) o crearlas con + Máquina;
 *   3. revisar referencias, velocidades y %ME en Datos y la disponibilidad en MOT.
 *   El Excel que se descarga lo genera el programa (js/excel/exportar-general.js).
 *   Cada copia de este programa con otro nombre de archivo guarda sus datos aparte: así se puede
 *   tener un programa por línea de negocio (p. ej. Programa_INCO.html y Programa_FEMPRO.html).
 */
const LINE = {
  "tipo": "GENERAL",
  "nombre": "General",
  "logo": "PG",
  "zpdef": {},
  "xlsm": false,
  "syncNew": false,
  "colorFix": {},
  "xl": [
    "#1D4E9E",
    "#2563EB",
    "#4A5568"
  ],
  "alcance": "todas"
};
const LKEY =
  'programa' +
  LINE.nombre.replace(/\s/g, '') +
  (LINE.tipo === 'GENERAL' ? ':' + decodeURIComponent(location.pathname.split('/').pop() || '').replace(/\.html?$/i, '') : '');
document.title = 'Programa de Producción · ' + LINE.nombre;
