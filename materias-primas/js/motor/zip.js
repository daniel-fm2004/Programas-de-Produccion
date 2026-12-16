/**
 * @modulo motor/zip.js
 *
 * Lectura y reescritura de archivos .xlsx/.xlsm (ZIP) sin librerías, con
 * DecompressionStream/CompressionStream del navegador.
 *
 * Define: Zip
 * Usa:    motor/fechas-y-utilidades.js
 */
'use strict';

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
    return ent.method === 0 ? raw.slice() : await inflateRaw(raw);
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
        crc = crc32(u);
        usize = u.length;
        data = await deflateRaw(u);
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
