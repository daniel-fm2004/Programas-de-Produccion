/**
 * js/vistas/historial.js
 *
 * Clase Historial: historial de cambios.
 */
'use strict';

class Historial {
  /** Hoja Historial: todos los cambios con filtros por día, tipo y texto, y descarga. */
  static async renderHist() {
    const H = (V.hist = V.hist || {day: '', kind: '', q: ''});
    Interfaz.$('#toolbar').innerHTML = `<b>Trazabilidad</b><span class="sep"></span>
      <select id="hDay"><option value="">Todos los días</option></select>
      <select id="hKind"><option value="">Todos los tipos</option>${[...new Set(Object.values(KIND).map(k => k[0]))].map(k => `<option ${H.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <input id="hQ" placeholder="Buscar OC, referencia, OP…" value="${Interfaz.esc(H.q)}" size="26">
      <span class="grow"></span><button id="hX">Descargar historial (.xlsx)</button>`;
    Interfaz.$('#sheet').innerHTML = `<div class="muted" style="padding:20px">Cargando historial…</div>`;
    const [days, saved, est] = await Promise.all([
      Engine.days(),
      Engine.saved(),
      navigator.storage?.estimate?.().catch(() => null)
    ]);
    if (V.tab !== 'hist') return;
    const hist = Engine.history().reverse();
    Interfaz.$('#hDay').innerHTML =
      `<option value="">Todos los días</option>` +
      [...new Set(hist.map(h => h.day))]
        .map(d => `<option value="${d}" ${H.day === d ? 'selected' : ''}>${Interfaz.fmtD(d, false)}</option>`)
        .join('');
    const q = H.q.trim().toLowerCase();
    const rows = hist.filter(
      h =>
        (!H.day || h.day === H.day) &&
        (!H.kind || (KIND[h.kind] || KIND.otro)[0] === H.kind) &&
        (!q || h.desc.toLowerCase().includes(q))
    );
    const persisted = await navigator.storage?.persisted?.().catch(() => false);
    const mb = x => (x / 1048576).toFixed(1).replace('.', ',');
    let html = `<div class="histtop">
      <div class="hcard"><div class="lbl">Guardado automático</div><b class="ok">● Activo</b>
        <div class="small muted">Último guardado: ${Engine.lastSave ? new Date(Engine.lastSave).toLocaleString('es-CO') : '—'}</div>
        <div class="small muted">Se guarda en este equipo cada vez que haces un cambio y al cerrar.${est ? ` Espacio usado: ${mb(est.usage)} MB.` : ''}</div>
        ${persisted ? '<div class="small ok">Almacenamiento protegido (el navegador no lo borra solo).</div>' : '<button class="small" id="hPersist">Proteger el almacenamiento</button>'}</div>
      <div class="hcard"><div class="lbl">Cambios vigentes</div><b>${ST.log.length}</b><div class="small muted">los que quedan en el Excel al descargar</div></div>
      <div class="hcard"><div class="lbl">Eventos registrados</div><b>${hist.length}</b><div class="small muted">incluye deshacer, cargas de SAP y aperturas</div></div>
      <div class="hcard"><div class="lbl">Días con trabajo</div><b>${days.length}</b><div class="small muted">un corte guardado por día</div></div></div>`;
    html += `<div class="block"><div class="blockhead"><h3>Cortes por día</h3><span class="meta">Cómo quedó el programa al final de cada día. Puedes volver a ese estado o descargar el Excel tal como estaba.</span></div>
      <div class="scroller"><table class="xl"><thead><tr class="only"><th>Día</th><th>Último guardado</th><th class="num">Cambios vigentes</th><th class="num">Eventos del día</th><th>Producción cargada</th><th></th></tr></thead><tbody>
      ${
        days
          .map(
            d => `<tr><td><b>${Interfaz.fmtD(d.day, false)}</b>${d.day === days[0].day ? ' <span class="tag ok">último</span>' : ''}</td><td>${new Date(d.at).toLocaleTimeString('es-CO', {hour: '2-digit', minute: '2-digit'})}</td><td class="num">${d.logLen}</td><td class="num">${d.eventos}</td><td class="small">${Interfaz.esc(d.zpFile || '—')}</td>
        <td><div class="actbar"><button class="act" data-hday="${d.day}">Ver cambios del día</button><button class="act" data-hres="${d.day}" title="El programa vuelve a como estaba al cierre de ese día (se puede deshacer)">↺ Volver a este estado</button><button class="act" data-hexp="${d.day}">⬇ Excel de ese día</button></div></td></tr>`
          )
          .join('') || '<tr><td colspan="6" class="muted">Aún no hay cortes guardados.</td></tr>'
      }
      </tbody></table></div></div>`;
    html += `<div class="block"><div class="blockhead"><h3>Registro de trazabilidad</h3><span class="meta">${rows.length} de ${hist.length} eventos · lo más reciente arriba</span></div>
      <div class="scroller" data-id="hist" style="max-height:60vh"><table class="xl hist"><thead><tr class="only"><th>Día</th><th>Hora</th><th>Tipo</th><th>Escenario</th><th>Cambio</th></tr></thead><tbody>
      ${
        rows
          .map(h => {
            const k = KIND[h.kind] || KIND.otro;
            return `<tr><td>${Interfaz.fmtD(h.day, false)}</td><td>${new Date(h.t).toLocaleTimeString('es-CO', {hour: '2-digit', minute: '2-digit', second: '2-digit'})}</td><td><span class="kpill k-${k[1]}">${k[0]}</span></td><td class="small muted">${Interfaz.esc(h.esc || '')}</td><td class="wrap">${Interfaz.esc(h.desc)}</td></tr>`;
          })
          .join('') || '<tr><td colspan="5" class="muted">Sin eventos con ese filtro.</td></tr>'
      }
      </tbody></table></div></div>`;
    html += `<div class="block"><div class="blockhead"><h3>Programas guardados en este equipo</h3><span class="meta">Cada programa (mes) tiene su propio trabajo e historial</span></div>
      <div class="scroller"><table class="xl"><thead><tr class="only"><th>Programa</th><th>Último guardado</th><th class="num">Cambios</th><th>Días</th><th></th></tr></thead><tbody>
      ${saved
        .map(
          x => `<tr><td><b>${Interfaz.esc(x.name)}</b>${x.id === Engine.bookId ? ' <span class="tag ok">abierto</span>' : ''}</td><td>${new Date(x.updatedAt).toLocaleString('es-CO')}</td><td class="num">${x.cambios}</td><td class="small">${x.dias.map(d => Interfaz.fmtD(d, false)).join(', ')}</td>
        <td><div class="actbar">${x.id === Engine.bookId ? '' : `<button class="act" data-hopen="${Interfaz.esc(x.id)}">Abrir</button>`}<button class="act can" data-hdel="${Interfaz.esc(x.id)}">🗑 Borrar</button></div></td></tr>`
        )
        .join('')}
      </tbody></table></div></div>`;
    Interfaz.$('#sheet').innerHTML = html;
    Interfaz.$('#hDay').onchange = e => {
      H.day = e.target.value;
      Interfaz.render();
    };
    Interfaz.$('#hKind').onchange = e => {
      H.kind = e.target.value;
      Interfaz.render();
    };
    Interfaz.$('#hQ').oninput = e => {
      H.q = e.target.value;
      clearTimeout(H.t);
      H.t = setTimeout(() => {
        Interfaz.render();
        const i = Interfaz.$('#hQ');
        if (i) {
          i.focus();
          i.setSelectionRange(i.value.length, i.value.length);
        }
      }, 300);
    };
    Interfaz.$('#hX').onclick = async () =>
      Interfaz.download(await Engine.historyXlsx(), ST.file.replace(/\.[^.]+$/, '') + '_historial.xlsx');
    if (Interfaz.$('#hPersist'))
      Interfaz.$('#hPersist').onclick = async () => {
        const ok = await navigator.storage?.persist?.();
        Interfaz.toast(
          ok
            ? 'Almacenamiento protegido'
            : 'El navegador no lo permitió; igual se guarda, pero conviene descargar el Excel cada día',
          !ok
        );
        Interfaz.render();
      };
    Interfaz.$$('[data-hday]').forEach(
      b =>
        (b.onclick = () => {
          H.day = b.dataset.hday;
          Interfaz.render();
          setTimeout(() => Interfaz.$('.xl.hist')?.scrollIntoView({behavior: 'smooth'}), 60);
        })
    );
    Interfaz.$$('[data-hres]').forEach(
      b =>
        (b.onclick = () => {
          if (
            confirm(
              `¿Volver el programa a como estaba al cierre del ${Interfaz.fmtD(b.dataset.hres, false)}? Se puede deshacer.`
            )
          )
            Interfaz.run(Engine.restoreDay(b.dataset.hres)).then(
              st => st && Interfaz.toast('Programa restaurado a ese día')
            );
        })
    );
    Interfaz.$$('[data-hexp]').forEach(
      b =>
        (b.onclick = async () => {
          Interfaz.busy('Generando el Excel de ese día…');
          try {
            const {parts} = await Engine.exportDay(b.dataset.hexp);
            Interfaz.download(
              parts,
              ST.file.replace(/\.[^.]+$/, '') + `_cierre_${b.dataset.hexp}` + ST.file.slice(ST.file.lastIndexOf('.')),
              'application/vnd.ms-excel.sheet.macroEnabled.12'
            );
          } catch (e) {
            Interfaz.toast(e.message, true);
          } finally {
            Interfaz.busy(null);
          }
        })
    );
    Interfaz.$$('[data-hopen]').forEach(b => (b.onclick = () => Archivo.resumeBook(b.dataset.hopen)));
    Interfaz.$$('[data-hdel]').forEach(
      b =>
        (b.onclick = async () => {
          const cur = b.dataset.hdel === Engine.bookId;
          if (
            !confirm(
              cur
                ? 'Este es el programa abierto. Se borra su trabajo guardado e historial del equipo (lo que ves en pantalla sigue abierto hasta que cierres). ¿Continuar?'
                : '¿Borrar este trabajo guardado del equipo? No se puede deshacer.'
            )
          )
            return;
          await Engine.deleteSaved(b.dataset.hdel);
          Interfaz.render();
        })
    );
  }
}

/** Tipos de cambio del historial: [texto, clase de color]. */
const KIND = {
  move: ['Movimiento', 'mv'],
  edit: ['Edición', 'ed'],
  real: ['Producción real', 'pr'],
  real_total: ['Producción real', 'pr'],
  close: ['Cierre', 'cl'],
  reopen: ['Reabrir', 'cl'],
  order_update: ['Modificar orden', 'ed'],
  add: ['Nueva orden', 'nw'],
  delete: ['Eliminar', 'dl'],
  split: ['Dividir', 'ed'],
  calendar: ['Calendario', 'ca'],
  paro: ['Calendario', 'ca'],
  ped_edit: ['Pedidos', 'pd'],
  ped_add: ['Pedidos', 'pd'],
  ped_delete: ['Pedidos', 'pd'],
  ped_import: ['Pedidos', 'pd'],
  ped_program: ['Pedidos', 'pd'],
  ped_cancel: ['Pedidos', 'pd'],
  zp_load: ['Carga producción', 'sp'],
  zp_alloc: ['Alimentación', 'sp'],
  zp_fifo: ['Alimentación', 'sp'],
  zp_desglose: ['Alimentación', 'sp'],
  zp_link: ['Alimentación', 'sp'],
  zp_take: ['Alimentación', 'sp'],
  zp_same: ['Alimentación', 'sp'],
  feed_set: ['Plan', 'ed'],
  reset: ['Reinicio', 'dl'],
  abrir: ['Abrir', 'ab'],
  deshacer: ['Deshacer', 'un'],
  rehacer: ['Rehacer', 'un'],
  escenario: ['Escenario', 'ab'],
  volver_dia: ['Volver a un día', 'un'],
  otro: ['Otro', 'ab']
};
