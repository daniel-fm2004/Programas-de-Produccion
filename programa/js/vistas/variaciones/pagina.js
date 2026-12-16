/**
 * @modulo vistas/variaciones/pagina.js
 *
 * Pestaña Variaciones: arma la página con sus sub-pestañas (programar, por ejecutar, histórico, general,
 * registro).
 *
 * Define: renderVar
 * Usa:    nucleo/estado.js, nucleo/utilidades.js, vistas/variaciones/formulario.js,
 *         vistas/variaciones/historico.js, vistas/variaciones/reparto.js, vistas/variaciones/tablas.js,
 *         vistas/variaciones/volumen.js
 */
'use strict';

/**
 * Pestaña Variaciones: sub-pestañas Programar (formulario y balanceo), Por ejecutar, Histórico del mes,
 * Histórico general y Registro.
 */
function renderVar(main) {
  UI.vtab = UI.vtab || 'prog';
  const V = S.variaciones;
  const cnt = k => V.filter(v => varEstado(v) === k).length;
  vhSyncMes();
  // el comentario de la versión anterior pasa a comentario de planta
  for (const v of V)
    if (v.coment != null && v.comPlanta == null) {
      v.comPlanta = v.coment;
      delete v.coment;
    }
  const tabs = [
    ['prog', 'Programar variación'],
    ['curso', `Por ejecutar (${cnt('pendiente') + cnt('aceptada')})`],
    ['hist', `Ejecutadas en el mes (${cnt('ejecutada')})`],
    ['gen', `Histórico general (${vhAll().length})`],
    ['reg', 'Registro del mes']
  ];
  let h = `<div class="page-title"><h2>Variaciones</h2><span class="sub">Solicitudes de ajuste de cantidad: se programan, se aceptan y se ejecutan sobre Movimientos y el Gantt</span><div style="flex:1"></div><button class="btn" data-act="varXlsx" title="Variaciones del mes con comentarios de planta y planner">⤓ Descargar variaciones (Excel)</button></div>
    <div class="seg" style="margin-bottom:14px">${tabs.map(([k, l]) => `<button data-vtab="${k}" class="${UI.vtab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  if (UI.vtab !== 'gen') h += vhCardExternas();
  if (UI.vtab === 'prog' || UI.vtab === 'curso') h += volCardHtml();
  if (UI.vtab === 'prog') h += varFormHtml();
  else if (UI.vtab === 'curso') h += varCursoHtml();
  else if (UI.vtab === 'hist') h += varHistHtml();
  else if (UI.vtab === 'gen') h += vhHistHtml();
  else h += varRegistroHtml();
  main.innerHTML = h;
  if (UI.vtab === 'prog') varFormBind(main);
}
