/**
 * js/excel/xml-excel.js
 *
 * Clase ExcelXml: abrir el Excel como ZIP y leer o escribir sus hojas en XML.
 */
'use strict';

class ExcelXml {
  /** Ruta del XML de cada hoja visible, por nombre (lee workbook.xml y sus relaciones). */
  static async sheetPaths(z) {
    const wb = await z.text('xl/workbook.xml'),
      rels = await z.text('xl/_rels/workbook.xml.rels');
    const rid = {};
    for (const m of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
      const a = {};
      for (const x of m[1].matchAll(/(\w+)="([^"]*)"/g)) a[x[1]] = x[2];
      if (a.Id && a.Target) rid[a.Id] = a.Target.startsWith('/') ? a.Target.slice(1) : 'xl/' + a.Target;
    }
    const out = {},
      visible = [];
    for (const m of wb.matchAll(/<sheet\b([^>]*?)\/>/g)) {
      const name = Util.unescapeXml(/name="([^"]*)"/.exec(m[1])[1]);
      const r = /r:id="([^"]*)"/.exec(m[1])[1];
      out[name] = rid[r];
      const st = /state="([^"]*)"/.exec(m[1]);
      if (!st || st[1] === 'visible') visible.push(name);
    }
    out.__visible = visible;
    return out;
  }

  /** Textos compartidos del libro (las celdas de texto guardan solo su posición en esta lista). */
  static async sharedStrings(z) {
    if (!z.has('xl/sharedStrings.xml')) return [];
    const xml = await z.text('xl/sharedStrings.xml');
    const out = [];
    for (const si of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      let t = '';
      for (const m of si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) t += m[1];
      if (/<rPh/.test(si[1])) {
        t = '';
        for (const m of si[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g))
          t += m[1];
      }
      out.push(Util.unescapeXml(t));
    }
    return out;
  }

  /** {"COL:FILA": [valor, tieneFormula]} para las columnas pedidas */
  static readCells(xml, cols, sst, rowMin = 0, rowMax = 1e9) {
    const out = new Map();
    CELL_RE.lastIndex = 0;
    let m;
    while ((m = CELL_RE.exec(xml))) {
      const col = m[1];
      if (!cols.has(col)) continue;
      const row = +m[2];
      if (row < rowMin || row > rowMax) continue;
      const attrs = m[3],
        body = m[4] || '';
      const hasF = body.includes('<f');
      const v = /<v>([\s\S]*?)<\/v>/.exec(body);
      const t = (/\bt="(\w+)"/.exec(attrs) || [, 'n'])[1];
      let val = null;
      if (t === 's' && v) val = sst[+v[1]];
      else if (t === 'inlineStr') {
        val = '';
        for (const x of body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) val += x[1];
        val = Util.unescapeXml(val);
      } else if ((t === 'str' || t === 'e') && v) val = Util.unescapeXml(v[1]);
      else if (t === 'b' && v) val = v[1] === '1';
      else if (v) {
        const f = parseFloat(v[1]);
        val = isNaN(f) ? v[1] : f;
      }
      out.set(col + ':' + row, [val, hasF]);
    }
    return out;
  }

  /** Valor de una celda ya leída (columna, fila). */
  static cv(cells, col, row) {
    const x = cells.get(col + ':' + row);
    return x ? x[0] : null;
  }

  // ---------------------------------------------------------- traducción de fórmulas compartidas
  static translateFormula(f, fromRef, toRef) {
    const a = /([A-Z]+)(\d+)/.exec(fromRef),
      b = /([A-Z]+)(\d+)/.exec(toRef);
    const dc = Util.colIdx(b[1]) - Util.colIdx(a[1]),
      dr = +b[2] - +a[2];
    return f
      .split(/("(?:[^"]|"")*")/)
      .map((seg, i) =>
        i % 2
          ? seg
          : seg.replace(
              /(^|[^A-Za-z0-9_.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g,
              (m, pre, dcol, col, drow, row) =>
                pre + dcol + (dcol ? col : Util.colLetter(Util.colIdx(col) + dc)) + drow + (drow ? row : +row + dr)
            )
      )
      .join('');
  }

  // ---------------------------------------------------------- escribir celdas
  static cellXml(ref, style, value) {
    const s = style ? ` s="${style}"` : '';
    if (Array.isArray(value) && value[0] === 'f') return `<c r="${ref}"${s}><f>${Util.escapeXml(value[1])}</f></c>`;
    if (value instanceof Date) value = Util.toSerial(value);
    if (value === null || value === undefined || value === '') return `<c r="${ref}"${s}/>`;
    if (typeof value === 'boolean') value = value ? 1 : 0;
    if (typeof value === 'number') return `<c r="${ref}"${s}><v>${String(value)}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${Util.escapeXml(value)}</t></is></c>`;
  }

  /**
   * Convierte una fórmula compartida en fórmulas normales en cada celda, para poder escribir encima de una sin
   * dañar las demás.
   */
  static unshare(xml, si) {
    const mre = new RegExp(`<c r="([A-Z]+\\d+)"[^>]*?>\\s*<f t="shared"([^>]*?)\\bsi="${si}"([^>/]*)>([^<]*)</f>`);
    const master = mre.exec(xml);
    if (!master) return xml;
    const mref = master[1],
      ftext = Util.unescapeXml(master[4]);
    const pat = new RegExp(
      `(<c r="([A-Z]+\\d+)"[^>]*?>\\s*)(<f t="shared"[^>]*?\\bsi="${si}"[^>/]*?(?:/>|>[^<]*</f>))`,
      'g'
    );
    return xml.replace(
      pat,
      (m, pre, ref) =>
        pre + `<f>${Util.escapeXml(ref === mref ? ftext : ExcelXml.translateFormula(ftext, mref, ref))}</f>`
    );
  }

  /** Aplica {"COL:FILA": valor} al XML de una hoja. Devuelve [xml, seBorroFormula]. */
  static patchSheet(xml, changes) {
    let removed = false;
    for (const k of changes.keys()) {
      const [col, row] = k.split(':');
      const m = new RegExp(`<c r="${col}${row}"[^>]*>\\s*<f t="shared"[^>]*\\bsi="(\\d+)"`).exec(xml);
      if (m && /<f t="shared"[^>]*\bref="/.test(m[0])) xml = ExcelXml.unshare(xml, m[1]);
    }
    const byRow = new Map();
    for (const [k, v] of changes) {
      const [col, row] = k.split(':');
      if (!byRow.has(+row)) byRow.set(+row, []);
      byRow.get(+row).push([col, v]);
    }
    const rowsSorted = [...byRow.keys()].sort((a, b) => a - b);
    // índice de posiciones de filas (búsqueda secuencial)
    let out = '',
      pos = 0;
    for (const row of rowsSorted) {
      const re = new RegExp(`<row r="${row}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`, 'g');
      re.lastIndex = pos;
      const rm = re.exec(xml);
      if (!rm) throw new Error(`La fila ${row} no existe en la hoja; no se puede escribir de forma segura`);
      let rx = rm[0];
      if (rx.endsWith('/>')) rx = rx.slice(0, -2) + '></row>';
      for (const [col, v] of byRow.get(row)) {
        const ref = col + row;
        const cm = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`).exec(rx);
        if (cm) {
          const st = /\bs="(\d+)"/.exec(cm[1]);
          if (cm[2] && cm[2].includes('<f')) removed = true;
          rx = rx.slice(0, cm.index) + ExcelXml.cellXml(ref, st && st[1], v) + rx.slice(cm.index + cm[0].length);
        } else {
          const target = Util.colIdx(col);
          let at = -1;
          for (const c of rx.matchAll(/<c r="([A-Z]+)\d+"/g))
            if (Util.colIdx(c[1]) > target) {
              at = c.index;
              break;
            }
          if (at < 0) at = rx.lastIndexOf('</row>');
          rx = rx.slice(0, at) + ExcelXml.cellXml(ref, null, v) + rx.slice(at);
        }
      }
      out += xml.slice(pos, rm.index) + rx;
      pos = rm.index + rm[0].length;
    }
    return [out + xml.slice(pos), removed];
  }
}

/** Lector y escritor mínimo de archivos ZIP (.xlsx/.xlsm son ZIP con XML adentro), sin librerías. */
class Zip {
  /** Lee el directorio central del ZIP: nombre, posición y tamaño de cada parte. */
  constructor(buf) {
    this.u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = (this.dv = new DataView(this.u8.buffer, this.u8.byteOffset, this.u8.byteLength));
    let e = this.u8.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('El archivo no es un Excel válido (.xlsx/.xlsm)');
    const n = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    this.entries = [];
    this.byName = {};
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Zip dañado');
      const nl = dv.getUint16(p + 28, true),
        el = dv.getUint16(p + 30, true),
        cl = dv.getUint16(p + 32, true);
      const ent = {
        madeBy: dv.getUint16(p + 4, true),
        flags: dv.getUint16(p + 8, true),
        method: dv.getUint16(p + 10, true),
        time: dv.getUint16(p + 12, true),
        date: dv.getUint16(p + 14, true),
        crc: dv.getUint32(p + 16, true),
        csize: dv.getUint32(p + 20, true),
        usize: dv.getUint32(p + 24, true),
        extAttr: dv.getUint32(p + 38, true),
        offset: dv.getUint32(p + 42, true),
        name: TDdec.decode(this.u8.subarray(p + 46, p + 46 + nl))
      };
      this.entries.push(ent);
      this.byName[ent.name] = ent;
      p += 46 + nl + el + cl;
    }
  }

  /** ¿Existe la parte? */
  has(name) {
    return !!this.byName[name];
  }

  /** Bytes comprimidos de una parte. */
  raw(ent) {
    const o = ent.offset,
      nl = this.dv.getUint16(o + 26, true),
      el = this.dv.getUint16(o + 28, true);
    return this.u8.subarray(o + 30 + nl + el, o + 30 + nl + el + ent.csize);
  }

  /** Bytes descomprimidos de una parte. */
  async bytes(name) {
    const ent = this.byName[name];
    if (!ent) throw new Error('Falta la parte ' + name);
    const raw = this.raw(ent);
    return ent.method === 0 ? raw.slice() : await Util.inflateRaw(raw);
  }

  /** Texto (UTF-8) de una parte. */
  async text(name) {
    return TDdec.decode(await this.bytes(name));
  }

  /** Copia del zip: las partes de `patched` (nombre -> texto) se reemplazan,
      las de `drop` se omiten y el resto se copia byte a byte (ya comprimido). */
  async rebuild(patched, drop = new Set()) {
    const parts = [],
      central = [];
    let offset = 0;
    for (const ent of this.entries) {
      if (drop.has(ent.name)) continue;
      let data,
        crc,
        csize,
        usize,
        method = ent.method;
      if (Object.prototype.hasOwnProperty.call(patched, ent.name)) {
        const u = TE.encode(patched[ent.name]);
        crc = Util.crc32(u);
        usize = u.length;
        data = await Util.deflateRaw(u);
        csize = data.length;
        method = 8;
      } else {
        data = this.raw(ent);
        crc = ent.crc;
        csize = ent.csize;
        usize = ent.usize;
      }
      const nameB = TE.encode(ent.name),
        flags = ent.flags & 0x0800;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, flags, true);
      lh.setUint16(8, method, true);
      lh.setUint16(10, ent.time, true);
      lh.setUint16(12, ent.date, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, csize, true);
      lh.setUint32(22, usize, true);
      lh.setUint16(26, nameB.length, true);
      lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), nameB, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, ent.madeBy, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, flags, true);
      ch.setUint16(10, method, true);
      ch.setUint16(12, ent.time, true);
      ch.setUint16(14, ent.date, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, csize, true);
      ch.setUint32(24, usize, true);
      ch.setUint16(28, nameB.length, true);
      ch.setUint32(38, ent.extAttr, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), nameB);
      offset += 30 + nameB.length + data.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const eo = new DataView(new ArrayBuffer(22));
    const n = central.length / 2;
    eo.setUint32(0, 0x06054b50, true);
    eo.setUint16(8, n, true);
    eo.setUint16(10, n, true);
    eo.setUint32(12, cdSize, true);
    eo.setUint32(16, offset, true);
    return [...parts, ...central, new Uint8Array(eo.buffer)];
  }
}

/** Expresión para leer cada celda <c> del XML (referencia, atributos y contenido). */
const CELL_RE = /<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
