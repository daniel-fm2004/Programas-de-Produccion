/**
 * @modulo vistas/variaciones/pagina.js
 *
 * Pestaña Variaciones: arma la página con sus sub-pestañas (programar, por ejecutar, histórico, general,
 * registro).
 *
 * Clase VariacionesPagina — métodos: renderVar
 * Usa:    nucleo/estado.js, vistas/gantt.js, vistas/movimientos.js, vistas/variaciones/formulario.js,
 *         vistas/variaciones/historico.js, vistas/variaciones/reparto.js, vistas/variaciones/tablas.js,
 *         vistas/variaciones/volumen.js
 */
'use strict';
class VariacionesPagina {
  /**
   * Pestaña Variaciones: sub-pestañas Programar (formulario y balanceo), Por ejecutar, Histórico del mes,
   * Histórico general y Registro.
   */
  static renderVar(main) {
    UI.vtab = UI.vtab || 'prog';
    const V = S.variaciones;
    const cnt = k => V.filter(v => VariacionesReparto.varEstado(v) === k).length;
    VariacionesHistorico.vhSyncMes();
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
      ['gen', `Histórico general (${VariacionesHistorico.vhAll().length})`],
      ['reg', 'Registro del mes']
    ];
    let h = `<div class="page-title"><h2>Variaciones</h2><span class="sub">Solicitudes de ajuste de cantidad: se programan, se aceptan y se ejecutan sobre Movimientos y el Gantt</span><div style="flex:1"></div><button class="btn" data-act="varXlsx" title="Variaciones del mes con comentarios de planta y planner">⤓ Descargar variaciones (Excel)</button></div>
      <div class="seg" style="margin-bottom:14px">${tabs.map(([k, l]) => `<button data-vtab="${k}" class="${UI.vtab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (UI.vtab !== 'gen') h += VariacionesHistorico.vhCardExternas();
    if (UI.vtab === 'prog' || UI.vtab === 'curso') h += VariacionesVolumen.volCardHtml();
    if (UI.vtab === 'prog') h += VariacionesFormulario.varFormHtml();
    else if (UI.vtab === 'curso') h += VariacionesTablas.varCursoHtml();
    else if (UI.vtab === 'hist') h += VariacionesTablas.varHistHtml();
    else if (UI.vtab === 'gen') h += VariacionesHistorico.vhHistHtml();
    else h += VariacionesTablas.varRegistroHtml();
    main.innerHTML = h;
    if (UI.vtab === 'prog') VariacionesFormulario.varFormBind(main);
  }
}
