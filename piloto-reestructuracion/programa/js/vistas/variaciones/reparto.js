/**
 * @modulo vistas/variaciones/reparto.js
 *
 * Reglas de las variaciones: estados, órdenes candidatas y cómo se reparte la cantidad entre las OP.
 *
 * Clase VariacionesReparto — métodos: varEstado, ordStarted, varCandidates, varReparto
 *
 * Define: VAR_EST
 * Usa:    nucleo/estado.js, nucleo/motor.js
 */
'use strict';
class VariacionesReparto {
  /**
   * Estado de una variación (las importadas del Excel sin estado usan la columna "Aceptada": No → rechazada,
   * otro → registro).
   */
  static varEstado(v) {
    if (v.estado) return v.estado;
    return v.aceptada === 'Sí' ? 'historica' : v.aceptada === 'No' ? 'rechazada' : 'historica';
  }

  /** ¿La orden ya entró a producción? (tiene real o su inicio programado ya pasó) */
  static ordStarted(o) {
    const r = C.ord[o.id];
    return !!r && (r.prodC > 0 || (r.start && r.start <= new Date()));
  }

  /**
   * Órdenes candidatas para repartir una variación: las de esa referencia (y máquina), en orden de secuencia;
   * si se escribieron OP, solo esas.
   * @returns {{list, ops}}
   */
  static varCandidates(maq, ref, opsTxt) {
    const ops = String(opsTxt || '')
      .split(/[\s,;]+/)
      .map(Motor.opKey)
      .filter(Boolean);
    let list = S.ordenes.filter(
      o => o.tipo !== 'paro' && String(o.ref) === String(ref).trim() && (!maq || o.maq === maq)
    );
    if (ops.length) list = S.ordenes.filter(o => o.tipo !== 'paro' && ops.includes(Motor.opKey(o.op)));
    return {list, ops};
  }

  /**
   * Reparte el total de cajas entre las órdenes candidatas.
   *   - Ninguna ha entrado a producción → partes iguales:  base = total ÷ n (entero si el total es entero; si
   *     no, a 2 decimales); la última orden recibe el resto para que sume exacto.
   *   - Alguna ya entró → todo a la última OP de la referencia.
   * @returns {{items: [{id, cajas}], regla: texto que explica la regla aplicada}}
   */
  static varReparto(list, total) {
    total = +total || 0;
    if (!list.length || !total) return {items: [], regla: ''};
    const started = list.filter(VariacionesReparto.ordStarted);
    if (!started.length) {
      const n = list.length,
        sg = Math.sign(total),
        abs = Math.abs(total),
        base = Number.isInteger(abs) ? Math.floor(abs / n) : Math.round((abs / n) * 100) / 100; // parte de cada orden
      const items = list.map((o, i) => ({
        id: o.id,
        cajas: sg * (i === n - 1 ? Math.round((abs - base * (n - 1)) * 100) / 100 : base) // la última se lleva el resto
      }));
      return {
        items,
        regla:
          n > 1
            ? `Ninguna de las ${n} OP ha entrado a producción: se reparte en partes iguales.`
            : 'Una sola OP: se asigna completa.'
      };
    }
    const last = list[list.length - 1];
    return {
      items: [{id: last.id, cajas: total}],
      regla: `${started.length} de ${list.length} OP ya ${started.length > 1 ? 'entraron' : 'entró'} a producción: se asigna completa a la última OP de la referencia.`
    };
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * REGLAS DE LAS VARIACIONES
 *    Una VARIACIÓN es una solicitud de aumentar (+) o disminuir (−) las cajas de una referencia.
 *    Ciclo de vida:  pendiente → aceptada → ejecutada (cambia las cajas del programa)   ·   o rechazada.
 *    Al registrarla se REPARTE entre las órdenes de esa referencia (o las OP indicadas):
 *       - si NINGUNA OP ha entrado a producción → partes iguales;
 *       - si alguna ya entró                     → todo a la ÚLTIMA OP de la referencia.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Estados de una variación: [texto, color]. */
const VAR_EST = {
  pendiente: ['Pendiente', 'warn'],
  aceptada: ['Aceptada', 'info'],
  ejecutada: ['Ejecutada', 'good'],
  rechazada: ['Rechazada', 'bad'],
  historica: ['Registro', '']
};
