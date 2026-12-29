/**
 * js/principal.js
 *
 * Arranque de la aplicación.
 */
'use strict';

/* ══════════════════════════════════════════════════════════════════════════════════════════════════════
 * ARRANQUE: conecta los botones fijos, el arrastre del archivo a la pantalla, los atajos de teclado
 *    (Ctrl+Z / Ctrl+Y) y muestra los trabajos guardados para retomarlos.
 * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

Interfaz.$('#btnOpen').onclick = () => Interfaz.$('#fileInput').click();
Interfaz.$('#fileInput').onchange = e => {
  if (e.target.files[0]) Archivo.openFile(e.target.files[0]);
  e.target.value = '';
};

/** Zona para arrastrar el archivo en la pantalla inicial. */
const dz = Interfaz.$('#dropZone');
['dragover', 'dragenter'].forEach(ev =>
  document.addEventListener(ev, e => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) {
      e.preventDefault();
      dz.classList.add('over');
    }
  })
);
document.addEventListener('dragleave', () => dz.classList.remove('over'));
document.addEventListener('drop', e => {
  if (e.dataTransfer && e.dataTransfer.files.length) {
    e.preventDefault();
    dz.classList.remove('over');
    if (!ST || !ST.loaded || confirm('¿Abrir este archivo en lugar del programa actual?'))
      Archivo.openFile(e.dataTransfer.files[0]);
  }
});

Interfaz.$('#btnAct').onclick = () => Indicadores.actualizarMP();
Interfaz.$('#btnExport').onclick = async () => {
  Interfaz.busy('Generando la copia del Excel…');
  try {
    await new Promise(r => setTimeout(r, 30));
    const {parts, info} = await Engine.exportParts();
    Interfaz.download(parts, Engine.exportName(), 'application/vnd.ms-excel.sheet.macroEnabled.12');
    Interfaz.toast(
      `Excel generado (${info.total_celdas} celdas actualizadas). Al abrirlo, Excel recalcula GANTT, SECUENCIA e indicadores.`
    );
  } catch (e) {
    Interfaz.toast(e.message, true);
  } finally {
    Interfaz.busy(null);
  }
};
// Guardar en carpeta de SharePoint sincronizada (Crear copia / Cargar cambios)
CarpetaSP.config({
  clave: 'materias-primas',
  exportar: async () => {
    const {parts} = await Engine.exportParts();
    Interfaz.download(parts, Engine.exportName(), 'application/vnd.ms-excel.sheet.macroEnabled.12');
  },
  toast: m => Interfaz.toast(m),
  cont: '#spCont'
});
Interfaz.$('#btnSP').onclick = e => {
  e.stopPropagation();
  Interfaz.$('#spCont').classList.toggle('open');
};
document.addEventListener('click', e => {
  const m = Interfaz.$('#spCont');
  if (m && m.classList.contains('open') && !e.target.closest('.spdd')) m.classList.remove('open');
});
Interfaz.$('#btnUndo').onclick = () => Interfaz.run(Interfaz.api('/api/undo', {}));
Interfaz.$('#btnRedo').onclick = () => Interfaz.run(Interfaz.api('/api/redo', {}));
Interfaz.$$('#tabs button').forEach(
  b =>
    (b.onclick = () => {
      V.tab = b.dataset.tab;
      window.scrollTo(0, 0);
      Interfaz.render();
    })
);
document.addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey && ST?.can_undo) {
    e.preventDefault();
    Interfaz.$('#btnUndo').click();
  }
  if ((e.ctrlKey || e.metaKey) && (k === 'y' || (e.shiftKey && k === 'z')) && ST?.can_redo) {
    e.preventDefault();
    Interfaz.$('#btnRedo').click();
  }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && V.sel) {
    e.preventDefault();
    Interfaz.moveRel(V.sel, e.key === 'ArrowUp' ? -1 : 1);
  }
  if (e.altKey && ['1', '2', '3', '4', '5', '6'].includes(e.key) && ST?.loaded) {
    V.tab = ['gantt', 'cumpl', 'feed', 'mov', 'ped', 'hist'][+e.key - 1];
    Interfaz.render();
  }
});

if (!('DecompressionStream' in window) || !('CompressionStream' in window)) {
  Interfaz.$('#dropZone').innerHTML =
    '<h1>Navegador desactualizado</h1><p>Abre este archivo con <b>Microsoft Edge</b> o <b>Google Chrome</b> actualizados.</p>';
} else {
  Interfaz.setState({loaded: false});
  Archivo.autoAbrir(); // retoma solo el último programa guardado
}
Interfaz.$('#btnMes').onclick = e => {
  e.stopPropagation();
  Archivo.toggleMes();
};
document.addEventListener('click', e => {
  const m = Interfaz.$('#mesMenu');
  if (m && !m.hidden && !e.target.closest('.mesbox')) m.hidden = true;
});
window.addEventListener('beforeunload', e => {
  if (ST && ST.loaded) {
    Engine.save();
    if (Engine.saveErr || !Engine.bookId) {
      e.preventDefault();
      e.returnValue = '';
    }
  }
});
Interfaz.$$('.nav .src').forEach(c =>
  c.addEventListener('click', () => {
    if (document.body.classList.contains('navmin')) Interfaz.$('#navToggle').click();
  })
);
