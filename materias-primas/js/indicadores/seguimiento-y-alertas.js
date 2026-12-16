/**
 * @modulo indicadores/seguimiento-y-alertas.js
 *
 * Hoja Seguimiento y alertas.
 *
 * Define: alertasMP, renderSeg
 * Usa:    indicadores/ajustes-compartidos.js, indicadores/schedule-adherence.js, indicadores/seguimiento.js,
 *         interfaz/api-y-mensajes.js, interfaz/utilidades.js, motor/constantes-del-modelo.js,
 *         motor/modelo-plan.js
 */
'use strict';

/**
 * Alertas al corte: máquinas atrasadas (≥ 1 día alta, ≥ 0,5 media), cierre proyectado < 95 % / < 98 %,
 * últimos 7 días < 85 % del plan, días sin real cargado, órdenes que debían terminar o arrancar, ZP11N2
 * desactualizada o sin cargar, y niveles del S.A afectados.
 */
function alertasMP() {
  const A = [],
    add = (sev, txt, act) => A.push({sev, txt, act});
  const C = ST.cumpl;
  if (!C) return A;
  for (const l of C.lines) {
    if (!mpKpiOn(l.name)) continue;
    const G = segMP(l);
    if (!G.T) continue;
    if (G.dias <= -1)
      add(
        'alta',
        `${esc(l.name)} va <b>${segTxtMP(G.dias)}</b>: real ${fmtN(G.R)} frente a ${fmtN(G.Pc)} ${G.und} programados al corte. <a class="mpx-link" data-exp="${esc(l.name)}">¿Cómo se calcula?</a>`
      );
    else if (G.dias <= -0.5)
      add(
        'media',
        `${esc(l.name)} va ${segTxtMP(G.dias)}. <a class="mpx-link" data-exp="${esc(l.name)}">¿Cómo se calcula?</a>`
      );
    const pp = G.proyPlan / G.T;
    if (pp < 0.95)
      add('alta', `${esc(l.name)}: si todo sale según el plan desde hoy, el mes cierra en <b>${pctS(pp)}</b>.`);
    else if (pp < 0.98) add('media', `${esc(l.name)}: cierre proyectado ${pctS(pp)}.`);
    if (G.p7 > 0 && G.r7 / G.p7 < 0.85)
      add('media', `${esc(l.name)}: los últimos 7 días produjo el ${pctS(G.r7 / G.p7, 0)} de lo programado.`);
    if (G.sinReal.length)
      add(
        'media',
        `${esc(l.name)}: ${G.sinReal.map(d => fmtD(d, false)).join(', ')} sin producción cargada con plan > 0 (¿falta cargar la ZP11N2?).`
      );
  }
  const cutEnd = new Date(dayIniMP(C.cutoff).getTime() + 864e5);
  for (const m of ST.machines) {
    if (!mpKpiOn(m.name)) continue;
    for (const o of m.active) {
      if (+o.ref === PARO_REF || !(o.kg > 0) || o.closed) continue;
      const fe = D(o.fin),
        ie = D(o.ini);
      if (fe && fe.getTime() + 864e5 <= cutEnd.getTime() && (o.avance || 0) < 0.9)
        add(
          'alta',
          `${esc(m.name)} · ref ${esc(o.ref)}${o.op_sap ? ' · OP ' + esc(o.op_sap) : ''}: debía terminar el ${fdt2(fe)} y lleva ${pctS(o.avance || 0, 0)}.`
        );
      else if (ie && ie.getTime() + 864e5 <= cutEnd.getTime() && !(o.kg_real > 0) && fe > cutEnd)
        add('media', `${esc(m.name)} · ref ${esc(o.ref)}: debía arrancar el ${fdt2(ie)} y no registra producción.`);
    }
  }
  if (ST.zp && ST.zp.dias && ST.zp.dias[1] && ST.zp.dias[1] < C.cutoff)
    add(
      'media',
      `La ZP11N2 cargada llega hasta el ${fmtD(ST.zp.dias[1], false)} y el corte es el ${fmtD(C.cutoff, false)}: cargue la del día.`
    );
  else if (!ST.zp) add('media', 'No hay ZP11N2 cargada: el real puede estar incompleto.');
  try {
    const w = saWeeksMP().find(x => x.estado === 'curso');
    if (w) {
      const Rz = saResumenMP(w);
      for (const L of Rz.nv) {
        if (!L.n || L.nivel === 'ok' || (L.tipo === 'maq' && !mpKpiOn(L.nombre))) continue;
        add(
          L.nivel === 'riesgo' || L.nivel === 'atento' ? 'media' : 'alta',
          `<b>Schedule Adherence ${L.nivel === 'riesgo' || L.nivel === 'atento' ? 'en riesgo' : 'afectado'}</b> · ${saMsgMP(L, w)}`
        );
      }
    }
  } catch (e) {
    console.warn(e);
  }
  return A.sort((a, b) => (a.sev === 'alta' ? 0 : 1) - (b.sev === 'alta' ? 0 : 1));
}

/** Hoja Seguimiento y alertas: tabla por máquina y lista de alertas. */
function renderSeg() {
  const C = ST.cumpl;
  if (!C) {
    $('#sheet').innerHTML = '';
    return;
  }
  $('#toolbar').innerHTML =
    `<b>Seguimiento y alertas</b><span class="sep"></span><label>Corte (N-1) <input type="date" id="sgCut" value="${C.cutoff}" min="${C.first}" max="${C.last}"></label><span class="muted small">Clic en los días de una máquina para ver el cálculo paso a paso</span>`;
  $('#sgCut').onchange = e => run(api('/api/cutoff', {cutoff: e.target.value}));
  const G = C.lines.map(segMP).filter(g => g.T > 0);
  const A = alertasMP();
  const tot = G.filter(g => mpKpiOn(g.l.name)).reduce(
    (a, g) => {
      const f = g.l.unidades ? 0.008 : 1;
      a.R += g.R * f;
      a.Pc += g.Pc * f;
      a.T += g.T * f;
      a.pp += g.proyPlan * f;
      a.pr += g.proyRitmo * f;
      return a;
    },
    {R: 0, Pc: 0, T: 0, pp: 0, pr: 0}
  );
  const dcls = d => (d <= -1 ? 'late' : d <= -0.5 ? 'warn' : d >= 0.5 ? 'ok' : '');
  $('#sheet').innerHTML =
    `<div class="mpx-kpis"><div><span>Real al corte</span><b>${pctS(tot.Pc ? tot.R / tot.Pc : null)}</b><small>${fmtN(tot.R)} de ${fmtN(tot.Pc)} kg</small></div><div><span>Cierre si todo sale según el plan</span><b>${pctS(tot.T ? tot.pp / tot.T : null)}</b><small>del plan del mes (${fmtN(tot.T)} kg)</small></div><div><span>Cierre al ritmo de 7 días</span><b>${pctS(tot.T ? tot.pr / tot.T : null)}</b><small>proyección</small></div><div><span>Alertas</span><b>${A.filter(a => a.sev === 'alta').length} altas · ${A.length - A.filter(a => a.sev === 'alta').length} medias</b><small>${A.length ? 'abajo el detalle' : 'todo en orden'}</small></div></div>
  <div class="block"><div class="blockhead"><h3>Posición de cada máquina</h3><span class="meta">Días de atraso o adelanto = en qué momento el plan acumulado valía lo que hoy está producido · INYECTORA en unidades (× 0,008 en el total)</span></div>
    <div class="scroller" data-id="sg-m"><table class="xl"><thead><tr class="only"><th>Máquina</th><th>Posición</th><th class="num">Real al corte</th><th class="num">Plan al corte</th><th class="num">Plan del mes</th><th class="num">Cierre según plan</th><th class="num">Cierre al ritmo de 7 días</th><th>Fin del programa</th></tr></thead><tbody>
    ${G.map(g => {
      const m = ST.machines.find(x => x.key === g.l.key) || {};
      return `<tr class="${mpKpiOn(g.l.name) ? '' : 'mpx-off'}"><td>${kpiBoxMP(g.l.name)} <b>${esc(g.l.name)}</b> <span class="muted small">${g.und}</span>${mpKpiOn(g.l.name) ? '' : ' <span class="tag">no afecta</span>'}</td>
      <td><span class="tag ${dcls(g.dias)} mpx-link" data-exp="${esc(g.l.name)}" style="cursor:pointer">${g.dias > 0.05 ? '▲' : g.dias < -0.05 ? '▼' : '●'} ${segTxtMP(g.dias)}</span> <a class="mpx-link" data-exp="${esc(g.l.name)}">¿cómo?</a></td>
      <td class="num">${fmtN(g.R)}</td><td class="num">${fmtN(g.Pc)}</td><td class="num">${fmtN(g.T)}</td><td class="num">${pctS(g.proyPlan / g.T)}</td><td class="num">${pctS(g.proyRitmo / g.T)}</td><td>${m.fin ? fmtD(m.fin) : '–'}</td></tr>`;
    }).join('')}</tbody></table></div></div>
  <div class="block"><div class="blockhead"><h3>Alertas</h3><span class="meta">Máquinas atrasadas, cierre proyectado, órdenes vencidas, ZP11N2 y Schedule Adherence de la semana en curso</span></div>
    <div class="mpx-alist">${A.map(a => `<div class="mpx-al ${a.sev === 'alta' ? 'late' : 'warn'}">${a.sev === 'alta' ? '⛔' : '⚠️'} ${a.txt}</div>`).join('') || '<div class="muted" style="padding:12px">Sin alertas.</div>'}</div></div>`;
  $$('[data-exp]').forEach(b => (b.onclick = () => segExplicaMP(b.dataset.exp)));
  bindKpiMP();
}
