/**
 * js/vistas/cumplimiento.js
 *
 * Clase Cumplimiento: hoja de cumplimiento.
 */
'use strict';

class Cumplimiento {
  /** Porcentaje con color: verde ≥ 95 %, ámbar ≥ 90 %, rojo por debajo. */
  static pctTag(v, good = 0.95, warn = 0.9) {
    return v == null
      ? '<span class="muted">—</span>'
      : `<span class="tag ${v >= good && v <= 2 - good + 1e-9 ? 'ok' : v >= warn ? 'warn' : 'late'}">${Interfaz.fmtN(v * 100, 1)}%</span>`;
  }

  /**
   * Hoja Cumplimiento: CVP por máquina (mes, semana, día), S.A, gráfica diaria y bloque "Pn esperada", con
   * casilla de indicador por máquina.
   */
  static renderCumpl() {
    const C = ST.cumpl;
    Interfaz.$('#toolbar').innerHTML =
      `<label>Corte (N-1) <input type="date" id="cCut" value="${C.cutoff}" min="${C.first}" max="${C.last}"></label>
      <button id="cToday" class="small">Ayer (${Interfaz.fmtD(C.today_minus_1, false)})</button>
      <span class="muted small" title="Lo real sale de las filas de producción real del GANTT (los negativos no se suman)">Mes ${Interfaz.fmtD(C.first, false)} → ${Interfaz.fmtD(C.last, false)} · semana desde ${Interfaz.fmtD(C.week_from, false)}</span>`;
    Interfaz.$('#cCut').onchange = e => Interfaz.run(Interfaz.api('/api/cutoff', {cutoff: e.target.value}));
    Interfaz.$('#cToday').onclick = () => Interfaz.run(Interfaz.api('/api/cutoff', {cutoff: null}));
    const un = l => (l.unidades ? 'und' : 'kg');
    const E = C.esperada || [],
      T = C.esperada_total,
      TT = C.total;
    const pc = v => (v == null ? '—' : Interfaz.fmtN(v * 100, 1) + '%');
    const cls = (v, g = 0.95, w = 0.9) => (v == null ? '' : v >= g ? 'ok' : v >= w ? 'warn' : 'late');
    // 1. resumen de la planta: cuatro indicadores grandes
    let html = `<div class="ckpis">
      <div class="ckpi ${cls(T && T.cumpl)}"><div class="lbl">Cumplimiento vs Pn esperada</div><b>${pc(T && T.cumpl)}</b>
        <small>Pn real ${Interfaz.fmtN(T ? T.real : TT.mtd.real)} kg · esperada ${Interfaz.fmtN(T ? T.pn_esperada : 0)} kg</small></div>
      <div class="ckpi ${cls(TT.mtd.cvp)}"><div class="lbl">CVP mes a la fecha</div><b>${pc(TT.mtd.cvp)}</b>
        <small>Real ${Interfaz.fmtN(TT.mtd.real)} kg · programa ${Interfaz.fmtN(TT.mtd.plan)} kg</small></div>
      <div class="ckpi ${cls(TT.sa.pct, 0.9, 0.8)}"><div class="lbl">Órdenes cumplidas (±10%)</div><b>${pc(TT.sa.pct)}</b>
        <small>${TT.sa.cumplidas} de ${TT.sa.ordenes} órdenes del mes</small></div>
      <div class="ckpi ${cls(TT.day.cvp)}"><div class="lbl">Día N-1 · ${Interfaz.fmtD(C.cutoff, false)}</div><b>${pc(TT.day.cvp)}</b>
        <small>Real ${Interfaz.fmtN(TT.day.real)} kg · programa ${Interfaz.fmtN(TT.day.plan)} kg</small></div>
    </div>`;
    // 2. una fila por máquina con lo esencial
    const fila = (name, x, unit, e, key) => {
      const off = key && !Indicadores.mpKpiOn(name);
      const w = Math.min(100, (x.mtd.cvp || 0) * 100);
      return `<tr data-mk="${key || 'TOTAL'}" class="${key ? '' : 'macro'} ${off ? 'mpx-off' : ''}">
        <td class="mname">${key ? Indicadores.kpiBoxMP(name) + ' <i class="mdot"></i>' : ''}<b>${Interfaz.esc(name)}</b> <span class="muted small">${unit}</span>${off ? ' <span class="tag">no afecta</span>' : ''}</td>
        <td class="num">${Interfaz.fmtN(x.mtd.plan)}</td><td class="num">${Interfaz.fmtN(x.mtd.real)}</td><td class="num ${x.mtd.dif < 0 ? 'negc' : ''}">${Interfaz.fmtN(x.mtd.dif)}</td>
        <td class="cvpcell"><span class="cbar ${cls(x.mtd.cvp)}"><span style="width:${w}%"></span></span><b>${pc(x.mtd.cvp)}</b></td>
        <td class="num">${e ? Cumplimiento.pctTag(e.cumpl) : '<span class="muted">—</span>'}</td>
        <td class="num">${Interfaz.fmtN(x.day.real)} <span class="muted">/ ${Interfaz.fmtN(x.day.plan)}</span></td>
        <td class="num">${x.dias_plan !== undefined ? `${x.dias_ok} <span class="muted">de ${x.dias_plan}</span>` : '—'}</td>
        <td class="num">${x.sa.cumplidas} <span class="muted">de ${x.sa.ordenes}</span> ${x.sa.pct == null ? '' : Cumplimiento.pctTag(x.sa.pct, 0.9, 0.8)}</td></tr>`;
    };
    html += `<div class="block"><div class="blockhead"><h3>Cumplimiento por máquina</h3><span class="meta">Mes a la fecha hasta el ${Interfaz.fmtD(C.cutoff, false)} · la casilla decide si la máquina entra al TOTAL</span></div>
      <div class="scroller" data-id="c-maq"><table class="xl cmaq"><thead><tr class="only"><th>Máquina</th><th class="num">Programa</th><th class="num">Real</th><th class="num">Diferencia</th><th>CVP</th><th class="num">vs Pn esperada</th><th class="num">Día N-1 (real / prog)</th><th class="num">Días ±10%</th><th class="num">Órdenes ±10%</th></tr></thead><tbody>
      ${C.lines
        .map(l =>
          fila(
            l.name,
            l,
            un(l),
            E.find(e => e.key === l.key),
            l.key
          )
        )
        .join('')}
      ${fila('TOTAL PLANTA', TT, 'kg', T)}</tbody></table></div></div>`;
    // 3. de dónde sale la Pn esperada (igual que RESUMEN INDICADORES)
    if (E.length) {
      html += `<details class="block cesp"><summary class="blockhead"><h3>Producción esperada (cálculo de RESUMEN INDICADORES)</h3><span class="meta">Pn esperada = productividad × días trabajados (${C.days.length}) · cumplimiento = Pn real / Pn esperada · INYECTORA × 0,008</span></summary>
        <div class="scroller" data-id="c-esp"><table class="xl"><thead><tr class="only"><th>Máquina</th><th class="num">Pn real</th><th class="num">Calendar time</th><th class="num">Tiempos de paro</th><th class="num">MOT disponible</th><th class="num">Productividad (kg/día)</th><th class="num">Producción esperada</th><th class="num">Días trabajados</th><th class="num">Pn esperada</th><th class="num">Cumplimiento</th><th class="num">Total a fabricar</th><th class="num">Variación</th></tr></thead><tbody>
        ${E.map(e => `<tr data-mk="${e.key}"><td class="mname"><i class="mdot"></i><b>${Interfaz.esc(e.name)}</b>${e.factor !== 1 ? ` <span class="muted small">× ${e.factor}</span>` : ''}</td><td class="num">${Interfaz.fmtN(e.real)}</td><td class="num">${Interfaz.fmtN(e.calendar, 1)}</td><td class="num">${Interfaz.fmtN(e.paro, 1)}</td><td class="num">${Interfaz.fmtN(e.mot, 1)}</td><td class="num">${Interfaz.fmtN(e.productividad)}</td><td class="num">${Interfaz.fmtN(e.prod_esperada)}</td><td class="num">${e.dias}</td><td class="num">${Interfaz.fmtN(e.pn_esperada)}</td><td class="num">${Cumplimiento.pctTag(e.cumpl)}</td><td class="num">${Interfaz.fmtN(e.total_fabricar)}</td><td class="num ${e.variacion < 0 ? 'negc' : ''}">${Interfaz.fmtN(e.variacion)}</td></tr>`).join('')}
        <tr class="macro"><td>TOTAL</td><td class="num">${Interfaz.fmtN(T.real)}</td><td></td><td></td><td></td><td></td><td class="num">${Interfaz.fmtN(T.prod_esperada)}</td><td></td><td class="num">${Interfaz.fmtN(T.pn_esperada)}</td><td class="num">${Cumplimiento.pctTag(T.cumpl)}</td><td class="num">${Interfaz.fmtN(T.total_fabricar)}</td><td class="num ${T.variacion < 0 ? 'negc' : ''}">${Interfaz.fmtN(T.variacion)}</td></tr>
        </tbody></table></div></details>`;
    }
    const cells = l =>
      ['mtd', 'week', 'day']
        .map(k => {
          const x = l[k];
          return `<td class="num">${Interfaz.fmtN(x.plan)}</td><td class="num">${Interfaz.fmtN(x.real)}</td><td class="num ${x.dif < 0 ? 'negc' : ''}">${Interfaz.fmtN(x.dif)}</td><td class="num">${Cumplimiento.pctTag(x.cvp)}</td>`;
        })
        .join('') +
      `<td class="num">${Interfaz.fmtN(l.mtd.real_u / 1e6, 4)}</td><td class="num">${Interfaz.fmtN(l.week.real_u / 1e6, 4)}</td><td class="num">${Interfaz.fmtN(l.day.real_u / 1e6, 4)}</td>`;
    html += `<div class="block"><div class="blockhead"><h3>Mes, semana y día N-1</h3><span class="meta">%CVP = real / programa · INYECTORA 2 en unidades (en el TOTAL × 0,008 a kg)</span></div>
      <div class="scroller" data-id="c-res"><table class="xl"><thead><tr class="bands"><th class="band1"></th><th colspan="4" class="band2">MES A LA FECHA (hasta ${Interfaz.fmtD(C.cutoff, false)})</th><th colspan="4" class="band3">SEMANA (${Interfaz.fmtD(C.week_from, false)} → ${Interfaz.fmtD(C.cutoff, false)})</th><th colspan="4" class="band4">DÍA N-1 (${Interfaz.fmtD(C.cutoff, false)})</th><th colspan="3" class="band5">MILLONES DE UND. FABRICADAS</th></tr>
      <tr class="cols"><th>Línea</th>${"<th class='num'>Programa</th><th class='num'>Real</th><th class='num'>Diferencia</th><th class='num'>%CVP</th>".repeat(3)}<th class="num">Mes</th><th class="num">Semana</th><th class="num">N-1</th></tr></thead>
      <tbody>${C.lines.map(l => `<tr data-mk="${l.key}" class="${Indicadores.mpKpiOn(l.name) ? '' : 'mpx-off'}"><td class="mname">${Indicadores.kpiBoxMP(l.name)} <b>${Interfaz.esc(l.name)}</b> <span class="muted small">${un(l)}</span></td>${cells(l)}</tr>`).join('')}
      <tr class="macro"><td>TOTAL <span class="muted small">kg</span></td>${cells(C.total)}</tr></tbody></table></div></div>`;
    const head2 = C.lines
      .map(
        (l, i) =>
          `<th colspan="3" class="mband" data-mk="${l.key}" title="${l.plan_src === 'excel' ? 'Plan diario tomado tal cual del Excel (hoja SECUENCIA)' : 'Cambiaste la secuencia de esta máquina: el plan diario lo recalcula la app (puede diferir unos kg del Excel hasta que lo abras y recalcule)'}">${Interfaz.esc(l.name)} <span class="psrc ${l.plan_src}">${l.plan_src === 'excel' ? 'plan Excel' : 'plan recalculado'}</span></th>`
      )
      .join('');
    const body2 = C.days
      .map((d, i) => [d, i])
      .reverse()
      .map(([d, i]) => {
        const dd = Interfaz.D(d);
        return (
          `<tr class="${dd.getDay() % 6 === 0 ? 'we' : ''}"><td><b>${DIA[dd.getDay()]} ${Interfaz.fmtD(d, false)}</b></td>` +
          C.lines
            .map(l => {
              const x = l.daily[i];
              const mark =
                x.ok === null
                  ? '<span class="muted">—</span>'
                  : `<span class="${x.ok ? 'okmark' : 'badmark'}">${x.ok ? '✓' : '✗'} ${Interfaz.fmtN(x.ratio * 100, 0)}%</span>`;
              return `<td class="num">${Interfaz.fmtN(x.plan)}</td><td class="num">${Interfaz.fmtN(x.real)}${x.neg ? ` <span class="tag late" title="Valores negativos en la fila real: no se suman">${Interfaz.fmtN(x.neg, 1)}</span>` : ''}</td><td class="c">${mark}</td>`;
            })
            .join('') +
          '</tr>'
        );
      })
      .join('');
    html += `<div class="block"><div class="blockhead"><h3>Desempeño diario (lo más reciente arriba)</h3><span class="meta">Cumple si lo real queda dentro de ±10% del programa del día · día de producción de 06:00 a 06:00</span></div>
      <div class="scroller" data-id="c-day"><table class="xl"><thead><tr class="bands"><th class="band5"></th>${head2}</tr>
      <tr class="cols"><th>Fecha</th>${C.lines.map(() => "<th class='num'>Plan</th><th class='num'>Real</th><th>Cumple</th>").join('')}</tr></thead><tbody>${body2}</tbody></table></div></div>`;
    const offs = C.lines.filter(l => !Indicadores.mpKpiOn(l.name)).map(l => l.name);
    if (offs.length)
      html =
        `<div class="mpx-al warn">El TOTAL no incluye: <b>${offs.map(Interfaz.esc).join(', ')}</b> (casilla desmarcada).</div>` +
        html;
    Interfaz.$('#sheet').innerHTML = html;
    Indicadores.bindKpiMP();
  }
}
