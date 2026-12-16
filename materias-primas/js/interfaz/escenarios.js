/**
 * @modulo interfaz/escenarios.js
 *
 * Escenarios y registro.
 *
 * Define: renderScenMenu
 * Usa:    interfaz/api-y-mensajes.js, interfaz/utilidades.js, motor/constantes-del-modelo.js,
 *         motor/fachada-engine.js
 */
'use strict';

/** Menú de escenarios: cargar, guardar, comparar y eliminar. */
function renderScenMenu() {
  $('#scenMenu').innerHTML =
    ST.scenarios
      .map(
        s =>
          `<div class="it"><span data-load="${s.id}">${s.name === ST.active_scenario ? '● ' : '○ '}${esc(s.name)}</span>${s.id !== 'base' ? `<button class="small ghost" data-del="${s.id}" title="Borrar">✕</button>` : ''}</div>`
      )
      .join('') +
    `<hr><div class="it" data-save="1"><span>💾 Guardar el programa actual como escenario…</span></div><div class="it" data-cmp="1"><span>⇄ Comparar escenarios…</span></div>`;
  $$('#scenMenu [data-load]').forEach(
    el =>
      (el.onclick = () => {
        $('#scenMenu').classList.remove('open');
        run(api('/api/scenario/load', {id: el.dataset.load}));
      })
  );
  $$('#scenMenu [data-del]').forEach(
    el =>
      (el.onclick = e => {
        e.stopPropagation();
        if (confirm('¿Borrar este escenario?')) run(api('/api/scenario/delete', {id: el.dataset.del}));
      })
  );
  $('#scenMenu [data-save]').onclick = () => {
    $('#scenMenu').classList.remove('open');
    const n = prompt('Nombre del escenario (p. ej. «Adelantar pedido urgente CO50»):');
    if (n) run(api('/api/scenario/save', {name: n})).then(() => toast(`Escenario «${n}» guardado`));
  };
  $('#scenMenu [data-cmp]').onclick = async () => {
    $('#scenMenu').classList.remove('open');
    try {
      const rows = await api('/api/scenario/compare');
      const names = ST.machines.map(m => m.name);
      modal(
        `<h3>Comparar escenarios</h3><div class="scroller"><table class="xl"><thead><tr class="only"><th>Escenario</th><th class="num">Órdenes tarde</th><th class="num">Errores</th>${names.map(n => `<th class="num">${esc(n)}<br><span class="muted">kg mes · fin</span></th>`).join('')}</tr></thead><tbody>` +
          rows
            .map(
              r =>
                `<tr><td><b>${esc(r.name)}</b></td><td class="num">${r.atrasadas}</td><td class="num">${r.errores}</td>${names
                  .map(n => {
                    const x = r.maquinas[n];
                    return `<td class="num">${fmtN(x.kg_mes)}<br><span class="muted">${fmtD(x.fin)}</span></td>`;
                  })
                  .join('')}</tr>`
            )
            .join('') +
          `</tbody></table></div><div class="modalbtns"><button data-close>Cerrar</button></div>`
      );
    } catch (e) {
      toast(e.message, true);
    }
  };
}
$('#btnScen').onclick = e => {
  e.stopPropagation();
  $('#scenMenu').classList.toggle('open');
};
$('#btnLog').onclick = () => {
  modal(`<h3>Registro de cambios (${ST.log.length})</h3><p class="muted small">Escenario: ${esc(ST.active_scenario)}</p>
    <div class="scroller" style="max-height:60vh"><table class="xl"><thead><tr class="only"><th>#</th><th>Hora</th><th>Cambio</th></tr></thead><tbody>${ST.log.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.t)}</td><td style="white-space:normal">${esc(x.desc)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Sin cambios todavía.</td></tr>'}</tbody></table></div>
    <div class="modalbtns"><button id="btnResetAll">Volver al archivo original</button><button data-close>Cerrar</button><button class="primary" id="btnLogX">Descargar registro (.xlsx)</button></div>`);
  $('#btnLogX').onclick = async () => {
    download(await Engine.logXlsx(), ST.file.replace(/\.[^.]+$/, '') + '_registro_cambios.xlsx');
  };
  $('#btnResetAll').onclick = () => {
    if (confirm('¿Descartar todos los cambios y volver al archivo original? (se puede deshacer)')) {
      closeModal();
      op({op: 'reset'});
    }
  };
};
