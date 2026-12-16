/**
 * @modulo motor/fachada-engine.js
 *
 * Engine: fachada única entre interfaz y motor (abrir, operar, exportar, guardar). La interfaz la llama con
 * api("/api/...").
 *
 * Define: Engine
 * Usa:    interfaz/api-y-mensajes.js, interfaz/popover-programar.js, interfaz/utilidades.js,
 *         motor/constantes-del-modelo.js, motor/copia-exacta-excel.js, motor/guardado-automatico.js,
 *         motor/importar-pedidos.js, motor/sesion.js, motor/zp11n2-y-vinculo-sap.js
 */
'use strict';

/**
 * FACHADA ENTRE INTERFAZ Y MOTOR. La interfaz nunca toca el Plan directamente: llama a Engine (por medio de
 * api()) y recibe el estado nuevo para dibujar. También maneja el guardado automático por libro y los cortes
 * diarios.
 */
const Engine = {
  S: new Session(),
  pedBooks: {},

  /** Abre un programa y devuelve el estado. */
  async open(buf, name, progress) {
    await this.S.open(buf, name, progress);
    return this.S.state();
  },

  /** Estado actual para la interfaz. */
  state() {
    return this.S.state();
  },

  /** Aplica una operación y devuelve el estado. */
  op(o) {
    this.S.run(o);
    return this.S.state();
  },

  /** Deshace. */
  undo() {
    this.S.doUndo();
    return this.S.state();
  },

  /** Cambia la fecha de corte de los indicadores. */
  setCutoff(iso) {
    this.S.cutoff = iso || null;
    return this.S.state();
  },

  /** Lee y carga la ZP11N2. */
  async loadZP(buf, name) {
    if (!this.S.plan) throw new Error('Primero abre el programa de producción.');
    const data = await parseZP(buf, name);
    this.S.run({op: 'zp_load', data});
    return this.S.state();
  },

  /** Rehace. */
  redo() {
    this.S.doRedo();
    return this.S.state();
  },

  /** Guarda un escenario. */
  saveScenario(n) {
    this.S.saveScenario(n);
    return this.S.state();
  },

  /** Carga un escenario. */
  loadScenario(id) {
    this.S.loadScenario(id);
    return this.S.state();
  },

  /** Elimina un escenario. */
  deleteScenario(id) {
    this.S.deleteScenario(id);
    return this.S.state();
  },

  /** Compara escenarios. */
  compare() {
    return this.S.compare();
  },

  /** Abre un archivo de pedidos y lista sus hojas. */
  async pedSheets(buf, name) {
    const b = await PedBook.open(buf);
    const tok = uid();
    this.pedBooks[tok] = b;
    return {token: tok, file: name, sheets: b.sheets()};
  },

  /** Vista previa de los pedidos de una hoja. */
  async pedPreview(tok, sheet) {
    const b = this.pedBooks[tok];
    if (!b) throw new Error('Vuelve a seleccionar el archivo de pedidos');
    const rows = await b.read(sheet),
      p = this.S.plan;
    const have = new Set(p.pedidos.map(x => `${x.oc}|${x.posicion || 10}|${x.material}`));
    return {
      rows: rows.map(r => {
        const x = {};
        for (const [k, v] of Object.entries(r)) x[k] = isoAny(v);
        x.duplicado = have.has(`${r.oc}|${r.posicion || 10}|${r.material}`);
        x.en_maestro = !!p.master[r.material];
        return x;
      })
    };
  },

  /** Partes del Excel ajustado para descargar. */
  async exportParts() {
    return exportParts(this.S.plan);
  },

  /** Nombre del archivo de descarga. */
  exportName() {
    const n = this.S.plan.sourceName,
      i = n.lastIndexOf('.'),
      d = new Date(),
      z = x => String(x).padStart(2, '0');
    return `${n.slice(0, i)}_ajustado_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${n.slice(i)}`;
  },

  /** Registro de cambios en Excel. */
  logXlsx() {
    return this.S.logXlsx();
  },
  /** Hoja DATOS para formularios: PT (hija) → SE (madre), descripciones, %ME, embalaje, tipo y velocidades por máquina. */
  datos() {
    const p = this.S.plan,
      refs = {},
      ses = {},
      byName = {};
    for (const m of Object.values(p.machines)) byName[m.name] = m.key;
    for (const [ref, x] of Object.entries(p.master)) {
      refs[ref] = {
        ref,
        desc: x.desc,
        se: x.ref_se,
        desc_se: x.desc_se,
        me: x.me,
        emb: x.emb,
        tipo: p.tipo_mat[ref] ?? p.tipo_mat[+ref] ?? '',
        vel: {}
      };
      const se = x.ref_se ?? ref;
      (ses[se] = ses[se] || {
        se,
        desc: (p.master[se] && p.master[se].desc) || x.desc_se || '',
        hijas: [],
        maq: []
      }).hijas.push(ref);
    }
    for (const [k, v] of p.speeds) {
      const i = k.indexOf('|'),
        mk = byName[k.slice(0, i)],
        r = k.slice(i + 1);
      if (mk && refs[r]) {
        refs[r].vel[mk] = v;
        const se = refs[r].se ?? r;
        if (ses[se] && !ses[se].maq.includes(mk)) ses[se].maq.push(mk);
      }
    }
    return {refs, ses};
  },

  // ---------- guardado automático y trazabilidad
  bookId: null,
  lastSave: null,

  /** ¿Hay trabajo guardado de este mismo libro en el navegador? */
  async findSaved(buf, name) {
    if (!IDB.available()) return null;
    const id = bookIdOf(buf, name);
    try {
      const s = await IDB.get('sessions', id);
      return s ? {id, ...this._sum(s)} : {id, none: true};
    } catch {
      return null;
    }
  },

  /** Resumen de un trabajo guardado (nombre, fecha, cambios). */
  _sum(s) {
    return {
      name: s.name,
      updatedAt: s.updatedAt,
      cambios: s.log.length,
      eventos: s.audit.length,
      dias: s.daysList || [],
      zp: s.zpFile || null
    };
  },

  /** Abre el libro desde cero (sin el trabajo guardado). */
  async openFresh(buf, name, progress) {
    await this.S.open(buf, name, progress);
    this.bookId = bookIdOf(buf, name);
    if (IDB.available()) {
      try {
        await IDB.put('books', {id: this.bookId, name, buf, size: buf.byteLength, at: new Date()});
        await this.save(true);
      } catch (e) {
        this.saveErr = e.message;
      }
    }
    return this.S.state();
  },

  /**
   * Retoma el trabajo guardado: vuelve a leer el Excel guardado con esta versión y restaura el último estado.
   */
  async resume(id, progress) {
    const b = await IDB.get('books', id),
      s = await IDB.get('sessions', id);
    if (!b || !s) throw new Error('No se encontró el trabajo guardado');
    const S = this.S;
    await S.open(b.buf, b.name, progress);
    this.bookId = id;
    S.plan.restore(s.snap);
    S.log = s.log;
    S.audit = s.audit || [];
    S.undo = s.undo || [];
    S.redo = s.redo || [];
    if (s.scenarios && s.scenarios.length) S.scenarios = s.scenarios;
    S.active = s.active || S.active;
    S.cutoff = s.cutoff || null;
    S.trace(
      `Retomar el trabajo guardado (${s.log.length} cambios, último guardado ${new Date(s.updatedAt).toLocaleString('es-CO')})`,
      'abrir'
    );
    await this.save(true);
    return S.state();
  },

  /** Guarda el libro y el estado de trabajo (y el corte del día) en el navegador. */
  async save(force) {
    const S = this.S;
    if (!this.bookId || !S.plan || !IDB.available()) return null;
    if (!force && !S.dirty) return this.lastSave;
    const now = new Date(),
      day = localDay(now),
      snap = S.plan.snapshot();
    const prev = (await IDB.get('sessions', this.bookId)) || {};
    const daysList = [...new Set([...(prev.daysList || []), day])].sort();
    await IDB.put('sessions', {
      id: this.bookId,
      name: S.plan.sourceName,
      updatedAt: now,
      snap,
      log: S.log,
      audit: S.audit,
      undo: S.undo.slice(-25),
      redo: S.redo.slice(-10),
      scenarios: S.scenarios,
      active: S.active,
      cutoff: S.cutoff,
      daysList,
      zpFile: S.plan.zp ? S.plan.zp.file : null
    });
    const k = S.kpis ? S.kpis() : null;
    await IDB.put('days', {
      key: `${this.bookId}|${day}`,
      book: this.bookId,
      day,
      at: now,
      snap,
      logLen: S.log.length,
      eventos: S.audit.filter(a => a.day === day).length,
      zpFile: S.plan.zp ? S.plan.zp.file : null,
      zpFecha: S.plan.zp ? S.plan.zp.fecha : null,
      kpis: k
    });
    S.dirty = 0;
    this.lastSave = now;
    this.saveErr = null;
    return now;
  },

  /** Trabajos guardados en el navegador. */
  async saved() {
    if (!IDB.available()) return [];
    try {
      const ss = await IDB.all('sessions');
      return ss.map(s => ({id: s.id, ...this._sum(s)})).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    } catch {
      return [];
    }
  },

  /** Elimina un trabajo guardado. */
  async deleteSaved(id) {
    await IDB.delBook(id);
    if (id === this.bookId) this.bookId = null;
    return this.saved();
  },

  /** Días con corte guardado del libro. */
  async days() {
    if (!this.bookId) return [];
    const d = await IDB.byBook(this.bookId);
    return d
      .map(x => ({
        day: x.day,
        at: x.at,
        logLen: x.logLen,
        eventos: x.eventos,
        zpFile: x.zpFile,
        zpFecha: x.zpFecha,
        kpis: x.kpis
      }))
      .sort((a, b) => b.day.localeCompare(a.day));
  },

  /** Vuelve al estado guardado de un día. */
  async restoreDay(day) {
    const d = await IDB.get('days', `${this.bookId}|${day}`);
    if (!d) throw new Error('No hay corte guardado para ese día');
    const S = this.S;
    S._kind = 'volver_dia';
    S.push(`Volver al estado guardado al cierre del ${day}`);
    S.plan.restore(d.snap);
    return S.state();
  },

  /** Descarga el Excel como estaba un día. */
  async exportDay(day) {
    const d = await IDB.get('days', `${this.bookId}|${day}`);
    if (!d) throw new Error('No hay corte guardado para ese día');
    const S = this.S,
      cur = S.plan.snapshot();
    try {
      S.plan.restore(d.snap);
      return await exportParts(S.plan);
    } finally {
      S.plan.restore(cur);
    }
  },

  /** Historial de cambios (auditoría). */
  history() {
    return this.S.audit.map(a => ({...a, t: a.t instanceof Date ? a.t.toISOString() : a.t}));
  },

  /** Historial de cambios en Excel. */
  async historyXlsx() {
    const S = this.S,
      rows = [
        ['Archivo base', S.plan.sourceName],
        ['Generado', new Date().toLocaleString('es-CO')],
        [],
        ['#', 'Día', 'Hora', 'Tipo', 'Escenario', 'Cambio'],
        ...S.audit.map((x, i) => [i + 1, x.day, new Date(x.t).toLocaleTimeString('es-CO'), x.kind, x.esc || '', x.desc])
      ];
    return xlsxFromRows(rows, [6, 12, 12, 16, 22, 120]);
  }
};
