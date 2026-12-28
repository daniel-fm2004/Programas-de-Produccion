/**
 * js/nucleo/estado.js
 *
 * Clase Estado: datos del mes (S), de la pantalla (UI) y de todos los meses (WS); guardar en el navegador,
 * mutate() (la única puerta para cambiar los datos), deshacer y rehacer, crear y eliminar meses.
 */
'use strict';

class Estado {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 3. MES DEL PROGRAMA Y NORMALIZACIÓN
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Mes al que pertenece un programa ("aaaa-mm"): el mes que tiene MÁS días dentro del horizonte.
   * Ej.: un programa que arranca el 30/11 y dura 33 días tiene 1 día de noviembre y 31 de diciembre →
   * "2026-12".
   */
  static mesKeyOf(st) {
    const d = Util.parseLocal(st.inicio),
      n = Math.max(1, +st.dias || 1),
      cnt = {};
    for (let i = 0; i < n; i++) {
      const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
      const k = `${x.getFullYear()}-${Util.pad(x.getMonth() + 1)}`;
      cnt[k] = (cnt[k] || 0) + 1;
    }
    return Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
  }

  /** Primer día del mes del programa activo (Date). */
  static mesRef() {
    const [y, m] = (S.mes || Estado.mesKeyOf(S)).split('-').map(Number);
    return new Date(y, m - 1, 1);
  }

  /** "2026-12" → "Diciembre 2026". */
  static mesNombre(k) {
    const [y, m] = k.split('-').map(Number);
    return MESES_C[m - 1] + ' ' + y;
  }

  /**
   * Completa y corrige un mes cargado (de versiones anteriores, del Excel o del archivo .json) para que tenga
   * todos los campos que usa la app: valores por defecto, tipos numéricos, máquinas con su nombre en la ZP11N,
   * colores corregidos y reconstrucción de la ZP11N desde sus cargas.
   * @returns el mismo objeto, corregido
   */
  static normalize(st) {
    st.version = 1;
    st.tipo = LINE.tipo;
    st.plantilla = st.plantilla || [1440, 1440, 1440, 1440, 1440, 1440, 1440];
    st.horaDia = st.horaDia ?? 6;
    // los días productivos van de 06:00 a 06:00 (turno 1): un programa guardado a las 00:00 pasa a las 06:00, salvo
    // que la hora se haya escogido a mano en el MOT. El programa arranca a las 00:00 del primer día (st.arranque = 360
    // min antes), salvo que el Excel arranque a las 06:00 (Tampones: arranque 0).
    if (/T00:00$/.test(st.inicio || '') && !st.inicioHoraManual) st.inicio = st.inicio.replace(/T00:00$/, 'T06:00');
    if (st.arranque == null) st.arranque = LINE.tipo === 'TAMPONES' ? 0 : 360;
    // fuente del plan: por defecto el cálculo de la app (fechas netas: cada orden empieza cuando termina la
    // anterior más su cambio). "Excel mientras no cambie" solo si se escoge en Configuración.
    if (st.planFuente !== 'excel') st.planFuente = 'app';
    st.calendario = st.calendario || {};
    st.matriz = st.matriz || {};
    st.campoFamilia = st.campoFamilia || 'FID';
    // regla de cambio por familia: meses guardados antes de existir la regla toman los valores de la línea
    // (Wipes: familia 130 min, referencia 60 min; CROSSFOLDING 2: 110 y 50). El Excel los trae en MOVIMIENTOS.
    if (LINE.cambios)
      for (const m of st.maquinas || [])
        if (m.cambioFam === undefined) {
          const P = (LINE.cambios.maq || {})[m.id] || LINE.cambios;
          m.cambioFam = P.fam ?? null;
          m.cambioRef = P.ref ?? null;
        }
    st.zp = st.zp || {};
    st.zpMeta = st.zpMeta || null;
    st.zpMap = st.zpMap || null;
    st.volMaq = st.volMaq || {};
    st.zpCargas =
      st.zpCargas ||
      (Object.keys(st.zp).length
        ? [
            {
              id: Util.uid('z'),
              archivo: (st.zpMeta && st.zpMeta.archivo) || 'ZP11N',
              fecha: (st.zpMeta && st.zpMeta.fecha) || '',
              filas: (st.zpMeta && st.zpMeta.filas) || 0,
              activa: true,
              agg: st.zp
            }
          ]
        : []);
    st.variaciones = st.variaciones || [];
    st.razones = st.razones || [];
    st.datosCols = st.datosCols || [];
    for (const c of st.catalogo || []) c.x = c.x || {};
    st.iop = st.iop || {};
    st.log = st.log || [];
    st.excelBase =
      st.excelBase ||
      (LINE.xlsm
        ? {id: 'seed', nombre: 'PROGRAMA DE TAMPONES 04 Noviembre (original)'}
        : {id: 'none', nombre: 'Sin Excel base (se descarga el resumen)'});
    st.mes = st.mes || Estado.mesKeyOf(st);
    st.zpMaqMap = st.zpMaqMap || {};
    const ZPDEF = LINE.zpdef || {};
    for (const m of st.maquinas) {
      if (m.color === '#2563eb' && LINE.tipo === 'TAMPONES') m.color = '#2f6fd6';
      if (LINE.colorFix && LINE.colorFix[m.color] && !st._cf) m.color = LINE.colorFix[m.color];
      if (!m.zpNombre) m.zpNombre = ZPDEF[m.id] || '';
      if (ZPDEF[m.id] && !st.zpMaqMap._v2) st.zpMaqMap[Util.normName(ZPDEF[m.id])] = m.id;
    }
    st.zpMaqMap._v2 = true;
    st._cf = true;
    for (const m of st.maquinas) {
      st.calendario[m.id] = st.calendario[m.id] || {};
      st.matriz[m.id] = st.matriz[m.id] || {};
      m.mismaRef = +m.mismaRef || 0;
      m.cambioDef = +m.cambioDef || 0;
    }
    for (const o of st.ordenes) {
      if (o.op === '0' || o.op === 0) o.op = '';
      o.real = o.real || {};
      o.tipo = o.tipo || 'normal';
      o.op = o.op ?? '';
      o.razon = o.razon || '';
      o.nota = o.nota || '';
    }
    if (st.zpCargas.length && !Object.keys(st.zp).length) Estado.rebuildZP(st);
    for (const c of st.catalogo) {
      c.ref = String(c.ref);
      c.me = +c.me || 0;
      c.velNom = +c.velNom || 0;
      c.conteo = +c.conteo || 1;
    }
    return st;
  }

  /**
   * Reconstruye S.zp sumando las cargas de ZP11N ACTIVAS del mes.
   *   - Por OP y por día: cajas = suma de las cargas.
   *   - Una carga en modo "fechas" REEMPLAZA los días que trae (primero se borran de lo acumulado).
   *   - first / last = primera y última hora con producción; total = suma de todos los días.
   */
  static rebuildZP(st = S) {
    // suma de las cargas activas de ZP11N del mes
    const z = {};
    for (const c of st.zpCargas.filter(c => c.activa)) {
      // carga por fechas: los días que trae reemplazan lo que ya había para esos días
      if (c.modo === 'fechas' && c.dias && c.dias.length) {
        const ds = new Set(c.dias);
        for (const cur of Object.values(z)) for (const k of Object.keys(cur.days)) if (ds.has(k)) delete cur.days[k];
      }
      for (const [op, x] of Object.entries(c.agg)) {
        // acumula por OP: suma las cajas de cada día
        const cur = (z[op] = z[op] || {ref: x.ref, maq: x.maq, days: {}, first: null, last: null, total: 0, filas: 0});
        for (const [k, v] of Object.entries(x.days)) cur.days[k] = (cur.days[k] || 0) + v;
        cur.first = [cur.first, x.first].filter(Boolean).sort()[0] || null;
        cur.last = [cur.last, x.last].filter(Boolean).sort().pop() || null;
        cur.filas += x.filas;
        cur.ref = cur.ref || x.ref;
        cur.maq = cur.maq || x.maq;
      }
    }
    for (const cur of Object.values(z)) cur.total = Object.values(cur.days).reduce((a, v) => a + v, 0);
    st.zp = z;
    const act = st.zpCargas.filter(c => c.activa);
    st.zpMeta = act.length
      ? {
          archivo: act.map(c => c.archivo).join(' + '),
          fecha: act[act.length - 1].fecha,
          filas: act.reduce((a, c) => a + c.filas, 0)
        }
      : null;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 4. GUARDAR, DESHACER Y REHACER
   *    Regla: TODO cambio de datos se hace con mutate(), que guarda la copia para Deshacer, registra la
   *    novedad, guarda en el navegador y vuelve a dibujar.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Guarda el espacio de trabajo en el navegador. Espera 250 ms para agrupar varios cambios seguidos en una
   * sola escritura.
   */
  static persist() {
    if (!WS || !S) return;
    WS.meses[S.mes] = S;
    WS.activo = S.mes;
    clearTimeout(_pt);
    _pt = setTimeout(async () => {
      const ok = await IDB.set('ws', JSON.stringify(WS));
      if (!ok) {
        try {
          localStorage.setItem(LS_KEY + '.ws', JSON.stringify(WS));
        } catch (e) {
          /* sin almacenamiento */
        }
      }
    }, 250);
  }

  /** Marca si hay cambios sin guardar en archivo y actualiza el aviso del encabezado. */
  static setDirty(v) {
    UI.dirty = v;
    Util.$('#saveDot').classList.toggle('dirty', v);
    Util.$('#saveTxt').textContent = v
      ? 'Guardado en el navegador · sin guardar en archivo'
      : UI.fileHandle
        ? 'Guardado en ' + UI.fileHandle.name
        : 'Guardado en el navegador';
  }

  /** Copia del mes en texto (sin el registro de novedades, la BD ni las paradas de PLAIN, que son grandes y no se deshacen). */
  static snap() {
    const l = S.log,
      b = S.bd,
      pl = S.plane;
    S.log = undefined;
    S.bd = undefined;
    S.plane = undefined;
    const j = JSON.stringify(S);
    S.log = l;
    S.bd = b;
    S.plane = pl;
    return j;
  }

  /** Agrega una novedad al registro del mes (máximo 5.000; se descartan las más antiguas). */
  static addLog(tipo, desc, maq = '') {
    S.log.push({t: new Date().toISOString(), tipo, desc, maq});
    if (S.log.length > 5000) S.log.splice(0, S.log.length - 5000);
  }

  /**
   * APLICA UN CAMBIO A LOS DATOS. Es la única forma correcta de modificar S:
   *   1. guarda una copia para Deshacer (máximo 80);
   *   2. ejecuta fn();
   *   3. registra la novedad (opts.log: objeto, función, o false para no registrar);
   *   4. guarda en el navegador, marca "sin guardar en archivo" y vuelve a dibujar.
   * @param {Function} fn   cambio a aplicar sobre S
   * @param {string} msg    mensaje breve para el usuario (y descripción de la novedad)
   * @param {{log?, tipo?, noRender?}} opts
   */
  static mutate(fn, msg, opts = {}) {
    const before = Estado.snap();
    fn();
    undoStack.push(before);
    if (undoStack.length > 80) undoStack.shift();
    redoStack = [];
    if (opts.log !== false) {
      const L =
        typeof opts.log === 'function'
          ? opts.log()
          : typeof opts.log === 'object'
            ? opts.log
            : {tipo: opts.tipo || 'General', desc: msg};
      if (L && L.desc) Estado.addLog(L.tipo || 'General', L.desc, L.maq || '');
    }
    Estado.persist();
    Estado.setDirty(true);
    if (!opts.noRender) Interfaz.render();
    if (msg) Util.toast(msg);
  }

  /** Restaura una copia del mes conservando el registro de novedades y la BD actuales. */
  static restore(j) {
    const l = S.log,
      b = S.bd,
      pl = S.plane;
    S = JSON.parse(j);
    S.log = l;
    S.bd = b;
    S.plane = pl;
  }

  /** Deshace el último cambio (Ctrl+Z). */
  static undo() {
    if (!undoStack.length) return Util.toast('Nada para deshacer');
    redoStack.push(Estado.snap());
    Estado.restore(undoStack.pop());
    Estado.addLog('Deshacer', 'Se deshizo el último cambio');
    Estado.persist();
    Estado.setDirty(true);
    Interfaz.render();
    Util.toast('Cambio deshecho');
  }

  /** Rehace el último cambio deshecho (Ctrl+Y). */
  static redo() {
    if (!redoStack.length) return Util.toast('Nada para rehacer');
    undoStack.push(Estado.snap());
    Estado.restore(redoStack.pop());
    Estado.addLog('Deshacer', 'Se rehízo el cambio');
    Estado.persist();
    Estado.setDirty(true);
    Interfaz.render();
    Util.toast('Cambio rehecho');
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 5. CAMBIO DE MES
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Cambia el mes activo; borra Deshacer/Rehacer porque son de otro mes. */
  static switchMonth(k) {
    if (!WS.meses[k]) return;
    Estado.persist();
    S = Estado.normalize(WS.meses[k]);
    WS.activo = k;
    undoStack = [];
    redoStack = [];
    UI.corte = null;
    Estado.persist();
    Interfaz.render();
    Util.toast('Mes activo: ' + Estado.mesNombre(k));
  }

  /** Agrega un mes al espacio de trabajo (y lo activa, si activate = true). */
  static addMonth(st, activate = true) {
    st = Estado.normalize(st);
    WS.meses[st.mes] = st;
    if (activate) {
      S = st;
      WS.activo = st.mes;
      undoStack = [];
      redoStack = [];
      UI.corte = null;
    }
    Estado.persist();
    Interfaz.render();
  }

  /** Ventana "Meses guardados": lista los meses del espacio de trabajo para abrir o eliminar. */
  static monthsModal() {
    const ks = Object.keys(WS.meses).sort().reverse();
    const ov = Interfaz.modal({
      title: 'Meses guardados',
      ok: null,
      cancel: 'Cerrar',
      wide: true,
      body: `<div class="note" style="margin-bottom:12px">Cada mes es un programa independiente con su secuencia, su ZP11N, sus variaciones y sus novedades. Se guardan en este navegador; “Guardar” crea un archivo con todos los meses.</div>
      <table class="t"><thead><tr><th class="l">Mes</th><th>Órdenes</th><th>Cajas prog.</th><th>Archivos ZP11N</th><th>Novedades</th><th class="l">Excel base</th><th></th></tr></thead><tbody>
      ${ks
        .map(k => {
          const st = WS.meses[k];
          const cj = (st.ordenes || []).reduce((a, o) => a + (o.tipo === 'paro' ? 0 : +o.cajas || 0), 0);
          return `<tr><td class="l"><b>${Util.esc(Estado.mesNombre(k))}</b>${k === S.mes ? ' <span class="tag info">activo</span>' : ''}<div class="muted" style="font-size:11px">${Util.esc(st.nombre || '')}</div></td><td>${(st.ordenes || []).length}</td><td>${Util.n0(cj)}</td><td>${(st.zpCargas || []).length}</td><td>${(st.log || []).length}</td><td class="l" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${Util.esc((st.excelBase || {}).nombre || '')}</td>
          <td style="white-space:nowrap">${k !== S.mes ? `<button class="btn sm" data-act="goMes" data-k="${k}">Abrir</button>` : ''} <button class="btn sm danger" data-act="delMes" data-k="${k}">Eliminar</button></td></tr>`;
        })
        .join('')}
      </tbody></table>`
    });
    ov.addEventListener('click', e => {
      if (e.target.closest('[data-act]')) setTimeout(() => ov.remove(), 0);
    });
  }

  /**
   * Confirma y elimina un mes del espacio de trabajo. Si es el único mes, queda un programa vacío del mismo
   * mes.
   */
  static deleteMonth(k) {
    const ks = Object.keys(WS.meses);
    Interfaz.modal({
      title: 'Eliminar mes',
      ok: 'Eliminar definitivamente',
      body: `Se eliminará el programa de <b>${Util.esc(Estado.mesNombre(k))}</b> con sus órdenes, cargas de ZP11N, variaciones y novedades guardadas en este navegador.${ks.length === 1 ? '<br><br>Es el único mes guardado: quedará un programa vacío del mismo mes.' : ''}<div class="note warn" style="margin-top:10px">Esta acción no se puede deshacer. Si lo necesita después, guarde antes un archivo con “Guardar”.</div>`,
      onOk: () => {
        const st = WS.meses[k];
        if (ks.length === 1) {
          const n = Estado.normalize(Util.clone(st));
          n.ordenes = [];
          n.zpCargas = [];
          n.zp = {};
          n.zpMeta = null;
          n.variaciones = [];
          n.log = [];
          n.calendario = Object.fromEntries(n.maquinas.map(m => [m.id, {}]));
          WS.meses = {[k]: n};
          S = n;
        } else {
          delete WS.meses[k];
          if (k === S.mes) {
            S = Estado.normalize(WS.meses[Object.keys(WS.meses).sort().pop()]);
          }
        }
        if (
          st &&
          st.excelBase &&
          st.excelBase.id !== 'seed' &&
          !Object.values(WS.meses).some(x => x.excelBase && x.excelBase.id === st.excelBase.id)
        )
          IDB.del('tpl:' + st.excelBase.id);
        undoStack = [];
        redoStack = [];
        Estado.persist();
        Estado.setDirty(true);
        Interfaz.render();
        Util.toast(Estado.mesNombre(k) + ' eliminado');
      }
    });
  }

  /**
   * Ventana "Nuevo mes": crea un mes copiando máquinas, catálogo y configuración del mes activo.
   *   - Días del programa = días del mes + 2 (el programa se traslapa con el mes siguiente).
   *   - Opcional: copiar la secuencia (sin OP ni real) y las variaciones.
   *   - Se empieza sin MOT, ZP11N, novedades ni plan del Excel.
   */
  static newMonthModal() {
    const d = Estado.mesRef();
    const nx = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    Interfaz.modal({
      title: 'Nuevo mes',
      ok: 'Crear mes',
      body: `<div class="frm">
      <div class="fld"><label>Mes</label><input class="inp" type="month" id="nmM" value="${nx.getFullYear()}-${Util.pad(nx.getMonth() + 1)}"></div>
      <div class="fld"><label>Hora de inicio del día productivo</label>${Mot.horaSel('class="inp" id="nmH"', `${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}`)}</div>
      <div class="fld full"><label><input type="checkbox" id="nmS" checked> Copiar la secuencia de ${Util.esc(Estado.mesNombre(S.mes))} (sin OP ni producción real)</label></div>
      <div class="fld full"><label><input type="checkbox" id="nmV"> Copiar las variaciones registradas</label></div>
      <div class="full note">El mes nuevo queda guardado aparte: ${Util.esc(Estado.mesNombre(S.mes))} no se modifica y puede volver a él desde el selector de mes. Se copian máquinas, catálogo, matriz de cambios y el Excel base para la descarga.</div>
      <div class="full" id="nmW"></div></div>`,
      onOpen: ov => {
        const chk = () => {
          const k = Util.$('#nmM', ov).value;
          Util.$('#nmW', ov).innerHTML = WS.meses[k]
            ? `<div class="note warn">${Util.esc(Estado.mesNombre(k))} ya existe. Si continúa, se reemplazará.</div>`
            : '';
        };
        Util.$('#nmM', ov).oninput = chk;
        chk();
      },
      onOk: ov => {
        const k = Util.$('#nmM', ov).value;
        const [y, mo] = k.split('-').map(Number);
        if (!y) return false;
        const [hh, mm] = Util.$('#nmH', ov).value.split(':');
        const n = Util.clone(S);
        const dim = new Date(y, mo, 0).getDate();
        Object.assign(n, {
          inicio: `${y}-${Util.pad(mo)}-01T${hh}:${mm}`,
          dias: dim + 2,
          nombre: `Programa de ${LINE.nombre} ${MESES_C[mo - 1]} ${y}`,
          mes: k,
          calendario: Object.fromEntries(S.maquinas.map(m => [m.id, {}])),
          zp: {},
          zpMeta: null,
          zpCargas: [],
          log: [],
          planX: null
        });
        if (!Util.$('#nmV', ov).checked) n.variaciones = [];
        n.ordenes = Util.$('#nmS', ov).checked
          ? n.ordenes.map(o => Object.assign(o, {id: Util.uid(), op: '', real: {}, razon: ''}))
          : [];
        const prev = Estado.mesNombre(S.mes);
        Estado.addMonth(n);
        Estado.addLog('Programa', `Mes creado a partir de ${prev} (${n.ordenes.length} órdenes copiadas)`);
        Estado.persist();
        Interfaz.render();
        UI.fileHandle = null;
        Estado.setDirty(true);
        Util.toast('Mes creado: ' + Estado.mesNombre(k));
      }
    });
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. OBJETOS DE ESTADO
 *    WS  = espacio de trabajo completo: {version, activo: 'aaaa-mm', meses: {'aaaa-mm': mes}, varHist, rc…}.
 *    S   = el mes activo (WS.meses[WS.activo]). Campos principales del mes:
 *          inicio, dias            → primer día productivo (con hora) y cantidad de días del programa
 *          maquinas[]              → {id, nombre, color, mismaRef, cambioDef, zpNombre}
 *          ordenes[]               → {id, maq, ref, op, cajas, tipo ('normal'|'paro'),
 *                                  cambio, horas, real{día: cajas}, razon, nota}
 *          catalogo[]              → {maq, ref, desc, conteo (unid/caja), velNom (unid/min), me (eficiencia)}
 *          calendario[maq][día]    → {base: minutos de turno, paros: [{min, nota}]}      (pestaña MOT)
 *          plantilla[0..6]         → minutos de turno por día de la semana, si el MOT no dice otra cosa
 *          matriz[maq]['A>B']      → minutos de cambio de la referencia A a la B
 *          zp, zpCargas, zpMeta    → producción de la ZP11N (por OP y día) y los archivos cargados
 *          bd                      → BD MB51 (fechas reales por OP)
 *          plane, planeMap         → paradas de PLAIN (árbol de pérdidas) y equivalencia de máquinas
 *          variaciones, razones, log, planX (plan del Excel), volMaq (SR/FC por máquina)
 *    UI  = estado de la pantalla (pestaña, filtros, columnas visibles); no se guarda con el mes.
 *    undoStack / redoStack = copias del mes para Deshacer / Rehacer (máximo 80).
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Clave de localStorage (respaldo si IndexedDB no está disponible). */
const LS_KEY = LKEY + '.v1';
let WS = null; // espacio de trabajo: {version:2, activo:'YYYY-MM', meses:{'YYYY-MM': estado}}
let S = null; // mes activo

/**
 * Estado de la interfaz: pestaña activa, máquina filtrada, fecha de corte, columnas visibles del GANTT (se
 * recuerdan en el navegador), archivo abierto y filtros.
 */
const UI = {
  tab: 'gantt',
  maq: 'ALL',
  corte: null,
  alcance: LINE.alcance || 'vencidas',
  groups: (() => {
    try {
      return JSON.parse(localStorage.getItem(LKEY + '.cols')) || {prev: true, real: false, ind: false};
    } catch (e) {
      return {prev: true, real: false, ind: false};
    }
  })(),
  fileHandle: null,
  dirty: false,
  catFilter: '',
  logF: {tipo: '', maq: '', q: ''}
};

/** Pilas de Deshacer y Rehacer (copias del mes en texto JSON). */
let undoStack = [],
  redoStack = [];

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 2. ALMACENAMIENTO EN EL NAVEGADOR (IndexedDB)
 *    Todo el espacio de trabajo se guarda solo en el navegador del equipo; si IndexedDB falla se usa
 *    localStorage.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Acceso mínimo a IndexedDB: una tabla "kv" (clave → valor) con open, get, set y del. Los errores devuelven
 * undefined / false en lugar de romper la app.
 */
const IDB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open(LKEY, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res((this.db = r.result));
      r.onerror = () => rej(r.error);
    });
  },
  async get(k) {
    try {
      const db = await this.open();
      return await new Promise((res, rej) => {
        const q = db.transaction('kv').objectStore('kv').get(k);
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
    } catch (e) {
      return undefined;
    }
  },
  async set(k, v) {
    try {
      const db = await this.open();
      return await new Promise((res, rej) => {
        const t = db.transaction('kv', 'readwrite');
        t.objectStore('kv').put(v, k);
        t.oncomplete = () => res(true);
        t.onerror = () => rej(t.error);
      });
    } catch (e) {
      return false;
    }
  },
  async del(k) {
    try {
      const db = await this.open();
      return await new Promise(res => {
        const t = db.transaction('kv', 'readwrite');
        t.objectStore('kv').delete(k);
        t.oncomplete = () => res(true);
        t.onerror = () => res(false);
      });
    } catch (e) {
      return false;
    }
  }
};

/** Temporizador del guardado diferido. */
let _pt = null;
