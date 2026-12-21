/**
 * js/vistas/gantt.js
 *
 * Clase Gantt: hoja GANTT.
 */
'use strict';

class Gantt {
  /** Días del GANTT: desde el origen hasta el fin del mes o el fin de la máquina que termine más tarde (máximo 62). */
  static ganttDays() {
    const start = Interfaz.D(ST.origin);
    let end = Interfaz.D(ST.month_end);
    for (const m of ST.machines) {
      const f = Interfaz.D(m.fin);
      if (f && f > end) end = f;
    }
    const n = Math.min(62, Math.max(1, Math.ceil((end - start) / 864e5)));
    const s0 = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    return Array.from({length: n}, (_, i) => new Date(s0.getTime() + i * 864e5));
  }

  /** Hoja GANTT: una fila por orden con su barra de días, fila de real y filtros. */
  static renderGantt() {
    const G = V.gantt;
    Interfaz.$('#toolbar').innerHTML = `${Interfaz.machChips()}<span class="sep"></span>
      <label><input type="checkbox" id="gReal" ${G.real ? 'checked' : ''}> Fila de producción real</label>
      <label><input type="checkbox" id="gFull" ${G.full ? 'checked' : ''}> Todas las columnas</label>
      <label>Ancho día <input type="range" id="gW" min="30" max="80" value="${G.dayw}"></label>
      <span class="grow"></span><span class="muted small">Mantén el clic sobre una fila y arrástrala para cambiar la secuencia · clic en una celda para editar · <kbd>Enter</kbd>/<kbd>Tab</kbd> para avanzar</span>`;
    Interfaz.bindChips();
    Interfaz.$('#gReal').onchange = e => {
      G.real = e.target.checked;
      Interfaz.render();
    };
    Interfaz.$('#gFull').onchange = e => {
      G.full = e.target.checked;
      Interfaz.render();
    };
    Interfaz.$('#gW').oninput = e => {
      G.dayw = +e.target.value;
      document.documentElement.style.setProperty('--dayw', G.dayw + 'px');
    };
    document.documentElement.style.setProperty('--dayw', G.dayw + 'px');

    const days = Gantt.ganttDays();
    const mend = Interfaz.D(ST.month_end);
    const today = Interfaz.dayKey(new Date());
    const full = G.full;
    const cols = [
      ['Sec', 'seq'],
      ['Cliente - OC', '', full],
      ['Fecha entrega', ''],
      ['Orden de producción', ''],
      ['Referencia PT', ''],
      ['Descripción PT', ''],
      ['Referencia SE', ''],
      ['Descripción SE', ''],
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
    const nInfo = full ? 10 : 7;
    const dayHead = days
      .map(d => {
        const k = Interfaz.dayKey(d);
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
    for (const m of Interfaz.machinesShown()) {
      const tot = m.active.reduce((s, o) => s + (o.kg || 0), 0),
        real = [...m.active, ...m.parked].reduce((s, o) => s + (o.kg_real || 0), 0);
      let body = '';
      // paro programado
      if (m.paro) {
        const pi = Interfaz.D(m.paro.ini),
          pf = Interfaz.D(m.paro.fin);
        const dc = days
          .map((d, j) => {
            const d1 = new Date(d.getTime() + 864e5);
            const on = m.paro.aplicado && m.paro.dias > 0.001 && pi < d1 && pf > d;
            return `<td class="d ${on ? 'on' : ''} ${j === mendIdx ? 'mend' : ''}"></td>`;
          })
          .join('');
        body += `<tr class="paro"><td class="seq sticky" style="left:0">1</td><td colspan="${cols.length - 1}">PARO PROGRAMADO · ${Interfaz.fmtN(m.paro.dias, 2)} días${m.paro.dias < 0 ? ' (negativo: adelanta la secuencia)' : m.paro.aplicado ? '' : ' (Excel no lo aplica en esta máquina)'}</td>${dc}</tr>`;
      }
      m.active.forEach((o, i) => {
        const col = Interfaz.colorFor(o.ref_se || o.ref);
        const dk = days.map(Interfaz.dayKey);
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
            return `<td class="${cls}" ${on[j] ? `style="background:${col}"` : ''} title="${Interfaz.fmtD(k, false)}: ${Interfaz.fmtN(v)} kg">${on[j] ? Interfaz.fmtN(v) : ''}</td>`;
          })
          .join('');
        // fecha de entrega: la de la orden (MOVIMIENTOS); si no tiene, la del pedido amarrado más próximo
        const ent = o.fecha_entrega || o.ped_entrega;
        const vs = ent && o.fin ? (Interfaz.D(ent) - Interfaz.D(o.fin)) / 864e5 : null;
        const entTxt = o.fecha_entrega
          ? Interfaz.fmtD(o.fecha_entrega, false) + (o.ped_entrega && Interfaz.isoDay(o.ped_entrega) < Interfaz.isoDay(o.fecha_entrega) ? ` <span class="tag warn" title="El pedido amarrado (${Interfaz.esc(o.ped_ocs)}) entrega antes">pedido ${Interfaz.fmtD(o.ped_entrega, false)}</span>` : '')
          : o.ped_entrega
            ? `<span class="pent" title="Del pedido amarrado: ${Interfaz.esc(o.ped_ocs)}">${Interfaz.fmtD(o.ped_entrega, false)}</span>${o.ped_n > 1 ? ` <span class="small muted">+${o.ped_n - 1}</span>` : ''}`
            : String(o.ref) === '99999'
              ? ''
              : '<span class="muted small">sin pedido</span>';
        const lvl = o.nivel === 'error' ? 'err' : o.nivel === 'aviso' ? 'warn' : '';
        const tr = `class="prog ${lvl} ${o.uid === V.sel ? 'sel' : ''} ${o.movida ? 'moved' : ''}" data-uid="${o.uid}" data-idx="${i}" data-drag="1"`;
        body += `<tr ${tr}>
          <td class="seq sticky" style="left:0"><span class="grip">⋮⋮</span>${i + 1}</td>
          ${full ? `<td class="dim">${Interfaz.esc((o.cliente || '') + (o.oc || ''))}</td>` : ''}
          ${Interfaz.ed('o', o.uid, 'fecha_entrega', o.fecha_entrega, entTxt, {t: 'date'})}
          ${Interfaz.ed('o', o.uid, 'op_sap', o.op_sap, null, {cls: 'num'})}
          ${Interfaz.ed('o', o.uid, 'ref', o.ref, `<span class="swatch" style="background:${col}"></span>${Interfaz.esc(o.ref)}`)}
          <td class="desc" title="${Interfaz.esc(o.desc)}">${Interfaz.esc(o.desc) || '<span class="tag late">sin maestro</span>'}</td>
          <td>${String(o.ref_se ?? '') === String(o.ref) ? '<span class="small muted" title="La orden ya es del semielaborado">= PT</span>' : Interfaz.esc(o.ref_se ?? '')}</td><td class="desc dim" title="${Interfaz.esc(o.desc_se)}">${Interfaz.esc(o.desc_se)}</td>
          ${full ? `<td class="num dim">${o.me ? Interfaz.fmtN(o.me * 100, 0) + '%' : ''}</td><td class="num dim">${Interfaz.fmtN(o.vel, 2)}</td>` : ''}
          ${Interfaz.ed('o', o.uid, 'kg', o.kg, Interfaz.fmtN(o.kg), {cls: 'num', t: 'num'})}
          <td class="num calc">${o.ini && o.fin ? Interfaz.fmtN((Interfaz.D(o.fin) - Interfaz.D(o.ini)) / 864e5, 2) : ''}</td>
          <td class="calc">${Interfaz.fmtD(o.ini)}</td><td class="calc">${Interfaz.fmtD(o.fin)}</td>
          <td class="num calc">${o.kg_real ? Interfaz.fmtN(o.kg_real) : ''}</td>
          ${Interfaz.progressCell(o, false)}
          <td class="num">${vs != null ? `<span class="tag ${vs < -1 ? 'late' : vs < 0 ? 'warn' : 'ok'}">${vs >= 0 ? '+' : ''}${Interfaz.fmtN(vs, 1)}</span>` : ''}</td>
          ${dcells}</tr>`;
        if (G.real) {
          const rc = dk
            .map((k, j) => {
              const v = o.real[k];
              return Interfaz.ed('r', o.uid, 'real', v, v ? Interfaz.fmtN(v) : '', {
                d: k,
                t: 'num',
                cls: `d ${v ? 'has' : ''} ${j === mendIdx ? 'mend' : ''}`,
                title: `Real ${Interfaz.fmtD(k, false)}`
              });
            })
            .join('');
          body += `<tr class="real" data-uid="${o.uid}" data-idx="${i}" data-drag="1"><td class="sticky" style="left:0"></td><td colspan="${cols.length - 1}" class="lab">producción real (kg) · total ${Interfaz.fmtN(o.kg_real)} →</td>${rc}</tr>`;
        }
      });
      if (!m.active.length)
        body += `<tr><td colspan="${cols.length + days.length}" class="muted" style="padding:12px">Sin órdenes en secuencia.</td></tr>`;
      body += `<tr data-dropidx="end"><td colspan="${cols.length + days.length}" class="muted small" style="height:18px"></td></tr>`;
      html += `<div class="block mblock" data-mk="${m.key}"><div class="blockhead"><h3>${Interfaz.esc(m.name)}</h3>
        <span class="meta">${m.active.length} órdenes · ${Interfaz.fmtN(tot)} kg programados · ${Interfaz.fmtN(real)} kg reales · termina ${Interfaz.fmtD(m.fin)}</span><span class="grow"></span>
        ${m.parked.length ? `<span class="meta">${m.parked.length} en espera (ver MOVIMIENTOS)</span>` : ''}</div>
        <div class="scroller" data-id="g-${m.key}"><table class="xl gantt">${head}<tbody data-mkey="${m.key}" data-list="active">${body}</tbody></table></div></div>`;
    }
    Interfaz.$('#sheet').innerHTML = html;
    Interfaz.bindProgress();
  }
}
