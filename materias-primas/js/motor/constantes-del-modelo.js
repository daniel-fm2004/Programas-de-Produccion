/**
 * @modulo motor/constantes-del-modelo.js
 *
 * Constantes del modelo (paro, columnas de pedidos) y utilidades numéricas.
 *
 * Define: PARO_REF, PED_COLS, PED_DATES, PED_LETTERS, isNum, num, norm, asDate, uid, clone, fmtKg
 * Usa:    motor/fechas-y-utilidades.js
 */
'use strict';

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * CONSTANTES Y UTILIDADES DEL MODELO
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Referencia que el Excel usa para el paro de arranque de cada máquina. */
const PARO_REF = 99999;

/** Columnas de PEDIDOS CLIENTES (A…R) en orden. */
const PED_COLS = [
  'fecha_pedido',
  'centro',
  'oc',
  'posicion',
  'material',
  'texto',
  'fecha_doc',
  'entrega',
  'cantidad',
  'um',
  'dias',
  'pedido_venta',
  'orden_imp',
  'tipo',
  'semi',
  'desc_semi',
  'cant_semi',
  'ajuste'
];

/** Columnas de pedidos que son fechas. */
const PED_DATES = new Set(['fecha_pedido', 'fecha_doc', 'entrega']);

/** Letras de las columnas de pedidos. */
const PED_LETTERS = 'ABCDEFGHIJKLMNOPQR'.split('');

/** ¿Es un número finito? */
const isNum = v => typeof v === 'number' && isFinite(v);

/** Número o null. */
const num = v => (isNum(v) ? v : null);

/** Texto sin espacios a los lados (null si queda vacío); otros valores igual. */
function norm(v) {
  if (typeof v === 'string') {
    v = v.trim();
    return v || null;
  }
  return v === undefined ? null : v;
}

/** Date, serial de Excel → Date; otro → null. */
const asDate = v => (v instanceof Date ? v : isNum(v) ? fromSerial(v) : null);

/** Identificador aleatorio de 10 caracteres. */
const uid = () => Math.random().toString(16).slice(2, 12).padEnd(10, '0');

/** Copia profunda (structuredClone). */
const clone = x => structuredClone(x);

/** Kilos con separador de miles. */
const fmtKg = v => Number(v || 0).toLocaleString('en-US', {maximumFractionDigits: 0});
