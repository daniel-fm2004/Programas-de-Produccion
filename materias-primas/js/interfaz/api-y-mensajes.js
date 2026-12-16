/**
 * @modulo interfaz/api-y-mensajes.js
 *
 * Puente con el motor (api / run), mensajes (toast), indicador de proceso y modal.
 *
 * Define: api, download, busyT, run, op, busy, toastT, toast, modal, closeModal, famColor, colorFor
 * Usa:    interfaz/estado.js, interfaz/utilidades.js, motor/fachada-engine.js
 */
'use strict';

/**
 * Puente con el motor: llama al método de Engine según la ruta ("/api/op", "/api/undo"…). Conserva la forma
 * de una API web para que la interfaz no dependa de cómo está hecho el motor.
 */
async function api(path, body) {
  await new Promise(r => setTimeout(r, 0)); // deja pintar el aviso de "procesando"
  const file = body instanceof FormData ? body.get('file') : null;
  switch (path) {
    case '/api/state':
      return Engine.state();
    case '/api/op':
      return Engine.op(body);
    case '/api/undo':
      return Engine.undo();
    case '/api/cutoff':
      return Engine.setCutoff(body.cutoff);
    case '/api/zp':
      return Engine.loadZP(await file.arrayBuffer(), file.name);
    case '/api/redo':
      return Engine.redo();
    case '/api/scenario/save':
      return Engine.saveScenario(body.name);
    case '/api/scenario/load':
      return Engine.loadScenario(body.id);
    case '/api/scenario/delete':
      return Engine.deleteScenario(body.id);
    case '/api/scenario/compare':
      return Engine.compare();
    case '/api/open':
      return Engine.open(await file.arrayBuffer(), file.name, m => busy(m));
    case '/api/pedidos/sheets':
      return Engine.pedSheets(await file.arrayBuffer(), file.name);
    case '/api/pedidos/preview':
      return Engine.pedPreview(body.token, body.sheet);
  }
  throw new Error('Acción desconocida: ' + path);
}

/** Descarga un archivo. */
function download(parts, name, type) {
  const url = URL.createObjectURL(new Blob(parts, {type: type || 'application/octet-stream'}));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 4000);
}

/** Temporizador del aviso "procesando". */
let busyT;

/**
 * Ejecuta una llamada al motor mostrando "procesando" si tarda más de 350 ms, aplica el estado nuevo y
 * muestra los errores.
 */
async function run(promise, msg) {
  clearTimeout(busyT);
  busyT = setTimeout(() => busy(msg || 'Recalculando…'), msg ? 0 : 350);
  try {
    const st = await promise;
    if (st && st.loaded !== undefined) setState(st);
    return st;
  } catch (e) {
    pendingEdit = null;
    toast(e.message, true);
  } finally {
    clearTimeout(busyT);
    busy(null);
  }
}

/** Atajo: aplica una operación. */
const op = o => run(api('/api/op', o));

/** Muestra u oculta el aviso "procesando". */
function busy(msg) {
  $('#busy').hidden = !msg;
  if (msg) $('#busyMsg').textContent = msg;
}

/** Temporizador del mensaje breve. */
let toastT;

/** Mensaje breve (en rojo si es error). */
function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : '');
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), err ? 6000 : 2800);
}

/** Abre la ventana modal con el HTML indicado. */
function modal(html) {
  $('#modalBody').innerHTML = html;
  $('#modal').hidden = false;
  $$('#modalBody [data-close]').forEach(b => (b.onclick = closeModal));
}

/** Cierra la ventana modal. */
function closeModal() {
  $('#modal').hidden = true;
}
$('#modal').onmousedown = e => {
  if (e.target.id === 'modal') closeModal();
};

/** Colores asignados por clave. */
const famColor = {};

/** Color estable para una clave (máquina o familia). */
function colorFor(key) {
  key = String(key ?? 'x');
  if (!famColor[key]) {
    let h = 0;
    for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 997;
    famColor[key] = `hsl(${(h * 47) % 360} 42% 40%)`;
  }
  return famColor[key];
}
