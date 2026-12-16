/**
 * @modulo interfaz/arrastrar-ordenes.js
 *
 * Arrastrar órdenes manteniendo el clic para cambiar la secuencia.
 *
 * Define: DRAG, startDrag, moveDrag, finishDrag, dropOn, selectRow
 * Usa:    interfaz/api-y-mensajes.js, interfaz/celdas-editables.js, interfaz/estado.js,
 *         interfaz/utilidades.js, motor/constantes-del-modelo.js
 */
'use strict';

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
  s.timer = setTimeout(() => startDrag(s, s.x, s.y), 260); // mantener el clic ~0,25 s
});
document.addEventListener('pointermove', e => {
  const s = DRAG.st;
  if (!s) return;
  if (!s.started) {
    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6) startDrag(s, e.clientX, e.clientY);
    else return;
  }
  moveDrag(s, e.clientX, e.clientY);
});
document.addEventListener('pointerup', () => {
  const s = DRAG.st;
  if (!s) return;
  DRAG.st = null;
  clearTimeout(s.timer);
  s.tr.classList.remove('holding');
  if (!s.started) {
    // fue un clic normal: seleccionar y editar
    selectRow(s.uid);
    if (s.td && s.td.classList.contains('ed')) openEditor(s.td);
    return;
  }
  finishDrag(s, true);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && DRAG.st && DRAG.st.started) {
    const s = DRAG.st;
    DRAG.st = null;
    s.tr.classList.remove('holding');
    finishDrag(s, false);
  }
});

/** Empieza el arrastre después de sostener el clic. */
function startDrag(s, x, y) {
  if (s.started || DRAG.st !== s) return;
  clearTimeout(s.timer);
  s.started = true;
  if (editing) cancelEditor(editing);
  s.rows = $$(`tr[data-uid="${s.uid}"]`, s.tr.closest('tbody'));
  s.rows.forEach(r => r.classList.add('drag-src'));
  const g = document.createElement('div');
  g.className = 'ghost';
  const w = Math.min(s.tr.getBoundingClientRect().width, 900);
  g.innerHTML = `<table class="xl" style="width:${w}px"><tbody>${s.tr.outerHTML}</tbody></table>`;
  document.body.appendChild(g);
  s.ghost = g;
  document.body.classList.add('dragging');
  moveDrag(s, x, y);
}

/** Mueve el "fantasma" y muestra la línea de destino. */
function moveDrag(s, x, y) {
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
  const line = $('#dropLine');
  s.target = null;
  $$('.block.droptarget').forEach(b => b.classList.remove('droptarget'));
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
    const rows = $$(`tr[data-uid="${tr.dataset.uid}"]`, tb);
    const top = rows[0].getBoundingClientRect().top,
      bot = rows[rows.length - 1].getBoundingClientRect().bottom;
    after = y > (top + bot) / 2;
    index = +tr.dataset.idx + (after ? 1 : 0);
    refRow = after ? rows[rows.length - 1] : rows[0];
  } else if (tr && tr.dataset.dropidx !== undefined) {
    index = tr.dataset.dropidx === 'end' ? mach(mkey)[list].length : +tr.dataset.dropidx;
    refRow = tr;
    after = tr.dataset.dropidx !== 'end' && tr.classList.contains('gaprow');
  } else {
    index = mach(mkey)[list].length;
    refRow = $$('tr', tb).pop();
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
function finishDrag(s, apply) {
  $('#dropLine').hidden = true;
  document.body.classList.remove('dragging');
  $$('.block.droptarget').forEach(b => b.classList.remove('droptarget'));
  if (s.ghost) s.ghost.remove();
  (s.rows || []).forEach(r => r.classList.remove('drag-src'));
  if (apply && s.target) dropOn(s.uid, s.target.mkey, s.target.list, s.target.index);
}

/** Mueve la orden a la máquina, lista y posición de destino. */
function dropOn(uid, mkey, list, index) {
  const f = findOrder(uid);
  if (!f) return;
  if (f.m.key === mkey && f.list === list && f.i < index) index -= 1;
  if (f.m.key === mkey && f.list === list && f.i === index) return;
  V.flash = uid;
  V.sel = uid;
  op({op: 'move', uid, to_machine: mkey, to_list: list, index});
}

/** Selecciona una fila. */
function selectRow(uid) {
  V.sel = uid;
  $$('tr.sel').forEach(r => r.classList.remove('sel'));
  $$(`tr[data-uid="${uid}"]`).forEach(r => r.classList.add('sel'));
}
