/**
 * @modulo motor/copia-exacta-excel.js
 *
 * Exportación: copia exacta del Excel original con los cambios escritos en sus celdas.
 *
 * Define: same, targetLayout, calendarChanges, ganttTarget, pedidosTarget, diffCells, colsOf, computeChanges,
 *         exportParts
 * Usa:    interfaz/popover-programar.js, interfaz/utilidades.js, motor/constantes-del-modelo.js,
 *         motor/fechas-y-utilidades.js, motor/xml-hojas-excel.js
 */
'use strict';

/** ¿Dos valores de celda son iguales? (fechas como serial, números con tolerancia). */
function same(a, b) {
  if (a instanceof Date) a = toSerial(a);
  if (b instanceof Date) b = toSerial(b);
  const empty = x => x === null || x === undefined || x === '';
  if (empty(a) && empty(b)) return true;
  if (isNum(a) && isNum(b)) return Math.abs(a - b) < 1e-7;
  return String(a ?? '').trim() === String(b ?? '').trim();
}

/** Celdas de MOVIMIENTOS como deben quedar (secuencia, kg, fechas, cliente, OC por fila de cada bloque). */
function targetLayout(p, placements) {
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
function calendarChanges(p) {
  const mov = new Map(),
    sec = new Map();
  for (const [key, m] of Object.entries(p.machines)) {
    const before = new Map(p.original.m[key][2].map(c => [isoDate(new Date(c[0])), c[1]]));
    for (const [f, mins, movRow, ov] of m.calendar) {
      const b = before.get(isoDate(f));
      if (b === undefined || Math.abs(b - mins) < 1e-9) continue;
      if (ov) sec.set('D:' + ov.slice(1), mins > 0 ? mins : 0);
      else if (movRow) mov.set('Y:' + movRow, mins);
    }
  }
  return [mov, sec];
}

/** Celdas del GANTT como deben quedar (OP y real por día de cada orden). */
function ganttTarget(p, placements) {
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
function pedidosTarget(p) {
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
function diffCells(target, current) {
  const out = new Map();
  for (const [k, v] of target) {
    const [cur, hasF] = current.get(k) || [null, false];
    if (Array.isArray(v)) {
      if (!hasF) out.set(k, v);
      continue;
    }
    if ((v === null || v === undefined || v === '') && hasF) continue;
    if (same(v, cur) || ([null, undefined, '', 0].includes(v) && [null, undefined, '', 0].includes(cur))) continue;
    out.set(k, v);
  }
  return out;
}

/** Columnas que aparecen en un mapa de celdas. */
const colsOf = m => new Set([...m.keys()].map(k => k.split(':')[0]));

/** Calcula todas las celdas a escribir en cada hoja comparando el estado actual con el original. */
async function computeChanges(p) {
  const z = p.zip,
    P = p.paths,
    sst = p.sst,
    out = {},
    placements = {};
  const movXml = await z.text(P['MOVIMIENTOS']);
  const mov = diffCells(
    targetLayout(p, placements),
    readCells(movXml, new Set(['F', 'G', 'K', 'L', 'M', 'N', 'O', 'Y']), sst)
  );
  const [calMov, calSec] = calendarChanges(p);
  for (const [k, v] of calMov) mov.set(k, v);
  out['MOVIMIENTOS'] = mov;
  out['SECUENCIA'] = calSec;
  if (Object.keys(p.gantt).length && P['GANTT']) {
    const gt = ganttTarget(p, placements);
    out['GANTT'] = diffCells(gt, readCells(await z.text(P['GANTT']), colsOf(gt), sst));
  }
  if (P['PEDIDOS CLIENTES']) {
    const pt = pedidosTarget(p);
    const cur = readCells(await z.text(P['PEDIDOS CLIENTES']), new Set(PED_LETTERS), sst);
    const clear = [...pt.entries()].filter(([, v]) => v === '__clear__').map(([k]) => k);
    for (const k of clear) pt.delete(k);
    const d = diffCells(pt, cur);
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
async function exportParts(p) {
  const z = p.zip,
    changes = await computeChanges(p),
    patched = {};
  let removed = false;
  for (const [sheet, ch] of Object.entries(changes)) {
    const [x, r] = patchSheet(await z.text(p.paths[sheet]), ch);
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
