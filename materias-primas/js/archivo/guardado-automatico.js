/**
 * @modulo archivo/guardado-automatico.js
 *
 * Guardado automático desde la interfaz.
 *
 * Define: saveT, scheduleSave, doSave, saveInd
 * Usa:    interfaz/utilidades.js, motor/fachada-engine.js
 */
'use strict';

/** Temporizador y bandera del guardado automático. */
let saveT = null,
  saving = false;

/** Programa el guardado automático (espera a que se dejen de hacer cambios). */
function scheduleSave() {
  clearTimeout(saveT);
  saveInd('pend');
  saveT = setTimeout(doSave, 600);
}

/** Guarda en el navegador (si ya se está guardando, lo reprograma). */
async function doSave() {
  if (saving) {
    scheduleSave();
    return;
  }
  saving = true;
  saveInd('saving');
  try {
    await Engine.save();
    saveInd('ok');
  } catch (e) {
    saveInd('err', e.message);
  } finally {
    saving = false;
  }
}

/** Indicador de guardado del encabezado (pendiente, guardando, guardado, error). */
function saveInd(k, msg) {
  const el = $('#saveInd');
  if (!el) return;
  el.hidden = false;
  const t = Engine.lastSave
    ? new Date(Engine.lastSave).toLocaleTimeString('es-CO', {hour: '2-digit', minute: '2-digit'})
    : '';
  el.className = 'saveind ' + k;
  el.innerHTML =
    k === 'ok'
      ? `● Guardado ${t}`
      : k === 'saving'
        ? '● Guardando…'
        : k === 'pend'
          ? '● Cambios sin guardar…'
          : `⚠ No se pudo guardar`;
  el.title =
    k === 'err'
      ? msg || ''
      : 'Tu trabajo se guarda solo en este equipo (navegador). Al volver a abrir la app lo encuentras igual.';
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && ST?.loaded) {
    clearTimeout(saveT);
    Engine.save();
  }
});
window.addEventListener('pagehide', () => {
  if (ST?.loaded) Engine.save();
});
