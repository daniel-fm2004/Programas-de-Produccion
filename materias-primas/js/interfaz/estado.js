/**
 * @modulo interfaz/estado.js
 *
 * Estado de la interfaz (ST = estado del motor, V = vista) y colores por familia/máquina.
 *
 * Define: setState, mach, findOrder, machinesShown, render
 * Usa:    archivo/abrir-y-exportar.js, archivo/guardado-automatico.js, hojas/alimentacion.js,
 *         hojas/cumplimiento.js, hojas/gantt.js, hojas/historial.js, hojas/movimientos.js,
 *         hojas/pedidos-clientes.js, hojas/reporte-cdi.js, indicadores/schedule-adherence.js,
 *         indicadores/seguimiento-y-alertas.js, interfaz/alertas.js, interfaz/barra-lateral-sap.js,
 *         interfaz/celdas-editables.js, interfaz/escenarios.js, interfaz/kpis-y-barra.js,
 *         interfaz/utilidades.js, motor/constantes-del-modelo.js
 */
'use strict';

/** Recibe el estado del motor y redibuja (o muestra la pantalla inicial si no hay programa). */
function setState(st) {
  ST = st;
  if (!st.loaded) {
    $('#empty').hidden = false;
    $('#mainView').hidden = true;
    $('#tabs').hidden = true;
    renderResume();
    return;
  }
  scheduleSave();
  $('#empty').hidden = true;
  $('#mainView').hidden = false;
  $('#tabs').hidden = false;
  $('#fileName').textContent = st.file;
  const sh = $('#sheet');
  if (V._lastTab !== V.tab) {
    sh.classList.remove('fadein');
    void sh.offsetWidth;
    sh.classList.add('fadein');
    V._lastTab = V.tab;
  }
  $('#sheetTitle').textContent =
    {
      gantt: 'GANTT',
      cumpl: 'Cumplimiento',
      feed: 'Alimentación del programa',
      mov: 'MOVIMIENTOS',
      ped: 'Pedidos clientes',
      hist: 'Historial y guardado',
      cdi: 'Reporte programado al CDI',
      seg: 'Seguimiento y alertas',
      sa: 'Schedule Adherence'
    }[V.tab] || '';
  $('#zpLoadBtn').disabled = false;
  $('#pedImpBtn').disabled = false;
  $('#pedInfo').textContent = `${st.pedidos.length} pedidos en la hoja`;
  $('#btnUndo').disabled = !st.can_undo;
  $('#btnRedo').disabled = !st.can_redo;
  for (const b of ['#btnScen', '#btnLog', '#btnExport', '#btnIssues', '#btnAct']) $(b).disabled = false;
  $('#scenName').textContent = st.active_scenario;
  $('#logCount').textContent = st.log.length;
  const n = {error: 0, aviso: 0};
  st.issues.forEach(i => {
    if (n[i.nivel] !== undefined) n[i.nivel]++;
  });
  $('#issueBadge').innerHTML =
    (n.error ? `<span class="cnt error">${n.error}</span>` : '') +
      (n.aviso ? `<span class="cnt aviso">${n.aviso}</span>` : '') || '<span class="pill">0</span>';
  if (V.mach !== 'all' && !st.machines.find(m => m.key === V.mach)) V.mach = 'all';
  render();
}

/** Máquina por clave. */
const mach = k => ST.machines.find(m => m.key === k);

/** Busca una orden en el estado: [máquina, lista, posición, orden]. */
function findOrder(uid) {
  for (const m of ST.machines)
    for (const l of ['active', 'parked']) {
      const i = m[l].findIndex(o => o.uid === uid);
      if (i >= 0) return {m, list: l, i, o: m[l][i]};
    }
  return null;
}

/** Máquinas visibles según el filtro. */
const machinesShown = () => ST.machines.filter(m => V.mach === 'all' || m.key === V.mach);

/** Dibuja la hoja activa conservando el scroll de cada bloque. */
function render() {
  // conservar scroll de cada bloque
  const scroll = {};
  $$('.scroller[data-id]').forEach(s => (scroll[s.dataset.id] = [s.scrollTop, s.scrollLeft]));
  renderKpis();
  renderIssues();
  renderScenMenu();
  renderSide();
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === V.tab));
  const sh = $('#sheet');
  if (V._lastTab !== V.tab) {
    sh.classList.remove('fadein');
    void sh.offsetWidth;
    sh.classList.add('fadein');
    V._lastTab = V.tab;
  }
  $('#sheetTitle').textContent =
    {
      gantt: 'GANTT',
      cumpl: 'Cumplimiento',
      feed: 'Alimentación del programa',
      mov: 'MOVIMIENTOS',
      ped: 'Pedidos clientes',
      hist: 'Historial y guardado',
      cdi: 'Reporte programado al CDI',
      seg: 'Seguimiento y alertas',
      sa: 'Schedule Adherence'
    }[V.tab] || '';
  renderKpis();
  ({
    gantt: renderGantt,
    cumpl: renderCumpl,
    feed: renderFeed,
    mov: renderMov,
    ped: renderPed,
    hist: renderHist,
    cdi: renderCdi,
    seg: renderSeg,
    sa: renderSA
  })[V.tab]();
  $$('.scroller[data-id]').forEach(s => {
    const v = scroll[s.dataset.id];
    if (v) {
      s.scrollTop = v[0];
      s.scrollLeft = v[1];
    }
  });
  if (V.flash) {
    $$(`tr[data-uid="${V.flash}"]`).forEach(tr => tr.classList.add('flash'));
    V.flash = null;
  }
  if (pendingEdit) {
    const k = pendingEdit;
    pendingEdit = null;
    const td = $$('td.ed').find(t => t.dataset.key === k);
    if (td) openEditor(td);
  }
}
