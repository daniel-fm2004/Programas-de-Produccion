/**
 * js/archivo/archivo.js
 *
 * Clase Archivo: abrir, exportar y guardado automático.
 */
'use strict';

class Archivo {
  /** Abre un .xlsm: si hay trabajo guardado de ese mismo libro, pregunta si retomarlo. */
  static async openFile(file) {
    const buf = await file.arrayBuffer();
    const prev = await Engine.findSaved(buf, file.name);
    if (prev && !prev.none) {
      Interfaz.modal(`<h3>Ya tienes trabajo guardado de este programa</h3>
        <p><b>${Interfaz.esc(file.name)}</b> · ${prev.cambios} cambios · último guardado ${new Date(prev.updatedAt).toLocaleString('es-CO')}${prev.zp ? ` · ZP cargada: ${Interfaz.esc(prev.zp)}` : ''}</p>
        <p class="muted small">Días con trabajo: ${prev.dias.map(d => Interfaz.fmtD(d, false)).join(', ')}</p>
        <div class="modalbtns"><button id="opFresh">Empezar de cero desde el archivo</button><button class="primary" id="opResume">Continuar con lo guardado</button></div>`);
      Interfaz.$('#opResume').onclick = () => {
        Interfaz.closeModal();
        Archivo.resumeBook(prev.id);
      };
      Interfaz.$('#opFresh').onclick = () => {
        if (confirm('Se reemplaza el trabajo guardado de este programa por el archivo tal como está. ¿Continuar?')) {
          Interfaz.closeModal();
          Archivo.openFreshBuf(buf, file.name);
        }
      };
      return;
    }
    Archivo.openFreshBuf(buf, file.name);
  }

  /** Abre el libro desde cero. */
  static async openFreshBuf(buf, name) {
    DATOS = null;
    const st = await Interfaz.run(
      Engine.openFresh(buf, name, m => Interfaz.busy(m)),
      'Leyendo el programa… (unos segundos)'
    );
    if (st && st.loaded) {
      V.sel = null;
      V.tab = 'gantt';
      Interfaz.render();
      Interfaz.toast(`Programa cargado: ${st.file} · se guardará automáticamente`);
      try {
        navigator.storage?.persist?.();
      } catch (e) {}
    }
  }

  /** Retoma un trabajo guardado. */
  static async resumeBook(id) {
    DATOS = null;
    const st = await Interfaz.run(
      Engine.resume(id, m => Interfaz.busy(m)),
      'Recuperando tu trabajo guardado…'
    );
    if (st && st.loaded) {
      V.sel = null;
      Interfaz.render();
      Interfaz.toast(`Trabajo recuperado: ${st.file} (${st.log.length} cambios)`);
    }
  }

  /** Lista de trabajos guardados en la pantalla inicial. */
  static async renderResume() {
    const box = Interfaz.$('#resumeBox');
    if (!box) return;
    const list = await Engine.saved();
    if (!list.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = `<div class="resume"><h2>Continuar donde quedaste</h2>
      ${list
        .map(
          (x, i) => `<div class="rcard ${i === 0 ? 'main' : ''}"><div><b>${Interfaz.esc(x.name)}</b>
        <div class="small muted">Último guardado ${new Date(x.updatedAt).toLocaleString('es-CO')} · ${x.cambios} cambios vigentes · ${x.eventos} eventos en el historial${x.zp ? ` · ZP: ${Interfaz.esc(x.zp)}` : ''}</div>
        <div class="small muted">Días trabajados: ${x.dias.map(d => Interfaz.fmtD(d, false)).join(', ')}</div></div>
        <div class="rbtns"><button class="${i === 0 ? 'primary' : ''}" data-res="${Interfaz.esc(x.id)}">Continuar</button><button class="ghostbtn" data-rdel="${Interfaz.esc(x.id)}" title="Borrar este trabajo guardado del equipo">Borrar</button></div></div>`
        )
        .join('')}
      <p class="muted small">O abre otro programa abajo.</p></div>`;
    Interfaz.$$('[data-res]').forEach(b => (b.onclick = () => Archivo.resumeBook(b.dataset.res)));
    Interfaz.$$('[data-rdel]').forEach(
      b =>
        (b.onclick = async () => {
          if (confirm('¿Borrar este trabajo guardado? No se puede deshacer.')) {
            await Engine.deleteSaved(b.dataset.rdel);
            Archivo.renderResume();
          }
        })
    );
  }

  /** Programa el guardado automático (espera a que se dejen de hacer cambios). */
  static scheduleSave() {
    clearTimeout(saveT);
    Archivo.saveInd('pend');
    saveT = setTimeout(Archivo.doSave, 600);
  }

  /** Guarda en el navegador (si ya se está guardando, lo reprograma). */
  static async doSave() {
    if (saving) {
      Archivo.scheduleSave();
      return;
    }
    saving = true;
    Archivo.saveInd('saving');
    try {
      await Engine.save();
      Archivo.saveInd('ok');
    } catch (e) {
      Archivo.saveInd('err', e.message);
    } finally {
      saving = false;
    }
  }

  /** Indicador de guardado del encabezado (pendiente, guardando, guardado, error). */
  static saveInd(k, msg) {
    const el = Interfaz.$('#saveInd');
    if (!el) return;
    el.hidden = false;
    const t = Engine.lastSave
      ? new Date(Engine.lastSave).toLocaleTimeString('es-CO', {hour: '2-digit', minute: '2-digit'})
      : '';
    el.className = 'saveind ' + k;
    el.innerHTML =
      k === 'ok'
        ? `● ${t ? t.replace(/\s*a\.\s*m\./, ' am').replace(/\s*p\.\s*m\./, ' pm') : 'Guardado'}`
        : k === 'saving'
          ? '● Guardando…'
          : k === 'pend'
            ? '● Cambios sin guardar…'
            : `No se pudo guardar`;
    el.title =
      k === 'err'
        ? msg || ''
        : (k === 'ok' && t ? `Guardado a las ${t}. ` : '') +
          'Tu trabajo se guarda solo en este equipo (navegador). Al volver a abrir la app lo encuentras igual.';
  }
}

/** Temporizador y bandera del guardado automático. */
let saveT = null,
  saving = false;

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && ST?.loaded) {
    clearTimeout(saveT);
    Engine.save();
  }
});
window.addEventListener('pagehide', () => {
  if (ST?.loaded) Engine.save();
});
