/**
 * @modulo excel/actualizar.js
 *
 * Actualizar: vuelve a leer el Excel base guardado con la versión actual de la app, conservando lo trabajado;
 * y deshacer la última actualización.
 *
 * Clase Actualizar — métodos: actualizarDesdeExcel, deshacerActualizacion
 *
 * Define: ACT_KEEP
 * Usa:    configuracion-linea.js, datos-sap/mb51.js, excel/importar-absorbentes-wipes.js,
 *         excel/importar-tampones.js, excel/importar.js, excel/xml-plantilla.js, interfaz/modal.js,
 *         interfaz/render.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';
class Actualizar {
  /**
   * Actualizar: vuelve a leer el Excel base guardado en el navegador con la versión actual del programa.
   *   Se vuelven a leer: secuencia y OP del GANTT, plan diario, DATOS, MOVIMIENTOS y conteos.
   *   Se conservan: ZP11N y BD cargadas, variaciones, razones, fotos del S.A, configuración de máquinas (color,
   *   cambios, familia, indicadores) y, por orden (misma OP + referencia + máquina), la razón y la exclusión
   *   del S.A.
   * Guarda una copia del mes para poder deshacer la actualización.
   */
  static async actualizarDesdeExcel() {
    const b = S.excelBase || {};
    if (!b.id || b.id === 'none')
      return Util.toast(
        'Este mes no tiene un Excel base guardado: impórtelo una vez con “Importar programa desde Excel”.',
        6000
      );
    let buf = null;
    try {
      buf = b.id === 'seed' ? await XmlPlantilla.getTemplate() : ((await IDB.get('tpl:' + b.id)) || {}).buf;
    } catch (e) {
      /* sin plantilla */
    }
    if (!buf) return Util.toast('No se encontró el Excel base en este navegador; vuelva a importarlo una vez.', 6000);
    const ed = (S.log || []).filter(
      e => !/^(Programa|Configuración|Indicadores|Schedule Adherence|Descargas)$/.test(e.tipo)
    ).length;
    Modal.modal({
      title: 'Actualizar desde el Excel',
      ok: '↻ Actualizar',
      body: `<p>Se vuelve a leer <b>${Util.esc(b.nombre || 'el Excel base')}</b> (guardado en este navegador) con esta versión del programa, sin tener que buscar el archivo otra vez.</p>
      <div class="note"><b>Se vuelven a leer del Excel:</b> secuencia y OP del GANTT, plan diario (RESUMEN INDICADORES), DATOS, MOVIMIENTOS y conteos.<br>
      <b>Se conservan:</b> las ZP11N y la BD (MB51) cargadas, variaciones y su histórico, razones del árbol de pérdidas, fotos del Schedule Adherence, meta y cortes, máquinas que afectan los indicadores, control de tapas y novedades.</div>
      ${ed ? `<div class="note warn" style="margin-top:10px">Hay <b>${ed}</b> cambios registrados en la app para este mes (secuencia, cajas, paros, alimentación…). Los que no estén en el Excel se reemplazan por lo que diga el Excel. Si después quiere volver atrás, use “Deshacer última actualización” en el menú ⋯.</div>` : ''}`,
      onOk: async () => {
        Util.toast('Actualizando desde ' + (b.nombre || 'el Excel') + '…', 6000);
        const sheets =
          LINE.tipo === 'TAMPONES'
            ? undefined
            : [
                'GANTT',
                'MOVIMIENTOS',
                'DATOS',
                'RESUMEN INDICADORES',
                'ZP11N',
                'BD',
                'BD MB51',
                'Grupos de telas',
                'FRECUENCIAS -CICLOS',
                'Hoja1',
                'MATRIZ CAMBIOS'
              ];
        let st;
        try {
          const wb = XLSX.read(buf, {type: 'array', cellDates: false, sheets, sheetRows: 60000});
          st =
            LINE.tipo === 'TAMPONES'
              ? ImportarTampones.importWorkbook(wb, b.nombre || '')
              : ImportarAbsWipes.importGeneric(wb, b.nombre || '');
          st.bd = Mb51.bdFromWorkbook(wb, st);
        } catch (e) {
          console.error(e);
          return Util.toast('No se pudo leer el Excel base: ' + e.message, 6000);
        }
        const prev = S,
          k = prev.mes;
        for (const m of st.maquinas) {
          const pm = prev.maquinas.find(x => x.id === m.id);
          if (pm)
            Object.assign(
              m,
              {color: pm.color, mismaRef: pm.mismaRef, cambioDef: pm.cambioDef, zpNombre: pm.zpNombre || m.zpNombre},
              pm.kpi != null ? {kpi: pm.kpi} : {},
              pm.familia ? {familia: pm.familia} : {}
            );
        }
        for (const key of ACT_KEEP)
          if (prev[key] !== undefined && !(Array.isArray(prev[key]) && !prev[key].length && st[key] && st[key].length))
            st[key] = Util.clone(prev[key]);
        if (LINE.tipo === 'TAMPONES') st.zpMaqMap = prev.zpMaqMap;
        if ((prev.zpCargas || []).length) {
          st.zpCargas = Util.clone(prev.zpCargas);
          Estado.rebuildZP(st);
        }
        if (prev.bd && Object.keys(prev.bd).length) st.bd = Util.clone(prev.bd);
        if (prev.plane) st.plane = prev.plane; // paradas de PLAIN (árbol de pérdidas)
        if (prev.planeMap) st.planeMap = Util.clone(prev.planeMap);
        // razón y "no cuenta en el S.A" por orden (misma OP y referencia)
        const okey = o => (o.op ? Motor.opKey(o.op) : '') + '|' + o.ref + '|' + o.maq; // misma orden = misma OP + referencia + máquina
        const pmap = {};
        for (const o of prev.ordenes) pmap[okey(o)] = o;
        let nr = 0;
        for (const o of st.ordenes) {
          const p = pmap[okey(o)];
          if (!p) continue;
          if (p.razon) {
            o.razon = p.razon;
            nr++;
          }
          if (p.n1) o.n1 = p.n1; // niveles 1 y 2 del S.A
          if (p.n2) o.n2 = p.n2;
          if (p.saOff) o.saOff = true;
        }
        const corte = UI.corte;
        st.excelBase = Util.clone(prev.excelBase);
        st.mes = k;
        st.log = Util.clone(prev.log || []);
        WS._deshacerAct = {k, st: Util.clone(prev), at: new Date().toISOString()};
        Estado.addMonth(st);
        UI.corte = corte;
        Estado.addLog(
          'Programa',
          `Actualizado desde el Excel base ${b.nombre || ''}: ${st.ordenes.length} órdenes${nr ? `, se conservaron ${nr} razones` : ''}${Estado.mesKeyOf(st) !== k ? ` (el Excel parece ser de ${Estado.mesNombre(Estado.mesKeyOf(st))})` : ''}`
        );
        Estado.persist();
        Render.render();
        Estado.setDirty(true);
        Util.toast(`${Estado.mesNombre(k)} actualizado desde el Excel`);
      }
    });
  }

  /** Vuelve el mes a como estaba antes de la última actualización desde el Excel. */
  static deshacerActualizacion() {
    const d = WS._deshacerAct;
    if (!d || !d.st) return Util.toast('No hay una actualización para deshacer.');
    Modal.modal({
      title: 'Deshacer última actualización',
      ok: 'Deshacer',
      body: `Vuelve ${Util.esc(Estado.mesNombre(d.k))} a como estaba antes de actualizar desde el Excel (${Util.fdt(new Date(d.at))}).`,
      onOk: () => {
        const st = d.st;
        delete WS._deshacerAct;
        Estado.addMonth(st);
        Estado.addLog('Programa', 'Se deshizo la última actualización desde el Excel');
        Estado.persist();
        Render.render();
        Util.toast('Actualización deshecha');
      }
    });
  }
}

/* ── Actualizar: vuelve a leer el Excel base del mes con esta versión de la app, sin perder lo trabajado en la app ── */
const ACT_KEEP = [
  'razones',
  'iop',
  'plantilla',
  'zpMap',
  'saCfg',
  'saCierres',
  'saDia',
  'fuenteFechas',
  'cvpNeto',
  '_brutoMig',
  'tapa',
  'variaciones'
];
