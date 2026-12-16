/**
 * @modulo motor/modelo-plan.js
 *
 * Clase Plan: lee el programa del Excel (máquinas, órdenes, real por día) y aplica operaciones.
 *
 * Define: Plan
 * Usa:    interfaz/popover-programar.js, interfaz/utilidades.js, motor/constantes-del-modelo.js,
 *         motor/fechas-y-utilidades.js, motor/importar-pedidos.js, motor/xml-hojas-excel.js, motor/zip.js
 */
'use strict';

/**
 * MODELO DEL PROGRAMA DE MATERIAS PRIMAS. Se arma leyendo directamente el XML del .xlsm:
 *   MOVIMIENTOS          origen y fin del mes, bloques por máquina (rangos con nombre E:V),
 *                        órdenes (referencia, kg, pedido, cliente, OC), paro de arranque y calendario (columnas
 *                        X:Y);
 *   DATOS                maestro de referencias (semielaborado, ME, empaque), velocidades por máquina y BOM;
 *   SECUENCIA            calendario efectivo por máquina;
 *   PEDIDOS CLIENTES     pedidos y resumen de necesidades;
 *   GANTT                OP por orden y su fila;
 *   RESUMEN INDICADORES  "Pn esperada" y plan diario del Excel (DESEMPEÑO REAL).
 * Órdenes de una máquina: active (en la secuencia) y parked (debajo de un renglón vacío: no se programan).
 */
class Plan {
  /**
   * Abre el .xlsm y arma el Plan (ver descripción de la clase). Guarda una copia del estado original
   * (snapshot) para comparar y restaurar.
   * @param progress función para mostrar el avance
   */
  static async load(buf, name, progress = () => {}) {
    const p = new Plan();
    p.sourceName = name;
    const z = (p.zip = new Zip(buf));
    progress('Leyendo la estructura del libro…');
    const paths = (p.paths = await sheetPaths(z));
    for (const s of ['MOVIMIENTOS', 'DATOS'])
      if (!paths[s]) throw new Error(`El archivo no tiene la hoja ${s}. ¿Es el programa de producción?`);
    const sst = (p.sst = await sharedStrings(z));
    const wbx = await z.text('xl/workbook.xml');
    const names = {};
    for (const m of wbx.matchAll(/<definedName name="([^"]+)"[^>]*>([^<]+)<\/definedName>/g))
      names[m[1]] = unescapeXml(m[2]);

    progress('Leyendo MOVIMIENTOS…');
    const movXml = await z.text(paths['MOVIMIENTOS']);
    const mv = readCells(
      movXml,
      new Set(['B', 'C', 'E', 'F', 'G', 'K', 'L', 'M', 'N', 'O', 'P', 'R', 'S', 'X', 'Y']),
      sst
    );
    const c = (col, row) => cv(mv, col, row);
    p.origin = asDate(c('C', 4));
    if (!p.origin) throw new Error('No encontré la fecha de arranque en MOVIMIENTOS!C4');
    for (let r = 1; r < 40; r++)
      if (typeof c('B', r) === 'string' && c('B', r).trim().toUpperCase() === 'FIN MES') p.monthEnd = asDate(c('C', r));
    if (!p.monthEnd) {
      const o = p.origin;
      p.monthEnd = new Date(Date.UTC(o.getUTCFullYear(), o.getUTCMonth() + 1, 1, o.getUTCHours(), o.getUTCMinutes()));
    }

    progress('Leyendo DATOS…');
    p.loadMaster(
      readCells(
        await z.text(paths['DATOS']),
        new Set(['B', 'C', 'D', 'E', 'H', 'I', 'J', 'M', 'O', 'P', 'Q', 'S', 'W', 'X', 'Y']),
        sst
      )
    );

    const blocks = [];
    for (const [nm, ref] of Object.entries(names)) {
      const m = /^'?MOVIMIENTOS'?!\$E\$(\d+):\$V\$(\d+)$/.exec(ref.trim());
      if (m) blocks.push([+m[1], +m[2], nm]);
    }
    blocks.sort((a, b) => a[0] - b[0]);
    if (!blocks.length) throw new Error('No encontré los bloques de máquinas (rangos con nombre en MOVIMIENTOS)');
    p.machines = {};
    for (const [hdr, last, key] of blocks) {
      const m = {
        key,
        name: String(c('E', hdr) || key).trim(),
        header_row: hdr,
        first_row: hdr + 1,
        last_row: last,
        paro_row: null,
        paro_dias: 0,
        paro_cuenta: true,
        active: [],
        parked: [],
        calendar: []
      };
      for (let r = hdr; r < hdr + 73; r++) {
        const f = asDate(c('X', r));
        if (!f) continue;
        const mins = num(c('Y', r));
        m.calendar.push([f, mins === null ? 1440 : mins, r, null]);
      }
      let gap = false;
      for (let r = m.first_row; r <= last; r++) {
        const ref = norm(c('F', r));
        if (ref === null) {
          if (m.active.length || m.paro_row) gap = true;
          continue;
        }
        if (ref === PARO_REF && m.paro_row === null && !m.active.length && !gap) {
          m.paro_row = r;
          m.paro_dias = num(c('O', r)) || num(c('G', r)) || 0;
          continue;
        }
        const o = {
          uid: uid(),
          ref,
          kg: num(c('G', r)),
          fecha_pedido: asDate(c('K', r)),
          fecha_entrega: asDate(c('L', r)),
          cliente: norm(c('M', r)),
          oc: norm(c('N', r)),
          nota: '',
          op_sap: null,
          real: {},
          orig_machine: key,
          orig_row: r,
          _xl_ini: asDate(c('R', r))
        };
        (gap ? m.parked : m.active).push(o);
      }
      if (m.paro_row && m.active.length && m.paro_dias * 1440 > 5 && m.active[0]._xl_ini)
        // ¿el paro de arranque consume tiempo? solo si en el Excel la primera orden no arranca en el origen (más
        // de 2 min de diferencia)
        m.paro_cuenta = Math.abs(m.active[0]._xl_ini - p.origin) > 120000;
      p.machines[key] = m;
    }
    if (paths['SECUENCIA']) {
      progress('Leyendo el calendario (SECUENCIA)…');
      await p.loadEffectiveCalendar();
    }
    p.pedidos = [];
    p.ped_summary = [];
    p.pedLimit = 990;
    if (paths['PEDIDOS CLIENTES']) {
      progress('Leyendo PEDIDOS CLIENTES…');
      await p.loadPedidos();
    }
    p.gantt = {};
    if (paths['GANTT']) {
      progress('Leyendo GANTT…');
      await p.loadGantt();
    }
    p.esperada = [];
    if (paths['RESUMEN INDICADORES']) {
      progress('Leyendo RESUMEN INDICADORES…');
      await p.loadEsperada();
    }
    p.feed = {};
    p.original = p.snapshot();
    return p;
  }

  /**
   * Lee la hoja DATOS: maestro por referencia (primera fila que aparece), velocidades [nominal, real] por
   * máquina + referencia, tipo de material y BOM (material → semielaborado).
   */
  loadMaster(d) {
    this.master = {};
    this.speeds = new Map();
    this.tipo_mat = {};
    this.bom = {};
    let maxRow = 0;
    for (const k of d.keys()) maxRow = Math.max(maxRow, +k.split(':')[1]);
    for (let r = 3; r <= maxRow; r++) {
      const g = col => cv(d, col, r);
      const q = norm(g('Q'));
      if (q !== null && !(q in this.tipo_mat)) this.tipo_mat[q] = norm(g('S')) || '';
      const w = norm(g('W'));
      if (w !== null && !(w in this.bom)) this.bom[w] = [norm(g('X')), norm(g('Y')) || ''];
      const ref = norm(g('B'));
      if (ref === null) continue;
      if (!(ref in this.master))
        this.master[ref] = {
          desc: norm(g('C')) || '',
          ref_se: norm(g('D')),
          desc_se: norm(g('E')) || '',
          me: num(g('H')),
          vel: num(g('I')),
          emb: num(g('J')) ?? 1
        };
      const maq = norm(g('M')),
        vn = num(g('O')),
        vr = num(g('P'));
      const k = maq + '|' + ref;
      if (maq && !this.speeds.has(k) && vr) this.speeds.set(k, [vn, vr]);
    }
  }

  /** Datos del maestro de una referencia. */
  info(ref) {
    return this.master[ref] || {desc: '', ref_se: null, desc_se: ''};
  }

  /** Velocidad [nominal, real] (kg/min) de una referencia en una máquina, o null. */
  speed(mname, ref) {
    return this.speeds.get(mname + '|' + ref) || null;
  }

  /** Referencias que tienen velocidad configurada para la máquina. */
  refsOf(mname) {
    const out = [];
    for (const k of this.speeds.keys()) {
      const i = k.indexOf('|');
      if (k.slice(0, i) === mname) out.push(k.slice(i + 1));
    }
    return out;
  }

  /**
   * Calendario efectivo de cada máquina desde la hoja SECUENCIA (minutos disponibles por día; si la celda no
   * es fórmula se recuerda para escribirla al exportar).
   */
  async loadEffectiveCalendar() {
    const xml = await this.zip.text(this.paths['SECUENCIA']);
    const cells = readCells(xml, new Set(['B', 'D']), this.sst);
    const B = new Map();
    for (const [k, v] of cells) if (k[0] === 'B') B.set(+k.slice(2), v[0]);
    for (const m of Object.values(this.machines)) {
      const movBy = new Map(m.calendar.map(([f, mins, r]) => [isoDate(f), [mins, r]]));
      let start = null;
      for (const [r, v] of [...B.entries()].sort((a, b) => a[0] - b[0]))
        if (
          typeof v === 'string' &&
          v.trim() === m.name &&
          String(B.get(r + 1) || '')
            .trim()
            .toUpperCase() === 'DIA MES'
        ) {
          start = r + 2;
          break;
        }
      const cal = [];
      if (start !== null) {
        for (let r = start; isNum(B.get(r)) && cal.length < 80; r++) {
          const day = fromSerial(B.get(r));
          const dc = cells.get('D:' + r) || [null, true];
          const [mm, mr] = movBy.get(isoDate(day)) || [1440, null];
          let mins = isNum(dc[0]) ? dc[0] : mm;
          if (mins <= 0.0001) mins = 0;
          cal.push([day, mins, mr, dc[1] ? null : 'D' + r]);
        }
      }
      if (cal.length) m.calendar = cal;
    }
  }

  /**
   * Lee PEDIDOS CLIENTES: lista de pedidos y, debajo de "necesidad", el resumen por semielaborado (necesidad,
   * IOP, variación, stock de seguridad, a programar).
   */
  async loadPedidos() {
    const cells = readCells(await this.zip.text(this.paths['PEDIDOS CLIENTES']), new Set(PED_LETTERS), this.sst);
    let maxRow = 0;
    for (const k of cells.keys()) maxRow = Math.max(maxRow, +k.split(':')[1]);
    let summaryAt = null;
    for (let r = 2; r <= maxRow; r++) {
      if (
        String(cv(cells, 'M', r) || '')
          .trim()
          .toLowerCase() === 'necesidad'
      ) {
        summaryAt = r;
        break;
      }
      if (cv(cells, 'C', r) === null || cv(cells, 'C', r) === '') continue;
      const pd = {uid: uid(), row: r};
      PED_COLS.forEach((k, i) => {
        const v = cv(cells, PED_LETTERS[i], r);
        pd[k] = PED_DATES.has(k) ? asDate(v) : norm(v);
      });
      pd.cantidad = num(pd.cantidad) || 0;
      pd.cant_semi = num(pd.cant_semi) || 0;
      pd.ajuste = pd.ajuste || '';
      this.pedidos.push(pd);
    }
    this.pedLimit = summaryAt ? summaryAt - 2 : maxRow + 200;
    if (summaryAt)
      for (let r = summaryAt + 1; r <= maxRow; r++) {
        const semi = norm(cv(cells, 'K', r));
        if (semi === null) continue;
        this.ped_summary.push({
          row: r,
          semi,
          desc: norm(cv(cells, 'L', r)) || '',
          necesidad: num(cv(cells, 'M', r)),
          iop: num(cv(cells, 'N', r)),
          var: num(cv(cells, 'O', r)),
          ss: num(cv(cells, 'P', r)),
          a_programar: num(cv(cells, 'Q', r))
        });
      }
  }
  /** Bloque "Pn esperada" de RESUMEN INDICADORES (productividad, calendario y paros por máquina). */
  async loadEsperada() {
    const L = [];
    for (let i = 1; i <= 26; i++) L.push(colLetter(i));
    const xml = await this.zip.text(this.paths['RESUMEN INDICADORES']);
    const cells = readCells(xml, new Set(L), this.sst);
    let hdr = null,
      cols = {};
    for (const [k, v] of cells) {
      if (typeof v[0] === 'string' && hkey(v[0]) === 'pn esperada') {
        const r = +k.split(':')[1];
        for (const c of L) {
          const h = hkey(cv(cells, c, r));
          if (h && !(h in cols)) cols[h] = c;
        }
        if (cols['maquina'] && cols['productividad']) {
          hdr = r;
          break;
        }
        cols = {};
      }
    }
    // Tabla DESEMPEÑO REAL: plan diario que calcula el Excel (SECUENCIA) por máquina, tal como quedó guardado
    this.xlPlan = {};
    const nrm = x =>
      String(x || '')
        .replace(/\s/g, '')
        .toUpperCase();
    for (const [k, v] of cells) {
      if (!(typeof v[0] === 'string' && hkey(v[0]) === 'produccion plan')) continue;
      const r = +k.split(':')[1];
      if (r < 3 || this.xlPlan.__row) continue;
      this.xlPlan.__row = r;
      for (const c of L) {
        const name = cv(cells, c, r - 1);
        if (!name) continue;
        const mach = Object.values(this.machines).find(m => nrm(m.name) === nrm(name));
        if (!mach) continue;
        const map = {};
        for (let rr = r + 1; rr < r + 70; rr++) {
          const d = cv(cells, 'B', rr);
          if (typeof d !== 'number' || d < 30000) break;
          const pv = cv(cells, c, rr);
          if (typeof pv === 'number') map[isoDate(fromSerial(d))] = pv;
        }
        this.xlPlan[mach.key] = map;
      }
    }
    delete this.xlPlan.__row;
    if (!hdr) return;
    const norm2 = x =>
      String(x || '')
        .replace(/\s/g, '')
        .toUpperCase();
    for (let r = hdr + 1; r < hdr + 12; r++) {
      const name = cv(cells, cols['maquina'], r);
      if (!name || norm2(name) === 'TOTAL') break;
      const mach = Object.values(this.machines).find(m => norm2(m.name) === norm2(name));
      const fRow = new RegExp(`<c r="${cols['pn real']}${r}"[^>]*>\\s*<f>([^<]*)</f>`).exec(xml);
      const factor =
        fRow && /\*\s*([\d.]+)\s*$/.test(unescapeXml(fRow[1])) ? +/\*\s*([\d.]+)\s*$/.exec(unescapeXml(fRow[1]))[1] : 1;
      this.esperada.push({
        name: String(name).trim(),
        key: mach ? mach.key : null,
        row: r,
        productividad: num(cv(cells, cols['productividad'], r)),
        calendar: num(cv(cells, cols['calendar time'], r)),
        paro: num(cv(cells, cols['tiempos de paro'], r)),
        dias_xl: num(cv(cells, cols['dias trabajados'], r)),
        real_xl: num(cv(cells, cols['pn real'], r)),
        factor,
        pp: num(cv(cells, cols['pp'], r))
      });
    }
  }

  /**
   * Completa un pedido: tipo de material, semielaborado según el BOM y cantidad de semielaborado = cantidad ×
   * 1,1 (10 % adicional).
   */
  pedCalc(pd) {
    const mat = pd.material;
    pd.tipo = mat in this.tipo_mat ? this.tipo_mat[mat] : pd.tipo || '';
    const b = this.bom[mat];
    if (b) {
      pd.semi = b[0];
      pd.desc_semi = b[1];
    }
    pd.cant_semi = (pd.cantidad || 0) * 1.1; // semielaborado = cantidad + 10 %
    return pd;
  }

  /** Lee el GANTT del Excel: para cada bloque de máquina, la OP de cada fila de la secuencia. */
  async loadGantt() {
    const xml = await this.zip.text(this.paths['GANTT']);
    const dayCols = [];
    for (let i = colIdx('AB'); i <= colIdx('CU'); i++) dayCols.push(colLetter(i));
    const cells = readCells(xml, new Set(['E', 'H', 'I', ...dayCols]), this.sst);
    const E = new Map();
    for (const [k, v] of cells) if (k.startsWith('E:')) E.set(+k.slice(2), v[0]);
    const rows = [...E.keys()].sort((a, b) => a - b);
    for (const r of rows) {
      if (E.get(r) !== 'OP' || cv(cells, 'H', r) !== 'ORDEN DE PRODUCCION') continue;
      let frm = '';
      for (const rr of [r + 3, r + 5]) {
        const m = new RegExp(`<c r="I${rr}"[^>]*>\\s*<f[^>]*>([\\s\\S]*?)</f>`).exec(xml);
        if (m) {
          frm = unescapeXml(m[1]);
          break;
        }
      }
      let mach = null;
      for (const [k, mm] of Object.entries(this.machines))
        if (new RegExp(`\\b${escRe(k)}\\b`).test(frm) || frm.includes(`$E$${mm.header_row}:`)) mach = mm;
      if (!mach) continue;
      const seqRow = {};
      let end = null;
      for (let rr = r + 1; rr < r + 200; rr++) {
        const v = E.get(rr);
        if (v === 'TOTAL') {
          end = rr;
          break;
        }
        if (isNum(v)) seqRow[v] = rr;
      }
      const days = {};
      for (const col of dayCols) {
        const v = cv(cells, col, r);
        if (isNum(v)) days[isoDate(fromSerial(v))] = col;
      }
      this.gantt[mach.key] = {hdr: r - 1, rows: seqRow, days, end};
      for (const o of [...mach.active, ...mach.parked]) {
        const gr = seqRow[o.orig_row - mach.header_row];
        if (!gr) continue;
        o.op_sap = norm(cv(cells, 'H', gr));
        for (const [d, col] of Object.entries(days)) {
          const v = cv(cells, col, gr + 1);
          if (isNum(v) && v) o.real[d] = v;
        }
      }
    }
  }

  /**
   * Busca una orden por uid en todas las máquinas.
   * @returns [máquina, lista ("active"|"parked"), posición, orden]
   */
  find(id) {
    for (const m of Object.values(this.machines))
      for (const l of ['active', 'parked']) {
        const i = m[l].findIndex(o => o.uid === id);
        if (i >= 0) return [m, l, i, m[l][i]];
      }
    throw new Error('La orden ya no existe (puede que se haya deshecho el cambio).');
  }

  /** Busca un pedido por uid. @returns [posición, pedido] */
  findPed(id) {
    const i = this.pedidos.findIndex(p => p.uid === id);
    if (i < 0) throw new Error('El pedido ya no existe.');
    return [i, this.pedidos[i]];
  }
  /** Firma de lo que mueve el plan de una máquina (orden, cantidades, calendario, paro): si no cambió, el plan diario del Excel sigue vigente. */
  planSig(k, src) {
    const m = src ? {active: src.m[k][0], calendar: src.m[k][2], paro_dias: src.m[k][3]} : this.machines[k];
    return JSON.stringify([m.active.map(o => [o.uid, String(o.ref), +o.kg || 0]), m.calendar, m.paro_dias]);
  }

  /**
   * Copia del estado modificable (secuencias, calendarios, paros, pedidos, alimentación y ZP11N2) para
   * Deshacer y escenarios.
   */
  snapshot() {
    const m = {};
    for (const [k, x] of Object.entries(this.machines)) m[k] = [x.active, x.parked, x.calendar, x.paro_dias];
    return clone({
      m,
      ped: this.pedidos,
      feed: this.feed,
      zp: this.zp || null,
      zpCfg: this.zpCfg || {},
      zpUpd: this.zpUpd || null
    });
  }

  /** Restaura una copia hecha con snapshot(). */
  restore(s) {
    s = clone(s);
    for (const [k, [a, pk, cal, paro]] of Object.entries(s.m))
      Object.assign(this.machines[k], {active: a, parked: pk, calendar: cal, paro_dias: paro});
    this.pedidos = s.ped;
    this.feed = s.feed;
    this.zp = s.zp || null;
    this.zpCfg = s.zpCfg || {};
    this.zpUpd = s.zpUpd || null;
  }
}
