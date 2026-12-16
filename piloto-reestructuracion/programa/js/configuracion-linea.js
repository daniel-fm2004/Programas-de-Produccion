/**
 * @modulo configuracion-linea.js
 *
 * Datos que inyecta la construcción para cada línea: SEED (programa inicial del mes), LINE (Tampones /
 * Absorbentes / Wipes: máquinas, colores, reglas) y LKEY (clave de almacenamiento local). NO formatear:
 * construir_programas.py lo reemplaza por expresiones regulares.
 *
 * Define: SEED, LINE, LKEY
 */
const SEED = /*__SEED__*/null;
const LINE = /*__LINE__*/{tipo: 'TAMPONES', nombre: 'Tampones', logo: 'PT', zpdef: {K1: 'Maquina Tampones', K2: 'Tampones Aplicador', K3: 'MAQUINA TAMPONES DIGITAL # 2'}, xlsm: true, syncNew: false, colorFix: {'#db2777': '#2f6fd6'}, xl: ['#B8467A', '#D0628F', '#8A5F74']};
const LKEY = 'programa' + LINE.nombre.replace(/\s/g, '');
document.title = 'Programa de Producción · ' + LINE.nombre;
