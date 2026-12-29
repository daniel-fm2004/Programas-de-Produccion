/**
 * js/nucleo/motor.js
 *
 * Clase Motor: calendario productivo, minutos disponibles por día y compute(), que calcula inicio, fin,
 * plan y real de cada orden (resultado en C).
 */
'use strict';

class Motor {
  /* ════════════════════════════════════════════════════════════════════════════════════════════
   * 1. CALENDARIO PRODUCTIVO
   *    El mes se divide en "días productivos" numerados 0, 1, 2… desde S.inicio. Un día productivo va de 06:00 a
   *    06:00 (turno 1 a turno 3) y su capacidad es la del MOT de ese día.
   *    El programa ARRANCA a las 00:00 del primer día (S.arranque = 360 min antes de S.inicio): esas 6 h se suman
   *    al día 0 si ese día tiene MOT. Si el día 0 no tiene MOT, no hay arranque a las 00:00 y la primera orden
   *    espera al primer día con MOT, a las 06:00.
   *    Ejemplo: 01/01 y 02/01 sin MOT → la primera orden empieza el 03/01 a las 06:00 (el día 2 va del 02/01 06:00
   *    al 03/01 06:00 y está parado).
   *    Ejemplo: 01/12 con 24 h → la primera orden empieza el 01/12 00:00 y el día 0 tiene 30 h (00:00 → 02/12 06:00).
   * ════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Fecha y hora de inicio del primer día productivo (S.inicio), p. ej. 01/12/2026 06:00. */
  static startDate() {
    return Util.parseLocal(S.inicio);
  }

  /** Minutos antes de S.inicio en que arranca el programa (00:00 del primer día → 360 si el día productivo es a las 06:00). */
  static arranqueMin() {
    const h = Motor.startMinOfDay();
    const a = S.arranque != null ? +S.arranque : h; // por defecto: desde las 00:00
    return Math.max(0, Math.min(h, a));
  }

  /** Minutos del arranque que se pueden usar en la máquina: los de S.arranque si el día 0 tiene MOT, si no 0. */
  static preMin(mid) {
    return Motor.capDay(mid, 0) > 0 ? Motor.arranqueMin() : 0;
  }

  /** Fecha y hora desde la que se llenan los minutos del día d en el cálculo (el día 0 arranca a las 00:00). */
  static fillStart(mid, d) {
    const t = Motor.dayStart(d).getTime();
    return new Date(d === 0 ? t - Motor.preMin(mid) * 6e4 : t);
  }

  /** Fecha y hora en que empieza el día productivo d (inicio del mes + d días, misma hora). */
  static dayStart(d) {
    const b = Motor.startDate();
    return new Date(b.getFullYear(), b.getMonth(), b.getDate() + d, b.getHours(), b.getMinutes());
  }

  /**
   * Día productivo al que pertenece una fecha.
   * Se le resta la hora de inicio (p. ej. 6 h) y se cuentan días calendario desde el inicio del mes:
   * así el 02/12 a las 05:00 todavía cuenta como día 0 (01/12) y el 02/12 a las 06:00 ya es el día 1.
   * @param {Date} date
   * @returns {number} índice de día (-1 si no hay fecha)
   */
  static dayIndexOf(date) {
    if (!date) return -1;
    const b = Motor.startDate();
    if (date < b && b - date <= Motor.arranqueMin() * 6e4) return 0; // 00:00–06:00 del primer día: arranque, día 0
    const t = new Date(date.getTime() - (b.getHours() * 60 + b.getMinutes()) * 60000); // corre la fecha a "hora 0 productiva"
    const base = new Date(b.getFullYear(), b.getMonth(), b.getDate());
    const td = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    return Math.round((td - base) / 864e5); // 864e5 ms = 1 día
  }

  /** true si el día productivo d cae dentro del mes de referencia (los programas incluyen días del mes siguiente). */
  static inMonth(d) {
    const a = Motor.dayStart(d),
      r = Estado.mesRef();
    return a.getMonth() === r.getMonth() && a.getFullYear() === r.getFullYear();
  }

  /** Máquina por su id. */
  static maqById(id) {
    return S.maquinas.find(m => m.id === id);
  }

  /**
   * Datos de una referencia en el catálogo (velocidad, conteo, ME…).
   * Busca primero la combinación máquina + referencia; si no existe y strict = false, usa la de cualquier máquina.
   */
  static findCat(maq, ref, strict = false) {
    ref = String(ref ?? '');
    return (
      S.catalogo.find(c => c.maq === maq && c.ref === ref) || (strict ? null : S.catalogo.find(c => c.ref === ref))
    );
  }

  /** Configuración de un día para una máquina (pestaña MOT): {base, paros}. */
  static dayCfg(mid, d) {
    return (S.calendario[mid] || {})[d] || null;
  }

  /** Minutos de turno del día: el valor del MOT o, si no hay, la plantilla según el día de la semana. */
  static dayBase(mid, d) {
    const e = Motor.dayCfg(mid, d);
    return e && e.base != null ? +e.base : S.plantilla[Motor.dayStart(d).getDay()];
  }

  /**
   * HORA DE INICIO DEL DÍA PRODUCTIVO
   *   Es la misma para todas las máquinas y todos los días: la hora de S.inicio (06:00 = turno 1).
   *   Turnos: 06:00–14:00 · 14:00–22:00 · 22:00–06:00. Se cambia en la pestaña MOT. El programa arranca a las 00:00
   *   del primer día (ver arranqueMin).
   */

  /** Hora de inicio del turno 1 (06:00): inicio de cada día productivo. */
  static HORA_TURNO1 = 6;

  /** Fecha de inicio leída del Excel: si viene a las 00:00, el día productivo empieza a las 06:00 (turno 1). */
  static conHoraTurno(d) {
    if (!(d instanceof Date) || isNaN(d)) return d;
    if (d.getHours() === 0 && d.getMinutes() === 0) {
      const x = new Date(d);
      x.setHours(Motor.HORA_TURNO1, 0, 0, 0);
      return x;
    }
    return d;
  }

  /** Hora de inicio del día productivo en minutos desde la medianoche (00:00 → 0, 06:00 → 360). */
  static startMinOfDay() {
    const b = Motor.startDate();
    return b.getHours() * 60 + b.getMinutes();
  }

  /** "HH:MM" → minutos desde la medianoche, o null si no es una hora válida. */
  static hhmm(v) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim());
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return +m[1] * 60 + +m[2];
  }

  /** Minutos → "HH:MM" en formato 24 h (360 → "06:00"). */
  static fmtHHMM(min) {
    min = ((Math.round(min) % 1440) + 1440) % 1440;
    return `${Util.pad(Math.floor(min / 60))}:${Util.pad(min % 60)}`;
  }

  /** Total de minutos de paro programados ese día (un paro negativo resta, es decir, devuelve minutos). */
  static dayParos(mid, d) {
    const e = Motor.dayCfg(mid, d);
    return e && e.paros ? e.paros.reduce((a, p) => a + (+p.min || 0), 0) : 0;
  }

  /**
   * CAPACIDAD DEL DÍA (minutos disponibles para producir)
   *   capacidad = minutos de turno − minutos de paro,  limitada entre 0 y 1.440 (24 h).
   * Un paro negativo aumenta la capacidad, pero nunca por encima de 24 h.
   */
  static capDay(mid, d) {
    return Math.min(1440, Math.max(0, Motor.dayBase(mid, d) - Motor.dayParos(mid, d)));
  }

  /* ══════════════════════════════════════════════════════════════════════════════════════════════════════
   * TIEMPO DE CAMBIO ENTRE ÓRDENES
   *    Se calcula para cada orden a partir de la anterior, en este orden de prioridad:
   *      1. valor digitado en la orden (o.cambio)                                            → 'manual'
   *      2. primera orden de la máquina                                                       → 0
   *      3. regla por familia (Wipes: parámetros "CAMBIO DE FAMILIA / REFERENCIA" de MOVIMIENTOS):
   *           - la fila anterior es un paro, o alguna de las dos no tiene familia            → 0 ('-')
   *           - misma familia (columna FID de DATOS)                                          → m.cambioRef
   *           - distinta familia                                                              → m.cambioFam
   *         Es la columna "TIPO CAMBIO" de MOVIMIENTOS: SI(FID = FID anterior; "REFERENCIA"; "FAMILIA").
   *      4. sin regla por familia: misma referencia → m.mismaRef; matriz A>B; cambio por defecto de la máquina.
   *    La columna de familia es S.campoFamilia (por defecto "FID") para poder usar otra en otras líneas.
   * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Valor de la columna de familia (FID) de una referencia en la máquina, o '' si no tiene. */
  static familiaRef(mid, ref) {
    const c = Motor.findCat(mid, ref);
    if (!c) return '';
    const campo = Util.normName(S.campoFamilia || 'FID');
    const k = Object.keys(c.x || {}).find(l => Util.normName(l) === campo);
    const v = k ? String(c.x[k]).trim() : '';
    return ['', '-', '0', '#N/A', 'N/A'].includes(v.toUpperCase()) ? '' : v;
  }

  /** Si la máquina tiene regla de cambio por familia (minutos de cambio de familia y de referencia). */
  static reglaFamilia(m) {
    return m.cambioFam != null && m.cambioFam !== '' && m.cambioRef != null && m.cambioRef !== '';
  }

  /**
   * Tiempo y tipo de cambio de la orden o.
   * @param prevRef referencia de la orden anterior sin contar paros (regla 4)
   * @param prevO   orden inmediatamente anterior en la secuencia, incluidos paros (regla 3)
   * @returns {{min, tipo: 'manual'|'inicio'|'familia'|'referencia'|'sin cambio'|'misma ref'|'matriz'|'defecto'}}
   */
  static cambioInfo(m, prevRef, ref, o, prevO) {
    if (o.cambio !== undefined && o.cambio !== null && o.cambio !== '') return {min: +o.cambio, tipo: 'manual'};
    if (Motor.reglaFamilia(m)) {
      if (!prevO) return {min: 0, tipo: 'inicio'};
      if (prevO.tipo === 'paro') return {min: 0, tipo: 'sin cambio'}; // después de un paro el Excel no suma cambio
      const fa = Motor.familiaRef(m.id, prevO.ref),
        fb = Motor.familiaRef(m.id, ref);
      if (!fa || !fb) return {min: 0, tipo: 'sin cambio'};
      return fa === fb ? {min: +m.cambioRef, tipo: 'referencia'} : {min: +m.cambioFam, tipo: 'familia'};
    }
    if (!prevRef) return {min: 0, tipo: 'inicio'};
    if (prevRef === ref) return {min: m.mismaRef || 0, tipo: 'misma ref'};
    const v = (S.matriz[m.id] || {})[prevRef + '>' + ref];
    return v != null ? {min: +v, tipo: 'matriz'} : {min: m.cambioDef || 0, tipo: 'defecto'};
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════
   * 2. PRODUCCIÓN REAL (ZP11N, digitada o del Excel)
   * ════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * OP normalizada para cruzar con SAP: quita ".0" de Excel, ceros a la izquierda y sufijos
   * como ".1" o "-2".  Ej.: "0012345678.0" → "12345678";  "12345678-2" → "12345678".
   */
  static opKey(v) {
    let t = String(v ?? '').trim();
    if (!t) return '';
    t = t.replace(/\.0+$/, '');
    const m = /^0*(\d{5,})/.exec(t);
    return m ? m[1] : t.split(/[.\s\-\/]/)[0];
  }

  /** Producción diaria de la ZP11N para una OP: {days: {'aaaa-mm-dd': cajas}, first, last} o null. */
  static zpDays(op) {
    const k = Motor.opKey(op);
    return k && S.zp[k] ? S.zp[k] : null;
  }

  /** ¿Restar las reversiones (valores negativos de la ZP11N) en el CVP? Por defecto no. */
  static cvpNeto() {
    return !!S.cvpNeto;
  }

  /**
   * Producción real de una orden en el día d, en cajas. Prioridad de la fuente:
   *   1. 'man' – digitada a mano en la app (o.real);
   *   2. 'zp'  – ZP11N de SAP (solo para la orden "dueña" de la OP);
   *   3. 'xl'  – el real que traía el Excel importado (solo si la OP no tiene datos en la ZP11N).
   * Devuelve:
   *   v   = producción del día sin negativos (para las cajas producidas por OP);
   *   net = valor neto, con reversiones (para el CVP, igual que el Excel);
   *   src = fuente ('man' | 'zp' | 'neg' | 'xl' | '').
   */
  static realCell(o, d) {
    if (o.real && o.real[d] != null && o.real[d] !== '') {
      const x = +o.real[d] || 0;
      return {v: Math.max(0, x), net: x, src: 'man'};
    }
    const z = !o.op || _opOwner[Motor.opKey(o.op)] === o.id ? Motor.zpDays(o.op) : null; // una OP repetida solo suma una vez
    if (z) {
      const x = z.days[Util.dkey(Motor.dayStart(d))] || 0;
      return {v: x > 0 ? x : 0, net: x, src: x > 0 ? 'zp' : x < 0 ? 'neg' : ''};
    }
    if (o.realX && o.realX[d] != null) {
      const x = +o.realX[d] || 0;
      return {v: Math.max(0, x), net: x, src: 'xl'};
    }
    return {v: 0, net: 0, src: ''};
  }

  /**
   * Regla del domingo de la hoja SECUENCIA del Excel del mes, por máquina: {etiqueta → minutos de CALENDAR el
   * domingo} (360 en casi todas). Se lee una vez del Excel base del mes (en segundo plano) y se guarda en S.xlSec;
   * false si el Excel no tiene hoja SECUENCIA (p. ej. Absorbentes), y entonces no se aplica.
   */
  static xlSecCargar() {
    if (S.xlSec !== undefined || Motor._xlSecLeyendo === S.mes || !window.JSZip || typeof ExportarExcel === 'undefined')
      return;
    const mes = (Motor._xlSecLeyendo = S.mes);
    (async () => {
      let res = false;
      try {
        const buf = await ExportarExcel.getTemplate();
        if (buf) {
          const L = await CrearMaquina.cmLibro(buf);
          const xml = await L.xml('SECUENCIA');
          if (xml) {
            res = {dom: {}};
            // celdas de la columna B (etiqueta de la máquina y "DIA MES") y C (fórmula CALENDAR)
            const B = {},
              Cf = {};
            for (const m of xml.matchAll(/<c r="([BC])(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
              const [, col, row, at, inner = ''] = m;
              if (col === 'B') {
                const v = /<v>([^<]*)<\/v>/.exec(inner),
                  t = /<t[^>]*>([^<]*)<\/t>/.exec(inner);
                let x = t ? t[1] : v ? v[1] : '';
                if (/t="s"/.test(at) && v) x = L.ss[+v[1]] || '';
                B[+row] = String(x).trim();
              } else {
                const fo = /<f[^>]*>([^<]*)<\/f>/.exec(inner);
                if (fo) Cf[+row] = fo[1];
              }
            }
            // filas con la suma de 18 h del domingo en la columna FECHA (fórmulas que contienen 18/24)
            // (la 1.ª orden usa la columna F; las demás, sus propias columnas: pueden traer reglas distintas)
            const f18a = new Set(),
              f18b = new Set();
            for (const m of xml.matchAll(/<c r="([A-Z]+)(\d+)"[^>]*>\s*<f[^>]*>([^<]*)<\/f>/g))
              if (/18\/24/.test(m[3])) (m[1] === 'F' ? f18a : f18b).add(+m[2]);
            const inicios = Object.keys(B)
              .map(Number)
              .filter(r => B[r].toUpperCase() === 'DIA MES' && B[r - 1])
              .sort((a, b) => a - b);
            inicios.forEach((r, i) => {
              const fin = i + 1 < inicios.length ? inicios[i + 1] - 1 : r + 80;
              // CALENDAR del domingo: el valor más repetido de la regla "dom" en las fórmulas del bloque; sin regla
              // (p. ej. Absorbentes) el domingo es un día normal
              const cuenta = {};
              let hayF = false,
                s18a = false,
                s18b = false;
              for (let k = r + 1; k <= fin; k++) {
                if (Cf[k]) hayF = true;
                if (f18a.has(k)) s18a = true;
                if (f18b.has(k)) s18b = true;
                const mm = /&quot;dom&quot;\s*,\s*(\d+)|"dom"\s*,\s*(\d+)/.exec(Cf[k] || '');
                if (mm) cuenta[mm[1] || mm[2]] = (cuenta[mm[1] || mm[2]] || 0) + 1;
              }
              const top = Object.entries(cuenta).sort((x, y) => y[1] - x[1])[0];
              res.dom[B[r - 1].toUpperCase().replace(/\s+/g, '')] = {
                c: top ? +top[0] : hayF ? 1440 : 360,
                s18: top ? s18a : !hayF, // 1.ª orden
                s18b: top ? s18b : !hayF // demás órdenes
              };
            });
          }
        }
      } catch (e) {
        console.warn('SECUENCIA', e);
        res = false;
      }
      if (S.mes !== mes) return;
      S.xlSec = res;
      Motor._xlSecLeyendo = null;
      if (res && typeof Interfaz !== 'undefined') Interfaz.render();
    })();
  }

  /**
   * Fechas de inicio y fin de las órdenes de una máquina con las mismas fórmulas de la hoja SECUENCIA del Excel
   * (columnas OP, FECHA, MOTREF de cada bloque de orden; MOVIMIENTOS toma inicio = MIN(FECHA) + cambio y
   * fin = MAX(FECHA)):
   *   - MOTD = MOT del día (0 → 0,00001); CALENDAR = 1.440, el domingo 360 (según el Excel);
   *   - minutos de cada día = mín(lo que falta, MOTD − lo que usaron las órdenes anteriores ese día);
   *   - FECHA del día siguiente = FECHA + (CALENDAR − usado por las anteriores) / 1440, + 18 h si es domingo;
   *     el día en que termina: FECHA + minutos del día anterior / 1440; si el día anterior no tenía MOT: 06:00.
   * Solo corre las fechas mostradas; la producción por día no cambia.
   */
  static fechasSecuencia(m, list, R) {
    Motor.xlSecCargar();
    const X = S.xlSec;
    if (!X || !list.length) return;
    const nn = v => String(v || '').toUpperCase().replace(/\s+/g, '');
    const Lm = (LINE.machines || []).find(x => x.id === m.id);
    const keys = [m.id, m.nombre].concat((Lm && Lm.alias) || []).map(nn);
    let regla = {c: 360, s18: true, s18b: true}; // CALENDAR del domingo y si la FECHA suma 18 h al llegar al domingo
    for (const k of keys)
      if (X.dom[k] != null)
        regla = typeof X.dom[k] === 'number' ? {c: X.dom[k] || 1440, s18: X.dom[k] > 0, s18b: X.dom[k] > 0} : X.dom[k];
    if (regla.s18b == null) regla.s18b = regla.s18;
    const domC = regla.c;
    if (list.some(o => o.tipo === 'paro' && (+o.horas || 0) < 0)) return; // paro negativo: lo maneja el cálculo
    const N = S.dias,
      EPS = 1e-5,
      DIA = 864e5;
    const D = Array.from({length: N}, (_, d) => {
      const v = Motor.capDay(m.id, d);
      return v > 0 ? v : EPS;
    });
    const esDom = Array.from({length: N}, (_, d) => Motor.dayStart(d).getDay() === 0);
    const C = esDom.map(x => (x ? domC : 1440));
    const domA = esDom.map(x => x && regla.s18), // suma de 18 h en la 1.ª orden
      domB = esDom.map(x => x && regla.s18b); // y en las demás
    const fecha0 = Array.from({length: N}, (_, d) => {
      const t = Motor.dayStart(d);
      return new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    });
    const r0 = R.ord[list[0].id];
    const F0 = r0 && r0.start ? r0.start.getTime() : fecha0[0];
    const usado = Array(N).fill(0); // MOTREF de las órdenes anteriores, por día
    let prev = null; // {act, T, P, rem} de la orden anterior
    const res = [],
      Tall = []; // minutos por día de cada orden

    for (let k = 0; k < list.length; k++) {
      const o = list[k],
        r = R.ord[o.id];
      const M = o.tipo === 'paro' ? (+o.horas || 0) * 60 : r ? r.prodMin || 0 : 0;
      const act = Array(N).fill(false),
        T = Array(N).fill(0),
        P = Array(N).fill(null),
        rem = Array(N).fill(M); // lo que falta al empezar el día (K - L)
      for (let d = 0; d < N; d++) {
        if (d > 0) rem[d] = rem[d - 1] - T[d - 1];
        if (Math.abs(rem[d]) < 1e-7) rem[d] = 0;
        if (k === 0) act[d] = d === 0 || (act[d - 1] && T[d - 1] !== 0);
        else
          act[d] =
            (d > 0 && act[d - 1] && T[d - 1] !== 0) || (Math.abs(usado[d] - D[d]) > 1e-9 && prev.act[d]);
        if (!act[d]) continue;
        const libre = k === 0 ? D[d] : D[d] - usado[d];
        T[d] = Math.max(0, Math.min(rem[d], libre));
        // FECHA
        if (k === 0) {
          if (d === 0) P[d] = F0;
          else if (C[d] > 0 && D[d - 1] === EPS) P[d] = fecha0[d] + 0.25 * DIA;
          else if (P[d - 1] == null) P[d] = null;
          else if (rem[d] === 0) P[d] = P[d - 1] + (T[d - 1] / 1440) * DIA;
          else P[d] = P[d - 1] + (C[d - 1] / 1440) * DIA + (domA[d] ? 0.75 * DIA : 0);
        } else {
          const pSig = d + 1 < N && prev.act[d + 1] ? prev.rem[d + 1] !== 0 : true; // K<>L de la anterior al día siguiente
          // en el Excel la primera condición mira la columna que queda 10 columnas a la izquierda: CALENDAR en el
          // bloque de la 2.ª orden y, desde la 3.ª, la producción del día (PDN DIA) de la orden de dos puestos antes
          const c1 = k === 1 ? C[d] > 0 : Tall[k - 2][d] > 0;
          if (d > 0 && c1 && D[d - 1] === EPS && pSig) P[d] = fecha0[d] + 0.25 * DIA;
          else if (Math.abs(D[d] - prev.T[d]) < 1e-9) P[d] = null;
          else if (M > 0 && rem[d] === M) P[d] = d + 1 < N ? prev.P[d + 1] : null;
          else if (d === 0 || P[d - 1] == null) P[d] = null;
          else if (rem[d] === 0) P[d] = P[d - 1] + (T[d - 1] / 1440) * DIA;
          else P[d] = P[d - 1] + ((C[d - 1] - usado[d - 1]) / 1440) * DIA + (domB[d] ? 0.75 * DIA : 0);
        }
      }
      for (let d = 0; d < N; d++) usado[d] += T[d];
      const vals = P.filter(v => v != null);
      const termina = rem.some((v, d) => act[d] && v === 0);
      res.push({o, r, ini: vals.length ? Math.min(...vals) : null, fin: termina && vals.length ? Math.max(...vals) : null});
      prev = {act, T, P, rem};
      Tall.push(T);
    }
    for (const x of res) {
      const r = x.r;
      if (!r || x.ini == null || x.fin == null || !r.end) continue;
      const cambio = x.o.tipo === 'paro' ? 0 : r.setupMin || 0;
      r.setupStart = new Date(x.ini);
      r.start = new Date(x.ini + cambio * 6e4);
      r.end = new Date(x.fin);
      r.durDias = (r.end - r.start) / DIA;
    }
  }

  /** Calcula todo el programa del mes activo. Se llama en cada render(). */
  static compute() {
    // 3.1 A qué orden pertenece cada OP (la primera que la tenga)
    _opOwner = {};
    for (const o of S.ordenes)
      if (o.op && o.tipo !== 'paro') {
        const k = Motor.opKey(o.op);
        if (!(k in _opOwner)) _opOwner[k] = o.id;
      }
    const N = S.dias; // número de días productivos del programa
    const R = {maq: {}, ord: {}, N};

    for (const m of S.maquinas) {
      // 3.2 Capacidad de cada día y minutos que quedan libres (left) a medida que se programa
      const cap = Array.from({length: N}, (_, d) => Motor.capDay(m.id, d));
      if (N > 0) cap[0] += Motor.preMin(m.id); // 00:00–06:00 del primer día (arranque del programa)
      const left = cap.slice();
      const planU = Array(N).fill(0), // unidades planeadas por día (toda la máquina)
        realU = Array(N).fill(0), // unidades reales por día
        used = Array(N).fill(0); // minutos ocupados por día
      const list = S.ordenes.filter(o => o.maq === m.id); // órdenes de la máquina, en secuencia
      let d = 0, // día en el que va el "cursor" de programación
        prevRef = null, // referencia anterior (para el cambio)
        prevO = null, // orden inmediatamente anterior, incluidos paros (regla de cambio por familia)
        seq = 0;
      /** Avanza el cursor al siguiente día que todavía tenga minutos libres. */
      const adv = () => {
        while (d < N && left[d] <= 1e-9) d++;
      };
      /** Fecha y hora exacta del cursor: inicio del día + minutos ya ocupados ese día. */
      const timeAt = () => (d >= N ? null : new Date(Motor.fillStart(m.id, d).getTime() + (cap[d] - left[d]) * 60000));

      for (const o of list) {
        seq++;
        const paro = o.tipo === 'paro';
        const c = paro ? null : Motor.findCat(m.id, o.ref);
        const r = {
          seq,
          o,
          cat: c,
          warn: [],
          planU: Array(N).fill(0), // unidades planeadas por día
          planC: Array(N).fill(0), // cajas planeadas por día
          setup: Array(N).fill(0), // minutos de cambio por día
          paroDay: Array(N).fill(0), // minutos de paro programado por día
          negDay: Array(N).fill(0) // minutos devueltos por un paro negativo
        };
        r.desc = paro ? o.nota || 'Paro programado' : c ? c.desc : 'Referencia no está en el catálogo';
        r.conteo = c ? c.conteo : 1; // unidades por caja según el catálogo
        // conteo con el que el Excel lleva el real a unidades (columna de conteo del GANTT, si es de esta referencia)
        r.conteoR = o.cx > 0 && String(o.cxRef) === String(o.ref) ? o.cx : r.conteo;
        r.velNom = c ? c.velNom : 0; // velocidad nominal (unidades/min)
        r.velReal = c ? c.velNom * c.me : 0; // velocidad real = nominal × ME
        if (!paro && !c) r.warn.push('La referencia ' + o.ref + ' no existe en el catálogo (Configuración).');
        if (!paro && c && !Motor.findCat(m.id, o.ref, true))
          r.warn.push('La referencia no está configurada para ' + m.nombre + '; se usan datos de ' + c.maq + '.');
        r.units = paro ? 0 : (+o.cajas || 0) * r.conteo; // unidades a producir = cajas × conteo
        if (!paro && c) {
          const lm = ImportarExcel.dxLote(c); // lote mínimo de la hoja DATOS
          if (lm && (+o.cajas || 0) > 0 && +o.cajas < lm)
            r.warn.push(
              `Cantidad programada (${Util.n0(+o.cajas)} cj) menor que el lote mínimo de la hoja DATOS (${Util.n0(lm)}).`
            );
        }

        // 3.3 CAMBIO (o duración del paro programado): consume minutos día por día
        adv();
        r.setupStart = timeAt();
        const ci = paro ? null : Motor.cambioInfo(m, prevRef, o.ref, o, prevO);
        const setupMin = paro ? (+o.horas || 0) * 60 : ci.min;
        r.setupMin = setupMin;
        r.tipoCambio = ci ? ci.tipo : ''; // familia, referencia, manual… (columna "TIPO CAMBIO")
        // S.cambioModo !== 'consume': como las hojas SECUENCIA/MOVIMIENTOS del Excel, el cambio NO consume minutos de
        // máquina; solo corre la fecha de inicio mostrada (FECHA INICIAL = inicio + cambio). Es el modo por defecto.
        const cambioSoloFecha = !paro && S.cambioModo !== 'consume';
        let rem = cambioSoloFecha ? 0 : setupMin; // minutos que faltan por ubicar
        while (rem > 1e-9) {
          adv();
          if (d >= N) break; // se acabó el mes
          const t = Math.min(rem, left[d]); // lo que cabe en este día
          left[d] -= t;
          rem -= t;
          (paro ? r.paroDay : r.setup)[d] += t;
          used[d] += t;
        }
        let overflow = rem; // lo que no cupo en el mes

        // 3.4 PARO NEGATIVO: devuelve tiempo productivo hacia atrás, así la orden siguiente se adelanta
        //     y se superpone con la anterior (así lo maneja el Excel del programa).
        if (paro && setupMin < 0) {
          let back = -setupMin; // minutos a devolver
          if (d >= N) {
            d = N - 1;
          }
          while (back > 1e-9) {
            const u = cap[d] - left[d], // minutos ocupados en el día d
              g = Math.min(back, u); // lo que se puede liberar ese día
            left[d] += g;
            used[d] -= g;
            r.negDay[d] += g;
            back -= g;
            if (back > 1e-9) {
              if (d === 0) break; // no se puede retroceder antes del inicio del mes
              d--;
            }
          }
          r.negMin = -setupMin;
          r.negSobra = back > 1e-9 ? back : 0; // minutos que no se pudieron devolver
          r.warn.push(
            `Paro negativo de ${Util.fH(-setupMin)}: adelanta todas las órdenes siguientes de ${m.nombre}; la siguiente orden arranca antes de que termine la anterior (se superponen).` +
              (r.negSobra
                ? ` ${Util.fH(r.negSobra)} no se pudieron descontar porque llegan antes del inicio del mes.`
                : '')
          );
          r.start = new Date(Motor.fillStart(m.id, d).getTime() + (cap[d] - left[d]) * 60000);
          r.end = r.setupStart;
          r.prodMin = 0;
          r.overflowMin = 0;
          r.durDias = -(r.negMin - r.negSobra) / 1440; // duración negativa, en días
          if (!paro) prevRef = o.ref;
          prevO = o;
          R.ord[o.id] = r;
          r.realC = Array(N).fill(0);
          r.realN = Array(N).fill(0);
          r.realSrc = Array(N).fill('');
          r.prodC = 0;
          r.prodU = 0;
          r.negC = 0;
          r.dif = 0;
          r.hasReal = false;
          r.cumpProd = 0;
          r.cumpTiempo = 0;
          r.estado = 'paro';
          r.realStart = r.realEnd = null;
          r.durReal = null;
          continue;
        }

        // 3.5 PRODUCCIÓN:  minutos = unidades / velocidad real; se reparte en los días con capacidad libre
        adv();
        r.start = paro ? r.setupStart : timeAt(); // inicio programado (después del cambio)
        if (cambioSoloFecha && r.start && setupMin) r.start = new Date(r.start.getTime() + setupMin * 6e4); // como el Excel
        const prodMin = paro ? 0 : r.velReal > 0 ? r.units / r.velReal : 0;
        if (!paro && r.units > 0 && r.velReal <= 0)
          r.warn.push('Velocidad real = 0: revise ME y velocidad nominal en Configuración.');
        r.prodMin = prodMin;
        rem = prodMin;
        while (rem > 1e-9) {
          adv();
          if (d >= N) break;
          const t = Math.min(rem, left[d]); // minutos de producción en este día
          left[d] -= t;
          rem -= t;
          const u = t * r.velReal; // unidades producidas en esos minutos
          r.planU[d] += u;
          r.planC[d] += u / r.conteo; // en cajas
          planU[d] += u;
          used[d] += t;
        }
        overflow += rem;
        r.overflowMin = overflow > 1e-6 ? overflow : 0;
        r.end = r.overflowMin ? null : timeAt(); // fin programado (null si no alcanza en el mes)
        if (r.overflowMin)
          r.warn.push('No alcanza en el horizonte: faltan ' + Util.fH(r.overflowMin) + ' de producción.');
        // la primera orden de la máquina va con la fecha de arranque del programa (el 1 a las 00:00), aunque los
        // primeros días no tengan MOT y la producción empiece después (p. ej. el 03 a las 06:00): el cálculo de
        // la producción y del fin no cambia
        if (seq === 1 && r.start) {
          const a0 = new Date(Motor.dayStart(0).getTime() - Motor.arranqueMin() * 6e4);
          if (r.start > a0) {
            r.start = a0;
            r.setupStart = a0;
          }
        }
        r.durDias = r.start && r.end ? (r.end - r.start) / 864e5 : null;

        // 3.6 REAL: producción de cada día y primer/último día con producción
        r.realC = Array(N).fill(0); // cajas reales por día (sin negativos)
        r.realN = Array(N).fill(0); // cajas netas por día (con reversiones)
        r.realSrc = Array(N).fill(''); // fuente de cada día
        let first = -1, // primer día con producción
          last = -1; // último día con producción
        r.negC = 0; // total de reversiones (negativo)
        for (let i = 0; i < N; i++) {
          const rc = Motor.realCell(o, i);
          r.realC[i] = rc.v;
          r.realN[i] = rc.net;
          r.realSrc[i] = rc.src;
          if (rc.v > 0) {
            if (first < 0) first = i;
            last = i;
          }
          if (rc.net < 0) r.negC += rc.net;
          realU[i] += (Motor.cvpNeto() ? rc.net : rc.v) * r.conteoR; // real de la máquina en unidades
        }
        r.prodC = r.realC.reduce((a, b) => a + b, 0); // cajas producidas
        if (Motor.cvpNeto() && r.negC < 0) r.prodC = Math.max(0, r.prodC + r.negC); // neto de reversiones = “Total producido” de SAP
        r.prodU = r.prodC * r.conteoR;

        // 3.7 FECHAS REALES de inicio y fin. Fuentes posibles:
        //   a) ZP11N con hora exacta (first/last)                          → fecha exacta;
        //   b) solo producción por día                                      → se ESTIMA:
        //        inicio = fin del primer día − minutos que tomó lo producido ese día
        //        fin    = inicio del último día + minutos que tomó lo producido ese día
        //        (minutos = cajas × conteo / velocidad real);
        //   c) BD (MB51) de SAP, con la fecha del primer y último movimiento → reemplaza a (a)/(b)
        //      según la opción "fuente de fechas" (auto / est / bd).
        const z = Motor.zpDays(o.op),
          bx = o.op && !paro ? DatosSap.bdIndex()[Motor.opKey(o.op)] : null;
        r.bdStart = bx ? Util.serialToLocal(bx.min) : null;
        r.bdEnd = bx ? Util.serialToLocal(bx.max) : null;
        if (z && z.first && z.last && !/T00:00$/.test(z.last) && first >= 0 && !Object.keys(o.real || {}).length) {
          r.realStart = new Date(z.first);
          r.realEnd = new Date(z.last);
          r.realEst = false;
        } else if (first >= 0) {
          const minF = r.velReal > 0 ? (r.realC[first] * r.conteo) / r.velReal : 0,
            minL = r.velReal > 0 ? (r.realC[last] * r.conteo) / r.velReal : 0;
          r.realStart = new Date(
            Motor.dayStart(first).getTime() + Math.max(0, Motor.capDay(m.id, first) - minF) * 60000
          );
          r.realEnd = new Date(
            Motor.dayStart(last).getTime() +
              (minL ? Math.min(minL, Motor.capDay(m.id, last)) : Motor.capDay(m.id, last)) * 60000
          );
          r.realEst = true; // fechas estimadas
        } else {
          r.realStart = null;
          r.realEnd = null;
        }
        r.estStart = r.realStart; // se guardan las estimadas por si la BD las reemplaza
        r.estEnd = r.realEnd;
        r.estFlag = r.realEst;
        const ff = S.fuenteFechas || 'auto';
        if (bx && ff !== 'est') {
          r.realStart = r.bdStart;
          r.realEnd = r.bdEnd;
          r.realEst = false;
          r.realSrc2 = 'bd';
        } else if (ff === 'bd') {
          r.realStart = null;
          r.realEnd = null;
        }
        r.durReal = r.realStart && r.realEnd ? (r.realEnd - r.realStart) / 864e5 : null;

        // 3.8 CUMPLIMIENTO de la orden
        //   diferencia          = cajas programadas − cajas producidas
        //   cumple en cantidad  si |diferencia| ≤ 10 % de lo programado
        //   cumple en tiempo    si el fin real queda a menos de 12 h (0,5 días) del fin programado
        //                       (solo cuenta el atraso: terminar antes siempre cumple, como la hoja S.A)
        //   estado: 'prog' sin real · 'proc' en proceso · 'comp' completa (≥ 90 % de lo programado)
        r.dif = (+o.cajas || 0) - r.prodC;
        r.hasReal = r.prodC > 0;
        r.cumpProd = !paro && +o.cajas > 0 && Math.abs(r.dif) / +o.cajas <= 0.1 ? 1 : 0;
        r.cumpTiempo =
          r.realEnd && r.end && (r.realEnd - r.end) / 864e5 < 0.5 ? 1 : 0;
        r.estado = paro ? 'paro' : !r.hasReal ? 'prog' : r.prodC >= 0.9 * +o.cajas ? 'comp' : 'proc';
        if (!paro) prevRef = o.ref;
        prevO = o;
        R.ord[o.id] = r;
      }

      // 3.8b FECHAS COMO LA HOJA SECUENCIA DEL EXCEL (modo "como el Excel"): mismas reglas de las columnas FECHA,
      //      incluida la del domingo (CALENDAR = 360 y +18 h al llegar al domingo)
      if (S.cambioModo !== 'consume') Motor.fechasSecuencia(m, list, R);

      // 3.9 PLAN DEL EXCEL: mientras la secuencia de la máquina sea la misma que trajo el Excel
      //     (misma "firma" planSig), se usa el plan diario y las fechas del Excel en lugar de las
      //     calculadas, para que el programa coincida exactamente con el del archivo.
      const PX = S.planX && S.planX[m.id];
      // S.planFuente === 'app': se ignora el plan del Excel y todo sale del cálculo propio (MOT, velocidades, cambios)
      const pxOk = S.planFuente !== 'app' && !!(PX && PX.sig && PX.sig === ImportarExcel.planSig(S, m.id));
      let ordOk = false,
        salto = false; // el Excel trae una fecha hacia atrás entre referencias
      if (pxOk) {
        // unidades por día según el plan por orden del Excel
        const ou = Array(N).fill(0);
        for (const o of list) {
          const x = PX.ord[o.id];
          if (!x || o.tipo === 'paro') continue;
          const r = R.ord[o.id];
          for (let i = 0; i < N; i++) ou[i] += (x.c[i] || 0) * r.conteo;
        }
        // ¿cuadra con el total diario del Excel? (tolerancia: 1 unidad o 1 %). Se aceptan hasta 3 días distintos.
        const bad = PX.dia
          ? PX.dia.filter((v, i) => Math.abs((v || 0) - ou[i]) > Math.max(1, 0.01 * (v || 0))).length
          : 0;
        ordOk = bad <= 3;
        // las fechas del Excel no pueden ir hacia atrás entre referencias: si una orden empieza antes de que
        // termine la anterior (sin un paro negativo de por medio), las fechas de la máquina salen del cálculo
        if (ordOk) {
          let finPrev = null,
            prevTxt = '';
          for (const o of list) {
            const x = PX.ord[o.id];
            if (o.tipo === 'paro') {
              if ((+o.horas || 0) < 0) finPrev = null; // un paro negativo sí puede adelantar la siguiente
              continue;
            }
            if (!x || !x.ini || !x.fin) continue;
            const ini = Util.parseLocal(x.ini),
              fin = Util.parseLocal(x.fin);
            if (finPrev && ini < finPrev - 6e4) {
              ordOk = false;
              salto = true;
              const r = R.ord[o.id];
              r.warn.push(
                `El Excel traía esta orden empezando el ${Util.fdt(ini)}, antes de que terminara la anterior (${prevTxt}). Las fechas de ${m.nombre} se calculan en la app.`
              );
              R.saltosExcel = (R.saltosExcel || 0) + 1;
              break;
            }
            finPrev = fin;
            prevTxt = `${o.ref} terminaba el ${Util.fdt(fin)}`;
          }
        }
        // órdenes que no estaban en el Excel (p. ej. agregadas desde la ZP11N): sin plan
        for (const o of list)
          if (!PX.ord[o.id]) {
            const r = R.ord[o.id];
            r.planC = Array(N).fill(0);
            r.planU = Array(N).fill(0);
            r.start = null;
            r.end = null;
            r.durDias = null;
            r.overflowMin = 0;
            r.warn = r.warn
              .filter(w => !/horizonte/.test(w))
              .concat([
                o.fuente === 'zp'
                  ? 'OP agregada desde la ZP11N: no hace parte del plan del Excel.'
                  : 'Orden fuera del plan del Excel.'
              ]);
          }
        // plan y fechas del Excel por orden (el inicio del cambio queda entre el fin de la anterior y el inicio)
        let finAnt = null;
        if (ordOk)
          for (const o of list) {
            const x = PX.ord[o.id];
            if (!x) continue;
            const r = R.ord[o.id];
            if (o.tipo !== 'paro') {
              r.planC = Array.from({length: N}, (_, i) => x.c[i] || 0);
              r.planU = r.planC.map(v => v * r.conteo);
            }
            if (x.ini && x.fin && x.fin >= x.ini) {
              r.start = Util.parseLocal(x.ini);
              r.end = Util.parseLocal(x.fin);
              if (o.tipo !== 'paro') {
                const ss = new Date(r.start.getTime() - (r.setupMin || 0) * 6e4);
                r.setupStart = finAnt && ss < finAnt ? new Date(Math.min(+finAnt, +r.start)) : ss;
              } else r.setupStart = r.start;
              finAnt = (+o.horas || 0) < 0 ? null : r.end;
              r.overflowMin = 0;
              r.warn = r.warn.filter(w => !/horizonte/.test(w));
            }
            r.durDias = r.start && r.end ? (r.end - r.start) / 864e5 : null;
            // cumplimiento en tiempo con el fin del Excel (mismo criterio de 3.8)
            r.cumpTiempo =
              r.realEnd && r.end && (r.realEnd - r.end) / 864e5 < 0.5
                ? 1
                : 0;
          }
        if (!salto) {
          const src = PX.dia || ou;
          for (let i = 0; i < N; i++) planU[i] = src[i] || 0;
        }
      }

      // 3.10 OCUPACIÓN DEL MES (desde el primer día del programa hasta el fin del mes; sin los días de traslape del
      //      mes siguiente). Los paros de la secuencia no son tiempo disponible para producir:
      //        disponible = MOT del día − paros programados de la secuencia (un paro negativo devuelve minutos)
      //        ocupado    = producción + cambios
      //        ocupación  = ocupado ÷ disponible
      let fm = -1;
      for (let i = 0; i < N; i++) if (Motor.inMonth(i)) fm = i;
      const enMes = i => i <= fm,
        sum = (arr, f = enMes) => arr.reduce((a, v, i) => a + (f(i) ? v : 0), 0);
      const paroD = Array(N).fill(0),
        setD = Array(N).fill(0);
      for (const o of list) {
        const r = R.ord[o.id];
        for (let i = 0; i < N; i++) {
          paroD[i] += (r.paroDay[i] || 0) - (r.negDay[i] || 0);
          setD[i] += r.setup[i] || 0;
        }
      }
      // el mes termina a las 00:00 del día 1 siguiente (allí arranca el programa del mes siguiente): del último día
      // del mes solo cuentan los minutos que caben antes de esa hora
      const capC = cap.slice(),
        usedC = used.slice();
      if (fm >= 0) {
        const hasta = Motor.dayStart(fm + 1).getTime() - Motor.arranqueMin() * 6e4,
          corteMin = Math.max(0, (hasta - Motor.fillStart(m.id, fm).getTime()) / 6e4);
        const u0 = usedC[fm];
        capC[fm] = Math.min(capC[fm], corteMin);
        usedC[fm] = Math.min(usedC[fm], corteMin);
        const f = u0 > 0 ? usedC[fm] / u0 : 1;
        paroD[fm] *= f;
        setD[fm] *= f;
      }
      const capMes = sum(capC),
        paroMes = sum(paroD),
        setupMes = sum(setD),
        usedMes = sum(usedC),
        prodMes = Math.max(0, usedMes - paroMes - setupMes),
        dispMes = Math.max(0, capMes - paroMes);

      // 3.11 Resumen de la máquina
      R.maq[m.id] = {
        ocup: {
          cap: capMes, // MOT disponible del mes (minutos)
          paro: paroMes, // paros programados de la secuencia
          disp: dispMes, // disponible para producir
          prod: prodMes, // minutos de producción
          cambio: setupMes, // minutos de cambio
          libre: Math.max(0, dispMes - prodMes - setupMes),
          traslape: Math.max(0, sum(used, () => true) - usedMes), // minutos programados después del fin de mes (00:00)
          pct: dispMes > 0 ? (prodMes + setupMes) / dispMes : 0
        },
        id: m.id,
        cap, // minutos disponibles por día
        used, // minutos ocupados por día
        planU, // unidades planeadas por día
        realU, // unidades reales por día
        n: list.filter(o => o.tipo !== 'paro').length, // órdenes de referencias (los paros no son órdenes)
        nParos: list.filter(o => o.tipo === 'paro').length,
        // de dónde sale el plan: 'excel' (por orden), 'excel-tot' (solo total diario), 'app-mod' (secuencia cambiada), 'app'
        planSrc: pxOk && !salto ? (ordOk ? 'excel' : 'excel-tot') : PX && !salto && S.planFuente !== 'app' ? 'app-mod' : 'app',
        cajas: list.reduce((a, o) => a + (o.tipo === 'paro' ? 0 : +o.cajas || 0), 0), // cajas programadas
        prodC: list.reduce((a, o) => a + R.ord[o.id].prodC, 0), // cajas producidas
        capTot: cap.reduce((a, b) => a + b, 0),
        usedTot: used.reduce((a, b) => a + b, 0),
        fin: list.reduce((mx, o) => {
          const e = R.ord[o.id].end;
          return e && (!mx || e > mx) ? e : mx;
        }, null), // fin programado de la última orden
        overflow: list.some(o => R.ord[o.id].overflowMin > 0) // alguna orden no alcanza en el mes
      };
    }
    return R;
  }
}

/** OP → id de la primera orden que la usa. Si una OP se repite en el programa, solo esa orden recibe la ZP11N. */
let _opOwner = {};

/* ════════════════════════════════════════════════════════════════════════════════════════════
 * 3. CÁLCULO DEL PROGRAMA  →  C = compute()
 *
 *     Para cada máquina se recorren sus órdenes EN ORDEN DE SECUENCIA y se van "llenando" los
 *     minutos disponibles de cada día, como un balde por día:
 *
 *    día:        0      1      2      3
 *    capacidad: 1440   1440    960   1440      (minutos)
 *    orden A:   [cambio][── producción ──]
 *    orden B:                  [cambio][── producción ──] …
 *
 *     - Primero se consume el CAMBIO (o las horas del paro programado).
 *     - Luego la PRODUCCIÓN:  minutos = unidades / velocidad real
 *           unidades       = cajas × conteo (unidades por caja)
 *           velocidad real = velocidad nominal × ME (eficiencia), en unidades por minuto
 *     - Lo que no cabe en el mes queda como "desborde" (overflowMin) y la orden no tiene fin.
 *
 *     Resultado:
 *       C.ord[idOrden] = inicio/fin programado, plan diario (planC cajas, planU unidades),
 *                        real diario (realC), fechas reales, cumplimiento y avisos.
 *       C.maq[idMáquina] = capacidad, minutos usados, plan y real por día, totales.
 * ════════════════════════════════════════════════════════════════════════════════════════════ */

/** Resultado del último cálculo (lo leen todas las vistas). */
let C = null;
