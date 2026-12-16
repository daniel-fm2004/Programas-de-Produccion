/**
 * @modulo vistas/variaciones/volumen.js
 *
 * Volumen por máquina (SR / FC / plan de producción leídos de MOVIMIENTOS) y el impacto de una variación
 * sobre ese volumen.
 *
 * Clase VariacionesVolumen — métodos: parseVolMaq, MM, ppMaq, volInfo, dispHtml, volCardHtml, volImpact,
 *         volImpactHtml, tiempoLibreMes, libreHtml
 * Usa:    nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/movimientos.js
 */
'use strict';
class VariacionesVolumen {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * VOLUMEN POR MÁQUINA (SR / FC / plan de producción)
   *    SR  = volumen comprometido del mes (Sales Requirement), en unidades;  FC = pronóstico.
   *    Plan de producción = Σ (cajas de cada orden × conteo) de la máquina.
   *    Disponible para balanceo = SR − plan de producción   (negativo = se programó más de lo comprometido).
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  // Lee de la hoja MOVIMIENTOS las casillas FC / SR <mes> / PP o Plan de producción de cada bloque "BALANCEO DE LÍNEA <máquina>"
  static parseVolMaq(rows, idOf) {
    const out = {};
    let mid = null;
    for (const r of rows) {
      if (!r) continue;
      for (const v of r)
        if (typeof v === 'string') {
          const m = /balanceo\s+de\s+l[ií]nea\s+(.+)$/i.exec(v.trim());
          if (m) {
            mid = idOf(m[1].trim());
            break;
          }
        }
      if (!mid) continue;
      const lb = typeof r[1] === 'string' ? r[1].trim() : '',
        x = r[2];
      if (!lb || typeof x !== 'number') continue;
      const V = (out[mid] = out[mid] || {});
      if (/^sr\b/i.test(lb) && V.sr == null) {
        V.sr = x;
        V.lbl = lb.replace(/\s+/g, ' ').replace(/^sr/i, 'SR');
      } else if (/^fc\b/i.test(lb) && V.fc == null) V.fc = x;
      else if (/^(pp|plan)/i.test(lb) && V.ppX == null) V.ppX = x;
    }
    return out;
  }

  /** Unidades en millones (3 decimales si es menos de 10 millones, si no 2). Ej.: 4.250.000 → "4,250". */
  static MM(v) {
    return v == null || v === '' || isNaN(v)
      ? '–'
      : (v / 1e6).toLocaleString('es-CO', {
          minimumFractionDigits: Math.abs(v) < 1e7 ? 3 : 2,
          maximumFractionDigits: Math.abs(v) < 1e7 ? 3 : 2
        });
  }

  /** Plan de producción de la máquina en unidades = Σ cajas × conteo de sus órdenes (+ extra). */
  static ppMaq(mid, extra = 0) {
    if (!C) return 0;
    let s = 0;
    for (const o of S.ordenes)
      if (o.maq === mid && o.tipo !== 'paro') {
        const r = C.ord[o.id];
        s += (+o.cajas || 0) * (r ? r.conteo || 0 : 0);
      }
    return s + extra;
  }

  /** Volumen de una máquina: {V (datos guardados), sr, pp (plan), disp = sr − pp}. */
  static volInfo(mid) {
    const V = (S.volMaq || {})[mid] || {};
    const pp = VariacionesVolumen.ppMaq(mid);
    const sr = V.sr != null && V.sr !== '' ? +V.sr : null;
    return {V, sr, pp, disp: sr == null ? null : sr - pp}; // disponible = SR − plan
  }

  /** Disponible en verde (positivo) o rojo (negativo). */
  static dispHtml(d) {
    return d == null
      ? '<span class="muted">sin SR</span>'
      : `<b style="color:${d < 0 ? 'var(--bad)' : 'var(--good)'}">${d > 0 ? '+' : ''}${VariacionesVolumen.MM(d)}</b>`;
  }

  /**
   * Tarjeta "Volumen por máquina": SR, FC, plan, disponible, % del SR usado (plan ÷ SR) y variaciones
   * ejecutadas.
   */
  static volCardHtml() {
    const maqs = S.maquinas;
    return `<section class="card"><div class="card-h"><h3>Volumen por máquina</h3><span class="muted">Millones de unidades · Disponible para balanceo = SR − plan de producción actual (se recalcula con cada variación y cambio en Movimientos)</span></div><div class="tscroll"><table class="t">
      <thead><tr><th class="l">Máquina</th><th class="l">Referencia del SR</th><th>SR (MM und)</th><th>FC (MM und)</th><th>Plan de producción</th><th>Disponible para balanceo</th><th>Uso del SR</th><th>Var. ejecutadas</th></tr></thead><tbody>
      ${maqs
        .map(m => {
          const {V, sr, pp, disp} = VariacionesVolumen.volInfo(m.id);
          const ve = S.ordenes
            .filter(o => o.maq === m.id && o.vars)
            .reduce((a, o) => a + o.vars.reduce((b, x) => b + x.delta, 0) * ((C.ord[o.id] || {}).conteo || 0), 0);
          return `<tr><td class="l"><span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}</td>
          <td class="l"><input class="inp sm" style="width:110px" data-vol="${m.id}" data-k="lbl" value="${Util.esc(V.lbl || '')}" placeholder="SR Nov.26"></td>
          <td><input class="inp sm num" style="width:90px" data-vol="${m.id}" data-k="sr" value="${sr == null ? '' : (sr / 1e6).toFixed(3).replace('.', ',')}" placeholder="0,000"></td>
          <td><input class="inp sm num" style="width:90px" data-vol="${m.id}" data-k="fc" value="${V.fc == null || V.fc === '' ? '' : (V.fc / 1e6).toFixed(3).replace('.', ',')}"></td>
          <td title="${Util.n0(pp)} und${V.ppX != null ? ' · en el Excel: ' + Util.n0(V.ppX) : ''}">${VariacionesVolumen.MM(pp)}</td><td>${VariacionesVolumen.dispHtml(disp)}</td>
          <td>${sr ? `<span class="tag ${pp / sr > 1.0001 ? 'bad' : pp / sr > 0.97 ? 'warn' : 'good'}">${Util.pct(pp / sr)}</span>` : ''}</td><td>${ve ? (ve > 0 ? '+' : '') + VariacionesVolumen.MM(ve) : '<span class="muted">–</span>'}</td></tr>`;
        })
        .join('')}
      </tbody></table></div></section>`;
  }

  /**
   * Impacto de un reparto [{id|o, cajas}] en el volumen de cada máquina:
   *   du   = Σ cajas × conteo (unidades que suma o resta)
   *   desp = disponible después = (SR − plan) − du
   */
  static volImpact(items) {
    const by = {};
    for (const it of items) {
      const o = it.o || S.ordenes.find(x => x.id === it.id);
      if (!o) continue;
      const r = C.ord[o.id];
      by[o.maq] = (by[o.maq] || 0) + (+it.cajas || 0) * (r ? r.conteo || 0 : 0);
    }
    return Object.entries(by).map(([mid, du]) => {
      const {sr, pp, disp} = VariacionesVolumen.volInfo(mid);
      return {mid, du, sr, pp, disp, desp: disp == null ? null : disp - du}; // disponible después de la variación
    });
  }

  /** Texto del impacto en volumen para mostrar antes de guardar o ejecutar. */
  static volImpactHtml(items) {
    const L = VariacionesVolumen.volImpact(items);
    if (!L.length) return '';
    return `<div class="volimp">${L.map(
      x =>
        `<div><b>${Util.esc(Motor.maqById(x.mid).nombre)}</b> · variación ${x.du > 0 ? '+' : ''}${VariacionesVolumen.MM(x.du)} MM und · ${
          x.sr == null
            ? 'sin SR configurado (agréguelo en “Volumen por máquina”)'
            : `SR ${VariacionesVolumen.MM(x.sr)} · plan ${VariacionesVolumen.MM(x.pp)} → ${VariacionesVolumen.MM(x.pp + x.du)} · disponible ${VariacionesVolumen.dispHtml(x.disp)} → ${VariacionesVolumen.dispHtml(x.desp)}${x.desp < 0 ? ` <span class="tag bad">supera el SR en ${VariacionesVolumen.MM(-x.desp)} MM</span>` : ''}`
        }</div>`
    ).join('')}</div>`;
  }

  /* ══════════════════════════════════════════════════════════════════════════════════════════════════════
   * TIEMPO LIBRE HASTA FIN DE MES (capacidad real para balancear)
   *    "Disponible vs SR" es VOLUMEN (cuánto falta para llegar al compromiso comercial) y no dice si cabe en
   *    el tiempo. Esta parte mide el TIEMPO que queda en la máquina:
   *       inicio  = fin de la última orden (fecha del Excel mientras se use su plan; si no, la calculada)
   *       libre   = minutos disponibles (MOT) desde ese momento hasta el fin del mes (sin días de traslape)
   *       ≈ und   = minutos libres × velocidad real de la última referencia programada
   *    Así se ve, por ejemplo, que 14,75 MM de SR disponible no caben en 19 h libres.
   * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Tiempo libre de una máquina hasta el fin del mes.
   * @returns {{min, und, vel, ref, desde, hasta, excede}}
   *   min     minutos disponibles libres (0 si el programa ya pasa del fin de mes)
   *   und     unidades que caben en ese tiempo a la velocidad de la última referencia
   *   excede  minutos de capacidad que el programa usa DESPUÉS del fin de mes (traslape)
   */
  static tiempoLibreMes(mid) {
    const M = C.maq[mid];
    let last = -1;
    for (let d = 0; d < S.dias; d++) if (Motor.inMonth(d)) last = d;
    const hasta = Motor.dayStart(last + 1); // fin del mes (inicio del primer día del mes siguiente)
    const list = S.ordenes.filter(o => o.maq === mid);
    const ult = [...list].reverse().find(o => o.tipo !== 'paro' && C.ord[o.id]);
    const desde = M.fin || (list.length ? null : Motor.dayStart(0));
    const vel = ult ? C.ord[ult.id].velReal || 0 : 0; // unidades por minuto
    let min = 0,
      excede = 0;
    if (desde) {
      for (let d = 0; d < S.dias; d++) {
        const a = Motor.dayStart(d).getTime(),
          b = Motor.dayStart(d + 1).getTime();
        if (b <= desde.getTime()) continue; // día ya ocupado
        const cap = Motor.capDay(mid, d);
        const usado = Math.max(0, Math.min(cap, (desde.getTime() - a) / 6e4)); // minutos del día antes del fin de la última orden
        if (Motor.inMonth(d) && a < hasta.getTime()) min += Math.max(0, cap - usado);
      }
      if (desde > hasta)
        for (let d = 0; d < S.dias; d++) {
          const a = Motor.dayStart(d).getTime();
          if (a >= hasta.getTime() && a < desde.getTime())
            excede += Math.min(Motor.capDay(mid, d), (desde.getTime() - a) / 6e4); // capacidad usada en el traslape
        }
    }
    return {min, und: min * vel, vel, ref: ult ? ult.ref : '', desde, hasta, excede};
  }

  /** Texto "19 h ≈ 1,23 MM und" del tiempo libre (o el exceso sobre el mes). */
  static libreHtml(T) {
    if (!T.desde) return '<span class="muted">sin fin calculado</span>';
    if (T.excede > 0)
      return `<span class="tag bad" title="El programa termina el ${Util.fdt(T.desde)}, después del fin de mes">pasa ${Util.fH(T.excede)} del mes</span>`;
    return `<b>${Util.fH(T.min)}</b>${T.vel ? ` <span class="muted">≈ ${VariacionesVolumen.MM(T.und)} MM und</span>` : ''}`;
  }
}
