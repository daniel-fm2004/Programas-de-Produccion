/**
 * @modulo excel/importar.js
 *
 * Importar el programa del mes desde el Excel original (.xlsm): elige el importador según la línea y crea o
 * reemplaza el mes.
 *
 * Clase Importar — métodos: handleImportX
 * Usa:    configuracion-linea.js, datos-sap/mb51.js, excel/importar-absorbentes-wipes.js,
 *         excel/importar-datos.js, excel/importar-tampones.js, interfaz/modal.js, interfaz/render.js,
 *         nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/gantt.js,
 *         vistas/movimientos-tapas-wipes.js
 */
'use strict';
class Importar {
  /**
   * Importa el programa del mes desde el Excel original (.xlsm):
   *   1. lee solo las hojas necesarias (en Absorbentes y Wipes: GANTT, MOVIMIENTOS, DATOS, RESUMEN INDICADORES,
   *   ZP11N, BD, telas y frecuencias);
   *   2. usa el importador de la línea (importWorkbook para Tampones, importGeneric para Absorbentes y Wipes);
   *   3. guarda el archivo en el navegador como "Excel base" del mes (para Actualizar y para descargar el Excel
   *   original);
   *   4. muestra un resumen y crea o reemplaza el mes.
   */
  static async handleImportX(file) {
    Util.toast('Leyendo ' + file.name + '…', 6000);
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
    let buf, wb;
    try {
      buf = await file.arrayBuffer();
      wb = XLSX.read(buf, {type: 'array', cellDates: false, sheets, sheetRows: 60000});
    } catch (e) {
      return Util.toast('No se pudo leer el Excel: ' + e.message, 5000);
    }
    try {
      const st =
        LINE.tipo === 'TAMPONES'
          ? ImportarTampones.importWorkbook(wb, file.name)
          : ImportarAbsWipes.importGeneric(wb, file.name);
      st.bd = Mb51.bdFromWorkbook(wb, st);
      const k = Estado.mesKeyOf(st),
        n = st.ordenes.length,
        existe = !!WS.meses[k];
      Modal.modal({
        title: 'Importar programa desde Excel',
        ok: existe ? `Reemplazar ${Estado.mesNombre(k)}` : `Crear ${Estado.mesNombre(k)}`,
        body: `<div class="note">Se encontraron <b>${n}</b> órdenes en ${st.maquinas.length} máquinas (${st.maquinas.map(m => m.nombre + ': ' + st.ordenes.filter(o => o.maq === m.id).length).join(' · ')}), ${st.catalogo.length} referencias y ${st.variaciones.length} variaciones.${(() => {
          const L = ImportarDatos.cxDif(st);
          return L.length
            ? `<br><span class="tag warn">Conteo por caja</span> En el GANTT del Excel, ${L.length} fila${L.length > 1 ? 's' : ''} de real usa${L.length > 1 ? 'n' : ''} un conteo distinto al de DATOS: ${L.slice(
                0,
                8
              )
                .map(
                  x =>
                    `${Util.esc(x.maq)} ref ${Util.esc(x.ref)}${x.op ? ' (OP ' + Util.esc(x.op) + ')' : ''}: GANTT ${x.cx}, DATOS ${x.dat}`
                )
                .join(
                  ' · '
                )}${L.length > 8 ? ' …' : ''}. El real se calcula con el del GANTT, igual que el indicador del Excel; revise cuál es el correcto.`
            : '';
        })()}${st.tapa ? ` Control de tapas: ${st.tapa.refs.length} referencias con tapa, inventario inicial ${Util.n0(st.tapa.inicial)} y ${st.tapa.llegadas.length} llegadas.` : ''} Inicio: ${Util.esc(st.inicio.replace('T', ' '))}.</div>
        <p>El programa se guardará como <b>${Util.esc(Estado.mesNombre(k))}</b>${existe ? ' <span class="tag warn">ya existe: se reemplazará</span>' : ' (mes nuevo; los demás meses no se tocan)'}.</p>
        ${
          LINE.tipo === 'TAMPONES'
            ? `<p class="muted">Este Excel queda como <b>base para “Descargar Excel”</b> de ese mes: la descarga será el mismo archivo con los cambios hechos en la app. La producción real digitada en el Gantt del Excel se importa como valores manuales.</p>`
            : st._sinGantt && st._sinGantt.length
              ? `<p class="muted"><b>${st._sinGantt.map(id => Util.esc((Motor.maqById(id) || {nombre: id}).nombre || id)).join(', ')}</b> no ${st._sinGantt.length > 1 ? 'están' : 'está'} en un GANTT: su secuencia se toma de MOVIMIENTOS y el plan, las fechas y los cambios los calcula la app con DATOS y el MOT.</p>`
              : `<p class="muted">Se toman la secuencia y las OP del GANTT, el plan diario del Excel (hoja RESUMEN INDICADORES), velocidades y conteos de DATOS, disponibilidad de MOVIMIENTOS y la producción real de la hoja ZP11N (${st.zpCargas.length ? Object.keys(st.zp).length + ' OP' : 'sin datos'}).</p>`
        }`,
        onOk: async () => {
          const id = Util.uid('t');
          await IDB.set('tpl:' + id, {nombre: file.name, buf});
          const prev = S;
          for (const m of st.maquinas) {
            const pm = prev.maquinas.find(x => x.id === m.id);
            if (pm)
              Object.assign(m, {
                color: pm.color,
                mismaRef: pm.mismaRef,
                cambioDef: pm.cambioDef,
                zpNombre: pm.zpNombre || m.zpNombre
              });
          }
          Object.assign(st, {
            razones: st.razones.length ? st.razones : prev.razones,
            iop: prev.iop,
            plantilla: prev.plantilla,
            zpMaqMap: LINE.tipo === 'TAMPONES' ? prev.zpMaqMap : st.zpMaqMap,
            zpMap: prev.zpMap,
            excelBase: {id, nombre: file.name},
            mes: k,
            log: []
          });
          if (!st.tapa && prev.tapa) st.tapa = MovimientosTapasWipes.tapaNew(prev.tapa);
          st.maquinas.forEach(m => {
            const pm = (prev.maquinas || []).find(x => x.id === m.id);
            if (pm && pm.kpi != null) m.kpi = pm.kpi;
            if (pm && pm.familia) m.familia = pm.familia;
          }); // las máquinas excluidas de los indicadores siguen excluidas   // se conservan las referencias con tapa y los factores; inventario y llegadas arrancan en cero
          Estado.addMonth(st);
          Estado.addLog('Programa', `Programa importado desde ${file.name} (${n} órdenes)`);
          Estado.persist();
          Render.render();
          UI.fileHandle = null;
          Estado.setDirty(true);
          Util.toast(`${Estado.mesNombre(k)} importado desde ${file.name}`);
        }
      });
    } catch (e) {
      console.error(e);
      Util.toast('El Excel no tiene la estructura esperada del programa: ' + e.message, 6000);
    }
  }
}
