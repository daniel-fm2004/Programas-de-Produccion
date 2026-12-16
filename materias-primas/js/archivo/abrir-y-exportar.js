/**
 * @modulo archivo/abrir-y-exportar.js
 *
 * Abrir el Excel del programa y exportar.
 *
 * Define: openFile, openFreshBuf, resumeBook, renderResume
 * Usa:    interfaz/api-y-mensajes.js, interfaz/estado.js, interfaz/popover-programar.js,
 *         interfaz/utilidades.js, motor/fachada-engine.js
 */
'use strict';

/** Abre un .xlsm: si hay trabajo guardado de ese mismo libro, pregunta si retomarlo. */
async function openFile(file) {
  const buf = await file.arrayBuffer();
  const prev = await Engine.findSaved(buf, file.name);
  if (prev && !prev.none) {
    modal(`<h3>Ya tienes trabajo guardado de este programa</h3>
      <p><b>${esc(file.name)}</b> · ${prev.cambios} cambios · último guardado ${new Date(prev.updatedAt).toLocaleString('es-CO')}${prev.zp ? ` · ZP cargada: ${esc(prev.zp)}` : ''}</p>
      <p class="muted small">Días con trabajo: ${prev.dias.map(d => fmtD(d, false)).join(', ')}</p>
      <div class="modalbtns"><button id="opFresh">Empezar de cero desde el archivo</button><button class="primary" id="opResume">Continuar con lo guardado</button></div>`);
    $('#opResume').onclick = () => {
      closeModal();
      resumeBook(prev.id);
    };
    $('#opFresh').onclick = () => {
      if (confirm('Se reemplaza el trabajo guardado de este programa por el archivo tal como está. ¿Continuar?')) {
        closeModal();
        openFreshBuf(buf, file.name);
      }
    };
    return;
  }
  openFreshBuf(buf, file.name);
}

/** Abre el libro desde cero. */
async function openFreshBuf(buf, name) {
  DATOS = null;
  const st = await run(
    Engine.openFresh(buf, name, m => busy(m)),
    'Leyendo el programa… (unos segundos)'
  );
  if (st && st.loaded) {
    V.sel = null;
    V.tab = 'gantt';
    render();
    toast(`Programa cargado: ${st.file} · se guardará automáticamente`);
    try {
      navigator.storage?.persist?.();
    } catch (e) {}
  }
}

/** Retoma un trabajo guardado. */
async function resumeBook(id) {
  DATOS = null;
  const st = await run(
    Engine.resume(id, m => busy(m)),
    'Recuperando tu trabajo guardado…'
  );
  if (st && st.loaded) {
    V.sel = null;
    render();
    toast(`Trabajo recuperado: ${st.file} (${st.log.length} cambios)`);
  }
}

/** Lista de trabajos guardados en la pantalla inicial. */
async function renderResume() {
  const box = $('#resumeBox');
  if (!box) return;
  const list = await Engine.saved();
  if (!list.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = `<div class="resume"><h2>Continuar donde quedaste</h2>
    ${list
      .map(
        (x, i) => `<div class="rcard ${i === 0 ? 'main' : ''}"><div><b>${esc(x.name)}</b>
      <div class="small muted">Último guardado ${new Date(x.updatedAt).toLocaleString('es-CO')} · ${x.cambios} cambios vigentes · ${x.eventos} eventos en el historial${x.zp ? ` · ZP: ${esc(x.zp)}` : ''}</div>
      <div class="small muted">Días trabajados: ${x.dias.map(d => fmtD(d, false)).join(', ')}</div></div>
      <div class="rbtns"><button class="${i === 0 ? 'primary' : ''}" data-res="${esc(x.id)}">Continuar</button><button class="ghostbtn" data-rdel="${esc(x.id)}" title="Borrar este trabajo guardado del equipo">🗑</button></div></div>`
      )
      .join('')}
    <p class="muted small">O abre otro programa abajo.</p></div>`;
  $$('[data-res]').forEach(b => (b.onclick = () => resumeBook(b.dataset.res)));
  $$('[data-rdel]').forEach(
    b =>
      (b.onclick = async () => {
        if (confirm('¿Borrar este trabajo guardado? No se puede deshacer.')) {
          await Engine.deleteSaved(b.dataset.rdel);
          renderResume();
        }
      })
  );
}
