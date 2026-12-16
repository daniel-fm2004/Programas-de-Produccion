/**
 * @modulo nucleo/meses.js
 *
 * Gestión de meses del espacio de trabajo: lista de meses guardados, eliminar y crear un mes nuevo.
 *
 * Clase Meses — métodos: monthsModal, deleteMonth, newMonthModal
 * Usa:    configuracion-linea.js, interfaz/modal.js, interfaz/render.js, nucleo/estado.js,
 *         nucleo/utilidades.js, vistas/novedades.js
 */
'use strict';
class Meses {
  /** Ventana "Meses guardados": lista los meses del espacio de trabajo para abrir o eliminar. */
  static monthsModal() {
    const ks = Object.keys(WS.meses).sort().reverse();
    const ov = Modal.modal({
      title: 'Meses guardados',
      ok: null,
      cancel: 'Cerrar',
      wide: true,
      body: `<div class="note" style="margin-bottom:12px">Cada mes es un programa independiente con su secuencia, su ZP11N, sus variaciones y sus novedades. Se guardan en este navegador; “Guardar” crea un archivo con todos los meses.</div>
      <table class="t"><thead><tr><th class="l">Mes</th><th>Órdenes</th><th>Cajas prog.</th><th>Archivos ZP11N</th><th>Novedades</th><th class="l">Excel base</th><th></th></tr></thead><tbody>
      ${ks
        .map(k => {
          const st = WS.meses[k];
          const cj = (st.ordenes || []).reduce((a, o) => a + (o.tipo === 'paro' ? 0 : +o.cajas || 0), 0);
          return `<tr><td class="l"><b>${Util.esc(Estado.mesNombre(k))}</b>${k === S.mes ? ' <span class="tag info">activo</span>' : ''}<div class="muted" style="font-size:11px">${Util.esc(st.nombre || '')}</div></td><td>${(st.ordenes || []).length}</td><td>${Util.n0(cj)}</td><td>${(st.zpCargas || []).length}</td><td>${(st.log || []).length}</td><td class="l" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${Util.esc((st.excelBase || {}).nombre || '')}</td>
          <td style="white-space:nowrap">${k !== S.mes ? `<button class="btn sm" data-act="goMes" data-k="${k}">Abrir</button>` : ''} <button class="btn sm danger" data-act="delMes" data-k="${k}">Eliminar</button></td></tr>`;
        })
        .join('')}
      </tbody></table>`
    });
    ov.addEventListener('click', e => {
      if (e.target.closest('[data-act]')) setTimeout(() => ov.remove(), 0);
    });
  }

  /**
   * Confirma y elimina un mes del espacio de trabajo. Si es el único mes, queda un programa vacío del mismo
   * mes.
   */
  static deleteMonth(k) {
    const ks = Object.keys(WS.meses);
    Modal.modal({
      title: 'Eliminar mes',
      ok: 'Eliminar definitivamente',
      body: `Se eliminará el programa de <b>${Util.esc(Estado.mesNombre(k))}</b> con sus órdenes, cargas de ZP11N, variaciones y novedades guardadas en este navegador.${ks.length === 1 ? '<br><br>Es el único mes guardado: quedará un programa vacío del mismo mes.' : ''}<div class="note warn" style="margin-top:10px">Esta acción no se puede deshacer. Si lo necesita después, guarde antes un archivo con “Guardar”.</div>`,
      onOk: () => {
        const st = WS.meses[k];
        if (ks.length === 1) {
          const n = Estado.normalize(Util.clone(st));
          n.ordenes = [];
          n.zpCargas = [];
          n.zp = {};
          n.zpMeta = null;
          n.variaciones = [];
          n.log = [];
          n.calendario = Object.fromEntries(n.maquinas.map(m => [m.id, {}]));
          WS.meses = {[k]: n};
          S = n;
        } else {
          delete WS.meses[k];
          if (k === S.mes) {
            S = Estado.normalize(WS.meses[Object.keys(WS.meses).sort().pop()]);
          }
        }
        if (
          st &&
          st.excelBase &&
          st.excelBase.id !== 'seed' &&
          !Object.values(WS.meses).some(x => x.excelBase && x.excelBase.id === st.excelBase.id)
        )
          IDB.del('tpl:' + st.excelBase.id);
        undoStack = [];
        redoStack = [];
        Estado.persist();
        Estado.setDirty(true);
        Render.render();
        Util.toast(Estado.mesNombre(k) + ' eliminado');
      }
    });
  }

  /**
   * Ventana "Nuevo mes": crea un mes copiando máquinas, catálogo y configuración del mes activo.
   *   - Días del programa = días del mes + 2 (el programa se traslapa con el mes siguiente).
   *   - Opcional: copiar la secuencia (sin OP ni real) y las variaciones.
   *   - Se empieza sin MOT, ZP11N, novedades ni plan del Excel.
   */
  static newMonthModal() {
    const d = Estado.mesRef();
    const nx = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    Modal.modal({
      title: 'Nuevo mes',
      ok: 'Crear mes',
      body: `<div class="frm">
      <div class="fld"><label>Mes</label><input class="inp" type="month" id="nmM" value="${nx.getFullYear()}-${Util.pad(nx.getMonth() + 1)}"></div>
      <div class="fld"><label>Hora de inicio del día productivo</label><input class="inp" type="time" id="nmH" value="${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}"></div>
      <div class="fld full"><label><input type="checkbox" id="nmS" checked> Copiar la secuencia de ${Util.esc(Estado.mesNombre(S.mes))} (sin OP ni producción real)</label></div>
      <div class="fld full"><label><input type="checkbox" id="nmV"> Copiar las variaciones registradas</label></div>
      <div class="full note">El mes nuevo queda guardado aparte: ${Util.esc(Estado.mesNombre(S.mes))} no se modifica y puede volver a él desde el selector de mes. Se copian máquinas, catálogo, matriz de cambios y el Excel base para la descarga.</div>
      <div class="full" id="nmW"></div></div>`,
      onOpen: ov => {
        const chk = () => {
          const k = Util.$('#nmM', ov).value;
          Util.$('#nmW', ov).innerHTML = WS.meses[k]
            ? `<div class="note warn">${Util.esc(Estado.mesNombre(k))} ya existe. Si continúa, se reemplazará.</div>`
            : '';
        };
        Util.$('#nmM', ov).oninput = chk;
        chk();
      },
      onOk: ov => {
        const k = Util.$('#nmM', ov).value;
        const [y, mo] = k.split('-').map(Number);
        if (!y) return false;
        const [hh, mm] = Util.$('#nmH', ov).value.split(':');
        const n = Util.clone(S);
        const dim = new Date(y, mo, 0).getDate();
        Object.assign(n, {
          inicio: `${y}-${Util.pad(mo)}-01T${hh}:${mm}`,
          dias: dim + 2,
          nombre: `Programa de ${LINE.nombre} ${MESES_C[mo - 1]} ${y}`,
          mes: k,
          calendario: Object.fromEntries(S.maquinas.map(m => [m.id, {}])),
          zp: {},
          zpMeta: null,
          zpCargas: [],
          log: [],
          planX: null
        });
        if (!Util.$('#nmV', ov).checked) n.variaciones = [];
        n.ordenes = Util.$('#nmS', ov).checked
          ? n.ordenes.map(o => Object.assign(o, {id: Util.uid(), op: '', real: {}, razon: ''}))
          : [];
        const prev = Estado.mesNombre(S.mes);
        Estado.addMonth(n);
        Estado.addLog('Programa', `Mes creado a partir de ${prev} (${n.ordenes.length} órdenes copiadas)`);
        Estado.persist();
        Render.render();
        UI.fileHandle = null;
        Estado.setDirty(true);
        Util.toast('Mes creado: ' + Estado.mesNombre(k));
      }
    });
  }
}
