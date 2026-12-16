/**
 * @modulo motor/importar-pedidos.js
 *
 * Importación de pedidos de clientes (PedBook).
 *
 * Define: HEADERS, hkey, PedBook
 * Usa:    interfaz/utilidades.js, motor/constantes-del-modelo.js, motor/fechas-y-utilidades.js,
 *         motor/xml-hojas-excel.js, motor/zip.js
 */
'use strict';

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

/** Encabezado normalizado (sin tildes, minúsculas, espacios simples). */
const hkey = s =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Libro de pedidos de clientes abierto para importar (cualquier hoja). */
class PedBook {
  /** Abre el archivo de pedidos. */
  static async open(buf) {
    const b = new PedBook();
    b.zip = new Zip(buf);
    b.paths = await sheetPaths(b.zip);
    b.sst = await sharedStrings(b.zip);
    return b;
  }

  /** Hojas visibles del archivo. */
  sheets() {
    return this.paths.__visible;
  }

  /** Lee una hoja: busca el encabezado y devuelve las filas como pedidos. */
  async read(sheet) {
    const cols = new Set();
    for (let i = 1; i <= 30; i++) cols.add(colLetter(i));
    const cells = readCells(await this.zip.text(this.paths[sheet]), cols, this.sst);
    let maxRow = 0;
    for (const k of cells.keys()) maxRow = Math.max(maxRow, +k.split(':')[1]);
    let hdr = null;
    const map = {};
    for (let r = 1; r <= Math.min(10, maxRow) && hdr === null; r++) {
      const keys = [...cols].map(c => [c, hkey(cv(cells, c, r))]);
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
      for (const [c, k] of Object.entries(map)) pd[k] = cv(cells, c, r);
      if (pd.oc === null || pd.oc === '' || pd.material === null || pd.material === '' || pd.oc === undefined) continue;
      if (typeof pd.oc === 'string' && pd.oc.includes('/')) {
        const [a, b] = pd.oc.split('/');
        pd.oc = /^\d+$/.test(a.trim()) ? +a.trim() : a.trim();
        if (!pd.posicion && /^\d+$/.test(b.trim())) pd.posicion = +b.trim();
      }
      for (const d of ['fecha_doc', 'entrega', 'fecha_pedido']) pd[d] = isNum(pd[d]) ? fromSerial(pd[d]) : null;
      if (!pd.fecha_pedido) pd.fecha_pedido = pd.fecha_doc;
      if (pd.entrega && pd.fecha_doc && !isNum(pd.dias)) pd.dias = Math.round((pd.entrega - pd.fecha_doc) / DAY);
      pd.cantidad = isNum(pd.cantidad) ? pd.cantidad : 0;
      pd.um = pd.um || 'KG';
      pd.ajuste = String(pd.ajuste ?? '');
      out.push(pd);
    }
    return out;
  }
}
