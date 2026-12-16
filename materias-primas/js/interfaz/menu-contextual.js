/**
 * @modulo interfaz/menu-contextual.js
 *
 * Menú contextual de órdenes.
 *
 * Define: orderMenu, moveRel
 * Usa:    interfaz/api-y-mensajes.js, interfaz/arrastrar-ordenes.js, interfaz/estado.js,
 *         interfaz/utilidades.js, motor/constantes-del-modelo.js
 */
'use strict';

document.addEventListener('contextmenu', e => {
  const tr = e.target.closest('tr[data-uid][data-drag]');
  if (!tr) return;
  e.preventDefault();
  selectRow(tr.dataset.uid);
  orderMenu(e.clientX, e.clientY, tr.dataset.uid);
});

/**
 * Menú contextual de una orden (clic derecho): subir, bajar, mover al inicio / al final / a una posición, pasar a
 * «en espera», programar, cerrar o reabrir, dividir y duplicar.
 */
function orderMenu(x, y, uid) {
  const f = findOrder(uid);
  if (!f) return;
  const {m, list, i, o} = f;
  const c = $('#ctx');
  c.innerHTML = `
    ${list === 'active' ? `<div data-a="up">▲ Subir una posición <span class="muted small">Alt+↑</span></div><div data-a="down">▼ Bajar una posición <span class="muted small">Alt+↓</span></div><div data-a="first">⇈ Mover al inicio</div><div data-a="last">⇊ Mover al final</div><div data-a="pos">Mover a la posición…</div><div data-a="park">Pasar a «en espera»</div>` : `<div data-a="program">Programar al final de la secuencia</div>`}
    <hr>${ST.machines
      .filter(x => x.key !== m.key)
      .map(
        x =>
          `<div data-a="to" data-m="${x.key}">Enviar a ${esc(x.name)}${x.refs.includes(String(o.ref)) ? '' : ' <span class="tag late">sin velocidad</span>'}</div>`
      )
      .join('')}
    <hr>${o.closed ? `<div data-a="reopen">Reabrir orden (volver a ${fmtN(o.closed.kg_prog)} kg)</div>` : o.kg_real > 0 ? `<div data-a="close">✔ Cerrar orden con lo real (${fmtN(o.kg_real)} kg)</div>` : ''}
    <div data-a="split">Dividir la orden…</div><div data-a="dup">Duplicar</div><div data-a="del" style="color:var(--err)">Eliminar</div>`;
  c.style.left = Math.min(x, innerWidth - 260) + 'px';
  c.style.top = Math.min(y, innerHeight - 340) + 'px';
  c.hidden = false;
  $$('div[data-a]', c).forEach(
    d =>
      (d.onclick = () => {
        c.hidden = true;
        const a = d.dataset.a;
        V.flash = uid;
        if (a === 'up') moveRel(uid, -1);
        if (a === 'down') moveRel(uid, 1);
        if (a === 'first') op({op: 'move', uid, to_machine: m.key, to_list: 'active', index: 0});
        if (a === 'last') op({op: 'move', uid, to_machine: m.key, to_list: 'active', index: m.active.length - 1});
        if (a === 'pos') {
          const p = prompt(`Nueva posición (1 a ${m.active.length}):`, i + 1);
          if (p)
            op({
              op: 'move',
              uid,
              to_machine: m.key,
              to_list: 'active',
              index: Math.max(0, Math.min(m.active.length - 1, +p - 1))
            });
        }
        if (a === 'park') op({op: 'move', uid, to_machine: m.key, to_list: 'parked', index: m.parked.length});
        if (a === 'program') op({op: 'move', uid, to_machine: m.key, to_list: 'active', index: m.active.length});
        if (a === 'to') {
          const dm = mach(d.dataset.m);
          op({op: 'move', uid, to_machine: dm.key, to_list: 'active', index: dm.active.length});
        }
        if (a === 'close') op({op: 'close', uid});
        if (a === 'reopen') op({op: 'reopen', uid});
        if (a === 'split') {
          const kg = prompt(`¿Cuántos kg separar de los ${fmtN(o.kg)} kg? (la parte nueva queda justo después)`);
          if (kg) op({op: 'split', uid, kg});
        }
        if (a === 'dup')
          op({
            op: 'add',
            machine: m.key,
            to_list: list,
            index: i + 1,
            ref: o.ref,
            kg: o.kg,
            oc: o.oc,
            cliente: o.cliente,
            fecha_entrega: isoDay(o.fecha_entrega),
            fecha_pedido: isoDay(o.fecha_pedido)
          });
        if (a === 'del' && confirm(`¿Eliminar la orden ${o.ref} de ${fmtN(o.kg)} kg?`)) op({op: 'delete', uid});
      })
  );
}

/** Sube o baja una orden "delta" puestos. */
function moveRel(uid, delta) {
  const f = findOrder(uid);
  if (!f) return;
  const j = f.i + delta;
  if (j < 0 || j >= f.m[f.list].length) return;
  V.flash = uid;
  op({op: 'move', uid, to_machine: f.m.key, to_list: f.list, index: j});
}
document.addEventListener('mousedown', e => {
  if (!e.target.closest('#ctx')) $('#ctx').hidden = true;
  if (!e.target.closest('.dropdown')) $('#scenMenu').classList.remove('open');
  if (!e.target.closest('#pop') && !e.target.closest('[data-pop]')) $('#pop').hidden = true;
});
