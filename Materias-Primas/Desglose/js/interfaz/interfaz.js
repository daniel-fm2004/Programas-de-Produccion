/**
 * js/interfaz/interfaz.js
 *
 * Clase Interfaz: utilidades de pantalla, mensajes, estado, indicadores de la barra, celdas editables,
 * arrastrar órdenes, menú contextual, programar, barra de avance, barra lateral SAP, alertas y escenarios.
 */
'use strict';

class Interfaz {
  /* Programador de Producción · Materias Primas — interfaz de 4 hojas */

  // ============================================================ utilidades
  static $(s, el = document) {
    return el.querySelector(s);
  }

  /** Todos los elementos que cumplen el selector, como arreglo. */
  static $$(s, el = document) {
    return [...el.querySelectorAll(s)];
  }

  /** Escapa texto para HTML. */
  static esc(v) {
    return String(v ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
  }

  /** Número con d decimales en formato colombiano. */
  static fmtN(v, d = 0) {
    return v == null || v === '' || isNaN(v)
      ? ''
      : Number(v).toLocaleString('es-CO', {maximumFractionDigits: d, minimumFractionDigits: d});
  }

  /** Fecha desde texto "aaaa-mm-ddThh:mm" (hora local) o Date. */
  static D(s) {
    if (!s) return null;
    if (s instanceof Date) return s;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
  }

  /** Dos dígitos. */
  static pad(n) {
    return String(n).padStart(2, '0');
  }

  /** Fecha → "01 dic 06:00" (o sin hora). */
  static fmtD(s, time = true) {
    const d = Interfaz.D(s);
    if (!d || isNaN(d)) return '';
    const t = `${Interfaz.pad(d.getDate())}-${MES[d.getMonth()]}`;
    return time ? `${t} ${Interfaz.pad(d.getHours())}:${Interfaz.pad(d.getMinutes())}` : t;
  }

  /** Fecha → "dd/mm/aaaa". */
  static fmtDY(s) {
    const d = Interfaz.D(s);
    return d && !isNaN(d) ? `${Interfaz.pad(d.getDate())}/${Interfaz.pad(d.getMonth() + 1)}/${d.getFullYear()}` : '';
  }

  /** Primeros 10 caracteres de una fecha ISO. */
  static isoDay(s) {
    return s ? String(s).slice(0, 10) : '';
  }

  /** Fecha → "aaaa-mm-dd". */
  static dayKey(d) {
    return `${d.getFullYear()}-${Interfaz.pad(d.getMonth() + 1)}-${Interfaz.pad(d.getDate())}`;
  }

  /**
   * Puente con el motor: llama al método de Engine según la ruta ("/api/op", "/api/undo"…). Conserva la forma
   * de una API web para que la interfaz no dependa de cómo está hecho el motor.
   */
  static async api(path, body) {
    await new Promise(r => setTimeout(r, 0)); // deja pintar el aviso de "procesando"
    const file = body instanceof FormData ? body.get('file') : null;
    switch (path) {
      case '/api/state':
        return Engine.state();
      case '/api/op':
        return Engine.op(body);
      case '/api/undo':
        return Engine.undo();
      case '/api/cutoff':
        return Engine.setCutoff(body.cutoff);
      case '/api/zp':
        return Engine.loadZP(await file.arrayBuffer(), file.name);
      case '/api/redo':
        return Engine.redo();
      case '/api/scenario/save':
        return Engine.saveScenario(body.name);
      case '/api/scenario/load':
        return Engine.loadScenario(body.id);
      case '/api/scenario/delete':
        return Engine.deleteScenario(body.id);
      case '/api/scenario/compare':
        return Engine.compare();
      case '/api/open':
        return Engine.open(await file.arrayBuffer(), file.name, m => Interfaz.busy(m));
      case '/api/pedidos/sheets':
        return Engine.pedSheets(await file.arrayBuffer(), file.name);
      case '/api/pedidos/preview':
        return Engine.pedPreview(body.token, body.sheet);
    }
    throw new Error('Acción desconocida: ' + path);
  }

  /** Descarga un archivo. */
  static download(parts, name, type) {
    // guardando en la carpeta de SharePoint: el archivo va a la carpeta en lugar de descargarse
    if (typeof CarpetaSP !== 'undefined' && CarpetaSP.captura) return CarpetaSP.captura(new Blob(parts, {type: type || 'application/octet-stream'}), name);
    const url = URL.createObjectURL(new Blob(parts, {type: type || 'application/octet-stream'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 4000);
  }

  /**
   * Ejecuta una llamada al motor mostrando "procesando" si tarda más de 350 ms, aplica el estado nuevo y
   * muestra los errores.
   */
  static async run(promise, msg) {
    clearTimeout(busyT);
    busyT = setTimeout(() => Interfaz.busy(msg || 'Recalculando…'), msg ? 0 : 350);
    try {
      const st = await promise;
      if (st && st.loaded !== undefined) Interfaz.setState(st);
      return st;
    } catch (e) {
      pendingEdit = null;
      Interfaz.toast(e.message, true);
    } finally {
      clearTimeout(busyT);
      Interfaz.busy(null);
    }
  }

  /** Atajo: aplica una operación. */
  static op(o) {
    return Interfaz.run(Interfaz.api('/api/op', o));
  }

  /** Muestra u oculta el aviso "procesando". */
  static busy(msg) {
    Interfaz.$('#busy').hidden = !msg;
    if (msg) Interfaz.$('#busyMsg').textContent = msg;
  }

  /** Mensaje breve (en rojo si es error). */
  static toast(msg, err) {
    const t = Interfaz.$('#toast');
    t.textContent = msg;
    t.className = 'toast' + (err ? ' err' : '');
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.hidden = true), err ? 6000 : 2800);
  }

  /** Abre la ventana modal con el HTML indicado. */
  static modal(html) {
    Interfaz.$('#modalBody').innerHTML = html;
    Interfaz.$('#modal').hidden = false;
    Interfaz.$$('#modalBody [data-close]').forEach(b => (b.onclick = Interfaz.closeModal));
  }

  /** Cierra la ventana modal. */
  static closeModal() {
    Interfaz.$('#modal').hidden = true;
  }

  /** Color estable para una clave (máquina o familia). */
  static colorFor(key) {
    key = String(key ?? 'x');
    if (!famColor[key]) {
      let h = 0;
      for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 997;
      famColor[key] = `hsl(${(h * 47) % 360} 42% 40%)`;
    }
    return famColor[key];
  }

  /** Recibe el estado del motor y redibuja (o muestra la pantalla inicial si no hay programa). */
  static setState(st) {
    ST = st;
    if (!st.loaded) {
      Interfaz.$('#empty').hidden = false;
      Interfaz.$('#mainView').hidden = true;
      Interfaz.$('#tabs').hidden = true;
      Archivo.renderResume();
      return;
    }
    Archivo.scheduleSave();
    Interfaz.$('#empty').hidden = true;
    Interfaz.$('#mainView').hidden = false;
    Interfaz.$('#tabs').hidden = false;
    Interfaz.$('#fileName').textContent = st.file;
    const sh = Interfaz.$('#sheet');
    if (V._lastTab !== V.tab) {
      sh.classList.remove('fadein');
      void sh.offsetWidth;
      sh.classList.add('fadein');
      V._lastTab = V.tab;
    }
    Interfaz.pageHead();
    Interfaz.$('#zpLoadBtn').disabled = false;
    Interfaz.$('#pedImpBtn').disabled = false;
    Interfaz.$('#dbBtn').disabled = false;
    Interfaz.$('#dbInfo').textContent =
      `${Object.keys(st.master || {}).filter(r => r !== String(PARO_REF)).length} referencias · leído del programa`;
    Interfaz.$('#srcDb').classList.add('ok');
    Interfaz.$('#pedInfo').textContent = `${st.pedidos.length} pedidos en la hoja`;
    Interfaz.$('#btnUndo').disabled = !st.can_undo;
    Interfaz.$('#btnRedo').disabled = !st.can_redo;
    for (const b of ['#btnScen', '#btnLog', '#btnExport', '#btnSP', '#btnIssues', '#btnAct']) Interfaz.$(b).disabled = false;
    Interfaz.$('#scenName').textContent = st.active_scenario;
    Interfaz.$('#logCount').textContent = st.log.length;
    const n = {error: 0, aviso: 0};
    st.issues.forEach(i => {
      if (n[i.nivel] !== undefined) n[i.nivel]++;
    });
    Interfaz.$('#issueBadge').innerHTML =
      (n.error ? `<span class="cnt error">${n.error}</span>` : '') +
        (n.aviso ? `<span class="cnt aviso">${n.aviso}</span>` : '') || '<span class="pill">0</span>';
    if (V.mach !== 'all' && !st.machines.find(m => m.key === V.mach)) V.mach = 'all';
    Interfaz.render();
  }

  /** Máquina por clave. */
  static mach(k) {
    return ST.machines.find(m => m.key === k);
  }

  /** Busca una orden en el estado: [máquina, lista, posición, orden]. */
  static findOrder(uid) {
    for (const m of ST.machines)
      for (const l of ['active', 'parked']) {
        const i = m[l].findIndex(o => o.uid === uid);
        if (i >= 0) return {m, list: l, i, o: m[l][i]};
      }
    return null;
  }

  /** Máquinas visibles según el filtro. */
  static machinesShown() {
    return ST.machines.filter(m => V.mach === 'all' || m.key === V.mach);
  }

  /** Dibuja la hoja activa conservando el scroll de cada bloque. */
  static render() {
    // conservar scroll de cada bloque
    const scroll = {};
    Interfaz.$$('.scroller[data-id]').forEach(s => (scroll[s.dataset.id] = [s.scrollTop, s.scrollLeft]));
    Interfaz.renderKpis();
    Interfaz.renderIssues();
    Interfaz.renderScenMenu();
    Interfaz.renderSide();
    Interfaz.$$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === V.tab));
    const sh = Interfaz.$('#sheet');
    if (V._lastTab !== V.tab) {
      sh.classList.remove('fadein');
      void sh.offsetWidth;
      sh.classList.add('fadein');
      V._lastTab = V.tab;
    }
    Interfaz.pageHead();
    Interfaz.renderKpis();
    ({
      gantt: Gantt.renderGantt,
      cumpl: Cumplimiento.renderCumpl,
      feed: Alimentacion.renderFeed,
      mov: Movimientos.renderMov,
      ped: Pedidos.renderPed,
      hist: Historial.renderHist,
      cdi: ReporteCdi.renderCdi,
      seg: Indicadores.renderSeg,
      sa: Indicadores.renderSA,
      prop: Propuesta.renderProp,
      mot: Mot.renderMot
    })[V.tab]();
    Interfaz.$$('.scroller[data-id]').forEach(s => {
      const v = scroll[s.dataset.id];
      if (v) {
        s.scrollTop = v[0];
        s.scrollLeft = v[1];
      }
    });
    if (V.flash) {
      Interfaz.$$(`tr[data-uid="${V.flash}"]`).forEach(tr => tr.classList.add('flash'));
      V.flash = null;
    }
    if (pendingEdit) {
      const k = pendingEdit;
      pendingEdit = null;
      const td = Interfaz.$$('td.ed').find(t => t.dataset.key === k);
      if (td) Interfaz.openEditor(td);
    }
  }

  /** Encabezado: nombre del programa (mes), título de la hoja y lista de máquinas de la barra lateral. */
  static pageHead() {
    const h = HOJAS[V.tab] || ['', ''];
    Interfaz.$('#sheetTitle').textContent = h[0];
    Interfaz.$('#sheetSub').textContent = h[1];
    // el mes va en el botón de programas guardados, al lado del nombre
    Interfaz.$('#progName').textContent = 'Programa de Materias Primas';
    Interfaz.$('#progName').title = ST.file || '';
    Archivo.renderMes();
    // máquinas: el mismo filtro que los botones de máquina de cada hoja
    Interfaz.$('#navMaqT').hidden = false;
    Interfaz.$('#navMaq').innerHTML = [{key: 'all', name: 'Todas'}, ...ST.machines]
      .map(
        m =>
          `<button class="nm ${V.mach === m.key ? 'on' : ''}" data-nmf="${m.key}" data-mk="${m.key === 'all' ? '' : m.key}">${m.key === 'all' ? '' : '<i class="mdot"></i>'}<span class="nt">${Interfaz.esc(m.name)}</span></button>`
      )
      .join('');
    Interfaz.$$('[data-nmf]').forEach(
      b =>
        (b.onclick = () => {
          V.mach = b.dataset.nmf;
          Interfaz.render();
        })
    );
  }

  /** Tarjetas por máquina (kg programados, fin de la secuencia y avance) en GANTT y Movimientos. */
  static renderKpis() {
    const show = ['gantt', 'mov'].includes(V.tab);
    Interfaz.$('#kpis').hidden = !show;
    if (!show) return;
    Interfaz.$('#kpis').innerHTML = ST.machines
      .map(m => {
        const x = ST.kpis.maquinas[m.name];
        const late = m.active.filter(o => o.nivel === 'error').length;
        const over = Interfaz.D(x.fin) > Interfaz.D(ST.month_end);
        const pct = x.kg_mes ? Math.min(100, (x.real / x.kg_mes) * 100) : 0;
        return `<div class="kpi ${m.key === V.mach ? 'sel' : ''}" data-m="${m.key}" title="Clic para ver solo esta máquina · real ${Interfaz.fmtN(x.real)} de ${Interfaz.fmtN(x.kg_mes)} kg">
        <div class="k1"><span class="kdot"></span><b>${Interfaz.esc(m.name)}</b><span class="kv">${Interfaz.fmtN(x.kg_mes)} <small>kg</small></span></div>
        <div class="bar"><span style="width:${pct}%"></span></div>
        <div class="k2"><span>${x.ordenes} órdenes · fin ${Interfaz.fmtD(x.fin)}</span><span class="kp">${Interfaz.fmtN(pct, 0)}% real</span></div>
        ${over || late ? `<div class="k3">${over ? '<span class="tag warn">pasa el mes</span>' : ''}${late ? `<span class="tag late">${late} con error</span>` : ''}</div>` : ''}</div>`;
      })
      .join('');
    Interfaz.$$('#kpis .kpi').forEach(
      el =>
        (el.onclick = () => {
          V.mach = V.mach === el.dataset.m ? 'all' : el.dataset.m;
          Interfaz.render();
        })
    );
  }

  /** Filtro de máquinas (chips). */
  static machChips() {
    return `<div class="chips">${[{key: 'all', name: 'Todas'}, ...ST.machines].map(m => `<button data-mf="${m.key}" class="${V.mach === m.key ? 'on' : ''}">${Interfaz.esc(m.name)}</button>`).join('')}</div>`;
  }

  /** Conecta el filtro de máquinas. */
  static bindChips() {
    Interfaz.$$('[data-mf]').forEach(
      b =>
        (b.onclick = () => {
          V.mach = b.dataset.mf;
          Interfaz.render();
        })
    );
  }

  // kind: o=orden, r=real, p=pedido, f=plan alimentación, c=calendario, paro
  static ed(kind, u, f, value, display, opt = {}) {
    const key = `${kind}|${u}|${f}|${opt.d || ''}`;
    const cls = ['ed', opt.cls || '', value === null || value === undefined || value === '' ? 'blank' : ''].join(' ');
    return `<td class="${cls}" data-key="${Interfaz.esc(key)}" data-k="${kind}" data-u="${Interfaz.esc(u)}" data-f="${f}" data-d="${opt.d || ''}" data-t="${opt.t || 'text'}" data-v="${Interfaz.esc(value ?? '')}" ${opt.style ? `style="${opt.style}"` : ''} ${opt.title ? `title="${Interfaz.esc(opt.title)}"` : ''}>${display ?? Interfaz.esc(value ?? '')}</td>`;
  }

  /** Convierte una celda en campo de edición. */
  static openEditor(td) {
    if (editing) Interfaz.commitEditor(editing, null);
    const t = td.dataset.t;
    let v = td.dataset.v;
    if (t === 'date') v = Interfaz.isoDay(v);
    td.classList.add('editing');
    td.dataset.html = td.innerHTML;
    td.innerHTML = `<input type="${t === 'date' ? 'date' : 'text'}" value="${Interfaz.esc(v)}">`;
    const inp = td.firstChild;
    inp.focus();
    if (t !== 'date') inp.select();
    editing = td;
    inp.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        Interfaz.commitEditor(td, 'down');
      } else if (e.key === 'Tab') {
        e.preventDefault();
        Interfaz.commitEditor(td, e.shiftKey ? 'left' : 'right');
      } else if (e.key === 'Escape') {
        Interfaz.cancelEditor(td);
      }
    };
    inp.onblur = () => {
      if (editing === td) Interfaz.commitEditor(td, null);
    };
  }

  /** Cancela la edición (Esc). */
  static cancelEditor(td) {
    td.classList.remove('editing');
    td.innerHTML = td.dataset.html;
    editing = null;
  }

  /** Celda editable siguiente o anterior (Tab / Mayús+Tab). */
  static nextCell(td, dir) {
    const all = Interfaz.$$('td.ed', td.closest('table'));
    const i = all.indexOf(td);
    if (dir === 'right') return all[i + 1];
    if (dir === 'left') return all[i - 1];
    if (dir === 'down')
      return all
        .slice(i + 1)
        .find(x => x.dataset.f === td.dataset.f && x.dataset.d === td.dataset.d && x.dataset.k === td.dataset.k);
  }

  /** Guarda lo digitado como operación "edit" y pasa a la siguiente celda si se pidió. */
  static commitEditor(td, dir) {
    if (!td.classList.contains('editing')) return;
    const val = td.firstChild.value.trim();
    const old = td.dataset.t === 'date' ? Interfaz.isoDay(td.dataset.v) : td.dataset.v;
    const nxt = dir ? Interfaz.nextCell(td, dir) : null;
    editing = null;
    td.classList.remove('editing');
    td.innerHTML = td.dataset.html;
    if (val === old) {
      if (nxt) Interfaz.openEditor(nxt);
      return;
    }
    if (nxt) pendingEdit = nxt.dataset.key;
    const {k, u, f, d} = td.dataset;
    if (k === 'o') Interfaz.op({op: 'edit', uid: u, field: f, value: val});
    else if (k === 'r') Interfaz.op({op: 'real', uid: u, date: d, value: val});
    else if (k === 'p') Interfaz.op({op: 'ped_edit', uid: u, field: f, value: val});
    else if (k === 'f') Interfaz.op({op: 'feed_set', ref: u, field: f, value: val});
    else if (k === 'c') Interfaz.op({op: 'calendar', machine: u, date: d, minutes: val});
    else if (k === 'paro') Interfaz.op({op: 'paro', machine: u, dias: val});
    else if (k === 'a') Interfaz.op({op: 'zp_alloc', sap: d, uid: u, kg: val});
    else if (k === 'rt') Interfaz.op({op: 'real_total', uid: u, kg: val});
  }

  /** Empieza el arrastre después de sostener el clic. */
  static startDrag(s, x, y) {
    if (s.started || DRAG.st !== s) return;
    clearTimeout(s.timer);
    s.started = true;
    if (editing) Interfaz.cancelEditor(editing);
    s.rows = Interfaz.$$(`tr[data-uid="${s.uid}"]`, s.tr.closest('tbody'));
    s.rows.forEach(r => r.classList.add('drag-src'));
    const g = document.createElement('div');
    g.className = 'ghost';
    const w = Math.min(s.tr.getBoundingClientRect().width, 900);
    g.innerHTML = `<table class="xl" style="width:${w}px"><tbody>${s.tr.outerHTML}</tbody></table>`;
    document.body.appendChild(g);
    s.ghost = g;
    document.body.classList.add('dragging');
    Interfaz.moveDrag(s, x, y);
  }

  /** Mueve el "fantasma" y muestra la línea de destino. */
  static moveDrag(s, x, y) {
    if (!s.ghost) return;
    s.ghost.style.left = x + 18 + 'px';
    s.ghost.style.top = y - 12 + 'px';
    const sc = document.elementFromPoint(x, y)?.closest('.scroller'); // auto-desplazamiento
    if (sc) {
      const r = sc.getBoundingClientRect();
      if (y < r.top + 34) sc.scrollTop -= 16;
      else if (y > r.bottom - 30) sc.scrollTop += 16;
    }
    if (y < 70) window.scrollBy(0, -16);
    else if (y > innerHeight - 30) window.scrollBy(0, 16);
    s.ghost.style.display = 'none';
    const el = document.elementFromPoint(x, y);
    s.ghost.style.display = '';
    const line = Interfaz.$('#dropLine');
    s.target = null;
    Interfaz.$$('.block.droptarget').forEach(b => b.classList.remove('droptarget'));
    const tb = el && el.closest('tbody[data-mkey]');
    if (!tb) {
      line.hidden = true;
      return;
    }
    const tr = el.closest('tr');
    const mkey = tb.dataset.mkey,
      list = tb.dataset.list;
    let index,
      refRow,
      after = false;
    if (tr && tr.dataset.uid && tr.dataset.drag) {
      const rows = Interfaz.$$(`tr[data-uid="${tr.dataset.uid}"]`, tb);
      const top = rows[0].getBoundingClientRect().top,
        bot = rows[rows.length - 1].getBoundingClientRect().bottom;
      after = y > (top + bot) / 2;
      index = +tr.dataset.idx + (after ? 1 : 0);
      refRow = after ? rows[rows.length - 1] : rows[0];
    } else if (tr && tr.dataset.dropidx !== undefined) {
      index = tr.dataset.dropidx === 'end' ? Interfaz.mach(mkey)[list].length : +tr.dataset.dropidx;
      refRow = tr;
      after = tr.dataset.dropidx !== 'end' && tr.classList.contains('gaprow');
    } else {
      index = Interfaz.mach(mkey)[list].length;
      refRow = Interfaz.$$('tr', tb).pop();
      after = true;
    }
    if (!refRow) {
      line.hidden = true;
      return;
    }
    const rr = refRow.getBoundingClientRect(),
      box = tb.closest('.scroller')?.getBoundingClientRect() || rr;
    line.style.left = Math.max(rr.left, box.left) + 'px';
    line.style.width = Math.min(rr.width, box.width) + 'px';
    line.style.top = (after ? rr.bottom : rr.top) - 2 + 'px';
    line.hidden = false;
    tb.closest('.block')?.classList.add('droptarget');
    s.target = {mkey, list, index};
  }

  /** Termina el arrastre (aplica o cancela). */
  static finishDrag(s, apply) {
    Interfaz.$('#dropLine').hidden = true;
    document.body.classList.remove('dragging');
    Interfaz.$$('.block.droptarget').forEach(b => b.classList.remove('droptarget'));
    if (s.ghost) s.ghost.remove();
    (s.rows || []).forEach(r => r.classList.remove('drag-src'));
    if (apply && s.target) Interfaz.dropOn(s.uid, s.target.mkey, s.target.list, s.target.index);
  }

  /** Mueve la orden a la máquina, lista y posición de destino. */
  static dropOn(uid, mkey, list, index) {
    const f = Interfaz.findOrder(uid);
    if (!f) return;
    if (f.m.key === mkey && f.list === list && f.i < index) index -= 1;
    if (f.m.key === mkey && f.list === list && f.i === index) return;
    V.flash = uid;
    V.sel = uid;
    Interfaz.op({op: 'move', uid, to_machine: mkey, to_list: list, index});
  }

  /** Selecciona una fila. */
  static selectRow(uid) {
    V.sel = uid;
    Interfaz.$$('tr.sel').forEach(r => r.classList.remove('sel'));
    Interfaz.$$(`tr[data-uid="${uid}"]`).forEach(r => r.classList.add('sel'));
  }

  /**
   * Menú contextual de una orden (clic derecho): subir, bajar, mover al inicio / al final / a una posición, pasar a
   * «en espera», programar, cerrar o reabrir, dividir y duplicar.
   */
  static orderMenu(x, y, uid) {
    const f = Interfaz.findOrder(uid);
    if (!f) return;
    const {m, list, i, o} = f;
    const c = Interfaz.$('#ctx');
    c.innerHTML = `
      ${list === 'active' ? `<div data-a="up">▲ Subir una posición <span class="muted small">Alt+↑</span></div><div data-a="down">▼ Bajar una posición <span class="muted small">Alt+↓</span></div><div data-a="first">⇈ Mover al inicio</div><div data-a="last">⇊ Mover al final</div><div data-a="pos">Mover a la posición…</div><div data-a="park">Pasar a «en espera»</div>` : `<div data-a="program">Programar al final de la secuencia</div>`}
      <hr>${ST.machines
        .filter(x => x.key !== m.key)
        .map(
          x =>
            `<div data-a="to" data-m="${x.key}">Enviar a ${Interfaz.esc(x.name)}${x.refs.includes(String(o.ref)) ? '' : ' <span class="tag late">sin velocidad</span>'}</div>`
        )
        .join('')}
      <hr>${o.closed ? `<div data-a="reopen">Reabrir orden (volver a ${Interfaz.fmtN(o.closed.kg_prog)} kg)</div>` : o.kg_real > 0 ? `<div data-a="close">✔ Cerrar orden con lo real (${Interfaz.fmtN(o.kg_real)} kg)</div>` : ''}
      <div data-a="split">Dividir la orden…</div><div data-a="dup">Duplicar</div><div data-a="del" style="color:var(--err)">Eliminar</div>`;
    c.style.left = Math.min(x, innerWidth - 260) + 'px';
    c.style.top = Math.min(y, innerHeight - 340) + 'px';
    c.hidden = false;
    Interfaz.$$('div[data-a]', c).forEach(
      d =>
        (d.onclick = () => {
          c.hidden = true;
          const a = d.dataset.a;
          V.flash = uid;
          if (a === 'up') Interfaz.moveRel(uid, -1);
          if (a === 'down') Interfaz.moveRel(uid, 1);
          if (a === 'first') Interfaz.op({op: 'move', uid, to_machine: m.key, to_list: 'active', index: 0});
          if (a === 'last')
            Interfaz.op({op: 'move', uid, to_machine: m.key, to_list: 'active', index: m.active.length - 1});
          if (a === 'pos') {
            const p = prompt(`Nueva posición (1 a ${m.active.length}):`, i + 1);
            if (p)
              Interfaz.op({
                op: 'move',
                uid,
                to_machine: m.key,
                to_list: 'active',
                index: Math.max(0, Math.min(m.active.length - 1, +p - 1))
              });
          }
          if (a === 'park')
            Interfaz.op({op: 'move', uid, to_machine: m.key, to_list: 'parked', index: m.parked.length});
          if (a === 'program')
            Interfaz.op({op: 'move', uid, to_machine: m.key, to_list: 'active', index: m.active.length});
          if (a === 'to') {
            const dm = Interfaz.mach(d.dataset.m);
            Interfaz.op({op: 'move', uid, to_machine: dm.key, to_list: 'active', index: dm.active.length});
          }
          if (a === 'close') Interfaz.op({op: 'close', uid});
          if (a === 'reopen') Interfaz.op({op: 'reopen', uid});
          if (a === 'split') {
            const kg = prompt(
              `¿Cuántos kg separar de los ${Interfaz.fmtN(o.kg)} kg? (la parte nueva queda justo después)`
            );
            if (kg) Interfaz.op({op: 'split', uid, kg});
          }
          if (a === 'dup')
            Interfaz.op({
              op: 'add',
              machine: m.key,
              to_list: list,
              index: i + 1,
              ref: o.ref,
              kg: o.kg,
              oc: o.oc,
              cliente: o.cliente,
              fecha_entrega: Interfaz.isoDay(o.fecha_entrega),
              fecha_pedido: Interfaz.isoDay(o.fecha_pedido)
            });
          if (a === 'del' && confirm(`¿Eliminar la orden ${o.ref} de ${Interfaz.fmtN(o.kg)} kg?`))
            Interfaz.op({op: 'delete', uid});
        })
    );
  }

  /** Sube o baja una orden "delta" puestos. */
  static moveRel(uid, delta) {
    const f = Interfaz.findOrder(uid);
    if (!f) return;
    const j = f.i + delta;
    if (j < 0 || j >= f.m[f.list].length) return;
    V.flash = uid;
    Interfaz.op({op: 'move', uid, to_machine: f.m.key, to_list: f.list, index: j});
  }

  /** Datos del maestro. */
  static datos() {
    if (!DATOS) DATOS = Engine.datos();
    return DATOS;
  }

  /**
   * Ventana "Programar": elige máquina, referencia (PT o semielaborado), kg, OC, cliente y entrega, y agrega la
   * orden.
   */
  static programPop(anchor, cfg) {
    // cfg: {title, ref (PT), se, opsap, kg, machine, machines, oc, cliente, entrega, pedUid}
    const D = Interfaz.datos(),
      p = Interfaz.$('#pop'),
      rc = anchor.getBoundingClientRect();
    const allM = ST.machines.map(m => ({key: m.key, name: m.name}));
    const ptIni = cfg.ref != null && cfg.ref !== '' ? String(cfg.ref) : '';
    const seIni =
      cfg.se != null && cfg.se !== ''
        ? String(cfg.se)
        : ptIni && D.refs[ptIni]
          ? String(D.refs[ptIni].se ?? ptIni)
          : '';
    p.innerHTML = `<h4>${Interfaz.esc(cfg.title)}</h4>
    <div class="pform">
      <div class="pcol">
        <div class="f">
          <label>Máquina</label><select id="pp_m">${allM.map(m => `<option value="${m.key}" ${m.key === cfg.machine ? 'selected' : ''}>${Interfaz.esc(m.name)}</option>`).join('')}</select>
          <label>Referencia SE <small>(madre)</small></label><input id="pp_se" list="pp_sel" value="${Interfaz.esc(seIni)}" placeholder="código del semielaborado" autocomplete="off"><datalist id="pp_sel"></datalist>
          <label>Referencia PT <small>(hija)</small></label><input id="pp_pt" list="pp_ptl" value="${Interfaz.esc(ptIni)}" placeholder="código del producto terminado" autocomplete="off"><datalist id="pp_ptl"></datalist>
          <label>OP (orden SAP)</label><input id="pp_op" list="pp_opl" value="${Interfaz.esc(cfg.opsap ?? '')}" placeholder="se escribe en el GANTT (P.P)" autocomplete="off"><datalist id="pp_opl"></datalist>
          <label>Kg</label><input id="pp_kg" value="${cfg.kg ? Math.round(cfg.kg) : ''}" inputmode="decimal">
          <label>Posición</label><select id="pp_pos"><option value="end">Al final de la secuencia</option><option value="start">Al inicio</option><option value="parked">En espera (sin programar)</option></select>
          <label>Fecha entrega</label><input id="pp_ent" type="date" value="${Interfaz.isoDay(cfg.entrega)}">
          <label>OC</label><input id="pp_oc" value="${Interfaz.esc(cfg.oc ?? '')}">
          <label>Cliente (CeCo)</label><input id="pp_cl" value="${Interfaz.esc(cfg.cliente ?? '')}">
        </div>
      </div>
      <div class="pcol dinfo" id="pp_info"></div>
    </div>
    <div class="btns"><button id="pp_x">Cancelar</button><button class="primary" id="pp_ok">${cfg.pedUid ? 'Programar pedido' : 'Agregar a MOVIMIENTOS'}</button></div>`;
    p.classList.add('wide');
    p.hidden = false;
    p.style.left = Math.max(8, Math.min(rc.left, innerWidth - p.offsetWidth - 10)) + 'px';
    p.style.top = Math.max(8, Math.min(rc.bottom + 4, innerHeight - p.offsetHeight - 10)) + 'px';
    const mName = () => ST.machines.find(m => m.key === Interfaz.$('#pp_m').value).name;
    const refresh = from => {
      const mk = Interfaz.$('#pp_m').value,
        mn = mName();
      let se = Interfaz.$('#pp_se').value.trim(),
        pt = Interfaz.$('#pp_pt').value.trim();
      // si escriben la PT primero, la SE sale de DATOS
      if (from === 'pt' && pt && D.refs[pt] && D.refs[pt].se != null && String(D.refs[pt].se) !== se) {
        se = String(D.refs[pt].se);
        Interfaz.$('#pp_se').value = se;
      }
      // SE de la máquina (las que tienen alguna hija con velocidad en esa máquina) primero
      const seList = Object.values(D.ses).sort(
        (a, b) => b.maq.includes(mk) - a.maq.includes(mk) || String(a.se).localeCompare(String(b.se))
      );
      Interfaz.$('#pp_sel').innerHTML = seList
        .slice(0, 400)
        .map(
          x =>
            `<option value="${Interfaz.esc(x.se)}">${Interfaz.esc(x.desc || '')}${x.maq.includes(mk) ? '' : ' · otra máquina'}</option>`
        )
        .join('');
      const S = D.ses[se];
      const hijas = S ? S.hijas : [];
      Interfaz.$('#pp_ptl').innerHTML = hijas
        .map(r => {
          const R = D.refs[r];
          return `<option value="${Interfaz.esc(r)}">${Interfaz.esc(R.desc)}${R.vel[mk] ? '' : ' · sin velocidad en ' + Interfaz.esc(mn)}${String(r) === String(se) ? ' · = SE, sin corte' : ''}</option>`;
        })
        .join('');
      if (from === 'se' && S && !hijas.map(String).includes(pt)) {
        pt = hijas.length === 1 ? String(hijas[0]) : '';
        Interfaz.$('#pp_pt').value = pt;
      }
      // OP sugeridas por la ZP
      const it = (ST.ses.find(x => x.key === mk) || {items: []}).items.find(x => String(x.se) === se);
      const ops = it ? it.ops : [];
      Interfaz.$('#pp_opl').innerHTML = ops
        .map(
          o =>
            `<option value="${Interfaz.esc(o.op)}">${Interfaz.esc(o.estado)} · total ${Interfaz.fmtN(o.total)} · faltan ${Interfaz.fmtN(o.faltante)}</option>`
        )
        .join('');
      // panel de DATOS
      const R = D.refs[pt],
        SE = D.refs[se] || null,
        kg = parseFloat(String(Interfaz.$('#pp_kg').value).replace(/\./g, '').replace(',', '.')) || 0;
      const warn = [],
        ok = [];
      if (!pt) warn.push('Escribe la referencia PT (hija).');
      else if (!R) warn.push(`La PT <b>${Interfaz.esc(pt)}</b> no está en la hoja DATOS.`);
      if (se && !S && !D.refs[se])
        warn.push(`La SE <b>${Interfaz.esc(se)}</b> no aparece en DATOS como semielaborado.`);
      if (R && se && R.se != null && String(R.se) !== se)
        warn.push(
          `Según DATOS la PT ${Interfaz.esc(pt)} sale de la SE <b>${Interfaz.esc(R.se)}</b>, no de la ${Interfaz.esc(se)}.`
        );
      const v = R ? R.vel[mk] : null;
      if (R && !v) {
        const otras = Object.keys(R.vel)
          .map(k => ST.machines.find(m => m.key === k)?.name)
          .filter(Boolean);
        warn.push(
          `DATOS no tiene velocidad de esta PT en ${Interfaz.esc(mn)}: no se podrá calcular su duración.${otras.length ? ' Sí corre en: ' + otras.map(Interfaz.esc).join(', ') + '.' : ''}`
        );
      }
      if (ops.length)
        ok.push(
          `OP de SAP para ${Interfaz.esc(se)} en ${Interfaz.esc(mn)}: ${ops.map(o => `<b>${Interfaz.esc(o.op)}</b> (${Interfaz.esc(o.estado)}, faltan ${Interfaz.fmtN(o.faltante)})`).join(', ')}`
        );
      const durMin = v && v[1] ? kg / v[1] : null;
      const row = (l, x) => `<div class="dr"><span>${l}</span><b>${x ?? '—'}</b></div>`;
      Interfaz.$('#pp_info').innerHTML = `<div class="dh">Hoja DATOS</div>
        ${R ? `<div class="dt">${Interfaz.esc(R.desc)}</div>` : ''}
        ${row('Descripción SE', Interfaz.esc((SE && SE.desc) || (R && R.desc_se) || (S && S.desc) || '—'))}
        ${row('Tipo de material', Interfaz.esc((R && R.tipo) || (SE && SE.tipo) || '—'))}
        ${row('%ME', R && R.me != null ? Interfaz.fmtN(R.me * (R.me < 1 ? 100 : 1), 1) + ' %' : '—')}
        ${row('Embalaje (und/kg)', R && R.emb != null ? Interfaz.fmtN(R.emb, 2) : '—')}
        ${row('Velocidad nominal', v && v[0] ? Interfaz.fmtN(v[0], 2) + ' kg/min' : '—')}
        ${row('Velocidad real', v && v[1] ? Interfaz.fmtN(v[1], 2) + ' kg/min' : '—')}
        ${row('Duración estimada', durMin ? (durMin >= 1440 ? Interfaz.fmtN(durMin / 1440, 1) + ' días' : Interfaz.fmtN(durMin / 60, 1) + ' h') : '—')}
        ${row('Unidades aprox.', R && R.emb && kg ? Interfaz.fmtN(kg * R.emb) : '—')}
        ${S && S.hijas.length ? `<div class="dr"><span>Hijas de la SE</span><b>${S.hijas.length}</b></div>` : ''}
        ${warn.map(w => `<div class="dw"><i class="sev warn"></i>${w}</div>`).join('')}${ok.map(w => `<div class="dok">${w}</div>`).join('')}`;
    };
    refresh();
    Interfaz.$('#pp_m').onchange = () => refresh();
    Interfaz.$('#pp_se').oninput = () => refresh('se');
    Interfaz.$('#pp_pt').oninput = () => refresh('pt');
    Interfaz.$('#pp_kg').oninput = () => refresh();
    setTimeout(() => (ptIni ? Interfaz.$('#pp_kg') : Interfaz.$('#pp_se')).focus(), 30);
    const close = () => {
      p.hidden = true;
      p.classList.remove('wide');
    };
    Interfaz.$('#pp_x').onclick = close;
    Interfaz.$('#pp_ok').onclick = () => {
      const mk = Interfaz.$('#pp_m').value,
        pos = Interfaz.$('#pp_pos').value,
        m = Interfaz.mach(mk);
      const pt = Interfaz.$('#pp_pt').value.trim(),
        se = Interfaz.$('#pp_se').value.trim();
      if (!pt) return Interfaz.toast('Falta la referencia PT (hija)', true);
      if (!Interfaz.$('#pp_kg').value.trim()) return Interfaz.toast('Faltan los kg', true);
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
        !confirm(
          `DATOS no tiene velocidad de la PT ${pt} en ${m.name}; la orden quedará sin duración. ¿Agregarla igual?`
        )
      )
        return;
      const to_list = pos === 'parked' ? 'parked' : 'active';
      const index = pos === 'start' ? 0 : pos === 'parked' ? m.parked.length : m.active.length;
      const base = {
        machine: mk,
        to_list,
        index,
        ref: pt,
        kg: Interfaz.$('#pp_kg').value,
        op_sap: Interfaz.$('#pp_op').value
      };
      close();
      if (cfg.pedUid)
        Interfaz.op({op: 'ped_program', uid: cfg.pedUid, ...base}).then(
          st => st && Interfaz.toast(`Agregado a ${m.name}`)
        );
      else
        Interfaz.op({
          op: 'add',
          ...base,
          oc: Interfaz.$('#pp_oc').value,
          cliente: Interfaz.$('#pp_cl').value,
          fecha_entrega: Interfaz.$('#pp_ent').value
        }).then(st => st && Interfaz.toast(`Agregado a ${m.name}`));
    };
    Interfaz.$$('#pop input').forEach(
      i =>
        (i.onkeydown = e => {
          if (e.key === 'Enter' && !e.target.list) Interfaz.$('#pp_ok').click();
          if (e.key === 'Escape') close();
        })
    );
  }

  /** Máquinas que pueden hacer una referencia (las que tienen velocidad para ella primero). */
  static machinesFor(ref) {
    const s = String(ref);
    return ST.machines.map(m => ({key: m.key, name: m.name, ok: m.refs.includes(s)})).sort((a, b) => b.ok - a.ok);
  }

  /** Celda con la barra de avance (kg reales ÷ programados) y botón de cerrar/reabrir. */
  static progressCell(o, withBtn) {
    if (withBtn === 'edit')
      return Interfaz.progressCell(o, true).replace(
        '<td class="avance">',
        `<td class="avance ed" data-key="rt|${o.uid}|kg|" data-k="rt" data-u="${o.uid}" data-f="kg" data-d="" data-t="num" data-v="${o.kg_real || ''}" title="Clic para digitar la producción real total (se reparte en los días programados)">`
      );
    const pct = o.avance == null ? null : o.avance * 100;
    const cls = o.closed ? 'closed' : pct >= 99.5 ? 'done' : pct > 0 ? 'run' : '';
    const bar = `<span class="pbar ${cls}" title="${o.closed ? `Cerrada el ${Interfaz.fmtD(o.closed.at)} · programado original ${Interfaz.fmtN(o.closed.kg_prog)} kg` : `Real ${Interfaz.fmtN(o.kg_real)} de ${Interfaz.fmtN(o.kg)} kg`}"><span style="width:${Math.min(100, pct || 0)}%"></span></span><b class="pp">${pct == null ? '' : Interfaz.fmtN(pct, 0) + '%'}</b>`;
    const btn = !withBtn
      ? ''
      : o.closed
        ? `<button class="small ghost" data-reopen="${o.uid}" title="Reabrir: vuelve a la cantidad programada original">Reabrir</button>`
        : o.kg_real > 0
          ? `<button class="small" data-close="${o.uid}" title="Cerrar la orden con lo producido (adelanto / faltante)">Cerrar</button>`
          : '';
    return `<td class="avance">${bar}${o.closed ? '<span class="tag info">cerrada</span>' : ''}${btn}</td>`;
  }

  /** Conecta los botones de cerrar/reabrir orden. */
  static bindProgress() {
    Interfaz.$$('[data-close]').forEach(
      b =>
        (b.onclick = e => {
          e.stopPropagation();
          const f = Interfaz.findOrder(b.dataset.close);
          if (
            confirm(
              `¿Cerrar la orden ${f.o.ref}?\nProgramado: ${Interfaz.fmtN(f.o.kg)} kg · Real: ${Interfaz.fmtN(f.o.kg_real)} kg\nLa cantidad programada pasa a ${Interfaz.fmtN(f.o.kg_real)} kg y las órdenes siguientes se recalculan.`
            )
          ) {
            V.flash = f.o.uid;
            Interfaz.op({op: 'close', uid: f.o.uid});
          }
        })
    );
    Interfaz.$$('[data-reopen]').forEach(
      b =>
        (b.onclick = e => {
          e.stopPropagation();
          V.flash = b.dataset.reopen;
          Interfaz.op({op: 'reopen', uid: b.dataset.reopen});
        })
    );
  }

  /** Barra lateral: archivo abierto, ZP11N2 cargada y pedidos. */
  static renderSide() {
    const z = ST.zp;
    Interfaz.$('#zpInfo').textContent = z
      ? `${z.file}${z.fecha ? ' · ' + Interfaz.fmtD(z.fecha, false) : ''}`
      : 'Sin cargar';
    Interfaz.$('#srcZp').classList.toggle('ok', !!z);
    if (!z) {
      Interfaz.$('#zpMore').innerHTML = '';
      return;
    }
    let c = {total: 0, vinc: 0, pend: 0, sin: 0, directas: 0, same: 0, sameP: 0};
    for (const rows of Object.values(z.byMach))
      for (const r of rows) {
        if (r.same) {
          c.same++;
          if (Math.abs(r.libre) > 0.5) c.sameP++;
        } else if (!r.children.length && r.sameCand && r.producido > 0) c.sameP++;
        c.total++;
        if (r.children.length) c.vinc++;
        else c.sin++;
        if (r.children.length && Math.abs(r.libre) > 0.5) {
          c.pend++;
          if (r.directa) c.directas++;
        }
      }
    Interfaz.$('#zpMore').innerHTML =
      `<div class="kv"><span>${z.modo === 'info' ? 'Madres por máquina' : 'Órdenes SE'}</span><b>${c.total}</b></div>
      <div class="kv"><span>${z.modo === 'info' ? 'Con pedidos en el programa' : 'Vinculadas al programa'}</span><b>${c.vinc}</b></div>
      <div class="kv"><span>Por asignar a hijas</span><b>${c.pend ? `<a href="#" id="zpGoPend" class="tag warn">${c.pend}</a>` : '0'}</b></div>
      <div class="kv"><span>Sin hijas en el programa</span><b>${c.sin}</b></div>
      <div class="kv"><span>Madre = hija (sin corte)</span><b>${c.same}</b></div>
      ${c.directas ? `<button class="small" id="zpTakeAll" title="Reemplaza el real del GANTT por lo de SAP en las órdenes sin desglose">${z.modo === 'info' ? 'Tomar producción en' : 'Tomar SAP en'} ${c.directas} sin desglose</button>` : ''}`;
    if (Interfaz.$('#zpGoPend'))
      Interfaz.$('#zpGoPend').onclick = e => {
        e.preventDefault();
        V.tab = 'feed';
        V.feed.view = 'sap';
        V.feed.filt = 'pend';
        V.feed.filtUser = true;
        Interfaz.render();
      };
    if (Interfaz.$('#zpSameAll')) Interfaz.$('#zpSameAll').onclick = () => Interfaz.op({op: 'zp_same'});
    if (Interfaz.$('#zpTakeAll'))
      Interfaz.$('#zpTakeAll').onclick = () => {
        if (
          confirm(
            'En esas órdenes la producción real del GANTT pasa a ser el total que reporta SAP (se conserva el patrón diario de la planta).\nOjo: SAP suele ir atrasado en los últimos días; si una orden está en curso, el GANTT puede tener el dato más reciente.\n¿Continuar? (se puede deshacer)'
          )
        )
          Interfaz.op({op: 'zp_take', all: true});
      };
  }

  /** Ventana con la base de datos (hoja DATOS) del programa: maestro y velocidades, con buscador. */
  static verDatos() {
    const rows = Engine.baseDatos();
    const maqs = [...new Set(rows.flatMap(r => r.maquinas.map(x => x.maquina)))].sort();
    const fila = r => {
      const v = Object.fromEntries(r.maquinas.map(x => [x.maquina, x]));
      return `<tr data-q="${Interfaz.esc([r.ref, r.desc, r.se, r.desc_se].join(' ').toLowerCase())}"><td><b>${Interfaz.esc(r.ref)}</b></td><td class="small">${Interfaz.esc(r.desc)}</td>
        <td>${Interfaz.esc(r.se ?? '')}</td><td class="small muted">${Interfaz.esc(r.desc_se)}</td><td class="num">${r.me != null ? Interfaz.fmtN(r.me * (r.me <= 1 ? 100 : 1), 1) + '%' : ''}</td>
        ${maqs.map(m => `<td class="num">${v[m] ? Interfaz.fmtN(v[m].real, 2) : '<span class="muted">—</span>'}</td>`).join('')}</tr>`;
    };
    Interfaz.modal(`<div class="dbwin"><div class="dbhead"><div><h3>Base de datos (DATOS)</h3>
        <div class="small muted">${rows.length} referencias leídas de la hoja DATOS del programa · velocidad real en kg/min por máquina (columna P)</div></div>
        <button class="icon" data-close title="Cerrar">✕</button></div>
      <input id="dbQ" class="dbq" placeholder="Buscar referencia, descripción o semielaborado…">
      <div class="dbscroll"><table class="xl"><thead><tr class="only"><th>Referencia</th><th>Descripción</th><th>Semielaborado</th><th>Descripción SE</th><th class="num">%ME</th>
        ${maqs.map(m => `<th class="num">${Interfaz.esc(m)}</th>`).join('')}</tr></thead><tbody>${rows.map(fila).join('')}</tbody></table></div></div>`);
    Interfaz.$('#dbQ').oninput = e => {
      const q = e.target.value.trim().toLowerCase();
      Interfaz.$$('.dbscroll tbody tr').forEach(tr => (tr.hidden = q && !tr.dataset.q.includes(q)));
    };
    setTimeout(() => Interfaz.$('#dbQ').focus());
  }

  /** Lista de alertas del programa filtrada por nivel. */
  static renderIssues() {
    const show = Object.fromEntries(Interfaz.$$('.issuefilter input').map(i => [i.dataset.lv, i.checked]));
    const list = ST.issues.filter(i => show[i.nivel]);
    Interfaz.$('#issues').innerHTML = list.length
      ? list
          .map(
            i =>
              `<li class="${i.nivel}" ${i.uid ? `data-uid="${i.uid}"` : ''}><b>${Interfaz.esc(i.maq)}</b>${Interfaz.esc(i.msg)}</li>`
          )
          .join('')
      : '<li class="info">Sin observaciones.</li>';
    Interfaz.$$('#issues li[data-uid]').forEach(li => (li.onclick = () => Pedidos.gotoOrder(li.dataset.uid)));
  }

  /** Menú de escenarios: cargar, guardar, comparar y eliminar. */
  static renderScenMenu() {
    Interfaz.$('#scenMenu').innerHTML =
      ST.scenarios
        .map(
          s =>
            `<div class="it"><span data-load="${s.id}">${s.name === ST.active_scenario ? '● ' : '○ '}${Interfaz.esc(s.name)}</span>${s.id !== 'base' ? `<button class="small ghost" data-del="${s.id}" title="Borrar">✕</button>` : ''}</div>`
        )
        .join('') +
      `<hr><div class="it" data-save="1"><span>Guardar el programa actual como escenario…</span></div><div class="it" data-cmp="1"><span>Comparar escenarios…</span></div>`;
    Interfaz.$$('#scenMenu [data-load]').forEach(
      el =>
        (el.onclick = () => {
          Interfaz.$('#scenMenu').classList.remove('open');
          Interfaz.run(Interfaz.api('/api/scenario/load', {id: el.dataset.load}));
        })
    );
    Interfaz.$$('#scenMenu [data-del]').forEach(
      el =>
        (el.onclick = e => {
          e.stopPropagation();
          if (confirm('¿Borrar este escenario?'))
            Interfaz.run(Interfaz.api('/api/scenario/delete', {id: el.dataset.del}));
        })
    );
    Interfaz.$('#scenMenu [data-save]').onclick = () => {
      Interfaz.$('#scenMenu').classList.remove('open');
      const n = prompt('Nombre del escenario (p. ej. «Adelantar pedido urgente CO50»):');
      if (n)
        Interfaz.run(Interfaz.api('/api/scenario/save', {name: n})).then(() =>
          Interfaz.toast(`Escenario «${n}» guardado`)
        );
    };
    Interfaz.$('#scenMenu [data-cmp]').onclick = async () => {
      Interfaz.$('#scenMenu').classList.remove('open');
      try {
        const rows = await Interfaz.api('/api/scenario/compare');
        const names = ST.machines.map(m => m.name);
        Interfaz.modal(
          `<h3>Comparar escenarios</h3><div class="scroller"><table class="xl"><thead><tr class="only"><th>Escenario</th><th class="num">Órdenes tarde</th><th class="num">Errores</th>${names.map(n => `<th class="num">${Interfaz.esc(n)}<br><span class="muted">kg mes · fin</span></th>`).join('')}</tr></thead><tbody>` +
            rows
              .map(
                r =>
                  `<tr><td><b>${Interfaz.esc(r.name)}</b></td><td class="num">${r.atrasadas}</td><td class="num">${r.errores}</td>${names
                    .map(n => {
                      const x = r.maquinas[n];
                      return `<td class="num">${Interfaz.fmtN(x.kg_mes)}<br><span class="muted">${Interfaz.fmtD(x.fin)}</span></td>`;
                    })
                    .join('')}</tr>`
              )
              .join('') +
            `</tbody></table></div><div class="modalbtns"><button data-close>Cerrar</button></div>`
        );
      } catch (e) {
        Interfaz.toast(e.message, true);
      }
    };
  }
}

/** Meses abreviados. */
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Días abreviados. */
const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/**
 * Estado que entrega el motor (Engine.state()): máquinas, órdenes, indicadores, alertas… Se reemplaza
 * completo con cada operación.
 */
let ST = null;

/** Estado de la vista: hoja activa, máquina filtrada, selección, filtros de cada hoja. */
const V = {
  tab: 'gantt',
  mach: 'all',
  sel: null,
  flash: null,
  gantt: {real: true, dayw: 46, full: false},
  feed: {only: true, open: {}, q: '', view: null, sopen: {}},
  ped: {q: '', estado: '', centro: '', sort: 'mes', maq: '', mes: ''}
};
let pendingEdit = null; // celda que se abre después de re-dibujar (Enter / Tab)

/** Temporizador del aviso "procesando". */
let busyT;

/** Temporizador del mensaje breve. */
let toastT;

Interfaz.$('#modal').onmousedown = e => {
  if (e.target.id === 'modal') Interfaz.closeModal();
};

/** Colores asignados por clave. */
const famColor = {};

/** Hojas: título y subtítulo del encabezado de la página. */
const HOJAS = {
  mot: ['MOT · tiempo disponible', 'Minutos disponibles por día y paros de cada máquina (columna MOT DISP. de MOVIMIENTOS)'],
  gantt: ['Gantt de producción', 'Secuencia por máquina con lo programado y lo real'],
  prop: ['Propuesta de secuencia', 'Primero lo planeado, luego lo urgente que quepa por capacidad'],
  ped: ['Pedidos de clientes', 'Pedidos de la hoja PEDIDOS CLIENTES por máquina y estado'],
  mov: ['Movimientos', 'Órdenes del programa con sus datos de la hoja MOVIMIENTOS'],
  feed: ['Alimentación', 'Producción de la planta repartida entre las órdenes del programa'],
  cumpl: ['Cumplimiento', 'Programa contra real y producción esperada al corte'],
  seg: ['Seguimiento y alertas', 'Posición de cada máquina frente al plan del mes'],
  sa: ['Schedule Adherence', 'Órdenes que terminan dentro de ±10 % y a tiempo, por semana'],
  cdi: ['Programado al CDI', 'Kilos programados por día y máquina'],
  hist: ['Historial', 'Cambios, cortes por día y programas guardados en este equipo']
};
const MESES_LARGOS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre'
];

/** Celda que se está editando. */
let editing = null;

document.addEventListener('click', e => {
  // celdas editables fuera de filas arrastrables
  const td = e.target.closest('td.ed');
  if (!td || td.classList.contains('editing') || td.closest('tr[data-drag]')) return;
  Interfaz.openEditor(td);
});

// Filas: tr[data-uid][data-idx] dentro de tbody[data-mkey][data-list]
const DRAG = {st: null};
document.addEventListener('pointerdown', e => {
  if (e.button !== 0 || DRAG.st) return;
  const tr = e.target.closest('tr[data-uid][data-drag]');
  if (!tr || e.target.closest('input,button,select,.editing,a')) return;
  const s = (DRAG.st = {
    tr,
    uid: tr.dataset.uid,
    x: e.clientX,
    y: e.clientY,
    started: false,
    td: e.target.closest('td')
  });
  tr.classList.add('holding');
  s.timer = setTimeout(() => Interfaz.startDrag(s, s.x, s.y), 260); // mantener el clic ~0,25 s
});
document.addEventListener('pointermove', e => {
  const s = DRAG.st;
  if (!s) return;
  if (!s.started) {
    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6) Interfaz.startDrag(s, e.clientX, e.clientY);
    else return;
  }
  Interfaz.moveDrag(s, e.clientX, e.clientY);
});
document.addEventListener('pointerup', () => {
  const s = DRAG.st;
  if (!s) return;
  DRAG.st = null;
  clearTimeout(s.timer);
  s.tr.classList.remove('holding');
  if (!s.started) {
    // fue un clic normal: seleccionar y editar
    Interfaz.selectRow(s.uid);
    if (s.td && s.td.classList.contains('ed')) Interfaz.openEditor(s.td);
    return;
  }
  Interfaz.finishDrag(s, true);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && DRAG.st && DRAG.st.started) {
    const s = DRAG.st;
    DRAG.st = null;
    s.tr.classList.remove('holding');
    Interfaz.finishDrag(s, false);
  }
});

document.addEventListener('contextmenu', e => {
  const tr = e.target.closest('tr[data-uid][data-drag]');
  if (!tr) return;
  e.preventDefault();
  Interfaz.selectRow(tr.dataset.uid);
  Interfaz.orderMenu(e.clientX, e.clientY, tr.dataset.uid);
});

document.addEventListener('mousedown', e => {
  if (!e.target.closest('#ctx')) Interfaz.$('#ctx').hidden = true;
  if (!e.target.closest('.dropdown')) Interfaz.$('#scenMenu').classList.remove('open');
  if (!e.target.closest('#pop') && !e.target.closest('[data-pop]')) Interfaz.$('#pop').hidden = true;
});

/** Datos del maestro (se piden al motor una sola vez). */
let DATOS = null;

Interfaz.$('#zpLoadBtn').onclick = () => Interfaz.$('#zpFileInput').click();
Interfaz.$('#pedImpBtn').onclick = () => Interfaz.$('#pedFileInput').click();
Interfaz.$('#navToggle').onclick = () => {
  document.body.classList.toggle('navmin');
  Interfaz.$('#navToggle').textContent = document.body.classList.contains('navmin') ? '⟩' : '⟨';
  try {
    localStorage.setItem('pmp_navmin', document.body.classList.contains('navmin') ? '1' : '');
  } catch (e) {}
};
try {
  if (localStorage.getItem('pmp_navmin')) {
    document.body.classList.add('navmin');
    Interfaz.$('#navToggle').textContent = '⟩';
  }
} catch (e) {}
Interfaz.$('#zpFileInput').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const fd = new FormData();
  fd.append('file', f);
  const st = await Interfaz.run(Interfaz.api('/api/zp', fd), 'Leyendo la producción…');
  if (st) {
    Interfaz.toast(st.log[st.log.length - 1].desc);
    V.feed.view = 'sap';
    V.tab = 'feed';
    Interfaz.render();
  }
};

Interfaz.$('#dbBtn').onclick = Interfaz.verDatos;

Interfaz.$$('.issuefilter input').forEach(i => (i.onchange = Interfaz.renderIssues));
Interfaz.$('#btnIssues').onclick = () => (Interfaz.$('#drawer').hidden = !Interfaz.$('#drawer').hidden);
Interfaz.$('#drawerClose').onclick = () => (Interfaz.$('#drawer').hidden = true);

Interfaz.$('#btnScen').onclick = e => {
  e.stopPropagation();
  Interfaz.$('#scenMenu').classList.toggle('open');
};
Interfaz.$('#btnLog').onclick = () => {
  Interfaz.modal(`<h3>Registro de cambios (${ST.log.length})</h3><p class="muted small">Escenario: ${Interfaz.esc(ST.active_scenario)}</p>
    <div class="scroller" style="max-height:60vh"><table class="xl"><thead><tr class="only"><th>#</th><th>Hora</th><th>Cambio</th></tr></thead><tbody>${ST.log.map((x, i) => `<tr><td>${i + 1}</td><td>${Interfaz.esc(x.t)}</td><td style="white-space:normal">${Interfaz.esc(x.desc)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Sin cambios todavía.</td></tr>'}</tbody></table></div>
    <div class="modalbtns"><button id="btnResetAll">Volver al archivo original</button><button data-close>Cerrar</button><button class="primary" id="btnLogX">Descargar registro (.xlsx)</button></div>`);
  Interfaz.$('#btnLogX').onclick = async () => {
    Interfaz.download(await Engine.logXlsx(), ST.file.replace(/\.[^.]+$/, '') + '_registro_cambios.xlsx');
  };
  Interfaz.$('#btnResetAll').onclick = () => {
    if (confirm('¿Descartar todos los cambios y volver al archivo original? (se puede deshacer)')) {
      Interfaz.closeModal();
      Interfaz.op({op: 'reset'});
    }
  };
};
