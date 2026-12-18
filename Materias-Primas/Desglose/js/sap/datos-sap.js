/**
 * js/sap/datos-sap.js
 *
 * Clase DatosSap: reparto de la producción real (archivo de la planta o ZP11N2) entre las órdenes hijas del programa.
 */
'use strict';

class DatosSap {
  /** Lee la ZP11N2 y deja las fechas "01.11.2026(011)" en formato de fecha del programa. */
  static async parseZP(buf, fileName) {
    const cols = new Set();
    for (let i = 1; i <= 80; i++) cols.add(Util.colLetter(i));
    let cells;
    const MH = typeof Indicadores.mhtmlRowsMP === 'function' ? Indicadores.mhtmlRowsMP(buf) : null;
    if (MH) {
      cells = new Map();
      MH.forEach((r, i) =>
        r.forEach((v, j) => {
          if (v != null && j < 80) cells.set(Util.colLetter(j + 1) + ':' + (i + 1), [/^-?\d+$/.test(v) ? +v : v]);
        })
      );
    } // ZP11N2 bajada de SAP como .MHTML
    else {
      const z = new Zip(buf),
        paths = await ExcelXml.sheetPaths(z),
        sst = await ExcelXml.sharedStrings(z);
      const sheet = paths.__visible[0];
      cells = ExcelXml.readCells(await z.text(paths[sheet]), cols, sst);
    }
    let maxRow = 0;
    for (const k of cells.keys()) maxRow = Math.max(maxRow, +k.split(':')[1]);
    let hdr = null;
    const map = {},
      dates = {};
    for (let r = 1; r <= Math.min(8, maxRow) && hdr === null; r++) {
      const keys = [...cols].map(c => [c, ExcelArchivos.hkey(ExcelXml.cv(cells, c, r))]);
      if (keys.some(([, k]) => k === 'orden') && keys.some(([, k]) => k === 'material')) {
        hdr = r;
        for (const [c, k] of keys) {
          if (ZP_HEAD[k]) map[c] = ZP_HEAD[k];
          const raw = String(ExcelXml.cv(cells, c, r) ?? '');
          const m = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(raw);
          if (m) dates[c] = Util.isoDate(new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])));
          else if (Modelo.isNum(ExcelXml.cv(cells, c, r)) && ExcelXml.cv(cells, c, r) > 40000)
            dates[c] = Util.isoDate(Util.fromSerial(ExcelXml.cv(cells, c, r)));
        }
      }
    }
    if (hdr === null) throw new Error('El archivo no parece una ZP11N2 (faltan las columnas Material / Orden).');
    if (!Object.keys(dates).length)
      throw new Error('No encontré las columnas de días (01.11.2026(011)…) en la ZP11N2.');
    const n = v =>
      Modelo.isNum(v) ? v : v === null || v === undefined || v === '' ? 0 : Sesion.parseNum(String(v)) || 0;
    const orders = [];
    for (let r = hdr + 1; r <= maxRow; r++) {
      const o = {};
      for (const [c, k] of Object.entries(map)) o[k] = ExcelXml.cv(cells, c, r);
      if (o.op === null || o.op === undefined || o.op === '' || !o.maquina) continue; // subtotales y filas vacías
      const daily = {};
      for (const [c, d] of Object.entries(dates)) {
        const v = n(ExcelXml.cv(cells, c, r));
        if (v) daily[d] = v;
      }
      orders.push({
        maquina: String(o.maquina).trim(),
        recurso: Modelo.norm(o.recurso),
        seq: n(o.seq),
        material: Sesion.parseCode(o.material),
        desc: Modelo.norm(o.desc) || '',
        op: Sesion.parseCode(o.op),
        estado: String(o.estado || '').trim(),
        producido: n(o.producido),
        total: n(o.total),
        faltante: n(o.faltante),
        daily
      });
    }
    const fm = /(\d{1,2})[-_.](\d{1,2})[-_.](\d{4})/.exec(fileName || '');
    return {
      file: fileName,
      fecha: fm ? `${fm[3]}-${fm[2].padStart(2, '0')}-${fm[1].padStart(2, '0')}` : null,
      dias: Object.values(dates).sort(),
      orders
    };
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 2. VÍNCULO SAP ↔ PROGRAMA: REPARTO DE LO PRODUCIDO
   *    En SAP la producción se notifica en la orden del SEMIELABORADO (orden "madre" o SE). En el programa esa
   *    producción corresponde a una o varias órdenes de referencias "hijas" (mismo semielaborado en la hoja
   *    DATOS), vinculadas por la OP (o.op_sap). Lo producido por la madre se reparte entre sus hijas:
   *       - sin desglose (una sola hija o madre = hija): todo a esa orden;
   *       - FIFO: en orden de secuencia, cada hija recibe hasta completar sus kg programados; si la OP está en
   *         cierre técnico (CTEC), el sobrante va a la última;
   *       - producción nueva desde la última actualización: primero la hija que va en curso, hasta completar
   *         lo programado; el sobrante a la última.
   *    Lo asignado se lleva al real diario SIN dañar el detalle que ya tenía el GANTT (ver zpApplyDaily).
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Escribe la OP de SAP en la orden del programa (con el archivo de producción de la planta no hay OP: no se escribe). */
  static zpSetOp(o, zo) {
    if (!String(zo.op).startsWith('INFO|')) DatosSap.zpSetOp(o, zo);
  }

  /** Cómo se nombra la orden de producción en los mensajes: "OP 1234" (SAP) o "CAST LINE 1 · 5306446" (archivo de producción). */
  static zpOpTxt(zo) {
    return String(zo.op).startsWith('INFO|') ? `${zo.maquina} · madre` : `OP ${zo.op}`;
  }

  /** OP como texto sin espacios (null si está vacía). */
  static opKey(v) {
    return v === null || v === undefined || v === '' ? null : String(v).trim();
  }

  /** Órdenes del programa vinculadas a una orden SAP: misma OP y mismo semielaborado. */
  static sameMach(m, zo) {
    return m.name.replace(/\s/g, '').toUpperCase() === String(zo.maquina).replace(/\s/g, '').toUpperCase();
  }

  /**
   * Órdenes del programa vinculadas a una orden SAP:
   *   children  misma OP y mismo semielaborado (o la misma referencia), en orden de máquina y secuencia
   *   wrong     misma OP pero de otro semielaborado (vínculo errado)
   *   posibles  mismo semielaborado en la misma máquina, sin OP o con una OP que SAP no reporta
   */
  static zpChildren(p, zo) {
    const out = [],
      wrong = [],
      posibles = [];
    if (p.zp && p.zp.modo === 'info') {
      // archivo de producción de la planta: no hay OP; las hijas son las órdenes de esa madre en esa máquina
      for (const m of Object.values(p.machines)) {
        if (!DatosSap.sameMach(m, zo)) continue;
        for (const lst of ['active', 'parked'])
          m[lst].forEach((o, i) => {
            const se = p.info(o.ref).ref_se ?? o.ref;
            if (String(se) === String(zo.material) || String(o.ref) === String(zo.material)) out.push({m, lst, i, o});
          });
      }
      out.sort((a, b) => (a.lst === b.lst ? a.i - b.i : a.lst === 'active' ? -1 : 1));
      return {children: out, wrong, posibles};
    }
    for (const m of Object.values(p.machines)) {
      for (const lst of ['active', 'parked'])
        m[lst].forEach((o, i) => {
          if (DatosSap.opKey(o.op_sap) !== DatosSap.opKey(zo.op)) {
            // hija posible: mismo semielaborado, en la máquina de la orden SAP, sin OP o con una OP que SAP no reporta
            const se2 = p.info(o.ref).ref_se ?? o.ref,
              sapOps = p.zp.__ops || (p.zp.__ops = new Set(p.zp.orders.map(x => DatosSap.opKey(x.op))));
            if (
              (String(se2) === String(zo.material) || String(o.ref) === String(zo.material)) &&
              DatosSap.sameMach(m, zo) &&
              (!DatosSap.opKey(o.op_sap) || !sapOps.has(DatosSap.opKey(o.op_sap)))
            )
              posibles.push({m, lst, i, o});
            return;
          }
          const se = p.info(o.ref).ref_se ?? o.ref;
          if (String(se) === String(zo.material) || String(o.ref) === String(zo.material)) out.push({m, lst, i, o});
          else wrong.push({m, lst, i, o, se});
        });
    }
    // orden de producción: máquina, secuencia y luego en espera
    out.sort((a, b) => a.m.header_row - b.m.header_row || (a.lst === b.lst ? a.i - b.i : a.lst === 'active' ? -1 : 1));
    posibles.sort((a, b) => (a.lst === b.lst ? a.i - b.i : a.lst === 'active' ? -1 : 1));
    return {children: out, wrong, posibles};
  }

  /** Configuración del reparto de una OP: desglose (sí/no) y kg asignados a cada hija (alloc). */
  static zpCfg(p, zo) {
    const k = DatosSap.opKey(zo.op);
    p.zpCfg = p.zpCfg || {};
    return (p.zpCfg[k] = p.zpCfg[k] || {desglose: null, alloc: {}});
  }

  /** ¿La OP se desglosa en varias hijas? Por defecto no, si tiene una sola hija. */
  static zpDesglose(p, zo, children) {
    const c = DatosSap.zpCfg(p, zo);
    if (c.desglose !== null && c.desglose !== undefined) return c.desglose;
    return !(children.length === 1 && String(children[0].o.ref) === String(zo.material)) && children.length !== 1;
  }

  /** Registro diario original de una hija (lo que ya tenía el GANTT antes de repartir), guardado una sola vez. */
  static zpBase(p, zo, o) {
    const c = DatosSap.zpCfg(p, zo);
    c.base = c.base || {};
    if (!(o.uid in c.base)) c.base[o.uid] = Object.fromEntries(Object.entries(o.real || {}).filter(([, v]) => v > 0));
    return c.base[o.uid];
  }

  /**
   * Lleva al real diario de cada hija los kg que se le asignaron (X), sin dañar su registro:
   *   - si X ≤ lo que ya tenía (bt): se ESCALA su patrón diario:   kg del día = kg original del día × X ÷ bt
   *   - si X > bt: se conserva lo que tenía y la diferencia se reparte en los días que SAP declaró producción
   *     (los días nuevos desde la última actualización, si los hay), en proporción a lo declarado cada día.
   * Al final se redondea a kg enteros sin perder el total (el último día se lleva el ajuste).
   * (Los días de SAP son días de NOTIFICACIÓN, no de producción: por eso el GANTT manda en el detalle diario.)
   */
  static zpApplyDaily(p, zo) {
    const {children} = DatosSap.zpChildren(p, zo);
    if (!children.length) return;
    const c = DatosSap.zpCfg(p, zo);
    const sap = Object.entries(zo.daily)
        .filter(([, v]) => v > 0)
        .sort(),
      sapTot = sap.reduce((s2, [, v]) => s2 + v, 0);
    for (const ch of children) {
      const o = ch.o;
      o.real = o.real || {};
      const base = DatosSap.zpBase(p, zo, o),
        bt = Object.values(base).reduce((s2, v) => s2 + v, 0);
      const X = Math.max(0, c.alloc[o.uid] || 0);
      for (const d of Object.keys(o.real)) if (o.real[d] > 0) delete o.real[d];
      const put = {};
      if (bt > 0 && X <= bt)
        for (const [d, v] of Object.entries(base)) put[d] = (v * X) / bt; // escala el patrón diario
      else {
        Object.assign(put, base);
        const extra = X - bt;
        if (extra > 0) {
          const m = Object.values(p.machines).find(mm => DatosSap.sameMach(mm, zo)),
            upd = p.zpUpd && m ? p.zpUpd[m.key] : null;
          const nuevos = upd ? sap.filter(([d]) => d > upd) : [],
            nt = nuevos.reduce((s2, [, v]) => s2 + v, 0);
          const pool = nt > 0 ? nuevos : sap,
            pt = nt > 0 ? nt : sapTot;
          if (pt > 0)
            for (const [d, v] of pool) put[d] = (put[d] || 0) + (extra * v) / pt; // diferencia en proporción a lo declarado por SAP cada día
          else {
            const d = Object.keys(base).sort().pop() || Util.isoDate(Util.addDays(Sesion.todayNaive(), -1));
            put[d] = (put[d] || 0) + extra;
          }
        }
      }
      // redondeo a kg enteros sin perder el total
      const keys = Object.keys(put).sort();
      let acc = 0;
      keys.forEach((d, i) => {
        const v = i === keys.length - 1 ? Math.round(X - acc) : Math.round(put[d]);
        acc += v;
        if (v > 0) o.real[d] = (o.real[d] < 0 ? o.real[d] : 0) + v;
      });
    }
  }

  /** Al cargar la ZP no se modifica el GANTT: cada hija arranca con lo que ya tiene registrado.
      La diferencia con SAP queda como "libre" hasta que el programador decida tomarla. */
  static zpLastReal(m) {
    let last = null;
    for (const o of [...m.active, ...m.parked])
      for (const [d, v] of Object.entries(o.real || {})) if (v > 0 && (!last || d > last)) last = d;
    return last;
  }

  /**
   * Al cargar la ZP11N2: guarda el último día con real de cada máquina y toma como asignación inicial de cada
   * hija lo que ya tiene registrado (el GANTT no cambia).
   * @returns {{vinc: OP vinculadas, dif: OP donde lo asignado no cuadra con SAP}}
   */
  static zpInit(p) {
    p.zpCfg = p.zpCfg || {};
    p.zpUpd = {};
    for (const m of Object.values(p.machines)) p.zpUpd[m.key] = DatosSap.zpLastReal(m);
    let vinc = 0,
      dif = 0;
    for (const zo of p.zp.orders) {
      const {children} = DatosSap.zpChildren(p, zo);
      if (!children.length) continue;
      const c = DatosSap.zpCfg(p, zo);
      vinc++;
      for (const ch of children) {
        DatosSap.zpBase(p, zo, ch.o);
        if (!(ch.o.uid in c.alloc)) c.alloc[ch.o.uid] = Sesion.realPos(ch.o);
      }
      const asig = children.reduce((s2, ch) => s2 + (c.alloc[ch.o.uid] || 0), 0);
      if (Math.abs(zo.producido - asig) > 0.5) dif++;
    }
    return {vinc, dif};
  }

  /** Toma lo que reporta SAP para una orden sin desglose (todo a la referencia de la orden). */
  static zpTakeSap(p, zo) {
    const {children} = DatosSap.zpChildren(p, zo);
    if (!children.length) return false;
    const c = DatosSap.zpCfg(p, zo);
    if (DatosSap.zpDesglose(p, zo, children)) return false;
    const target = children.find(x => String(x.o.ref) === String(zo.material)) || children[0];
    c.alloc = {};
    for (const ch of children) c.alloc[ch.o.uid] = ch === target ? zo.producido : 0;
    DatosSap.zpApplyDaily(p, zo);
    return true;
  }

  /**
   * Reparto FIFO: en orden de secuencia, cada hija recibe hasta completar sus kg programados; si la OP está en
   * CTEC, el sobrante va a la última hija.
   */
  static zpAutoFifo(p, zo) {
    const {children} = DatosSap.zpChildren(p, zo),
      c = DatosSap.zpCfg(p, zo);
    let left = zo.producido;
    children.forEach((ch, i) => {
      const last = i === children.length - 1;
      const v = last && zo.estado.startsWith('CTEC') ? left : Math.min(left, ch.o.kg || 0);
      c.alloc[ch.o.uid] = Math.max(0, v);
      left -= Math.max(0, v);
    });
    DatosSap.zpApplyDaily(p, zo);
  }

  /** Madre = hija: la orden SE es la misma referencia que la orden del programa (el rollo se conserva completo, sin corte).
      1) Madres sin hijas: busca en la misma máquina una orden con la misma referencia que no esté bien vinculada a otra OP
         (sin OP, con una OP que SAP no reporta, o con la OP de otro semielaborado) y le escribe la OP.
      2) Toda madre cuyas hijas son la misma referencia recibe el total producido en SAP (en orden de secuencia; el resto a la última). */
  static zpSameCands(p, zo) {
    const m = Object.values(p.machines).find(mm => DatosSap.sameMach(mm, zo));
    if (!m) return [];
    const sap = new Map(p.zp.orders.map(x => [DatosSap.opKey(x.op), x]));
    const out = [];
    for (const lst of ['active', 'parked'])
      m[lst].forEach((o, i) => {
        if (String(o.ref) !== String(zo.material)) return;
        const k = DatosSap.opKey(o.op_sap);
        if (k === DatosSap.opKey(zo.op)) return;
        const other = k ? sap.get(k) : null;
        const kind = !k
          ? 'sin_op'
          : !other
            ? 'op_no_sap'
            : String(other.material) !== String(o.ref) &&
                String(other.material) !== String(p.info(o.ref).ref_se ?? o.ref)
              ? 'op_errada'
              : null;
        if (kind) out.push({o, lst, i, kind, prev: o.op_sap});
      });
    const rank = {op_errada: 0, sin_op: 1, op_no_sap: 2};
    return out.sort(
      (a, b) => rank[a.kind] - rank[b.kind] || (a.lst === b.lst ? a.i - b.i : a.lst === 'active' ? -1 : 1)
    );
  }

  /** ¿Todas las hijas son la misma referencia que la madre? */
  static zpIsSame(p, zo, children) {
    return children.length > 0 && children.every(ch => String(ch.o.ref) === String(zo.material));
  }

  /**
   * Madre = hija: reparte el total producido en orden de secuencia hasta lo programado; el resto a la última.
   */
  static zpFillSame(p, zo) {
    const {children} = DatosSap.zpChildren(p, zo),
      c = DatosSap.zpCfg(p, zo);
    let left = zo.producido;
    c.desglose = false;
    c.alloc = {};
    children.forEach((ch, i) => {
      const v = i === children.length - 1 ? left : Math.min(left, ch.o.kg || 0);
      c.alloc[ch.o.uid] = Math.max(0, v);
      left -= Math.max(0, v);
    });
    DatosSap.zpApplyDaily(p, zo);
  }

  /**
   * Vinculación automática al cargar: 1) madres sin hijas → busca una orden de la misma referencia en la misma
   * máquina y le escribe la OP; 2) madres cuyas hijas son la misma referencia → reciben el total producido (sin
   * tocar lo que la planta ya registró).
   */
  static zpAutoSame(p, onlyOp) {
    const res = {links: [], fixes: [], filled: []};
    const list = p.zp.orders.filter(zo => !onlyOp || DatosSap.opKey(zo.op) === DatosSap.opKey(onlyOp));
    for (const zo of list) {
      // 1) madres sin hijas
      if (DatosSap.zpChildren(p, zo).children.length || (zo.producido <= 0 && !onlyOp)) continue;
      const cand = DatosSap.zpSameCands(p, zo)[0];
      if (!cand) continue;
      DatosSap.zpSetOp(cand.o, zo);
      (cand.kind === 'op_errada' ? res.fixes : res.links).push(
        `${cand.o.ref}${cand.prev ? ` (OP ${cand.prev} → ${zo.op})` : ` (OP ${zo.op})`}`
      );
    }
    for (const zo of list) {
      // 2) madre = hija → total producido
      const {children} = DatosSap.zpChildren(p, zo),
        c = DatosSap.zpCfg(p, zo);
      if (!DatosSap.zpIsSame(p, zo, children) || c.desglose === true || zo.producido <= 0) continue;
      if (!onlyOp && children.some(ch => Sesion.realPos(ch.o) > 0)) continue; // al cargar no se toca lo que ya registró la planta
      const before = children.reduce((s2, ch) => s2 + (c.alloc[ch.o.uid] || 0), 0);
      DatosSap.zpFillSame(p, zo);
      if (Math.abs(before - zo.producido) > 0.5) res.filled.push(`${zo.op}`);
    }
    return res;
  }

  /** Producción nueva de una madre desde la última actualización del GANTT y sugerencia de reparto a sus hijas
      (primero la hija que va en curso, en orden de secuencia, hasta completar lo programado; el sobrante a la última). */
  static zpNuevo(p, zo, children, c, mk) {
    const upd = p.zpUpd ? p.zpUpd[mk] : null;
    const dias = Object.entries(zo.daily)
      .filter(([d, v]) => v > 0 && (!upd || d > upd))
      .sort();
    const nuevo = dias.reduce((s2, [, v]) => s2 + v, 0);
    const asig = children.reduce((s2, ch) => s2 + (c.alloc[ch.o.uid] || 0), 0);
    const ya = upd
      ? children.reduce(
          (s2, ch) => s2 + Object.entries(ch.o.real || {}).reduce((s3, [d, v]) => s3 + (d > upd && v > 0 ? v : 0), 0),
          0
        )
      : 0;
    const disp = Math.max(0, Math.min(nuevo - ya, zo.producido - asig)); // nuevo por repartir: lo nuevo de SAP que no se ha registrado, sin pasar de lo pendiente
    const sug = {};
    if (disp > 0.5 && children.length) {
      let left = disp;
      const act = children.filter(ch => !ch.o.closed);
      const list = act.length ? act : children;
      for (const ch of list) {
        if (left <= 0) break;
        const pend = Math.max(0, (ch.o.kg || 0) - (c.alloc[ch.o.uid] || 0));
        const t = Math.min(left, pend);
        if (t > 0.5) {
          sug[ch.o.uid] = Math.round(t);
          left -= t;
        }
      }
      if (left > 0.5) {
        const last = list[list.length - 1].o.uid;
        sug[last] = Math.round((sug[last] || 0) + left);
      }
    }
    return {upd, dias, nuevo, ya, disp, sug};
  }

  /**
   * Aplica la sugerencia de zpNuevo: vincula hijas posibles sin OP si hace falta, suma lo sugerido a cada hija
   * y lo lleva al real diario.
   */
  static zpApplyNuevo(p, zo) {
    let {children, posibles} = DatosSap.zpChildren(p, zo);
    const m = Object.values(p.machines).find(mm => DatosSap.sameMach(mm, zo));
    if (!m) return 0;
    const c = DatosSap.zpCfg(p, zo);
    const n = DatosSap.zpNuevo(p, zo, children.length ? children : posibles, c, m.key);
    let tot = 0;
    if (!children.length) {
      // hijas sin OP del mismo semielaborado: se vinculan con esta OP
      for (const ch of posibles)
        if (n.sug[ch.o.uid]) {
          DatosSap.zpSetOp(ch.o, zo);
          DatosSap.zpBase(p, zo, ch.o);
        }
      children = DatosSap.zpChildren(p, zo).children;
      if (!children.length) return 0;
    }
    for (const [u, v] of Object.entries(n.sug)) {
      c.alloc[u] = (c.alloc[u] || 0) + v;
      tot += v;
    }
    if (tot > 0) {
      if (children.length > 1) c.desglose = true;
      DatosSap.zpApplyDaily(p, zo);
    }
    return tot;
  }

  /** Vista para la hoja Alimentación (órdenes SAP por máquina). */
  static zpView(p) {
    if (!p.zp) return null;
    const byMach = {},
      extra = {};
    for (const zo of p.zp.orders) {
      const mach = Object.values(p.machines).find(
        m => m.name.replace(/\s/g, '').toUpperCase() === zo.maquina.replace(/\s/g, '').toUpperCase()
      );
      const {children, wrong, posibles} = DatosSap.zpChildren(p, zo),
        c = DatosSap.zpCfg(p, zo);
      const des = children.length ? DatosSap.zpDesglose(p, zo, children) : null;
      const asignado = children.reduce((s, ch) => s + (c.alloc[ch.o.uid] || 0), 0);
      const directa = children.length ? !des : null;
      const same = DatosSap.zpIsSame(p, zo, children);
      const sc = children.length ? null : DatosSap.zpSameCands(p, zo)[0];
      const nv = mach
        ? DatosSap.zpNuevo(p, zo, children.length ? children : posibles, c, mach.key)
        : {upd: null, dias: [], nuevo: 0, disp: 0, sug: {}};
      const row = {
        same,
        nuevo: nv.nuevo,
        nuevo_ya: nv.ya || 0,
        nuevo_disp: nv.disp,
        dias_prod: Object.values(zo.daily || {}).filter(v => v > 0).length,
        nuevo_dias: nv.dias,
        upd: nv.upd,
        sug: nv.sug,
        sameCand: sc ? {uid: sc.o.uid, ref: sc.o.ref, prev: sc.prev, kind: sc.kind} : null,
        directa,
        op: zo.op,
        seq: zo.seq,
        material: zo.material,
        desc: zo.desc || p.info(zo.material).desc,
        estado: zo.estado,
        estado_txt: ZP_ESTADOS[zo.estado] || zo.estado,
        total: zo.total,
        producido: zo.producido,
        faltante: zo.faltante,
        daily: zo.daily,
        desglose: des,
        asignado,
        libre: zo.producido - asignado,
        children: children.map(ch => ({
          dias: Object.entries(ch.o.real || {})
            .filter(([d, v]) => v > 0 && p.zp.dias.includes(d))
            .sort()
            .map(([d, v]) => [d, v]),
          uid: ch.o.uid,
          maquina: ch.m.name,
          lst: ch.lst,
          pos: ch.i + 1,
          ref: ch.o.ref,
          desc: p.info(ch.o.ref).desc,
          kg: ch.o.kg,
          oc: ch.o.oc,
          cliente: ch.o.cliente,
          entrega: Sesion.isoAny(ch.o.fecha_entrega),
          asignado: c.alloc[ch.o.uid] || 0,
          real: Sesion.realPos(ch.o),
          closed: ch.o.closed || null
        })),
        posibles: posibles.map(ch => ({
          uid: ch.o.uid,
          lst: ch.lst,
          pos: ch.i + 1,
          ref: ch.o.ref,
          desc: p.info(ch.o.ref).desc,
          kg: ch.o.kg,
          oc: ch.o.oc,
          entrega: Sesion.isoAny(ch.o.fecha_entrega),
          op_sap: ch.o.op_sap,
          real: Sesion.realPos(ch.o)
        })),
        wrong: wrong.map(w => ({uid: w.o.uid, maquina: w.m.name, ref: w.o.ref, se: w.se, kg: w.o.kg})),
        candidatos: mach
          ? [...mach.active, ...mach.parked]
              .filter(
                o =>
                  String(p.info(o.ref).ref_se ?? o.ref) === String(zo.material) &&
                  DatosSap.opKey(o.op_sap) !== DatosSap.opKey(zo.op)
              )
              .map(o => ({uid: o.uid, ref: o.ref, kg: o.kg, op_sap: o.op_sap, oc: o.oc}))
          : []
      };
      if (mach) (byMach[mach.key] = byMach[mach.key] || []).push(row);
      else (extra[zo.maquina] = extra[zo.maquina] || []).push(row);
    }
    const upd = p.zpUpd || {};
    return {
      file: p.zp.file,
      modo: p.zp.modo || 'zp',
      fecha: p.zp.fecha,
      dias: [p.zp.dias[0], p.zp.dias[p.zp.dias.length - 1]],
      byMach,
      extra,
      upd
    };
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. LECTURA DE LA ZP11N2
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Nombres de las columnas de la ZP11N2 que se reconocen (variantes de SAP → campo). */
const ZP_HEAD = {
  recurso: 'recurso',
  'nombre recurso': 'maquina',
  'n de secuencia': 'seq',
  'no de secuencia': 'seq',
  material: 'material',
  'descripcion material': 'desc',
  orden: 'op',
  estado: 'estado',
  'total producido': 'producido',
  'cantidad total': 'total',
  'cantidad faltante': 'faltante'
};

/** Significado de los estados de orden de SAP (CTEC = cierre técnico, LIB. = liberada…). */
const ZP_ESTADOS = {
  CTEC: 'Cerrada técnicamente',
  'LIB.': 'Liberada',
  LIB: 'Liberada',
  ABIE: 'Abierta',
  NOTI: 'Notificada',
  PTBO: 'Petición de borrado'
};
