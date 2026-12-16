/**
 * @modulo excel/importar-absorbentes-wipes.js
 *
 * Importador de los programas de Absorbentes y Wipes (GANTT + MOVIMIENTOS + DATOS + RESUMEN + ZP11N) y
 * restauración del plan del Excel.
 *
 * Clase ImportarAbsWipes — métodos: importGeneric, restorePX, planSig
 * Usa:    configuracion-linea.js, datos-sap/zp11n-carga.js, excel/importar-datos.js, interfaz/modal.js,
 *         nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/movimientos-tapas-wipes.js,
 *         vistas/variaciones/volumen.js
 */
'use strict';
class ImportarAbsWipes {
  /* ── Importador para programas de Absorbentes / Wipes (estructura GANTT + MOVIMIENTOS + DATOS + RESUMEN + ZP11N) ── */
  static importGeneric(wb, name) {
    const sh = n => {
      const k = wb.SheetNames.find(x => Util.normName(x) === Util.normName(n));
      return k ? wb.Sheets[k] : null;
    };
    const rowsOf = ws => {
      if (!ws || !ws['!ref']) return [];
      const R = XLSX.utils.decode_range(ws['!ref']);
      R.s.r = 0;
      R.s.c = 0;
      return XLSX.utils.sheet_to_json(ws, {header: 1, raw: true, defval: null, range: R, blankrows: true});
    };
    const nN = v => (typeof v === 'string' ? Util.normName(v) : '');
    const isSer = v => typeof v === 'number' && v > 40000 && v < 60000;
    const refS = v => (v == null ? '' : typeof v === 'number' ? String(Number.isInteger(v) ? v : v) : String(v).trim());
    const MQ = LINE.machines || [];
    const idOf = label => {
      const k = Util.normName(label);
      const m = MQ.find(m => m.alias.some(a => Util.normName(a) === k));
      return m ? m.id : null;
    };
    const G = rowsOf(sh('GANTT')),
      MV = rowsOf(sh('MOVIMIENTOS')),
      D = rowsOf(sh('DATOS')),
      RS = rowsOf(sh('RESUMEN INDICADORES')),
      Z = rowsOf(sh('ZP11N'));
    if (!MV.length || !D.length) throw new Error('faltan las hojas MOVIMIENTOS o DATOS');
    // ── DATOS ──
    const hi = D.findIndex(r => r && r.some(x => nN(x) === 'REFERENCIA'));
    const H = D[hi].map(nN);
    const col = (...l) => H.findIndex(h => l.some(x => h.startsWith(x)));
    const cR = col('REFERENCIA'),
      cD = col('DESCRIPCION'),
      cM = col('MAQUINA'),
      cME = col('%ME'),
      cV = col('VELOCIDAD'),
      cC = col('EMBALAJE', 'CONTEO POR CAJA'),
      cVN = col('VEL. NOM'),
      cVR = col('VEL. REAL'),
      cMAQ = H.indexOf('MAQ');
    const cat = {},
      conteoRef = {};
    const DXC = ImportarDatos.dxCols(D[hi]).filter(c => ![cR, cD, cM, cME, cV, cC, cVN, cVR, cMAQ].includes(c.i));
    for (const r of D.slice(hi + 1)) {
      if (!r) continue;
      const ref = refS(r[cR]);
      if (!ref || ref === '0') continue;
      const mid = idOf(cMAQ >= 0 && r[cMAQ] ? r[cMAQ] : r[cM]);
      const cnt = +r[cC] || 1;
      if (!(ref in conteoRef)) conteoRef[ref] = cnt;
      if (!mid || ref === '99999') continue;
      const vn = +(cVN >= 0 ? r[cVN] : r[cV]) || 0,
        vr = cVR >= 0 ? +r[cVR] : NaN;
      if (cat[mid + '|' + ref]) continue; // igual que BUSCARV: manda la primera fila de DATOS
      const x = {};
      for (const {i, lbl} of DXC) {
        const v = ImportarDatos.dxVal(r[i]);
        if (v != null) x[lbl] = v;
      }
      cat[mid + '|' + ref] = {
        ref,
        desc: String(r[cD] || '').trim(),
        maq: mid,
        velNom: vn,
        me: vn && isFinite(vr) ? vr / vn : +r[cME] || 1, // ME = velocidad real ÷ velocidad nominal (o la columna %ME)
        conteo: cnt,
        familia: '',
        x
      };
    }
    const AUX = ImportarDatos.dxAux(n => rowsOf(sh(n)), idOf);
    for (const c of Object.values(cat)) AUX.apply(c);
    const datosCols = DXC.map(c => c.lbl).concat(
      AUX.cols.filter(l => !DXC.some(c => Util.normName(c.lbl) === Util.normName(l)))
    );
    // ── MOVIMIENTOS: secuencia por máquina (la misma que usa la hoja SECUENCIA): # → ref, cajas, unidades, velocidad real ──
    const movSeq = {},
      blkLbl = {}; // título del bloque de MOVIMIENTOS (FP4, CF2…) → máquina
    for (let i = 0; i < MV.length; i++) {
      const r = MV[i] || [];
      const cRef = r.findIndex(x => nN(x) === 'REFERENCIA');
      if (cRef < 1) continue;
      const mid = idOf(r[cRef - 1]);
      if (!mid || movSeq[mid]) continue;
      const Hm = r.map(nN);
      const cop = Hm.indexOf('OP'),
        cu = Hm.findIndex(h => h.startsWith('UNIDADES PROG')),
        cvr = Hm.findIndex(h => h.startsWith('VELOCIDAD REAL'));
      const L = {};
      for (let k = i + 1; k < MV.length; k++) {
        const rr = MV[k] || [];
        const n = rr[cRef - 1],
          rf = refS(rr[cRef]);
        if (typeof n !== 'number') {
          if (nN(rr[cRef - 1]) || k > i + 200) break;
          continue;
        }
        if (!rf) continue;
        L[n] = {
          ref: rf,
          cajas: +rr[cRef + 1] || 0,
          units: cu >= 0 ? +rr[cu] || 0 : 0,
          vel: cvr >= 0 ? +rr[cvr] || 0 : 0,
          op: cop >= 0 && rr[cop] != null && /^\d{5,}/.test(String(rr[cop]).trim()) ? String(rr[cop]).trim() : ''
        };
      }
      movSeq[mid] = L;
      blkLbl[nN(r[cRef - 1])] = mid;
    }
    // ── MOVIMIENTOS: tiempos de cambio (Wipes) ──
    //   "CAMBIO DE FAMILIA" 130 · "CAMBIO DE REFERENCIA" 60 aplican a todas las máquinas; con sufijo
    //   ("CAMBIO DE FAMILIA CF2" 110) solo a la máquina de ese bloque. La app decide el tipo con el FID de DATOS.
    const cambioPar = {}; // { '' | mid: {fam, ref} }
    for (const r of MV)
      (r || []).forEach((x, j) => {
        const k = nN(x),
          mm = /^CAMBIO DE (FAMILIA|REFERENCIA)\s*(.*)$/.exec(k);
        if (!mm) return;
        const v = r.slice(j + 1, j + 4).find(y => typeof y === 'number' && isFinite(y)) ?? null;
        if (v == null) return;
        const suf = mm[2].trim(),
          mid = suf ? blkLbl[suf] || idOf(suf) : '';
        if (suf && !mid) return;
        const P = (cambioPar[mid] = cambioPar[mid] || {});
        P[mm[1] === 'FAMILIA' ? 'fam' : 'ref'] = v;
      });
    // ── MATRIZ CAMBIOS (Absorbentes): fila = referencia que entra, columna = referencia anterior; en días ──
    const matriz = Object.fromEntries(MQ.map(m => [m.id, {}]));
    const MZ = rowsOf(sh('MATRIZ CAMBIOS'));
    if (MZ.length) {
      const hz = MZ.findIndex(r => r && r.some(x => nN(x) === 'CODIGO'));
      if (hz >= 0) {
        const Hz = MZ[hz],
          cMq = Hz.findIndex(x => nN(x).startsWith('MAQUINA')),
          cCo = Hz.findIndex(x => nN(x) === 'CODIGO');
        const vals = [];
        for (const r of MZ.slice(hz + 1))
          for (let j = cCo + 1; j < Hz.length; j++) if (typeof (r || [])[j] === 'number') vals.push(r[j]);
        const enDias = vals.length && Math.max(...vals) <= 1; // la matriz del Excel está en fracción de día
        for (const r of MZ.slice(hz + 1)) {
          if (!r) continue;
          const mid = idOf(r[cMq]),
            ref = refS(r[cCo]);
          if (!mid || !ref) continue;
          for (let j = cCo + 1; j < Hz.length; j++) {
            const prev = refS(Hz[j]),
              v = r[j];
            if (!prev || typeof v !== 'number' || !isFinite(v) || /[A-Z]/i.test(prev)) continue;
            matriz[mid][prev + '>' + ref] = Math.round((enDias ? v * 1440 : v) * 100) / 100; // minutos
          }
        }
      }
    }
    // ── GANTT ──
    let dates0 = null;
    const orders = [],
      planX = {};
    const GS = sh('GANTT');
    for (let i = 0; i < G.length - 1; i++) {
      const r = G[i] || [];
      let mid = null;
      for (let j = 0; j < 8; j++)
        if (typeof r[j] === 'string' && idOf(r[j])) {
          mid = idOf(r[j]);
          break;
        }
      if (!mid || planX[mid]) continue;
      const Hd = (G[i + 1] || []).map(nN);
      if (!Hd.includes('OP')) continue;
      const c = l => Hd.findIndex(h => h.startsWith(l));
      const cO = Hd.indexOf('OP'),
        cOP = c('ORDEN DE PRODUCCION'),
        cRf = c('REFERENCIA'),
        cCj = c('CAJAS PROG'),
        cI = c('FECHA INICIO PRODUCCION'),
        cF = c('FECHA FINAL PRODUCCION');
      const dcols = [];
      (G[i + 1] || []).forEach((v, k) => {
        if (isSer(v)) dcols.push({k, d: Util.serialToDate(v)});
      });
      if (!dates0 && dcols.length) dates0 = dcols[0].d;
      const px = {ord: {}, cols: dcols.length};
      // conteo por caja con el que el Excel convierte el real a unidades: la columna de la fila de real que usa el SUMPRODUCT del TOTAL del bloque
      // (en Absorbentes es la B y en INCO puede estar digitada a mano; en Wipes es la A)
      let cxCol = -1;
      for (let k = i + 2; k < G.length; k++) {
        const rr = G[k] || [];
        if (!rr.slice(0, 8).some(x => nN(x) === 'TOTAL')) continue;
        for (let c2 = 0; c2 < rr.length && cxCol < 0; c2++) {
          const cell = GS && GS[XLSX.utils.encode_cell({r: k, c: c2})];
          const mm =
            cell &&
            cell.f &&
            /SUMPRODUCT\(\s*\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+\s*,\s*\$?([A-Z]{1,3})\$?\d+/i.exec(cell.f);
          if (mm) cxCol = XLSX.utils.decode_col(mm[1].toUpperCase());
        }
        break;
      }
      for (let k = i + 2; k < G.length; k++) {
        const rr = G[k] || [];
        if (rr.slice(0, 8).some(x => nN(x) === 'TOTAL')) break;
        if (typeof rr[cO] !== 'number') continue;
        const ref = refS(rr[cRf]);
        if (!ref || ref === '0') continue;
        const cajas = +rr[cCj] || 0,
          paro = ref === '99999';
        if (paro && cajas >= 0 && cajas < 0.01) continue; // paro de arranque sin duración (los negativos sí se importan)
        const op =
          typeof rr[cOP] === 'number'
            ? rr[cOP] > 0
              ? String(rr[cOP])
              : ''
            : /^\d{5,}/.test(String(rr[cOP] || ''))
              ? String(rr[cOP]).trim()
              : '';
        const mv = (movSeq[mid] || {})[rr[cO]];
        const paroMin = paro && mv && mv.vel > 0 && String(mv.ref) === '99999' ? mv.units / mv.vel : null;
        const o = {
          id: Util.uid(),
          maq: mid,
          op,
          ref: paro ? '99999' : ref,
          cajas: paro ? 0 : cajas,
          horas: paro ? Math.round((paroMin != null && cajas > 0 ? paroMin / 60 : cajas * 24) * 100) / 100 : undefined,
          tipo: paro ? 'paro' : 'normal',
          nota: paro ? 'Paro programado' : '',
          razon: '',
          real: {}
        };
        if (!paro && cxCol >= 0) {
          const cx = +(G[k + 1] || [])[cxCol];
          if (cx > 0) {
            o.cx = cx;
            o.cxRef = o.ref;
          }
        }
        orders.push(o);
        px.ord[o.id] = {
          c: dcols.map(x => {
            const v = +rr[x.k];
            return paro || !isFinite(v) || v < 0 ? 0 : v;
          }),
          ini: typeof rr[cI] === 'number' ? Util.toLocalISO(Util.serialToDate(rr[cI])) : null,
          fin: typeof rr[cF] === 'number' ? Util.toLocalISO(Util.serialToDate(rr[cF])) : null
        };
        if (!paro && !cat[mid + '|' + ref])
          cat[mid + '|' + ref] = {
            ref,
            desc: 'REFERENCIA ' + ref,
            maq: mid,
            velNom: 0,
            me: 1,
            conteo: conteoRef[ref] || 1,
            familia: ''
          };
      }
      planX[mid] = px;
    }
    // ── Sin GANTT (o máquina que no está en el GANTT): la secuencia sale de MOVIMIENTOS y el plan lo calcula la app
    //    con el MOT, las velocidades de DATOS y los tiempos de cambio. Así basta con DATOS + MOVIMIENTOS.
    const sinGantt = [];
    for (const mid of Object.keys(movSeq)) {
      if (orders.some(o => o.maq === mid)) continue;
      const L = movSeq[mid],
        n0 = orders.length;
      for (const n of Object.keys(L)
        .map(Number)
        .sort((a, b) => a - b)) {
        const x = L[n],
          paro = x.ref === '99999';
        if (paro ? x.cajas >= 0 && x.cajas < 0.01 : !(x.cajas > 0)) continue;
        orders.push({
          id: Util.uid(),
          maq: mid,
          op: paro ? '' : x.op,
          ref: x.ref,
          cajas: paro ? 0 : x.cajas,
          horas: paro
            ? Math.round((x.vel > 0 && x.units > 0 ? x.units / x.vel / 60 : x.cajas * 24) * 100) / 100
            : undefined,
          tipo: paro ? 'paro' : 'normal',
          nota: paro ? 'Paro programado' : '',
          razon: '',
          real: {}
        });
        if (!paro && !cat[mid + '|' + x.ref])
          cat[mid + '|' + x.ref] = {
            ref: x.ref,
            desc: 'REFERENCIA ' + x.ref,
            maq: mid,
            velNom: 0,
            me: 1,
            conteo: conteoRef[x.ref] || 1,
            familia: ''
          };
      }
      if (orders.length > n0) sinGantt.push(mid);
    }
    // fecha de inicio sin GANTT: primera fecha de la columna FECHA de MOVIMIENTOS
    if (!dates0)
      for (let i = 0; i < MV.length && !dates0; i++)
        (MV[i] || []).forEach((x, c) => {
          if (dates0 || nN(x) !== 'FECHA') return;
          for (let k = i; k < i + 4 && !dates0; k++) if (isSer((MV[k] || [])[c])) dates0 = Util.serialToDate(MV[k][c]);
        });
    if (!dates0) throw new Error('no se encontraron las fechas del programa (GANTT o columna FECHA de MOVIMIENTOS)');
    // el GANTT puede arrancar el último día del mes anterior (programa de diciembre desde el 30 de noviembre): el programa arranca en su primera fecha
    const mref = new Date(dates0.getFullYear(), dates0.getMonth(), dates0.getDate() + 15); // mes de referencia: 15 días después de la primera fecha
    const ini =
      dates0.getDate() === 1
        ? new Date(dates0.getFullYear(), dates0.getMonth(), 1, 0, 0)
        : new Date(dates0.getFullYear(), dates0.getMonth(), dates0.getDate(), 0, 0);
    // días del programa = desde la primera fecha hasta fin de mes + 2 días de traslape
    const dias = Math.round((new Date(mref.getFullYear(), mref.getMonth() + 1, 1) - ini) / 864e5) + 2;
    // ── RESUMEN: plan diario oficial por máquina (columna "Producción plan") ──
    for (let i = 0; i < RS.length - 2; i++) {
      const r = RS[i] || [];
      r.forEach((v, c) => {
        const mid = typeof v === 'string' ? idOf(v) : null;
        if (!mid || !planX[mid] || planX[mid].dia) return;
        if (nN((RS[i + 1] || [])[c]) !== 'PRODUCCION PLAN') return;
        // columna de fechas: la más cercana a la izquierda cuya fecha cae cerca del GANTT (la producción real, p. ej. 55.080, también parece un serial de fecha)
        const nearD = v => isSer(v) && Math.abs(Util.serialToDate(v) - dates0) < 120 * 864e5;
        let dc = -1;
        for (let k = c - 1; k >= 0; k--)
          if (nearD((RS[i + 2] || [])[k])) {
            dc = k;
            break;
          }
        if (dc < 0) return;
        const dia = Array(dias).fill(0);
        for (let k = i + 2; k < RS.length; k++) {
          const rr = RS[k] || [];
          if (!nearD(rr[dc])) break;
          const d = Math.round((Util.serialToDate(rr[dc]) - ini) / 864e5);
          if (d >= 0 && d < dias) dia[d] = Math.max(0, +rr[c] || 0);
        }
        planX[mid].dia = dia;
      });
    }
    // ── MOVIMIENTOS: disponibilidad diaria ──
    const calendario = {};
    for (let i = 0; i < MV.length; i++) {
      const r = MV[i] || [];
      const cRef = r.findIndex(x => nN(x) === 'REFERENCIA');
      if (cRef < 1) continue;
      const mid = idOf(r[cRef - 1]);
      if (!mid || calendario[mid]) continue;
      let dc = -1;
      for (let k = cRef + 1; k < r.length; k++)
        if (isSer(r[k]) && isSer((MV[i + 1] || [])[k])) {
          dc = k;
          break;
        }
      if (dc < 0) continue;
      const cal = {};
      for (let k = i; k < Math.min(MV.length, i + 40); k++) {
        const rr = MV[k] || [];
        if (!isSer(rr[dc])) continue;
        const d = Math.round((Util.serialToDate(rr[dc]) - ini) / 864e5);
        if (d < 0 || d >= dias) continue;
        const av = Math.max(0, Math.round(+rr[dc + 1] || 0));
        const mot = typeof rr[dc + 3] === 'string' ? rr[dc + 3].trim() : '';
        if (av >= 1440) continue; // día completo: no hace falta guardarlo
        cal[d] = mot ? {paros: [{motivo: mot, min: 1440 - av}]} : {base: av}; // con motivo: paro de (1.440 − disponibles) min; sin motivo: turno reducido
      }
      calendario[mid] = cal;
    }
    // ── armar estado ──
    const maquinas = MQ.map((m, i) => {
      const pm = S.maquinas.find(x => x.id === m.id);
      return {
        id: m.id,
        nombre: m.nombre,
        color: pm ? pm.color : ['#2f6fd6', '#0d9488', '#7c3aed', '#ea580c', '#be185d'][i % 5],
        mismaRef: 0,
        cambioDef: pm ? pm.cambioDef : 0,
        zpNombre: m.zp,
        // regla de cambio por familia (FID) si MOVIMIENTOS trae los parámetros
        cambioFam: (cambioPar[m.id] || {}).fam ?? (cambioPar[''] || {}).fam ?? null,
        cambioRef: (cambioPar[m.id] || {}).ref ?? (cambioPar[''] || {}).ref ?? null
      };
    });
    const st = Estado.normalize({
      version: 1,
      tipo: LINE.tipo,
      nombre: (k => `Programa de ${LINE.nombre} ${MESES_C[+k.slice(5) - 1]} ${k.slice(0, 4)}`)(
        Estado.mesKeyOf({inicio: Util.toLocalISO(ini), dias})
      ),
      inicio: Util.toLocalISO(ini),
      dias,
      horaDia: 0,
      maquinas,
      catalogo: Object.values(cat),
      datosCols,
      matriz,
      calendario: Object.assign(Object.fromEntries(MQ.map(m => [m.id, {}])), calendario),
      ordenes: orders,
      variaciones: [],
      razones: S.razones,
      iop: S.iop,
      zp: {},
      zpCargas: [],
      zpMaqMap: Object.assign(
        {_v2: true},
        Object.fromEntries(MQ.flatMap(m => m.alias.concat([m.zp]).map(a => [Util.normName(a), m.id])))
      ),
      log: [],
      excelBase: {id: 'none', nombre: name},
      _cf: true,
      volMaq: VariacionesVolumen.parseVolMaq(MV, idOf)
    });
    for (const px of Object.values(planX)) {
      // los días del GANTT se alinean con el horizonte
      for (const v of Object.values(px.ord)) {
        v.c = v.c.slice(0, dias);
        while (v.c.length < dias) v.c.push(0);
      }
    }
    st.planX = planX;
    {
      const tp = MovimientosTapasWipes.parseTapa(MV, rowsOf(sh('Hoja1')), refS, ini);
      if (tp) st.tapa = tp;
    } // control de tapas (Wipes, desde diciembre)
    // ── producción real: hoja ZP11N del mismo libro ──
    if (Z.length) {
      const W = Zp11nCarga.zpWideToLong(
        Z.map((r, i) =>
          i === 0 ? (r || []).map(v => (isSer(v) ? Util.fd(Util.serialToDate(v)).replace(/\//g, '.') : v)) : r || []
        )
      );
      if (W) {
        const mmap = st.zpMaqMap;
        const prevS = S;
        S = st;
        try {
          const res = Zp11nCarga.zpAggregate(
            W.hdr,
            W.data,
            {orden: 'Orden', material: 'Material', maquina: 'Máquina', fecha: 'Fecha', cantidad: 'Cantidad'},
            'cj',
            false,
            mmap
          );
          if (!res.error)
            st.zpCargas.push({
              id: Util.uid('z'),
              archivo: 'Hoja ZP11N de ' + name,
              fecha: Util.fdt(new Date()),
              filas: res.valid,
              activa: true,
              heads: Object.fromEntries(W.info.map(x => [x.op, x.head])),
              est: Object.fromEntries(W.info.filter(x => x.estado).map(x => [x.op, x.estado])),
              agg: res.agg,
              rango: res.dateMin ? Util.fd(res.dateMin) + ' – ' + Util.fd(res.dateMax) : ''
            });
        } finally {
          S = prevS;
        }
        Estado.rebuildZP(st);
      }
    }
    for (const m of maquinas) {
      ImportarAbsWipes.planSig(st, m.id, true);
      if (st.planX[m.id]) {
        st.planX[m.id].base = Util.clone(st.ordenes.filter(o => o.maq === m.id));
        st.planX[m.id].cal = Util.clone(st.calendario[m.id] || {});
      }
    }
    Object.defineProperty(st, '_sinGantt', {value: sinGantt, enumerable: false}); // solo para el aviso de importación
    return st;
  }

  /**
   * Vuelve a la secuencia y al plan del Excel de una máquina (deshace los cambios hechos en la app a esa
   * máquina).
   */
  static restorePX(mid) {
    const PX = S.planX && S.planX[mid];
    if (!PX || !PX.base) return Util.toast('No hay un plan del Excel guardado para esta máquina');
    const m = Motor.maqById(mid);
    Modal.modal({
      title: 'Restaurar plan del Excel · ' + Util.esc(m.nombre),
      ok: 'Restaurar',
      body: `Se vuelve a la secuencia, cantidades y disponibilidad del Excel importado para <b>${Util.esc(m.nombre)}</b> (${PX.base.length} órdenes). Se conservan las OP asignadas, la producción real digitada y las razones. Las OP agregadas desde la ZP11N quedan al final. Puede deshacer con Ctrl+Z.`,
      onOk: () =>
        Estado.mutate(
          () => {
            const cur = S.ordenes.filter(o => o.maq === mid),
              extra = cur.filter(o => o.fuente === 'zp' && !PX.base.some(b => b.id === o.id));
            const base = PX.base.map(b => {
              const c = S.ordenes.find(o => o.id === b.id);
              return Object.assign(Util.clone(b), c ? {op: c.op, real: c.real, razon: c.razon, nota: c.nota} : {});
            });
            const first = S.ordenes.findIndex(o => o.maq === mid);
            const pos = first < 0 ? S.ordenes.length : first;
            S.ordenes = S.ordenes.filter(o => o.maq !== mid && !base.some(b => b.id === o.id));
            S.ordenes.splice(Math.min(pos, S.ordenes.length), 0, ...base, ...extra);
            S.calendario[mid] = Util.clone(PX.cal || S.calendario[mid] || {});
          },
          'Plan del Excel restaurado',
          {log: {tipo: 'Secuencia', desc: `${m.nombre}: se restauró la secuencia y el plan del Excel`, maq: mid}}
        )
    });
  }

  /**
   * "Firma" de la secuencia de una máquina: inicio, días, órdenes (referencia, cajas, tipo, horas, cambio) y
   * calendario. Si la firma actual es distinta a la guardada al importar, el plan del Excel deja de aplicar y
   * la app recalcula.
   * @param set  si es true, guarda la firma actual como la del plan del Excel
   */
  static planSig(st, mid, set) {
    const sig = JSON.stringify([
      st.inicio,
      st.dias,
      st.ordenes
        .filter(o => o.maq === mid && o.fuente !== 'zp')
        .map(o => [o.id, o.ref, +o.cajas || 0, o.tipo, +o.horas || 0, o.cambio ?? '']),
      st.calendario[mid] || {}
    ]);
    if (set && st.planX && st.planX[mid]) st.planX[mid].sig = sig;
    return sig;
  }
}
