/**
 * @modulo excel/importar-tampones.js
 *
 * Importador del programa de Tampones (.xlsm).
 *
 * Clase ImportarTampones — métodos: importWorkbook
 * Usa:    configuracion-linea.js, excel/importar-datos.js, nucleo/estado.js, nucleo/motor.js,
 *         nucleo/utilidades.js, vistas/variaciones/volumen.js
 */
'use strict';
class ImportarTampones {
  /**
   * Importa el programa de Tampones (.xlsm). Lee, en este orden:
   *   catálogo (hoja DATOS), fecha de inicio, bloques por máquina KOALA (secuencia, cajas y calendario
   *   disponible de las columnas S a V), OP y real del GANTT (con las fórmulas de Plain), matriz de cambios,
   *   variaciones y árbol de pérdidas; al final completa el catálogo con las referencias del programa.
   * @returns un mes listo para usar (ya normalizado)
   */
  static importWorkbook(wb, name) {
    const sh = n => {
      const k = wb.SheetNames.find(x => x.trim().toUpperCase() === n.toUpperCase());
      return k ? wb.Sheets[k] : null;
    };
    const val = (ws, r, c) => {
      const cell = ws[XLSX.utils.encode_cell({r, c})];
      return cell ? cell.v : null;
    };
    const rng = ws => XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
    const str = v => (v == null ? '' : String(v).trim());
    const mId = nm => {
      nm = str(nm).toUpperCase();
      const m = /KOALA\s*(\d+)/.exec(nm);
      return m ? 'K' + m[1] : nm;
    };
    const D = sh('DATOS'),
      MV = sh('MOVIMIENTOS'),
      G = sh('GANTT'),
      MX = sh('MATRIZ DE CAMBIOS'),
      V = sh('Variaciones'),
      A = sh('ARBOL DE PERDIDAS');
    if (!MV) throw new Error('no se encontró la hoja MOVIMIENTOS');
    // catálogo
    const catalogo = [];
    let datosColsT = [];
    if (D) {
      const R = rng(D);
      let hr = -1,
        hc = -1;
      for (let r = 0; r <= Math.min(R.e.r, 10) && hr < 0; r++)
        for (let c = 0; c <= R.e.c; c++)
          if (str(val(D, r, c)).toUpperCase() === 'REFERENCIA') {
            hr = r;
            hc = c;
            break;
          }
      const DXC =
        hr >= 0
          ? ImportarDatos.dxCols(Array.from({length: R.e.c + 1}, (_, c) => val(D, hr, c))).filter(c => c.i > hc + 5)
          : [];
      datosColsT = DXC.map(c => c.lbl);
      if (hr >= 0)
        for (let r = hr + 1; r <= R.e.r; r++) {
          const ref = str(val(D, r, hc));
          if (!ref || ref === '99999') continue;
          const me = Util.parseNum(val(D, r, hc + 3));
          const x = {};
          for (const {i, lbl} of DXC) {
            const v = ImportarDatos.dxVal(val(D, r, i));
            if (v != null) x[lbl] = v;
          }
          catalogo.push({
            ref,
            desc: str(val(D, r, hc + 1)),
            maq: mId(val(D, r, hc + 2)),
            me: isNaN(me) ? 0 : me,
            velNom: Util.parseNum(val(D, r, hc + 4)) || 0,
            conteo: Util.parseNum(val(D, r, hc + 5)) || 1,
            familia: '',
            x
          });
        }
    }
    // inicio
    let inicio = null;
    const RM = rng(MV);
    for (let r = 0; r <= RM.e.r && !inicio; r++)
      if (/INICIO SEMANA 1/i.test(str(val(MV, r, 1)))) {
        const v = val(MV, r, 2);
        if (typeof v === 'number') inicio = Util.serialToDate(v);
      }
    // bloques
    const maquinas = [],
      ordenes = [],
      calendario = {};
    let dias = 32;
    for (let r = 0; r <= RM.e.r; r++) {
      const e = str(val(MV, r, 4)),
        f = str(val(MV, r, 5)).toUpperCase();
      if (f !== 'REFERENCIA' || !e) continue;
      const id = e.toUpperCase();
      const blk = [];
      let rr = r + 1;
      for (; rr <= RM.e.r && str(val(MV, rr, 4)).toUpperCase() !== 'TOTAL'; rr++) {
        const ref = str(val(MV, rr, 5));
        if (ref) blk.push({ref, cajas: Util.parseNum(val(MV, rr, 6)) || 0});
      }
      // calendario columnas S..V a partir de la fila del encabezado
      const cal = {};
      const base0 = inicio || new Date();
      for (let k = r; k <= rr; k++) {
        const dv = val(MV, k, 18);
        if (typeof dv !== 'number') continue;
        const dd = Util.serialToDate(dv);
        const idx = Math.round(
          (new Date(dd.getFullYear(), dd.getMonth(), dd.getDate()) -
            new Date(base0.getFullYear(), base0.getMonth(), base0.getDate())) /
            864e5
        );
        if (idx < 0 || idx >= 62) continue;
        const av = Util.parseNum(val(MV, k, 19)),
          mot = str(val(MV, k, 20)),
          mn = Util.parseNum(val(MV, k, 21)) || 0;
        if (isNaN(av)) continue;
        const ent = {};
        const base = av + mn;
        if (Math.abs(base - 1440) > 0.01) ent.base = Math.max(0, Math.round(base));
        if (mot || mn) ent.paros = [{motivo: mot || 'Paro', min: mn}];
        if (Object.keys(ent).length) cal[idx] = ent;
        dias = Math.max(dias, idx + 1);
      }
      if (!blk.length && !S.maquinas.some(m => m.id === id)) continue;
      const pm = S.maquinas.find(m => m.id === id);
      maquinas.push({
        id,
        nombre: pm ? pm.nombre : 'KOALA ' + id.replace(/^K/, ''),
        color: pm ? pm.color : ['#2a78d6', '#1baf7a', '#6250d6', '#eb6834'][maquinas.length % 4],
        mismaRef: pm ? pm.mismaRef : 0,
        cambioDef: pm ? pm.cambioDef : 480
      });
      calendario[id] = cal;
      for (const b of blk)
        ordenes.push({
          id: Util.uid(),
          maq: id,
          op: '',
          ref: b.ref,
          cajas: Math.round(b.cajas * 1000) / 1000,
          tipo: b.ref === '99999' ? 'paro' : 'normal',
          horas: b.ref === '99999' ? 8 : undefined,
          nota: '',
          razon: '',
          real: {}
        });
    }
    // OP y real desde GANTT
    if (G) {
      const RG = rng(G);
      for (let r = 0; r <= RG.e.r; r++) {
        const id = mId(val(G, r, 1));
        if (!/^K\d+$/.test(id) || str(val(G, r + 1, 1)).toUpperCase() !== 'OP') continue;
        const list = ordenes.filter(o => o.maq === id);
        if (!list.length || list._done) continue;
        let dayCol = 20;
        for (let c = 0; c <= RG.e.c; c++)
          if (typeof val(G, r + 1, c) === 'number' && val(G, r + 1, c) > 40000) {
            dayCol = c;
            break;
          }
        list.forEach((o, k) => {
          const row = r + 2 + 2 * k;
          const op = val(G, row, 2);
          if (op != null && op !== '' && String(op) !== '0') o.op = String(op).replace(/\.0+$/, '');
          const rz = str(val(G, row, 19));
          if (rz) o.razon = rz;
          for (let d = 0; d < dias; d++) {
            const v = val(G, row + 1, dayCol + d);
            if (typeof v === 'number' && v > 0) {
              o.realX = o.realX || {};
              o.realX[d] = Math.round(v * 1000) / 1000;
            }
          }
        });
        list._done = true;
      }
    }
    // matriz
    const matriz = {};
    if (MX) {
      const RX = rng(MX);
      for (let r = 0; r <= RX.e.r; r++) {
        const id = mId(val(MX, r, 0));
        if (!/^K\d+$/.test(id)) continue;
        const refs = [];
        for (let c = 1; c <= RX.e.c; c++) {
          const v = str(val(MX, r, c));
          if (!v) break;
          refs.push(v);
        }
        matriz[id] = matriz[id] || {};
        for (let i = 0; i < refs.length; i++) {
          const fr = str(val(MX, r + 1 + i, 0));
          if (!fr) break;
          for (let j = 0; j < refs.length; j++) {
            const v = val(MX, r + 1 + i, 1 + j);
            if (typeof v === 'number' && fr !== refs[j]) matriz[id][fr + '>' + refs[j]] = Math.round(v * 1440);
          }
        }
      }
    }
    // variaciones
    const variaciones = [];
    if (V) {
      const RV = rng(V);
      // columnas de comentarios (si la hoja las tiene)
      const cCom = k => {
        for (let c = 0; c <= RV.e.c; c++)
          if (
            Util.normName(str(val(V, 0, c)))
              .replace(/[^A-Z]/g, '')
              .startsWith(k)
          )
            return c;
        return -1;
      };
      const cPlanta = cCom('COMENTARIOSPLANTA'),
        cPlanner = cCom('COMENTARIOSPLANNER');
      for (let r = 1; r <= RV.e.r; r++) {
        const ref = str(val(V, r, 3));
        if (!ref) continue;
        const fv = val(V, r, 1);
        variaciones.push({
          id: Util.uid('v'),
          fecha: typeof fv === 'number' ? Util.dkey(Util.serialToDate(fv)) : '',
          maq: mId(val(V, r, 2)),
          ref,
          desc: str(val(V, r, 4)),
          ini: Util.parseNum(val(V, r, 5)) || 0,
          sol: Util.parseNum(val(V, r, 6)) || 0,
          real: val(V, r, 7) ?? '',
          mesSol: str(val(V, r, 9)),
          mesImp: str(val(V, r, 10)),
          solicita: str(val(V, r, 11)),
          causa: str(val(V, r, 12)),
          aceptada: /x|si|sí/i.test(str(val(V, r, 13))) ? 'Sí' : '',
          comPlanta: cPlanta >= 0 ? str(val(V, r, cPlanta)) : '',
          comPlanner: cPlanner >= 0 ? str(val(V, r, cPlanner)) : ''
        });
      }
    }
    // árbol
    const razones = [];
    if (A) {
      const RA = rng(A);
      let cur = null;
      for (let r = 1; r <= RA.e.r; r++) {
        const a = str(val(A, r, 0)),
          b = str(val(A, r, 1)),
          c = str(val(A, r, 2));
        if (a) {
          cur = {expl: a, area: b, motivos: []};
          razones.push(cur);
        }
        if (c && cur) cur.motivos.push(c);
      }
    }
    // completar catálogo con refs del programa
    for (const o of ordenes)
      if (o.tipo !== 'paro' && !catalogo.some(c => c.ref === o.ref)) {
        const pc = S.catalogo.find(c => c.ref === o.ref);
        catalogo.push(
          pc
            ? Util.clone(pc)
            : {ref: o.ref, desc: 'REFERENCIA ' + o.ref, maq: o.maq, me: 0.6, velNom: 120, conteo: 1300, familia: ''}
        );
      }
    for (const pc of S.catalogo)
      if (!catalogo.some(c => c.ref === pc.ref && c.maq === pc.maq)) catalogo.push(Util.clone(pc));
    const ini = inicio || Motor.startDate();
    return {
      version: 1,
      tipo: LINE.tipo,
      nombre: (k => 'Programa de ' + LINE.nombre + ' ' + MESES_C[+k.slice(5) - 1] + ' ' + k.slice(0, 4))(
        Estado.mesKeyOf({inicio: Util.toLocalISO(ini), dias})
      ),
      inicio: Util.toLocalISO(ini),
      dias,
      maquinas,
      catalogo,
      datosCols: datosColsT,
      matriz: Object.assign(Object.fromEntries(maquinas.map(m => [m.id, S.matriz[m.id] || {}])), matriz),
      calendario,
      ordenes,
      variaciones,
      razones,
      zp: {},
      zpMeta: null,
      volMaq: VariacionesVolumen.parseVolMaq(
        XLSX.utils.sheet_to_json(MV, {header: 1, raw: true, defval: null, blankrows: true}),
        nm => {
          const k = Util.normName(nm),
            m = /^K\s*(\d)$/i.exec(nm.trim());
          if (m) return 'K' + m[1];
          const x = S.maquinas.find(x => Util.normName(x.id) === k || Util.normName(x.nombre) === k);
          return x ? x.id : null;
        }
      )
    };
  }
}
