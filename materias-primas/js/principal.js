/**
 * @modulo principal.js
 *
 * Arranque: botones, arrastrar archivo, teclado y estado inicial.
 *
 * Define: dz
 * Usa:    archivo/abrir-y-exportar.js, indicadores/actualizar.js, interfaz/api-y-mensajes.js,
 *         interfaz/estado.js, interfaz/menu-contextual.js, interfaz/utilidades.js, motor/fachada-engine.js
 */
'use strict';

/* ══════════════════════════════════════════════════════════════════════════════════════════════════════
 * ARRANQUE: conecta los botones fijos, el arrastre del archivo a la pantalla, los atajos de teclado
 *    (Ctrl+Z / Ctrl+Y) y muestra los trabajos guardados para retomarlos.
 * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

$('#btnOpen').onclick = () => $('#fileInput').click();
$('#fileInput').onchange = e => {
  if (e.target.files[0]) openFile(e.target.files[0]);
  e.target.value = '';
};

/** Zona para arrastrar el archivo en la pantalla inicial. */
const dz = $('#dropZone');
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
      openFile(e.dataTransfer.files[0]);
  }
});

$('#btnAct').onclick = () => actualizarMP();
$('#btnExport').onclick = async () => {
  busy('Generando la copia del Excel…');
  try {
    await new Promise(r => setTimeout(r, 30));
    const {parts, info} = await Engine.exportParts();
    download(parts, Engine.exportName(), 'application/vnd.ms-excel.sheet.macroEnabled.12');
    toast(
      `Excel generado (${info.total_celdas} celdas actualizadas). Al abrirlo, Excel recalcula GANTT, SECUENCIA e indicadores.`
    );
  } catch (e) {
    toast(e.message, true);
  } finally {
    busy(null);
  }
};
$('#btnUndo').onclick = () => run(api('/api/undo', {}));
$('#btnRedo').onclick = () => run(api('/api/redo', {}));
$$('#tabs button').forEach(
  b =>
    (b.onclick = () => {
      V.tab = b.dataset.tab;
      window.scrollTo(0, 0);
      render();
    })
);
document.addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey && ST?.can_undo) {
    e.preventDefault();
    $('#btnUndo').click();
  }
  if ((e.ctrlKey || e.metaKey) && (k === 'y' || (e.shiftKey && k === 'z')) && ST?.can_redo) {
    e.preventDefault();
    $('#btnRedo').click();
  }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && V.sel) {
    e.preventDefault();
    moveRel(V.sel, e.key === 'ArrowUp' ? -1 : 1);
  }
  if (e.altKey && ['1', '2', '3', '4', '5', '6'].includes(e.key) && ST?.loaded) {
    V.tab = ['gantt', 'cumpl', 'feed', 'mov', 'ped', 'hist'][+e.key - 1];
    render();
  }
});

if (!('DecompressionStream' in window) || !('CompressionStream' in window)) {
  $('#dropZone').innerHTML =
    '<h1>Navegador desactualizado</h1><p>Abre este archivo con <b>Microsoft Edge</b> o <b>Google Chrome</b> actualizados.</p>';
} else setState({loaded: false});
window.addEventListener('beforeunload', e => {
  if (ST && ST.loaded) {
    Engine.save();
    if (Engine.saveErr || !Engine.bookId) {
      e.preventDefault();
      e.returnValue = '';
    }
  }
});
$$('.nav .src').forEach(c =>
  c.addEventListener('click', () => {
    if (document.body.classList.contains('navmin')) $('#navToggle').click();
  })
);
