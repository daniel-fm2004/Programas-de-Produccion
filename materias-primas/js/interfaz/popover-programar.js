/**
 * @modulo interfaz/popover-programar.js
 *
 * Ventana emergente "Programar" (agregar orden).
 *
 * Define: DATOS, datos, programPop, machinesFor
 * Usa:    interfaz/api-y-mensajes.js, interfaz/estado.js, interfaz/utilidades.js, motor/fachada-engine.js
 */
'use strict';

/** Datos del maestro (se piden al motor una sola vez). */
let DATOS = null;

/** Datos del maestro. */
function datos() {
  if (!DATOS) DATOS = Engine.datos();
  return DATOS;
}

/**
 * Ventana "Programar": elige máquina, referencia (PT o semielaborado), kg, OC, cliente y entrega, y agrega la
 * orden.
 */
function programPop(anchor, cfg) {
  // cfg: {title, ref (PT), se, opsap, kg, machine, machines, oc, cliente, entrega, pedUid}
  const D = datos(),
    p = $('#pop'),
    rc = anchor.getBoundingClientRect();
  const allM = ST.machines.map(m => ({key: m.key, name: m.name}));
  const ptIni = cfg.ref != null && cfg.ref !== '' ? String(cfg.ref) : '';
  const seIni =
    cfg.se != null && cfg.se !== '' ? String(cfg.se) : ptIni && D.refs[ptIni] ? String(D.refs[ptIni].se ?? ptIni) : '';
  p.innerHTML = `<h4>${esc(cfg.title)}</h4>
  <div class="pform">
    <div class="pcol">
      <div class="f">
        <label>Máquina</label><select id="pp_m">${allM.map(m => `<option value="${m.key}" ${m.key === cfg.machine ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
        <label>Referencia SE <small>(madre)</small></label><input id="pp_se" list="pp_sel" value="${esc(seIni)}" placeholder="código del semielaborado" autocomplete="off"><datalist id="pp_sel"></datalist>
        <label>Referencia PT <small>(hija)</small></label><input id="pp_pt" list="pp_ptl" value="${esc(ptIni)}" placeholder="código del producto terminado" autocomplete="off"><datalist id="pp_ptl"></datalist>
        <label>OP (orden SAP)</label><input id="pp_op" list="pp_opl" value="${esc(cfg.opsap ?? '')}" placeholder="se escribe en el GANTT (P.P)" autocomplete="off"><datalist id="pp_opl"></datalist>
        <label>Kg</label><input id="pp_kg" value="${cfg.kg ? Math.round(cfg.kg) : ''}" inputmode="decimal">
        <label>Posición</label><select id="pp_pos"><option value="end">Al final de la secuencia</option><option value="start">Al inicio</option><option value="parked">En espera (sin programar)</option></select>
        <label>Fecha entrega</label><input id="pp_ent" type="date" value="${isoDay(cfg.entrega)}">
        <label>OC</label><input id="pp_oc" value="${esc(cfg.oc ?? '')}">
        <label>Cliente (CeCo)</label><input id="pp_cl" value="${esc(cfg.cliente ?? '')}">
      </div>
    </div>
    <div class="pcol dinfo" id="pp_info"></div>
  </div>
  <div class="btns"><button id="pp_x">Cancelar</button><button class="primary" id="pp_ok">${cfg.pedUid ? 'Programar pedido' : 'Agregar a MOVIMIENTOS'}</button></div>`;
  p.classList.add('wide');
  p.hidden = false;
  p.style.left = Math.max(8, Math.min(rc.left, innerWidth - p.offsetWidth - 10)) + 'px';
  p.style.top = Math.max(8, Math.min(rc.bottom + 4, innerHeight - p.offsetHeight - 10)) + 'px';
  const mName = () => ST.machines.find(m => m.key === $('#pp_m').value).name;
  const refresh = from => {
    const mk = $('#pp_m').value,
      mn = mName();
    let se = $('#pp_se').value.trim(),
      pt = $('#pp_pt').value.trim();
    // si escriben la PT primero, la SE sale de DATOS
    if (from === 'pt' && pt && D.refs[pt] && D.refs[pt].se != null && String(D.refs[pt].se) !== se) {
      se = String(D.refs[pt].se);
      $('#pp_se').value = se;
    }
    // SE de la máquina (las que tienen alguna hija con velocidad en esa máquina) primero
    const seList = Object.values(D.ses).sort(
      (a, b) => b.maq.includes(mk) - a.maq.includes(mk) || String(a.se).localeCompare(String(b.se))
    );
    $('#pp_sel').innerHTML = seList
      .slice(0, 400)
      .map(
        x => `<option value="${esc(x.se)}">${esc(x.desc || '')}${x.maq.includes(mk) ? '' : ' · otra máquina'}</option>`
      )
      .join('');
    const S = D.ses[se];
    const hijas = S ? S.hijas : [];
    $('#pp_ptl').innerHTML = hijas
      .map(r => {
        const R = D.refs[r];
        return `<option value="${esc(r)}">${esc(R.desc)}${R.vel[mk] ? '' : ' · sin velocidad en ' + esc(mn)}${String(r) === String(se) ? ' · = SE, sin corte' : ''}</option>`;
      })
      .join('');
    if (from === 'se' && S && !hijas.map(String).includes(pt)) {
      pt = hijas.length === 1 ? String(hijas[0]) : '';
      $('#pp_pt').value = pt;
    }
    // OP sugeridas por la ZP
    const it = (ST.ses.find(x => x.key === mk) || {items: []}).items.find(x => String(x.se) === se);
    const ops = it ? it.ops : [];
    $('#pp_opl').innerHTML = ops
      .map(
        o =>
          `<option value="${esc(o.op)}">${esc(o.estado)} · total ${fmtN(o.total)} · faltan ${fmtN(o.faltante)}</option>`
      )
      .join('');
    // panel de DATOS
    const R = D.refs[pt],
      SE = D.refs[se] || null,
      kg = parseFloat(String($('#pp_kg').value).replace(/\./g, '').replace(',', '.')) || 0;
    const warn = [],
      ok = [];
    if (!pt) warn.push('Escribe la referencia PT (hija).');
    else if (!R) warn.push(`La PT <b>${esc(pt)}</b> no está en la hoja DATOS.`);
    if (se && !S && !D.refs[se]) warn.push(`La SE <b>${esc(se)}</b> no aparece en DATOS como semielaborado.`);
    if (R && se && R.se != null && String(R.se) !== se)
      warn.push(`Según DATOS la PT ${esc(pt)} sale de la SE <b>${esc(R.se)}</b>, no de la ${esc(se)}.`);
    const v = R ? R.vel[mk] : null;
    if (R && !v) {
      const otras = Object.keys(R.vel)
        .map(k => ST.machines.find(m => m.key === k)?.name)
        .filter(Boolean);
      warn.push(
        `DATOS no tiene velocidad de esta PT en ${esc(mn)}: no se podrá calcular su duración.${otras.length ? ' Sí corre en: ' + otras.map(esc).join(', ') + '.' : ''}`
      );
    }
    if (ops.length)
      ok.push(
        `OP de SAP para ${esc(se)} en ${esc(mn)}: ${ops.map(o => `<b>${esc(o.op)}</b> (${esc(o.estado)}, faltan ${fmtN(o.faltante)})`).join(', ')}`
      );
    const durMin = v && v[1] ? kg / v[1] : null;
    const row = (l, x) => `<div class="dr"><span>${l}</span><b>${x ?? '—'}</b></div>`;
    $('#pp_info').innerHTML = `<div class="dh">Hoja DATOS</div>
      ${R ? `<div class="dt">${esc(R.desc)}</div>` : ''}
      ${row('Descripción SE', esc((SE && SE.desc) || (R && R.desc_se) || (S && S.desc) || '—'))}
      ${row('Tipo de material', esc((R && R.tipo) || (SE && SE.tipo) || '—'))}
      ${row('%ME', R && R.me != null ? fmtN(R.me * (R.me < 1 ? 100 : 1), 1) + ' %' : '—')}
      ${row('Embalaje (und/kg)', R && R.emb != null ? fmtN(R.emb, 2) : '—')}
      ${row('Velocidad nominal', v && v[0] ? fmtN(v[0], 2) + ' kg/min' : '—')}
      ${row('Velocidad real', v && v[1] ? fmtN(v[1], 2) + ' kg/min' : '—')}
      ${row('Duración estimada', durMin ? (durMin >= 1440 ? fmtN(durMin / 1440, 1) + ' días' : fmtN(durMin / 60, 1) + ' h') : '—')}
      ${row('Unidades aprox.', R && R.emb && kg ? fmtN(kg * R.emb) : '—')}
      ${S && S.hijas.length ? `<div class="dr"><span>Hijas de la SE</span><b>${S.hijas.length}</b></div>` : ''}
      ${warn.map(w => `<div class="dw">⚠ ${w}</div>`).join('')}${ok.map(w => `<div class="dok">${w}</div>`).join('')}`;
  };
  refresh();
  $('#pp_m').onchange = () => refresh();
  $('#pp_se').oninput = () => refresh('se');
  $('#pp_pt').oninput = () => refresh('pt');
  $('#pp_kg').oninput = () => refresh();
  setTimeout(() => (ptIni ? $('#pp_kg') : $('#pp_se')).focus(), 30);
  const close = () => {
    p.hidden = true;
    p.classList.remove('wide');
  };
  $('#pp_x').onclick = close;
  $('#pp_ok').onclick = () => {
    const mk = $('#pp_m').value,
      pos = $('#pp_pos').value,
      m = mach(mk);
    const pt = $('#pp_pt').value.trim(),
      se = $('#pp_se').value.trim();
    if (!pt) return toast('Falta la referencia PT (hija)', true);
    if (!$('#pp_kg').value.trim()) return toast('Faltan los kg', true);
    const R = D.refs[pt];
    if (
      R &&
      se &&
      R.se != null &&
      String(R.se) !== se &&
      !confirm(`Según DATOS la PT ${pt} sale de la SE ${R.se}, no de la ${se}. ¿Agregarla igual?`)
    )
      return;
    if (
      R &&
      !R.vel[mk] &&
      !confirm(`DATOS no tiene velocidad de la PT ${pt} en ${m.name}; la orden quedará sin duración. ¿Agregarla igual?`)
    )
      return;
    const to_list = pos === 'parked' ? 'parked' : 'active';
    const index = pos === 'start' ? 0 : pos === 'parked' ? m.parked.length : m.active.length;
    const base = {machine: mk, to_list, index, ref: pt, kg: $('#pp_kg').value, op_sap: $('#pp_op').value};
    close();
    if (cfg.pedUid) op({op: 'ped_program', uid: cfg.pedUid, ...base}).then(st => st && toast(`Agregado a ${m.name}`));
    else
      op({
        op: 'add',
        ...base,
        oc: $('#pp_oc').value,
        cliente: $('#pp_cl').value,
        fecha_entrega: $('#pp_ent').value
      }).then(st => st && toast(`Agregado a ${m.name}`));
  };
  $$('#pop input').forEach(
    i =>
      (i.onkeydown = e => {
        if (e.key === 'Enter' && !e.target.list) $('#pp_ok').click();
        if (e.key === 'Escape') close();
      })
  );
}

/** Máquinas que pueden hacer una referencia (las que tienen velocidad para ella primero). */
function machinesFor(ref) {
  const s = String(ref);
  return ST.machines.map(m => ({key: m.key, name: m.name, ok: m.refs.includes(s)})).sort((a, b) => b.ok - a.ok);
}
