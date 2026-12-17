/**
 * js/excel/copia-e-importacion.js
 *
 * Clase ExcelArchivos: copia exacta del Excel con los cambios e importación de pedidos.
 */
'use strict';

class ExcelArchivos {
  /** ¿Dos valores de celda son iguales? (fechas como serial, números con tolerancia). */
  static same(a, b) {
    if (a instanceof Date) a = Util.toSerial(a);
    if (b instanceof Date) b = Util.toSerial(b);
    const empty = x => x === null || x === undefined || x === '';
    if (empty(a) && empty(b)) return true;
    if (Modelo.isNum(a) && Modelo.isNum(b)) return Math.abs(a - b) < 1e-7;
    return String(a ?? '').trim() === String(b ?? '').trim();
  }

  /** Celdas de MOVIMIENTOS como deben quedar (secuencia, kg, fechas, cliente, OC por fila de cada bloque). */
  static targetLayout(p, placements) {
    const cells = new Map();
    for (const m of Object.values(p.machines)) {
      const rows = [];
      for (let r = m.first_row; r <= m.last_row; r++) if (r !== m.paro_row) rows.push(r);
      if (m.paro_row !== null) cells.set('O:' + m.paro_row, m.paro_dias < 0 ? 0.003 : m.paro_dias);
      const nA = m.active.length,
        nP = m.parked.length;
      if (nA + nP > rows.length)
        throw new Error(`${m.name}: ${nA + nP} órdenes y solo hay ${rows.length} filas en MOVIMIENTOS`);
      const placed = {};
      m.active.forEach((o, i) => (placed[rows[i]] = o));
      if (nP) {
        if (nA + 1 + nP > rows.length)
          throw new Error(`${m.name}: no hay espacio para dejar una fila vacía antes de las órdenes en espera`);
        let idx = nA + 1;
        m.parked.forEach((o, j) => {
          const lastAllowed = rows.length - (nP - j);
          const want = o.orig_machine === m.key && rows.includes(o.orig_row) ? rows.indexOf(o.orig_row) : idx;
          const pos = Math.min(Math.max(want, idx), lastAllowed);
          placed[rows[pos]] = o;
          idx = pos + 1;
        });
      }
      placements[m.key] = placed;
      for (const r of rows) {
        const o = placed[r];
        if (!o) {
          for (const col of 'FGKLMN') cells.set(col + ':' + r, null);
          continue;
        }
        cells.set('F:' + r, o.ref);
        cells.set('G:' + r, o.kg);
        cells.set('K:' + r, o.fecha_pedido);
        cells.set('L:' + r, o.fecha_entrega);
        cells.set('M:' + r, o.cliente);
        cells.set('N:' + r, o.oc);
      }
    }
    return cells;
  }

  /** Cambios de calendario: minutos disponibles en MOVIMIENTOS y en SECUENCIA. */
  static calendarChanges(p) {
    const mov = new Map(),
      sec = new Map();
    for (const [key, m] of Object.entries(p.machines)) {
      const before = new Map(p.original.m[key][2].map(c => [Util.isoDate(new Date(c[0])), c[1]]));
      for (const [f, mins, movRow, ov] of m.calendar) {
        const b = before.get(Util.isoDate(f));
        if (b === undefined || Math.abs(b - mins) < 1e-9) continue;
        if (ov) sec.set('D:' + ov.slice(1), mins > 0 ? mins : 0);
        else if (movRow) mov.set('Y:' + movRow, mins);
      }
    }
    return [mov, sec];
  }

  /** Celdas del GANTT como deben quedar (OP y real por día de cada orden). */
  static ganttTarget(p, placements) {
    const cells = new Map();
    for (const [key, g] of Object.entries(p.gantt)) {
      const m = p.machines[key],
        placed = placements[key] || {};
      for (let r = m.first_row; r <= m.last_row; r++) {
        if (r === m.paro_row) continue;
        const gr = g.rows[r - m.header_row];
        if (!gr) continue;
        const o = placed[r];
        cells.set('H:' + gr, o ? o.op_sap : null);
        for (const [d, col] of Object.entries(g.days)) {
          const v = o ? o.real[d] : null;
          cells.set(col + ':' + (gr + 1), v || null);
        }
      }
    }
    return cells;
  }

  /** Celdas de PEDIDOS CLIENTES como deben quedar. */
  static pedidosTarget(p) {
    const cells = new Map();
    const origRows = new Set(p.original.ped.map(x => x.row).filter(Boolean));
    const used = new Set(p.pedidos.map(x => x.row).filter(Boolean));
    let nxt = Math.max(1, ...origRows, ...used) + 1;
    for (const pd of p.pedidos) {
      if (!pd.row) {
        while (used.has(nxt)) nxt++;
        if (nxt > p.pedLimit)
          throw new Error('No hay más filas libres en PEDIDOS CLIENTES (antes del bloque Necesidad/IOP3)');
        pd.row = nxt;
        used.add(nxt);
      }
      const r = pd.row;
      PED_LETTERS.forEach((c, i) => {
        if (!'NOPQ'.includes(c)) cells.set(c + ':' + r, pd[PED_COLS[i]]);
      });
      cells.set('N:' + r, ['f', `+VLOOKUP(E${r},DATOS!Q:S,3,0)`]);
      cells.set('O:' + r, ['f', `+VLOOKUP(E${r},DATOS!W:Y,2,0)`]);
      cells.set('P:' + r, ['f', `+VLOOKUP(E${r},DATOS!W:Y,3,0)`]);
      cells.set('Q:' + r, ['f', `+(I${r}*10%)+I${r}`]);
    }
    for (const r of origRows) if (!used.has(r)) for (const c of PED_LETTERS) cells.set(c + ':' + r, '__clear__');
    return cells;
  }

  /** Solo las celdas cuyo valor cambió respecto al archivo original. */
  static diffCells(target, current) {
    const out = new Map();
    for (const [k, v] of target) {
      const [cur, hasF] = current.get(k) || [null, false];
      if (Array.isArray(v)) {
        if (!hasF) out.set(k, v);
        continue;
      }
      if ((v === null || v === undefined || v === '') && hasF) continue;
      if (
        ExcelArchivos.same(v, cur) ||
        ([null, undefined, '', 0].includes(v) && [null, undefined, '', 0].includes(cur))
      )
        continue;
      out.set(k, v);
    }
    return out;
  }

  /** Columnas que aparecen en un mapa de celdas. */
  static colsOf(m) {
    return new Set([...m.keys()].map(k => k.split(':')[0]));
  }

  /** Calcula todas las celdas a escribir en cada hoja comparando el estado actual con el original. */
  static async computeChanges(p) {
    const z = p.zip,
      P = p.paths,
      sst = p.sst,
      out = {},
      placements = {};
    const movXml = await z.text(P['MOVIMIENTOS']);
    const mov = ExcelArchivos.diffCells(
      ExcelArchivos.targetLayout(p, placements),
      ExcelXml.readCells(movXml, new Set(['F', 'G', 'K', 'L', 'M', 'N', 'O', 'Y']), sst)
    );
    const [calMov, calSec] = ExcelArchivos.calendarChanges(p);
    for (const [k, v] of calMov) mov.set(k, v);
    out['MOVIMIENTOS'] = mov;
    out['SECUENCIA'] = calSec;
    if (Object.keys(p.gantt).length && P['GANTT']) {
      const gt = ExcelArchivos.ganttTarget(p, placements);
      out['GANTT'] = ExcelArchivos.diffCells(
        gt,
        ExcelXml.readCells(await z.text(P['GANTT']), ExcelArchivos.colsOf(gt), sst)
      );
    }
    if (P['PEDIDOS CLIENTES']) {
      const pt = ExcelArchivos.pedidosTarget(p);
      const cur = ExcelXml.readCells(await z.text(P['PEDIDOS CLIENTES']), new Set(PED_LETTERS), sst);
      const clear = [...pt.entries()].filter(([, v]) => v === '__clear__').map(([k]) => k);
      for (const k of clear) pt.delete(k);
      const d = ExcelArchivos.diffCells(pt, cur);
      for (const k of clear) {
        const x = cur.get(k);
        if (x && (x[1] || (x[0] !== null && x[0] !== ''))) d.set(k, null);
      }
      out['PEDIDOS CLIENTES'] = d;
    }
    for (const k of Object.keys(out)) if (!out[k].size) delete out[k];
    return out;
  }

  /**
   * Arma el .xlsm de salida: escribe las celdas cambiadas en el XML de cada hoja, activa "recalcular al abrir"
   * y quita la cadena de cálculo (calcChain) si hizo falta, para que Excel recalcule todas las fórmulas.
   */
  static async exportParts(p) {
    const z = p.zip,
      changes = await ExcelArchivos.computeChanges(p),
      patched = {};
    let removed = false;
    for (const [sheet, ch] of Object.entries(changes)) {
      const [x, r] = ExcelXml.patchSheet(await z.text(p.paths[sheet]), ch);
      patched[p.paths[sheet]] = x;
      removed = removed || r;
    }
    let wb = await z.text('xl/workbook.xml');
    wb = /<calcPr\b[^>]*fullCalcOnLoad=/.test(wb)
      ? wb.replace(/fullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"')
      : wb.replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"');
    patched['xl/workbook.xml'] = wb;
    const drop = new Set();
    if (removed && z.has('xl/calcChain.xml')) {
      drop.add('xl/calcChain.xml');
      patched['xl/_rels/workbook.xml.rels'] = (await z.text('xl/_rels/workbook.xml.rels')).replace(
        /<Relationship [^>]*calcChain[^>]*\/>/g,
        ''
      );
      patched['[Content_Types].xml'] = (await z.text('[Content_Types].xml')).replace(
        /<Override [^>]*calcChain[^>]*\/>/g,
        ''
      );
    }
    const parts = await z.rebuild(patched, drop);
    const info = {total_celdas: 0};
    for (const [k, v] of Object.entries(changes)) {
      info['celdas_' + k.toLowerCase().replace(/ /g, '_')] = v.size;
      info.total_celdas += v.size;
    }
    return {parts, info};
  }

  /** Encabezado normalizado (sin tildes, minúsculas, espacios simples). */
  static hkey(s) {
    return String(s ?? '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }
}

/** Encabezados del archivo de pedidos que se reconocen → campo. */
const HEADERS = {
  centro: 'centro',
  'documento compras': 'oc',
  posicion: 'posicion',
  material: 'material',
  'texto breve': 'texto',
  'fecha documento': 'fecha_doc',
  'fecha de entrega': 'entrega',
  'fecha entrega': 'entrega',
  'cantidad de pedido': 'cantidad',
  cantidad: 'cantidad',
  um: 'um',
  dias: 'dias',
  'pedido venta': 'pedido_venta',
  'pedido impresion': 'orden_imp',
  'orden impresion': 'orden_imp',
  comentarios: 'ajuste',
  ajustes: 'ajuste',
  'fecha pedido': 'fecha_pedido'
};

/** Libro de pedidos de clientes abierto para importar (cualquier hoja). */
class PedBook {
  /** Abre el archivo de pedidos. */
  static async open(buf) {
    const b = new PedBook();
    b.zip = new Zip(buf);
    b.paths = await ExcelXml.sheetPaths(b.zip);
    b.sst = await ExcelXml.sharedStrings(b.zip);
    return b;
  }

  /** Hojas visibles del archivo. */
  sheets() {
    return this.paths.__visible;
  }

  /** Lee una hoja: busca el encabezado y devuelve las filas como pedidos. */
  async read(sheet) {
    const cols = new Set();
    for (let i = 1; i <= 30; i++) cols.add(Util.colLetter(i));
    const cells = ExcelXml.readCells(await this.zip.text(this.paths[sheet]), cols, this.sst);
    let maxRow = 0;
    for (const k of cells.keys()) maxRow = Math.max(maxRow, +k.split(':')[1]);
    let hdr = null;
    const map = {};
    for (let r = 1; r <= Math.min(10, maxRow) && hdr === null; r++) {
      const keys = [...cols].map(c => [c, ExcelArchivos.hkey(ExcelXml.cv(cells, c, r))]);
      if (keys.some(([, k]) => k === 'documento compras') && keys.some(([, k]) => k === 'material')) {
        hdr = r;
        for (const [c, k] of keys) if (HEADERS[k] && !Object.values(map).includes(HEADERS[k])) map[c] = HEADERS[k];
      }
    }
    if (hdr === null)
      throw new Error(`La hoja «${sheet}» no tiene encabezados de pedidos (Documento compras, Material…)`);
    const out = [];
    for (let r = hdr + 1; r <= maxRow; r++) {
      const pd = {};
      for (const [c, k] of Object.entries(map)) pd[k] = ExcelXml.cv(cells, c, r);
      if (pd.oc === null || pd.oc === '' || pd.material === null || pd.material === '' || pd.oc === undefined) continue;
      if (typeof pd.oc === 'string' && pd.oc.includes('/')) {
        const [a, b] = pd.oc.split('/');
        pd.oc = /^\d+$/.test(a.trim()) ? +a.trim() : a.trim();
        if (!pd.posicion && /^\d+$/.test(b.trim())) pd.posicion = +b.trim();
      }
      for (const d of ['fecha_doc', 'entrega', 'fecha_pedido'])
        pd[d] = Modelo.isNum(pd[d]) ? Util.fromSerial(pd[d]) : null;
      if (!pd.fecha_pedido) pd.fecha_pedido = pd.fecha_doc;
      if (pd.entrega && pd.fecha_doc && !Modelo.isNum(pd.dias)) pd.dias = Math.round((pd.entrega - pd.fecha_doc) / DAY);
      pd.cantidad = Modelo.isNum(pd.cantidad) ? pd.cantidad : 0;
      pd.um = pd.um || 'KG';
      pd.ajuste = String(pd.ajuste ?? '');
      out.push(pd);
    }
    return out;
  }
}
