/**
 * js/sap/produccion-planta.js
 *
 * Clase Produccion: lectura del archivo de producción de la planta (INFO PRODUCCIÓN del mes).
 */
'use strict';

class Produccion {
  /** Hoja de producción del libro (la que tiene "PRODUCCION" en el nombre), o null. */
  static async esInfoProduccion(buf) {
    try {
      const z = new Zip(buf),
        paths = await ExcelXml.sheetPaths(z);
      return Object.keys(paths).find(n => n !== '__visible' && /PRODUCCI[OÓ]N/i.test(n)) || null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Lee el archivo de producción y devuelve la misma forma que parseZP: {file, fecha, dias, orders, modo:'info'}.
   * Cada orden es una madre en una máquina: {maquina, material, desc, op:'INFO|máquina|código', producido, daily}.
   */
  static async parseInfoProduccion(buf, fileName) {
    const z = new Zip(buf),
      paths = await ExcelXml.sheetPaths(z),
      sst = await ExcelXml.sharedStrings(z);
    const hoja = Object.keys(paths).find(n => n !== '__visible' && /PRODUCCI[OÓ]N/i.test(n));
    if (!hoja) throw new Error('El archivo no tiene la hoja de PRODUCCIÓN de la planta.');
    const cols = new Set();
    for (let i = 1; i <= 45; i++) cols.add(Util.colLetter(i));
    const cells = ExcelXml.readCells(await z.text(paths[hoja]), cols, sst);
    let maxRow = 0;
    for (const k of cells.keys()) maxRow = Math.max(maxRow, +k.split(':')[1]);

    // fila de fechas: la primera con 5 o más fechas seguidas
    const dias = {};
    let filaFechas = null;
    for (let r = 1; r <= Math.min(15, maxRow) && filaFechas === null; r++) {
      const hall = {};
      for (const c of cols) {
        const v = ExcelXml.cv(cells, c, r);
        if (Modelo.isNum(v) && v > 40000 && v < 80000) hall[c] = Util.isoDate(Util.fromSerial(v));
      }
      if (Object.keys(hall).length >= 5) {
        filaFechas = r;
        Object.assign(dias, hall);
      }
    }
    if (filaFechas === null) throw new Error('No encontré la fila de fechas (días del mes) en la hoja de producción.');

    const n = v => (Modelo.isNum(v) ? v : Sesion.parseNum(String(v ?? '')) || 0);
    const acum = new Map();
    let maq = null;
    for (let r = filaFechas + 1; r <= maxRow; r++) {
      const a = String(ExcelXml.cv(cells, 'A', r) ?? '')
          .trim()
          .toUpperCase(),
        code = Sesion.parseCode(ExcelXml.cv(cells, 'C', r));
      if (a && INFO_FIN.test(a)) maq = null;
      if (a && !code) {
        const k = Object.keys(INFO_MAQUINAS).find(x => a.replace(/\s+/g, ' ') === x);
        if (k) maq = INFO_MAQUINAS[k];
        continue; // título de máquina o de familia
      }
      if (!maq || !code || !/^\d{4,8}$/.test(String(code))) continue;
      const daily = {};
      let tot = 0;
      for (const [c, d] of Object.entries(dias)) {
        const v = n(ExcelXml.cv(cells, c, r));
        if (v > 0) {
          daily[d] = v;
          tot += v;
        }
      }
      if (tot <= 0) continue;
      const key = maq + '|' + code;
      const o = acum.get(key) || {
        maquina: maq,
        recurso: '',
        seq: 0,
        material: String(code),
        desc: Modelo.norm(ExcelXml.cv(cells, 'A', r)) || '',
        op: 'INFO|' + key,
        estado: '',
        producido: 0,
        total: 0,
        faltante: 0,
        daily: {}
      };
      o.producido += tot;
      for (const [d, v] of Object.entries(daily)) o.daily[d] = (o.daily[d] || 0) + v;
      acum.set(key, o);
    }
    const orders = [...acum.values()];
    if (!orders.length)
      throw new Error('No encontré producción de materias primas (Cast Line, Promea, inyectoras) en el archivo.');
    const fechasOrden = Object.values(dias).sort();
    return {file: fileName, fecha: fechasOrden[fechasOrden.length - 1], dias: fechasOrden, orders, modo: 'info'};
  }
}

/** Nombre del bloque en el archivo de producción → máquina del programa (null = no es de materias primas). */
const INFO_MAQUINAS = {
  'CASTLINE 1': 'CAST LINE 1',
  'CAST LINE 1': 'CAST LINE 1',
  'CASTLINE 2': 'CAST LINE 2',
  'CAST LINE 2': 'CAST LINE 2',
  PROMEA: 'PERFORADORA',
  PERFORADORA: 'PERFORADORA',
  'INYECTORA 1': 'INYECTORA 1',
  'INYECTORA 2': 'INYECTORA 2'
};
/** Bloques que cierran la parte de materias primas (tampones y otros). */
const INFO_FIN = /KOALA|PALLMAN|TAMPON|BONINO|JKAMPF/;
