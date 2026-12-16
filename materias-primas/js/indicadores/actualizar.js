/**
 * @modulo indicadores/actualizar.js
 *
 * Actualizar: volver a leer el Excel base con esta versión, conservando el trabajo guardado.
 *
 * Define: actualizarMP
 * Usa:    archivo/guardado-automatico.js, interfaz/api-y-mensajes.js, interfaz/popover-programar.js,
 *         interfaz/utilidades.js, motor/fachada-engine.js
 */
'use strict';

/** Actualizar: vuelve a leer el Excel base guardado con esta versión, conservando el trabajo. */
async function actualizarMP() {
  if (!Engine.bookId) return toast('Primero abra el programa del mes', true);
  modal(`<h3>Actualizar desde el Excel</h3><p>Se vuelve a leer <b>${esc(ST.file)}</b> (guardado en este navegador) con esta versión del programa.</p>
    <p class="muted small">Se conservan tus cambios guardados: secuencia, producción real, ZP11N2 cargada, pedidos, escenarios e historial. Lo que viene del Excel (DATOS, velocidades, plan de SECUENCIA, RESUMEN INDICADORES) se vuelve a leer.</p>
    <div class="modalbtns"><button id="actNo">Cancelar</button><button class="primary" id="actSi">↻ Actualizar</button></div>`);
  $('#actNo').onclick = closeModal;
  $('#actSi').onclick = async () => {
    closeModal();
    await doSave();
    DATOS = null;
    const st = await run(
      Engine.resume(Engine.bookId, m => busy(m)),
      'Actualizando desde el Excel…'
    );
    if (st && st.loaded) toast('Programa actualizado desde el Excel');
  };
}
