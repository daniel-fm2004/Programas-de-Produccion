/**
 * @modulo interfaz/kpis-y-barra.js
 *
 * Indicadores y barra de herramientas.
 *
 * Define: renderKpis, machChips, bindChips
 * Usa:    interfaz/estado.js, interfaz/utilidades.js
 */
'use strict';

/** Tarjetas por máquina (kg programados, fin de la secuencia y avance) en GANTT y Movimientos. */
function renderKpis() {
  const show = ['gantt', 'mov'].includes(V.tab);
  $('#kpis').hidden = !show;
  if (!show) return;
  $('#kpis').innerHTML = ST.machines
    .map(m => {
      const x = ST.kpis.maquinas[m.name];
      const late = m.active.filter(o => o.nivel === 'error').length;
      const over = D(x.fin) > D(ST.month_end);
      const pct = x.kg_mes ? Math.min(100, (x.real / x.kg_mes) * 100) : 0;
      return `<div class="kpi ${m.key === V.mach ? 'sel' : ''}" data-m="${m.key}" title="Clic para ver solo esta máquina · real ${fmtN(x.real)} de ${fmtN(x.kg_mes)} kg">
      <div class="k1"><span class="kdot"></span><b>${esc(m.name)}</b><span class="kv">${fmtN(x.kg_mes)} <small>kg</small></span></div>
      <div class="bar"><span style="width:${pct}%"></span></div>
      <div class="k2"><span>${x.ordenes} órdenes · fin ${fmtD(x.fin)}</span><span class="kp">${fmtN(pct, 0)}% real</span></div>
      ${over || late ? `<div class="k3">${over ? '<span class="tag warn">pasa el mes</span>' : ''}${late ? `<span class="tag late">${late} con error</span>` : ''}</div>` : ''}</div>`;
    })
    .join('');
  $$('#kpis .kpi').forEach(
    el =>
      (el.onclick = () => {
        V.mach = V.mach === el.dataset.m ? 'all' : el.dataset.m;
        render();
      })
  );
}

/** Filtro de máquinas (chips). */
function machChips() {
  return `<div class="chips">${[{key: 'all', name: 'Todas'}, ...ST.machines].map(m => `<button data-mf="${m.key}" class="${V.mach === m.key ? 'on' : ''}">${esc(m.name)}</button>`).join('')}</div>`;
}

/** Conecta el filtro de máquinas. */
function bindChips() {
  $$('[data-mf]').forEach(
    b =>
      (b.onclick = () => {
        V.mach = b.dataset.mf;
        render();
      })
  );
}
