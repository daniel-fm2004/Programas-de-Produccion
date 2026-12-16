/**
 * @modulo excel/exportar-original.js
 *
 * Descarga del Excel ORIGINAL con los cambios de la app (se conservan formatos, fórmulas, tablas dinámicas y
 * macros).
 *
 * Clase ExportarOriginal — métodos: pickTemplate, noTemplateModal, exportOriginalGen, paroNegSecuencia,
 *         paroNegFx, exportOriginal, exportFinish
 * Usa:    configuracion-linea.js, excel/exportar-resumen.js, excel/xml-plantilla.js, interfaz/eventos.js,
 *         interfaz/modal.js, interfaz/render.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js,
 *         vistas/movimientos-tapas-wipes.js, vistas/variaciones/reparto.js
 */
'use strict';
class ExportarOriginal {
  /** Pide al usuario el Excel original del mes (si no está guardado en el navegador). */
  static async pickTemplate() {
    return new Promise(res => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.xlsm,.xlsx';
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return res(null);
        const buf = await f.arrayBuffer();
        const id = Util.uid('t');
        await IDB.set('tpl:' + id, {nombre: f.name, buf});
        S.excelBase = {id, nombre: f.name};
        Estado.persist();
        Estado.addLog('Descargas', `Excel base para la descarga: ${f.name}`);
        res(buf);
      };
      inp.click();
    });
  }

  /** Ventana que avisa que falta el Excel original y permite elegirlo o descargar el resumen. */
  static noTemplateModal() {
    Modal.modal({
      title: 'Falta el Excel original',
      ok: 'Seleccionar el Excel original…',
      body: `Para descargar ${Util.esc(Estado.mesNombre(S.mes))} con el formato, las fórmulas y la hoja SECUENCIA del programa se necesita el archivo Excel original (.xlsm) del mes. Se selecciona una sola vez y queda guardado en este navegador.<br><br><span class="muted">El programa de la app no cambia: el archivo solo se usa como base para la descarga.</span>`,
      extra: `<button class="btn" data-x id="bResumen">Descargar resumen</button>`,
      onOpen: ov => {
        Util.$('#bResumen', ov).onclick = () => ExportarResumen.exportExcel();
      },
      onOk: () => {
        ExportarOriginal.pickTemplate().then(b => {
          if (b) ExportarOriginal.exportOriginal();
        });
      }
    });
  }

  /**
   * Descarga el Excel ORIGINAL de Absorbentes o Wipes con los cambios de la app. Prepara las celdas a escribir
   * por hoja:
   *   MOVIMIENTOS  secuencia (referencia y cajas) y MOT por día;
   *   tapas        inventario inicial, llegadas y referencias con tapa;
   *   GANTT        OP y razones de incumplimiento;
   *   ZP11N        producción real por OP y día (cargas + lo digitado);
   *   DATOS        %ME, velocidad, conteo y referencias nuevas;
   *   Variaciones  las registradas en la app;  BD (MB51).
   * Luego llama a exportFinish para escribirlas.
   */
  static async exportOriginalGen(buf) {
    Util.toast('Generando Excel… (puede tardar unos segundos)', 4000);
    C = Motor.compute();
    const rd = XLSX.read(buf, {
      type: 'array',
      sheets: [
        'MOVIMIENTOS',
        'GANTT',
        'DATOS',
        'ZP11N',
        'variaciones',
        'Variaciones',
        'OPS SAP',
        'Presupuesto de O.P',
        'BD',
        'BD MB51',
        'Hoja1'
      ],
      sheetRows: 60000,
      cellFormula: true,
      cellHTML: false,
      cellText: false
    });
    const sh = n => {
      const k = rd.SheetNames.find(x => x.trim().toUpperCase() === n.toUpperCase());
      return k ? rd.Sheets[k] : null;
    };
    const shName = (...l) => {
      for (const n of l) {
        const k = rd.SheetNames.find(x => x.trim().toUpperCase() === n.toUpperCase());
        if (k) return k;
      }
      return null;
    };
    const cv = (ws, r, c) => {
      const x = ws && ws[XLSX.utils.encode_cell({r, c})];
      return x ? x.v : null;
    };
    const cf = (ws, r, c) => {
      const x = ws && ws[XLSX.utils.encode_cell({r, c})];
      return x && x.f ? x.f : null;
    };
    const rng = ws => XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
    const nn = v => Util.normName(v == null ? '' : String(v)).replace(/[^A-Z0-9]/g, '');
    const idOf = v => {
      const k = nn(v);
      if (!k) return null;
      for (const m of S.maquinas) {
        if (nn(m.id) === k || nn(m.nombre) === k) return m.id;
        const L = (LINE.machines || []).find(x => x.id === m.id);
        if (L && (L.alias || []).some(a => nn(a) === k)) return m.id;
      }
      return null;
    };
    const P = {};
    const put = (sheet, c, r, v) => {
      if (!sheet || c == null || c < 0 || r == null || r < 0) return;
      (P[sheet] = P[sheet] || new Map()).set(XmlPlantilla.colName(c) + (r + 1), v);
    };
    const warns = [];
    const secBloques = []; // bloques de SECUENCIA para el paro negativo
    // ── MOVIMIENTOS: secuencia (ref y cajas) y MOT por día ──
    const MVn = shName('MOVIMIENTOS'),
      MV = sh('MOVIMIENTOS');
    const RM = rng(MV);
    const done = {},
      skipOf = {};
    for (let r = 0; r <= RM.e.r; r++) {
      let cRef = -1;
      for (let c = 0; c <= Math.min(RM.e.c, 30); c++)
        if (nn(cv(MV, r, c)) === 'REFERENCIA') {
          cRef = c;
          break;
        }
      if (cRef < 1) continue;
      const mid = idOf(cv(MV, r, cRef - 1));
      if (!mid || done[mid]) continue;
      done[mid] = 1;
      let cCj = -1;
      for (let c = cRef; c <= cRef + 4; c++)
        if (/^CAJASPROG/.test(nn(cv(MV, r, c)))) {
          cCj = c;
          break;
        }
      if (cCj < 0) cCj = cRef + 1;
      const rows = [];
      for (let k = r + 1; k <= RM.e.r && k < r + 400; k++) {
        const s0 = cv(MV, k, cRef - 1);
        if (typeof s0 === 'number') rows.push(k);
        else if (/BALANCEO/.test(nn(s0)) || nn(s0) === 'TOTAL' || (typeof s0 === 'string' && idOf(s0))) break;
      }
      const list = S.ordenes.filter(o => o.maq === mid);
      // el Excel arranca cada máquina con un paro de arranque (99999 con ~0 cajas) que la app no muestra: se conserva tal cual
      let skip = 0;
      while (
        skip < rows.length &&
        String(cv(MV, rows[skip], cRef)) === '99999' &&
        (+cv(MV, rows[skip], cCj) || 0) < 0.01 &&
        !(list[skip] && list[skip].tipo === 'paro')
      )
        skip++;
      if (list.length + skip > rows.length)
        warns.push(
          `${Motor.maqById(mid).nombre}: ${list.length} órdenes y el Excel tiene ${rows.length - skip} filas en MOVIMIENTOS`
        );
      skipOf[mid] = skip;
      // fila resumen del bloque en SECUENCIA (de la fórmula de FECHA INICIAL), para el paro negativo (paroNegSecuencia)
      let filaSec = null;
      for (let c = cRef; c <= Math.min(RM.e.c, cRef + 20) && filaSec == null; c++)
        if (/^FECHAINI/.test(nn(cv(MV, r, c)))) {
          const fm = /SECUENCIA!\$?(\d+):/i.exec(cf(MV, rows[0], c) || '');
          if (fm) filaSec = +fm[1] - 1;
        }
      if (filaSec != null)
        secBloques.push({
          fila: filaSec,
          ordenes: rows.map((rr, k) => ({
            sec: cv(MV, rr, cRef - 1),
            o: k < skip ? {tipo: 'arranque'} : list[k - skip]
          }))
        });
      // Wipes calcula la FECHA FINAL con su propia fórmula (LET) desde el inicio y no desde SECUENCIA: en el paro
      // negativo se escribe fin = inicio + |paro|
      let cIniM = -1,
        cFinM = -1;
      for (let c = cRef; c <= Math.min(RM.e.c, cRef + 20); c++) {
        const h = nn(cv(MV, r, c));
        if (cIniM < 0 && /^FECHAINI/.test(h)) cIniM = c;
        if (cFinM < 0 && /^FECHAFIN/.test(h)) cFinM = c;
      }
      rows.slice(skip).forEach((rr, i) => {
        const o = list[i];
        if (o && o.tipo === 'paro' && (+o.horas || 0) < 0 && cIniM >= 0 && cFinM >= 0)
          if (/LET\(/i.test(cf(MV, rr, cFinM) || ''))
            put(MVn, cFinM, rr, {
              f: `${XmlPlantilla.colName(cIniM)}${rr + 1}+${Math.round((-o.horas / 24) * 1e6) / 1e6}`,
              soloSiNoComparte: true
            });
        put(MVn, cRef, rr, o ? (o.tipo === 'paro' ? 99999 : XmlPlantilla.numOrStr(o.ref)) : null);
        put(
          MVn,
          cCj,
          rr,
          o
            ? o.tipo === 'paro'
              ? (+o.horas || 0) < 0
                ? 0.003 // paro negativo: mínimo en la secuencia; las fechas se corrigen en SECUENCIA (paroNegSecuencia)
                : Math.round((((+o.horas || 0) * 60) / 1440) * 1e6) / 1e6 // días
              : +o.cajas
            : null
        );
      });
      // calendario (FECHA / MOT DISPONIBLE / día / motivo)
      let dc = -1;
      for (let k = cRef + 1; k <= RM.e.c; k++)
        if (typeof cv(MV, r, k) === 'number' && cv(MV, r, k) > 40000 && typeof cv(MV, r + 1, k) === 'number') {
          dc = k;
          break;
        }
      if (dc >= 0)
        for (let k = r; k < Math.min(RM.e.r + 1, r + 75); k++) {
          const dv = cv(MV, k, dc);
          if (typeof dv !== 'number' || dv < 40000) continue;
          const d = XmlPlantilla.dayIdxOfDate(Util.serialToDate(dv));
          if (d < 0 || d >= S.dias) continue;
          const e = Motor.dayCfg(mid, d);
          put(MVn, dc + 1, k, Math.round(Motor.capDay(mid, d)));
          const mot =
            e && e.paros && e.paros.length
              ? e.paros.map(p => p.motivo).join(' / ')
              : Motor.dayBase(mid, d) <= 0
                ? 'Sin producción'
                : null;
          put(MVn, dc + 3, k, mot);
        }
    }
    // ── control de tapas: inventario inicial, llegadas (cuadro de MOVIMIENTOS) y referencias con tapa (Hoja1) ──
    if (S.tapa && MV) {
      const T = S.tapa;
      let ini = null,
        cL = -1;
      const slots = [];
      for (let r = 0; r <= RM.e.r; r++)
        for (let c = 0; c <= RM.e.c; c++) {
          const v = nn(cv(MV, r, c));
          if (v.startsWith('INICIAMOSMESCON')) {
            ini = [r, c + 1];
            cL = c;
          }
        }
      if (cL >= 0) {
        for (let r = 0; r <= RM.e.r; r++) if (/^LLEGA/.test(nn(cv(MV, r, cL)))) slots.push(r);
        put(MVn, ini[1], ini[0], +T.inicial || 0);
        const L = (T.llegadas || []).slice().sort((a, b) => String(a.llega).localeCompare(String(b.llega)));
        if (L.length > slots.length)
          warns.push(
            `Tapas: hay ${L.length} llegadas y el cuadro de MOVIMIENTOS tiene ${slots.length} filas “llega …”; se escribieron las primeras ${slots.length}.`
          );
        const lbl = iso => {
          const d = Util.parseLocal(iso);
          return d ? `llega ${d.getDate()} ${MES_ABR[d.getMonth()].toLowerCase()}` : 'llega';
        };
        slots.forEach((r, i) => {
          const l = L[i];
          if (!l) {
            if (cf(MV, r, cL + 1) == null) {
              put(MVn, cL, r, null);
              put(MVn, cL + 1, r, null);
            }
            return;
          }
          put(MVn, cL, r, lbl(l.llega));
          if (cf(MV, r, cL + 1) == null) put(MVn, cL + 1, r, +l.cant || 0);
          const dd = Util.parseLocal(l.desde),
            dl = Util.parseLocal(l.llega);
          const nota = l.nota || (dd && dl && dd > dl ? `disponibilidad desde el ${dd.getDate()}` : null);
          if (cf(MV, r, cL + 2) == null) put(MVn, cL + 2, r, nota);
        });
      }
      const Hn = shName('Hoja1'),
        H1 = sh('Hoja1');
      if (Hn && H1) {
        const R1 = rng(H1);
        let used = 0;
        for (let r = 0; r <= R1.e.r; r++) if (cv(H1, r, 0) != null && cv(H1, r, 0) !== '') used = r + 1;
        const refs = T.refs || [];
        for (let i = 0; i < Math.max(refs.length, used); i++) {
          put(Hn, 0, i, refs[i] != null ? XmlPlantilla.numOrStr(refs[i]) : null);
          put(Hn, 1, i, refs[i] != null ? 'Si' : null);
        }
        if (refs.length > 9)
          warns.push(
            `Tapas: ${refs.length} referencias con tapa; la columna “Tapa Gp” de MOVIMIENTOS busca solo en Hoja1!A1:B9 (amplíe el rango en el Excel).`
          );
      } else if ((T.refs || []).length)
        warns.push('Tapas: el Excel base no tiene la hoja Hoja1; las referencias con tapa no se escribieron.');
    }
    // ── tabla de OP (la OP del GANTT se busca por referencia & cajas) ──
    const opsN = shName('OPS SAP', 'Presupuesto de O.P');
    if (opsN) {
      const W = sh(opsN),
        R = rng(W);
      const H = Array.from({length: 8}, (_, c) => nn(cv(W, 0, c)));
      const cOrd = H.findIndex(h => /^ORDEN/.test(h)),
        cMat = H.findIndex(h => /^MATERIAL|^NUMEROMATER/.test(h)),
        cDes = H.findIndex(h => /^DESCRIP|^TEXTOBREVE/.test(h)),
        cCant = H.findIndex(h => /^PRESUPUESTO|^CANTIDAD/.test(h));
      const ops = S.ordenes.filter(o => o.op && o.tipo !== 'paro');
      let used = 0;
      for (let r = 1; r <= R.e.r; r++) if (cv(W, r, cOrd) != null && cv(W, r, cOrd) !== '') used = r;
      const L = (c, r) => XmlPlantilla.colName(c) + (r + 1);
      for (let i = 0; i < Math.max(ops.length, used); i++) {
        const r = i + 1,
          o = ops[i];
        const c = o ? Motor.findCat(o.maq, o.ref) : null;
        put(opsN, cOrd, r, o ? XmlPlantilla.numOrStr(Motor.opKey(o.op)) : null);
        put(opsN, cMat, r, o ? XmlPlantilla.numOrStr(o.ref) : null);
        put(opsN, cDes, r, o ? (c ? c.desc : '') : null);
        put(opsN, cCant, r, o ? +o.cajas : null);
        put(opsN, 5, r, o ? {f: `${L(cMat, r)}&${L(cCant, r)}`} : null);
        put(opsN, 6, r, o ? {f: L(cOrd, r)} : null);
      }
    }
    // ── GANTT: razones de incumplimiento, filas visibles y formato de los paros ──
    //    Cada orden ocupa dos filas del bloque (la numerada y la siguiente). Las filas sin orden del Excel base
    //    están ocultas: si la app agrega órdenes hay que mostrarlas, y si quita, ocultarlas. Una fila que la app
    //    usa para un paro toma el formato de las filas de orden del bloque sin color de fondo (sin OP, ME ni
    //    velocidad) y su fecha final se calcula como inicio + duración (las "cajas" de un paro son días), igual que
    //    la app. Una orden que cae donde el Excel tenía un paro toma el formato de la orden anterior.
    const Gn = shName('GANTT'),
      G = sh('GANTT');
    const RG = rng(G);
    const FX = {ocultar: new Map(), copiar: [], vaciar: []}; // ajustes de filas para el XML del GANTT
    for (let r = 0; r < RG.e.r; r++)
      for (let c = 0; c < 8; c++) {
        const mid = typeof cv(G, r, c) === 'string' ? idOf(cv(G, r, c)) : null;
        if (!mid || nn(cv(G, r + 1, c)) !== 'OP') continue;
        let cRz = -1;
        for (let k = 0; k <= Math.min(RG.e.c, 40); k++)
          if (/^RAZONES/.test(nn(cv(G, r + 1, k)))) {
            cRz = k;
            break;
          }
        if (cRz < 0) continue;
        const hcol = re => {
          for (let k = c; k <= Math.min(RG.e.c, 40); k++) if (re.test(nn(cv(G, r + 1, k)))) return k;
          return -1;
        };
        const cOP = hcol(/^ORDENDEPRODUC/),
          cRefG = hcol(/^REFERENCIA/),
          cME = hcol(/^ME$/),
          cVel = hcol(/^VEL/),
          cCj = hcol(/^CAJASPROG/),
          cIni = hcol(/^FECHAINICIO/),
          cFin = hcol(/^FECHAFINAL/);
        const list = S.ordenes.filter(o => o.maq === mid);
        // filas de orden del Excel base (numeradas y con referencia distinta de 99999): de ellas toma el formato
        // una fila que pasa a ser paro (sin color de fondo, como los paros del Excel: misma letra que las
        // órdenes, p. ej. Arial 14 en Absorbentes) o una orden que cae donde el Excel tenía un paro
        const esParoBase = k => String(cv(G, k, cRefG)) === '99999';
        const ordenBase = [];
        for (let k = r + 2; k <= RG.e.r && nn(cv(G, k, c)) !== 'TOTAL'; k++)
          if (typeof cv(G, k, c) === 'number' && !esParoBase(k) && +cv(G, k, cRefG) > 0) ordenBase.push(k);
        const modeloDe = k => {
          let m = -1;
          for (const x of ordenBase) if (x < k || m < 0) m = x;
          return m;
        };
        let k = r + 2,
          i = -(skipOf[mid] || 0);
        while (k <= RG.e.r && nn(cv(G, k, c)) !== 'TOTAL' && i < 200) {
          if (typeof cv(G, k, c) === 'number') {
            const o = i >= 0 ? list[i] : null;
            i++;
            const notaNeg =
              o && o.tipo === 'paro' && (+o.horas || 0) < 0
                ? `Paro negativo −${Util.fH(-o.horas * 60)}: inicio = fin de la OP anterior − ${Util.fH(-o.horas * 60)}`
                : null;
            if (!cf(G, k, cRz)) put(Gn, cRz, k, o && o.razon ? o.razon : notaNeg);
            if (i > 0) {
              // filas de Excel (base 1): k + 1 y k + 2
              FX.ocultar.set(k + 1, !o);
              FX.ocultar.set(k + 2, !o);
            }
            const mod = i > 0 && o ? modeloDe(k) : -1;
            if (o && o.tipo !== 'paro' && mod >= 0 && esParoBase(k))
              FX.copiar.push({src: mod + 1, dst: k + 1}, {src: mod + 2, dst: k + 2});
            if (o && o.tipo === 'paro') {
              if (mod >= 0)
                FX.copiar.push(
                  {src: mod + 1, dst: k + 1, sinRelleno: true},
                  {src: mod + 2, dst: k + 2, sinRelleno: true}
                );
              FX.vaciar.push({row: k + 1, cols: [cOP, cME, cVel].filter(x => x >= 0)});
              // paro negativo: la fecha final viene de MOVIMIENTOS (inicio + |paro|, ver paroNegFx)
              if (cIni >= 0 && cFin >= 0 && cCj >= 0 && (+o.horas || 0) >= 0)
                put(Gn, cFin, k, {
                  f: `${XmlPlantilla.colName(cIni)}${k + 1}+${XmlPlantilla.colName(cCj)}${k + 1}`,
                  soloSiNoComparte: true
                });
            }
          }
          k++;
        }
      }
    // ── ZP11N: producción real por OP y día (ZP11N cargadas + lo digitado en la app) ──
    const Zn = shName('ZP11N'),
      Z = sh('ZP11N');
    if (Z) {
      const RZ = rng(Z);
      const dcol = {};
      let c0 = -1;
      for (let c = 0; c <= RZ.e.c; c++) {
        const v = cv(Z, 0, c);
        if (typeof v === 'number' && v > 40000) {
          dcol[Util.dkey(Util.serialToDate(v))] = c;
          if (c0 < 0) c0 = c;
        }
      }
      let used = 0;
      for (let r = 1; r <= RZ.e.r; r++) if (cv(Z, r, 5) != null && cv(Z, r, 5) !== '') used = r;
      const heads = {};
      for (const cg of (S.zpCargas || []).filter(x => x.activa)) Object.assign(heads, cg.heads || {});
      const byOp = {}; // op → {days, o}
      for (const [op, x] of Object.entries(S.zp || {})) byOp[op] = {days: Object.assign({}, x.days), x};
      for (const o of S.ordenes) {
        if (!o.op || o.tipo === 'paro') continue;
        const k = Motor.opKey(o.op);
        const r = C.ord[o.id];
        if (!r) continue;
        const b = (byOp[k] = byOp[k] || {days: {}});
        b.o = b.o || o;
        for (let d = 0; d < S.dias; d++) {
          const v = r.realSrc[d] ? (r.realSrc[d] === 'neg' ? r.realN[d] : r.realC[d]) : 0;
          if (r.realSrc[d] && r.realSrc[d] !== 'zp' && r.realSrc[d] !== 'neg') b.days[Util.dkey(Motor.dayStart(d))] = v;
        }
      }
      const ops = Object.keys(byOp);
      let row = 0;
      for (const op of ops) {
        const b = byOp[op];
        row++;
        const h = heads[op];
        const o = b.o || S.ordenes.find(x => Motor.opKey(x.op) === op);
        const m = o ? Motor.maqById(o.maq) : null;
        const c = o ? Motor.findCat(o.maq, o.ref) : null;
        const tot = Object.values(b.days).reduce((a, v) => a + (+v || 0), 0);
        const base =
          h && h.length >= 10
            ? h.slice(0, 10)
            : [
                m ? m.zpNombre || m.nombre : '',
                m ? m.zpNombre || m.nombre : '',
                o ? Eventos.posOf(o) : 0,
                o ? XmlPlantilla.numOrStr(o.ref) : XmlPlantilla.numOrStr((b.x && b.x.ref) || ''),
                c ? c.desc : '',
                +op,
                '',
                tot,
                o ? +o.cajas : tot,
                o ? Math.max(0, +o.cajas - tot) : 0
              ];
        base.forEach((v, i) => put(Zn, i, row, v === '' ? null : v));
        if (!h) put(Zn, 5, row, +op);
        for (const [k, c] of Object.entries(dcol)) put(Zn, c, row, Math.round((+b.days[k] || 0) * 1000) / 1000);
      }
      for (let r = row + 1; r <= used; r++) {
        for (let c = 0; c < 10; c++) put(Zn, c, r, null);
        for (const c of Object.values(dcol)) put(Zn, c, r, null);
      }
      if (row > 398) warns.push(`ZP11N: ${row} OP; las fórmulas del GANTT leen hasta la fila 400`);
    }
    // ── DATOS: %ME, velocidad, conteo y referencias nuevas ──
    const Dn = shName('DATOS'),
      D = sh('DATOS');
    if (D) {
      const RD = rng(D);
      let hr = -1;
      for (let r = 0; r < 10 && hr < 0; r++)
        for (let c = 0; c < 30; c++)
          if (nn(cv(D, r, c)) === 'REFERENCIA') {
            hr = r;
            break;
          }
      const H = Array.from({length: RD.e.c + 1}, (_, c) => nn(cv(D, hr, c)));
      const col = (...l) => H.findIndex(h => l.some(x => h === x || h.startsWith(x)));
      const cR = col('REFERENCIA'),
        cDs = col('DESCRIPCION'),
        cM = col('MAQUINA'),
        cME = col('ME'),
        cV = col('VELOCIDAD'),
        cC = col('EMBALAJE', 'CONTEOPORCAJA');
      const XC = {};
      for (const lbl of S.datosCols || []) {
        const k = H.indexOf(nn(lbl));
        if (k >= 0 && ![cR, cDs, cM, cME, cV, cC].includes(k)) XC[lbl] = k;
      } // columnas particulares (FID, mordaza, doblez…)
      const seen = {};
      let last = hr;
      for (let r = hr + 1; r <= RD.e.r; r++) {
        const ref = cv(D, r, cR);
        if (ref == null || ref === '') continue;
        last = r;
        const mid = idOf(cv(D, r, cM));
        const key = mid + '|' + String(ref).trim();
        if (mid && !(key in seen)) seen[key] = r;
      }
      const setIf = (c, r, v) => {
        if (c < 0 || v == null || !isFinite(v)) return;
        const old = cv(D, r, c);
        if (typeof old === 'number' && Math.abs(old - v) < 1e-9) return;
        put(Dn, c, r, v);
      };
      const fRow = hr + 1,
        fmls = [];
      for (let c = 0; c <= RD.e.c; c++) {
        const f = cf(D, fRow, c);
        if (f) fmls.push([c, f]);
      }
      for (const c of S.catalogo) {
        if (!c.ref) continue;
        const r = seen[c.maq + '|' + c.ref];
        if (r != null) {
          setIf(cME, r, c.me);
          setIf(cV, r, c.velNom);
          if (!cf(D, r, cC)) setIf(cC, r, c.conteo);
          for (const [lbl, k] of Object.entries(XC)) {
            const v = c.x ? c.x[lbl] : null;
            if (v == null || cf(D, r, k)) continue;
            const old = cv(D, r, k);
            if (
              String(old ?? '').trim() === String(v).trim() ||
              (typeof old === 'number' && typeof v === 'number' && Math.abs(old - v) < 1e-9)
            )
              continue;
            put(Dn, k, r, v);
          }
        } else {
          const m = Motor.maqById(c.maq);
          if (!m) continue;
          const nr = ++last;
          put(Dn, cR, nr, XmlPlantilla.numOrStr(c.ref));
          put(Dn, cDs, nr, c.desc);
          put(Dn, cM, nr, (m.zpNombre || m.nombre).toUpperCase());
          put(Dn, cME, nr, c.me);
          put(Dn, cV, nr, c.velNom);
          put(Dn, cC, nr, c.conteo);
          for (const [cc, f] of fmls)
            if (![cR, cDs, cM, cME, cV, cC].includes(cc))
              put(Dn, cc, nr, {
                f: f.replace(/(\$?[A-Z]{1,3})(\$?)(\d+)\b/g, (m0, a, d, n) =>
                  d === '$' ? m0 : +n === fRow + 1 ? a + (nr + 1) : m0
                )
              });
        }
      }
    }
    // ── variaciones: se agregan las hechas en la app ──
    const Vn = shName('variaciones', 'Variaciones'),
      V = sh('variaciones') || sh('Variaciones');
    if (V) {
      const RV = rng(V);
      const H = Array.from({length: RV.e.c + 1}, (_, c) => nn(cv(V, 0, c)));
      const col = (...l) => H.findIndex(h => l.some(x => h.startsWith(x)));
      let used = 0;
      for (let r = 1; r <= RV.e.r; r++) if (cv(V, r, col('REF')) != null && cv(V, r, col('REF')) !== '') used = r;
      const vs = S.variaciones.filter(v => !v._xl);
      let r = used;
      for (const v of vs) {
        r++;
        const c = Motor.findCat(v.maq, v.ref),
          m = Motor.maqById(v.maq),
          fin = (+v.ini || 0) + (v.real === '' || v.real == null ? 0 : +v.real);
        const set = (k, val) => {
          const cc = col(k);
          if (cc >= 0) put(Vn, cc, r, val);
        };
        set('NO', r);
        set('FECHA', v.fecha ? XmlPlantilla.toSerial(Util.parseLocal(v.fecha)) : null);
        set('MAQUINA', m ? m.nombre : v.maq);
        set('REF', XmlPlantilla.numOrStr(v.ref));
        set('DESCRIPCION', c ? c.desc : v.desc || '');
        set('CANTINICIAL', +v.ini || 0);
        set('AJUSTESOLICIT', +v.sol || 0);
        set('AJUSTERECIBID', v.real === '' || v.real == null ? null : +v.real);
        set('CANTIDADFINAL', fin);
        set('MESSOLICITA', v.mesSol || null);
        set('MESIMPACTO', v.mesImp || null);
        set(
          'OPAJUSTE',
          ((v.ejec && v.ejec.cambios) || [])
            .map(x => x.op)
            .filter(Boolean)
            .join(', ') || null
        );
        set('SOLICITA', v.solicita || null);
        set('CAUSA', v.causa || null);
        set('COMENTARIOSPLANTA', v.comPlanta || null);
        set('COMENTARIOSPLANNER', v.comPlanner || null);
        const cp = col('POSIBLE');
        if (cp >= 0)
          put(
            Vn,
            VariacionesReparto.varEstado(v) === 'rechazada' ? cp + 1 : cp,
            r,
            ['aceptada', 'ejecutada', 'historica'].includes(VariacionesReparto.varEstado(v))
              ? 'x'
              : VariacionesReparto.varEstado(v) === 'rechazada'
                ? 'x'
                : null
          );
      }
    }
    // ── BD (MB51) ──
    const Bn = shName('BD', 'BD MB51'),
      B = sh('BD') || sh('BD MB51');
    if (B && S.bd) {
      const RB = rng(B);
      let used = 0;
      for (let r = 1; r <= RB.e.r; r++) if (cv(B, r, 0) != null && cv(B, r, 0) !== '') used = r;
      const fN = !!cf(B, 1, 13);
      const rows = S.bd.rows;
      for (let i = 0; i < Math.max(rows.length, used); i++) {
        const r = i + 1,
          x = rows[i];
        for (let c = 0; c < 13; c++) put(Bn, c, r, x ? (x[c] === '' ? null : x[c]) : null);
        if (fN) {
          if (!cf(B, r, 13)) put(Bn, 13, r, x ? {f: `A${r + 1}+B${r + 1}`} : null);
        } else put(Bn, 13, r, x ? x[13] : null);
      }
    }
    const SQ = ExportarOriginal.paroNegSecuencia(buf, secBloques, 0.003);
    if (SQ) P[SQ.hoja] = new Map([...(P[SQ.hoja] || []), ...SQ.celdas]);
    return {P, warns, filas: Gn ? {[Gn]: FX} : {}};
  }

  /**
   * PARO NEGATIVO EN LA HOJA SECUENCIA (la hoja madre). Cada máquina tiene en SECUENCIA una fila resumen con, por
   * orden, el número de orden (AVERAGEIF), su fecha de inicio (MIN) y su fecha de fin (MAX); de ahí las toman
   * MOVIMIENTOS (FECHA INICIAL / FINAL) y, por BUSCARV, el GANTT. La simulación diaria no admite tiempo negativo, así
   * que el paro queda con el valor mínimo y en esa fila resumen se escriben las fórmulas de planeación (paroNegFx):
   *    paro:                 inicio = fin de la orden anterior − |paro|      fin = inicio + |paro|
   *    órdenes siguientes:   inicio y fin de la simulación − (|paro| + mínimo)
   * MOVIMIENTOS suma luego el tiempo de cambio al inicio, así la orden siguiente queda en
   * fin de la OP anterior − |paro| + tiempo de cambio.
   * Las celdas de la fila resumen que se tocan se escriben con fórmula propia (la fila entera del bloque, para no
   * romper fórmulas compartidas). Devuelve {hoja, celdas} o null si no hay paros negativos.
   *    bloques  [{fila (base 0) de la fila resumen, ordenes: [{sec número de orden, o orden de la app}]}]
   *    minimo   días que quedaron en la secuencia por cada paro negativo
   */
  static paroNegSecuencia(buf, bloques, minimo) {
    const hayNeg = b => b.ordenes.some(x => x.o && x.o.tipo === 'paro' && (+x.o.horas || 0) < 0);
    if (!bloques.some(hayNeg)) return null;
    const wb = XLSX.read(buf, {type: 'array', sheets: ['SECUENCIA'], cellFormula: true});
    const hoja = wb.SheetNames.find(x => x.trim().toUpperCase() === 'SECUENCIA');
    const SQ = hoja && wb.Sheets[hoja];
    if (!SQ) return null;
    const R = XLSX.utils.decode_range(SQ['!ref'] || 'A1:A1');
    const cel = (r, c) => SQ[XLSX.utils.encode_cell({r, c})];
    const celdas = new Map();
    for (const b of bloques.filter(hayNeg)) {
      // columnas del número de orden de cada grupo, en orden (orden 1, 2, 3…)
      const cOP = [];
      for (let c = 0; c <= R.e.c; c++) {
        const x = cel(b.fila, c);
        if (x && x.f && /^IFERROR\(AVERAGEIF\(|^AVERAGEIF\(/i.test(x.f)) cOP.push(c);
      }
      const nuevas = new Map();
      const B = {desf: 0, prevFin: null};
      for (const {sec, o} of b.ordenes) {
        if (!o) break;
        const c0 = cOP[(+sec || 0) - 1];
        if (c0 == null) break;
        const ci = c0 + 1,
          cf = c0 + 2;
        const fx = ExportarOriginal.paroNegFx(B, o, {
          fIni: (cel(b.fila, ci) || {}).f,
          fFin: (cel(b.fila, cf) || {}).f,
          cIni: XmlPlantilla.colName(ci),
          cFin: XmlPlantilla.colName(cf),
          fila: b.fila + 1,
          minimo
        });
        if (fx && fx.ini) nuevas.set(ci, fx.ini);
        if (fx && fx.fin) nuevas.set(cf, fx.fin);
      }
      if (!nuevas.size) continue;
      for (let c = 0; c <= R.e.c; c++) {
        const x = cel(b.fila, c);
        const f = nuevas.has(c) ? nuevas.get(c) : x && x.f;
        if (f) celdas.set(XmlPlantilla.colName(c) + (b.fila + 1), {f});
      }
    }
    return celdas.size ? {hoja, celdas} : null;
  }

  /**
   * FÓRMULAS DEL PARO NEGATIVO (las usa paroNegSecuencia). Fórmulas de planeación:
   *    paro:            FECHA INICIO = fin de la OP anterior − |paro|      FECHA FIN = inicio del paro + |paro|
   *    orden siguiente: FECHA INICIO = fin de la OP anterior − |paro| + tiempo de cambio
   * La orden siguiente y todas las que vienen después se corren hacia atrás lo mismo: su fecha del Excel menos
   * (|paro| + el valor mínimo que quedó en la secuencia), así conservan su cambio y su duración.
   * Recibe el estado del bloque {desf, prevFin} y devuelve las fórmulas {ini, fin} de la fila (o null).
   *    o          orden de la fila           fIni/fFin  fórmula original de inicio/fin (sin "=") o su valor
   *    cIni/cFin  letras de las columnas     fila       número de fila en Excel (base 1)
   *    minimo     días que quedaron en la secuencia por el paro negativo
   */
  static paroNegFx(B, o, {fIni, fFin, cIni, cFin, fila, minimo}) {
    const r6 = v => Math.round(v * 1e6) / 1e6;
    let out = null;
    if (o && o.tipo === 'paro' && (+o.horas || 0) < 0 && B.prevFin) {
      const abs = r6(-o.horas / 24);
      out = {ini: `${B.prevFin}-${abs}`, fin: `${cIni}${fila}+${abs}`};
      B.desf = r6(B.desf + abs + minimo);
    } else if (o && B.desf > 0 && fIni && fFin)
      out = {ini: `(${fIni})-${B.desf}`, fin: o.tipo === 'paro' ? null : `(${fFin})-${B.desf}`};
    if (o) B.prevFin = `${cFin}${fila}`;
    return out;
  }

  /**
   * Descarga el Excel ORIGINAL de Tampones con los cambios de la app (secuencia, OP, real, razones, presupuesto
   * de OP, variaciones y DATOS); si es otra línea, usa exportOriginalGen.
   */
  static async exportOriginal() {
    if (!window.JSZip) return Util.toast('Componente de Excel no disponible');
    const buf = await XmlPlantilla.getTemplate();
    if (!buf) return ExportarOriginal.noTemplateModal();
    if (LINE.tipo !== 'TAMPONES')
      return ExportarOriginal.exportFinish(buf, await ExportarOriginal.exportOriginalGen(buf));
    Util.toast('Generando Excel…', 3000);
    C = Motor.compute();
    const wbL = XLSX.read(buf, {
      type: 'array',
      sheets: ['MOVIMIENTOS', 'GANTT', 'Presupuesto O.P', 'Variaciones', 'DATOS'],
      cellFormula: false,
      cellHTML: false,
      cellText: false
    });
    const L = XmlPlantilla.tplLayout(wbL);
    const P = {MOV: new Map(), GANTT: new Map(), PRES: new Map(), VAR: new Map(), DATOS: new Map()};
    const warns = [];
    const ref = (c, r) => XmlPlantilla.colName(c) + (r + 1);
    // fórmulas de MOVIMIENTOS: la fila resumen de SECUENCIA de cada bloque (paro negativo, paroNegSecuencia)
    const wbM = XLSX.read(buf, {type: 'array', sheets: ['MOVIMIENTOS'], cellFormula: true});
    const MF = wbM.Sheets[wbM.SheetNames.find(x => x.trim().toUpperCase() === 'MOVIMIENTOS')];
    const mcel = (r, c) => MF && MF[XLSX.utils.encode_cell({r, c})];
    const secBloques = [];
    // ── MOVIMIENTOS: secuencia, cajas y disponibilidad ──
    for (const m of S.maquinas) {
      const B = L.mov[m.id];
      if (!B) {
        warns.push(`${m.nombre} no tiene bloque en MOVIMIENTOS`);
        continue;
      }
      const list = S.ordenes.filter(o => o.maq === m.id);
      if (list.length > B.rows.length)
        warns.push(
          `${m.nombre}: ${list.length} órdenes y el Excel solo tiene ${B.rows.length} filas; las últimas no se exportan`
        );
      const fm = /SECUENCIA!\$?(\d+):/i.exec((mcel(B.rows[0], 12) || {}).f || '');
      if (fm)
        secBloques.push({
          fila: +fm[1] - 1,
          ordenes: B.rows.map((r, i) => ({sec: (mcel(r, 4) || {}).v, o: list[i]}))
        });
      B.rows.forEach((r, i) => {
        const o = list[i];
        P.MOV.set(ref(5, r), o ? (o.tipo === 'paro' ? 99999 : XmlPlantilla.numOrStr(o.ref)) : null);
        P.MOV.set(
          ref(6, r),
          o
            ? o.tipo === 'paro'
              ? (+o.horas || 0) < 0
                ? 1 // paro negativo: mínimo en la secuencia; las fechas se corrigen en SECUENCIA (paroNegSecuencia)
                : Math.round((+o.horas || 0) * 60) // minutos
              : +o.cajas
            : null
        );
      });
      B.cal.forEach((c, d) => {
        if (d >= S.dias) return; // la columna de fechas del Excel arranca en el día 1 del mes (MOVIMIENTOS!C13)
        const e = Motor.dayCfg(m.id, d);
        const pm = Motor.dayParos(m.id, d);
        P.MOV.set(ref(19, c.row), Motor.capDay(m.id, d));
        P.MOV.set(ref(20, c.row), e && e.paros && e.paros.length ? e.paros.map(p => p.motivo).join(' / ') : null);
        P.MOV.set(ref(21, c.row), pm || null);
      });
    }
    if (L.sem.length) {
      const b = Motor.startDate();
      const ws = [b];
      for (let d = 1; d < 31 && ws.length < L.sem.length; d++) {
        const x = new Date(b.getFullYear(), b.getMonth(), b.getDate() + d, b.getHours(), b.getMinutes());
        if (x.getMonth() !== b.getMonth()) break;
        if (x.getDay() === 1) ws.push(x);
      }
      L.sem.forEach((r, i) => {
        if (ws[i]) P.MOV.set(ref(2, r), XmlPlantilla.toSerial(ws[i]));
      });
      if (L.fin != null)
        P.MOV.set(
          ref(2, L.fin),
          XmlPlantilla.toSerial(new Date(b.getFullYear(), b.getMonth() + 1, 1, b.getHours(), b.getMinutes()))
        );
    }
    // ── GANTT: OP, razones y producción real ──
    //    Las filas sin orden del Excel base están ocultas: se muestran las que la app usa y se ocultan las demás
    //    (cada orden ocupa dos filas).
    const FXt = {ocultar: new Map(), copiar: [], vaciar: []};

    for (const m of S.maquinas) {
      const B = L.gantt[m.id];
      if (!B) {
        warns.push(`${m.nombre} no tiene bloque en GANTT`);
        continue;
      }
      const list = S.ordenes.filter(o => o.maq === m.id);
      for (let k = 0; k < B.n; k++) {
        const r = B.first + 2 * k,
          o = list[k],
          R = o ? C.ord[o.id] : null;
        FXt.ocultar.set(r + 1, !o);
        FXt.ocultar.set(r + 2, !o);
        if (o) {
          P.GANTT.set(ref(2, r), o.op ? XmlPlantilla.numOrStr(o.op) : null);
          P.GANTT.set(
            ref(19, r),
            o.razon ||
              (o.tipo === 'paro' && (+o.horas || 0) < 0
                ? `Paro negativo −${Util.fH(-o.horas * 60)}: inicio = fin de la OP anterior − ${Util.fH(-o.horas * 60)}`
                : null)
          );
        } else P.GANTT.set(ref(19, r), null);
        if (B.dayCol >= 0)
          for (let j = 0; j < B.nd; j++) {
            const d = j; // las columnas del Gantt arrancan en el día 1 del mes
            const v = R && o.tipo !== 'paro' && d >= 0 && d < S.dias ? R.realC[d] : 0;
            P.GANTT.set(ref(B.dayCol + j, r + 1), v > 0 ? Math.round(v * 1000) / 1000 : null);
          }
      }
    }
    // ── Presupuesto O.P ──
    if (L.pres) {
      const ops = S.ordenes.filter(o => o.op && o.tipo !== 'paro');
      const n = Math.max(ops.length, L.pres.used);
      for (let i = 0; i < n; i++) {
        const r = i + 1,
          o = ops[i],
          c = o ? Motor.findCat(o.maq, o.ref) : null;
        P.PRES.set(ref(0, r), o ? XmlPlantilla.numOrStr(o.op) : null);
        P.PRES.set(ref(1, r), o ? XmlPlantilla.numOrStr(o.ref) : null);
        P.PRES.set(ref(2, r), o ? (c ? c.desc : '') : null);
        P.PRES.set(ref(3, r), o ? +o.cajas : null);
        if (o && r > L.pres.fr) {
          P.PRES.set(ref(5, r), {f: `+B${r + 1}&D${r + 1}`});
          P.PRES.set(ref(6, r), {f: `+A${r + 1}`});
        }
      }
    }
    // ── Variaciones ──
    if (L.var) {
      const n = Math.max(S.variaciones.length, L.var.used);
      for (let i = 0; i < n; i++) {
        const r = i + 1,
          v = S.variaciones[i];
        const c = v ? Motor.findCat(v.maq, v.ref) : null;
        const vals = v
          ? [
              i + 1,
              v.fecha ? XmlPlantilla.toSerial(Util.parseLocal(v.fecha)) : null,
              v.maq,
              XmlPlantilla.numOrStr(v.ref),
              c ? c.desc : v.desc || '',
              +v.ini || 0,
              +v.sol || 0,
              v.real === '' || v.real == null ? null : +v.real,
              (+v.ini || 0) + (v.real === '' || v.real == null ? 0 : +v.real),
              v.mesSol || null,
              v.mesImp || null,
              v.solicita || null,
              v.causa || null,
              v.aceptada === 'Sí' ? 'x' : null
            ]
          : Array(14).fill(null);
        vals.forEach((x, c2) => P.VAR.set(ref(c2, r), x));
        // comentarios de planta y planner (retroalimentación al programa)
        P.VAR.set(ref(L.var.cPlanta, r), v ? v.comPlanta || null : null);
        P.VAR.set(ref(L.var.cPlanner, r), v ? v.comPlanner || null : null);
      }
      // si la hoja no traía las columnas de comentarios, se les pone el título
      if (!L.var.hayCom) {
        P.VAR.set(ref(L.var.cPlanta, 0), 'Comentarios Planta');
        P.VAR.set(ref(L.var.cPlanner, 0), 'Comentarios Planner');
      }
    }
    // ── DATOS: velocidades, %ME, conteo y referencias nuevas ──
    if (L.datos && L.datos.hc >= 0) {
      const hc = L.datos.hc;
      let nr = L.datos.last;
      for (const c of S.catalogo) {
        if (!c.ref) continue;
        const ex = L.datos.rows[c.maq + '|' + c.ref];
        const mq = Motor.maqById(c.maq);
        if (ex) {
          if (+ex.me !== c.me) P.DATOS.set(ref(hc + 3, ex.r), c.me);
          if (+ex.vel !== c.velNom) P.DATOS.set(ref(hc + 4, ex.r), c.velNom);
          if (+ex.cnt !== c.conteo) P.DATOS.set(ref(hc + 5, ex.r), c.conteo);
          for (const [lbl, k] of Object.entries(L.datos.xc || {})) {
            const v = c.x ? c.x[lbl] : null;
            if (v != null) P.DATOS.set(ref(k, ex.r), v);
          }
        } else if (mq) {
          nr++;
          const nm = mq.nombre.toUpperCase();
          [
            [hc - 1, nm + c.ref],
            [hc, XmlPlantilla.numOrStr(c.ref)],
            [hc + 1, c.desc],
            [hc + 2, nm],
            [hc + 3, c.me],
            [hc + 4, c.velNom],
            [hc + 5, c.conteo],
            [hc + 6, 50],
            [hc + 7, 1],
            [hc + 8, 1],
            [hc + 13, c.maq],
            [hc + 14, c.maq + c.ref],
            [hc + 15, c.velNom],
            [hc + 16, c.velNom * c.me]
          ].forEach(([cc, v]) => {
            if (cc >= 0) P.DATOS.set(ref(cc, nr), v);
          });
        }
      }
    }
    // ── escribir hojas ──
    const named = {};
    const map0 = {MOV: 'MOVIMIENTOS', GANTT: 'GANTT', PRES: 'Presupuesto O.P', VAR: 'Variaciones', DATOS: 'DATOS'};
    for (const [k, nm] of Object.entries(map0)) if (P[k].size) named[nm] = P[k];
    // BD MB51 (fechas reales por OP)
    const rdB = XLSX.read(buf, {type: 'array', sheets: ['BD MB51', 'BD'], sheetRows: 60000, cellFormula: true});
    const bk = rdB.SheetNames.find(x => /^BD( MB51)?$/i.test(x.trim()));
    if (bk && S.bd) {
      const B = rdB.Sheets[bk],
        RB = XLSX.utils.decode_range(B['!ref'] || 'A1:A1');
      const cv = (r, c) => {
        const x = B[XLSX.utils.encode_cell({r, c})];
        return x ? x.v : null;
      };
      let used = 0;
      for (let r = 1; r <= RB.e.r; r++) if (cv(r, 0) != null && cv(r, 0) !== '') used = r;
      const M = (named[bk] = new Map());
      for (let i = 0; i < Math.max(S.bd.rows.length, used); i++) {
        const x = S.bd.rows[i];
        for (let c = 0; c < 14; c++) M.set(XmlPlantilla.colName(c) + (i + 2), x ? (x[c] === '' ? null : x[c]) : null);
      }
    }
    const SQ = ExportarOriginal.paroNegSecuencia(buf, secBloques, 1 / 1440);
    if (SQ) named[SQ.hoja] = new Map([...(named[SQ.hoja] || []), ...SQ.celdas]);
    return ExportarOriginal.exportFinish(buf, {P: named, warns, filas: {GANTT: FXt}});
  }

  /**
   * Escribe los cambios en el Excel y lo descarga:
   *   1. abre el .xlsm como ZIP y ubica el XML de cada hoja;
   *   2. aplica los cambios con patchSheetXml;
   *   3. escribe la hoja BD MB51 y marca las tablas dinámicas para actualizarse al abrir;
   *   4. agrega la hoja NOVEDADES APP con el registro de cambios;
   *   5. borra la cadena de cálculo (calcChain) y activa "recalcular al abrir", para que Excel recalcule todas
   *   las fórmulas.
   */
  static async exportFinish(buf, {P, warns, filas = {}}) {
    const zip = await JSZip.loadAsync(buf);
    let wbXml = await zip.file('xl/workbook.xml').async('string');
    let rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    let ct = await zip.file('[Content_Types].xml').async('string');
    const sheetTags = [...wbXml.matchAll(/<sheet\b[^>]*\/>/g)].map(m => m[0]);
    const relTarget = id => {
      const m = new RegExp(`<Relationship\\b[^>]*\\bId="${id}"[^>]*>`).exec(rels);
      const t = m && /Target="([^"]+)"/.exec(m[0])[1];
      return t ? (t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '')) : null;
    };
    const sheetPath = name => {
      const tag = sheetTags.find(t => {
        const n = /\bname="([^"]*)"/.exec(t);
        return n && n[1].replace(/&amp;/g, '&').trim().toUpperCase() === name.toUpperCase();
      });
      if (!tag) return null;
      return relTarget(/\br:id="([^"]+)"/.exec(tag)[1]);
    };
    // estilos del libro: los paros toman el formato de la fila de una orden sin color de fondo (ver GANTT)
    const stF = zip.file('xl/styles.xml');
    const estilos = stF ? XmlPlantilla.estilosXml(await stF.async('string')) : null;
    for (const nm of new Set([...Object.keys(P), ...Object.keys(filas)])) {
      const pth = sheetPath(nm),
        M = P[nm] || new Map();
      if (!pth || !zip.file(pth)) continue;
      let x = await zip.file(pth).async('string');
      if (M.size) x = XmlPlantilla.patchSheetXml(x, M);
      if (filas[nm]) x = XmlPlantilla.ajustarFilasXml(x, filas[nm], estilos);
      zip.file(pth, x);
    }
    if (estilos) zip.file('xl/styles.xml', estilos.xml());
    // tablas dinámicas (BD → fechas reales): se actualizan al abrir el archivo
    for (const f of Object.keys(zip.files).filter(f => /pivotCacheDefinition\d*\.xml$/.test(f))) {
      let x = await zip.file(f).async('string');
      x = x.replace(
        /<pivotCacheDefinition\b([^>]*)>/,
        (m0, a) => `<pivotCacheDefinition${a.replace(/\srefreshOnLoad="[^"]*"/, '')} refreshOnLoad="1">`
      );
      zip.file(f, x);
    }
    // ── hoja NOVEDADES APP ──
    const logRows = [['Fecha', 'Hora', 'Tipo', 'Máquina', 'Detalle']].concat(
      S.log.map(e => {
        const d = new Date(e.t);
        return [
          XmlPlantilla.toSerial(new Date(d.getFullYear(), d.getMonth(), d.getDate())),
          `${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}`,
          e.tipo,
          e.maq ? (Motor.maqById(e.maq) || {nombre: e.maq}).nombre : '',
          e.desc
        ];
      })
    );
    const nxml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="12" customWidth="1"/><col min="2" max="2" width="8" customWidth="1"/><col min="3" max="3" width="16" customWidth="1"/><col min="4" max="4" width="12" customWidth="1"/><col min="5" max="5" width="110" customWidth="1"/></cols><sheetData>` +
      logRows
        .map(
          (r, i) =>
            `<row r="${i + 1}">` +
            r.map((v, c) => XmlPlantilla.cellXml(XmlPlantilla.colName(c) + (i + 1), '', v)).join('') +
            '</row>'
        )
        .join('') +
      `</sheetData></worksheet>`;
    let npth = sheetPath('NOVEDADES APP');
    if (!npth) {
      let n = 1;
      while (zip.file(`xl/worksheets/sheet${n}.xml`)) n++;
      npth = `xl/worksheets/sheet${n}.xml`;
      const ids = [...rels.matchAll(/\bId="rId(\d+)"/g)].map(m => +m[1]);
      const rid = 'rId' + (Math.max(0, ...ids) + 1);
      const sids = [...wbXml.matchAll(/<sheet\b[^>]*\bsheetId="(\d+)"/g)].map(m => +m[1]);
      rels = rels.replace(
        '</Relationships>',
        `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/></Relationships>`
      );
      wbXml = wbXml.replace(
        '</sheets>',
        `<sheet name="NOVEDADES APP" sheetId="${Math.max(0, ...sids) + 1}" r:id="${rid}"/></sheets>`
      );
      ct = ct.replace(
        '</Types>',
        `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`
      );
    }
    zip.file(npth, nxml);
    // ── recalcular al abrir y quitar la cadena de cálculo ──
    if (/<calcPr\b/.test(wbXml))
      wbXml = wbXml.replace(
        /<calcPr\b([^>]*?)\/?>/,
        (m0, a) => `<calcPr${a.replace(/\s*fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`
      );
    else wbXml = wbXml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
    if (zip.file('xl/calcChain.xml')) {
      zip.remove('xl/calcChain.xml');
      rels = rels.replace(/<Relationship\b[^>]*calcChain[^>]*\/>/g, '');
      ct = ct.replace(/<Override\b[^>]*calcChain[^>]*\/>/g, '');
    }
    zip.file('xl/workbook.xml', wbXml);
    zip.file('xl/_rels/workbook.xml.rels', rels);
    zip.file('[Content_Types].xml', ct);
    const macro = /vbaProject/.test(ct);
    const out = await zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: {level: 6},
      mimeType: macro
        ? 'application/vnd.ms-excel.sheet.macroEnabled.12'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const now = new Date();
    const nm = `PROGRAMA DE ${LINE.nombre.toUpperCase()} ${Estado.mesNombre(S.mes)} - ${Util.pad(now.getDate())}-${Util.pad(now.getMonth() + 1)} ${Util.pad(now.getHours())}h${Util.pad(now.getMinutes())}.${macro ? 'xlsm' : 'xlsx'}`;
    Util.download(out, nm);
    Estado.addLog('Descargas', `Excel descargado: ${nm}${warns.length ? ' · avisos: ' + warns.join('; ') : ''}`);
    Estado.persist();
    if (UI.tab === 'nov') Render.render();
    Util.toast(warns.length ? '⚠ ' + warns.join(' · ') : 'Excel descargado: ' + nm, warns.length ? 7000 : 3000);
  }
}
