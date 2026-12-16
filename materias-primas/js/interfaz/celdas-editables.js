/**
 * @modulo interfaz/celdas-editables.js
 *
 * Celdas editables (Enter / Tab / Esc).
 *
 * Define: ed, editing, openEditor, cancelEditor, nextCell, commitEditor
 * Usa:    interfaz/api-y-mensajes.js, interfaz/utilidades.js
 */
'use strict';

// kind: o=orden, r=real, p=pedido, f=plan alimentación, c=calendario, paro
function ed(kind, u, f, value, display, opt = {}) {
  const key = `${kind}|${u}|${f}|${opt.d || ''}`;
  const cls = ['ed', opt.cls || '', value === null || value === undefined || value === '' ? 'blank' : ''].join(' ');
  return `<td class="${cls}" data-key="${esc(key)}" data-k="${kind}" data-u="${esc(u)}" data-f="${f}" data-d="${opt.d || ''}" data-t="${opt.t || 'text'}" data-v="${esc(value ?? '')}" ${opt.style ? `style="${opt.style}"` : ''} ${opt.title ? `title="${esc(opt.title)}"` : ''}>${display ?? esc(value ?? '')}</td>`;
}

/** Celda que se está editando. */
let editing = null;

/** Convierte una celda en campo de edición. */
function openEditor(td) {
  if (editing) commitEditor(editing, null);
  const t = td.dataset.t;
  let v = td.dataset.v;
  if (t === 'date') v = isoDay(v);
  td.classList.add('editing');
  td.dataset.html = td.innerHTML;
  td.innerHTML = `<input type="${t === 'date' ? 'date' : 'text'}" value="${esc(v)}">`;
  const inp = td.firstChild;
  inp.focus();
  if (t !== 'date') inp.select();
  editing = td;
  inp.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEditor(td, 'down');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commitEditor(td, e.shiftKey ? 'left' : 'right');
    } else if (e.key === 'Escape') {
      cancelEditor(td);
    }
  };
  inp.onblur = () => {
    if (editing === td) commitEditor(td, null);
  };
}
document.addEventListener('click', e => {
  // celdas editables fuera de filas arrastrables
  const td = e.target.closest('td.ed');
  if (!td || td.classList.contains('editing') || td.closest('tr[data-drag]')) return;
  openEditor(td);
});

/** Cancela la edición (Esc). */
function cancelEditor(td) {
  td.classList.remove('editing');
  td.innerHTML = td.dataset.html;
  editing = null;
}

/** Celda editable siguiente o anterior (Tab / Mayús+Tab). */
function nextCell(td, dir) {
  const all = $$('td.ed', td.closest('table'));
  const i = all.indexOf(td);
  if (dir === 'right') return all[i + 1];
  if (dir === 'left') return all[i - 1];
  if (dir === 'down')
    return all
      .slice(i + 1)
      .find(x => x.dataset.f === td.dataset.f && x.dataset.d === td.dataset.d && x.dataset.k === td.dataset.k);
}

/** Guarda lo digitado como operación "edit" y pasa a la siguiente celda si se pidió. */
function commitEditor(td, dir) {
  if (!td.classList.contains('editing')) return;
  const val = td.firstChild.value.trim();
  const old = td.dataset.t === 'date' ? isoDay(td.dataset.v) : td.dataset.v;
  const nxt = dir ? nextCell(td, dir) : null;
  editing = null;
  td.classList.remove('editing');
  td.innerHTML = td.dataset.html;
  if (val === old) {
    if (nxt) openEditor(nxt);
    return;
  }
  if (nxt) pendingEdit = nxt.dataset.key;
  const {k, u, f, d} = td.dataset;
  if (k === 'o') op({op: 'edit', uid: u, field: f, value: val});
  else if (k === 'r') op({op: 'real', uid: u, date: d, value: val});
  else if (k === 'p') op({op: 'ped_edit', uid: u, field: f, value: val});
  else if (k === 'f') op({op: 'feed_set', ref: u, field: f, value: val});
  else if (k === 'c') op({op: 'calendar', machine: u, date: d, minutes: val});
  else if (k === 'paro') op({op: 'paro', machine: u, dias: val});
  else if (k === 'a') op({op: 'zp_alloc', sap: d, uid: u, kg: val});
  else if (k === 'rt') op({op: 'real_total', uid: u, kg: val});
}
