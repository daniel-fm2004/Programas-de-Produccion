/**
 * js/vistas/mot.js
 *
 * Clase Mot: pestaña MOT (tiempo disponible por día y paros de cada máquina), igual que en Tampones,
 * Absorbentes y Wipes.
 *   - El día productivo va de 06:00 a 06:00 para todas las máquinas (turnos 06–14, 14–22 y 22–06).
 *   - Cada día tiene su MOT base (minutos de turno) y una lista de paros (motivo y minutos).
 *     Minutos disponibles = MOT base − paros (entre 0 y 1.440). Es la columna MOT DISP. de MOVIMIENTOS.
 *   - "Aplicar un régimen" fija el MOT base de todo el mes (5x24, 6x24, 7x24, 5x16, 5x8, 7x8 o personalizado).
 *   - El calendario de paros (CALENDARIO V5) se conecta con los botones de arriba (ver CalendarioParos).
 */
'use strict';

class Mot {
  /** Días del mes de una máquina (los del calendario entre el inicio y el fin del mes). */
  static dias(m) {
    const ini = Interfaz.isoDay(ST.origin),
      fin = Interfaz.isoDay(ST.month_end);
    return m.calendar
      .map(c => ({...c, k: Interfaz.isoDay(c.date)}))
      .filter(c => c.k >= ini && c.k < fin)
      .map(c => {
        const base = c.mot ? c.mot.base : c.min,
          paros = c.mot ? c.mot.paros : [],
          pm = paros.reduce((a, x) => a + (+x.min || 0), 0);
        return {...c, base, paros, pm, on: base > 0};
      });
  }

  /** Horas con un decimal solo si hace falta (960 → "16", 750 → "12,5"). */
  static H(min) {
    const h = min / 60;
    return Number.isInteger(h) ? String(h) : Interfaz.fmtN(h, 1);
  }

  /** Régimen de un grupo de días: "días activos × horas" (p. ej. "5x16"), "Parada" si no hay días activos. */
  static regimen(dias) {
    const act = dias.filter(d => d.on);
    if (!act.length) return 'Parada';
    const c = {};
    for (const d of act) c[d.base] = (c[d.base] || 0) + 1;
    const base = +Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
    return `${act.length}x${Mot.H(base)}`;
  }

  /** Régimen más común entre las semanas completas (lunes a domingo) del mes. */
  static weekReg(dias) {
    const c = {};
    for (const w of Mot.semanas(dias)) if (w.filter(Boolean).length === 7) c[Mot.regimen(w)] = (c[Mot.regimen(w)] || 0) + 1;
    const e = Object.entries(c).sort((a, b) => b[1] - a[1]);
    return e.length ? e[0][0] : Mot.regimen(dias);
  }

  /** Días agrupados por semana (lunes a domingo); cada semana es un arreglo de 7 (null si el día no es del mes). */
  static semanas(dias) {
    const out = [];
    let cur = null;
    for (const d of dias) {
      const wd = (Interfaz.D(d.date).getDay() + 6) % 7;
      if (!cur || wd === 0) {
        cur = Array(7).fill(null);
        out.push(cur);
      }
      cur[wd] = d;
    }
    return out;
  }

  /** Cambia un día (activo, MOT base o paros). */
  static dia(mkey, k, cambios, desc) {
    return Interfaz.op({op: 'mot_dia', machine: mkey, date: k, ...cambios, desc});
  }

  /** Hoja MOT. */
  static renderMot() {
    if (!V.motM || !ST.machines.find(m => m.key === V.motM)) V.motM = ST.machines[0].key;
    const m = ST.machines.find(x => x.key === V.motM),
      dias = Mot.dias(m);
    const totMin = dias.reduce((a, d) => a + d.min, 0),
      totParo = dias.reduce((a, d) => a + Math.max(0, d.pm), 0),
      nParos = dias.reduce((a, d) => a + d.paros.length, 0);
    const cp = ST.cal_paros;
    Interfaz.$('#toolbar').innerHTML = `<span class="muted small">Día productivo de <b>06:00 a 06:00</b> para todas las máquinas · turnos 06:00–14:00 (T1), 14:00–22:00 (T2) y 22:00–06:00 (T3)</span><span class="grow"></span>
      ${cp ? `<span class="muted small" title="Última lectura">Calendario: ${Interfaz.esc(cp.archivo)} · ${new Date(cp.leido).toLocaleString('es-CO', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})}</span>` : ''}
      <button class="primary" id="calParos" title="${calNombreMP ? 'Vuelve a leer ' + Interfaz.esc(calNombreMP) : 'Elegir el archivo CALENDARIO V5 de la carpeta de SharePoint sincronizada'}">${calNombreMP ? 'Actualizar paros del calendario' : 'Cargar calendario de paros'}</button>
      ${calNombreMP ? '<button id="calParosOtro" title="Elegir otro archivo">Cambiar archivo</button>' : ''}`;
    const semanas = Mot.semanas(dias);
    const celda = d => {
      if (!d) return '<td class="out"></td>';
      const n = Interfaz.D(d.date).getDate();
      return `<td class="${d.on ? '' : 'off'} ${d.pm ? 'paro' : ''}" data-mk="${m.key}"><div class="mh"><label><input type="checkbox" data-motd="${d.k}" ${d.on ? 'checked' : ''}> <b>${n}</b></label><span class="muted">${Mot.H(d.min)} h</span></div>
        <input class="cell-in num" data-motb="${d.k}" value="${Math.round(d.base)}" title="MOT del día en minutos (1440 = 24 h)" ${d.on ? '' : 'disabled'}>
        ${d.paros
          .map(
            (x, i) =>
              `<div class="mp ${x.cal ? 'cal' : ''}" title="${x.cal ? 'Del calendario de paros (' + Interfaz.esc(x.cal) + ')' : 'Digitado a mano'}"><input class="cell-in" data-motpm="${d.k}" data-i="${i}" value="${Interfaz.esc(x.motivo || '')}" placeholder="Motivo"><input class="cell-in num" data-motpn="${d.k}" data-i="${i}" value="${x.min}" title="Minutos de paro"><button class="iconbtn" data-motpdel="${d.k}" data-i="${i}" title="Quitar el paro">✕</button></div>`
          )
          .join('')}
        ${d.on ? `<button class="xs" data-motpadd="${d.k}">+ paro</button>` : ''}</td>`;
    };
    Interfaz.$('#sheet').innerHTML = `
      <div class="motmaqs">${ST.machines
        .map(x => `<button data-mm="${x.key}" data-mk="${x.key}" class="${x.key === m.key ? 'on' : ''}"><i class="mdot"></i>${Interfaz.esc(x.name)} <span class="tag">${Interfaz.esc(Mot.weekReg(Mot.dias(x)))}</span></button>`)
        .join('')}</div>
      <div class="ckpis">
        <div class="ckpi"><div class="lbl">Régimen típico de ${Interfaz.esc(m.name)}</div><b>${Interfaz.esc(Mot.weekReg(dias))}</b><small>días por semana × horas por día</small></div>
        <div class="ckpi"><div class="lbl">Días productivos del mes</div><b>${dias.filter(d => d.on).length}</b><small>de ${dias.length} días</small></div>
        <div class="ckpi"><div class="lbl">MOT del mes</div><b>${Interfaz.fmtN(totMin / 60)} h</b><small>${Interfaz.fmtN(totMin)} min disponibles</small></div>
        <div class="ckpi"><div class="lbl">Paros programados</div><b>${Interfaz.fmtN(totParo / 60)} h</b><small>${nParos} paro(s)</small></div>
      </div>
      <div class="block"><div class="blockhead"><h3>Aplicar un régimen a todo el mes</h3></div><div class="motreg">
        ${[
          ['5x24', 'L–V, 3 turnos'],
          ['6x24', 'L–S, 3 turnos'],
          ['7x24', 'todos los días, 3 turnos'],
          ['5x16', 'L–V, 2 turnos (06:00–22:00)'],
          ['5x8', 'L–V, 1 turno (06:00–14:00)'],
          ['7x8', 'todos los días, 1 turno']
        ]
          .map(([k, t]) => `<button data-motreg="${k}" title="${t}">${k}</button>`)
          .join('')}
        <span class="muted">o personalizado:</span><input id="regD" type="number" min="1" max="7" value="5"><span>días ×</span><input id="regH" type="number" min="1" max="24" value="24"><span>h</span><button data-motreg="custom">Aplicar</button>
        <div class="muted small" style="width:100%">Los días quedan activos de lunes en adelante (5 días = L–V, 6 = L–S, 7 = todos) desde las 06:00. Los paros programados se conservan.</div></div></div>
      <div class="block" data-mk="${m.key}"><div class="blockhead"><h3>${Interfaz.esc(m.name)} · calendario del mes</h3><span class="meta">Casilla = día activo · minutos = MOT del día · paro = minutos que se restan</span></div>
      <div class="scroller" data-id="mot"><table class="motcal"><thead><tr><th>Semana</th>${['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map(x => `<th>${x}</th>`).join('')}<th>Régimen</th><th class="num">Horas</th></tr></thead><tbody>
      ${semanas
        .map((w, i) => {
          const ds = w.filter(Boolean);
          return `<tr><th>S${i + 1}</th>${w.map(celda).join('')}<td><span class="tag ${ds.some(d => d.on) ? 'info' : ''}">${Mot.regimen(ds)}</span></td><td class="num">${Interfaz.fmtN(ds.reduce((a, d) => a + d.min, 0) / 60)}</td></tr>`;
        })
        .join('')}
      </tbody></table></div></div>`;
    Mot.bind(m, dias);
  }

  /** Eventos de la hoja MOT. */
  static bind(m, dias) {
    const dia = k => dias.find(d => d.k === k);
    const paros = k => dia(k).paros.map(x => ({...x}));
    Interfaz.$$('[data-mm]').forEach(
      b =>
        (b.onclick = () => {
          V.motM = b.dataset.mm;
          Interfaz.render();
        })
    );
    Interfaz.$$('[data-motd]').forEach(
      i => (i.onchange = () => Mot.dia(m.key, i.dataset.motd, {active: i.checked}, `${m.name}: ${i.dataset.motd} ${i.checked ? 'activado' : 'desactivado'}`))
    );
    Interfaz.$$('[data-motb]').forEach(
      i => (i.onchange = () => Mot.dia(m.key, i.dataset.motb, {base: i.value}, `${m.name}: MOT del ${i.dataset.motb} → ${i.value} min`))
    );
    Interfaz.$$('[data-motpm],[data-motpn]').forEach(
      i =>
        (i.onchange = () => {
          const k = i.dataset.motpm || i.dataset.motpn,
            ps = paros(k);
          if (i.dataset.motpm) ps[+i.dataset.i].motivo = i.value;
          else ps[+i.dataset.i].min = +String(i.value).replace(',', '.') || 0;
          Mot.dia(m.key, k, {paros: ps}, `${m.name}: paro del ${k} (${ps[+i.dataset.i].motivo || 'sin motivo'} · ${ps[+i.dataset.i].min} min)`);
        })
    );
    Interfaz.$$('[data-motpadd]').forEach(
      b =>
        (b.onclick = () => {
          const ps = paros(b.dataset.motpadd);
          ps.push({min: 60, motivo: 'Paro programado'});
          Mot.dia(m.key, b.dataset.motpadd, {paros: ps}, `${m.name}: nuevo paro el ${b.dataset.motpadd}`);
        })
    );
    Interfaz.$$('[data-motpdel]').forEach(
      b =>
        (b.onclick = () => {
          const ps = paros(b.dataset.motpdel);
          const x = ps.splice(+b.dataset.i, 1)[0];
          Mot.dia(m.key, b.dataset.motpdel, {paros: ps}, `${m.name}: quitar paro del ${b.dataset.motpdel} (${x.motivo || ''})`);
        })
    );
    Interfaz.$$('[data-motreg]').forEach(
      b =>
        (b.onclick = () => {
          let [dd, hh] = b.dataset.motreg === 'custom' ? [+Interfaz.$('#regD').value, +Interfaz.$('#regH').value] : b.dataset.motreg.split('x').map(Number);
          dd = Math.max(1, Math.min(7, dd || 5));
          hh = Math.max(1, Math.min(24, hh || 24));
          if (confirm(`¿Aplicar ${dd}x${hh} a todo el mes de ${m.name}? Los paros se conservan.`))
            Interfaz.op({op: 'mot_regimen', machine: m.key, dias: dd, horas: hh});
        })
    );
    Interfaz.$('#calParos').onclick = () => CalendarioParos.calCargar(false);
    if (Interfaz.$('#calParosOtro')) Interfaz.$('#calParosOtro').onclick = () => CalendarioParos.calCargar(true);
  }
}
