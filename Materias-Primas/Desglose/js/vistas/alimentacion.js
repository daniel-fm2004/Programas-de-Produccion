/**
 * js/vistas/alimentacion.js
 *
 * Clase Alimentacion: hoja de alimentación.
 */
'use strict';

class Alimentacion {
  /** Hoja Alimentación (dos vistas: alimentar el GANTT desde la ZP11N2, o plan del mes por referencia). */
  static renderFeed() {
    const F = V.feed;
    if (F.view === null) F.view = 'sap';
    if (F.view === 'sap') return Alimentacion.renderFeedSap();
    Interfaz.$('#toolbar').innerHTML = `${Interfaz.machChips()}<span class="sep"></span>
      <label><input type="checkbox" id="fOnly" ${F.only ? 'checked' : ''}> Solo referencias con demanda o programa</label>
      <input id="fQ" placeholder="Buscar referencia o descripción…" value="${Interfaz.esc(F.q)}" size="28">
      <button id="fExpand" class="small">Expandir todo</button><button id="fCollapse" class="small">Contraer todo</button>
      <span class="sep"></span>${Alimentacion.feedSwitch()}
      <span class="grow"></span><span class="muted small">Referencia madre = semielaborado SE (rollo) · hijas = referencias PT que salen de ella. «Plan del mes» se guarda en la app.</span>`;
    Interfaz.bindChips();
    Alimentacion.bindFeedSwitch();
    Interfaz.$('#fOnly').onchange = e => {
      F.only = e.target.checked;
      Interfaz.render();
    };
    Interfaz.$('#fQ').oninput = e => {
      F.q = e.target.value;
      clearTimeout(F.t);
      F.t = setTimeout(() => {
        Interfaz.render();
        const i = Interfaz.$('#fQ');
        i.focus();
        i.setSelectionRange(i.value.length, i.value.length);
      }, 250);
    };
    Interfaz.$('#fExpand').onclick = () => {
      ST.feed.forEach(m => m.groups.forEach(g => (F.open[m.key + g.semi] = true)));
      Interfaz.render();
    };
    Interfaz.$('#fCollapse').onclick = () => {
      ST.feed.forEach(m => m.groups.forEach(g => (F.open[m.key + g.semi] = false)));
      Interfaz.render();
    };
    const q = F.q.trim().toLowerCase();
    const match = (r, d) => !q || `${r} ${d}`.toLowerCase().includes(q);
    let html = '';
    for (const fm of ST.feed.filter(x => V.mach === 'all' || x.key === V.mach)) {
      const groups = fm.groups.filter(
        g => (!F.only || g.activo) && (match(g.semi, g.desc) || g.children.some(c => match(c.ref, c.desc)))
      );
      let body = '';
      for (const g of groups) {
        const k = fm.key + g.semi;
        const open = F.open[k] ?? (g.activo && (g.prog || g.need_mes));
        const base = g.plan ?? g.need_mes;
        const pct = base ? (g.prog / base) * 100 : 0;
        const sm = g.excel || {};
        const macroProg = g.children.find(c => c.ref === g.semi && c.programable);
        body += `<tr class="macro ${g.activo ? '' : 'inactive'}">
          <td class="tw" data-tw="${Interfaz.esc(k)}">${open ? '▾' : '▸'}</td>
          <td><span class="swatch" style="background:${Interfaz.colorFor(g.semi)}"></span>${Interfaz.esc(g.semi)}</td><td class="wrap">${Interfaz.esc(g.desc)}</td>
          <td class="muted small">${g.children.length} hijas</td>
          <td class="num">${Interfaz.fmtN(g.need_mes)}</td><td class="num dim">${Interfaz.fmtN(g.need_tot)}</td>
          <td class="num dim">${Interfaz.fmtN(sm.iop)}</td><td class="num dim">${Interfaz.fmtN(sm.ss)}</td><td class="num dim">${Interfaz.fmtN(sm.a_programar)}</td>
          ${Interfaz.ed('f', g.semi, 'plan', g.plan, g.plan != null ? Interfaz.fmtN(g.plan) : '', {cls: 'num', t: 'num', title: 'Plan del mes para la familia (kg)'})}
          <td class="num"><b>${Interfaz.fmtN(g.prog)}</b></td><td class="num dim">${Interfaz.fmtN(g.espera)}</td>
          <td class="num"><span class="tag ${g.saldo > 1 ? 'warn' : 'ok'}">${Interfaz.fmtN(g.saldo)}</span></td>
          <td><span class="meter"><span class="${pct > 100 ? 'over' : ''}" style="width:${Math.min(100, pct)}%"></span></span>${base ? Interfaz.fmtN(pct, 0) + '%' : ''}</td>
          <td>${macroProg ? `<button class="small primary" data-pop="1" data-prog="${Interfaz.esc(g.semi)}" data-fm="${fm.key}">+ Programar</button>` : ''}</td></tr>`;
        if (!open) continue;
        for (const c of g.children) {
          if (c.ref === g.semi && c.programable) continue;
          if (F.only && !(c.need_tot || c.prog || c.plan || c.espera)) continue;
          const cb = c.plan ?? c.need_mes;
          const cp = cb ? (c.prog / cb) * 100 : 0;
          body += `<tr class="child ${c.programable ? '' : 'np'}">
            <td></td><td class="ref">${Interfaz.esc(c.ref)}</td><td class="wrap">${Interfaz.esc(c.desc)}${c.programable ? '' : ' <span class="tag info" title="Se produce a partir del rollo (impresión / otra línea)">vía rollo</span>'}</td>
            <td class="small">${Interfaz.esc(c.centros.join(', '))}</td>
            <td class="num">${Interfaz.fmtN(c.need_mes)}</td><td class="num dim">${Interfaz.fmtN(c.need_tot)}</td>
            <td></td><td></td><td></td>
            ${c.programable ? Interfaz.ed('f', c.ref, 'plan', c.plan, c.plan != null ? Interfaz.fmtN(c.plan) : '', {cls: 'num', t: 'num', title: 'Plan del mes para esta referencia (kg)'}) : '<td></td>'}
            <td class="num">${Interfaz.fmtN(c.prog)}</td><td class="num dim">${Interfaz.fmtN(c.espera)}</td>
            <td class="num">${c.programable ? `<span class="tag ${c.saldo > 1 ? 'warn' : 'ok'}">${Interfaz.fmtN(c.saldo)}</span>` : ''}</td>
            <td>${c.programable && cb ? `<span class="meter"><span class="${cp > 100 ? 'over' : ''}" style="width:${Math.min(100, cp)}%"></span></span>${Interfaz.fmtN(cp, 0)}%` : ''}</td>
            <td>${c.programable ? `<button class="small" data-pop="1" data-prog="${Interfaz.esc(c.ref)}" data-fm="${fm.key}" data-sug="${Math.max(0, c.saldo)}">+ Programar</button>` : ''}</td></tr>`;
        }
      }
      if (!groups.length)
        body = `<tr><td colspan="15" class="muted" style="padding:12px">Sin referencias para mostrar.</td></tr>`;
      html += `<div class="block mblock" data-mk="${fm.key}"><div class="blockhead"><h3>${Interfaz.esc(fm.name)}</h3><span class="meta">${groups.length} referencias macro</span></div>
        <div class="scroller" data-id="f-${fm.key}"><table class="xl"><thead>
        <tr class="bands"><th colspan="4" class="band1">REFERENCIA</th><th colspan="2" class="band3">NECESIDAD PEDIDOS (KG)</th><th colspan="3" class="band2">HOJA PEDIDOS (EXCEL)</th><th colspan="6" class="band4">PROGRAMA</th></tr>
        <tr class="cols"><th></th><th>Ref. madre (SE) / hija (PT)</th><th>Descripción</th><th>Centros</th><th class="num">Mes</th><th class="num">Total</th><th class="num">IOP3</th><th class="num">SS</th><th class="num">A programar</th><th class="num">Plan del mes</th><th class="num">Programado</th><th class="num">En espera</th><th class="num">Saldo</th><th>Avance</th><th></th></tr>
        </thead><tbody>${body}</tbody></table></div></div>`;
    }
    Interfaz.$('#sheet').innerHTML = html;
    Interfaz.$$('[data-tw]').forEach(
      t =>
        (t.onclick = () => {
          const k = t.dataset.tw;
          F.open[k] = !(F.open[k] ?? t.textContent === '▾');
          Interfaz.render();
        })
    );
    Interfaz.$$('[data-prog]').forEach(
      b =>
        (b.onclick = () => {
          const ref = b.dataset.prog;
          const fm = ST.feed.find(x => x.key === b.dataset.fm);
          Interfaz.programPop(b, {
            title: `Programar ${ref} · ${ST.master[ref] || ''}`,
            ref,
            kg: +b.dataset.sug || '',
            machine: fm.key,
            machines: Interfaz.machinesFor(ref)
          });
        })
    );
  }

  /** Selector entre las dos vistas. */
  static feedSwitch() {
    return `<div class="chips"><button data-fv="sap" class="${V.feed.view === 'sap' ? 'on' : ''}">Alimentar GANTT (producción)</button><button data-fv="ref" class="${V.feed.view === 'ref' ? 'on' : ''}">Necesidad por referencia (plan)</button></div>`;
  }

  /** Conecta el selector. */
  static bindFeedSwitch() {
    Interfaz.$$('[data-fv]').forEach(
      b =>
        (b.onclick = () => {
          V.feed.view = b.dataset.fv;
          Interfaz.render();
        })
    );
  }

  /** Etiqueta del estado de la OP en SAP. */
  static estTag(e, t) {
    return `<span class="tag ${e.startsWith('CTEC') ? '' : e.startsWith('LIB') ? 'ok' : 'info'}" title="${Interfaz.esc(t)}">${Interfaz.esc(e)}</span>`;
  }

  /** Vista "Alimentar GANTT": órdenes SAP por máquina con su reparto a las hijas. */
  static renderFeedSap() {
    const F = V.feed,
      z = ST.zp,
      info = !!(z && z.modo === 'info'),
      FU = info ? 'planta' : 'SAP',
      FN = info ? 'Archivo de producción' : 'ZP11N2';
    // conteos para los filtros
    let nNuevo = 0,
      kNuevo = 0,
      nPend = 0,
      nAll = 0;
    if (z)
      for (const m of Interfaz.machinesShown())
        for (const r of z.byMach[m.key] || []) {
          nAll++;
          if (r.nuevo_disp > 0.5) {
            nNuevo++;
            kNuevo += r.nuevo_disp;
          }
          if (Math.abs(r.libre) > 0.5 && r.producido > 0) nPend++;
        }
    if (F.filt === undefined || (F.filt === 'nuevo' && !nNuevo && !F.filtUser)) F.filt = nNuevo ? 'nuevo' : 'todas';
    if (F.pend) {
      F.filt = 'pend';
      F.pend = false;
    }
    Interfaz.$('#toolbar').innerHTML =
      `${Interfaz.machChips()}<span class="sep"></span>${Alimentacion.feedSwitch()}<span class="grow"></span>
      <div class="chips ffilt"><button data-ff="nuevo" class="${F.filt === 'nuevo' ? 'on' : ''}">Con producción nueva <b>${nNuevo}</b></button><button data-ff="pend" class="${F.filt === 'pend' ? 'on' : ''}">Por asignar <b>${nPend}</b></button><button data-ff="todas" class="${F.filt === 'todas' ? 'on' : ''}">Todas <b>${nAll}</b></button></div>`;
    Interfaz.bindChips();
    setTimeout(Alimentacion.bindFeedSwitch);
    Interfaz.$$('[data-ff]').forEach(
      b =>
        (b.onclick = () => {
          F.filt = b.dataset.ff;
          F.filtUser = true;
          Interfaz.render();
        })
    );
    if (!z) {
      Interfaz.$('#sheet').innerHTML =
        `<div class="block"><div class="blockhead"><h3>Alimentación del GANTT</h3></div><div style="padding:24px" class="muted">
        Carga el <b>archivo de producción de la planta</b> (INFO PRODUCCIÓN del mes). Aquí aparecerá cada <b>referencia madre</b> (semielaborado) con lo que se produjo en cada máquina,
        y debajo sus <b>referencias hijas</b> del programa para que repartas esa producción. Lo que asignes queda en la fila de producción real del GANTT.
        <div style="margin-top:12px"><button class="primary" id="zpLoad2">Cargar producción…</button> <span class="small">(también desde la barra lateral → Fuentes de datos)</span></div></div></div>`;
      Interfaz.$('#zpLoad2').onclick = () => Interfaz.$('#zpFileInput').click();
      Alimentacion.bindFeedSwitch();
      return;
    }
    const upds = Object.entries(z.upd || {}).filter(([k]) => Interfaz.machinesShown().some(m => m.key === k));
    const updTxt =
      [...new Set(upds.map(([, d]) => d))].length === 1
        ? upds[0] && upds[0][1]
          ? Interfaz.fmtD(upds[0][1], false)
          : '—'
        : upds
            .map(([k, d]) => `${Interfaz.esc(Interfaz.mach(k).name)}: ${d ? Interfaz.fmtD(d, false) : '—'}`)
            .join(' · ');
    const E = (ST.cumpl && ST.cumpl.esperada) || [],
      ET = ST.cumpl && ST.cumpl.esperada_total;
    const pc = x => (x == null ? '—' : Interfaz.fmtN(x * 100, 1) + '%');
    let html = `<div class="updbar">
      <div class="ub1"><div class="lbl">GANTT con producción real hasta</div><b>${updTxt}</b><div class="small muted">${FN} ${info ? 'hasta el' : 'del'} ${Interfaz.fmtD(z.fecha, false) || '—'} (${Interfaz.fmtD(z.dias[0], false)} → ${Interfaz.fmtD(z.dias[1], false)})</div></div>
      <div class="ub2 ${kNuevo > 0.5 ? 'on' : ''}"><div class="lbl">Nuevo en ${FU} desde entonces</div><b>${Interfaz.fmtN(kNuevo)}</b><div class="small">${nNuevo} madres con producción nueva sin asignar</div></div>
      <div class="ub3">${kNuevo > 0.5 ? `<button class="primary big" id="fsAll" title="Reparte lo nuevo de cada madre a sus hijas: primero la hija en curso (orden de secuencia) hasta completar lo programado">Alimentar todo lo nuevo</button><div class="small muted">Sugerencia por secuencia · se puede deshacer</div>` : `<div class="okmsg">✓ Todo lo nuevo de ${FU === 'SAP' ? 'SAP' : 'la planta'} ya está en el GANTT</div>`}</div>
      <div class="ub4"><div class="lbl">Cumplimiento al corte ${ST.cumpl ? Interfaz.fmtD(ST.cumpl.cutoff, false) : ''}</div>
        <div class="lv">${E.map(e => `<span class="lvc" data-mk="${e.key}" title="${Interfaz.esc(e.name)}: Pn real ${Interfaz.fmtN(e.real)} / Pn esperada ${Interfaz.fmtN(e.pn_esperada)}">${Interfaz.esc(Interfaz.mach(e.key)?.name || e.name)} <b>${pc(e.cumpl)}</b></span>`).join('')}
        <span class="lvc tot" data-mk="TOTAL">TOTAL <b>${pc(ET && ET.cumpl)}</b></span></div></div>
    </div>
    <details class="feedhelp"><summary><b>¿Cómo funciona?</b></summary>
      ${info ? 'Cada bloque es una <b>referencia madre</b> (semielaborado) con lo que la planta produjo en esa máquina según el archivo de producción y, debajo, sus <b>hijas</b> (pedidos) del programa, en orden de secuencia. La propuesta automática llena primero la hija en curso hasta lo programado. <b>Lo que sobra (cortes de recuperación u otra referencia) no se reparte solo</b>: queda en «Por asignar» para que lo asignes tú a mano.' : 'Cada bloque es una <b>referencia madre</b> (orden SE de SAP) con lo producido según la ZP11N2 y, debajo, sus <b>hijas</b> del programa.'}
      <b>Nuevo</b> = lo que SAP reporta en los días posteriores a la última producción registrada en el GANTT. Con <b>Alimentar todo lo nuevo</b> se reparte solo (primero la hija que va en curso, hasta lo programado);
      o toca el chip <b>+ sugerido</b> de una hija, o escribe la cantidad y <kbd>Enter</kbd> (salta a la siguiente hija). Todo cae de inmediato en la fila de producción real del GANTT y el cumplimiento se recalcula.
      Al cargar la ZP no se cambia lo que ya estaba en el GANTT.</details>`;
    for (const m of Interfaz.machinesShown()) {
      let rows = z.byMach[m.key] || [];
      if (F.filt === 'nuevo') rows = rows.filter(r => r.nuevo_disp > 0.5);
      else if (F.filt === 'pend') rows = rows.filter(r => Math.abs(r.libre) > 0.5 && r.producido > 0);
      let cards = '';
      for (const r of rows) {
        const hijas = r.children,
          pos = r.posibles || [];
        const pend = r.producido - r.asignado,
          pctA = r.producido ? Math.min(100, (r.asignado / r.producido) * 100) : 0;
        const pendCls = Math.abs(pend) <= 0.5 ? 'ok' : pend > 0 ? 'warn' : 'late';
        const hrow = (c, linked) => {
          const v = linked ? c.asignado : 0;
          const dias =
            linked && c.dias && c.dias.length
              ? c.dias.map(([d, k]) => `${Interfaz.fmtD(d, false)}: ${Interfaz.fmtN(k)}`).join(' · ')
              : '';
          return `<tr class="${linked ? '' : 'posible'}">
            <td class="ref"><span class="swatch" style="background:${Interfaz.colorFor(r.material)}"></span><b>${Interfaz.esc(c.ref)}</b><div class="muted small">${Interfaz.esc(c.desc || '')}</div></td>
            <td class="small">${c.lst === 'active' ? '#' + c.pos + ' en secuencia' : 'en espera'}${c.oc ? `<br>OC ${Interfaz.esc(c.oc)}` : ''}${c.entrega ? `<br><span class="muted">entrega ${Interfaz.fmtD(c.entrega, false)}</span>` : ''}</td>
            <td class="num">${Interfaz.fmtN(c.kg)}</td>
            <td class="asg"><input class="ainp" data-sap="${Interfaz.esc(r.op)}" data-uid="${c.uid}" value="${v ? Math.round(v) : ''}" placeholder="0" inputmode="decimal">
              ${r.sug && r.sug[c.uid] ? `<button class="sugchip" data-sug="${c.uid}" data-sap="${Interfaz.esc(r.op)}" data-v="${Math.round(v + r.sug[c.uid])}" title="Asignarle lo nuevo sugerido">+${Interfaz.fmtN(r.sug[c.uid])}</button>` : ''}
              ${pend > 0.5 && !(r.nuevo_disp > 0.5) ? `<button class="restbtn" data-rest="${c.uid}" data-sap="${Interfaz.esc(r.op)}" data-v="${Math.round(v + pend)}" title="Asignarle todo lo que queda por asignar">+ resto (${Interfaz.fmtN(pend)})</button>` : ''}</td>
            <td class="num">${c.kg ? `<span class="pbar ${linked && v >= c.kg * 0.995 ? 'done' : v > 0 ? 'run' : ''}"><span style="width:${Math.min(100, (v / c.kg) * 100)}%"></span></span><b class="pp">${Interfaz.fmtN((v / c.kg) * 100, 0)}%</b>` : ''}</td>
            <td class="small">${linked ? (dias ? `<span title="${Interfaz.esc(dias)}">en GANTT: ${Interfaz.esc(dias.length > 60 ? dias.slice(0, 60) + '…' : dias)}</span>` : '<span class="muted">sin producción en el GANTT</span>') : `<span class="tag info">${c.op_sap ? 'OP ' + Interfaz.esc(c.op_sap) + ' no está en SAP' : 'sin OP'}</span> al asignarle se le escribe la OP ${Interfaz.esc(r.op)}`}</td>
            <td><button class="small" data-gg="${c.uid}" title="Ver la orden en el GANTT">GANTT</button></td></tr>`;
        };
        const wrongTxt = r.wrong
          .map(
            w =>
              `<div class="small warnline"><span class="tag warn">OP mal asignada</span> ${Interfaz.esc(w.ref)} (${Interfaz.esc(w.maquina)}) tiene la OP ${Interfaz.esc(r.op)} pero sale del semielaborado ${Interfaz.esc(w.se)}. No recibe producción de esta madre. <button class="small" data-pop="1" data-fmod="${w.uid}">Corregir su OP…</button></div>`
          )
          .join('');
        cards += `<div class="madre">
          <div class="mh">
            <div class="mt"><span class="swatch big" style="background:${Interfaz.colorFor(r.material)}"></span>
              <div><div class="lbl">Referencia madre (SE)</div><b class="mref">${Interfaz.esc(r.material)}</b> <span class="muted">${Interfaz.esc(r.desc || '')}</span>
              <div class="small muted">${r.same ? '<span class="tag ok" title="La orden SE es la misma referencia del programa: el rollo se conserva completo y recibe todo lo producido">madre = hija · sin corte</span> ' : ''}${info ? `${r.dias_prod ? r.dias_prod + ' días con producción' : ''}` : `OP <b>${Interfaz.esc(r.op)}</b> · ${Alimentacion.estTag(r.estado, r.estado_txt)} · total orden ${Interfaz.fmtN(r.total)} · faltante ${Interfaz.fmtN(r.faltante)}`}</div></div></div>
            <div class="mk"><div class="lbl">Producido ${FU}</div><b>${Interfaz.fmtN(r.producido)}</b></div>
            <div class="mk nuevo ${r.nuevo_disp > 0.5 ? 'on' : ''}" title="${Interfaz.esc(r.nuevo_dias.map(([d, k]) => Interfaz.fmtD(d, false) + ': ' + Interfaz.fmtN(k)).join(' · ') || 'Sin producción nueva')}"><div class="lbl">Nuevo ${r.upd ? 'desde ' + Interfaz.fmtD(r.upd, false) : ''}</div><b>${Interfaz.fmtN(r.nuevo_disp)}</b>${r.nuevo > 0.5 ? `<div class="small">${r.nuevo_dias.map(([d]) => Interfaz.fmtD(d, false)).join(', ')}</div>` : ''}</div>
            <div class="mk"><div class="lbl">Asignado a hijas</div><b>${Interfaz.fmtN(r.asignado)}</b><span class="pbar ${pctA >= 99.5 ? 'done' : 'run'}"><span style="width:${pctA}%"></span></span></div>
            <div class="mk ${pendCls}"><div class="lbl">${info ? 'Por asignar · recuperación' : 'Por asignar'}</div><b>${Interfaz.fmtN(pend)}</b>${pend < -0.5 ? '<div class="small">asignaste más de lo producido</div>' : info && pend > 0.5 ? '<div class="small">asígnalo a mano</div>' : ''}</div>
            <div class="ma">${r.nuevo_disp > 0.5 && Object.keys(r.sug || {}).length ? `<button class="small primary" data-nv="${Interfaz.esc(r.op)}" title="Reparte lo nuevo a las hijas según la secuencia">Asignar lo nuevo</button>` : ''}
              ${hijas.length > 1 && r.producido > 0 ? `<button class="small" data-fifo="${Interfaz.esc(r.op)}" title="Llena las hijas en el orden de la secuencia hasta lo programado de cada una">Repartir según secuencia</button>` : ''}
              ${r.same && Math.abs(pend) > 0.5 ? `<button class="small" data-same="${Interfaz.esc(r.op)}" title="Asignar todo lo producido a la misma referencia">Asignar total (madre = hija)</button>` : ''}
              ${!hijas.length && r.sameCand ? `<button class="small primary" data-same="${Interfaz.esc(r.op)}" title="${r.sameCand.kind === 'op_errada' ? `La orden ${Interfaz.esc(r.sameCand.ref)} tiene la OP ${Interfaz.esc(r.sameCand.prev)}, que es de otro semielaborado: se corrige a ${Interfaz.esc(r.op)}` : `Se le escribe la OP ${Interfaz.esc(r.op)} a la orden ${Interfaz.esc(r.sameCand.ref)}`}">Es la misma referencia → asignar total</button>` : ''}
              ${hijas.length + pos.length === 0 && !r.sameCand ? `${r.producido > 0 ? `<button class="small primary" data-self="${Interfaz.esc(r.op)}" title="La SE se produjo completa (sin corte): se agrega al programa como su propia hija, con esta OP y lo producido">Madre = hija → agregar al programa</button>` : ''}<button class="small ${r.producido > 0 ? '' : 'primary'}" data-pop="1" data-newop="${Interfaz.esc(r.op)}" data-mk="${m.key}">+ Programar hija cortada</button>` : ''}</div>
          </div>
          ${
            hijas.length + pos.length
              ? `<table class="xl hijas"><thead><tr class="only"><th>Referencia hija</th><th>Programa</th><th class="num">Programado</th><th>Asignar de la madre</th><th class="num">Avance</th><th>Producción real en el GANTT</th><th></th></tr></thead>
            <tbody>${hijas.map(c => hrow(c, true)).join('')}${pos.map(c => hrow(c, false)).join('')}</tbody></table>`
              : `<div class="small selfnote">Esta referencia madre no tiene hijas en el programa de ${Interfaz.esc(m.name)}. ${r.producido > 0 ? `Si el rollo se produjo completo (sin corte), la madre es también su hija: con <b>«Madre = hija → agregar al programa»</b> se crea la orden ${Interfaz.esc(r.material)}${info ? '' : ` con la OP ${Interfaz.esc(r.op)}`} y sus ${Interfaz.fmtN(r.producido)} producidos quedan en el GANTT. Si se cortó, usa «+ Programar hija cortada».` : info ? 'Usa «+ Programar hija cortada» para crear la orden.' : 'Usa «+ Programar hija cortada» para crear la orden con esta OP.'}</div>`
          }
          ${wrongTxt}</div>`;
      }
      if (!rows.length)
        cards = `<div class="muted" style="padding:12px">${F.filt === 'nuevo' ? '✓ Sin producción nueva por asignar en esta máquina.' : F.filt === 'pend' ? 'Nada por asignar en esta máquina.' : info ? 'El archivo de producción no trae producción de esta máquina.' : 'La ZP11N2 no trae órdenes para esta máquina.'}</div>`;
      html += `<div class="block mblock" data-mk="${m.key}"><div class="blockhead"><h3>${Interfaz.esc(m.name)}</h3><span class="meta">${rows.length} referencias madre · ${FN} ${Interfaz.fmtD(z.fecha, false) || Interfaz.esc(z.file)}</span></div><div class="madres">${cards}</div></div>`;
    }
    Interfaz.$('#sheet').innerHTML = html;
    const inps = Interfaz.$$('.ainp');
    const commit = (inp, next) => {
      const v = inp.value.trim();
      const idx = inps.indexOf(inp);
      if (v === inp.defaultValue.trim()) {
        if (next && inps[idx + 1]) inps[idx + 1].focus();
        return;
      }
      F.focusKey = next && inps[idx + 1] ? inps[idx + 1].dataset.uid + '|' + inps[idx + 1].dataset.sap : null;
      Interfaz.op({op: 'zp_alloc', sap: inp.dataset.sap, uid: inp.dataset.uid, kg: v || 0});
    };
    inps.forEach(i => {
      i.onchange = () => {
        if (!i._enter) commit(i, false);
        i._enter = false;
      };
      i.onkeydown = e => {
        if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
          e.preventDefault();
          i._enter = true;
          commit(i, true);
        }
        if (e.key === 'Escape') {
          i.value = i.defaultValue;
          i.blur();
        }
      };
      i.onfocus = () => i.select();
    });
    if (F.focusKey) {
      const [u, sp] = F.focusKey.split('|');
      F.focusKey = null;
      const t = inps.find(x => x.dataset.uid === u && x.dataset.sap === sp);
      if (t) {
        t.focus();
        t.scrollIntoView({block: 'nearest'});
      }
    }
    Interfaz.$$('[data-sug]').forEach(
      b => (b.onclick = () => Interfaz.op({op: 'zp_alloc', sap: b.dataset.sap, uid: b.dataset.sug, kg: b.dataset.v}))
    );
    Interfaz.$$('[data-nv]').forEach(b => (b.onclick = () => Interfaz.op({op: 'zp_nuevo', sap: b.dataset.nv})));
    const lvNow = {};
    Interfaz.$$('.lvc').forEach(x => (lvNow[x.dataset.mk] = x.textContent));
    if (V._lv)
      Interfaz.$$('.lvc').forEach(x => {
        if (V._lv[x.dataset.mk] !== undefined && V._lv[x.dataset.mk] !== lvNow[x.dataset.mk]) {
          x.classList.add('flash');
          setTimeout(() => x.classList.remove('flash'), 900);
        }
      });
    V._lv = lvNow;
    if (Interfaz.$('#fsAll'))
      Interfaz.$('#fsAll').onclick = () =>
        Interfaz.op({op: 'zp_nuevo', all: true}).then(st => st && Interfaz.toast(st.log[st.log.length - 1].desc));
    Interfaz.$$('[data-rest]').forEach(
      b => (b.onclick = () => Interfaz.op({op: 'zp_alloc', sap: b.dataset.sap, uid: b.dataset.rest, kg: b.dataset.v}))
    );
    Interfaz.$$('[data-gg]').forEach(b => (b.onclick = () => Alimentacion.gotoGantt(b.dataset.gg)));
    Interfaz.$$('[data-fmod]').forEach(b => (b.onclick = () => Pedidos.modifyPop(b, b.dataset.fmod)));
    Interfaz.$$('[data-fifo]').forEach(b => (b.onclick = () => Interfaz.op({op: 'zp_fifo', sap: b.dataset.fifo})));
    Interfaz.$$('[data-same]').forEach(b => (b.onclick = () => Interfaz.op({op: 'zp_same', sap: b.dataset.same})));
    Interfaz.$$('[data-self]').forEach(
      b =>
        (b.onclick = () =>
          Interfaz.op({op: 'zp_self', sap: b.dataset.self}).then(
            st => st && Interfaz.toast(st.log[st.log.length - 1].desc)
          ))
    );
    Interfaz.$$('[data-newop]').forEach(
      b =>
        (b.onclick = () => {
          const r = (ST.zp.byMach[b.dataset.mk] || []).find(x => String(x.op) === b.dataset.newop);
          Interfaz.programPop(b, {
            title: `Programar hija de la OP ${r.op} (${r.material})`,
            se: r.material,
            ref: r.material,
            opsap: r.op,
            kg: r.faltante || r.total,
            machine: b.dataset.mk,
            machines: Interfaz.machinesFor(r.material)
          });
        })
    );
    Alimentacion.bindFeedSwitch();
  }

  /** Va a la orden en el GANTT. */
  static gotoGantt(uid) {
    V.tab = 'gantt';
    V.sel = uid;
    V.flash = uid;
    Interfaz.render();
    setTimeout(() => {
      const tr = Interfaz.$(`tr.real[data-uid="${uid}"]`) || Interfaz.$(`tr[data-uid="${uid}"]`);
      if (tr) tr.scrollIntoView({block: 'center', behavior: 'smooth'});
    }, 50);
  }
}
