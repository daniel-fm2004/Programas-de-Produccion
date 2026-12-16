/**
 * @modulo interfaz/alertas.js
 *
 * Alertas del programa.
 *
 * Define: renderIssues
 * Usa:    hojas/pedidos-clientes.js, interfaz/utilidades.js, motor/constantes-del-modelo.js
 */
'use strict';

/** Lista de alertas del programa filtrada por nivel. */
function renderIssues() {
  const show = Object.fromEntries($$('.issuefilter input').map(i => [i.dataset.lv, i.checked]));
  const list = ST.issues.filter(i => show[i.nivel]);
  $('#issues').innerHTML = list.length
    ? list
        .map(i => `<li class="${i.nivel}" ${i.uid ? `data-uid="${i.uid}"` : ''}><b>${esc(i.maq)}</b>${esc(i.msg)}</li>`)
        .join('')
    : '<li class="info">Sin observaciones.</li>';
  $$('#issues li[data-uid]').forEach(li => (li.onclick = () => gotoOrder(li.dataset.uid)));
}
$$('.issuefilter input').forEach(i => (i.onchange = renderIssues));
$('#btnIssues').onclick = () => ($('#drawer').hidden = !$('#drawer').hidden);
$('#drawerClose').onclick = () => ($('#drawer').hidden = true);
