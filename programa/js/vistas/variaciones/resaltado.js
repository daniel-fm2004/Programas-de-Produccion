/**
 * @modulo vistas/variaciones/resaltado.js
 *
 * Resaltado de las órdenes afectadas por una variación en Movimientos y GANTT.
 *
 * Define: varHLMatch, varBadge, varBanner
 * Usa:    nucleo/estado.js, nucleo/utilidades.js
 */
'use strict';

/**
 * ¿La orden debe resaltarse? (fue tocada por la variación o el día que se está resaltando)
 * Resaltado de variaciones en Movimientos / Gantt
 */
function varHLMatch(o) {
  const H = UI.varHL;
  if (!H || !o.vars) return false;
  return o.vars.some(x => (H.dia && x.dia === H.dia) || (H.vid && x.vid === H.vid));
}

/** Insignia "VAR ±n" con el total de variaciones ejecutadas sobre la orden y su detalle por fecha. */
function varBadge(o) {
  if (!o.vars || !o.vars.length) return '';
  const t = o.vars.reduce((a, x) => a + x.delta, 0);
  const tt = o.vars
    .map(x => {
      const v = S.variaciones.find(y => y.id === x.vid);
      return `${fd(parseLocal(x.dia))}: ${x.delta > 0 ? '+' : ''}${n0(x.delta)} cj${v && v.causa ? ' · ' + v.causa : ''}`;
    })
    .join('\n');
  return ` <span class="vbadge" title="${esc(tt)}">VAR ${t > 0 ? '+' : ''}${n0(t)}</span>`;
}

/** Aviso superior "resaltando variaciones de…" con botón para quitar el resaltado. */
function varBanner() {
  const H = UI.varHL;
  if (!H) return '';
  const n = S.ordenes.filter(varHLMatch).length;
  const v = H.vid ? S.variaciones.find(x => x.id === H.vid) : null;
  return `<div class="vbanner">📌 Resaltando ${v ? `la variación de la ref ${esc(v.ref)}` : `las variaciones hechas el ${fd(parseLocal(H.dia))}`} · ${n} OP <div style="flex:1"></div><button class="btn sm" data-act="varSee" data-to="var">Ver en Variaciones</button><button class="btn sm" data-act="varHLoff">Quitar resaltado</button></div>`;
}
