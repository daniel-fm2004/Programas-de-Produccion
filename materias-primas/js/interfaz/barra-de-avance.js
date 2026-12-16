/**
 * @modulo interfaz/barra-de-avance.js
 *
 * Barra de avance de una orden.
 *
 * Define: progressCell, bindProgress
 * Usa:    interfaz/api-y-mensajes.js, interfaz/celdas-editables.js, interfaz/estado.js,
 *         interfaz/utilidades.js, motor/constantes-del-modelo.js
 */
'use strict';

/** Celda con la barra de avance (kg reales ÷ programados) y botón de cerrar/reabrir. */
function progressCell(o, withBtn) {
  if (withBtn === 'edit')
    return progressCell(o, true).replace(
      '<td class="avance">',
      `<td class="avance ed" data-key="rt|${o.uid}|kg|" data-k="rt" data-u="${o.uid}" data-f="kg" data-d="" data-t="num" data-v="${o.kg_real || ''}" title="Clic para digitar la producción real total (se reparte en los días programados)">`
    );
  const pct = o.avance == null ? null : o.avance * 100;
  const cls = o.closed ? 'closed' : pct >= 99.5 ? 'done' : pct > 0 ? 'run' : '';
  const bar = `<span class="pbar ${cls}" title="${o.closed ? `Cerrada el ${fmtD(o.closed.at)} · programado original ${fmtN(o.closed.kg_prog)} kg` : `Real ${fmtN(o.kg_real)} de ${fmtN(o.kg)} kg`}"><span style="width:${Math.min(100, pct || 0)}%"></span></span><b class="pp">${pct == null ? '' : fmtN(pct, 0) + '%'}</b>`;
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
function bindProgress() {
  $$('[data-close]').forEach(
    b =>
      (b.onclick = e => {
        e.stopPropagation();
        const f = findOrder(b.dataset.close);
        if (
          confirm(
            `¿Cerrar la orden ${f.o.ref}?\nProgramado: ${fmtN(f.o.kg)} kg · Real: ${fmtN(f.o.kg_real)} kg\nLa cantidad programada pasa a ${fmtN(f.o.kg_real)} kg y las órdenes siguientes se recalculan.`
          )
        ) {
          V.flash = f.o.uid;
          op({op: 'close', uid: f.o.uid});
        }
      })
  );
  $$('[data-reopen]').forEach(
    b =>
      (b.onclick = e => {
        e.stopPropagation();
        V.flash = b.dataset.reopen;
        op({op: 'reopen', uid: b.dataset.reopen});
      })
  );
}
