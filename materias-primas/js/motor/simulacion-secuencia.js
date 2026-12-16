/**
 * @modulo motor/simulacion-secuencia.js
 *
 * Simulación de la hoja SECUENCIA: fechas de inicio y fin de cada orden.
 *
 * Define: availMin, runMin, atBoundary, simulate
 * Usa:    motor/fechas-y-utilidades.js
 */
'use strict';

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * SIMULACIÓN DE LA HOJA SECUENCIA
 *    Reproduce el cálculo de la hoja SECUENCIA del Excel. El tiempo se mide en MINUTOS desde el origen del
 *    mes (MOVIMIENTOS!C4, normalmente el día 1 a las 06:00); cada día productivo dura 1.440 min, de los
 *    cuales están disponibles los que diga el calendario de la máquina (el resto es paro).
 *    Para cada máquina, en orden de secuencia:
 *       1. paro de arranque (referencia 99999): ocupa "días de paro" × 1.440 min; si es NEGATIVO, la secuencia
 *          arranca esos días ANTES del inicio del mes (adelanta todas las órdenes);
 *       2. cada orden: minutos de producción = kg ÷ velocidad real (kg/min, hoja DATOS);
 *          se van llenando los minutos disponibles de cada día y los kg se reparten por día en proporción:
 *             kg del día = kg de la orden × minutos usados ese día ÷ minutos totales de la orden
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Minutos disponibles de la máquina en un día (según su calendario; 1.440 si no aparece). El primer día
 * cuenta completo si el paro de arranque no consume tiempo.
 */
function availMin(m, origin, day) {
  if (day === 0 && !m.paro_cuenta) return 1440;
  const t = isoDate(addDays(origin, day));
  for (const c of m.calendar) if (isoDate(c[0]) === t) return Math.max(0, c[1]);
  return 1440;
}

/**
 * Ocupa "minutes" minutos desde el minuto t, saltando el tiempo no disponible de cada día.
 * Si se pasan daily y kg, reparte los kg por día en proporción a los minutos usados.
 * @returns [minuto de inicio, minuto de fin]
 */
function runMin(m, origin, t, minutes, daily, kg) {
  let start = null,
    rem = minutes;
  const total = minutes > 0 ? minutes : 1;
  let guard = 0;
  while (rem > 1e-9 && ++guard < 2000) {
    const day = Math.floor(t / 1440 + 1e-12),
      dayEnd = day * 1440 + availMin(m, origin, day);
    if (t >= dayEnd - 1e-9) {
      t = (day + 1) * 1440;
      continue;
    }
    if (start === null) start = t;
    const use = Math.min(rem, dayEnd - t);
    if (daily && kg) daily[day] = (daily[day] || 0) + (kg * use) / total; // kg del día ∝ minutos usados
    t += use;
    rem -= use;
  }
  return [start === null ? t : start, t];
}

/**
 * ¿El fin e cae justo en el límite del tiempo disponible del día? (el Excel lo muestra en el inicio del día
 * siguiente)
 */
function atBoundary(m, origin, e) {
  const day = Math.floor((e - 1e-6) / 1440);
  return Math.abs(e - (day * 1440 + availMin(m, origin, day))) < 0.01;
}

/**
 * Simula la secuencia de todas las máquinas (ver explicación de la sección).
 * @returns {[máquina]: {rows: [{uid, ini, fin, min, vel_nom, vel_real, daily: {día: kg}, borde}], paro, fin}}
 */
function simulate(p) {
  const origin = p.origin,
    out = {};
  for (const [key, m] of Object.entries(p.machines)) {
    let t = 0,
      paro = null;
    const rows = [];
    if (m.paro_row !== null && m.paro_dias > 0 && m.paro_cuenta) {
      const [s, e] = runMin(m, origin, t, m.paro_dias * 1440);
      paro = {ini: addMin(origin, s), fin: addMin(origin, e), dias: m.paro_dias, borde: atBoundary(m, origin, e)};
      t = e;
    } else if (m.paro_row !== null && m.paro_dias < 0) {
      // PARO NEGATIVO: la secuencia arranca |días| antes del inicio del mes (adelanta todas las órdenes); lo que cae antes del mes no suma al plan del mes
      t = m.paro_dias * 1440; // arranca |días| antes del origen
      paro = {ini: addMin(origin, t), fin: origin, dias: m.paro_dias, negativo: true};
    } else if (m.paro_row !== null) paro = {ini: origin, fin: origin, dias: m.paro_dias, ignorado: m.paro_dias > 0};
    for (const o of m.active) {
      const sp = p.speed(m.name, o.ref),
        vel = sp ? sp[1] : null,
        kg = +(o.kg || 0);
      const prod = vel ? kg / vel : 0, // minutos de producción = kg ÷ velocidad real
        daily = {};
      const [s, e] = runMin(m, origin, t, prod, daily, kg);
      t = e;
      rows.push({
        uid: o.uid,
        ini: addMin(origin, s),
        fin: addMin(origin, e),
        min: prod,
        vel_nom: sp ? sp[0] : null,
        vel_real: vel,
        daily,
        borde: prod > 0 && atBoundary(m, origin, e)
      });
    }
    out[key] = {rows, paro, fin: addMin(origin, t)};
  }
  return out;
}
