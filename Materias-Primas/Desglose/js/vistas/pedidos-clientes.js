/**
 * js/vistas/pedidos-clientes.js
 *
 * Clase Pedidos: pedidos de clientes.
 */
'use strict';

class Pedidos {
  /** Órdenes del programa amarradas a un pedido (OC, referencia, semielaborado o manual) con sus kg. */
  static pedOrders(p) {
    return (p.vinculos || [])
      .map(v => {
        const f = Interfaz.findOrder(v.orden);
        return f ? {m: f.m, o: f.o, kg: v.kg, tipo: v.tipo} : null;
      })
      .filter(Boolean);
  }

  /** Pedidos amarrados a cada orden: {uid de orden: [{p, kg, tipo}]}. */
  static porOrden() {
    const out = {};
    for (const p of ST.pedidos) for (const v of p.vinculos || []) (out[v.orden] = out[v.orden] || []).push({p, kg: v.kg, tipo: v.tipo});
    return out;
  }

  /** Etiqueta del tipo de amarre. */
  static tipoTag(t) {
    const T = {OC: ['OC', 'ok'], referencia: ['Referencia', 'info'], semielaborado: ['Semielaborado', 'info'], manual: ['Manual', 'warn']};
    const [txt, c] = T[t] || [t, ''];
    return `<span class="tag ${c} vt" title="${
      {
        OC: 'La orden tiene la OC del pedido',
        referencia: 'Orden de la misma referencia sin OC de pedido; los kg se reparten por fecha de entrega',
        semielaborado: 'Orden del semielaborado del pedido (necesidades / inventario); los kg se reparten por fecha de entrega',
        manual: 'Amarrado a mano'
      }[t] || ''
    }">${txt}</span>`;
  }

  /** Ventana para amarrar un pedido a una o varias órdenes del programa. */
  static vincModal(uid) {
    const p = ST.pedidos.find(x => x.uid === uid);
    if (!p) return;
    const PO = Pedidos.porOrden(),
      act = new Set((p.vinculos || []).map(v => v.orden)),
      mat = String(p.material ?? ''),
      se = String(p.semi ?? '');
    const todas = ST.machines.flatMap(m => [...m.active.map((o, i) => ({m, o, pos: i + 1})), ...m.parked.map(o => ({m, o, pos: null}))]).filter(x => String(x.o.ref) !== '99999');
    const compat = x => String(x.o.ref) === mat || (se && String(x.o.ref) === se);
    const fila = x => {
      const otros = (PO[x.o.uid] || []).filter(y => y.p.uid !== uid),
        usado = otros.reduce((s, y) => s + y.kg, 0);
      return `<tr class="${act.has(x.o.uid) ? 'on' : ''}"><td><input type="checkbox" data-vo="${x.o.uid}" ${act.has(x.o.uid) ? 'checked' : ''}></td>
        <td><i class="mdot" data-mk="${x.m.key}"></i> ${Interfaz.esc(x.m.name)}</td><td class="num">${x.pos ?? '<span class="muted">espera</span>'}</td>
        <td><b>${Interfaz.esc(x.o.ref)}</b><div class="small muted">${Interfaz.esc(x.o.desc || '')}</div></td>
        <td class="num">${Interfaz.fmtN(x.o.kg)}</td><td class="num ${x.o.kg - usado < 1 ? 'muted' : ''}">${Interfaz.fmtN(Math.max(0, (x.o.kg || 0) - usado))}</td>
        <td class="small">${Interfaz.esc(x.o.oc ?? '—')}</td><td class="small">${Interfaz.fmtD(x.o.fin)}</td>
        <td class="small">${otros.length ? otros.map(y => `${Interfaz.esc(String(y.p.oc ?? '').split('/')[0])} (${Interfaz.fmtN(y.kg)} kg)`).join('<br>') : '<span class="muted">—</span>'}</td></tr>`;
    };
    const comp = todas.filter(compat),
      resto = todas.filter(x => !compat(x) && (p.maquinas_datos || []).includes(x.m.name));
    const tabla = xs => `<table class="xl vinct"><thead><tr class="only"><th></th><th>Máquina</th><th class="num">#</th><th>Referencia</th><th class="num">kg orden</th><th class="num">kg libres</th><th>OC / texto</th><th>Fin</th><th>Otros pedidos amarrados</th></tr></thead><tbody>${xs.map(fila).join('') || '<tr><td colspan="9" class="muted">No hay órdenes.</td></tr>'}</tbody></table>`;
    const need = Number(p.cant_semi) || 0;
    Interfaz.modal(`<h3 style="margin-top:0">Amarre del pedido ${Interfaz.esc(p.oc ?? '—')} · ${Interfaz.esc(mat)}</h3>
      <p class="small muted" style="margin-top:-6px">${Interfaz.esc(p.texto || '')} · semielaborado ${Interfaz.esc(se || '—')} · ${Interfaz.fmtN(need)} kg · entrega ${Interfaz.fmtD(p.entrega, false)} · ${p.vinc_manual ? 'amarre manual' : 'amarre automático'}</p>
      <h4>Órdenes de la misma referencia o de su semielaborado</h4>${tabla(comp)}
      ${resto.length ? `<details style="margin-top:10px"><summary class="small"><b>Otras órdenes de ${Interfaz.esc((p.maquinas_datos || []).join(' / '))}</b> (${resto.length})</summary>${tabla(resto)}</details>` : ''}
      <div class="btns" style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end">
        ${p.vinc_manual ? '<button id="vAuto" title="Deja que la app lo cruce sola (OC, referencia, semielaborado)">Volver a automático</button>' : ''}
        <button id="vNone" title="El pedido queda sin orden del programa">Sin orden</button><span style="flex:1"></span>
        <button data-close>Cancelar</button><button class="primary" id="vOk">Amarrar seleccionadas</button></div>`);
    const set = body => {
      Interfaz.closeModal();
      Interfaz.op({op: 'vinc_set', ped: uid, ...body});
    };
    Interfaz.$('#vOk').onclick = () => {
      const sel = Interfaz.$$('#modalBody [data-vo]').filter(c => c.checked).map(c => c.dataset.vo);
      if (!sel.length) return Interfaz.toast('Marca al menos una orden, o usa «Sin orden».', true);
      set({ordenes: sel});
    };
    Interfaz.$('#vNone').onclick = () => set({ordenes: []});
    if (Interfaz.$('#vAuto')) Interfaz.$('#vAuto').onclick = () => set({auto: true});
  }

  /** Vista por orden del programa: cada orden con los pedidos que cubre. */
  static renderOrdenes() {
    const P = V.ped,
      PO = Pedidos.porOrden(),
      q = P.q.trim().toLowerCase();
    const maqs = ST.machines.filter(m => !P.maq || P.maq === m.name || P.maq === '~' + m.name);
    let nOrd = 0,
      nSin = 0;
    const bloques = maqs
      .map(m => {
        const filas = [...m.active.map((o, i) => [o, i + 1]), ...m.parked.map(o => [o, null])]
          .filter(([o]) => String(o.ref) !== '99999')
          .map(([o, pos]) => {
            const ps = (PO[o.uid] || []).slice().sort((a, b) => String(a.p.entrega || '9').localeCompare(String(b.p.entrega || '9')));
            const txt = `${o.ref} ${o.desc} ${o.oc ?? ''} ${ps.map(x => `${x.p.oc} ${x.p.material} ${x.p.texto} ${x.p.centro} ${Interfaz.fmtD(x.p.entrega, false)} ${String(x.p.entrega || '').slice(0, 10)}`).join(' ')}`.toLowerCase();
            if (q && !txt.includes(q)) return '';
            nOrd++;
            if (!ps.length) nSin++;
            const asig = ps.reduce((s, x) => s + x.kg, 0),
              late = ps.some(x => o.fin && x.p.entrega && o.fin.slice(0, 10) > String(x.p.entrega).slice(0, 10));
            return `<tr class="oord ${pos ? '' : 'park'}"><td class="num"><b>${pos ?? '—'}</b></td>
              <td><b>${Interfaz.esc(o.ref)}</b><div class="small muted">${Interfaz.esc(o.desc || '')}</div></td>
              <td class="num">${Interfaz.fmtN(o.kg)}</td><td class="small">${Interfaz.esc(o.oc ?? '—')}</td>
              <td class="small">${pos ? Interfaz.fmtD(o.fin) : 'en espera'}</td>
              <td class="small">${o.avance == null ? '—' : Interfaz.fmtN(o.avance * 100, 0) + '%'}${o.closed ? ' · cerrada' : ''}</td>
              <td>${ps.length ? `<b>${ps.length}</b> pedido${ps.length > 1 ? 's' : ''} · ${Interfaz.fmtN(asig)} kg${late ? ' <span class="tag late">alguno tarde</span>' : ''}` : '<span class="tag">Sin pedido amarrado</span> <span class="small muted">inventario o necesidad</span>'}</td>
              <td><button class="act lnk" data-ver="${o.uid}">Ver →</button></td></tr>
              ${ps
                .map(
                  x => `<tr class="oped"><td></td><td colspan="2"><span class="small muted">↳</span> <b>${Interfaz.esc(String(x.p.oc ?? '—'))}</b>${x.p.posicion ? '-' + Interfaz.esc(x.p.posicion) : ''} · ${Interfaz.esc(x.p.material ?? '')} <span class="small muted">${Interfaz.esc(x.p.texto || '')}</span></td>
                <td class="small">${Interfaz.esc(x.p.centro || '')}</td>
                <td class="small">entrega <b>${Interfaz.fmtD(x.p.entrega, false)}</b>${o.fin && x.p.entrega && o.fin.slice(0, 10) > String(x.p.entrega).slice(0, 10) ? ' <span class="tag late">tarde</span>' : ''}</td>
                <td class="num small">${Interfaz.fmtN(x.kg)} kg</td><td>${Pedidos.tipoTag(x.tipo)}</td>
                <td><button class="act lnk" data-pvinc="${x.p.uid}">Amarre…</button></td></tr>`
                )
                .join('')}`;
          })
          .join('');
        return filas
          ? `<tr class="gsep gmaq" data-mk="${m.key}"><td colspan="8"><i class="mdot"></i><b>${Interfaz.esc(m.name)}</b></td></tr>${filas}`
          : '';
      })
      .join('');
    Interfaz.$('#sheet').innerHTML = `<div class="block"><div class="blockhead"><h3>Órdenes del programa y sus pedidos</h3><span class="meta">${nOrd} órdenes · ${nSin} sin pedido amarrado${P.maq ? ` · ${Interfaz.esc(P.maq.replace(/^~/, ''))}` : ''}</span></div>
      <div class="scroller" data-id="pord"><table class="xl pord"><thead><tr class="only"><th class="num">#</th><th>Orden (referencia)</th><th class="num">kg</th><th>OC / texto</th><th>Fin programado</th><th>Avance</th><th>Pedidos que cubre</th><th></th></tr></thead><tbody>${bloques || '<tr><td colspan="8" class="muted" style="padding:12px">Sin órdenes con ese filtro.</td></tr>'}</tbody></table></div>
      <div class="hint">Busca por OC, referencia, centro o fecha de entrega (p. ej. «02-dic» o «2026-12-02»). Las órdenes de semielaborado cubren varios pedidos: los kg se reparten por fecha de entrega.</div></div>`;
    Interfaz.$$('[data-ver]').forEach(b => (b.onclick = () => Pedidos.gotoOrder(b.dataset.ver)));
    Interfaz.$$('[data-pvinc]').forEach(b => (b.onclick = () => Pedidos.vincModal(b.dataset.pvinc)));
  }

  /**
   * Avance de un pedido: kg reales y programados de sus órdenes; % = real ÷ (programado, o la cantidad del
   * pedido si no hay órdenes).
   */
  static pedInfo(p) {
    const ords = Pedidos.pedOrders(p);
    // si la orden cubre varios pedidos, a cada uno le toca la parte de lo real según sus kg amarrados
    const real = ords.reduce((s, x) => s + Math.min(x.kg, (x.o.kg_real || 0) * (x.o.kg ? x.kg / x.o.kg : 1)), 0),
      prog = ords.reduce((s, x) => s + (x.kg || 0), 0);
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

  /** Mes de la fecha de entrega del pedido ("2026-12"), o "~" si no tiene fecha (va al final). */
  static mesDe(p) {
    const d = Interfaz.D(p.entrega);
    return d && !isNaN(d) ? `${d.getFullYear()}-${Interfaz.pad(d.getMonth() + 1)}` : '~';
  }

  /** "2026-12" → "Diciembre 2026". */
  static mesNombre(k) {
    if (k === '~') return 'Sin fecha de entrega';
    const N = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const [y, m] = k.split('-');
    return `${N[+m - 1]} ${y}`;
  }

  /**
   * Resumen de un grupo de pedidos (un mes de entrega):
   *   cumplimiento = kg producidos ÷ kg programados de los pedidos programados (sin cancelados)
   */
  static resumenMes(L) {
    const R = {n: 0, kg: 0, sin: 0, prog: 0, ok: 0, tarde: 0, can: 0, real: 0, base: 0, pct: 0, vencido: false};
    const hoy = new Date();
    for (const p of L) {
      if (p.estado === 'cancelado') {
        R.can++;
        continue;
      }
      R.n++;
      R.kg += Number(p.cant_semi) || 0;
      if (p.estado === 'sin programar') R.sin++;
      if (p.tarde) R.tarde++;
      const I = Pedidos.pedInfo(p);
      if (I.ords.length) {
        R.prog++;
        R.real += Math.min(I.real, I.base);
        R.base += I.base;
        if (I.closed || I.pct >= 99.5) R.ok++;
      }
      const d = Interfaz.D(p.entrega);
      if (d && d < hoy && !(I.closed || I.pct >= 99.5)) R.vencido = true;
    }
    R.pct = R.base ? (R.real / R.base) * 100 : 0;
    return R;
  }

  /** Tabla de control por mes de entrega (clic en un mes = filtrar). */
  static controlMesHtml(L) {
    const P = V.ped;
    const meses = [...new Set(L.map(Pedidos.mesDe))].sort();
    if (!meses.length) return '';
    const filas = meses
      .map(k => {
        const R = Pedidos.resumenMes(L.filter(p => Pedidos.mesDe(p) === k));
        return `<tr class="${P.mes === k ? 'on' : ''}" data-pmes="${k}" style="cursor:pointer"><td><b>${Interfaz.esc(Pedidos.mesNombre(k))}</b></td><td class="num">${R.n}</td><td class="num">${Interfaz.fmtN(R.kg)}</td><td class="num">${Interfaz.fmtN(R.base)}</td><td class="num">${Interfaz.fmtN(R.real)}</td>
          <td><span class="pbar ${R.pct >= 99.5 ? 'done' : R.pct > 0 ? 'run' : ''}"><span style="width:${Math.min(100, R.pct)}%"></span></span> <b>${Interfaz.fmtN(R.pct, 0)}%</b></td>
          <td class="num ${R.sin ? 'late' : ''}">${R.sin}</td><td class="num">${R.prog}</td><td class="num">${R.ok}</td><td class="num ${R.tarde ? 'late' : ''}">${R.tarde}</td><td class="num muted">${R.can}</td></tr>`;
      })
      .join('');
    return `<div class="block pmesctl"><div class="blockhead"><h3>Control por mes de entrega</h3><span class="meta">Clic en un mes para ver solo sus pedidos · cumplimiento = kg producidos ÷ kg programados</span></div>
      <div class="scroller"><table class="xl"><thead><tr class="cols"><th>Mes</th><th class="num">Pedidos</th><th class="num">kg semielaborado</th><th class="num">kg programados</th><th class="num">kg producidos</th><th>Cumplimiento</th><th class="num">Sin programar</th><th class="num">Programados</th><th class="num">Completos</th><th class="num">Tarde</th><th class="num">Cancelados</th></tr></thead><tbody>${filas}</tbody></table></div></div>`;
  }

  /** Hoja Pedidos de clientes: resumen, filtros y tabla con acciones. */
  static renderPed() {
    const P = V.ped;
    const centros = [...new Set(ST.pedidos.map(p => p.centro).filter(Boolean))].sort();
    const cnt = {};
    ST.pedidos.forEach(p => (cnt[p.estado] = (cnt[p.estado] || 0) + 1));
    Interfaz.$('#toolbar').innerHTML =
      `<input id="pQ" placeholder="Buscar OC, material, texto…" value="${Interfaz.esc(P.q)}" size="26">
      <select id="pE"><option value="">Todos los estados (${ST.pedidos.length})</option>${['sin programar', 'programado', 'en espera', 'vía semielaborado', 'cancelado'].map(s => `<option ${P.estado === s ? 'selected' : ''} value="${s}">${s} (${cnt[s] || 0})</option>`).join('')}<option value="__tarde" ${P.estado === '__tarde' ? 'selected' : ''}>Programados tarde</option></select>
      <select id="pC"><option value="">Todos los centros</option>${centros.map(c => `<option ${P.centro === c ? 'selected' : ''}>${Interfaz.esc(c)}</option>`).join('')}</select>
      <select id="pV" title="Ver la lista de pedidos, o cada orden del programa con los pedidos que cubre"><option value="">Ver: pedidos</option><option value="ord" ${P.vista === 'ord' ? 'selected' : ''}>Ver: órdenes del programa</option></select>
      <select id="pS"><option value="mes" ${P.sort === 'mes' ? 'selected' : ''}>Por mes de entrega</option><option value="maquina" ${P.sort === 'maquina' ? 'selected' : ''}>Por máquina</option><option value="trabajo" ${P.sort === 'trabajo' ? 'selected' : ''}>Por avance (en producción primero)</option><option value="row" ${P.sort === 'row' ? 'selected' : ''}>Orden de la hoja</option><option value="entrega" ${P.sort === 'entrega' ? 'selected' : ''}>Por fecha de entrega</option></select>
      <span class="sep"></span><button class="primary" id="pNew">+ Nuevo pedido</button><button id="pImp">Importar pedidos…</button>
      <span class="grow"></span><span class="muted small" title="Las columnas grises son fórmulas del Excel y se recalculan">Columnas grises = fórmulas</span>`;
    Interfaz.$('#pQ').oninput = e => {
      P.q = e.target.value;
      clearTimeout(P.t);
      P.t = setTimeout(() => {
        Interfaz.render();
        const i = Interfaz.$('#pQ');
        i.focus();
        i.setSelectionRange(i.value.length, i.value.length);
      }, 250);
    };
    Interfaz.$('#pE').onchange = e => {
      P.estado = e.target.value;
      Interfaz.render();
    };
    Interfaz.$('#pC').onchange = e => {
      P.centro = e.target.value;
      Interfaz.render();
    };
    Interfaz.$('#pV').onchange = e => {
      P.vista = e.target.value;
      Interfaz.render();
    };
    Interfaz.$('#pS').onchange = e => {
      P.sort = e.target.value;
      Interfaz.render();
    };
    Interfaz.$('#pNew').onclick = () => {
      P.q = '';
      P.estado = '';
      P.centro = '';
      Interfaz.run(Interfaz.api('/api/op', {op: 'ped_add', values: {}})).then(st => {
        if (st) {
          const last = st.pedidos[st.pedidos.length - 1];
          const td = Interfaz.$$('td.ed').find(t => t.dataset.key === `p|${last.uid}|oc|`);
          if (td) {
            td.scrollIntoView({block: 'center'});
            Interfaz.openEditor(td);
          }
        }
      });
    };
    Interfaz.$('#pImp').onclick = () => Interfaz.$('#pedFileInput').click();
    if (P.vista === 'ord') return Pedidos.renderOrdenes();
    const q = P.q.trim().toLowerCase();
    let rows = ST.pedidos.filter(
      p =>
        (!P.estado || (P.estado === '__tarde' ? p.tarde : p.estado === P.estado)) &&
        (!P.centro || p.centro === P.centro) &&
        (!q || `${p.oc} ${p.material} ${p.texto} ${p.semi} ${p.centro} ${p.desc_semi}`.toLowerCase().includes(q))
    );
    // máquina de cada pedido: la del programa si ya está programado; si no, las que permite la hoja DATOS
    const maqNames = ST.machines.map(m => m.name);
    const maqGrp = p =>
      p.maquina ||
      ((p.maquinas_datos || []).length === 1
        ? p.maquinas_datos[0]
        : (p.maquinas_datos || []).length
          ? p.maquinas_datos.join(' o ')
          : 'Sin máquina en DATOS');
    // filtro de máquina: un caso exacto (solo CAST LINE 1, combinadas, PERFORADORA…) o "puede ir en" una máquina
    if (P.maq) rows = rows.filter(p => (P.maq.startsWith('~') ? (p.maquinas_datos || []).includes(P.maq.slice(1)) || p.maquina === P.maq.slice(1) : maqGrp(p) === P.maq));
    if (P.mes) rows = rows.filter(p => Pedidos.mesDe(p) === P.mes);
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
      const I = Pedidos.pedInfo(p);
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
    let groups = null,
      maqGroups = null,
      mesGroups = null;
    if (P.sort === 'mes') {
      const orden = g => {
        const i = maqNames.indexOf(g);
        return i >= 0 ? i : g.startsWith('Sin') ? 99 : 50;
      };
      // dentro del mes: los cancelados al final, luego por fecha de entrega y máquina
      rows = [...rows].sort(
        (a, b) =>
          Pedidos.mesDe(a).localeCompare(Pedidos.mesDe(b)) ||
          (a.estado === 'cancelado') - (b.estado === 'cancelado') ||
          String(Interfaz.isoDay(a.entrega) || '9').localeCompare(String(Interfaz.isoDay(b.entrega) || '9')) ||
          orden(maqGrp(a)) - orden(maqGrp(b))
      );
      mesGroups = new Map(rows.map(p => [p.uid, Pedidos.mesDe(p)]));
    }
    if (P.sort === 'maquina') {
      const orden = g => {
        const i = maqNames.indexOf(g);
        return i >= 0 ? i : g.startsWith('Sin') ? 99 : 50;
      };
      rows = [...rows].sort(
        (a, b) =>
          orden(maqGrp(a)) - orden(maqGrp(b)) ||
          maqGrp(a).localeCompare(maqGrp(b)) ||
          (a.estado === 'cancelado') - (b.estado === 'cancelado') ||
          String(a.entrega || '9').localeCompare(String(b.entrega || '9'))
      );
      maqGroups = new Map(rows.map(p => [p.uid, maqGrp(p)]));
    }
    if (P.sort === 'trabajo') {
      const rank = Object.fromEntries(GRP.map((g, i) => [g[0], i])),
        meta = new Map(rows.map(p => [p.uid, {g: grpOf(p), I: Pedidos.pedInfo(p)}]));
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
      const I = Pedidos.pedInfo(p);
      if (!I.ords.length) continue;
      nProg++;
      tReal += Math.min(I.real, I.base);
      tBase += I.base;
      if (I.closed || I.pct >= 99.5) nDone++;
      if (p.tarde) nLate++;
    }
    const tPct = tBase ? (tReal / tBase) * 100 : 0;
    const sumHtml = `<div class="ps big pcump"><div class="lbl">Cumplimiento de pedidos programados</div><div class="row"><span class="pbar wide ${tPct >= 99.5 ? 'done' : 'run'}"><span style="width:${Math.min(100, tPct)}%"></span></span><b>${Interfaz.fmtN(tPct, 1)}%</b></div><div class="small muted">${Interfaz.fmtN(tReal)} de ${Interfaz.fmtN(tBase)} kg producidos</div>
      <div class="pstates"><span><b class="late">${cnt['sin programar'] || 0}</b> sin programar</span><span><b>${nProg}</b> programados</span><span><b class="ok">${nDone}</b> completos</span><span><b class="${nLate ? 'late' : ''}">${nLate}</b> tarde</span><span><b>${cnt.cancelado || 0}</b> cancelados</span></div></div>`;

    // resumen por máquina: abiertos, kg de semielaborado y sin programar
    const porMaq = {};
    for (const p of ST.pedidos) {
      if (p.estado === 'cancelado') continue;
      const g = maqGrp(p),
        x = (porMaq[g] = porMaq[g] || {n: 0, kg: 0, sin: 0, prog: 0});
      x.n++;
      x.kg += Number(p.cant_semi) || 0;
      if (p.estado === 'sin programar') x.sin++;
      else if (p.estado === 'programado') x.prog++;
    }
    const maqKeys = Object.keys(porMaq).sort(
      (a, b) =>
        (maqNames.indexOf(a) >= 0 ? maqNames.indexOf(a) : a.startsWith('Sin') ? 99 : 50) -
          (maqNames.indexOf(b) >= 0 ? maqNames.indexOf(b) : b.startsWith('Sin') ? 99 : 50) || a.localeCompare(b)
    );
    const maqHtml = `<div class="pmaqs">${maqKeys
      .map(g => {
        const x = porMaq[g],
          mk = (ST.machines.find(m => m.name === g) || {}).key || '';
        return `<button class="pmaq ${P.maq === g ? 'on' : ''}" data-pmq="${Interfaz.esc(g)}" data-mk="${mk}"><span class="pmt"><i class="mdot"></i>${Interfaz.esc(g)}</span>
          <b>${x.n}</b><span class="small muted">pedidos · ${Interfaz.fmtN(x.kg)} kg</span>
          <span class="small">${x.prog} programados${x.sin ? ` · <span class="late">${x.sin} sin programar</span>` : ''}</span></button>`;
      })
      .join('')}</div>`;
    const head = `<thead><tr class="bands"><th class="band4 stk0" colspan="3">PROGRAMA</th><th class="band1" colspan="13">PEDIDO (SAP)</th><th class="band5" colspan="4">CÁLCULO (EXCEL)</th><th class="band1"></th><th class="band4" colspan="2">CRUCE</th></tr>
      <tr class="cols"><th class="stk0 acth">Acciones</th><th>Estado</th><th>Cumplimiento</th>${PED_UI_COLS.map(c => `<th class="${c[2] === 'num' || c[2] === 'calcn' ? 'num' : ''}">${c[1]}</th>`).join('')}<th>Máquina · amarre</th><th>Fin programado</th></tr></thead>`;
    let lastG = null;
    const gcount = {};
    if (groups) for (const v of groups.values()) gcount[v.g] = (gcount[v.g] || 0) + 1;
    const body =
      rows
        .map(p => {
          let sepRow = '';
          if (maqGroups) {
            const g = maqGroups.get(p.uid);
            if (g !== lastG) {
              lastG = g;
              const del = rows.filter(x => maqGroups.get(x.uid) === g && x.estado !== 'cancelado');
              const kg = del.reduce((t, x) => t + (Number(x.cant_semi) || 0), 0),
                sin = del.filter(x => x.estado === 'sin programar').length;
              const mk = (ST.machines.find(m => m.name === g) || {}).key || '';
              sepRow = `<tr class="gsep gmaq" data-mk="${mk}"><td colspan="23"><i class="mdot"></i><b>${Interfaz.esc(g)}</b> <span class="gcount">${del.length}</span> <span class="muted small">${Interfaz.fmtN(kg)} kg de semielaborado${sin ? ` · ${sin} sin programar` : ''}${p.maquina || g.startsWith('Sin') ? '' : ' · según DATOS'}</span></td></tr>`;
            }
          }
          if (mesGroups) {
            const g = mesGroups.get(p.uid);
            if (g !== lastG) {
              lastG = g;
              const R = Pedidos.resumenMes(rows.filter(x => mesGroups.get(x.uid) === g));
              sepRow = `<tr class="gsep gmes ${R.vencido ? 'venc' : ''}"><td colspan="23"><b>${Interfaz.esc(Pedidos.mesNombre(g))}</b> <span class="gcount">${R.n}</span> <span class="small">${Interfaz.fmtN(R.kg)} kg de semielaborado · cumplimiento <b>${Interfaz.fmtN(R.pct, 0)}%</b> · <span class="${R.sin ? 'late' : ''}">${R.sin} sin programar</span> · ${R.prog} programados · ${R.ok} completos${R.tarde ? ` · <span class="late">${R.tarde} tarde</span>` : ''}${R.can ? ` · ${R.can} cancelados` : ''}</span></td></tr>`;
            }
          }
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
              return `<td class="calc ${f === 'desc_semi' ? 'desc' : ''}" title="${Interfaz.esc(v)}">${Interfaz.esc(v ?? '')}</td>`;
            if (t === 'calcn') return `<td class="calc num">${Interfaz.fmtN(v)}</td>`;
            if (t === 'date') return Interfaz.ed('p', p.uid, f, v, Interfaz.fmtDY(v), {t: 'date'});
            if (t === 'num') return Interfaz.ed('p', p.uid, f, v, Interfaz.fmtN(v), {t: 'num', cls: 'num'});
            return Interfaz.ed('p', p.uid, f, v, null, {cls: f === 'texto' ? 'desc' : ''});
          }).join('');
          const I = Pedidos.pedInfo(p),
            u = p.uid,
            ord = I.ords[0]?.o,
            openO = I.ords.find(x => !x.o.closed)?.o;
          let acts;
          if (p.estado === 'cancelado')
            acts = `<button class="act" data-preact="${u}" title="Quitar la cancelación del pedido">↺ Reactivar</button>`;
          else if (!I.ords.length)
            acts = `<button class="act" data-pvinc="${u}" title="Amarrar a una orden que ya está en el programa">⇄ Amarrar</button><button class="act prog" data-pop="1" data-pprog="${u}" title="Crear la orden en MOVIMIENTOS">▶ Programar</button><button class="act can" data-pcan="${u}" title="Marcar el pedido como cancelado">✕ Cancelar</button>`;
          else
            acts =
              `<button class="act" data-pop="1" data-pmod="${ord.uid}" title="Cambiar cantidad, entrega, OP o máquina">✎ Modificar</button>` +
              (openO
                ? `<button class="act cl" data-pclose="${openO.uid}" ${openO.kg_real > 0 ? '' : 'disabled'} title="${openO.kg_real > 0 ? 'Cerrar la orden con lo producido (adelanto / fin de pedido)' : 'Aún no tiene producción real'}">■ Cerrar</button>`
                : `<button class="act" data-preopen="${ord.uid}" title="Reabrir la orden">↺ Reabrir</button>`) +
              `<button class="act can" data-pcan="${u}" title="Cancelar el pedido: sin producción se retira; con producción se cierra">✕ Cancelar</button><button class="act lnk" data-ver="${ord.uid}" title="Ver la orden en MOVIMIENTOS">Ver →</button>`;
          const bar = I.ords.length
            ? `<span class="pbar ${I.closed ? 'closed' : I.pct >= 99.5 ? 'done' : I.pct > 0 ? 'run' : ''}" title="Real ${Interfaz.fmtN(I.real)} de ${Interfaz.fmtN(I.base)} kg"><span style="width:${Math.min(100, I.pct)}%"></span></span><b class="pp">${Interfaz.fmtN(I.pct, 0)}%</b><div class="tiny muted">${Interfaz.fmtN(I.real)} / ${Interfaz.fmtN(I.base)} kg${I.closed ? ' · cerrada' : ''}</div>`
            : '<span class="muted small">—</span>';
          return (
            sepRow +
            `<tr data-ped="${u}" class="${p.nuevo ? 'moved' : ''} ${p.estado === 'cancelado' ? 'cancel' : ''} ${groups ? 'g-' + groups.get(p.uid).g : ''}">
        <td class="stk0 acts"><div class="actbar">${acts}<button class="act del" data-pdel="${u}" title="Eliminar el pedido de la hoja">Eliminar</button></div></td>
        <td><span class="tag ${tagc[p.estado] || ''}">${Interfaz.esc(p.estado)}</span>${p.tarde ? ' <span class="tag late">tarde</span>' : ''}${p.nuevo ? ' <span class="tag info">nuevo</span>' : ''}</td>
        <td class="avance">${bar}</td>
        ${cells}<td class="vcell">${
          (p.vinculos || []).length
            ? `${[...new Set(p.vinculos.map(v => v.maq + (v.espera ? ' (espera)' : '')))].map(Interfaz.esc).join(' + ')} ${[...new Set(p.vinculos.map(v => v.tipo))].map(Pedidos.tipoTag).join(' ')}${p.cobertura < 0.95 ? ` <span class="tag warn" title="Las órdenes amarradas solo cubren parte del pedido">${Interfaz.fmtN(p.cobertura * 100, 0)}%</span>` : ''} <button class="act lnk" data-pvinc="${u}" title="Ver o cambiar a qué orden(es) está amarrado">Amarre…</button>`
            : p.maquina ? Interfaz.esc(p.maquina) : (p.maquinas_datos || []).length ? `<span class="muted" title="Máquinas permitidas en DATOS">${Interfaz.esc(p.maquinas_datos.join(' / '))}</span>` : '<span class="muted">—</span>'}</td><td>${Interfaz.fmtD(p.fin)}</td></tr>`
          );
        })
        .join('') || `<tr><td colspan="23" class="muted" style="padding:12px">Sin pedidos con ese filtro.</td></tr>`;
    // filtros rápidos: casos de máquina y estado, con cuántos pedidos hay en cada uno
    const base = ST.pedidos.filter(
      p => (!P.centro || p.centro === P.centro) && (!q || `${p.oc} ${p.material} ${p.texto} ${p.semi} ${p.centro} ${p.desc_semi}`.toLowerCase().includes(q))
    );
    const nG = g => base.filter(p => (!P.estado || (P.estado === '__tarde' ? p.tarde : p.estado === P.estado)) && maqGrp(p) === g).length;
    const ETQ = {PERFORADORA: 'PERFORADORA · Promea', 'INYECTORA 2': 'INYECTORA 2'};
    const casos = maqKeys.map(g => ({g, t: g.includes(' o ') ? `Combinadas · ${g}` : ETQ[g] || g, n: nG(g)}));
    const nE = e => base.filter(p => (!P.maq || (P.maq.startsWith('~') ? (p.maquinas_datos || []).includes(P.maq.slice(1)) || p.maquina === P.maq.slice(1) : maqGrp(p) === P.maq)) && (e === '__tarde' ? p.tarde : e ? p.estado === e : true)).length;
    const estados = [
      ['', 'Todos'],
      ['sin programar', 'Sin programar'],
      ['programado', 'Programados'],
      ['__tarde', 'Programados tarde'],
      ['en espera', 'En espera'],
      ['cancelado', 'Cancelados']
    ];
    const chipsHtml = `<div class="pfil">
      <div class="pfrow"><span class="pfl">Máquina</span><button class="pch ${!P.maq ? 'on' : ''}" data-pf="">Todas <b>${base.filter(p => !P.estado || (P.estado === '__tarde' ? p.tarde : p.estado === P.estado)).length}</b></button>${casos
        .map(c => {
          const mk = (ST.machines.find(m => m.name === c.g) || {}).key || '';
          return `<button class="pch ${P.maq === c.g ? 'on' : ''}" data-pf="${Interfaz.esc(c.g)}" data-mk="${mk}">${mk ? '<i class="mdot"></i>' : ''}${Interfaz.esc(c.t)} <b>${c.n}</b></button>`;
        })
        .join('')}<span class="pfsep"></span><span class="pfl" title="Incluye los pedidos que solo van en esa máquina y los combinados que también pueden ir en ella">Puede ir en</span>${ST.machines
        .map(m => `<button class="pch sm ${P.maq === '~' + m.name ? 'on' : ''}" data-pf="~${Interfaz.esc(m.name)}" data-mk="${m.key}"><i class="mdot"></i>${Interfaz.esc(m.name)}</button>`)
        .join('')}</div>
      <div class="pfrow"><span class="pfl">Mes de entrega</span><button class="pch ${!P.mes ? 'on' : ''}" data-pmes="">Todos <b>${base.length}</b></button>${[...new Set(base.map(Pedidos.mesDe))]
        .sort()
        .map(k => `<button class="pch ${P.mes === k ? 'on' : ''}" data-pmes="${k}">${Interfaz.esc(Pedidos.mesNombre(k))} <b>${base.filter(p => Pedidos.mesDe(p) === k).length}</b></button>`)
        .join('')}</div>
      <div class="pfrow"><span class="pfl">Estado</span>${estados.map(([e, t]) => `<button class="pch ${P.estado === e ? 'on' : ''}" data-pe="${e}">${t} <b>${nE(e)}</b></button>`).join('')}</div></div>`;
    Interfaz.$('#sheet').innerHTML =
      `<div class="ptop">${sumHtml}${maqHtml}</div>` +
      chipsHtml +
      Pedidos.controlMesHtml(base) +
      `<div class="block"><div class="blockhead"><h3>Detalle de pedidos</h3><span class="meta">${rows.length} de ${ST.pedidos.length} pedidos${P.maq ? ` · máquina: <b>${Interfaz.esc(P.maq.replace(/^~/, 'puede ir en '))}</b> <a href="#" id="pMqX">quitar filtro</a>` : ''}</span></div>
      <div class="scroller" data-id="ped"><table class="xl ped">${head}<tbody>${body}</tbody></table></div>
      <div class="hint">Clic en una celda para editar · <kbd>Enter</kbd> baja · <kbd>Tab</kbd> avanza · amarre con el programa: por OC, luego por referencia, luego por semielaborado (o a mano con «Amarre…»).</div></div>`;
    Interfaz.$$('[data-ver]').forEach(b => (b.onclick = () => Pedidos.gotoOrder(b.dataset.ver)));
    Interfaz.$$('[data-pvinc]').forEach(b => (b.onclick = () => Pedidos.vincModal(b.dataset.pvinc)));
    if (Interfaz.$('#pMqX'))
      Interfaz.$('#pMqX').onclick = e => {
        e.preventDefault();
        P.maq = '';
        Interfaz.render();
      };
    Interfaz.$$('[data-pf]').forEach(
      b =>
        (b.onclick = () => {
          P.maq = b.dataset.pf;
          Interfaz.render();
        })
    );
    Interfaz.$$('[data-pmes]').forEach(
      b =>
        (b.onclick = () => {
          P.mes = P.mes === b.dataset.pmes ? '' : b.dataset.pmes;
          Interfaz.render();
        })
    );
    Interfaz.$$('[data-pe]').forEach(
      b =>
        (b.onclick = () => {
          P.estado = b.dataset.pe;
          Interfaz.render();
        })
    );
    Interfaz.$$('[data-pmq]').forEach(
      b =>
        (b.onclick = () => {
          P.maq = P.maq === b.dataset.pmq ? '' : b.dataset.pmq;
          Interfaz.render();
        })
    );
    Interfaz.$$('[data-pdel]').forEach(
      b =>
        (b.onclick = () => {
          const p = ST.pedidos.find(x => x.uid === b.dataset.pdel);
          if (confirm(`¿Eliminar el pedido OC ${p.oc} (${p.material}) de la hoja?`))
            Interfaz.op({op: 'ped_delete', uid: p.uid});
        })
    );
    Interfaz.$$('[data-pcan]').forEach(
      b =>
        (b.onclick = () => {
          const p = ST.pedidos.find(x => x.uid === b.dataset.pcan);
          if (
            confirm(
              `¿Cancelar el pedido OC ${p.oc} (${p.material})?\nSus órdenes sin producción se retiran del programa y las que ya tienen producción se cierran con lo real.`
            )
          )
            Interfaz.op({op: 'ped_cancel', uid: p.uid});
        })
    );
    Interfaz.$$('[data-preact]').forEach(
      b => (b.onclick = () => Interfaz.op({op: 'ped_edit', uid: b.dataset.preact, field: 'ajuste', value: ''}))
    );
    Interfaz.$$('[data-pclose]').forEach(
      b =>
        (b.onclick = () => {
          const f = Interfaz.findOrder(b.dataset.pclose);
          if (
            confirm(
              `¿Cerrar la orden ${f.o.ref}?\nProgramado: ${Interfaz.fmtN(f.o.kg)} kg · Real: ${Interfaz.fmtN(f.o.kg_real)} kg\nLa cantidad programada pasa a ${Interfaz.fmtN(f.o.kg_real)} kg y las órdenes siguientes se recalculan.`
            )
          )
            Interfaz.op({op: 'close', uid: f.o.uid});
        })
    );
    Interfaz.$$('[data-preopen]').forEach(b => (b.onclick = () => Interfaz.op({op: 'reopen', uid: b.dataset.preopen})));
    Interfaz.$$('[data-pmod]').forEach(b => (b.onclick = () => Pedidos.modifyPop(b, b.dataset.pmod)));
    Interfaz.$$('[data-pprog]').forEach(
      b =>
        (b.onclick = () => {
          const p = ST.pedidos.find(x => x.uid === b.dataset.pprog);
          const direct = ST.machines.some(m => m.refs.includes(String(p.material)));
          const ref = direct ? p.material : (p.semi ?? p.material);
          const ms = Interfaz.machinesFor(ref);
          Interfaz.programPop(b, {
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
  static modifyPop(anchor, uid) {
    const f = Interfaz.findOrder(uid);
    if (!f) return;
    const o = f.o,
      p = Interfaz.$('#pop'),
      r = anchor.getBoundingClientRect();
    p.innerHTML = `<h4>Modificar orden ${Interfaz.esc(o.ref)} · ${Interfaz.esc(f.m.name)}</h4><div class="f">
      <label>Máquina</label><select id="md_m">${ST.machines.map(m => `<option value="${m.key}" ${m.key === f.m.key ? 'selected' : ''}>${Interfaz.esc(m.name)}${m.refs.includes(String(o.ref)) ? '' : ' (sin velocidad)'}</option>`).join('')}</select>
      <label>Kg programados</label><input id="md_kg" value="${o.kg ?? ''}">
      <label>Fecha entrega</label><input id="md_ent" type="date" value="${Interfaz.isoDay(o.fecha_entrega)}">
      <label>OP (orden SAP)</label><input id="md_op" value="${Interfaz.esc(o.op_sap ?? '')}">
      <label>Producción real</label><span>${Interfaz.fmtN(o.kg_real)} kg (${o.avance == null ? '—' : Interfaz.fmtN(o.avance * 100, 0) + '%'})</span>
    </div><div class="btns">${o.closed ? `<button id="md_re">Reabrir</button>` : o.kg_real > 0 ? `<button id="md_cl">Cerrar con lo real</button>` : ''}<button id="md_x">Cancelar</button><button class="primary" id="md_ok">Guardar</button></div>`;
    p.style.left = Math.min(r.left - 200, innerWidth - 360) + 'px';
    p.style.top = Math.min(r.bottom + 4, innerHeight - 300) + 'px';
    p.hidden = false;
    Interfaz.$('#md_x').onclick = () => (p.hidden = true);
    if (Interfaz.$('#md_cl'))
      Interfaz.$('#md_cl').onclick = () => {
        p.hidden = true;
        Interfaz.op({op: 'close', uid});
      };
    if (Interfaz.$('#md_re'))
      Interfaz.$('#md_re').onclick = () => {
        p.hidden = true;
        Interfaz.op({op: 'reopen', uid});
      };
    Interfaz.$('#md_ok').onclick = () => {
      p.hidden = true;
      V.flash = uid;
      Interfaz.op({
        op: 'order_update',
        uid,
        machine: Interfaz.$('#md_m').value,
        kg: Interfaz.$('#md_kg').value,
        fecha_entrega: Interfaz.$('#md_ent').value,
        op_sap: Interfaz.$('#md_op').value
      });
    };
  }

  /** Va a la orden en Movimientos. */
  static gotoOrder(uid) {
    V.tab = 'mov';
    V.sel = uid;
    V.flash = uid;
    Interfaz.render();
    const tr = Interfaz.$(`tr[data-uid="${uid}"]`);
    if (tr) tr.scrollIntoView({block: 'center', behavior: 'smooth'});
  }
}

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

// importar pedidos desde el libro de pedidos de la planta
Interfaz.$('#pedFileInput').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const fd = new FormData();
  fd.append('file', f);
  Interfaz.busy('Leyendo el libro de pedidos…');
  try {
    const r = await Interfaz.api('/api/pedidos/sheets', fd);
    const sheets = r.sheets.slice().reverse();
    Interfaz.modal(`<h3>Importar pedidos</h3><p class="muted">${Interfaz.esc(r.file)} · elige la hoja del envío (las más recientes primero).</p>
      <div style="display:flex;gap:8px;align-items:center"><select id="impS" style="min-width:300px">${sheets.map(s => `<option>${Interfaz.esc(s)}</option>`).join('')}</select><button id="impLoad" class="primary">Ver pedidos</button></div>
      <div id="impPrev" style="margin-top:10px"></div>
      <div class="modalbtns"><button data-close>Cancelar</button><button class="accent" id="impOk" disabled>Agregar a PEDIDOS CLIENTES</button></div>`);
    let rows = [];
    Interfaz.$('#impLoad').onclick = async () => {
      Interfaz.busy('Leyendo la hoja…');
      try {
        rows = (await Interfaz.api('/api/pedidos/preview', {token: r.token, sheet: Interfaz.$('#impS').value})).rows;
        Interfaz.$('#impPrev').innerHTML =
          `<div class="scroller" style="max-height:52vh"><table class="xl"><thead><tr class="only"><th><input type="checkbox" id="impAll" checked></th><th>Centro</th><th>OC</th><th>Pos.</th><th>Material</th><th>Texto breve</th><th>Entrega</th><th class="num">Cantidad</th><th>Comentario</th><th></th></tr></thead><tbody>${rows.map((x, i) => `<tr><td><input type="checkbox" data-i="${i}" ${x.duplicado ? '' : 'checked'}></td><td>${Interfaz.esc(x.centro)}</td><td>${Interfaz.esc(x.oc)}</td><td>${Interfaz.esc(x.posicion)}</td><td>${Interfaz.esc(x.material)}</td><td class="desc">${Interfaz.esc(x.texto)}</td><td>${Interfaz.fmtDY(x.entrega)}</td><td class="num">${Interfaz.fmtN(x.cantidad)}</td><td class="small">${Interfaz.esc(x.ajuste)}</td><td>${x.duplicado ? '<span class="tag warn">ya existe</span>' : ''} ${x.en_maestro ? '' : '<span class="tag late">no está en DATOS</span>'}</td></tr>`).join('')}</tbody></table></div>`;
        Interfaz.$('#impOk').disabled = !rows.length;
        Interfaz.$('#impAll').onchange = ev =>
          Interfaz.$$('#impPrev tbody input').forEach(c => (c.checked = ev.target.checked));
      } catch (err) {
        Interfaz.toast(err.message, true);
      } finally {
        Interfaz.busy(null);
      }
    };
    Interfaz.$('#impOk').onclick = () => {
      const sel = Interfaz.$$('#impPrev tbody input:checked').map(c => {
        const x = {...rows[+c.dataset.i]};
        delete x.duplicado;
        delete x.en_maestro;
        return x;
      });
      if (!sel.length) return Interfaz.toast('No hay pedidos seleccionados', true);
      Interfaz.closeModal();
      V.ped.estado = '';
      V.ped.q = '';
      Interfaz.op({op: 'ped_import', rows: sel, sheet: Interfaz.$('#impS')?.value || ''}).then(() =>
        Interfaz.toast(`${sel.length} pedidos agregados`)
      );
    };
    Interfaz.$('#impLoad').click();
  } catch (err) {
    Interfaz.toast(err.message, true);
  } finally {
    Interfaz.busy(null);
  }
};
