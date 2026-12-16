/**
 * @modulo motor/sesion.js
 *
 * Clase Session: operaciones, deshacer/rehacer, escenarios, alimentación del programa y el estado que dibuja
 * la interfaz.
 *
 * Define: parseDate, parseNum, parseCode, isoAny, realPos, todayNaive, store, zpSameTxt, xlsxFromRows,
 *         Session
 * Usa:    indicadores/ajustes-compartidos.js, interfaz/api-y-mensajes.js, interfaz/utilidades.js,
 *         motor/constantes-del-modelo.js, motor/copia-exacta-excel.js, motor/fechas-y-utilidades.js,
 *         motor/guardado-automatico.js, motor/modelo-plan.js, motor/simulacion-secuencia.js,
 *         motor/validaciones.js, motor/xml-hojas-excel.js, motor/zip.js, motor/zp11n2-y-vinculo-sap.js
 */
'use strict';

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. LECTURA DE LO QUE DIGITA EL USUARIO
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Fecha digitada → fecha (UTC "naive"): acepta dd/mm/aaaa, dd.mm.aa o aaaa-mm-dd [hh:mm]. Si no se entiende,
 * lanza un error con el mensaje para el usuario.
 */
function parseDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v;
  const s = String(v).trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) {
    const y = +m[3];
    return new Date(Date.UTC(y < 100 ? y + 2000 : y, +m[2] - 1, +m[1]));
  }
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)));
  throw new Error(`Fecha no válida: ${s} (usa dd/mm/aaaa)`);
}

/**
 * Número digitado: "12.500" o "12,500" → 12500 (miles); "1.234,5" o "1,234.5" → 1234.5 (el separador decimal
 * es el último); "2,5" → 2.5. Si no es un número, lanza un error.
 */
function parseNum(v) {
  if (v === null || v === undefined || v === '') return null;
  if (isNum(v)) return v;
  let s = String(v).trim().replace(/\s/g, '');
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) return +s.replace(/[.,]/g, ''); // 12.500 -> 12500
  if (s.includes(',') && s.includes('.'))
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  const f = Number(s);
  if (!isFinite(f)) throw new Error(`Número no válido: ${v}`);
  return f;
}

/** Código (referencia, OC, OP): número si son solo dígitos, si no texto. */
function parseCode(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  return /^\d+$/.test(s) ? Number(s) : s;
}

/** Fecha → "aaaa-mm-ddThh:mm"; otro valor igual. */
const isoAny = v => (v instanceof Date ? isoMin(v) : v);
/** kg reales de una orden sin contar valores negativos (ajustes) */
const realPos = o => Object.values(o.real || {}).reduce((s, v) => s + (v > 0 ? v : 0), 0);

/** Hoy a las 00:00 en hora "naive" (UTC). */
function todayNaive() {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

/** Acceso a localStorage con JSON, sin fallar si no está disponible. */
const store = {
  get(k) {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(k) || 'null');
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      globalThis.localStorage?.setItem(k, JSON.stringify(v));
    } catch {
      /* sin almacenamiento */
    }
  }
};

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 2. AYUDANTES
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Texto del resultado de vincular la ZP11N2 por misma referencia (madre = hija, vínculos, OP corregidas). */
function zpSameTxt(a) {
  const t = [];
  if (a.filled.length)
    t.push(`madre = hija (sin corte): total SAP asignado en ${a.filled.length} órdenes (${a.filled.join(', ')})`);
  if (a.links.length) t.push(`vinculadas por misma referencia: ${a.links.join(', ')}`);
  if (a.fixes.length) t.push(`OP corregidas: ${a.fixes.join(', ')}`);
  return t.length ? ' · ' + t.join(' · ') : '';
}
/** .xlsx mínimo de una hoja armado a mano (registro / historial). */
function xlsxFromRows(rows, widths, name = 'Historial') {
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const sheet =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>` +
    rows
      .map(
        (r, i) =>
          `<row r="${i + 1}">` + r.map((v, j) => cellXml(colLetter(j + 1) + (i + 1), null, v)).join('') + '</row>'
      )
      .join('') +
    '</sheetData></worksheet>';
  const files = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': sheet
  };
  const fake = {
    entries: Object.keys(files).map(name => ({
      name,
      flags: 0x0800,
      method: 8,
      time: 0,
      date: 0x21,
      madeBy: 20,
      extAttr: 0
    }))
  };
  return Zip.prototype.rebuild.call(fake, files);
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 3. SESIÓN DE TRABAJO
 *    Una sesión = un programa abierto. Todo cambio entra como una OPERACIÓN ({op: 'move' | 'edit' | 'real' |
 *    …}) por run() → apply(): antes de cambiar, push() guarda una copia del plan para Deshacer (máximo 150) y
 *    registra el cambio en el log. Además se lleva una auditoría (audit) con todo lo que se hizo, incluidos
 *    abrir, deshacer y escenarios, que alimenta la hoja Historial.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

class Session {
  /** Sesión vacía: sin plan, sin historial ni escenarios. */
  constructor() {
    this.plan = null;
    this.undo = [];
    this.redo = [];
    this.scenarios = [];
    this.log = [];
    this.audit = [];
    this.active = 'Base (archivo original)';
    this.dirty = 0;
  }

  /** Agrega una entrada a la auditoría (hora, día, tipo, descripción, escenario activo). */
  trace(desc, kind) {
    this.audit.push({t: new Date(), day: localDay(), kind: kind || this._kind || 'otro', desc, esc: this.active});
    this.dirty++;
  }

  /** Clave de localStorage donde se guarda la alimentación (plan del mes) de este programa. */
  feedKey() {
    return 'programadorMP.plan.' + this.plan.sourceName.replace(/\.[^.]+$/, '');
  }

  /**
   * Abre un programa: arma el Plan, recupera la alimentación guardada en el navegador y crea el escenario
   * base.
   */
  async open(buf, name, progress) {
    this.plan = await Plan.load(buf, name, progress);
    this.plan.feed = store.get(this.feedKey()) || {};
    this.plan.original.feed = clone(this.plan.feed);
    this.undo = [];
    this.redo = [];
    this.log = [];
    this.audit = [];
    this.cutoff = null;
    this.buf = buf;
    this.trace(`Abrir el programa «${name}»`, 'abrir');
    this.scenarios = [{id: 'base', name: 'Base (archivo original)', snap: this.plan.snapshot(), log: []}];
    this.active = 'Base (archivo original)';
  }

  /** Guarda la alimentación en el navegador. */
  saveFeed() {
    store.set(this.feedKey(), this.plan.feed);
  }

  /** Antes de un cambio: guarda la copia para Deshacer (máximo 150), vacía Rehacer y registra el cambio. */
  push(desc) {
    this.undo.push([this.plan.snapshot(), this.log.slice()]);
    if (this.undo.length > 150) this.undo.shift();
    this.redo = [];
    this.log.push({t: new Date(), desc});
    this.trace(desc);
  }

  /** Deshace el último cambio. */
  doUndo() {
    if (!this.undo.length) return;
    this.trace('Deshacer: ' + (this.log[this.log.length - 1]?.desc || ''), 'deshacer');
    this.redo.push([this.plan.snapshot(), this.log.slice()]);
    const [s, l] = this.undo.pop();
    this.plan.restore(s);
    this.log = l;
    this.saveFeed();
  }

  /** Rehace el último cambio deshecho. */
  doRedo() {
    if (!this.redo.length) return;
    this.redo.length && this.trace('Rehacer', 'rehacer');
    this.undo.push([this.plan.snapshot(), this.log.slice()]);
    const [s, l] = this.redo.pop();
    this.plan.restore(s);
    this.log = l;
    this.saveFeed();
  }

  /** Ejecuta una operación (apply) y deja en la auditoría la descripción definitiva del cambio. */
  run(op) {
    const n = this.audit.length,
      l = this.log.length;
    this.apply(op);
    if (this.audit.length > n && this.log.length > l)
      this.audit[this.audit.length - 1].desc = this.log[this.log.length - 1].desc;
  }

  /** Texto corto de una orden: "123456 (5,000 kg, OC 789)". */
  label(o) {
    return `${o.ref} (${fmtKg(o.kg)} kg${o.oc ? ', OC ' + o.oc : ''})`;
  }

  /** Orden nueva con todos los campos en blanco (más los que se pasen). */
  newOrder(o) {
    return Object.assign(
      {
        uid: uid(),
        ref: null,
        kg: null,
        fecha_pedido: null,
        fecha_entrega: null,
        cliente: null,
        oc: null,
        nota: '',
        op_sap: null,
        real: {},
        orig_machine: null,
        orig_row: null
      },
      o
    );
  }

  /**
   * Aplica UNA operación al plan. Operaciones:
   *   move              mover una orden (otra posición, otra máquina o a "en espera")
   *   edit              editar un campo de la orden (kg, fechas, referencia, OC, OP, cliente, nota)
   *   real              kg reales de un día
   *   real_total        kg reales totales: se reparten por día en proporción al plan simulado de la orden
   *   close / reopen    cerrar la orden con lo producido (kg programados = reales) / reabrirla
   *   order_update      actualizar cantidad y fechas desde un pedido
   *   split             dividir una orden en dos
   *   add / delete      agregar / eliminar una orden
   *   calendar / paro   minutos disponibles de un día / días del paro de arranque
   *   zp_*              cargar la ZP11N2 y repartir lo producido por las órdenes SE (madre) a las hijas
   *   ped_*             pedidos de clientes (editar, agregar, eliminar, importar, cancelar, programar)
   *   feed_set          plan del mes de una referencia (alimentación)
   *   reset             volver al archivo original
   */
  apply(op) {
    const p = this.plan,
      kind = op.op;
    this._kind = kind;
    if (kind === 'move') {
      const [m, lst, i, o] = p.find(op.uid),
        dest = p.machines[op.to_machine || m.key],
        to = op.to_list || 'active';
      const idx = +(op.index || 0);
      if (dest === m && to === lst && idx === i) return;
      this.push(
        `Mover ${this.label(o)}: ${m.name} pos ${i + 1}${lst === 'parked' ? ' (en espera)' : ''} → ${dest.name} pos ${idx + 1}${to === 'parked' ? ' (en espera)' : ''}`
      );
      m[lst].splice(i, 1);
      const t = dest[to];
      t.splice(Math.max(0, Math.min(idx, t.length)), 0, o);
    } else if (kind === 'edit') {
      const [m, , , o] = p.find(op.uid),
        f = op.field,
        raw = op.value;
      let val;
      if (f === 'kg') val = parseNum(raw);
      else if (f === 'fecha_pedido' || f === 'fecha_entrega') val = parseDate(raw);
      else if (['ref', 'oc', 'op_sap'].includes(f)) val = parseCode(raw);
      else if (f === 'cliente') val = raw === null || raw === undefined ? null : String(raw).trim() || null;
      else if (f === 'nota') val = String(raw || '');
      else throw new Error('Campo no editable: ' + f);
      if (same(o[f], val) && typeof o[f] === typeof val) return;
      const names = {
        kg: 'cantidad',
        ref: 'referencia',
        oc: 'OC',
        op_sap: 'orden de producción',
        fecha_entrega: 'fecha entrega',
        fecha_pedido: 'fecha pedido',
        cliente: 'cliente'
      };
      this.push(`${m.name}: ${this.label(o)} · ${names[f] || f}: ${isoAny(o[f]) ?? '—'} → ${isoAny(val) ?? '—'}`);
      o[f] = val;
    } else if (kind === 'real') {
      const [m, , , o] = p.find(op.uid),
        day = isoDate(parseDate(op.date)),
        val = parseNum(op.value),
        old = o.real[day];
      if ((old || 0) === (val || 0)) return;
      this.push(`${m.name}: ${this.label(o)} · real ${day}: ${fmtKg(old)} → ${fmtKg(val)} kg`);
      if (val) o.real[day] = val;
      else delete o.real[day];
    } else if (kind === 'close') {
      const [m, , , o] = p.find(op.uid),
        real = realPos(o);
      if (!real)
        throw new Error(
          'La orden no tiene producción real registrada. Si no se va a fabricar, elimínala o pásala a «en espera».'
        );
      if (o.closed) return;
      this.push(
        `${m.name}: cerrar orden ${this.label(o)} con ${fmtKg(real)} kg reales (${real < (o.kg || 0) ? 'faltaban ' + fmtKg((o.kg || 0) - real) : 'sobrepasó ' + fmtKg(real - (o.kg || 0))} kg)`
      );
      o.closed = {kg_prog: o.kg, at: isoMin(new Date(Date.now() - new Date().getTimezoneOffset() * MIN))};
      o.kg = real; // al cerrar, lo programado pasa a ser lo producido
    } else if (kind === 'reopen') {
      const [m, , , o] = p.find(op.uid);
      if (!o.closed) return;
      this.push(`${m.name}: reabrir orden ${o.ref} (vuelve a ${fmtKg(o.closed.kg_prog)} kg programados)`);
      o.kg = o.closed.kg_prog;
      o.closed = null;
    } else if (kind === 'order_update') {
      const [m, lst, i, o] = p.find(op.uid),
        ch = [];
      const nk = op.kg !== undefined ? parseNum(op.kg) : o.kg,
        nf = op.fecha_entrega !== undefined ? parseDate(op.fecha_entrega) : o.fecha_entrega;
      const nop = op.op_sap !== undefined ? parseCode(op.op_sap) : o.op_sap;
      if (!same(nk, o.kg)) ch.push(`cantidad ${fmtKg(o.kg)} → ${fmtKg(nk)}`);
      if (!same(nf, o.fecha_entrega)) ch.push(`entrega ${isoAny(o.fecha_entrega) ?? '—'} → ${isoAny(nf) ?? '—'}`);
      if (String(nop ?? '') !== String(o.op_sap ?? '')) ch.push(`OP ${o.op_sap ?? '—'} → ${nop ?? '—'}`);
      const dest = op.machine && op.machine !== m.key ? p.machines[op.machine] : null;
      if (dest) ch.push(`máquina ${m.name} → ${dest.name}`);
      if (!ch.length) return;
      this.push(`Modificar ${this.label(o)}: ${ch.join(' · ')}`);
      Object.assign(o, {kg: nk, fecha_entrega: nf, op_sap: nop});
      if (dest) {
        m[lst].splice(i, 1);
        dest.active.push(o);
      }
    } else if (kind === 'ped_cancel') {
      const [, pd] = p.findPed(op.uid),
        k = keyOC(pd.oc),
        done = [];
      this.push(`Cancelar pedido OC ${pd.oc} (${pd.material})`);
      pd.ajuste = 'CANCELADO';
      for (const m of Object.values(p.machines))
        for (const lst of ['active', 'parked'])
          for (const o of [...m[lst]]) {
            if (keyOC(o.oc) !== k) continue;
            if (realPos(o) > 0) {
              if (!o.closed) {
                o.closed = {kg_prog: o.kg, at: isoMin(new Date())};
                o.kg = realPos(o);
                done.push(`${o.ref} cerrada con ${fmtKg(o.kg)} kg`);
              }
            } else {
              m[lst].splice(m[lst].indexOf(o), 1);
              done.push(`${o.ref} retirada de ${m.name}`);
            }
          }
      if (done.length) this.log[this.log.length - 1].desc += ' · ' + done.join(', ');
    } else if (kind === 'real_total') {
      const [m, , , o] = p.find(op.uid),
        kg = parseNum(op.kg) || 0;
      const sim = simulate(p);
      const row = sim[m.key].rows.find(r => r.uid === o.uid);
      this.push(`${m.name}: producción real de ${this.label(o)} → ${fmtKg(kg)} kg`);
      const dist = Object.entries(row ? row.daily : {}).filter(([, v]) => v > 0);
      const tot = dist.reduce((s2, [, v]) => s2 + v, 0);
      o.real = {};
      if (kg > 0) {
        if (!tot) o.real[isoDate(addDays(todayNaive(), -1))] = kg;
        else
          for (const [d, v] of dist)
            o.real[isoDate(addDays(p.origin, +d))] = Math.round(((kg * v) / tot) * 1000) / 1000; // kg del día = total × plan del día ÷ plan total
      }
    } else if (kind === 'zp_load') {
      p.zp = op.data;
      p.zpCfg = p.zpCfg || {};
      this.push(`Cargar ZP11N2 «${op.data.file}» (${op.data.orders.length} órdenes SAP)`);
      const r = zpInit(p);
      const a = zpAutoSame(p);
      this.log[this.log.length - 1].desc += ` · ${r.vinc} vinculadas al programa` + zpSameTxt(a);
    } else if (kind === 'zp_nuevo') {
      const list = op.all ? p.zp.orders : p.zp.orders.filter(x => opKey(x.op) === opKey(op.sap));
      const has = list.some(zo => {
        const {children, posibles} = zpChildren(p, zo);
        const m = Object.values(p.machines).find(mm => sameMach(mm, zo));
        const l = children.length ? children : posibles;
        return m && l.length && Object.keys(zpNuevo(p, zo, l, zpCfg(p, zo), m.key).sug).length;
      });
      if (!has) throw new Error('No hay producción nueva por asignar');
      this.push('');
      let n = 0,
        kg = 0;
      const ops = [];
      for (const zo of list) {
        const t = zpApplyNuevo(p, zo);
        if (t > 0) {
          n++;
          kg += t;
          ops.push(zo.op);
        }
      }
      this.log[this.log.length - 1].desc = op.all
        ? `Alimentar lo nuevo de SAP en ${n} madres (${fmtKg(kg)} kg): ${ops.join(', ')}`
        : `OP ${list[0].op} (${list[0].material}): asignar lo nuevo (${fmtKg(kg)} kg) a sus hijas`;
    } else if (kind === 'zp_self') {
      // madre = hija sin orden en el programa: se agrega la orden con la misma referencia SE, con su OP y lo producido
      const zo = p.zp.orders.find(x => opKey(x.op) === opKey(op.sap));
      if (!zo) throw new Error('No está esa OP en la ZP11N2');
      const m = Object.values(p.machines).find(mm => sameMach(mm, zo));
      if (!m) throw new Error(`La máquina ${zo.maquina} no está en el programa`);
      const kg = zo.estado.startsWith('CTEC') ? zo.producido : Math.max(zo.total, zo.producido);
      const o = this.newOrder({
        ref: zo.material,
        kg,
        fecha_entrega: null,
        cliente: null,
        oc: null,
        fecha_pedido: null,
        op_sap: zo.op
      });
      // se ubica en la secuencia según la fecha en que SAP reporta la producción
      const sapDays = Object.keys(zo.daily)
          .filter(d => zo.daily[d] > 0)
          .sort(),
        d0 = sapDays[0];
      let idx = m.active.length;
      if (d0) {
        const sim = simulate(p)[m.key];
        const j = sim.rows.findIndex(r => isoDate(dayStart(r.ini)) > d0);
        if (j >= 0)
          idx = Math.max(j, m.paro_row !== null && m.active[0] && String(m.active[0].ref) === String(PARO_REF) ? 1 : 0);
      }
      this.push(
        `OP ${zo.op} (${zo.material}): madre = hija sin corte · agregar al programa de ${m.name} en la posición ${idx + 1} con ${fmtKg(kg)} kg y ${fmtKg(zo.producido)} kg producidos`
      );
      m.active.splice(idx, 0, o);
      const c = zpCfg(p, zo);
      c.desglose = false;
      c.alloc = {[o.uid]: zo.producido};
      zpApplyDaily(p, zo);
    } else if (kind === 'zp_same') {
      const zo = op.sap ? p.zp.orders.find(x => opKey(x.op) === opKey(op.sap)) : null;
      this.push(
        zo
          ? `OP ${zo.op} (${zo.material}): madre = hija, asignar el total producido (${fmtKg(zo.producido)} kg)`
          : 'Madre = hija: asignar el total producido en todas las órdenes sin corte'
      );
      const a = zpAutoSame(p, op.sap || null);
      this.log[this.log.length - 1].desc += zpSameTxt(a);
    } else if (kind === 'zp_take') {
      const list = op.all
        ? p.zp.orders.filter(zo => {
            const {children} = zpChildren(p, zo);
            if (!children.length || zpDesglose(p, zo, children)) return false;
            const c = zpCfg(p, zo);
            return Math.abs(zo.producido - children.reduce((s2, ch) => s2 + (c.alloc[ch.o.uid] || 0), 0)) > 0.5;
          })
        : p.zp.orders.filter(x => opKey(x.op) === opKey(op.sap));
      if (!list.length) return;
      this.push(
        op.all
          ? `Tomar la producción de SAP en ${list.length} órdenes sin desglose (${list.map(x => x.op).join(', ')})`
          : `OP ${list[0].op} (${list[0].material}): tomar la producción de SAP (${fmtKg(list[0].producido)} kg)`
      );
      for (const zo of list) zpTakeSap(p, zo);
    } else if (kind === 'zp_alloc') {
      const zo = p.zp.orders.find(x => opKey(x.op) === opKey(op.sap));
      const [, , , o] = p.find(op.uid);
      const c = zpCfg(p, zo),
        v = Math.max(0, parseNum(op.kg) || 0),
        old = c.alloc[o.uid] || 0;
      const linking = opKey(o.op_sap) !== opKey(zo.op);
      if (Math.abs(v - old) < 1e-9 && !linking) return;
      if (linking) {
        // hija nueva: se le escribe la OP en el GANTT (P.P) para trazabilidad
        this.push(
          `OP ${zo.op} (${zo.material}): vincular ${o.ref}${o.oc ? ' OC ' + o.oc : ''} y asignarle ${fmtKg(v)} kg`
        );
        const cur = zpChildren(p, zo).children;
        for (const ch of cur) if (!(ch.o.uid in c.alloc)) c.alloc[ch.o.uid] = realPos(ch.o);
        o.op_sap = zo.op;
        c.desglose = true;
        c.alloc[o.uid] = v;
        zpApplyDaily(p, zo);
        return;
      }
      c.desglose = true;
      this.push(
        `OP ${zo.op} (${zo.material}): asignar a ${o.ref} ${fmtKg(old)} → ${fmtKg(v)} kg (quedan ${fmtKg(zo.producido - (zpChildren(p, zo).children.reduce((s2, ch) => s2 + (c.alloc[ch.o.uid] || 0), 0) - old + v))} kg libres)`
      );
      c.alloc[o.uid] = v;
      zpApplyDaily(p, zo);
    } else if (kind === 'zp_fifo') {
      const zo = p.zp.orders.find(x => opKey(x.op) === opKey(op.sap));
      this.push(`OP ${zo.op} (${zo.material}): repartir ${fmtKg(zo.producido)} kg a las hijas en orden de secuencia`);
      zpAutoFifo(p, zo);
    } else if (kind === 'zp_desglose') {
      const zo = p.zp.orders.find(x => opKey(x.op) === opKey(op.sap)),
        c = zpCfg(p, zo),
        {children} = zpChildren(p, zo);
      this.push(
        `OP ${zo.op} (${zo.material}): ${op.value ? 'desglosar en referencias hijas' : 'sin desglose (la orden SE es la misma referencia)'}`
      );
      c.desglose = !!op.value;
      if (!op.value && children.length) {
        const target = children.find(x => String(x.o.ref) === String(zo.material)) || children[0];
        c.alloc = {};
        for (const ch of children) c.alloc[ch.o.uid] = ch === target ? zo.producido : 0;
        zpApplyDaily(p, zo);
      }
    } else if (kind === 'zp_link') {
      const zo = p.zp.orders.find(x => opKey(x.op) === opKey(op.sap));
      const uids = op.uids || [];
      if (!uids.length) return;
      this.push(`Vincular OP ${zo.op} (${zo.material}) a ${uids.length} orden(es) del programa`);
      for (const u of uids) {
        const [, , , o] = p.find(u);
        o.op_sap = zo.op;
      }
      const {children} = zpChildren(p, zo),
        c = zpCfg(p, zo);
      if (children.length === 1) {
        c.alloc = {[children[0].o.uid]: zo.producido};
        zpApplyDaily(p, zo);
      } else for (const ch of children) if (!(ch.o.uid in c.alloc)) c.alloc[ch.o.uid] = realPos(ch.o);
    } else if (kind === 'split') {
      const [m, lst, i, o] = p.find(op.uid),
        part = parseNum(op.kg);
      if (!part || !o.kg || part <= 0 || part >= o.kg)
        throw new Error('La cantidad a separar debe ser mayor que 0 y menor que la de la orden');
      this.push(`${m.name}: dividir ${this.label(o)} en ${fmtKg(o.kg - part)} + ${fmtKg(part)} kg`);
      const n = clone(o);
      Object.assign(n, {uid: uid(), orig_row: null, kg: part, real: {}, op_sap: null});
      o.kg -= part;
      m[lst].splice(i + 1, 0, n);
    } else if (kind === 'add') {
      const m = p.machines[op.machine];
      const o = this.newOrder({
        ref: parseCode(op.ref),
        kg: parseNum(op.kg),
        fecha_entrega: parseDate(op.fecha_entrega),
        cliente: op.cliente || null,
        oc: parseCode(op.oc),
        fecha_pedido: parseDate(op.fecha_pedido),
        op_sap: parseCode(op.op_sap)
      });
      if (o.ref === null) throw new Error('Falta la referencia');
      this.push(op.desc || `${m.name}: agregar ${this.label(o)}`);
      const l = m[op.to_list || 'active'];
      l.splice(op.index === undefined ? l.length : +op.index, 0, o);
    } else if (kind === 'delete') {
      const [m, lst, i, o] = p.find(op.uid);
      this.push(`${m.name}: eliminar ${this.label(o)}`);
      m[lst].splice(i, 1);
    } else if (kind === 'calendar') {
      const m = p.machines[op.machine],
        day = isoDate(parseDate(op.date));
      const mins = Math.max(0, Math.min(1440, parseNum(op.minutes) || 0));
      const c = m.calendar.find(x => isoDate(new Date(x[0])) === day);
      if (!c) throw new Error('Ese día no está en el calendario de la máquina');
      if (Math.abs(c[1] - mins) < 1e-9) return;
      this.push(`${m.name}: minutos disponibles ${day} ${c[1]} → ${mins}`);
      c[1] = mins;
    } else if (kind === 'paro') {
      const m = p.machines[op.machine],
        d = parseNum(op.dias) || 0;
      if (m.paro_row === null) throw new Error('Esta máquina no tiene fila de paro programado');
      this.push(`${m.name}: paro programado inicial ${m.paro_dias} → ${d} días`);
      m.paro_dias = d;
    } else if (kind === 'ped_edit') {
      const [, pd] = p.findPed(op.uid),
        f = op.field,
        raw = op.value;
      let val;
      if (PED_DATES.has(f)) val = parseDate(raw);
      else if (['cantidad', 'dias', 'posicion'].includes(f)) val = parseNum(raw);
      else if (['oc', 'material', 'pedido_venta', 'orden_imp'].includes(f)) val = parseCode(raw);
      else if (['centro', 'texto', 'um', 'ajuste'].includes(f))
        val = String(raw ?? '').trim() || (f === 'ajuste' ? '' : null);
      else throw new Error('Campo no editable: ' + f);
      if (same(pd[f], val)) return;
      this.push(`Pedido OC ${pd.oc} (${pd.material}): ${f}: ${isoAny(pd[f]) ?? '—'} → ${isoAny(val) ?? '—'}`);
      pd[f] = val;
      if (f === 'material' && p.master[val]) pd.texto = p.master[val].desc;
      if ((f === 'entrega' || f === 'fecha_doc') && pd.entrega && pd.fecha_doc)
        pd.dias = Math.round((pd.entrega - pd.fecha_doc) / DAY);
      p.pedCalc(pd);
    } else if (kind === 'ped_add') {
      const today = dayStart(new Date(Date.now() - new Date().getTimezoneOffset() * MIN));
      const pd = Object.fromEntries(PED_COLS.map(k => [k, null]));
      Object.assign(pd, {
        uid: uid(),
        row: null,
        um: 'KG',
        ajuste: '',
        posicion: 10,
        fecha_pedido: today,
        fecha_doc: today
      });
      for (const [k, v] of Object.entries(op.values || {})) {
        if (PED_DATES.has(k)) pd[k] = parseDate(v);
        else if (['cantidad', 'dias', 'posicion'].includes(k)) pd[k] = parseNum(v);
        else if (['oc', 'material', 'pedido_venta', 'orden_imp'].includes(k)) pd[k] = parseCode(v);
        else if (PED_COLS.includes(k)) pd[k] = v;
      }
      if (p.master[pd.material] && !pd.texto) pd.texto = p.master[pd.material].desc;
      if (pd.entrega && pd.fecha_doc) pd.dias = Math.round((pd.entrega - pd.fecha_doc) / DAY);
      p.pedCalc(pd);
      this.push(`Nuevo pedido OC ${pd.oc ?? '—'} · ${pd.material ?? '—'} · ${fmtKg(pd.cantidad)} kg`);
      p.pedidos.push(pd);
    } else if (kind === 'ped_delete') {
      const [i, pd] = p.findPed(op.uid);
      this.push(`Eliminar pedido OC ${pd.oc} · ${pd.material} · ${fmtKg(pd.cantidad)} kg`);
      p.pedidos.splice(i, 1);
    } else if (kind === 'ped_import') {
      const rows = op.rows || [];
      if (!rows.length) return;
      this.push(`Importar ${rows.length} pedidos desde «${op.sheet || 'archivo'}»`);
      for (const r of rows) {
        const pd = Object.fromEntries(PED_COLS.map(k => [k, null]));
        Object.assign(pd, {uid: uid(), row: null});
        for (const [k, v] of Object.entries(r)) if (PED_COLS.includes(k)) pd[k] = PED_DATES.has(k) ? parseDate(v) : v;
        pd.ajuste = pd.ajuste || '';
        p.pedCalc(pd);
        p.pedidos.push(pd);
      }
    } else if (kind === 'ped_program') {
      const [, pd] = p.findPed(op.uid),
        m = p.machines[op.machine];
      const o = this.newOrder({
        ref: parseCode(op.ref) ?? pd.material,
        kg: parseNum(op.kg) || pd.cant_semi || pd.cantidad,
        fecha_entrega: pd.entrega,
        fecha_pedido: pd.fecha_pedido,
        cliente: pd.centro,
        oc: pd.oc,
        op_sap: parseCode(op.op_sap)
      });
      this.push(`Programar pedido OC ${pd.oc} → ${m.name}: ${this.label(o)}`);
      const l = m[op.to_list || 'active'];
      l.splice(op.index === undefined ? l.length : +op.index, 0, o);
    } else if (kind === 'feed_set') {
      const key = String(op.ref),
        f = op.field,
        val = parseNum(op.value),
        cur = (p.feed[key] || {})[f];
      if ((cur ?? null) === (val ?? null)) return;
      this.push(`Plan del mes · ref ${key} · ${f}: ${cur ?? '—'} → ${val ?? '—'}`);
      if (val === null) {
        if (p.feed[key]) delete p.feed[key][f];
      } else (p.feed[key] = p.feed[key] || {})[f] = val;
      this.saveFeed();
    } else if (kind === 'reset') {
      this.push('Volver al archivo original');
      p.restore(p.original);
      this.saveFeed();
    } else throw new Error('Operación desconocida: ' + kind);
  }

  /**
   * Indicadores del programa (para comparar escenarios): órdenes atrasadas, errores y, por máquina, kg
   * programados, kg dentro del mes (según la simulación), fin, número de órdenes y real.
   */
  kpis(sim, val) {
    const p = this.plan;
    sim = sim || simulate(p);
    val = val || validate(p, sim);
    const out = {
      atrasadas: val.issues.filter(i => i.nivel === 'error' && i.msg.includes('tarde')).length,
      errores: val.issues.filter(i => i.nivel === 'error').length,
      maquinas: {}
    };
    for (const [k, m] of Object.entries(p.machines)) {
      let kgMes = 0;
      for (const r of sim[k].rows)
        for (const [d, v] of Object.entries(r.daily)) if (+d >= 0 && addDays(p.origin, +d) < p.monthEnd) kgMes += v;
      out.maquinas[m.name] = {
        kg: m.active.reduce((s, o) => s + (o.kg || 0), 0),
        kg_mes: kgMes,
        fin: isoMin(sim[k].fin),
        ordenes: m.active.length,
        real: [...m.active, ...m.parked].reduce((s, o) => s + realPos(o), 0)
      };
    }
    return out;
  }

  /** Guarda el estado actual como escenario con nombre. */
  saveScenario(name) {
    this.trace(`Guardar escenario «${name}»`, 'escenario');
    this.scenarios.push({id: uid().slice(0, 8), name, snap: this.plan.snapshot(), log: this.log.slice()});
    this.active = name;
  }

  /** Carga un escenario guardado (se puede deshacer). */
  loadScenario(id) {
    const sc = this.scenarios.find(s => s.id === id);
    this.push(`Cargar escenario «${sc.name}»`);
    const last = this.log[this.log.length - 1];
    this.plan.restore(sc.snap);
    this.log = [...sc.log, last];
    this.active = sc.name;
    this.saveFeed();
  }

  /** Elimina un escenario (el base no se puede borrar). */
  deleteScenario(id) {
    if (id === 'base') throw new Error('El escenario base no se puede borrar');
    this.scenarios = this.scenarios.filter(s => s.id !== id);
  }

  /** Indicadores de cada escenario y del estado actual, para compararlos. */
  compare() {
    const cur = this.plan.snapshot(),
      rows = [];
    for (const sc of this.scenarios) {
      this.plan.restore(sc.snap);
      rows.push({id: sc.id, name: sc.name, ...this.kpis()});
    }
    this.plan.restore(cur);
    rows.push({id: '_actual', name: 'Actual (en pantalla)', ...this.kpis()});
    return rows;
  }

  /**
   * Árbol de la hoja Alimentación, por máquina → semielaborado (madre) → referencias (hijas):
   *   need_mes  = kg de pedidos con entrega dentro del mes (sin los cancelados)
   *   need_tot  = kg de todos los pedidos
   *   plan      = plan del mes digitado (si no hay, se usa need_mes)
   *   prog      = kg programados en la secuencia;  espera = kg en espera
   *   saldo     = plan (o necesidad del mes) − programado
   * Para la madre se usan las cantidades de semielaborado de los pedidos (cantidad × 1,1).
   */
  feedTree() {
    const p = this.plan,
      end = p.monthEnd;
    const live = p.pedidos.filter(
      pd =>
        !String(pd.ajuste || '')
          .toLowerCase()
          .includes('cancel')
    );
    const needMes = {},
      needTot = {},
      semiMes = {},
      semiTot = {},
      centros = {},
      printed = {};
    for (const pd of live) {
      const mat = pd.material,
        semi = pd.semi,
        q = pd.cantidad || 0,
        qs = pd.cant_semi || 0;
      needTot[mat] = (needTot[mat] || 0) + q;
      (centros[mat] = centros[mat] || new Set()).add(pd.centro);
      if (semi !== null && semi !== undefined) {
        semiTot[semi] = (semiTot[semi] || 0) + qs;
        (printed[semi] = printed[semi] || new Set()).add(mat);
      }
      if (pd.entrega && pd.entrega <= end) {
        needMes[mat] = (needMes[mat] || 0) + q;
        if (semi !== null && semi !== undefined) semiMes[semi] = (semiMes[semi] || 0) + qs;
      }
    }
    const summary = Object.fromEntries(p.ped_summary.map(s => [s.semi, s]));
    const out = [];
    for (const [key, m] of Object.entries(p.machines)) {
      const prog = {},
        esp = {};
      for (const o of m.active) prog[o.ref] = (prog[o.ref] || 0) + (o.kg || 0);
      for (const o of m.parked) esp[o.ref] = (esp[o.ref] || 0) + (o.kg || 0);
      const refs = p
        .refsOf(m.name)
        .filter(r => r !== String(PARO_REF))
        .map(r => (/^\d+$/.test(r) ? +r : r))
        .sort((a, b) => String(a).localeCompare(String(b)));
      const macros = new Map();
      for (const r of refs) {
        const se = p.info(r).ref_se ?? r;
        if (!macros.has(se)) macros.set(se, new Set());
        macros.get(se).add(r);
      }
      const groups = [];
      for (const [se, kids] of macros) {
        const all = new Set([...kids, ...(printed[se] || [])]);
        const children = [...all]
          .sort((a, b) => (kids.has(a) === kids.has(b) ? String(a).localeCompare(String(b)) : kids.has(a) ? -1 : 1))
          .map(r => {
            const f = p.feed[String(r)] || {},
              base = f.plan ?? needMes[r] ?? 0;
            return {
              ref: r,
              desc: p.info(r).desc || (live.find(x => x.material === r) || {}).texto || '',
              programable: kids.has(r),
              centros: [...(centros[r] || [])].filter(Boolean).map(String).sort(),
              need_mes: needMes[r] || 0,
              need_tot: needTot[r] || 0,
              plan: f.plan ?? null,
              prog: prog[r] || 0,
              espera: esp[r] || 0,
              saldo: base - (prog[r] || 0),
              vel: (p.speed(m.name, r) || [null, null])[1]
            };
          });
        const kidsProg = children.reduce((s, c) => s + c.prog, 0),
          f = p.feed[String(se)] || {},
          sm = summary[se] || null;
        const base = f.plan ?? semiMes[se] ?? 0;
        const activo = !!(
          kidsProg ||
          children.some(c => c.need_tot || c.plan || c.espera) ||
          semiTot[se] ||
          f.plan ||
          sm
        );
        groups.push({
          semi: se,
          desc: p.info(se).desc || p.info([...kids][0]).desc_se,
          children,
          need_mes: semiMes[se] || 0,
          need_tot: semiTot[se] || 0,
          plan: f.plan ?? null,
          prog: kidsProg,
          espera: children.reduce((s, c) => s + c.espera, 0),
          saldo: base - kidsProg,
          excel: sm,
          activo
        });
      }
      groups.sort((a, b) => (a.activo === b.activo ? b.need_mes + b.prog - (a.need_mes + a.prog) : a.activo ? -1 : 1));
      out.push({key, name: m.name, groups});
    }
    return out;
  }

  /** Indicadores de cumplimiento como la hoja RESUMEN INDICADORES, con corte N-1. */
  cumplimiento(sim, cutoffIso) {
    const p = this.plan;
    let cut = cutoffIso ? parseDate(cutoffIso) : addDays(todayNaive(), -1);
    const first = dayStart(p.origin),
      lastDay = addDays(dayStart(p.monthEnd), -1);
    const clamped = cut > lastDay ? lastDay : cut;
    const days = [];
    for (let d = first; d <= clamped; d = addDays(d, 1)) days.push(isoDate(d));
    const cutIso = isoDate(clamped);
    // semana: lunes de la semana del corte → corte
    let wk = new Date(cutIso + 'T00:00Z');
    while (wk.getUTCDay() !== 1 && wk > first) wk = addDays(wk, -1);
    const wkIso = isoDate(wk);
    const lines = Object.entries(p.machines).map(([k, m]) => {
      const isUnits = /INYECTORA/i.test(m.name); // la inyectora se mide en unidades, no en kg
      const plan = {},
        real = {},
        planU = {},
        realU = {},
        neg = {};
      sim[k].rows.forEach((r, i) => {
        const o = m.active[i],
          emb = p.info(o.ref).emb ?? 1;
        for (const [d, v] of Object.entries(r.daily)) {
          const key = isoDate(addDays(p.origin, +d));
          plan[key] = (plan[key] || 0) + v;
          planU[key] = (planU[key] || 0) + v * emb; // en unidades = kg × empaque
        }
      });
      // Si la secuencia de la máquina no ha cambiado, se usa el plan diario exacto que calculó el Excel (hoja SECUENCIA)
      const xp = p.xlPlan && p.xlPlan[k],
        same = xp && Object.keys(xp).length && p.planSig(k) === p.planSig(k, p.original);
      if (same) {
        const f =
          (Object.values(planU).reduce((a2, b2) => a2 + b2, 0) || 1) / // factor kg → unidades de la simulación (para convertir el plan del Excel)
          (Object.values(plan).reduce((a2, b2) => a2 + b2, 0) || 1);
        for (const d of Object.keys(plan)) {
          delete plan[d];
          delete planU[d];
        }
        for (const [d, v] of Object.entries(xp)) {
          plan[d] = v;
          planU[d] = v * f;
        }
      }
      const planSrc = same ? 'excel' : 'app';
      for (const o of [...m.active, ...m.parked]) {
        const emb = p.info(o.ref).emb ?? 1;
        for (const [d, v] of Object.entries(o.real || {})) {
          if (v > 0) {
            real[d] = (real[d] || 0) + v;
            realU[d] = (realU[d] || 0) + v * emb;
          } else if (v < 0) neg[d] = (neg[d] || 0) + v;
        }
      }
      const sum = (obj, from, to) => Object.entries(obj).reduce((s, [d, v]) => s + (d >= from && d <= to ? v : 0), 0);
      const per = (from, to) => {
        const pl = sum(plan, from, to),
          re = sum(real, from, to);
        return {
          plan: pl,
          real: re,
          dif: re - pl,
          cvp: pl ? re / pl : null,
          plan_u: sum(planU, from, to),
          real_u: sum(realU, from, to)
        };
      };
      const daily = days.map(d => {
        const pl = plan[d] || 0,
          re = real[d] || 0;
        return {
          d,
          plan: pl,
          real: re,
          neg: neg[d] || 0,
          ok: pl > 0 ? (Math.abs(re / pl - 1) <= 0.1 ? 1 : 0) : null, // el día cumple a ±10 %
          ratio: pl > 0 ? re / pl : null
        };
      });
      const cutEnd =
        addDays(new Date(cutIso + 'T00:00Z'), 1).getTime() + (p.origin.getTime() - dayStart(p.origin).getTime());
      const due = [];
      m.active.forEach((o, i) => {
        const r = sim[k].rows[i];
        if (r.fin.getTime() <= cutEnd && o.kg) due.push(o);
      });
      const okOrders = due.filter(o => Math.abs(realPos(o) - o.kg) / o.kg <= 0.1).length; // órdenes que debían terminar y quedaron a ±10 %
      return {
        key: k,
        name: m.name,
        plan_src: planSrc,
        unidades: isUnits,
        planAll: plan,
        realAll: real,
        mtd: per(isoDate(first), cutIso),
        week: per(wkIso, cutIso),
        day: per(cutIso, cutIso),
        mes: per(isoDate(first), isoDate(lastDay)),
        daily,
        dias_ok: daily.filter(x => x.ok === 1).length,
        dias_plan: daily.filter(x => x.ok !== null).length,
        sa: {ordenes: due.length, cumplidas: okOrders, pct: due.length ? okOrders / due.length : null}
      };
    });
    // el TOTAL solo suma las máquinas que afectan el indicador (casilla en Cumplimiento / Seguimiento)
    const kl = lines.filter(l => typeof mpKpiOn !== 'function' || mpKpiOn(l.name));
    const tot = sel => {
      const pl = kl.reduce((s, l) => s + sel(l).plan * (l.unidades ? 0.008 : 1), 0), // unidades de la inyectora × 0,008 = kg
        re = kl.reduce((s, l) => s + sel(l).real * (l.unidades ? 0.008 : 1), 0);
      return {
        plan: pl,
        real: re,
        dif: re - pl,
        cvp: pl ? re / pl : null,
        plan_u: kl.reduce((s, l) => s + sel(l).plan_u, 0),
        real_u: kl.reduce((s, l) => s + sel(l).real_u, 0)
      };
    };
    const due = kl.reduce((s, l) => s + l.sa.ordenes, 0),
      ok = kl.reduce((s, l) => s + l.sa.cumplidas, 0);
    // Método de la hoja RESUMEN INDICADORES: Pn real / (productividad × días trabajados)
    const diasTrab = days.length;
    const esperada = (p.esperada || []).map(e => {
      const l = lines.find(x => x.key === e.key);
      const realU = l ? Object.values(l.daily).reduce((s2, x) => s2 + x.real, 0) : 0;
      const real = realU * e.factor, // factor de la fórmula de "Pn real" en el Excel
        mot = (e.calendar || 0) - (e.paro || 0),
        prodEsp = mot * (e.productividad || 0),
        pnEsp = diasTrab * (e.productividad || 0);
      const disp = (e.calendar || 0) - (e.paro || 0) - diasTrab,
        totalFab = disp * (e.productividad || 0) + real;
      return {
        name: e.name,
        key: e.key,
        factor: e.factor,
        real,
        calendar: e.calendar,
        paro: e.paro,
        mot,
        productividad: e.productividad,
        prod_esperada: prodEsp,
        dias: diasTrab,
        pn_esperada: pnEsp,
        cumpl: pnEsp ? real / pnEsp : null,
        dias_disp: disp,
        total_fabricar: totalFab,
        variacion: totalFab - prodEsp,
        pp: e.pp
      };
    });
    const sumE = k =>
      esperada.filter(x => typeof mpKpiOn !== 'function' || mpKpiOn(x.name)).reduce((s2, x) => s2 + (x[k] || 0), 0);
    const espTot = esperada.length
      ? {
          real: sumE('real'),
          prod_esperada: sumE('prod_esperada'),
          pn_esperada: sumE('pn_esperada'),
          total_fabricar: sumE('total_fabricar'),
          variacion: sumE('variacion'),
          cumpl: sumE('pn_esperada') ? sumE('real') / sumE('pn_esperada') : null
        }
      : null;
    return {
      esperada,
      esperada_total: espTot,
      cutoff: cutIso,
      today_minus_1: isoDate(addDays(todayNaive(), -1)),
      week_from: wkIso,
      first: isoDate(first),
      last: isoDate(lastDay),
      days,
      lines,
      total: {
        mtd: tot(l => l.mtd),
        week: tot(l => l.week),
        day: tot(l => l.day),
        mes: tot(l => l.mes),
        sa: {ordenes: due, cumplidas: ok, pct: due ? ok / due : null}
      }
    };
  }

  /**
   * Estado completo para la interfaz: simulación, validaciones, máquinas con sus órdenes (fechas, avance,
   * alertas), indicadores, pedidos, alimentación y escenarios.
   */
  state() {
    const p = this.plan;
    if (!p) return {loaded: false};
    const sim = simulate(p),
      val = validate(p, sim),
      lv = {};
    for (const it of val.issues) if (it.uid) (lv[it.uid] = lv[it.uid] || []).push(it.nivel);
    const machines = Object.entries(p.machines).map(([k, m]) => {
      const srows = Object.fromEntries(sim[k].rows.map(r => [r.uid, r]));
      const ser = o => {
        const r = srows[o.uid] || {},
          info = p.info(o.ref),
          sp = p.speed(m.name, o.ref),
          l = lv[o.uid] || [];
        const daily = {};
        for (const [d, v] of Object.entries(r.daily || {}))
          daily[isoDate(addDays(p.origin, +d))] = Math.round(v * 10) / 10;
        return {
          uid: o.uid,
          ref: o.ref,
          kg: o.kg,
          desc: info.desc,
          ref_se: info.ref_se,
          desc_se: info.desc_se,
          me: info.me ?? null,
          vel: info.vel ?? null,
          fecha_pedido: isoAny(o.fecha_pedido),
          fecha_entrega: isoAny(o.fecha_entrega),
          cliente: o.cliente,
          oc: o.oc,
          nota: o.nota,
          op_sap: o.op_sap,
          ini: isoAny(r.ini),
          fin: isoAny(r.fin),
          min: r.min ?? null,
          vel_real: sp ? sp[1] : null,
          vel_nom: sp ? sp[0] : null,
          daily,
          real: o.real,
          kg_real: realPos(o),
          emb: info.emb ?? 1,
          closed: o.closed || null,
          avance: o.kg ? realPos(o) / o.kg : null,
          nivel: l.includes('error') ? 'error' : l.includes('aviso') ? 'aviso' : '',
          movida: o.orig_machine !== k || o.orig_row === null
        };
      };
      const pr = sim[k].paro;
      return {
        key: k,
        name: m.name,
        slots: m.last_row - m.first_row + 1,
        paro: pr ? {dias: m.paro_dias, ini: isoMin(pr.ini), fin: isoMin(pr.fin), aplicado: m.paro_cuenta} : null,
        active: m.active.map(ser),
        parked: m.parked.map(ser),
        calendar: m.calendar.map(c => ({date: isoMin(new Date(c[0])), min: c[1], manual: !!c[3]})),
        fin: isoMin(sim[k].fin),
        refs: p.refsOf(m.name),
        has_gantt: !!p.gantt[k]
      };
    });
    const vped = Object.fromEntries(val.pedidos.map(x => [x.uid, x]));
    const origRows = new Set(p.original.ped.map(x => x.row).filter(Boolean));
    const ped = p.pedidos.map(pd => {
      const x = {};
      for (const [k, v] of Object.entries(pd)) x[k] = isoAny(v);
      for (const [k, v] of Object.entries(vped[pd.uid] || {})) if (k !== 'uid') x[k] = isoAny(v);
      x.nuevo = !pd.row || !origRows.has(pd.row);
      return x;
    });
    const master = {};
    for (const [r, v] of Object.entries(p.master)) master[r] = v.desc;
    return {
      loaded: true,
      file: p.sourceName,
      origin: isoMin(p.origin),
      month_end: isoMin(p.monthEnd),
      machines,
      issues: val.issues,
      pedidos: ped,
      feed: this.feedTree(),
      can_undo: !!this.undo.length,
      can_redo: !!this.redo.length,
      log: this.log.map(x => ({
        t: x.t.toLocaleString('es-CO', {day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'}),
        desc: x.desc
      })),
      scenarios: this.scenarios.map(s => ({id: s.id, name: s.name})),
      active_scenario: this.active,
      master,
      kpis: this.kpis(sim, val),
      cumpl: this.cumplimiento(sim, this.cutoff),
      zp: zpView(p),
      ses: Object.values(p.machines).map(m => ({key: m.key, name: m.name, items: this.seOptions(m)}))
    };
  }

  /** Semielaborados de una máquina y sus referencias hijas (para el formulario de nueva orden). */
  seOptions(m) {
    const p = this.plan,
      out = {};
    for (const r of p.refsOf(m.name)) {
      if (r === String(PARO_REF)) continue;
      const ref = /^\d+$/.test(r) ? +r : r;
      const se = p.info(ref).ref_se ?? ref;
      (out[se] = out[se] || {se, desc: p.info(se).desc || p.info(ref).desc_se, hijos: []}).hijos.push({
        ref,
        desc: p.info(ref).desc
      });
    }
    const ops = p.zp
      ? p.zp.orders.filter(z => z.maquina.replace(/\s/g, '').toUpperCase() === m.name.replace(/\s/g, '').toUpperCase())
      : [];
    return Object.values(out)
      .map(x => ({
        ...x,
        ops: ops
          .filter(z => String(z.material) === String(x.se))
          .map(z => ({op: z.op, estado: z.estado, total: z.total, faltante: z.faltante}))
      }))
      .sort((a, b) => String(a.se).localeCompare(String(b.se)));
  }

  /** Descarga el registro de cambios de la sesión en Excel. */
  async logXlsx() {
    const rows = [
      ['Archivo base', this.plan.sourceName],
      ['Escenario', this.active],
      ['Generado', new Date().toLocaleString('es-CO')],
      [],
      ['#', 'Hora', 'Cambio'],
      ...this.log.map((x, i) => [i + 1, new Date(x.t).toLocaleString('es-CO'), x.desc])
    ];
    return xlsxFromRows(rows, [6, 22, 110], 'Cambios');
  }
}
