/**
 * @modulo nucleo/utilidades.js
 *
 * Funciones genéricas sin estado: selección del DOM ($, $$), escape HTML, formatos numéricos y de fecha
 * (es-CO), conversión de números con coma/punto, fórmulas del real (Tampones), descargas y normalización de
 * nombres.
 *
 * Clase Util — métodos: $, $$, esc, clone, uid, n0, n1, n2, pct, pad, parseLocal, toLocalISO, dkey, fdt, fd,
 *         fH, serialToDate, fxF, fxAttr, fxTitle, isFormula, evalFormula, parseNum, parseDateAny,
 *         parseTimeAny, toast, download, normName, serialToLocal
 *
 * Define: DOW, MES, nf0, nf1, nf2, FX_ON, MESES_C
 * Usa:    configuracion-linea.js
 */
'use strict';
class Util {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 1. DOM Y TEXTO
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Primer elemento que cumple el selector CSS (como document.querySelector). */
  static $(s, r = document) {
    return r.querySelector(s);
  }

  /** Todos los elementos que cumplen el selector, como arreglo. */
  static $$(s, r = document) {
    return [...r.querySelectorAll(s)];
  }

  /** Escapa texto para insertarlo en HTML sin riesgo (& < > " '). */
  static esc(s) {
    return String(s ?? '').replace(
      /[&<>"']/g,
      c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]
    );
  }

  /** Copia profunda de un objeto de datos (vía JSON). */
  static clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  /** Identificador aleatorio corto, p. ej. "o4k2j9xq" (prefijo + 7 caracteres). */
  static uid(p = 'o') {
    return p + Math.random().toString(36).slice(2, 9);
  }

  /** Número sin decimales (vacío si no es número). Ej.: 12345.6 → "12.346". */
  static n0(v) {
    return v == null || isNaN(v) ? '' : nf0.format(v);
  }

  /** Número con 1 decimal. Ej.: 3.25 → "3,3". */
  static n1(v) {
    return v == null || isNaN(v) ? '' : nf1.format(v);
  }

  /** Número con 2 decimales. */
  static n2(v) {
    return v == null || isNaN(v) ? '' : nf2.format(v);
  }

  /** Fracción como porcentaje con 1 decimal. Ej.: 0.934 → "93,4%"; inválido → "–". */
  static pct(v) {
    return v == null || !isFinite(v) ? '–' : (v * 100).toFixed(1).replace('.', ',') + '%';
  }

  /** Rellena con cero a dos dígitos: 5 → "05". */
  static pad(n) {
    return String(n).padStart(2, '0');
  }

  /** Convierte "aaaa-mm-ddThh:mm" en una fecha LOCAL (sin conversión de zona horaria). */
  static parseLocal(s) {
    // 'YYYY-MM-DDTHH:mm'
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s || '');
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }

  /** Fecha → "aaaa-mm-ddThh:mm" en hora local (formato en que se guardan las fechas). */
  static toLocalISO(d) {
    return d
      ? `${d.getFullYear()}-${Util.pad(d.getMonth() + 1)}-${Util.pad(d.getDate())}T${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}`
      : '';
  }

  /** Fecha → "aaaa-mm-dd" (clave de día, la que usa la ZP11N). */
  static dkey(d) {
    return `${d.getFullYear()}-${Util.pad(d.getMonth() + 1)}-${Util.pad(d.getDate())}`;
  }

  /** Fecha → "dd/mm hh:mm". */
  static fdt(d) {
    return d
      ? `${Util.pad(d.getDate())}/${Util.pad(d.getMonth() + 1)} ${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}`
      : '';
  }

  /** Fecha → "dd/mm/aaaa". */
  static fd(d) {
    return d ? `${Util.pad(d.getDate())}/${Util.pad(d.getMonth() + 1)}/${d.getFullYear()}` : '';
  }

  /** Minutos → horas con 1 decimal. Ej.: 90 → "1,5 h". */
  static fH(min) {
    return (min / 60).toFixed(1).replace('.', ',') + ' h';
  }

  /**
   * Número de serie de Excel → fecha local.
   * Excel cuenta días desde el 30/12/1899; 25569 es el serial del 01/01/1970 (inicio del reloj de JavaScript):
   *   milisegundos = (serial − 25569) × 86.400.000
   * Se leen los componentes en UTC y se arma la fecha local, para que 06:00 en Excel siga siendo 06:00.
   */
  static serialToDate(s) {
    const u = new Date(Math.round((s - 25569) * 86400000));
    return new Date(
      u.getUTCFullYear(),
      u.getUTCMonth(),
      u.getUTCDate(),
      u.getUTCHours(),
      u.getUTCMinutes(),
      u.getUTCSeconds()
    );
  }

  /** Texto de la fórmula guardada para la orden o en el día d, o "" si ese día no tiene fórmula. */
  static fxF(o, d) {
    return FX_ON && o.realF && o.realF[d] && o.real && o.real[d] != null ? o.realF[d] : '';
  }

  /** Atributos HTML para marcar una celda que tiene fórmula (clase fx + data-fx con el texto). */
  static fxAttr(o, d, v) {
    const f = Util.fxF(o, d);
    return f ? `data-fx="${Util.esc(f)}" class="fx"` : '';
  }

  /** Texto de ayuda de la celda: "Plain: 31000/11000 = 2,8 cj". */
  static fxTitle(o, d, v) {
    const f = Util.fxF(o, d);
    return f ? `Plain: ${Util.esc(f)} = ${Util.n1(v)} cj (clic para editar la fórmula) · ` : '';
  }

  /** ¿El texto digitado es una fórmula? (empieza con "=" o, en Tampones, contiene + − × ÷ o paréntesis). */
  static isFormula(v) {
    return (FX_ON && /[+\-*/x×÷()]/.test(String(v).replace(/^\s*-/, '').replace(/^=/, ''))) || /^\s*=/.test(String(v));
  }

  /**
   * Calcula una fórmula digitada por el usuario.
   * Pasos:
   *   1. quita el "=" inicial y cambia x / × por * y ÷ por /;
   *   2. interpreta cada número en formato colombiano o inglés:
   *        "1.234,5" → 1234.5   ·   "2,5" → 2.5   ·   "31.000" → 31000   ·   "2.5" → 2.5;
   *   3. solo acepta dígitos, punto, + − * / y paréntesis (nada de código);
   *   4. evalúa la operación.
   * @returns {number} resultado, o NaN si no es válida
   */
  static evalFormula(str) {
    let x = String(str).trim().replace(/^=/, '').replace(/[x×]/gi, '*').replace(/÷/g, '/').replace(/\s+/g, '');
    x = x.replace(/\d[\d.,]*/g, t => {
      if (t.includes('.') && t.includes(',')) return t.replace(/\./g, '').replace(',', '.');
      if (t.includes(',')) return t.replace(',', '.');
      if (/^\d{1,3}(\.\d{3})+$/.test(t)) return t.replace(/\./g, '');
      return t;
    });
    if (!/^[0-9.+\-*/()]+$/.test(x)) return NaN;
    try {
      const r = Function('"use strict";return (' + x + ')')();
      return typeof r === 'number' && isFinite(r) ? r : NaN;
    } catch (_) {
      return NaN;
    }
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 4. LECTURA DE NÚMEROS, FECHAS Y HORAS ESCRITOS DE CUALQUIER FORMA
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Lee un número escrito en formato colombiano o inglés, como viene de SAP o de Excel.
   *   "1.234,56" → 1234.56   ·   "1,234.56" → 1234.56   ·   "12,5" → 12.5   ·   "150-" → −150 (SAP pone el
   *   signo al final)
   * Regla: si hay punto y coma, el separador decimal es el que aparece de último.
   * @returns {number} NaN si está vacío
   */
  static parseNum(v) {
    if (v == null || v === '') return NaN;
    if (typeof v === 'number') return v;
    let s = String(v).trim().replace(/\s/g, '');
    let neg = false;
    if (/-$/.test(s)) {
      neg = true;
      s = s.slice(0, -1);
    }
    if (s.includes(',') && s.includes('.')) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (s.includes(',')) s = s.replace(',', '.');
    const n = parseFloat(s);
    return neg ? -n : n;
  }

  /**
   * Lee una fecha de Excel o SAP en cualquier formato: serial de Excel, "dd/mm/aaaa [hh:mm]", "dd.mm.aa" o
   * "aaaa-mm-dd [hh:mm]". Años de 2 dígitos se toman como 20xx.
   * @returns {Date|null}
   */
  static parseDateAny(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return v;
    if (typeof v === 'number') return v > 20000 ? Util.serialToDate(v) : null;
    const s = String(v).trim();
    let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (m) {
      let y = +m[3];
      if (y < 100) y += 2000;
      return new Date(y, +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    }
    m = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    return null;
  }

  /**
   * Lee una hora y la devuelve en minutos desde medianoche. Acepta Date, fracción de día de Excel (0,25 = 06:00
   * = 360 min) o texto "hh:mm[:ss]".
   */
  static parseTimeAny(v) {
    // -> minutos desde medianoche
    if (v == null || v === '') return null;
    if (v instanceof Date) return v.getHours() * 60 + v.getMinutes() + v.getSeconds() / 60;
    if (typeof v === 'number') {
      const f = v % 1;
      return Math.round(f * 1440 * 100) / 100;
    }
    const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(v));
    return m ? +m[1] * 60 + +m[2] + +(m[3] || 0) / 60 : null;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 5. MENSAJES Y DESCARGAS
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Muestra un mensaje breve en la esquina durante ms milisegundos. */
  static toast(msg, ms = 2400) {
    const t = Util.$('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(Util.toast._t);
    Util.toast._t = setTimeout(() => t.classList.remove('show'), ms);
  }

  /** Descarga un Blob como archivo con el nombre indicado. */
  static download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }

  /**
   * Texto normalizado para comparar nombres: sin tildes, en mayúsculas y con espacios simples. Ej.: " Máquina
   * inco 1" → "MAQUINA INCO 1".
   */
  static normName(s) {
    return String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Número de serie de Excel → fecha local (misma fórmula que serialToDate; la usa la BD MB51). */
  static serialToLocal(s) {
    const ms = Math.round((s - 25569) * 864e5);
    const d = new Date(ms);
    return new Date(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate(),
      d.getUTCHours(),
      d.getUTCMinutes(),
      d.getUTCSeconds()
    );
  }
}

/** Días de la semana abreviados (0 = domingo, como Date.getDay()). */
const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Nombres de los meses en minúscula (0 = enero). */
const MES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre'
];

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 2. FORMATOS DE NÚMERO Y FECHA
 *    Formato colombiano (es-CO): punto de miles y coma decimal.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Formateadores numéricos: sin decimales, con 1 y con 2 decimales. */
const nf0 = new Intl.NumberFormat('es-CO', {maximumFractionDigits: 0});
const nf1 = new Intl.NumberFormat('es-CO', {maximumFractionDigits: 1, minimumFractionDigits: 1});
const nf2 = new Intl.NumberFormat('es-CO', {maximumFractionDigits: 2, minimumFractionDigits: 2});

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 3. FÓRMULAS EN EL REAL (solo Tampones)
 *    En Tampones el real de algunos días llega del sistema Plain como una operación, por ejemplo 31000/11000
 *    (unidades ÷ unidades por caja = cajas) o (31000+4500)/11000. La app guarda el texto de la fórmula
 *    (o.realF) y el resultado en cajas (o.real), y permite editarla.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** true solo en el programa de Tampones (único que usa fórmulas en el real). */
const FX_ON = LINE.tipo === 'TAMPONES';

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 6. OTROS AYUDANTES
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Nombres de los meses con mayúscula inicial ("Enero"…). */
const MESES_C = MES.map(m => m.replace(/^./, c => c.toUpperCase()));
