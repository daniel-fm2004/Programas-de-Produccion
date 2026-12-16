/**
 * @modulo interfaz/modal.js
 *
 * Ventana modal genérica (título, cuerpo, aceptar/cancelar) que usan todos los módulos.
 *
 * Clase Modal — métodos: modal
 * Usa:    nucleo/utilidades.js
 */
'use strict';
class Modal {
  /**
   * Abre una ventana emergente y la devuelve (elemento .overlay).
   * @param title  título
   * @param body   HTML del contenido
   * @param ok     texto del botón principal (null = sin botón)
   * @param cancel texto del botón cancelar (null = sin botón)
   * @param wide   ventana ancha
   * @param onOk   función(ov) al aceptar; si devuelve false, la ventana no se cierra
   * @param onOpen función(ov) apenas se abre (para conectar eventos)
   * @param extra  HTML adicional a la izquierda de los botones
   * Se cierra con ✕, Cancelar, Escape o clic fuera; Enter en un campo equivale a Aceptar.
   */
  static modal({title, body, ok = 'Aceptar', cancel = 'Cancelar', wide = false, onOk, onOpen, extra = ''}) {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="modal-h"><h3>${title}</h3><button class="iconbtn" data-x>✕</button></div><div class="modal-b">${body}</div>
      <div class="modal-f">${extra}<div style="flex:1"></div>${cancel ? `<button class="btn" data-x>${cancel}</button>` : ''}${ok ? `<button class="btn primary" data-ok>${ok}</button>` : ''}</div></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('mousedown', e => {
      if (e.target === ov) close();
    });
    Util.$$('[data-x]', ov).forEach(b => (b.onclick = close));
    const okb = Util.$('[data-ok]', ov);
    if (okb)
      okb.onclick = () => {
        if (onOk && onOk(ov) === false) return;
        close();
      };
    ov.addEventListener('keydown', e => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && okb) okb.click();
    });
    if (onOpen) onOpen(ov);
    setTimeout(() => {
      const f = Util.$('input:not([type=hidden]),select', ov);
      if (f) f.focus();
    }, 30);
    return ov;
  }
}
