/**
 * js/vistas/movimientos.js
 *
 * Clase Movimientos: hoja de movimientos.
 */
'use strict';

class Movimientos {
  // ── columnas visibles de Movimientos (se recuerdan en este navegador) ──
  static COL_FIJAS = ['SEC', 'REF PT', ''];
  static colClave() {
    return 'mv-columnas-ocultas-materias-primas';
  }
  static colOcultas() {
    try {
      return new Set(JSON.parse(localStorage.getItem(Movimientos.colClave()) || '[]'));
    } catch (e) {
      return new Set();
    }
  }
  /** Oculta las columnas marcadas (ajusta también las celdas combinadas) y arma el menú «Columnas». */
  static aplicarColumnas(cols) {
    const ocultas = Movimientos.colOcultas(),
      hid = cols.map(c => ocultas.has(c) && !Movimientos.COL_FIJAS.includes(c));
    if (hid.some(Boolean))
      Interfaz.$$('#sheet .movgrid > .scroller table.xl').forEach(t => {
        for (const tr of t.rows) {
          let p = 0;
          for (const td of [...tr.cells]) {
            const span = +(td.getAttribute('data-cs') || td.colSpan || 1);
            if (span > 1 && !td.hasAttribute('data-cs')) td.setAttribute('data-cs', span);
            let n = 0;
            for (let k = p; k < p + span; k++) if (hid[k]) n++;
            if (n >= span) td.style.display = 'none';
            else if (span > 1) td.colSpan = span - n;
            p += span;
          }
        }
      });
    const menu = Interfaz.$('#mvColMenu'),
      btn = Interfaz.$('#mvColBtn');
    if (!menu || !btn) return;
    const lista = cols.filter(c => c && !Movimientos.COL_FIJAS.includes(c)),
      nOc = lista.filter(c => ocultas.has(c)).length;
    btn.textContent = `Columnas${nOc ? ` (${nOc} ocultas)` : ''} ▾`;
    menu.innerHTML =
      `<div class="mvcolh"><b>Columnas visibles</b><a href="#" id="mvColTodas">mostrar todas</a></div>` +
      lista.map(c => `<label><input type="checkbox" data-mvcol="${Interfaz.esc(c)}" ${ocultas.has(c) ? '' : 'checked'}> ${Interfaz.esc(c)}</label>`).join('');
    btn.onclick = e => {
      e.stopPropagation();
      menu.classList.toggle('open');
    };
    menu.onclick = e => e.stopPropagation();
    const guardar = s => {
      localStorage.setItem(Movimientos.colClave(), JSON.stringify([...s]));
      Movimientos.renderMov();
      const m2 = Interfaz.$('#mvColMenu');
      if (m2) m2.classList.add('open');
    };
    Interfaz.$$('[data-mvcol]', menu).forEach(
      c =>
        (c.onchange = () => {
          const s = Movimientos.colOcultas();
          c.checked ? s.delete(c.dataset.mvcol) : s.add(c.dataset.mvcol);
          guardar(s);
        })
    );
    Interfaz.$('#mvColTodas').onclick = e => {
      e.preventDefault();
      guardar(new Set());
    };
    if (!Movimientos._colDoc) {
      Movimientos._colDoc = true;
      document.addEventListener('click', () => {
        const m2 = Interfaz.$('#mvColMenu');
        if (m2) m2.classList.remove('open');
      });
    }
  }

  /** Hoja Movimientos: secuencia por máquina con celdas editables, arrastre y calendario de capacidad. */
  static renderMov() {
    Interfaz.$('#toolbar').innerHTML = `${Interfaz.machChips()}<span class="grow"></span>
      <span class="mvcolbox"><button class="small" id="mvColBtn" title="Mostrar u ocultar columnas de las tablas">Columnas ▾</button><div class="mvcolmenu" id="mvColMenu"></div></span>
      <span class="muted small">Mantén el clic en una fila y arrástrala (también a otra máquina) · <kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> mueve la fila seleccionada · clic derecho para más opciones · clic en una celda para editar</span>`;
    Interfaz.bindChips();
    const cols = [
      'SEC',
      'REF PT',
      'CANTIDAD',
      'DESCRIPCIÓN PT',
      'REF SE',
      'DESCRIPCIÓN SE',
      'FECHA PEDIDO',
      'FECHA ENTREGA',
      'CLIENTE',
      'OC',
      'KG',
      'CAMBIO (min)',
      'T. PRODUCCIÓN (min)',
      'FECHA INICIAL',
      'FECHA FINAL',
      'VEL NOM',
      'VEL REAL',
      'AVANCE REAL',
      ''
    ];
    const numc = new Set([2, 10, 11, 12, 15, 16]);
    const head = `<thead><tr class="only">${cols.map((c, i) => `<th class="${numc.has(i) ? 'num' : ''}">${c}</th>`).join('')}</tr></thead>`;
    const row = (m, o, i, list) => {
      const lvl = o.nivel === 'error' ? 'err' : o.nivel === 'aviso' ? 'warn' : '';
      const seq = list === 'active' ? i + (m.paro ? 2 : 1) : '–';
      return `<tr class="${lvl} ${o.uid === V.sel ? 'sel' : ''} ${o.movida ? 'moved' : ''}" data-uid="${o.uid}" data-idx="${i}" data-drag="1">
        <td class="seq"><span class="grip">⋮⋮</span>${seq}</td>
        ${Interfaz.ed('o', o.uid, 'ref', o.ref, `<span class="swatch" style="background:${Interfaz.colorFor(o.ref_se || o.ref)}"></span>${Interfaz.esc(o.ref)}`)}
        ${Interfaz.ed('o', o.uid, 'kg', o.kg, Interfaz.fmtN(o.kg), {cls: 'num', t: 'num'})}
        <td class="desc" title="${Interfaz.esc(o.desc)}">${Interfaz.esc(o.desc) || '<span class="tag late">sin maestro</span>'}</td>
        <td class="dim">${Interfaz.esc(o.ref_se ?? '')}</td><td class="desc dim" title="${Interfaz.esc(o.desc_se)}">${Interfaz.esc(o.desc_se)}</td>
        ${Interfaz.ed('o', o.uid, 'fecha_pedido', o.fecha_pedido, Interfaz.fmtDY(o.fecha_pedido), {t: 'date'})}
        ${Interfaz.ed('o', o.uid, 'fecha_entrega', o.fecha_entrega, Interfaz.fmtDY(o.fecha_entrega), {t: 'date'})}
        ${Interfaz.ed('o', o.uid, 'cliente', o.cliente)}
        ${Interfaz.ed('o', o.uid, 'oc', o.oc)}
        <td class="num calc">${Interfaz.fmtN(o.kg)}</td>
        <td class="num calc" title="0 = mismo semielaborado · 60 = cambia el semielaborado · 90 = cambia también el gramaje">${list === 'active' ? (o.cambio ? Interfaz.fmtN(o.cambio) : '<span class="muted">—</span>') : ''}</td>
        <td class="num calc">${list === 'active' ? Interfaz.fmtN(o.min, 1) : ''}</td>
        <td class="calc">${list === 'active' ? Interfaz.fmtD(o.ini) : ''}</td><td class="calc">${list === 'active' ? Interfaz.fmtD(o.fin) : ''}</td>
        <td class="num dim">${Interfaz.fmtN(o.vel_nom, 3)}</td><td class="num">${o.vel_real ? Interfaz.fmtN(o.vel_real, 3) : '<span class="tag late">FT</span>'}</td>
        ${Interfaz.progressCell(o, 'edit')}
        <td><div class="rowbtns">${list === 'active' ? `<button data-mv="-1" title="Subir">▲</button><button data-mv="1" title="Bajar">▼</button>` : `<button data-progp="1" title="Programar al final">Programar</button>`}<button data-menu="1" title="Más">⋯</button></div></td></tr>`;
    };
    let html = '';
    for (const m of Interfaz.machinesShown()) {
      const used = m.active.length + m.parked.length + (m.paro ? 1 : 0);
      let body = '';
      if (m.paro)
        body += `<tr class="paro"><td class="seq">1</td><td>99999</td>${Interfaz.ed('paro', m.key, 'dias', m.paro.dias, Interfaz.fmtN(m.paro.dias, 2) + ' d', {cls: 'num', t: 'num', title: 'Duración del paro inicial en días'})}<td colspan="7">PARO PROGRAMADO${m.paro.aplicado ? '' : ' · el Excel no lo aplica en esta máquina'}</td><td class="num">${Interfaz.fmtN(m.paro.dias, 2)}</td><td></td><td></td><td>${Interfaz.fmtD(m.paro.ini)}</td><td>${Interfaz.fmtD(m.paro.fin)}</td><td colspan="4"></td></tr>`;
      body += m.active.map((o, i) => row(m, o, i, 'active')).join('');
      body += `<tr class="addrow" data-dropidx="end" data-add="${m.key}"><td class="seq">+</td><td colspan="18">Agregar orden al final de la secuencia…</td></tr>`;
      const pbody =
        `<tr class="gaprow" data-dropidx="0"><td colspan="19">— fila vacía — órdenes en espera: el Excel no las programa (${m.parked.length}). Suelta aquí para sacar una orden de la secuencia.</td></tr>` +
        m.parked.map((o, i) => row(m, o, i, 'parked')).join('');
      // calendario (columnas X:Y de MOVIMIENTOS)
      const mendK = Interfaz.isoDay(ST.month_end);
      const cal = m.calendar
        .filter(c => Interfaz.isoDay(c.date) < mendK || c.min < 1440)
        .map(c => {
          const cls = ['min', c.min <= 0 ? 'red' : c.min < 1440 ? 'part' : '', c.manual ? 'man' : ''].join(' ');
          const d = Interfaz.D(c.date);
          return `<tr><td>${DIA[d.getDay()]} ${Interfaz.fmtD(c.date, false)}</td>${Interfaz.ed('c', m.key, 'min', c.min, Interfaz.fmtN(c.min), {d: Interfaz.isoDay(c.date), t: 'num', cls: 'num ' + cls, title: c.manual ? 'Digitado a mano en la hoja oculta SECUENCIA' : 'Minutos disponibles (1440 = día completo)'})}</tr>`;
        })
        .join('');
      html += `<div class="block mblock" data-mk="${m.key}"><div class="blockhead"><h3>${Interfaz.esc(m.name)}</h3>
        <span class="meta">Filas usadas ${used} de ${m.slots} · ${Interfaz.fmtN(m.active.reduce((s, o) => s + (o.kg || 0), 0))} kg · termina ${Interfaz.fmtD(m.fin)}</span><span class="grow"></span>
        <button class="small" data-addb="${m.key}">+ Agregar orden</button></div>
        <div class="movgrid"><div class="scroller" data-id="m-${m.key}"><table class="xl">${head}
          <tbody data-mkey="${m.key}" data-list="active">${body}</tbody>
          <tbody data-mkey="${m.key}" data-list="parked">${pbody}</tbody></table></div>
        <div class="cal scroller" data-id="c-${m.key}"><table class="xl"><thead><tr class="only"><th>FECHA</th><th class="num">MOT DISP.</th></tr></thead><tbody>${cal}</tbody></table></div></div></div>`;
    }
    Interfaz.$('#sheet').innerHTML = html;
    Movimientos.aplicarColumnas(cols);
    Interfaz.bindProgress();
    Interfaz.$$('[data-mv]').forEach(
      b =>
        (b.onclick = e => {
          e.stopPropagation();
          Interfaz.moveRel(b.closest('tr').dataset.uid, +b.dataset.mv);
        })
    );
    Interfaz.$$('[data-progp]').forEach(
      b =>
        (b.onclick = e => {
          e.stopPropagation();
          const f = Interfaz.findOrder(b.closest('tr').dataset.uid);
          V.flash = f.o.uid;
          Interfaz.op({op: 'move', uid: f.o.uid, to_machine: f.m.key, to_list: 'active', index: f.m.active.length});
        })
    );
    Interfaz.$$('[data-menu]').forEach(
      b =>
        (b.onclick = e => {
          e.stopPropagation();
          const r = b.getBoundingClientRect();
          Interfaz.selectRow(b.closest('tr').dataset.uid);
          Interfaz.orderMenu(r.left - 200, r.bottom, b.closest('tr').dataset.uid);
        })
    );
    const addPop = (el, mk) =>
      Interfaz.programPop(el, {
        title: `Agregar orden en ${Interfaz.mach(mk).name}`,
        ref: '',
        kg: '',
        machine: mk,
        machines: ST.machines.map(x => ({key: x.key, name: x.name, ok: true}))
      });
    Interfaz.$$('[data-add]').forEach(tr => (tr.onclick = () => addPop(tr, tr.dataset.add)));
    Interfaz.$$('[data-addb]').forEach(b => {
      b.dataset.pop = '1';
      b.onclick = () => addPop(b, b.dataset.addb);
    });
  }
}
