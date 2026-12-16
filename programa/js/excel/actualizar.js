/**
 * @modulo excel/actualizar.js
 *
 * Actualizar: vuelve a leer el Excel base guardado con la versión actual de la app, conservando lo trabajado;
 * y deshacer la última actualización.
 *
 * Define: ACT_KEEP, actualizarDesdeExcel, deshacerActualizacion
 * Usa:    configuracion-linea.js, datos-sap/mb51.js, excel/importar-absorbentes-wipes.js,
 *         excel/importar-tampones.js, excel/xml-plantilla.js, interfaz/modal.js, interfaz/render.js,
 *         nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/schedule-adherence.js
 */
'use strict';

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

/**
 * Actualizar: vuelve a leer el Excel base guardado en el navegador con la versión actual del programa.
 *   Se vuelven a leer: secuencia y OP del GANTT, plan diario, DATOS, MOVIMIENTOS y conteos.
 *   Se conservan: ZP11N y BD cargadas, variaciones, razones, fotos del S.A, configuración de máquinas (color,
 *   cambios, familia, indicadores) y, por orden (misma OP + referencia + máquina), la razón y la exclusión
 *   del S.A.
 * Guarda una copia del mes para poder deshacer la actualización.
 */
async function actualizarDesdeExcel() {
  const b = S.excelBase || {};
  if (!b.id || b.id === 'none')
    return toast(
      'Este mes no tiene un Excel base guardado: impórtelo una vez con “Importar programa desde Excel”.',
      6000
    );
  let buf = null;
  try {
    buf = b.id === 'seed' ? await getTemplate() : ((await IDB.get('tpl:' + b.id)) || {}).buf;
  } catch (e) {
    /* sin plantilla */
  }
  if (!buf) return toast('No se encontró el Excel base en este navegador; vuelva a importarlo una vez.', 6000);
  const ed = (S.log || []).filter(
    e => !/^(Programa|Configuración|Indicadores|Schedule Adherence|Descargas)$/.test(e.tipo)
  ).length;
  modal({
    title: 'Actualizar desde el Excel',
    ok: '↻ Actualizar',
    body: `<p>Se vuelve a leer <b>${esc(b.nombre || 'el Excel base')}</b> (guardado en este navegador) con esta versión del programa, sin tener que buscar el archivo otra vez.</p>
    <div class="note"><b>Se vuelven a leer del Excel:</b> secuencia y OP del GANTT, plan diario (RESUMEN INDICADORES), DATOS, MOVIMIENTOS y conteos.<br>
    <b>Se conservan:</b> las ZP11N y la BD (MB51) cargadas, variaciones y su histórico, razones del árbol de pérdidas, fotos del Schedule Adherence, meta y cortes, máquinas que afectan los indicadores, control de tapas y novedades.</div>
    ${ed ? `<div class="note warn" style="margin-top:10px">Hay <b>${ed}</b> cambios registrados en la app para este mes (secuencia, cajas, paros, alimentación…). Los que no estén en el Excel se reemplazan por lo que diga el Excel. Si después quiere volver atrás, use “Deshacer última actualización” en el menú ⋯.</div>` : ''}`,
    onOk: async () => {
      toast('Actualizando desde ' + (b.nombre || 'el Excel') + '…', 6000);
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
        st = LINE.tipo === 'TAMPONES' ? importWorkbook(wb, b.nombre || '') : importGeneric(wb, b.nombre || '');
        st.bd = bdFromWorkbook(wb, st);
      } catch (e) {
        console.error(e);
        return toast('No se pudo leer el Excel base: ' + e.message, 6000);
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
          st[key] = clone(prev[key]);
      if (LINE.tipo === 'TAMPONES') st.zpMaqMap = prev.zpMaqMap;
      if ((prev.zpCargas || []).length) {
        st.zpCargas = clone(prev.zpCargas);
        rebuildZP(st);
      }
      if (prev.bd && Object.keys(prev.bd).length) st.bd = clone(prev.bd);
      if (prev.plane) st.plane = prev.plane; // paradas de PLAIN (árbol de pérdidas)
      if (prev.planeMap) st.planeMap = clone(prev.planeMap);
      // razón y "no cuenta en el S.A" por orden (misma OP y referencia)
      const okey = o => (o.op ? opKey(o.op) : '') + '|' + o.ref + '|' + o.maq; // misma orden = misma OP + referencia + máquina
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
      st.excelBase = clone(prev.excelBase);
      st.mes = k;
      st.log = clone(prev.log || []);
      WS._deshacerAct = {k, st: clone(prev), at: new Date().toISOString()};
      addMonth(st);
      UI.corte = corte;
      addLog(
        'Programa',
        `Actualizado desde el Excel base ${b.nombre || ''}: ${st.ordenes.length} órdenes${nr ? `, se conservaron ${nr} razones` : ''}${mesKeyOf(st) !== k ? ` (el Excel parece ser de ${mesNombre(mesKeyOf(st))})` : ''}`
      );
      persist();
      render();
      setDirty(true);
      toast(`${mesNombre(k)} actualizado desde el Excel`);
    }
  });
}

/** Vuelve el mes a como estaba antes de la última actualización desde el Excel. */
function deshacerActualizacion() {
  const d = WS._deshacerAct;
  if (!d || !d.st) return toast('No hay una actualización para deshacer.');
  modal({
    title: 'Deshacer última actualización',
    ok: 'Deshacer',
    body: `Vuelve ${esc(mesNombre(d.k))} a como estaba antes de actualizar desde el Excel (${fdt(new Date(d.at))}).`,
    onOk: () => {
      const st = d.st;
      delete WS._deshacerAct;
      addMonth(st);
      addLog('Programa', 'Se deshizo la última actualización desde el Excel');
      persist();
      render();
      toast('Actualización deshecha');
    }
  });
}
