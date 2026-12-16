/**
 * @modulo interfaz/barra-lateral-sap.js
 *
 * Barra lateral: fuentes SAP cargadas.
 *
 * Define: renderSide
 * Usa:    interfaz/api-y-mensajes.js, interfaz/estado.js, interfaz/utilidades.js, motor/copia-exacta-excel.js
 */
'use strict';

/** Barra lateral: archivo abierto, ZP11N2 cargada y pedidos. */
function renderSide() {
  const z = ST.zp;
  $('#zpInfo').textContent = z ? `${z.file}${z.fecha ? ' · ' + fmtD(z.fecha, false) : ''}` : 'Sin cargar';
  $('#zpLoadBtn').textContent = z ? 'Cargar otra ZP11N2…' : 'Cargar ZP11N2…';
  $('#srcZp').classList.toggle('ok', !!z);
  if (!z) {
    $('#zpMore').innerHTML = '';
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
  $('#zpMore').innerHTML = `<div class="kv"><span>Órdenes SE</span><b>${c.total}</b></div>
    <div class="kv"><span>Vinculadas al programa</span><b>${c.vinc}</b></div>
    <div class="kv"><span>Por asignar a hijas</span><b>${c.pend ? `<a href="#" id="zpGoPend" class="tag warn">${c.pend}</a>` : '0'}</b></div>
    <div class="kv"><span>Sin hijas en el programa</span><b>${c.sin}</b></div>
    <div class="kv"><span>Madre = hija (sin corte)</span><b>${c.same}</b></div>
    ${c.directas ? `<button class="small" id="zpTakeAll" title="Reemplaza el real del GANTT por lo de SAP en las órdenes sin desglose">Tomar SAP en ${c.directas} sin desglose</button>` : ''}`;
  if ($('#zpGoPend'))
    $('#zpGoPend').onclick = e => {
      e.preventDefault();
      V.tab = 'feed';
      V.feed.view = 'sap';
      V.feed.filt = 'pend';
      V.feed.filtUser = true;
      render();
    };
  if ($('#zpSameAll')) $('#zpSameAll').onclick = () => op({op: 'zp_same'});
  if ($('#zpTakeAll'))
    $('#zpTakeAll').onclick = () => {
      if (
        confirm(
          'En esas órdenes la producción real del GANTT pasa a ser el total que reporta SAP (se conserva el patrón diario de la planta).\nOjo: SAP suele ir atrasado en los últimos días; si una orden está en curso, el GANTT puede tener el dato más reciente.\n¿Continuar? (se puede deshacer)'
        )
      )
        op({op: 'zp_take', all: true});
    };
}
$('#zpLoadBtn').onclick = () => $('#zpFileInput').click();
$('#pedImpBtn').onclick = () => $('#pedFileInput').click();
$('#navToggle').onclick = () => {
  document.body.classList.toggle('navmin');
  $('#navToggle').textContent = document.body.classList.contains('navmin') ? '⟩' : '⟨';
  try {
    localStorage.setItem('pmp_navmin', document.body.classList.contains('navmin') ? '1' : '');
  } catch (e) {}
};
try {
  if (localStorage.getItem('pmp_navmin')) {
    document.body.classList.add('navmin');
    $('#navToggle').textContent = '⟩';
  }
} catch (e) {}
$('#zpFileInput').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const fd = new FormData();
  fd.append('file', f);
  const st = await run(api('/api/zp', fd), 'Leyendo la ZP11N2…');
  if (st) {
    toast(st.log[st.log.length - 1].desc);
    V.feed.view = 'sap';
    V.tab = 'feed';
    render();
  }
};
