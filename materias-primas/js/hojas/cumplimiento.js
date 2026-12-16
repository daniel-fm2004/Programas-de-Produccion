/**
 * @modulo hojas/cumplimiento.js
 *
 * Hoja Cumplimiento (N-1), con casilla de indicador por máquina.
 *
 * Define: pctTag, renderCumpl
 * Usa:    indicadores/ajustes-compartidos.js, interfaz/api-y-mensajes.js, interfaz/utilidades.js,
 *         motor/constantes-del-modelo.js, motor/modelo-plan.js
 */
'use strict';

/** Porcentaje con color: verde ≥ 95 %, ámbar ≥ 90 %, rojo por debajo. */
const pctTag = (v, good = 0.95, warn = 0.9) =>
  v == null
    ? '<span class="muted">—</span>'
    : `<span class="tag ${v >= good && v <= 2 - good + 1e-9 ? 'ok' : v >= warn ? 'warn' : 'late'}">${fmtN(v * 100, 1)}%</span>`;

/**
 * Hoja Cumplimiento: CVP por máquina (mes, semana, día), S.A, gráfica diaria y bloque "Pn esperada", con
 * casilla de indicador por máquina.
 */
function renderCumpl() {
  const C = ST.cumpl;
  $('#toolbar').innerHTML =
    `<label>Corte (N-1) <input type="date" id="cCut" value="${C.cutoff}" min="${C.first}" max="${C.last}"></label>
    <button id="cToday" class="small">Ayer (${fmtD(C.today_minus_1, false)})</button>
    <span class="muted small">Datos hasta el <b>${fmtD(C.cutoff, false)}</b> · mes ${fmtD(C.first, false)} → ${fmtD(C.last, false)} · semana desde ${fmtD(C.week_from, false)} · lo real sale de las filas de producción real del GANTT (los negativos no se suman)</span>`;
  $('#cCut').onchange = e => run(api('/api/cutoff', {cutoff: e.target.value}));
  $('#cToday').onclick = () => run(api('/api/cutoff', {cutoff: null}));
  const un = l => (l.unidades ? 'und' : 'kg');
  const card = (
    name,
    x,
    unit,
    e,
    key
  ) => `<div class="ccard ${key && !mpKpiOn(name) ? 'mpx-off' : ''}" data-mk="${key || 'TOTAL'}"><div class="ch">${key ? kpiBoxMP(name) : ''}<b>${esc(name)}</b>${key && !mpKpiOn(name) ? ' <span class="tag">no afecta</span>' : ''}${e ? pctTag(e.cumpl) : pctTag(x.mtd.cvp)}</div>
      ${e ? `<div class="big">${fmtN(e.cumpl * 100, 1)}%<span class="muted small"> vs Pn esperada</span></div>` : ''}
      <div class="${e ? 'mid' : 'big'}">${x.mtd.cvp == null ? '—' : fmtN(x.mtd.cvp * 100, 1) + '%'}<span class="muted small"> vs programa (CVP)</span></div>
      <div class="meterw"><span class="${x.mtd.cvp > 1 ? 'over' : ''}" style="width:${Math.min(100, (x.mtd.cvp || 0) * 100)}%"></span></div>
      <div class="cl"><span>Programa</span><b>${fmtN(x.mtd.plan)} ${unit}</b></div>
      <div class="cl"><span>Real</span><b>${fmtN(x.mtd.real)} ${unit}</b></div>
      <div class="cl"><span>Diferencia</span><b class="${x.mtd.dif < 0 ? 'neg' : 'pos'}">${fmtN(x.mtd.dif)} ${unit}</b></div>
      <div class="cl"><span>Millones de und. fabricadas</span><b>${fmtN(x.mtd.real_u / 1e6, 4)}</b></div>
      <div class="cl"><span>Día N-1 (${fmtD(C.cutoff, false)})</span><b>${fmtN(x.day.real)} / ${fmtN(x.day.plan)} ${pctTag(x.day.cvp)}</b></div>
      ${x.dias_plan !== undefined ? `<div class="cl"><span>Días dentro de ±10%</span><b>${x.dias_ok} de ${x.dias_plan}</b></div>` : ''}
      <div class="cl"><span>Órdenes cumplidas (±10%)</span><b>${x.sa.cumplidas} de ${x.sa.ordenes} ${x.sa.pct == null ? '' : pctTag(x.sa.pct, 0.9, 0.8)}</b></div></div>`;
  let html = '';
  if (C.esperada && C.esperada.length) {
    const E = C.esperada,
      T = C.esperada_total;
    html += `<div class="block"><div class="blockhead"><h3>Cumplimiento vs producción esperada</h3><span class="meta">Mismo cálculo de la hoja RESUMEN INDICADORES: Pn esperada = productividad × días trabajados (${C.days.length}) · cumplimiento = Pn real / Pn esperada · INYECTORA × 0,008</span><span class="grow"></span><span class="bigpct ${T.cumpl >= 0.95 ? 'ok' : T.cumpl >= 0.9 ? 'warn' : 'late'}">TOTAL ${fmtN(T.cumpl * 100, 1)}%</span></div>
      <div class="scroller" data-id="c-esp"><table class="xl"><thead><tr class="only"><th>Máquina</th><th class="num">Pn real</th><th class="num">Calendar time</th><th class="num">Tiempos de paro</th><th class="num">MOT disponible</th><th class="num">Productividad (kg/día)</th><th class="num">Producción esperada</th><th class="num">Días trabajados</th><th class="num">Pn esperada</th><th class="num">Cumplimiento</th><th class="num">Total a fabricar</th><th class="num">Variación</th></tr></thead><tbody>
      ${E.map(e => `<tr data-mk="${e.key}"><td class="mname"><b>${esc(e.name)}</b>${e.factor !== 1 ? ` <span class="muted small">× ${e.factor}</span>` : ''}</td><td class="num">${fmtN(e.real)}</td><td class="num">${fmtN(e.calendar, 1)}</td><td class="num">${fmtN(e.paro, 1)}</td><td class="num">${fmtN(e.mot, 1)}</td><td class="num dim">${fmtN(e.productividad)}</td><td class="num">${fmtN(e.prod_esperada)}</td><td class="num">${e.dias}</td><td class="num">${fmtN(e.pn_esperada)}</td><td class="num">${pctTag(e.cumpl)}</td><td class="num">${fmtN(e.total_fabricar)}</td><td class="num ${e.variacion < 0 ? 'negc' : ''}">${fmtN(e.variacion)}</td></tr>`).join('')}
      <tr class="macro"><td>TOTAL</td><td class="num">${fmtN(T.real)}</td><td></td><td></td><td></td><td></td><td class="num">${fmtN(T.prod_esperada)}</td><td></td><td class="num">${fmtN(T.pn_esperada)}</td><td class="num">${pctTag(T.cumpl)}</td><td class="num">${fmtN(T.total_fabricar)}</td><td class="num ${T.variacion < 0 ? 'negc' : ''}">${fmtN(T.variacion)}</td></tr>
      </tbody></table></div></div>`;
  }
  html += `<div class="ccards">${C.lines
    .map(l =>
      card(
        l.name,
        l,
        un(l),
        (C.esperada || []).find(e => e.key === l.key),
        l.key
      )
    )
    .join('')}${card('TOTAL PLANTA', C.total, 'kg', C.esperada_total)}</div>`;
  const cells = l =>
    ['mtd', 'week', 'day']
      .map(k => {
        const x = l[k];
        return `<td class="num">${fmtN(x.plan)}</td><td class="num">${fmtN(x.real)}</td><td class="num ${x.dif < 0 ? 'negc' : ''}">${fmtN(x.dif)}</td><td class="num">${pctTag(x.cvp)}</td>`;
      })
      .join('') +
    `<td class="num">${fmtN(l.mtd.real_u / 1e6, 4)}</td><td class="num">${fmtN(l.week.real_u / 1e6, 4)}</td><td class="num">${fmtN(l.day.real_u / 1e6, 4)}</td>`;
  html += `<div class="block"><div class="blockhead"><h3>Indicadores al corte N-1</h3><span class="meta">%CVP = real / programa · INYECTORA 2 va en unidades; en el TOTAL se pasa a kg × 0,008 como en el Excel</span></div>
    <div class="scroller" data-id="c-res"><table class="xl"><thead><tr class="bands"><th class="band1"></th><th colspan="4" class="band2">MES A LA FECHA (hasta ${fmtD(C.cutoff, false)})</th><th colspan="4" class="band3">SEMANA (${fmtD(C.week_from, false)} → ${fmtD(C.cutoff, false)})</th><th colspan="4" class="band4">DÍA N-1 (${fmtD(C.cutoff, false)})</th><th colspan="3" class="band5">MILLONES DE UND. FABRICADAS</th></tr>
    <tr class="cols"><th>Línea</th>${"<th class='num'>Programa</th><th class='num'>Real</th><th class='num'>Diferencia</th><th class='num'>%CVP</th>".repeat(3)}<th class="num">Mes</th><th class="num">Semana</th><th class="num">N-1</th></tr></thead>
    <tbody>${C.lines.map(l => `<tr data-mk="${l.key}" class="${mpKpiOn(l.name) ? '' : 'mpx-off'}"><td class="mname">${kpiBoxMP(l.name)} <b>${esc(l.name)}</b> <span class="muted small">${un(l)}</span></td>${cells(l)}</tr>`).join('')}
    <tr class="macro"><td>TOTAL <span class="muted small">kg</span></td>${cells(C.total)}</tr></tbody></table></div></div>`;
  const head2 = C.lines
    .map(
      (l, i) =>
        `<th colspan="3" class="mband" data-mk="${l.key}" title="${l.plan_src === 'excel' ? 'Plan diario tomado tal cual del Excel (hoja SECUENCIA)' : 'Cambiaste la secuencia de esta máquina: el plan diario lo recalcula la app (puede diferir unos kg del Excel hasta que lo abras y recalcule)'}">${esc(l.name)} <span class="psrc ${l.plan_src}">${l.plan_src === 'excel' ? 'plan Excel' : 'plan recalculado'}</span></th>`
    )
    .join('');
  const body2 = C.days
    .map((d, i) => [d, i])
    .reverse()
    .map(([d, i]) => {
      const dd = D(d);
      return (
        `<tr class="${dd.getDay() % 6 === 0 ? 'we' : ''}"><td><b>${DIA[dd.getDay()]} ${fmtD(d, false)}</b></td>` +
        C.lines
          .map(l => {
            const x = l.daily[i];
            const mark =
              x.ok === null
                ? '<span class="muted">—</span>'
                : `<span class="${x.ok ? 'okmark' : 'badmark'}">${x.ok ? '✓' : '✗'} ${fmtN(x.ratio * 100, 0)}%</span>`;
            return `<td class="num">${fmtN(x.plan)}</td><td class="num">${fmtN(x.real)}${x.neg ? ` <span class="tag late" title="Valores negativos en la fila real: no se suman">${fmtN(x.neg, 1)}</span>` : ''}</td><td class="c">${mark}</td>`;
          })
          .join('') +
        '</tr>'
      );
    })
    .join('');
  html += `<div class="block"><div class="blockhead"><h3>Desempeño diario (lo más reciente arriba)</h3><span class="meta">Cumple si lo real queda dentro de ±10% del programa del día · día de producción de 06:00 a 06:00</span></div>
    <div class="scroller" data-id="c-day"><table class="xl"><thead><tr class="bands"><th class="band5"></th>${head2}</tr>
    <tr class="cols"><th>Fecha</th>${C.lines.map(() => "<th class='num'>Plan</th><th class='num'>Real</th><th>Cumple</th>").join('')}</tr></thead><tbody>${body2}</tbody></table></div></div>`;
  const offs = C.lines.filter(l => !mpKpiOn(l.name)).map(l => l.name);
  if (offs.length)
    html =
      `<div class="mpx-al warn">El TOTAL no incluye: <b>${offs.map(esc).join(', ')}</b> (casilla desmarcada).</div>` +
      html;
  $('#sheet').innerHTML = html;
  bindKpiMP();
}
