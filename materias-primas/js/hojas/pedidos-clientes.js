/**
 * @modulo hojas/pedidos-clientes.js
 *
 * Hoja Pedidos de clientes.
 *
 * Define: PED_UI_COLS, pedOrders, pedInfo, renderPed, modifyPop, gotoOrder
 * Usa:    interfaz/api-y-mensajes.js, interfaz/celdas-editables.js, interfaz/estado.js,
 *         interfaz/popover-programar.js, interfaz/utilidades.js, motor/constantes-del-modelo.js
 */
'use strict';

/** Columnas de la tabla de pedidos: [campo, título, tipo]. */
const PED_UI_COLS = [
  ['fecha_pedido', 'Fecha pedido', 'date'],
  ['centro', 'Centro', 'text'],
  ['oc', 'Documento compras', 'text'],
  ['posicion', 'Posición', 'num'],
  ['material', 'Material', 'text'],
  ['texto', 'Texto breve', 'text'],
  ['fecha_doc', 'Fecha documento', 'date'],
  ['entrega', 'Fecha de entrega', 'date'],
  ['cantidad', 'Cantidad de pedido', 'num'],
  ['um', 'UM', 'text'],
  ['dias', 'Días', 'num'],
  ['pedido_venta', 'Pedido venta', 'text'],
  ['orden_imp', 'Orden impresión', 'text'],
  ['tipo', 'Tipo material', 'calc'],
  ['semi', 'Código semi', 'calc'],
  ['desc_semi', 'Descripción semi', 'calc'],
  ['cant_semi', 'Cant. semi', 'calcn'],
  ['ajuste', 'Ajustes', 'text']
];

/** Órdenes del programa de un pedido (por la OC). */
function pedOrders(p) {
  const k = String(p.oc ?? '').split('/')[0];
  if (!k) return [];
  return ST.machines
    .flatMap(m => [...m.active, ...m.parked].map(o => ({m, o})))
    .filter(x => String(x.o.oc ?? '').split('/')[0] === k);
}

/**
 * Avance de un pedido: kg reales y programados de sus órdenes; % = real ÷ (programado, o la cantidad del
 * pedido si no hay órdenes).
 */
function pedInfo(p) {
  const ords = pedOrders(p);
  const real = ords.reduce((s, x) => s + (x.o.kg_real || 0), 0),
    prog = ords.reduce((s, x) => s + (x.o.kg || 0), 0);
  const base = ords.length && prog ? prog : p.cantidad || 0;
  return {
    ords,
    real,
    prog,
    base,
    pct: base ? (real / base) * 100 : 0,
    closed: ords.length > 0 && ords.every(x => x.o.closed)
  };
}

/** Hoja Pedidos de clientes: resumen, filtros y tabla con acciones. */
function renderPed() {
  const P = V.ped;
  const centros = [...new Set(ST.pedidos.map(p => p.centro).filter(Boolean))].sort();
  const cnt = {};
  ST.pedidos.forEach(p => (cnt[p.estado] = (cnt[p.estado] || 0) + 1));
  $('#toolbar').innerHTML = `<input id="pQ" placeholder="Buscar OC, material, texto…" value="${esc(P.q)}" size="26">
    <select id="pE"><option value="">Todos los estados (${ST.pedidos.length})</option>${['sin programar', 'programado', 'en espera', 'vía semielaborado', 'cancelado'].map(s => `<option ${P.estado === s ? 'selected' : ''} value="${s}">${s} (${cnt[s] || 0})</option>`).join('')}<option value="__tarde" ${P.estado === '__tarde' ? 'selected' : ''}>Programados tarde</option></select>
    <select id="pC"><option value="">Todos los centros</option>${centros.map(c => `<option ${P.centro === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <select id="pS"><option value="trabajo" ${P.sort === 'trabajo' ? 'selected' : ''}>Por avance (en producción primero)</option><option value="row" ${P.sort === 'row' ? 'selected' : ''}>Orden de la hoja</option><option value="entrega" ${P.sort === 'entrega' ? 'selected' : ''}>Por fecha de entrega</option></select>
    <span class="sep"></span><button class="primary" id="pNew">+ Nuevo pedido</button><button id="pImp">Importar pedidos…</button>
    <span class="grow"></span><span class="muted small">Columnas grises = fórmulas del Excel (se recalculan)</span>`;
  $('#pQ').oninput = e => {
    P.q = e.target.value;
    clearTimeout(P.t);
    P.t = setTimeout(() => {
      render();
      const i = $('#pQ');
      i.focus();
      i.setSelectionRange(i.value.length, i.value.length);
    }, 250);
  };
  $('#pE').onchange = e => {
    P.estado = e.target.value;
    render();
  };
  $('#pC').onchange = e => {
    P.centro = e.target.value;
    render();
  };
  $('#pS').onchange = e => {
    P.sort = e.target.value;
    render();
  };
  $('#pNew').onclick = () => {
    P.q = '';
    P.estado = '';
    P.centro = '';
    run(api('/api/op', {op: 'ped_add', values: {}})).then(st => {
      if (st) {
        const last = st.pedidos[st.pedidos.length - 1];
        const td = $$('td.ed').find(t => t.dataset.key === `p|${last.uid}|oc|`);
        if (td) {
          td.scrollIntoView({block: 'center'});
          openEditor(td);
        }
      }
    });
  };
  $('#pImp').onclick = () => $('#pedFileInput').click();
  const q = P.q.trim().toLowerCase();
  let rows = ST.pedidos.filter(
    p =>
      (!P.estado || (P.estado === '__tarde' ? p.tarde : p.estado === P.estado)) &&
      (!P.centro || p.centro === P.centro) &&
      (!q || `${p.oc} ${p.material} ${p.texto} ${p.semi} ${p.centro} ${p.desc_semi}`.toLowerCase().includes(q))
  );
  if (P.sort === 'entrega')
    rows = [...rows].sort((a, b) => String(a.entrega || '').localeCompare(String(b.entrega || '')));
  // agrupación por avance: lo que se está trabajando primero
  const GRP = [
    ['curso', 'En producción', 'Pedidos con producción real que aún no completan lo programado'],
    ['prog', 'Programados · por iniciar', 'En la secuencia, todavía sin producción (en orden de fin programado)'],
    ['espera', 'En espera', 'Con orden creada pero fuera de la secuencia'],
    ['semi', 'Vía semielaborado', 'Se cubren con una orden de la madre (SE)'],
    ['sin', 'Sin programar', 'Aún no tienen orden en el programa (por fecha de entrega)'],
    ['ok', 'Completos / cerrados', 'Producción completa o cerrada'],
    ['can', 'Cancelados', '']
  ];
  const grpOf = p => {
    if (p.estado === 'cancelado') return 'can';
    const I = pedInfo(p);
    if (I.ords.length) {
      if (I.closed || I.pct >= 99.5) return 'ok';
      if (I.real > 0) return 'curso';
      if (p.estado === 'en espera') return 'espera';
      return 'prog';
    }
    if (p.estado === 'vía semielaborado') return 'semi';
    if (p.estado === 'en espera') return 'espera';
    return 'sin';
  };
  let groups = null;
  if (P.sort === 'trabajo') {
    const rank = Object.fromEntries(GRP.map((g, i) => [g[0], i])),
      meta = new Map(rows.map(p => [p.uid, {g: grpOf(p), I: pedInfo(p)}]));
    const key = p => {
      const m = meta.get(p.uid);
      return m.g === 'curso' ? -m.I.pct : m.g === 'prog' ? String(p.fin || '9') : String(p.entrega || '9');
    };
    rows = [...rows].sort((a, b) => {
      const ga = rank[meta.get(a.uid).g],
        gb = rank[meta.get(b.uid).g];
      if (ga !== gb) return ga - gb;
      const ka = key(a),
        kb = key(b);
      return typeof ka === 'number' ? ka - kb : String(ka).localeCompare(String(kb));
    });
    groups = meta;
  }
  const tagc = {
    programado: 'ok',
    'sin programar': 'late',
    'en espera': 'warn',
    cancelado: '',
    'vía semielaborado': 'info'
  };

  // resumen de cumplimiento de pedidos
  let tReal = 0,
    tBase = 0,
    nDone = 0,
    nProg = 0,
    nLate = 0;
  for (const p of ST.pedidos) {
    if (p.estado === 'cancelado') continue;
    const I = pedInfo(p);
    if (!I.ords.length) continue;
    nProg++;
    tReal += Math.min(I.real, I.base);
    tBase += I.base;
    if (I.closed || I.pct >= 99.5) nDone++;
    if (p.tarde) nLate++;
  }
  const tPct = tBase ? (tReal / tBase) * 100 : 0;
  const sumHtml = `<div class="pedsum">
    <div class="ps big"><div class="lbl">Cumplimiento de pedidos programados</div><div class="row"><span class="pbar wide ${tPct >= 99.5 ? 'done' : 'run'}"><span style="width:${Math.min(100, tPct)}%"></span></span><b>${fmtN(tPct, 1)}%</b></div><div class="small muted">${fmtN(tReal)} de ${fmtN(tBase)} kg producidos</div></div>
    <div class="ps"><div class="lbl">Sin programar</div><b class="late">${cnt['sin programar'] || 0}</b></div>
    <div class="ps"><div class="lbl">Programados</div><b>${nProg}</b></div>
    <div class="ps"><div class="lbl">Completos / cerrados</div><b class="ok">${nDone}</b></div>
    <div class="ps"><div class="lbl">Programados tarde</div><b class="${nLate ? 'late' : ''}">${nLate}</b></div>
    <div class="ps"><div class="lbl">Cancelados</div><b>${cnt.cancelado || 0}</b></div></div>`;

  const head = `<thead><tr class="bands"><th class="band4 stk0" colspan="3">PROGRAMA</th><th class="band1" colspan="13">PEDIDO (SAP)</th><th class="band5" colspan="4">CÁLCULO (EXCEL)</th><th class="band1"></th><th class="band4" colspan="2">CRUCE</th></tr>
    <tr class="cols"><th class="stk0 acth">Acciones</th><th>Estado</th><th>Cumplimiento</th>${PED_UI_COLS.map(c => `<th class="${c[2] === 'num' || c[2] === 'calcn' ? 'num' : ''}">${c[1]}</th>`).join('')}<th>Máquina</th><th>Fin programado</th></tr></thead>`;
  let lastG = null;
  const gcount = {};
  if (groups) for (const v of groups.values()) gcount[v.g] = (gcount[v.g] || 0) + 1;
  const body =
    rows
      .map(p => {
        let sepRow = '';
        if (groups) {
          const g = groups.get(p.uid).g;
          if (g !== lastG) {
            lastG = g;
            const G = GRP.find(x => x[0] === g);
            sepRow = `<tr class="gsep g-${g}"><td colspan="23"><b>${G[1]}</b> <span class="gcount">${gcount[g]}</span> <span class="muted small">${G[2]}</span></td></tr>`;
          }
        }
        const cells = PED_UI_COLS.map(([f, , t]) => {
          const v = p[f];
          if (t === 'calc')
            return `<td class="calc ${f === 'desc_semi' ? 'desc' : ''}" title="${esc(v)}">${esc(v ?? '')}</td>`;
          if (t === 'calcn') return `<td class="calc num">${fmtN(v)}</td>`;
          if (t === 'date') return ed('p', p.uid, f, v, fmtDY(v), {t: 'date'});
          if (t === 'num') return ed('p', p.uid, f, v, fmtN(v), {t: 'num', cls: 'num'});
          return ed('p', p.uid, f, v, null, {cls: f === 'texto' ? 'desc' : ''});
        }).join('');
        const I = pedInfo(p),
          u = p.uid,
          ord = I.ords[0]?.o,
          openO = I.ords.find(x => !x.o.closed)?.o;
        let acts;
        if (p.estado === 'cancelado')
          acts = `<button class="act" data-preact="${u}" title="Quitar la cancelación del pedido">↺ Reactivar</button>`;
        else if (!I.ords.length)
          acts = `<button class="act prog" data-pop="1" data-pprog="${u}" title="Crear la orden en MOVIMIENTOS">▶ Programar</button><button class="act can" data-pcan="${u}" title="Marcar el pedido como cancelado">✕ Cancelar</button>`;
        else
          acts =
            `<button class="act" data-pop="1" data-pmod="${ord.uid}" title="Cambiar cantidad, entrega, OP o máquina">✎ Modificar</button>` +
            (openO
              ? `<button class="act cl" data-pclose="${openO.uid}" ${openO.kg_real > 0 ? '' : 'disabled'} title="${openO.kg_real > 0 ? 'Cerrar la orden con lo producido (adelanto / fin de pedido)' : 'Aún no tiene producción real'}">■ Cerrar</button>`
              : `<button class="act" data-preopen="${ord.uid}" title="Reabrir la orden">↺ Reabrir</button>`) +
            `<button class="act can" data-pcan="${u}" title="Cancelar el pedido: sin producción se retira; con producción se cierra">✕ Cancelar</button><button class="act lnk" data-ver="${ord.uid}" title="Ver la orden en MOVIMIENTOS">Ver →</button>`;
        const bar = I.ords.length
          ? `<span class="pbar ${I.closed ? 'closed' : I.pct >= 99.5 ? 'done' : I.pct > 0 ? 'run' : ''}" title="Real ${fmtN(I.real)} de ${fmtN(I.base)} kg"><span style="width:${Math.min(100, I.pct)}%"></span></span><b class="pp">${fmtN(I.pct, 0)}%</b><div class="tiny muted">${fmtN(I.real)} / ${fmtN(I.base)} kg${I.closed ? ' · cerrada' : ''}</div>`
          : '<span class="muted small">—</span>';
        return (
          sepRow +
          `<tr data-ped="${u}" class="${p.nuevo ? 'moved' : ''} ${p.estado === 'cancelado' ? 'cancel' : ''} ${groups ? 'g-' + groups.get(p.uid).g : ''}">
      <td class="stk0 acts"><div class="actbar">${acts}<button class="act del" data-pdel="${u}" title="Eliminar el pedido de la hoja">🗑</button></div></td>
      <td><span class="tag ${tagc[p.estado] || ''}">${esc(p.estado)}</span>${p.tarde ? ' <span class="tag late">tarde</span>' : ''}${p.nuevo ? ' <span class="tag info">nuevo</span>' : ''}</td>
      <td class="avance">${bar}</td>
      ${cells}<td>${esc(p.maquina)}</td><td>${fmtD(p.fin)}</td></tr>`
        );
      })
      .join('') || `<tr><td colspan="23" class="muted" style="padding:12px">Sin pedidos con ese filtro.</td></tr>`;
  $('#sheet').innerHTML =
    sumHtml +
    `<div class="block"><div class="blockhead"><h3>PEDIDOS CLIENTES</h3><span class="meta">${rows.length} de ${ST.pedidos.length} pedidos</span></div>
    <div class="scroller" data-id="ped"><table class="xl ped">${head}<tbody>${body}</tbody></table></div>
    <div class="hint">Clic en una celda para editar · <kbd>Enter</kbd> baja · <kbd>Tab</kbd> avanza · el cruce con el programa es por número de OC.</div></div>`;
  $$('[data-ver]').forEach(b => (b.onclick = () => gotoOrder(b.dataset.ver)));
  $$('[data-pdel]').forEach(
    b =>
      (b.onclick = () => {
        const p = ST.pedidos.find(x => x.uid === b.dataset.pdel);
        if (confirm(`¿Eliminar el pedido OC ${p.oc} (${p.material}) de la hoja?`)) op({op: 'ped_delete', uid: p.uid});
      })
  );
  $$('[data-pcan]').forEach(
    b =>
      (b.onclick = () => {
        const p = ST.pedidos.find(x => x.uid === b.dataset.pcan);
        if (
          confirm(
            `¿Cancelar el pedido OC ${p.oc} (${p.material})?\nSus órdenes sin producción se retiran del programa y las que ya tienen producción se cierran con lo real.`
          )
        )
          op({op: 'ped_cancel', uid: p.uid});
      })
  );
  $$('[data-preact]').forEach(
    b => (b.onclick = () => op({op: 'ped_edit', uid: b.dataset.preact, field: 'ajuste', value: ''}))
  );
  $$('[data-pclose]').forEach(
    b =>
      (b.onclick = () => {
        const f = findOrder(b.dataset.pclose);
        if (
          confirm(
            `¿Cerrar la orden ${f.o.ref}?\nProgramado: ${fmtN(f.o.kg)} kg · Real: ${fmtN(f.o.kg_real)} kg\nLa cantidad programada pasa a ${fmtN(f.o.kg_real)} kg y las órdenes siguientes se recalculan.`
          )
        )
          op({op: 'close', uid: f.o.uid});
      })
  );
  $$('[data-preopen]').forEach(b => (b.onclick = () => op({op: 'reopen', uid: b.dataset.preopen})));
  $$('[data-pmod]').forEach(b => (b.onclick = () => modifyPop(b, b.dataset.pmod)));
  $$('[data-pprog]').forEach(
    b =>
      (b.onclick = () => {
        const p = ST.pedidos.find(x => x.uid === b.dataset.pprog);
        const direct = ST.machines.some(m => m.refs.includes(String(p.material)));
        const ref = direct ? p.material : (p.semi ?? p.material);
        const ms = machinesFor(ref);
        programPop(b, {
          title: `Programar pedido OC ${p.oc}`,
          ref,
          se: p.semi ?? undefined,
          kg: direct ? p.cantidad : p.cant_semi,
          machine: ms[0].key,
          machines: ms,
          oc: p.oc,
          cliente: p.centro,
          entrega: p.entrega,
          pedUid: p.uid
        });
      })
  );
}

/** Ventana para modificar la orden de un pedido. */
function modifyPop(anchor, uid) {
  const f = findOrder(uid);
  if (!f) return;
  const o = f.o,
    p = $('#pop'),
    r = anchor.getBoundingClientRect();
  p.innerHTML = `<h4>Modificar orden ${esc(o.ref)} · ${esc(f.m.name)}</h4><div class="f">
    <label>Máquina</label><select id="md_m">${ST.machines.map(m => `<option value="${m.key}" ${m.key === f.m.key ? 'selected' : ''}>${esc(m.name)}${m.refs.includes(String(o.ref)) ? '' : ' (sin velocidad)'}</option>`).join('')}</select>
    <label>Kg programados</label><input id="md_kg" value="${o.kg ?? ''}">
    <label>Fecha entrega</label><input id="md_ent" type="date" value="${isoDay(o.fecha_entrega)}">
    <label>OP (orden SAP)</label><input id="md_op" value="${esc(o.op_sap ?? '')}">
    <label>Producción real</label><span>${fmtN(o.kg_real)} kg (${o.avance == null ? '—' : fmtN(o.avance * 100, 0) + '%'})</span>
  </div><div class="btns">${o.closed ? `<button id="md_re">Reabrir</button>` : o.kg_real > 0 ? `<button id="md_cl">Cerrar con lo real</button>` : ''}<button id="md_x">Cancelar</button><button class="primary" id="md_ok">Guardar</button></div>`;
  p.style.left = Math.min(r.left - 200, innerWidth - 360) + 'px';
  p.style.top = Math.min(r.bottom + 4, innerHeight - 300) + 'px';
  p.hidden = false;
  $('#md_x').onclick = () => (p.hidden = true);
  if ($('#md_cl'))
    $('#md_cl').onclick = () => {
      p.hidden = true;
      op({op: 'close', uid});
    };
  if ($('#md_re'))
    $('#md_re').onclick = () => {
      p.hidden = true;
      op({op: 'reopen', uid});
    };
  $('#md_ok').onclick = () => {
    p.hidden = true;
    V.flash = uid;
    op({
      op: 'order_update',
      uid,
      machine: $('#md_m').value,
      kg: $('#md_kg').value,
      fecha_entrega: $('#md_ent').value,
      op_sap: $('#md_op').value
    });
  };
}

/** Va a la orden en Movimientos. */
function gotoOrder(uid) {
  V.tab = 'mov';
  V.sel = uid;
  V.flash = uid;
  render();
  const tr = $(`tr[data-uid="${uid}"]`);
  if (tr) tr.scrollIntoView({block: 'center', behavior: 'smooth'});
}

// importar pedidos desde el libro de pedidos de la planta
$('#pedFileInput').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const fd = new FormData();
  fd.append('file', f);
  busy('Leyendo el libro de pedidos…');
  try {
    const r = await api('/api/pedidos/sheets', fd);
    const sheets = r.sheets.slice().reverse();
    modal(`<h3>Importar pedidos</h3><p class="muted">${esc(r.file)} · elige la hoja del envío (las más recientes primero).</p>
      <div style="display:flex;gap:8px;align-items:center"><select id="impS" style="min-width:300px">${sheets.map(s => `<option>${esc(s)}</option>`).join('')}</select><button id="impLoad" class="primary">Ver pedidos</button></div>
      <div id="impPrev" style="margin-top:10px"></div>
      <div class="modalbtns"><button data-close>Cancelar</button><button class="accent" id="impOk" disabled>Agregar a PEDIDOS CLIENTES</button></div>`);
    let rows = [];
    $('#impLoad').onclick = async () => {
      busy('Leyendo la hoja…');
      try {
        rows = (await api('/api/pedidos/preview', {token: r.token, sheet: $('#impS').value})).rows;
        $('#impPrev').innerHTML =
          `<div class="scroller" style="max-height:52vh"><table class="xl"><thead><tr class="only"><th><input type="checkbox" id="impAll" checked></th><th>Centro</th><th>OC</th><th>Pos.</th><th>Material</th><th>Texto breve</th><th>Entrega</th><th class="num">Cantidad</th><th>Comentario</th><th></th></tr></thead><tbody>${rows.map((x, i) => `<tr><td><input type="checkbox" data-i="${i}" ${x.duplicado ? '' : 'checked'}></td><td>${esc(x.centro)}</td><td>${esc(x.oc)}</td><td>${esc(x.posicion)}</td><td>${esc(x.material)}</td><td class="desc">${esc(x.texto)}</td><td>${fmtDY(x.entrega)}</td><td class="num">${fmtN(x.cantidad)}</td><td class="small">${esc(x.ajuste)}</td><td>${x.duplicado ? '<span class="tag warn">ya existe</span>' : ''} ${x.en_maestro ? '' : '<span class="tag late">no está en DATOS</span>'}</td></tr>`).join('')}</tbody></table></div>`;
        $('#impOk').disabled = !rows.length;
        $('#impAll').onchange = ev => $$('#impPrev tbody input').forEach(c => (c.checked = ev.target.checked));
      } catch (err) {
        toast(err.message, true);
      } finally {
        busy(null);
      }
    };
    $('#impOk').onclick = () => {
      const sel = $$('#impPrev tbody input:checked').map(c => {
        const x = {...rows[+c.dataset.i]};
        delete x.duplicado;
        delete x.en_maestro;
        return x;
      });
      if (!sel.length) return toast('No hay pedidos seleccionados', true);
      closeModal();
      V.ped.estado = '';
      V.ped.q = '';
      op({op: 'ped_import', rows: sel, sheet: $('#impS')?.value || ''}).then(() =>
        toast(`${sel.length} pedidos agregados`)
      );
    };
    $('#impLoad').click();
  } catch (err) {
    toast(err.message, true);
  } finally {
    busy(null);
  }
};
