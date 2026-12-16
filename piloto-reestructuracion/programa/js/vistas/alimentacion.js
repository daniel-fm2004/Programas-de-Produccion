/**
 * @modulo vistas/alimentacion.js
 *
 * Pestaña Alimentación: programado vs real por día y orden; sáb-dom-lun se digitan a mano.
 *
 * Clase Alimentacion — métodos: isManualDay, aliDefaultRange, aliPending, aliStrip, renderAli
 * Usa:    interfaz/render.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';
class Alimentacion {
  /** ¿El día d se digita a mano? Sábado, domingo y lunes (la ZP11N del fin de semana llega tarde). */
  static isManualDay(d) {
    return [6, 0, 1].includes(Motor.dayStart(d).getDay());
  }

  /**
   * Rango de días que se muestra al abrir Alimentación:
   *   - lunes   → sábado, domingo y lunes;
   *   - domingo → sábado y domingo;
   *   - otro día → solo el día anterior (N-1).
   * @returns [primer día, último día] (índices de día productivo)
   */
  static aliDefaultRange() {
    const t = Render.todayIdx();
    const wd = new Date().getDay();
    const clamp = x => Math.max(0, Math.min(S.dias - 1, x));
    if (wd === 1) return [clamp(t - 2), clamp(t)]; // lunes: sábado, domingo y lunes
    if (wd === 0) return [clamp(t - 1), clamp(t)]; // domingo: sábado y domingo
    return [clamp(t - 1), clamp(t - 1)]; // otro día: el día anterior (N-1)
  }

  /**
   * Cuenta las celdas pendientes por alimentar: en los días manuales (sáb-dom-lun) del último fin de semana,
   * órdenes con plan (> 0,05 cj) y sin real. Es el número rojo de la pestaña.
   */
  static aliPending() {
    // días manuales (sáb/dom/lun) del último fin de semana con programa y sin real
    const t = Math.min(Render.todayIdx(), S.dias - 1);
    if (t < 0) return 0;
    let a = t;
    while (a > 0 && a > t - 3 && Alimentacion.isManualDay(a - 1)) a--;
    if (!Alimentacion.isManualDay(t) && !Alimentacion.isManualDay(Math.max(0, t - 1))) return 0;
    let n = 0;
    for (let d = a; d <= t; d++) {
      if (!Alimentacion.isManualDay(d)) continue;
      for (const o of S.ordenes) {
        const r = C.ord[o.id];
        if (r && o.tipo !== 'paro' && r.planC[d] > 0.05 && !(r.realC[d] > 0)) n++;
      }
    }
    return n;
  }

  /** Tira de días para elegir el rango, marcando los días manuales y los que tienen pendientes. */
  static aliStrip(a, b, ti) {
    let pend = {};
    for (let d = 0; d < S.dias; d++)
      if (Alimentacion.isManualDay(d))
        pend[d] = S.ordenes.filter(
          o => o.tipo !== 'paro' && C.ord[o.id] && C.ord[o.id].planC[d] > 0.05 && !(C.ord[o.id].realC[d] > 0)
        ).length;
    let h = '<div class="astrip">';
    for (let d = 0; d < S.dias; d++) {
      const ds = Motor.dayStart(d),
        sel = d >= a && d <= b;
      h += `<button class="ad ${Alimentacion.isManualDay(d) ? 'man' : ''} ${sel ? 'sel' : ''} ${d === a || d === b ? 'edge' : ''} ${d === ti ? 'today' : ''} ${d > ti ? 'fut' : ''}" data-ald="${d}" title="${DOW[ds.getDay()]} ${Util.fd(ds)}${Alimentacion.isManualDay(d) ? ' · se alimenta a mano' : ''}${pend[d] ? ' · ' + pend[d] + ' OP por alimentar' : ''}">
        <span class="w">${DOW[ds.getDay()].slice(0, 2)}</span><span class="n">${ds.getDate()}</span>${pend[d] && d <= ti ? '<i></i>' : ''}</button>`;
    }
    return (
      h +
      `</div><div class="hint" style="margin:-6px 0 12px">Clic en un día = ver ese día · clic en otro día = rango · <span class="tag warn">sáb/dom/lun</span> se alimentan a mano · el punto naranja indica OP por alimentar.</div>`
    );
  }

  /**
   * Pestaña Alimentación: tabla de programado vs real por orden para el rango de días elegido, para digitar el
   * real de los días que no trae la ZP11N.
   */
  static renderAli(main) {
    if (!UI.ali || UI.ali.mes !== S.mes) {
      const [a, b] = Alimentacion.aliDefaultRange();
      UI.ali = {mes: S.mes, a, b, extra: {}};
    }
    const A = UI.ali;
    const a = Math.max(0, Math.min(A.a, S.dias - 1)),
      b = Math.max(a, Math.min(A.b, S.dias - 1));
    const days = [];
    for (let d = a; d <= b; d++) days.push(d);
    const ti = Render.todayIdx();
    let h = `<div class="page-title"><h2>Alimentación diaria</h2><span class="sub">Programado vs. real por día · sábado, domingo y lunes se alimentan a mano${FX_ON ? ' · el real acepta operaciones con el dato de Plain, p. ej. <b>31000/11000</b>' : ''}</span><div style="flex:1"></div>
  </div>
      ${Alimentacion.aliStrip(a, b, ti)}
      <div class="note" style="margin-bottom:14px">Escriba las <b>cajas producidas</b> en la columna “Real” de cada día. Los días marcados <span class="tag warn">manual</span> (sábado, domingo y lunes) no llegan completos en la ZP11N y se alimentan aquí; los demás días se llenan solos con la ZP11N y aquí puede corregirlos. Valores en <b style="color:#1d4ed8">azul</b> = ZP11N, en <b style="color:#8a4b00">café</b> = digitados.</div>`;
    for (const m of Render.visMaqs()) {
      const list = S.ordenes.filter(o => o.maq === m.id && o.tipo !== 'paro');
      const ex = A.extra[m.id] || [];
      const rows = list.filter(o => {
        const r = C.ord[o.id];
        return ex.includes(o.id) || days.some(d => r.planC[d] > 0.05 || r.realC[d] > 0);
      });
      const others = list.filter(o => !rows.includes(o));
      const tp = days.map(d => rows.reduce((s, o) => s + C.ord[o.id].planC[d], 0)),
        tr = days.map(d => rows.reduce((s, o) => s + C.ord[o.id].realC[d], 0));
      const pend = days.reduce(
        (n, d) =>
          n +
          (Alimentacion.isManualDay(d)
            ? rows.filter(o => C.ord[o.id].planC[d] > 0.05 && !(C.ord[o.id].realC[d] > 0)).length
            : 0),
        0
      );
      h += `<section class="card"><div class="card-h"><h3><span class="mdot" style="background:${m.color}"></span>${Util.esc(m.nombre)}</h3>
        <div class="stats"><span>Programado <b>${Util.n1(tp.reduce((x, y) => x + y, 0))} cj</b></span><span>Real <b>${Util.n1(tr.reduce((x, y) => x + y, 0))} cj</b></span>${pend ? `<span class="tag warn">${pend} por alimentar</span>` : ''}</div><div style="flex:1"></div>
        ${others.length ? `<select class="inp sm" data-aliadd="${m.id}" style="width:auto"><option value="">＋ Agregar OP a la vista…</option>${others.map(o => `<option value="${o.id}">#${C.ord[o.id].seq} ${o.op ? 'OP ' + Util.esc(o.op) + ' · ' : ''}${Util.esc(o.ref)}</option>`).join('')}</select>` : ''}</div>
        <div class="tscroll"><table class="al"><thead><tr><th rowspan="2">#</th><th rowspan="2">OP</th><th rowspan="2">Referencia</th><th rowspan="2" class="l">Descripción</th>
        ${days
          .map(d => {
            const ds = Motor.dayStart(d);
            return `<th colspan="2" class="dh ${Alimentacion.isManualDay(d) ? 'wkd' : ''} ${d === ti ? 'today' : ''}">${DOW[ds.getDay()]} ${Util.pad(ds.getDate())}/${Util.pad(ds.getMonth() + 1)}${Alimentacion.isManualDay(d) ? ' <span class="tag warn">manual</span>' : ''}</th>`;
          })
          .join('')}
        <th colspan="3" class="dh">Total del período</th></tr>
        <tr>${days.map(d => `<th class="sub ${Alimentacion.isManualDay(d) ? 'wkd' : ''}">Prog</th><th class="sub ${Alimentacion.isManualDay(d) ? 'wkd' : ''}">Real</th>`).join('')}<th class="sub">Prog</th><th class="sub">Real</th><th class="sub">Cumpl.</th></tr></thead><tbody>
        ${
          rows
            .map(o => {
              const r = C.ord[o.id];
              const P = days.reduce((s, d) => s + r.planC[d], 0),
                R = days.reduce((s, d) => s + r.realC[d], 0);
              return `<tr><td class="c"><b>${r.seq}</b></td><td class="opc"><input data-op="${o.id}" value="${Util.esc(o.op)}" placeholder="sin OP"></td><td><b>${Util.esc(o.ref)}</b></td><td class="l desc" title="${Util.esc(r.desc)}">${Util.esc(r.desc)}</td>
            ${days
              .map(d => {
                const v = r.realC[d],
                  src = r.realSrc[d],
                  p = r.planC[d];
                const need = Alimentacion.isManualDay(d) && p > 0.05 && !(v > 0);
                return `<td class="pv ${Alimentacion.isManualDay(d) ? 'wkd' : ''}">${p > 0.05 ? Util.n1(p) : '<span class="muted">–</span>'}</td><td class="rc ${src} ${need ? 'need' : ''} ${Alimentacion.isManualDay(d) ? 'wkd' : ''}"><input data-rc="${o.id}" data-d="${d}" ${Util.fxAttr(o, d, v)} title="${Util.fxTitle(o, d, v)}" value="${v ? Util.n1(v) : ''}" placeholder="${need ? (FX_ON ? 'cj o 31000/11000' : 'cajas') : ''}"></td>`;
              })
              .join('')}
            <td class="num">${Util.n1(P)}</td><td class="num"><b>${Util.n1(R)}</b></td><td class="c">${P > 0.05 ? `<span class="tag ${Math.abs(R / P - 1) <= 0.1 || R > P ? 'good' : R / P >= 0.8 ? 'warn' : 'bad'}">${Util.pct(R / P)}</span>` : ''}</td></tr>`;
            })
            .join('') ||
          `<tr><td colspan="${7 + days.length * 2}" class="muted c" style="padding:14px">Sin producción programada en estos días.</td></tr>`
        }
        </tbody>${rows.length ? `<tfoot><tr><td colspan="4" class="l"><b>Total ${Util.esc(m.nombre)}</b></td>${days.map((d, i) => `<td class="num">${Util.n1(tp[i])}</td><td class="num"><b>${Util.n1(tr[i])}</b></td>`).join('')}<td class="num">${Util.n1(tp.reduce((x, y) => x + y, 0))}</td><td class="num"><b>${Util.n1(tr.reduce((x, y) => x + y, 0))}</b></td><td></td></tr></tfoot>` : ''}</table></div></section>`;
    }
    main.innerHTML = h;
  }
}
