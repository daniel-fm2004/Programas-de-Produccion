/**
 * @modulo hojas/gantt.js
 *
 * Hoja GANTT.
 *
 * Define: ganttDays, renderGantt
 * Usa:    interfaz/api-y-mensajes.js, interfaz/barra-de-avance.js, interfaz/celdas-editables.js,
 *         interfaz/estado.js, interfaz/kpis-y-barra.js, interfaz/utilidades.js,
 *         motor/constantes-del-modelo.js
 */
'use strict';

/** Días del GANTT: desde el origen hasta el fin del mes o el fin de la máquina que termine más tarde (máximo 62). */
function ganttDays() {
  const start = D(ST.origin);
  let end = D(ST.month_end);
  for (const m of ST.machines) {
    const f = D(m.fin);
    if (f && f > end) end = f;
  }
  const n = Math.min(62, Math.max(1, Math.ceil((end - start) / 864e5)));
  const s0 = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  return Array.from({length: n}, (_, i) => new Date(s0.getTime() + i * 864e5));
}

/** Hoja GANTT: una fila por orden con su barra de días, fila de real y filtros. */
function renderGantt() {
  const G = V.gantt;
  $('#toolbar').innerHTML = `${machChips()}<span class="sep"></span>
    <label><input type="checkbox" id="gReal" ${G.real ? 'checked' : ''}> Fila de producción real</label>
    <label><input type="checkbox" id="gFull" ${G.full ? 'checked' : ''}> Todas las columnas</label>
    <label>Ancho día <input type="range" id="gW" min="30" max="80" value="${G.dayw}"></label>
    <span class="grow"></span><span class="muted small">Mantén el clic sobre una fila y arrástrala para cambiar la secuencia · clic en una celda para editar · <kbd>Enter</kbd>/<kbd>Tab</kbd> para avanzar</span>`;
  bindChips();
  $('#gReal').onchange = e => {
    G.real = e.target.checked;
    render();
  };
  $('#gFull').onchange = e => {
    G.full = e.target.checked;
    render();
  };
  $('#gW').oninput = e => {
    G.dayw = +e.target.value;
    document.documentElement.style.setProperty('--dayw', G.dayw + 'px');
  };
  document.documentElement.style.setProperty('--dayw', G.dayw + 'px');

  const days = ganttDays();
  const mend = D(ST.month_end);
  const today = dayKey(new Date());
  const full = G.full;
  const cols = [
    ['Sec', 'seq'],
    ['Cliente - OC', '', full],
    ['Fecha entrega', ''],
    ['Orden de producción', ''],
    ['Referencia PT', ''],
    ['Descripción PT', ''],
    ['Referencia SE', '', full],
    ['Descripción SE', '', full],
    ['ME', 'num', full],
    ['VEL', 'num', full],
    ['KG PROG', 'num'],
    ['Duración (días)', 'num'],
    ['Fecha inicio', ''],
    ['Fecha final', ''],
    ['KG PROD', 'num'],
    ['Avance', ''],
    ['Vs fecha entrega', 'num']
  ].filter(c => c[2] !== false);
  const nInfo = full ? 10 : 5;
  const dayHead = days
    .map(d => {
      const k = dayKey(d);
      const cls = [
        'day',
        d.getDay() === 0 || d.getDay() === 6 ? 'we' : '',
        k === today ? 'today' : '',
        d >= new Date(mend.getFullYear(), mend.getMonth(), mend.getDate()) ? 'over' : ''
      ].join(' ');
      return `<th class="${cls}">${DIA[d.getDay()]}<br>${d.getDate()}-${MES[d.getMonth()]}</th>`;
    })
    .join('');
  const head = `<thead><tr class="bands"><th colspan="${nInfo}" class="band1">INFORMACIÓN OP</th><th colspan="4" class="band2">DESEMPEÑO PREVISTO</th><th class="band3">REAL</th><th colspan="2" class="band4">INDICADORES</th><th colspan="${days.length}" class="band5">GANTT PRODUCCIÓN</th></tr>
    <tr class="cols">${cols.map((c, i) => `<th class="${c[1]} ${i === 0 ? 'sticky' : ''}" ${i === 0 ? 'style="left:0"' : ''}>${c[0]}</th>`).join('')}${dayHead}</tr></thead>`;
  const mendIdx = days.findIndex(d => d >= new Date(mend.getFullYear(), mend.getMonth(), mend.getDate()));

  let html = '';
  for (const m of machinesShown()) {
    const tot = m.active.reduce((s, o) => s + (o.kg || 0), 0),
      real = [...m.active, ...m.parked].reduce((s, o) => s + (o.kg_real || 0), 0);
    let body = '';
    // paro programado
    if (m.paro) {
      const pi = D(m.paro.ini),
        pf = D(m.paro.fin);
      const dc = days
        .map((d, j) => {
          const d1 = new Date(d.getTime() + 864e5);
          const on = m.paro.aplicado && m.paro.dias > 0.001 && pi < d1 && pf > d;
          return `<td class="d ${on ? 'on' : ''} ${j === mendIdx ? 'mend' : ''}"></td>`;
        })
        .join('');
      body += `<tr class="paro"><td class="seq sticky" style="left:0">1</td><td colspan="${cols.length - 1}">PARO PROGRAMADO · ${fmtN(m.paro.dias, 2)} días${m.paro.dias < 0 ? ' (negativo: adelanta la secuencia)' : m.paro.aplicado ? '' : ' (Excel no lo aplica en esta máquina)'}</td>${dc}</tr>`;
    }
    m.active.forEach((o, i) => {
      const col = colorFor(o.ref_se || o.ref);
      const dk = days.map(dayKey);
      const on = dk.map(k => (o.daily[k] || 0) > 0.5);
      const dcells = dk
        .map((k, j) => {
          const v = o.daily[k];
          const cls = [
            'd',
            on[j] ? 'on' : '',
            on[j] && !on[j - 1] ? 'first' : '',
            on[j] && !on[j + 1] ? 'last' : '',
            !on[j] && days[j].getDay() % 6 === 0 ? 'we' : '',
            j === mendIdx ? 'mend' : ''
          ].join(' ');
          return `<td class="${cls}" ${on[j] ? `style="background:${col}"` : ''} title="${fmtD(k, false)}: ${fmtN(v)} kg">${on[j] ? fmtN(v) : ''}</td>`;
        })
        .join('');
      const vs = o.fecha_entrega && o.fin ? (D(o.fecha_entrega) - D(o.fin)) / 864e5 : null;
      const lvl = o.nivel === 'error' ? 'err' : o.nivel === 'aviso' ? 'warn' : '';
      const tr = `class="prog ${lvl} ${o.uid === V.sel ? 'sel' : ''} ${o.movida ? 'moved' : ''}" data-uid="${o.uid}" data-idx="${i}" data-drag="1"`;
      body += `<tr ${tr}>
        <td class="seq sticky" style="left:0"><span class="grip">⋮⋮</span>${i + 1}</td>
        ${full ? `<td class="dim">${esc((o.cliente || '') + (o.oc || ''))}</td>` : ''}
        ${ed('o', o.uid, 'fecha_entrega', o.fecha_entrega, fmtD(o.fecha_entrega, false), {t: 'date'})}
        ${ed('o', o.uid, 'op_sap', o.op_sap, null, {cls: 'num'})}
        ${ed('o', o.uid, 'ref', o.ref, `<span class="swatch" style="background:${col}"></span>${esc(o.ref)}`)}
        <td class="desc" title="${esc(o.desc)}">${esc(o.desc) || '<span class="tag late">sin maestro</span>'}</td>
        ${full ? `<td class="dim">${esc(o.ref_se ?? '')}</td><td class="desc dim" title="${esc(o.desc_se)}">${esc(o.desc_se)}</td><td class="num dim">${o.me ? fmtN(o.me * 100, 0) + '%' : ''}</td><td class="num dim">${fmtN(o.vel, 2)}</td>` : ''}
        ${ed('o', o.uid, 'kg', o.kg, fmtN(o.kg), {cls: 'num', t: 'num'})}
        <td class="num calc">${o.ini && o.fin ? fmtN((D(o.fin) - D(o.ini)) / 864e5, 2) : ''}</td>
        <td class="calc">${fmtD(o.ini)}</td><td class="calc">${fmtD(o.fin)}</td>
        <td class="num calc">${o.kg_real ? fmtN(o.kg_real) : ''}</td>
        ${progressCell(o, false)}
        <td class="num">${vs != null ? `<span class="tag ${vs < -1 ? 'late' : vs < 0 ? 'warn' : 'ok'}">${vs >= 0 ? '+' : ''}${fmtN(vs, 1)}</span>` : ''}</td>
        ${dcells}</tr>`;
      if (G.real) {
        const rc = dk
          .map((k, j) => {
            const v = o.real[k];
            return ed('r', o.uid, 'real', v, v ? fmtN(v) : '', {
              d: k,
              t: 'num',
              cls: `d ${v ? 'has' : ''} ${j === mendIdx ? 'mend' : ''}`,
              title: `Real ${fmtD(k, false)}`
            });
          })
          .join('');
        body += `<tr class="real" data-uid="${o.uid}" data-idx="${i}" data-drag="1"><td class="sticky" style="left:0"></td><td colspan="${cols.length - 1}" class="lab">producción real (kg) · total ${fmtN(o.kg_real)} →</td>${rc}</tr>`;
      }
    });
    if (!m.active.length)
      body += `<tr><td colspan="${cols.length + days.length}" class="muted" style="padding:12px">Sin órdenes en secuencia.</td></tr>`;
    body += `<tr data-dropidx="end"><td colspan="${cols.length + days.length}" class="muted small" style="height:18px"></td></tr>`;
    html += `<div class="block mblock" data-mk="${m.key}"><div class="blockhead"><h3>${esc(m.name)}</h3>
      <span class="meta">${m.active.length} órdenes · ${fmtN(tot)} kg programados · ${fmtN(real)} kg reales · termina ${fmtD(m.fin)}</span><span class="grow"></span>
      ${m.parked.length ? `<span class="meta">${m.parked.length} en espera (ver MOVIMIENTOS)</span>` : ''}</div>
      <div class="scroller" data-id="g-${m.key}"><table class="xl gantt">${head}<tbody data-mkey="${m.key}" data-list="active">${body}</tbody></table></div></div>`;
  }
  $('#sheet').innerHTML = html;
  bindProgress();
}
