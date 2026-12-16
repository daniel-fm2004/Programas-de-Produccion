/**
 * @modulo interfaz/utilidades.js
 *
 * Utilidades de la interfaz: DOM, escape, formatos de número y fecha.
 *
 * Define: $, $$, esc, fmtN, MES, DIA, D, pad, fmtD, fmtDY, isoDay, dayKey, ST, V, pendingEdit
 */
'use strict';

/* Programador de Producción · Materias Primas — interfaz de 4 hojas */

// ============================================================ utilidades
const $ = (s, el = document) => el.querySelector(s);

/** Todos los elementos que cumplen el selector, como arreglo. */
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/** Escapa texto para HTML. */
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);

/** Número con d decimales en formato colombiano. */
const fmtN = (v, d = 0) =>
  v == null || v === '' || isNaN(v)
    ? ''
    : Number(v).toLocaleString('es-CO', {maximumFractionDigits: d, minimumFractionDigits: d});

/** Meses abreviados. */
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Días abreviados. */
const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Fecha desde texto "aaaa-mm-ddThh:mm" (hora local) o Date. */
const D = s => {
  if (!s) return null;
  if (s instanceof Date) return s;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
};

/** Dos dígitos. */
const pad = n => String(n).padStart(2, '0');

/** Fecha → "01 dic 06:00" (o sin hora). */
const fmtD = (s, time = true) => {
  const d = D(s);
  if (!d || isNaN(d)) return '';
  const t = `${pad(d.getDate())}-${MES[d.getMonth()]}`;
  return time ? `${t} ${pad(d.getHours())}:${pad(d.getMinutes())}` : t;
};

/** Fecha → "dd/mm/aaaa". */
const fmtDY = s => {
  const d = D(s);
  return d && !isNaN(d) ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : '';
};

/** Primeros 10 caracteres de una fecha ISO. */
const isoDay = s => (s ? String(s).slice(0, 10) : '');

/** Fecha → "aaaa-mm-dd". */
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Estado que entrega el motor (Engine.state()): máquinas, órdenes, indicadores, alertas… Se reemplaza
 * completo con cada operación.
 */
let ST = null;

/** Estado de la vista: hoja activa, máquina filtrada, selección, filtros de cada hoja. */
const V = {
  tab: 'gantt',
  mach: 'all',
  sel: null,
  flash: null,
  gantt: {real: true, dayw: 46, full: false},
  feed: {only: true, open: {}, q: '', view: null, sopen: {}},
  ped: {q: '', estado: '', centro: '', sort: 'trabajo'}
};
let pendingEdit = null; // celda que se abre después de re-dibujar (Enter / Tab)
