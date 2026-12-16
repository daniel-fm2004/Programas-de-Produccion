/**
 * @modulo vistas/variaciones/ejecucion.js
 *
 * Ejecutar y revertir una variación sobre las órdenes del programa.
 *
 * Define: varExec, varRevert
 * Usa:    interfaz/modal.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js,
 *         vistas/variaciones/historico.js, vistas/variaciones/volumen.js
 */
'use strict';

/**
 * Ejecuta una variación: a cada orden del reparto le suma sus cajas (sin bajar de 0), marca la orden con la
 * variación (o.vars) para resaltarla, guarda el antes/después y registra el evento.
 *   cajas después = máx(0, cajas antes + cajas de la variación)
 * Avisa si alguna orden queda por debajo de lo ya producido.
 */
function varExec(id) {
  const v = S.variaciones.find(x => x.id === id);
  if (!v) return;
  const items = (v.reparto || [])
    .map(r => ({r, o: S.ordenes.find(o => o.id === r.id) || S.ordenes.find(o => r.op && opKey(o.op) === opKey(r.op))}))
    .filter(x => x.o);
  if (!items.length)
    return toast('La variación no tiene órdenes asignadas en el programa. Use ↻ para repartirla de nuevo.', 4500);
  const warn = items.filter(({r, o}) => (+o.cajas || 0) + r.cajas < C.ord[o.id].prodC).map(({o}) => o.op || o.ref);
  modal({
    title: 'Ejecutar variación',
    ok: 'Ejecutar',
    body: `<p>Se modificarán las cajas programadas en Movimientos y el Gantt:</p><ul>${items.map(({r, o}) => `<li>${esc(maqById(o.maq).nombre)} · ${o.op ? 'OP ' + esc(o.op) : 'sin OP'} ref ${esc(o.ref)}: ${n0(o.cajas)} → <b>${n0(Math.max(0, (+o.cajas || 0) + r.cajas))}</b> cj</li>`).join('')}</ul>
    ${volImpactHtml(items.map(({r, o}) => ({o, cajas: Math.max(0, (+o.cajas || 0) + r.cajas) - (+o.cajas || 0)})))}
    ${warn.length ? `<div class="note warn">Quedan por debajo de lo ya producido: ${warn.map(esc).join(', ')}.</div>` : ''}${items.some(({o}) => S.planX && S.planX[o.maq]) ? '<div class="note" style="margin-top:8px">La máquina pasará a “Plan recalculado (lógica SECUENCIA)”, porque cambian las cantidades frente al Excel.</div>' : ''}`,
    onOk: () => {
      const now = new Date(),
        dia = dkey(now),
        cambios = [];
      mutate(
        () => {
          for (const {r, o} of items) {
            const antes = +o.cajas || 0,
              despues = Math.max(0, antes + r.cajas); // nunca por debajo de 0
            o.cajas = despues;
            o.vars = (o.vars || []).concat([{vid: v.id, dia, delta: despues - antes}]);
            cambios.push({id: o.id, op: o.op, maq: o.maq, ref: o.ref, antes, despues});
          }
          v.estado = 'ejecutada';
          v.aceptada = 'Sí';
          v.ejec = {t: now.toISOString(), cambios};
          v.real = cambios.reduce((a, c) => a + c.despues - c.antes, 0);
          v.ini = cambios.reduce((a, c) => a + c.antes, 0);
        },
        'Variación ejecutada',
        {
          log: () => ({
            tipo: 'Variaciones',
            desc: `Variación ejecutada ref ${v.ref}: ${cambios.map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + n0(c.antes) + ' → ' + n0(c.despues) + ' cj').join(', ')}`,
            maq: v.maq
          })
        }
      );
      vhEvent(
        v,
        'ejecutada',
        cambios
          .map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + n0(c.antes) + ' → ' + n0(c.despues) + ' cj')
          .join(' · '),
        cambios.reduce((a, c) => a + c.despues - c.antes, 0)
      );
      UI.varHL = {dia};
    }
  });
}

/**
 * Revierte una variación ejecutada: devuelve las cajas de cada orden a su valor anterior y la deja
 * "aceptada".
 */
function varRevert(id) {
  const v = S.variaciones.find(x => x.id === id);
  if (!v || !v.ejec) return;
  modal({
    title: 'Revertir variación',
    ok: 'Revertir',
    body: `Las cajas de las OP vuelven a como estaban antes de ejecutar la variación de la ref ${esc(v.ref)} (${(+v.sol > 0 ? '+' : '') + n0(v.sol)} cj). La variación queda “Aceptada” para ejecutarla de nuevo si se requiere.`,
    onOk: () => {
      const dev = (v.ejec.cambios || []).reduce((a, c) => a + c.despues - c.antes, 0),
        det = (v.ejec.cambios || [])
          .map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + n0(c.despues) + ' → ' + n0(c.antes) + ' cj')
          .join(' · ');
      mutate(
        () => {
          for (const c of v.ejec.cambios || []) {
            const o = S.ordenes.find(x => x.id === c.id);
            if (!o) continue;
            o.cajas = Math.max(0, (+o.cajas || 0) - (c.despues - c.antes));
            o.vars = (o.vars || []).filter(x => x.vid !== v.id);
            if (!o.vars.length) delete o.vars;
          }
          v.estado = 'aceptada';
          v.real = '';
          delete v.ejec;
        },
        'Variación revertida',
        {
          log: {
            tipo: 'Variaciones',
            desc: `Variación revertida ref ${v.ref} (${(+v.sol > 0 ? '+' : '') + n0(v.sol)} cj)`,
            maq: v.maq
          }
        }
      );
      vhEvent(v, 'revertida', det, -dev);
    }
  });
}
