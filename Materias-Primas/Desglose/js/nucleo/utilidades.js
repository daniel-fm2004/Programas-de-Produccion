/**
 * js/nucleo/utilidades.js
 *
 * Clase Util: fechas y utilidades generales.
 */
'use strict';

class Util {
  /** Serial de Excel → fecha "naive" (UTC = hora de pared), redondeada al segundo. */
  static fromSerial(v) {
    return new Date(XL_EPOCH + Math.round((v * DAY) / 1000) * 1000);
  }

  /** Fecha naive → serial de Excel (días desde el 30/12/1899). */
  static toSerial(d) {
    return (d.getTime() - XL_EPOCH) / DAY;
  }

  /** Fecha → "aaaa-mm-ddThh:mm". */
  static isoMin(d) {
    return d instanceof Date ? d.toISOString().slice(0, 16) : d;
  }

  /** Fecha → "aaaa-mm-dd". */
  static isoDate(d) {
    return d.toISOString().slice(0, 10);
  }

  /** Medianoche del mismo día. */
  static dayStart(d) {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }

  /** Suma minutos. */
  static addMin(d, m) {
    return new Date(d.getTime() + m * MIN);
  }

  /** Suma días. */
  static addDays(d, n) {
    return new Date(d.getTime() + n * DAY);
  }

  /** Fecha → "01-Dec". */
  static fmtDM(d) {
    return `${String(d.getUTCDate()).padStart(2, '0')}-${MESES[d.getUTCMonth()]}`;
  }

  /** Fecha → "01-Dec 06:00". */
  static fmtDMHM(d) {
    return `${Util.fmtDM(d)} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  }

  /** Decodifica entidades XML (&amp;, &#123;…). */
  static unescapeXml(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, g) => {
      if (g[0] === '#') return String.fromCodePoint(g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
      return {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"}[g];
    });
  }

  /** Escapa texto para XML. */
  static escapeXml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /** Letras de columna → número (A = 1). */
  static colIdx(c) {
    let n = 0;
    for (const ch of c) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n;
  }

  /** Número de columna → letras (1 = A). */
  static colLetter(n) {
    let s = '';
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  /** Escapa texto para usarlo dentro de una expresión regular. */
  static escRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /** Suma de verificación CRC-32 (la exige el formato ZIP). */
  static crc32(u8) {
    if (!CRC_T) {
      CRC_T = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        CRC_T[n] = c >>> 0;
      }
    }
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /** Pasa bytes por un stream de compresión del navegador. */
  static async streamBytes(u8, stream) {
    const s = new Blob([u8]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  /** Descomprime (deflate) una parte del ZIP. */
  static inflateRaw(u8) {
    return Util.streamBytes(u8, new DecompressionStream('deflate-raw'));
  }

  /** Comprime (deflate) una parte del ZIP. */
  static deflateRaw(u8) {
    return Util.streamBytes(u8, new CompressionStream('deflate-raw'));
  }
}

// ---------------------------------------------------------- fechas "naive"
// Todas las fechas se manejan como Date en UTC que representa la hora de pared
// (igual que las fechas sin zona de Excel). Así no influye la zona horaria del PC.
const XL_EPOCH = Date.UTC(1899, 11, 30);

/** Milisegundos en un minuto (MIN) y en un día (DAY). */
const MIN = 60000,
  DAY = 86400000;

/** Meses abreviados en inglés (formato de fecha del Excel). */
const MESES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------------------------------------------------------- utilidades
const TE = new TextEncoder(),
  TDdec = new TextDecoder('utf-8');

/** Tabla de CRC-32 (se arma la primera vez). */
let CRC_T = null;
