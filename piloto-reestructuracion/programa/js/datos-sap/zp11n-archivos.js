/**
 * @modulo datos-sap/zp11n-archivos.js
 *
 * Lista de archivos ZP11N cargados en el mes (activar, desactivar, eliminar).
 *
 * Clase Zp11nArchivos — métodos: zpFilesModal
 * Usa:    archivo/guardar-abrir.js, datos-sap/zp11n-carga.js, excel/actualizar.js, interfaz/modal.js,
 *         nucleo/estado.js, nucleo/utilidades.js
 */
'use strict';
class Zp11nArchivos {
  /**
   * Ventana "Archivos ZP11N cargados": activar, desactivar o eliminar cada carga; el real se recalcula con las
   * cargas activas.
   */
  static zpFilesModal() {
    const C0 = S.zpCargas;
    const tot = c => Object.values(c.agg).reduce((a, x) => a + x.total, 0);
    const ov = Modal.modal({
      title: 'Archivos ZP11N cargados · ' + Util.esc(Estado.mesNombre(S.mes)),
      ok: null,
      cancel: 'Cerrar',
      wide: true,
      body: `
      <div class="note" style="margin-bottom:12px">La producción real del mes se arma con los archivos <b>activos</b>, del más antiguo al más reciente: un archivo cargado con “Actualizar solo las fechas” manda en los días que trae y los demás días se toman de los archivos anteriores.</div>
      ${
        C0.length
          ? C0.slice()
              .reverse()
              .map(
                c => `<div class="zpc ${c.activa ? '' : 'off'}"><div><b>📄 ${Util.esc(c.archivo)}</b> ${c.activa ? '<span class="tag good">activo</span>' : '<span class="tag">inactivo</span>'}
        <div class="muted" style="font-size:12px">Cargado ${Util.esc(c.fecha)} · ${c.filas} filas · ${Object.keys(c.agg).length} OP · ${Util.n0(tot(c))} cajas${c.rango ? ' · producción ' + Util.esc(c.rango) : ''}${c.modo === 'fechas' ? ' · <b>actualiza esas fechas</b>' : c.modo === 'sumar' ? ' · suma' : ''}</div></div>
        <div style="white-space:nowrap"><button class="btn sm" data-zpt="${c.id}">${c.activa ? 'Desactivar' : 'Activar'}</button> <button class="btn sm danger" data-zpd="${c.id}">Eliminar</button></div></div>`
              )
              .join('')
          : '<div class="muted" style="padding:14px;text-align:center">No hay archivos ZP11N cargados en este mes.</div>'
      }`,
      extra: `<button class="btn primary" data-zpn>＋ Cargar otro archivo</button>`
    });
    ov.addEventListener('click', e => {
      const t = e.target.closest('[data-zpt],[data-zpd],[data-zpn]');
      if (!t) return;
      if (t.dataset.zpn !== undefined) {
        ov.remove();
        return Zp11nCarga.zpModal();
      }
      const id = t.dataset.zpt || t.dataset.zpd;
      const c = S.zpCargas.find(x => x.id === id);
      ov.remove();
      if (t.dataset.zpt)
        Estado.mutate(
          () => {
            c.activa = !c.activa;
            Estado.rebuildZP();
          },
          null,
          {log: {tipo: 'ZP11N', desc: `Archivo ${c.archivo} ${c.activa ? 'desactivado' : 'activado'}`}}
        );
      else
        Estado.mutate(
          () => {
            S.zpCargas.splice(S.zpCargas.indexOf(c), 1);
            Estado.rebuildZP();
          },
          'Archivo eliminado',
          {log: {tipo: 'ZP11N', desc: `Archivo ZP11N eliminado: ${c.archivo} (${Object.keys(c.agg).length} OP)`}}
        );
      setTimeout(Zp11nArchivos.zpFilesModal, 50);
    });
  }
}
