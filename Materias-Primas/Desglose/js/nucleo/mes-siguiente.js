/**
 * js/nucleo/mes-siguiente.js
 *
 * Clase MesSiguiente: propuesta de secuencia para el MES SIGUIENTE y creación del programa nuevo.
 *
 *   1. preparar(): arma en memoria el programa del mes siguiente a partir del actual:
 *        - arranca el día 1 del mes siguiente (FIN MES del programa actual) y termina el día 1 del otro mes;
 *        - sin órdenes: una referencia del mes anterior NO continúa en el mes nuevo, y lo que ya está aceptado en
 *          la secuencia del mes actual se da por hecho en ese mes;
 *        - MOT de cada día: el patrón de la hoja MOVIMIENTOS (columna Y de cada máquina, p. ej. domingo 8 h) menos
 *          los paros y excepciones del calendario de paros del mes nuevo, si está vinculado;
 *        - pedidos: los de PEDIDOS CLIENTES que NO quedaron cubiertos por la secuencia del mes actual (los no
 *          aceptados, los que estaban en espera y los saldos); los cubiertos del todo se quitan.
 *   2. proponer(): corre el mismo modelo de la propuesta (heurística o red + RL) sobre ese programa, con horizonte
 *      de todo el mes.
 *   3. libro(): con la propuesta aceptada escribe el Excel del mes nuevo sobre el libro actual: fecha de arranque
 *      (MOVIMIENTOS!C4 y demás fechas de cabecera), FIN MES, secuencia, MOT, GANTT sin producción real y pedidos.
 *      Las fórmulas de fechas se dejan y se actualizan sus valores guardados para que la app lo lea bien sin
 *      abrirlo antes en Excel; al abrirlo en Excel se recalcula todo.
 */
'use strict';

class MesSiguiente {
  /** Inicio y fin del mes siguiente (fechas naive). */
  static fechas(p) {
    const o = new Date(p.monthEnd);
    const e = new Date(Date.UTC(o.getUTCFullYear(), o.getUTCMonth() + 1, 1, o.getUTCHours(), o.getUTCMinutes()));
    return {origen: o, fin: e};
  }

  /** "Enero 2027". */
  static nombreMes(d) {
    const M = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    return M[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }

  /** Calendario de paros vinculado (si el navegador lo recuerda y da permiso). */
  static async leerCalendario() {
    try {
      const h = await CalendarioParos.calDb('leer');
      if (!h) return null;
      let perm = await h.queryPermission({mode: 'read'});
      if (perm !== 'granted') perm = await h.requestPermission({mode: 'read'}).catch(() => 'denied');
      if (perm !== 'granted') return null;
      return {buf: await (await h.getFile()).arrayBuffer(), name: h.name};
    } catch (e) {
      return null;
    }
  }

  /** Expresión numérica simple de una fórmula (p. ej. 60*8) → número. */
  static num(t) {
    const s = String(t || '').replace(/\s/g, '');
    if (!/^[\d.]+(\*[\d.]+)*$/.test(s)) return null;
    return s.split('*').reduce((a, x) => a * +x, 1);
  }

  /**
   * Patrón semanal del MOT de cada máquina leído de la fórmula de la columna Y de su bloque en MOVIMIENTOS:
   * IF(TEXT(X,"ddd")="dom",A,IF(TEXT(X,"ddd")="sáb",B,C)). Devuelve {clave: {f: fórmula, fila, dia: fn(fecha)}}.
   */
  static async patrones(p) {
    const xml = await p.zip.text(p.paths['MOVIMIENTOS']);
    const out = {};
    for (const [key, m] of Object.entries(p.machines)) {
      let f = null,
        fila = null;
      for (let r = m.header_row; r <= m.header_row + 72 && !f; r++) {
        const x = new RegExp(`<c r="Y${r}"[^>]*>\\s*<f[^>]*>([^<]+)</f>`).exec(xml);
        if (x) {
          f = Util.unescapeXml(x[1]);
          fila = r;
        }
      }
      let dom = 1440,
        sab = 1440,
        otro = 1440;
      const mm = f && /="dom",([^,]+),IF\(TEXT\([A-Z]+\d+,"ddd"\)="s.b",([^,]+),([^)]+)\)/.exec(f);
      if (mm) {
        dom = MesSiguiente.num(mm[1]) ?? 1440;
        sab = MesSiguiente.num(mm[2]) ?? 1440;
        otro = MesSiguiente.num(mm[3]) ?? 1440;
      }
      out[key] = {f, fila, dia: d => (d.getUTCDay() === 0 ? dom : d.getUTCDay() === 6 ? sab : otro)};
    }
    return out;
  }

  /** Programa del mes siguiente en memoria (ver arriba). cal = {buf, name} del calendario de paros o null. */
  static async preparar(p, cal) {
    const {origen, fin} = MesSiguiente.fechas(p);
    const ini = Util.isoDate(origen),
      finIso = Util.isoDate(fin);
    const pat = await MesSiguiente.patrones(p);
    let paros = {},
      exc = {},
      nParos = 0;
    if (cal) {
      const L = await CalendarioParos.leerParos(cal.buf, ini, finIso, Object.values(p.machines));
      if (!L.error) {
        paros = L.paros;
        exc = L.exc;
        nParos = Object.values(paros).reduce((a, x) => a + Object.values(x).flat().length, 0);
      }
    }
    // pedidos que ya cubre la secuencia del mes actual (solo lo aceptado: las órdenes en espera no cuentan)
    const espera = {};
    for (const [k, m] of Object.entries(p.machines)) {
      espera[k] = m.parked;
      m.parked = [];
    }
    let VIN;
    try {
      VIN = Modelo.vinculos(p, Modelo.simulate(p));
    } finally {
      for (const [k, m] of Object.entries(p.machines)) m.parked = espera[k];
    }
    const excluidos = [],
      saldos = [],
      pedidos = [];
    for (const pd of p.pedidos) {
      const cub = (VIN.porPedido[pd.uid] || []).reduce((a, v) => a + (v.kg || 0), 0);
      const necesita = Number(pd.cant_semi) || (Number(pd.cantidad) || 0) * 1.1;
      if (cub > 0 && necesita - cub <= 1) {
        excluidos.push(pd);
        continue;
      }
      const x = Modelo.clone(pd);
      if (cub > 0) {
        const resto = necesita - cub;
        x.cantidad = Math.round((resto / 1.1) * 100) / 100;
        x.cant_semi = resto;
        x.ajuste = [String(pd.ajuste || '').trim(), `Saldo de ${MesSiguiente.nombreMes(p.origin)}: ${Math.round(resto)} kg de ${Math.round(necesita)}`]
          .filter(Boolean)
          .join(' · ');
        saldos.push(x);
      }
      pedidos.push(x);
    }
    const pj = Object.assign(Object.create(Object.getPrototypeOf(p)), p);
    const dias = Math.round((+Util.dayStart(fin) - +Util.dayStart(origen)) / DAY);
    pj.origin = origen;
    pj.monthEnd = fin;
    pj.machines = {};
    for (const [key, m] of Object.entries(p.machines)) {
      const calendar = [];
      for (let d = 0; d < dias; d++) {
        const dia = Util.addDays(Util.dayStart(origen), d),
          k = Util.isoDate(dia);
        const e = (exc[key] || {})[k];
        const base = e ? e.base : pat[key].dia(dia);
        const quita = ((paros[key] || {})[k] || []).reduce((a, x) => a + x.min, 0);
        calendar.push([dia, Math.max(0, base - quita), m.header_row + d, null]);
      }
      pj.machines[key] = {...m, active: [], parked: [], paro_dias: 0, paro_cuenta: true, calendar};
    }
    pj.pedidos = pedidos;
    pj.feed = {};
    pj.vinc = {};
    pj.zp = null;
    pj.calParos = null;
    pj.xlPlan = {};
    pj.esperada = [];
    pj._sig = {de: p, origen, fin, mes: MesSiguiente.nombreMes(origen), excluidos, saldos, nParos, cal, pat};
    return pj;
  }

  /** Propuesta del mes completo sobre el programa preparado. */
  static proponer(pj, modelo) {
    const corte = Util.isoDate(Util.addDays(pj.origin, -1));
    if (modelo === 'rl' && ModeloRL.politica()) return ModeloRL.proponer(pj, corte, 'mes', ModeloRL.politica());
    return ModeloSecuencia.proponer(pj, corte, 'mes');
  }

  /** Pasa a la secuencia del programa nuevo las órdenes de la propuesta que caben en el mes. */
  static aplicar(pj, prop) {
    const porOC = {};
    for (const pd of pj.pedidos) porOC[ModeloSecuencia.ocKey(pd.oc) + '|' + (pd.posicion ?? 10)] = pd;
    const byName = Object.fromEntries(Object.entries(pj.machines).map(([k, m]) => [m.name, k]));
    let n = 0;
    for (const [name, M] of Object.entries(prop.maquinas || {})) {
      const key = byName[name];
      if (!key) continue;
      const m = pj.machines[key];
      m.active = [];
      for (const r of M.secuencia || []) {
        if (r.tipo === 'paro' || r.dentro === false || !r.kg) continue;
        const pd = porOC[String(r.id || '').split(' ')[0].replace(/-(\d+)$/, '|$1')] || null;
        m.active.push({
          uid: Modelo.uid(),
          ref: /^\d+$/.test(String(r.pt)) ? +r.pt : r.pt,
          kg: r.kg,
          fecha_pedido: (pd && Modelo.asDate(pd.fecha_pedido)) || null,
          fecha_entrega: r.entrega ? new Date(r.entrega + 'T00:00:00Z') : null,
          cliente: r.cliente || null,
          oc: pd ? pd.oc : r.oc || null,
          nota: '',
          op_sap: null,
          real: {},
          orig_machine: key,
          orig_row: null
        });
        n++;
      }
      if (m.active.length > m.last_row - m.first_row + 1 - (m.paro_row !== null ? 1 : 0))
        throw new Error(`${name}: ${m.active.length} órdenes y no hay filas suficientes en MOVIMIENTOS`);
    }
    return n;
  }

  /** Reemplaza (o agrega) el valor guardado <v> de celdas con fórmula, sin tocar la fórmula. */
  static valores(xml, vals) {
    if (!vals.size) return xml;
    return xml.replace(/<c r="([A-Z]+\d+)"([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g, (all, ref, attrs, _x, body) => {
      if (!vals.has(ref)) return all;
      const v = vals.get(ref);
      body = body || '';
      if (!body.includes('<f')) return all; // celdas sin fórmula se escriben con patchSheet
      const a = attrs.replace(/\st="[^"]*"/, '');
      const b = /<v>[\s\S]*?<\/v>/.test(body) ? body.replace(/<v>[\s\S]*?<\/v>/, `<v>${v}</v>`) : body + `<v>${v}</v>`;
      return `<c r="${ref}"${a}>${b}</c>`;
    });
  }

  /** Fórmula (texto) de una celda, si es maestra o normal. */
  static formula(xml, ref) {
    const x = new RegExp(`<c r="${ref}"[^>]*>\\s*<f[^>]*>([^<]+)</f>`).exec(xml);
    return x ? Util.unescapeXml(x[1]) : null;
  }

  /** Arma el .xlsm del mes nuevo. Devuelve {parts, name}. */
  static async libro(pj) {
    const S = pj._sig,
      p = S.de,
      z = pj.zip,
      P = pj.paths;
    const off = Math.round((+Util.dayStart(S.origen) - +Util.dayStart(p.origin)) / DAY); // días que se corre todo
    const s0 = Util.toSerial(Util.dayStart(p.origin)) - 2,
      s1 = Util.toSerial(Util.dayStart(p.monthEnd)) + 45;
    const esFecha = v => typeof v === 'number' && v >= s0 && v <= s1;
    const changes = await ExcelArchivos.computeChanges(pj);
    const cached = {MOVIMIENTOS: new Map(), SECUENCIA: new Map(), GANTT: new Map()};
    // el MOT del mes nuevo se escribe aquí abajo (fórmulas del patrón + valores guardados), no como cambios del mes
    // anterior: se quitan los cambios de calendario que salen de comparar con el programa actual
    if (changes.MOVIMIENTOS) for (const k of [...changes.MOVIMIENTOS.keys()]) if (k[0] === 'Y') changes.MOVIMIENTOS.delete(k);
    delete changes.SECUENCIA;
    for (const k of Object.keys(cached)) if (!changes[k]) changes[k] = new Map();

    // MOVIMIENTOS: fechas de cabecera (C), FIN MES, MOT (Y) y fechas del calendario (X)
    const movXml = await z.text(P['MOVIMIENTOS']);
    const mv = ExcelXml.readCells(movXml, new Set(['B', 'C', 'X', 'Y']), pj.sst);
    let finRow = null;
    for (const [k, v] of mv) {
      const [col, row] = k.split(':');
      if (col === 'B' && typeof v[0] === 'string' && v[0].trim().toUpperCase() === 'FIN MES') finRow = +row;
    }
    for (const [k, v] of mv) {
      const [col, row] = k.split(':');
      if (col === 'C' && !v[1] && esFecha(v[0])) changes.MOVIMIENTOS.set(k, +row === finRow ? Util.toSerial(S.fin) : v[0] + off);
      if (col === 'X' && v[1] && esFecha(v[0])) cached.MOVIMIENTOS.set('X' + row, v[0] + off);
    }
    if (finRow) changes.MOVIMIENTOS.set('C:' + finRow, Util.toSerial(S.fin));
    // paro de arranque en cero (días en O y en G): el mes nuevo arranca con la máquina libre
    for (const m of Object.values(pj.machines))
      if (m.paro_row !== null) {
        changes.MOVIMIENTOS.set('O:' + m.paro_row, 0);
        changes.MOVIMIENTOS.set('G:' + m.paro_row, 0);
      }
    for (const [key, m] of Object.entries(pj.machines)) {
      const pt = S.pat[key];
      for (let r = m.header_row; r <= m.header_row + 72; r++) {
        const x = mv.get('X:' + r);
        if (!x || !esFecha(x[0])) continue;
        const dia = Util.fromSerial(Math.floor(x[0] + off));
        const base = pt.dia(dia);
        const y = mv.get('Y:' + r);
        if (y && !y[1]) {
          // valor digitado a mano en el mes anterior (paro): vuelve la fórmula del patrón semanal
          if (pt.f) changes.MOVIMIENTOS.set('Y:' + r, ['f', ExcelXml.translateFormula(pt.f, 'Y' + pt.fila, 'Y' + r)]);
          else changes.MOVIMIENTOS.set('Y:' + r, base);
        }
        cached.MOVIMIENTOS.set('Y' + r, base);
      }
    }

    // SECUENCIA: fechas (B) y minutos disponibles (D) de cada máquina
    if (P['SECUENCIA']) {
      const sxml = await z.text(P['SECUENCIA']);
      const sc = ExcelXml.readCells(sxml, new Set(['B', 'D']), pj.sst);
      for (const [k, v] of sc) {
        const [col, row] = k.split(':');
        if (col === 'B' && v[1] && esFecha(v[0])) cached.SECUENCIA.set('B' + row, v[0] + off);
      }
      const B = new Map();
      for (const [k, v] of sc) if (k[0] === 'B') B.set(+k.slice(2), v[0]);
      for (const [key, m] of Object.entries(pj.machines)) {
        let start = null;
        for (const [r, v] of [...B.entries()].sort((a, b) => a[0] - b[0]))
          if (typeof v === 'string' && v.trim() === m.name && String(B.get(r + 1) || '').trim().toUpperCase() === 'DIA MES') {
            start = r + 2;
            break;
          }
        if (start === null) continue;
        let fD = null,
          fRow = null;
        for (let r = start; r < start + 80 && !fD; r++) {
          fD = MesSiguiente.formula(sxml, 'D' + r);
          if (fD) fRow = r;
        }
        for (let r = start; Modelo.isNum(B.get(r)) && r < start + 80; r++) {
          const dia = Util.fromSerial(Math.floor(B.get(r) + off));
          const enMes = +dia >= +Util.dayStart(S.origen) && +dia < +Util.dayStart(S.fin);
          const base = enMes ? S.pat[key].dia(dia) : 1440;
          const d = sc.get('D:' + r);
          if (d && !d[1] && fD) changes.SECUENCIA.set('D:' + r, ['f', ExcelXml.translateFormula(fD, 'D' + fRow, 'D' + r)]);
          cached.SECUENCIA.set('D' + r, base > 0 ? base : 0.00001);
        }
      }
    }

    // GANTT: fechas de las cabeceras de días (la producción real y las OP ya quedan vacías)
    if (P['GANTT']) {
      const gxml = await z.text(P['GANTT']);
      const cols = [];
      for (let i = Util.colIdx('AB'); i <= Util.colIdx('CU'); i++) cols.push(Util.colLetter(i));
      const filas = new Set(Object.values(pj.gantt).map(g => g.hdr + 1));
      const gc = ExcelXml.readCells(gxml, new Set(cols), pj.sst);
      for (const [k, v] of gc) {
        const [col, row] = k.split(':');
        if (filas.has(+row) && v[1] && esFecha(v[0])) cached.GANTT.set(col + row, v[0] + off);
      }
      // producción real del mes anterior escrita como fórmula (p. ej. =7039-5600): se borra; las fórmulas que
      // leen otras hojas se dejan, con su valor guardado en 0 hasta que Excel las recalcule
      const realRows = new Set();
      for (const g of Object.values(pj.gantt)) for (const gr of Object.values(g.rows)) realRows.add(gr + 1);
      for (const [k, v] of gc) {
        const [col, row] = k.split(':');
        if (!realRows.has(+row) || !v[1] || !Modelo.isNum(v[0]) || !v[0]) continue;
        const f = MesSiguiente.formula(gxml, col + row);
        if (f !== null && /^[\d.,+\-*\/()\s]+$/.test(f)) changes.GANTT.set(k, null);
        else cached.GANTT.set(col + row, 0);
      }
    }

    const patched = {};
    for (const [sheet, ch] of Object.entries(changes)) {
      if (!P[sheet]) continue;
      let [x] = ch.size ? ExcelXml.patchSheet(await z.text(P[sheet]), ch) : [await z.text(P[sheet])];
      if (cached[sheet]) x = MesSiguiente.valores(x, cached[sheet]);
      patched[P[sheet]] = x;
    }
    let wb = await z.text('xl/workbook.xml');
    wb = /<calcPr\b[^>]*fullCalcOnLoad=/.test(wb)
      ? wb.replace(/fullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"')
      : wb.replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"');
    patched['xl/workbook.xml'] = wb;
    const drop = new Set();
    if (z.has('xl/calcChain.xml')) {
      drop.add('xl/calcChain.xml');
      patched['xl/_rels/workbook.xml.rels'] = (await z.text('xl/_rels/workbook.xml.rels')).replace(/<Relationship [^>]*calcChain[^>]*\/>/g, '');
      patched['[Content_Types].xml'] = (await z.text('[Content_Types].xml')).replace(/<Override [^>]*calcChain[^>]*\/>/g, '');
    }
    const parts = await z.rebuild(patched, drop);
    const ext = (/\.[^.]+$/.exec(p.sourceName) || ['.xlsm'])[0];
    return {parts, name: `Programa de producción MP - ${S.mes}${ext}`};
  }
}

/** Propuesta del mes siguiente que se está revisando ({pj, prop}) o null. */
MesSiguiente.actual = null;

/** Aviso superior de la propuesta del mes siguiente, con el botón para crear el programa. */
MesSiguiente.bannerHtml = SIG => {
  const S = SIG.pj._sig,
    R = SIG.prop.resumen || {},
    E = Interfaz.esc;
  const lista = (L, f) => L.slice(0, 6).map(f).join(', ') + (L.length > 6 ? ` y ${L.length - 6} más` : '');
  return `<div class="block sigban"><div class="blockhead"><h3>Propuesta para el programa nuevo de ${E(S.mes)}</h3><span class="grow"></span>
    <button id="sigVolver">Volver al mes actual</button> <button id="sigCrear" class="primary">Crear programa de ${E(S.mes)} con esta propuesta</button></div>
    <div class="sigtxt small">
      <p>Arranca el <b>${Interfaz.fmtD(Util.isoMin(S.origen))}</b> y va hasta el <b>${Interfaz.fmtD(Util.isoMin(S.fin))}</b>, con la máquina libre: ninguna referencia de ${E(MesSiguiente.nombreMes(S.de.origin))} continúa en el mes nuevo.</p>
      <p>Pedidos: entran los que no quedaron aceptados en la secuencia de ${E(MesSiguiente.nombreMes(S.de.origin))} (en espera, sin programar o con saldo). Lo aceptado se da por hecho en ese mes${S.excluidos.length ? `: se dejan por fuera <b>${S.excluidos.length}</b> pedidos (${E(lista(S.excluidos, x => ModeloSecuencia.ocKey(x.oc) || x.material))})` : ''}.${S.saldos.length ? ` Con saldo pendiente: <b>${S.saldos.length}</b>.` : ''}</p>
      <p>MOT: patrón de cada máquina en MOVIMIENTOS${S.cal ? ` menos <b>${S.nParos}</b> paros del calendario <b>${E(S.cal.name)}</b>` : ' (no hay calendario de paros vinculado: aplíquelo en la pestaña MOT del programa nuevo y vuelva a generar la propuesta)'}.</p>
      <p>Entran <b>${R.nuevas || 0}</b> pedidos · no caben <b>${(SIG.prop.pendientes || []).length}</b>. Al crear el programa se arma el Excel de ${E(S.mes)} con esta secuencia y se abre aquí; el programa de ${E(MesSiguiente.nombreMes(S.de.origin))} queda igual.</p>
    </div></div>`;
};

/** Botones del aviso. */
MesSiguiente.bindBanner = () => {
  Interfaz.$('#sigVolver').onclick = () => {
    MesSiguiente.actual = null;
    V.prop.sig = false;
    Interfaz.render();
  };
  Interfaz.$('#sigCrear').onclick = async () => {
    const SIG = MesSiguiente.actual;
    if (!SIG) return;
    const S = SIG.pj._sig;
    if (!confirm(`Se crea el programa de ${S.mes} con la propuesta y se abre en la app. El programa actual no cambia. ¿Continuar?`)) return;
    Interfaz.busy(`Creando el programa de ${S.mes}…`);
    let libro;
    try {
      const n = MesSiguiente.aplicar(SIG.pj, SIG.prop);
      libro = await MesSiguiente.libro(SIG.pj);
      libro.n = n;
    } catch (e) {
      Interfaz.busy(null);
      return Interfaz.toast('No se pudo crear el programa: ' + e.message, true);
    }
    Interfaz.busy(null);
    MesSiguiente.actual = null;
    V.prop.sig = false;
    const buf = await new Blob(libro.parts).arrayBuffer();
    MesSiguiente.ultimo = {parts: libro.parts, name: libro.name};
    await Archivo.openFreshBuf(buf, libro.name);
    if (S.cal) await CalendarioParos.calAplicar(S.cal.buf, S.cal.name);
    Interfaz.toast(`Programa de ${S.mes} creado con ${libro.n} órdenes. Descárguelo con “Descargar Excel” o guárdelo en SharePoint.`);
  };
};
