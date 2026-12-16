/**
 * @modulo vistas/cumplimiento.js
 *
 * Pestaña Cumplimiento: CVP al corte N-1, cumplimiento por orden y semana, gráficas diarias y conciliación
 * del real con la ZP11N.
 *
 * Clase Cumplimiento — métodos: corteIdx, cumpAlCorte, sumRange, weeks, renderCump, conciliacionReal,
 *         dailyTable, niceMax, chartDaily, bindChartTips, fcCardHtml
 * Usa:    configuracion-linea.js, interfaz/render.js, nucleo/estado.js, nucleo/motor.js,
 *         nucleo/utilidades.js, vistas/gantt.js, vistas/variaciones/volumen.js
 */
'use strict';
class Cumplimiento {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 1. CORTE N-1 Y CUMPLIMIENTO DE UNA ORDEN
   *    Los indicadores se miden "al corte": por defecto AYER (N-1), porque el día de hoy todavía no termina.
   *    Solo cuenta la producción de los días completos hasta el corte.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Índice del día de corte (UI.corte; si no hay, AYER). Se limita al horizonte del programa (−1 si el corte es
   * antes del inicio).
   */
  static corteIdx() {
    if (!UI.corte) {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      UI.corte = Util.dkey(y);
    }
    const d = Util.parseLocal(UI.corte);
    const b = Motor.startDate();
    const base = new Date(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.max(-1, Math.min(S.dias - 1, Math.round((d - base) / 864e5)));
  }

  /**
   * Cumplimiento de UNA orden contando solo la producción de los días completos hasta el corte (lo de hoy no
   * entra).
   *   q  = cajas producidas del día 0 al corte (menos reversiones si se eligió "restar reversiones")
   *   re = fin real, solo si ocurrió antes de terminar el día de corte
   *   cq = 1 si |cajas programadas − q| ÷ cajas programadas ≤ 10 %
   *   ct = 1 si el fin real queda a menos de 12 h del fin programado (LINE.tiempo1: solo cuenta el atraso)
   */
  static cumpAlCorte(o, r, ci) {
    // fin del día de corte = inicio del día siguiente
    const fin = Motor.dayStart(ci + 1);
    let q = 0,
      neg = 0,
      any = false;
    for (let i = 0; i <= Math.min(ci, r.realC.length - 1); i++) {
      q += r.realC[i];
      if (r.realN && r.realN[i] < 0) neg += r.realN[i];
      if (r.realC[i] > 0) any = true;
    }
    if (Motor.cvpNeto() && neg < 0) q = Math.max(0, q + neg);
    const re = r.realEnd && r.realEnd < fin && any ? r.realEnd : null;
    const plan = +o.cajas || 0;
    return {
      q,
      re,
      cq: plan > 0 && Math.abs(plan - q) / plan <= 0.1 ? 1 : 0, // cumple cantidad: diferencia ≤ 10 %
      ct: re && r.end && (LINE.tiempo1 ? re - r.end : Math.abs(re - r.end)) / 864e5 < 0.5 ? 1 : 0 // cumple tiempo: a menos de 0,5 días (12 h) del fin programado
    };
  }

  /** Suma de arr desde la posición a hasta la b (incluidas), sin salirse del arreglo. */
  static sumRange(arr, a, b) {
    let s = 0;
    for (let i = Math.max(0, a); i <= Math.min(arr.length - 1, b); i++) s += arr[i];
    return s;
  }

  /**
   * Semanas lunes a domingo del mes (solo días del mes, no los del traslape): [{a: primer día, b: último día,
   * n: número}].
   */
  static weeks() {
    // semanas lunes-domingo dentro del horizonte (solo días del mes)
    const W = [];
    let cur = null;
    for (let d = 0; d < S.dias; d++) {
      if (!Motor.inMonth(d)) continue;
      const ds = Motor.dayStart(d);
      if (!cur || ds.getDay() === 1) {
        cur = {a: d, b: d, n: W.length + 1};
        W.push(cur);
      } else cur.b = d;
    }
    return W;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 2. PESTAÑA CUMPLIMIENTO
   *    Indicadores (solo máquinas con la casilla "afecta indicadores"):
   *       CVP (cumplimiento del volumen programado) = unidades reales ÷ unidades programadas, del día 1 al corte
   *       Schedule Adherence cantidad = órdenes con |programado − real| ≤ 10 % ÷ órdenes evaluadas
   *       Schedule Adherence tiempo   = órdenes que terminaron a menos de 12 h de su fin
   *                                   programado ÷ órdenes evaluadas
   *       Proyección de cierre        = real hasta el corte + lo que falta del plan del mes (días después del corte)
   *    Órdenes evaluadas: las que tienen fin programado ≤ corte (o todas, según el selector).
   *    En Absorbentes y Wipes solo se evalúan órdenes con OP; en Tampones, todas.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Pestaña Cumplimiento: CVP por línea (mes, semana y día del corte), Schedule Adherence, conciliación con la
   * ZP11N, producción diaria, cumplimiento semanal, proyección de cierre por familia (IOP / SR) y detalle por
   * orden.
   */
  static renderCump(main) {
    const ci = Cumplimiento.corteIdx(),
      N = S.dias;
    const maqs = Render.visMaqs();
    const W = Cumplimiento.weeks();
    const wk = W.find(w => ci >= w.a && ci <= w.b) || W[0];
    const line = (m, a, b) => {
      const M = C.maq[m.id];
      const p = Cumplimiento.sumRange(M.planU, a, b),
        r = Cumplimiento.sumRange(M.realU, a, b);
      return {p, r, d: r - p, c: p ? r / p : null}; // p = programado, r = real, d = diferencia, c = %CVP
    };
    const maqsK = maqs.filter(Render.kpiOn);
    const tot = (a, b) =>
      maqsK.reduce(
        (acc, m) => {
          const x = line(m, a, b);
          acc.p += x.p;
          acc.r += x.r;
          return acc;
        },
        {p: 0, r: 0}
      );
    // CVP mes a la fecha: del día 0 al corte
    const T = tot(0, ci);
    // schedule adherence
    const sa = maqs.map(m => {
      const list = S.ordenes
        .filter(o => o.maq === m.id && o.tipo !== 'paro' && (LINE.tipo === 'TAMPONES' || o.op))
        .filter(o => UI.alcance === 'todas' || (C.ord[o.id].end && Motor.dayIndexOf(C.ord[o.id].end) <= ci)); // solo órdenes que ya debían terminar (o todas)
      const ev = list.map(o => Cumplimiento.cumpAlCorte(o, C.ord[o.id], ci));
      const q = ev.reduce((a, x) => a + x.cq, 0),
        t = ev.reduce((a, x) => a + x.ct, 0); // N-1
      return {m, n: list.length, q, t};
    });
    const saT = sa
      .filter(x => Render.kpiOn(x.m))
      .reduce((a, x) => ({n: a.n + x.n, q: a.q + x.q, t: a.t + x.t}), {n: 0, q: 0, t: 0});
    // programa del mes = plan de los días que caen dentro del mes
    const mesP = maqsK.reduce(
      (a, m) => a + C.maq[m.id].planU.reduce((x, y, i) => x + (Motor.inMonth(i) ? y : 0), 0),
      0
    );
    // proyección = real hasta el corte + plan pendiente del mes después del corte
    const proyR = maqsK.reduce(
      (a, m) =>
        a +
        Cumplimiento.sumRange(C.maq[m.id].realU, 0, ci) +
        C.maq[m.id].planU.reduce((x, y, i) => x + (i > ci && Motor.inMonth(i) ? y : 0), 0),
      0
    );
    // color del %: verde a ±10 % (o por encima), ámbar desde 80 %, rojo por debajo
    const cs = v => (v == null ? '' : Math.abs(v - 1) <= 0.1 || v > 1 ? 'good' : v >= 0.8 ? 'warn' : 'bad');
    let h = `<div class="page-title"><h2>Cumplimiento</h2><span class="sub">CVP, Schedule Adherence y proyección de cierre · ${Util.esc(Gantt.mesLabel())}</span><div style="flex:1"></div>
      <div class="toolbar"><label class="muted">Fecha de corte</label><input type="date" class="inp sm" id="corte" value="${UI.corte}" style="width:150px">
      <label class="muted" title="El Excel resta las reversiones (cantidades negativas de la ZP11N) en el real diario del CVP"><input type="checkbox" id="cvpNeto" ${Motor.cvpNeto() ? 'checked' : ''}> Restar reversiones en el CVP</label>
      <label class="muted" title="Fechas reales de inicio y fin de cada OP para el Schedule adherence por tiempo">Fechas reales</label><select class="inp sm" id="fuenteFechas" style="width:auto">
        <option value="auto" ${(S.fuenteFechas || 'auto') === 'auto' ? 'selected' : ''}>BD (MB51) y, si no hay, estimado de la app</option><option value="est" ${S.fuenteFechas === 'est' ? 'selected' : ''}>Solo estimado de la app</option><option value="bd" ${S.fuenteFechas === 'bd' ? 'selected' : ''}>Solo BD (MB51)</option></select>
      <label class="muted">Órdenes evaluadas</label><select class="inp sm" id="alcance" style="width:auto"><option value="vencidas" ${UI.alcance === 'vencidas' ? 'selected' : ''}>Con fin programado ≤ corte</option><option value="todas" ${UI.alcance === 'todas' ? 'selected' : ''}>Todas las del mes</option></select></div></div>
      ${(() => {
        let hoy = 0,
          rev = 0;
        for (const m of maqs) {
          const M = C.maq[m.id];
          for (let i = ci + 1; i < N; i++) hoy += M.realU[i] || 0;
        }
        for (const o of S.ordenes)
          if (o.tipo !== 'paro' && maqs.some(m => m.id === o.maq)) {
            const r = C.ord[o.id];
            for (let i = 0; i <= ci; i++) if (r.realN[i] < 0) rev += r.realN[i] * r.conteoR;
          }
        const parts = [];
        if (hoy > 0.5)
          parts.push(
            `<b>${Util.n0(hoy)} und</b> producidas después del corte (${ci >= 0 ? Util.fd(Motor.dayStart(ci)) : ''}) no entran en el mes a la fecha; cambie la fecha de corte para incluirlas`
          );
        if (Motor.cvpNeto() && rev < -0.5)
          parts.push(
            `se restan <b>${Util.n0(-rev)} und</b> de reversiones de SAP (igual que el “Total producido” de la ZP11N)`
          );
        return parts.length ? `<div class="note" style="margin-bottom:12px">${parts.join(' · ')}.</div>` : '';
      })()}
      <div class="kpis">
        <div class="kpi"><div class="k">CVP mes a la fecha</div><div class="v">${Util.pct(T.p ? T.r / T.p : null)}</div><div class="s">Real ${Gantt.fM(T.r)} M / Prog ${Gantt.fM(T.p)} M und</div></div>
        <div class="kpi"><div class="k">Schedule adherence · cantidad</div><div class="v">${Util.pct(saT.n ? saT.q / saT.n : null)}</div><div class="s">${saT.q} de ${saT.n} órdenes dentro de ±10%</div></div>
        <div class="kpi"><div class="k">Schedule adherence · tiempo</div><div class="v">${Util.pct(saT.n ? saT.t / saT.n : null)}</div><div class="s">${saT.t} de ${saT.n} órdenes terminaron a < 12 h del plan</div></div>
        <div class="kpi"><div class="k">Proyección cierre (real + pendiente)</div><div class="v">${Util.n2(proyR / 1e6)} M</div><div class="s">Programa del mes ${Util.n2(mesP / 1e6)} M und</div></div>
      </div>
      ${Cumplimiento.fcCardHtml(maqs, ci)}
      <div class="grid2">
      <section class="card"><div class="card-h"><h3>CVP por línea</h3><span class="muted">Corte: ${ci >= 0 ? Util.fd(Motor.dayStart(ci)) : '—'} (día productivo inicia ${Util.pad(Motor.startDate().getHours())}:${Util.pad(Motor.startDate().getMinutes())})</span></div>
        <div class="tscroll"><table class="t"><thead><tr><th class="l" rowspan="2">Línea</th><th class="grp" colspan="4">Mes a la fecha (${ci >= 0 ? '1–' + Motor.dayStart(ci).getDate() : '—'})</th><th class="grp" colspan="4">Semana ${wk ? wk.n : ''}</th><th class="grp" colspan="4">Día N-1</th></tr>
        <tr>${'<th>Programa</th><th>Real</th><th>Diferencia</th><th>%CVP</th>'.repeat(3)}</tr></thead><tbody>
        ${maqs
          .map(m => {
            const a = line(m, 0, ci),
              b = wk ? line(m, wk.a, Math.min(wk.b, ci)) : {p: 0, r: 0},
              c = line(m, ci, ci);
            return `<tr class="${Render.kpiOn(m) ? '' : 'nokpi'}"><td>${Render.kpiBox(m)}<span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}${Render.kpiTag(m)}</td>${[a, b, c].map(x => `<td>${Gantt.fM(x.p)}</td><td>${Gantt.fM(x.r)}</td><td style="color:${x.r - x.p < 0 ? 'var(--bad)' : 'inherit'}">${Gantt.fM(x.r - x.p)}</td><td><span class="tag ${cs(x.p ? x.r / x.p : null)}">${Util.pct(x.p ? x.r / x.p : null)}</span></td>`).join('')}</tr>`;
          })
          .join('')}
        ${(() => {
          const a = tot(0, ci),
            b = wk ? tot(wk.a, Math.min(wk.b, ci)) : {p: 0, r: 0},
            c = tot(ci, ci);
          return `<tr class="total"><td>TOTAL</td>${[a, b, c].map(x => `<td>${Gantt.fM(x.p)}</td><td>${Gantt.fM(x.r)}</td><td>${Gantt.fM(x.r - x.p)}</td><td>${Util.pct(x.p ? x.r / x.p : null)}</td>`).join('')}</tr>`;
        })()}
        <tr><td colspan="13" class="l muted" style="font-size:11.5px;white-space:normal">${
          maqs.some(m => !Render.kpiOn(m))
            ? `<b>El TOTAL no incluye: ${maqs
                .filter(m => !Render.kpiOn(m))
                .map(m => Util.esc(m.nombre))
                .join(', ')}</b> (casilla desmarcada). `
            : ''
        }Millones de unidades. Programa = plan diario${S.planX ? ' del Excel (hoja RESUMEN INDICADORES) mientras no se cambie la secuencia' : ' de la secuencia'}. Real = cajas de la ZP11N de las OP del programa × conteo por caja; ${Motor.cvpNeto() ? 'las reversiones (negativos) se restan, como en el Excel' : 'las reversiones (negativos) no se restan'}${Motor.cvpNeto() ? '. Las “cajas producidas” por OP del Gantt también van netas de reversiones, como el “Total producido” de SAP' : ''}.</td></tr>
        </tbody></table></div></section>
      <section class="card"><div class="card-h"><h3>Schedule adherence</h3><span class="muted">Producción hasta el corte (${ci >= 0 ? Util.fd(Motor.dayStart(ci)) : ''}, N-1) · Cantidad: |prog − real| ≤ 10% · Tiempo: fin real a menos de 12 h del fin programado</span></div>
        <div class="tscroll"><table class="t"><thead><tr><th class="l" rowspan="2">Recurso</th><th rowspan="2"># Órdenes</th><th class="grp" colspan="3">Cantidad</th><th class="grp" colspan="3">Tiempo</th></tr>
        <tr><th>In</th><th>Out</th><th>%</th><th>In</th><th>Out</th><th>%</th></tr></thead><tbody>
        ${sa.map(x => `<tr class="${Render.kpiOn(x.m) ? '' : 'nokpi'}"><td>${Render.kpiBox(x.m)}<span class="mdot" style="background:${x.m.color};margin-right:6px"></span>${Util.esc(x.m.nombre)}${Render.kpiTag(x.m)}</td><td>${x.n}</td><td>${x.q}</td><td>${x.n - x.q}</td><td><span class="tag ${cs(x.n ? x.q / x.n : null)}">${Util.pct(x.n ? x.q / x.n : null)}</span></td><td>${x.t}</td><td>${x.n - x.t}</td><td><span class="tag ${cs(x.n ? x.t / x.n : null)}">${Util.pct(x.n ? x.t / x.n : null)}</span></td></tr>`).join('')}
        <tr class="total"><td>TOTAL</td><td>${saT.n}</td><td>${saT.q}</td><td>${saT.n - saT.q}</td><td>${Util.pct(saT.n ? saT.q / saT.n : null)}</td><td>${saT.t}</td><td>${saT.n - saT.t}</td><td>${Util.pct(saT.n ? saT.t / saT.n : null)}</td></tr>
        </tbody></table></div></section></div>
      ${Cumplimiento.conciliacionReal(maqs, ci)}
      <section class="card"><div class="card-h"><h3>Producción diaria programada vs. real</h3>
        <div class="legend"><span><i style="background:var(--s1)"></i>Programado</span><span><i style="background:var(--s2)"></i>Real</span><span><i style="background:none;border-left:2px dashed #7b8594;width:2px;height:12px"></i>Fecha de corte</span></div>
        <div style="flex:1"></div><div class="seg"><button data-view="chart" class="${UI.cview !== 'table' ? 'on' : ''}">Gráfico</button><button data-view="table" class="${UI.cview === 'table' ? 'on' : ''}">Tabla</button></div></div>
        ${UI.cview === 'table' ? Cumplimiento.dailyTable(maqs) : `<div class="charts">${maqs.map(m => Cumplimiento.chartDaily(m, ci)).join('')}</div>`}</section>
      <div class="grid2">
      <section class="card"><div class="card-h"><h3>Cumplimiento semanal</h3></div><div class="tscroll"><table class="t"><thead><tr><th class="l" rowspan="2">Semana</th>${maqs.map(m => `<th class="grp" colspan="3">${Util.esc(m.nombre)}</th>`).join('')}</tr>
        <tr>${maqs.map(() => '<th>Programa</th><th>Real</th><th>Cumple</th>').join('')}</tr></thead><tbody>
        ${W.map(
          w =>
            `<tr><td>Semana ${w.n} <span class="muted">${Util.pad(Motor.dayStart(w.a).getDate())}–${Util.pad(Motor.dayStart(w.b).getDate())}</span></td>${maqs
              .map(m => {
                const x = line(m, w.a, w.b);
                const done = w.b <= ci;
                return `<td>${Util.n0(x.p)}</td><td>${Util.n0(x.r)}</td><td>${done && x.p ? (Math.abs(x.r / x.p - 1) <= 0.1 ? '<span class="ck ok">✓</span>' : '<span class="ck no">✗</span>') : '<span class="muted">–</span>'}</td>`;
              })
              .join('')}</tr>`
        ).join('')}
        <tr class="total"><td>Total mes</td>${maqs
          .map(m => {
            const M = C.maq[m.id];
            const p = M.planU.reduce((a, v, i) => a + (Motor.inMonth(i) ? v : 0), 0),
              r = M.realU.reduce((a, v, i) => a + (Motor.inMonth(i) ? v : 0), 0);
            return `<td>${Util.n0(p)}</td><td>${Util.n0(r)}</td><td>${Util.pct(p ? r / p : null)}</td>`;
          })
          .join('')}</tr>
        </tbody></table></div></section>
      <section class="card"><div class="card-h"><h3>Proyección de cierre</h3><span class="muted">Millones de unidades · IOP y SR editables</span></div><div class="tscroll"><table class="t"><thead><tr><th class="l">Categoría</th><th>IOP</th><th>SR</th><th>Proy. programa</th><th>Proy. real+pend.</th><th>Dif. vs IOP</th><th>Dif. vs SR</th></tr></thead><tbody>
        ${(() => {
          let tI = 0,
            tS = 0,
            tP = 0,
            tR = 0;
          const rows = Object.entries(S.iop).map(([k, v]) => {
            const ms = S.maquinas.filter(m => (v.maqs || []).includes(m.id));
            const P =
              ms.reduce((a, m) => a + C.maq[m.id].planU.reduce((x, y, i) => x + (Motor.inMonth(i) ? y : 0), 0), 0) /
              1e6;
            const Rr =
              ms.reduce(
                (a, m) =>
                  a +
                  Cumplimiento.sumRange(C.maq[m.id].realU, 0, ci) +
                  C.maq[m.id].planU.reduce((x, y, i) => x + (i > ci && Motor.inMonth(i) ? y : 0), 0),
                0
              ) / 1e6;
            tI += +v.iop || 0;
            tS += +v.sr || 0;
            tP += P;
            tR += Rr;
            return `<tr><td>${Util.esc(k)} <span class="muted">(${ms.map(m => m.id).join(', ')})</span></td><td><input class="inp sm num" style="width:80px" data-iop="${Util.esc(k)}" data-k="iop" value="${v.iop ?? ''}"></td><td><input class="inp sm num" style="width:80px" data-iop="${Util.esc(k)}" data-k="sr" value="${v.sr ?? ''}"></td>
              <td>${Util.n2(P)}</td><td>${Util.n2(Rr)}</td><td class="${Rr - v.iop < 0 ? 'bad' : 'ok'}" style="color:${Rr - v.iop < 0 ? 'var(--bad)' : 'var(--good)'}">${Util.n2(Rr - v.iop)}</td><td style="color:${Rr - v.sr < 0 ? 'var(--bad)' : 'var(--good)'}">${Util.n2(Rr - v.sr)}</td></tr>`;
          });
          return (
            rows.join('') +
            `<tr class="total"><td>Total</td><td>${Util.n2(tI)}</td><td>${Util.n2(tS)}</td><td>${Util.n2(tP)}</td><td>${Util.n2(tR)}</td><td>${Util.n2(tR - tI)}</td><td>${Util.n2(tR - tS)}</td></tr>`
          );
        })()}
        </tbody></table></div></section></div>
      <section class="card"><div class="card-h"><h3>Detalle por orden de producción</h3><span class="muted">Razones según árbol de pérdidas</span></div><div class="tscroll"><table class="t"><thead><tr><th class="l">Máquina</th><th class="l">#</th><th class="l">OP</th><th class="l">Referencia</th><th class="l">Descripción</th><th>Cajas prog</th><th>Cajas prod</th><th>Diferencia</th><th>Fin prog.</th><th>Fin real</th><th>Cumpl. prod.</th><th>Cumpl. tiempo</th><th class="l">Estado</th><th class="l">Razón incumplimiento</th></tr></thead><tbody>
        ${maqs
          .flatMap(m =>
            S.ordenes
              .filter(o => o.maq === m.id && o.tipo !== 'paro')
              .map(o => {
                const r = C.ord[o.id];
                const est = {
                  prog: '<span class="tag">Programada</span>',
                  proc: '<span class="tag info">En proceso</span>',
                  comp: '<span class="tag good">Completada</span>'
                }[r.estado];
                return `<tr><td class="l">${Util.esc(m.nombre)}</td><td class="l">${r.seq}</td><td class="l">${Util.esc(o.op) || '<span class="muted">sin OP</span>'}</td><td class="l">${Util.esc(o.ref)}</td><td class="l" style="max-width:260px;overflow:hidden;text-overflow:ellipsis">${Util.esc(r.desc)}</td>
            <td>${Util.n0(o.cajas)}</td><td>${Util.n1(r.prodC)}</td><td>${Util.n1(r.dif)}</td><td>${Util.fdt(r.end)}</td><td>${r.realEnd ? (r.realEst ? '~' : '') + Util.fdt(r.realEnd) : ''}</td><td>${Gantt.ckMark(r.cumpProd, r.hasReal)}</td><td>${Gantt.ckMark(r.cumpTiempo, r.hasReal)}</td><td class="l">${est}</td>
            <td class="l"><select class="inp sm" style="width:auto;max-width:220px" data-rz="${o.id}">${Render.razonOptions(o.razon)}</select></td></tr>`;
              })
          )
          .join('')}
        </tbody></table></div></section>`;
    main.innerHTML = h;
    Cumplimiento.bindChartTips(main);
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 3. CONCILIACIÓN DEL REAL CON LA ZP11N
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Tabla de conciliación: de dónde sale el real de cada máquina y qué producción de la ZP11N NO entra al CVP.
   * Por máquina, hasta el corte y en unidades (cajas × conteo):
   *   en el programa = producción de OP que están en el programa
   *   reversiones    = valores negativos de esas OP
   *   fuera          = producción de OP que no están en el programa (no suma al CVP)
   * También avisa de OP repetidas. Solo se muestra si hay algo que conciliar.
   */
  static conciliacionReal(maqs, ci) {
    if (!Object.keys(S.zp).length) return '';
    const lim = ci >= 0 ? Util.dkey(Motor.dayStart(ci)) : '';
    const opsProg = new Set(S.ordenes.filter(o => o.op).map(o => Motor.opKey(o.op)));
    const dup = {};
    for (const o of S.ordenes) if (o.op) dup[Motor.opKey(o.op)] = (dup[Motor.opKey(o.op)] || 0) + 1;
    const rows = maqs.map(m => {
      let pos = 0,
        neg = 0,
        fuera = 0;
      const fueraL = [];
      for (const [op, x] of Object.entries(S.zp)) {
        if (x.maq !== m.id) continue;
        const o = S.ordenes.find(y => Motor.opKey(y.op) === op);
        const c = o ? Motor.findCat(o.maq, o.ref) : Motor.findCat(m.id, x.ref) || S.catalogo.find(c => c.ref === x.ref);
        // conteo para pasar cajas a unidades: el mismo del CVP
        const ct = o && C.ord[o.id] && C.ord[o.id].conteoR ? C.ord[o.id].conteoR : c ? c.conteo : 0; // mismo conteo que el CVP (el del GANTT del Excel si lo trae)
        let p = 0,
          n = 0;
        for (const [k, v] of Object.entries(x.days))
          if (k <= lim) {
            if (v > 0) p += v;
            else n += v;
          }
        if (opsProg.has(op)) {
          pos += p * ct;
          neg += n * ct;
        } else if (p) {
          fuera += p * ct;
          fueraL.push(`OP ${op} (${x.ref}) ${Util.n0(p)} cj`);
        }
      }
      const dups = S.ordenes.filter(o => o.maq === m.id && o.op && dup[Motor.opKey(o.op)] > 1).map(o => o.op);
      return {m, pos, neg, fuera, fueraL, dups: [...new Set(dups)]};
    });
    if (!rows.some(r => r.neg || r.fuera || r.dups.length)) return '';
    return `<section class="card"><div class="card-h"><h3>Conciliación del real con la ZP11N</h3><span class="muted">Hasta el ${ci >= 0 ? Util.fd(Motor.dayStart(ci)) : '—'} · millones de unidades</span></div><div class="tscroll"><table class="t"><thead><tr><th class="l">Línea</th><th>Producido (OP del programa)</th><th>Reversiones (negativos)</th><th>Real en el CVP</th><th>ZP11N de OP que no están en el programa</th><th class="l">Detalle</th></tr></thead><tbody>
      ${rows
        .map(
          r => `<tr><td class="l"><span class="mdot" style="background:${r.m.color};margin-right:6px"></span>${Util.esc(r.m.nombre)}</td><td>${Gantt.fM(r.pos)}</td><td style="color:${r.neg ? 'var(--bad)' : 'inherit'}">${Gantt.fM(r.neg)}</td><td><b>${Gantt.fM(Motor.cvpNeto() ? r.pos + r.neg : r.pos)}</b></td><td>${r.fuera ? Gantt.fM(r.fuera) : '–'}</td>
        <td class="l" style="white-space:normal;font-size:11.5px">${r.dups.length ? `<span class="tag bad">OP repetida en el programa: ${r.dups.map(Util.esc).join(', ')}</span> ` : ''}${r.fueraL.length ? 'No suman al CVP: ' + r.fueraL.slice(0, 6).map(Util.esc).join(' · ') + (r.fueraL.length > 6 ? ' …' : '') : ''}</td></tr>`
        )
        .join('')}
      </tbody></table></div></section>`;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 4. TABLA Y GRÁFICA DIARIA
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Tabla diaria programado / real / ✓ (±10 %) por máquina. */
  static dailyTable(maqs) {
    return `<div class="tscroll"><table class="t"><thead><tr><th class="l" rowspan="2">Fecha</th>${maqs.map(m => `<th class="grp" colspan="3">${Util.esc(m.nombre)}</th>`).join('')}</tr><tr>${maqs.map(() => '<th>Programado</th><th>Real</th><th>Cumple</th>').join('')}</tr></thead><tbody>
      ${Array.from(
        {length: S.dias},
        (_, d) =>
          `<tr><td>${DOW[Motor.dayStart(d).getDay()]} ${Util.fd(Motor.dayStart(d))}</td>${maqs
            .map(m => {
              const p = C.maq[m.id].planU[d],
                r = C.maq[m.id].realU[d];
              return `<td>${Util.n0(p)}</td><td>${Util.n0(r)}</td><td>${p && r ? (Math.abs(r / p - 1) <= 0.1 ? '<span class="ck ok">✓</span>' : '<span class="ck no">✗</span>') : '<span class="muted">–</span>'}</td>`;
            })
            .join('')}</tr>`
      ).join('')}
      </tbody></table></div>`;
  }

  /**
   * Redondea el máximo del eje de una gráfica hacia arriba a 1, 2, 2,5, 5 o 10 × potencia de 10 (ej.: 37.200 →
   * 50.000).
   */
  static niceMax(v) {
    if (v <= 0) return 1;
    const e = Math.pow(10, Math.floor(Math.log10(v)));
    const f = v / e;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
  }

  /** Gráfica SVG de barras diaria (programado vs real) de una máquina, con línea vertical en el corte. */
  static chartDaily(m, ci) {
    const M = C.maq[m.id],
      N = S.dias;
    const W = 640,
      H = 230,
      L = 46,
      R = 10,
      T = 12,
      B = 34;
    const max = Cumplimiento.niceMax(Math.max(...M.planU, ...M.realU) * 1.05);
    const pw = (W - L - R) / N,
      bw = Math.max(2, Math.min(9, (pw - 4) / 2));
    const y = v => T + (H - T - B) * (1 - v / max);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Producción diaria ${Util.esc(m.nombre)}">`;
    for (let i = 0; i <= 4; i++) {
      const v = (max * i) / 4,
        yy = y(v);
      s += `<line class="gridl" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text x="${L - 6}" y="${yy + 3}" text-anchor="end" fill="#7b8594" font-size="10">${v >= 1000 ? Util.n0(v / 1000) + 'k' : Util.n0(v)}</text>`;
    }
    const bar = (x, v, c) => {
      if (v <= 0) return '';
      const yy = y(v),
        hh = H - B - yy;
      const r = Math.min(3, bw / 2, hh);
      return `<path d="M${x},${H - B} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${H - B} Z" fill="${c}"/>`;
    };
    for (let d = 0; d < N; d++) {
      const x0 = L + d * pw + (pw - (2 * bw + 2)) / 2;
      s += bar(x0, M.planU[d], 'var(--s1)') + bar(x0 + bw + 2, M.realU[d], 'var(--s2)');
      const ds = Motor.dayStart(d);
      if (d % 2 === 0 || N <= 16)
        s += `<text x="${L + d * pw + pw / 2}" y="${H - B + 13}" text-anchor="middle" fill="#7b8594" font-size="9.5">${ds.getDate()}</text>`;
      s += `<rect x="${L + d * pw}" y="${T}" width="${pw}" height="${H - T - B}" fill="transparent" data-tipm="${m.id}" data-tipd="${d}"/>`;
    }
    if (ci >= 0) {
      const xc = L + (ci + 1) * pw;
      s += `<line x1="${xc}" x2="${xc}" y1="${T}" y2="${H - B}" stroke="#7b8594" stroke-dasharray="3 3"/><text x="${xc - 3}" y="${T + 9}" text-anchor="end" font-size="9.5" fill="#4a5563">corte</text>`;
    }
    s += `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#cfd5de"/><text x="${L}" y="${H - 6}" font-size="10" fill="#7b8594">Día del mes · unidades</text></svg>`;
    const tp = M.planU.reduce((a, b) => a + b, 0),
      tr = M.realU.reduce((a, b) => a + b, 0);
    return `<div class="chart"><h4><span class="mdot" style="background:${m.color}"></span>${Util.esc(m.nombre)} <span class="muted" style="font-weight:400">Prog ${Util.n2(tp / 1e6)} M · Real ${Util.n2(tr / 1e6)} M</span></h4>${s}</div>`;
  }

  /** Tooltip de la gráfica diaria al pasar el mouse por cada día. */
  static bindChartTips(root) {
    const tip = Util.$('#tip');
    Util.$$('[data-tipm]', root).forEach(el => {
      el.addEventListener('mousemove', e => {
        const m = el.dataset.tipm,
          d = +el.dataset.tipd,
          M = C.maq[m],
          p = M.planU[d],
          r = M.realU[d];
        tip.innerHTML = `<b>${DOW[Motor.dayStart(d).getDay()]} ${Util.fd(Motor.dayStart(d))}</b><br><span class="sw" style="background:#f4b6cf"></span>Programado: ${Util.n0(p)}<br><span class="sw" style="background:#a53d6f"></span>Real: ${Util.n0(r)}<br>${p ? 'Cumplimiento: ' + Util.pct(r / p) : ''}<br><span style="opacity:.7">Disponible ${Util.fH(M.cap[d])}</span>`;
        tip.style.display = 'block';
        tip.style.left = Math.min(e.clientX + 14, innerWidth - 200) + 'px';
        tip.style.top = e.clientY + 14 + 'px';
        el.setAttribute('fill', 'rgba(157,23,77,.06)');
      });
      el.addEventListener('mouseleave', () => {
        tip.style.display = 'none';
        el.setAttribute('fill', 'transparent');
      });
    });
  }

  /* ══════════════════════════════════════════════════════════════════════════════════════════════════════
   * PLAN, REAL Y SR FRENTE AL FORECAST (FC) POR MÁQUINA
   *    FC y SR salen de los bloques "BALANCEO DE LÍNEA" de MOVIMIENTOS (S.volMaq); todo en unidades.
   *       Plan del mes   = Σ plan diario de la máquina en los días del mes (sin traslape)
   *       Real al corte  = Σ real diario hasta el corte (avance del mes frente al FC)
   *       Δ = valor − FC        % = valor ÷ FC
   * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Tarjeta comparativa Plan / Real / SR vs FC; vacía si ninguna máquina tiene FC. */
  static fcCardHtml(maqs, ci) {
    const filas = maqs
      .map(m => {
        const V = (S.volMaq || {})[m.id] || {},
          M = C.maq[m.id];
        const fc = V.fc != null && V.fc !== '' ? +V.fc : null;
        if (!fc) return null;
        const plan = M.planU.reduce((x, y, i) => x + (Motor.inMonth(i) ? y : 0), 0),
          real = Cumplimiento.sumRange(M.realU, 0, ci),
          sr = V.sr != null && V.sr !== '' ? +V.sr : null;
        return {m, fc, plan, real, sr};
      })
      .filter(Boolean);
    if (!filas.length) return '';
    const k = filas.filter(x => Render.kpiOn(x.m));
    const T = k.reduce(
      (a, x) => ({fc: a.fc + x.fc, plan: a.plan + x.plan, real: a.real + x.real, sr: a.sr + (x.sr || 0)}),
      {fc: 0, plan: 0, real: 0, sr: 0}
    );
    const dif = v =>
      v == null
        ? '<td>–</td>'
        : `<td style="color:${v < 0 ? 'var(--bad)' : 'var(--good)'}">${v > 0 ? '+' : ''}${VariacionesVolumen.MM(v)}</td>`;
    const pc = (v, fc, avance) =>
      v == null || !fc
        ? '<td>–</td>'
        : `<td><span class="tag ${avance ? '' : Math.abs(v / fc - 1) <= 0.05 ? 'good' : v / fc < 0.95 ? 'warn' : 'bad'}">${Util.pct(v / fc)}</span></td>`;
    const fila = (nom, x, tot) =>
      `<tr${tot ? ' class="tot"' : ''}><td class="l">${nom}</td><td><b>${VariacionesVolumen.MM(x.fc)}</b></td>
        <td>${VariacionesVolumen.MM(x.plan)}</td>${dif(x.plan - x.fc)}${pc(x.plan, x.fc)}
        <td>${VariacionesVolumen.MM(x.real)}</td>${dif(x.real - x.fc)}${pc(x.real, x.fc, true)}
        <td>${VariacionesVolumen.MM(x.sr)}</td>${dif(x.sr == null ? null : x.sr - x.fc)}${pc(x.sr, x.fc)}</tr>`;
    return `<section class="card"><div class="card-h"><h3>Plan, real y SR frente al Forecast</h3><span class="muted">Millones de unidades · FC y SR de MOVIMIENTOS (o digitados en Volumen por máquina) · real hasta el corte (${ci >= 0 ? Util.fd(Motor.dayStart(ci)) : '—'}), por eso su % es el avance del mes</span></div>
      <div class="tscroll"><table class="t"><thead>
      <tr><th class="l" rowspan="2">Máquina</th><th rowspan="2">FC</th><th class="grp" colspan="3">Plan del mes vs FC</th><th class="grp r" colspan="3">Real al corte vs FC</th><th class="grp c" colspan="3">SR vs FC</th></tr>
      <tr>${'<th>Valor</th><th>Δ vs FC</th><th>%</th>'.repeat(3)}</tr></thead><tbody>
      ${filas.map(x => fila(`<span class="mdot" style="background:${x.m.color};margin-right:6px"></span>${Util.esc(x.m.nombre)}${Render.kpiOn(x.m) ? '' : ' <span class="muted">(sin KPI)</span>'}`, x)).join('')}
      ${k.length > 1 ? fila('<b>Total</b>', T, true) : ''}
      </tbody></table></div></section>`;
  }
}
