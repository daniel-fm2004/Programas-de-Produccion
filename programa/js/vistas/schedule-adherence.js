/**
 * @modulo vistas/schedule-adherence.js
 *
 * Schedule Adherence semana a semana (cortes martes 06:00 por defecto) y seguimiento diario: niveles
 * general/familia/máquina, meta, alertas "Ojo planta", fotos diarias y descarga.
 *
 * Define: SA_ARBOL, saN1Options, saN2Options, saTieneN2, SA_DOW, saCfg, saCierres, saWeeks, saSel, saEval,
 *         saEstado, saCuenta, saStats, pctOf, saSer, saDes, saMeta, saCutDia, saResumen, saNivel, saNiveles,
 *         saMsgNivel, saCerrar, saFotoDia, saChart, SA_EST, renderSA, saDownload, saAlertas, saSemanaCelda,
 *         saExtraPicker
 * Usa:    configuracion-linea.js, excel/xml-plantilla.js, interfaz/render.js, nucleo/estado.js,
 *         nucleo/motor.js, nucleo/utilidades.js, vistas/arbol-perdidas.js, vistas/cumplimiento.js
 */
'use strict';

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. SEMANAS DEL SCHEDULE ADHERENCE
 *    El mes se divide en semanas que terminan en un "corte" (por defecto MARTES 06:00, configurable).
 *    Si la primera o la última semana dura menos de 4 días, se une a la vecina.
 *    Estado de cada semana: futura · en curso · lista (ya pasó el corte) · cerrada (se guardó su foto).
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Días de la semana completos (para elegir el día de corte). */
/**
 * Árbol de pérdidas del Schedule Adherence (hoja "Arbol de pérdidas" del archivo SCHEDULE AHDERENCE):
 * [nivel 1, [[nivel 2, [nivel 3 de la lista…]], …]]. En la app el nivel 1 y el 2 se eligen de esta lista y el
 * nivel 3 sale de PLAIN (causa con más minutos de la orden).
 */
const SA_ARBOL = [
  [
    'Razones de producción',
    [
      [
        'Relacionado con el operador',
        ['Falta de personal', 'Personal no calificado', 'Orden de producción incorrecta activada']
      ],
      [
        'Diferencia en la producción de la máquina',
        [
          'Tasa de producción mayor a la esperada',
          'Tasa de producción menor a la esperada',
          'Producción desequilibrada entre dos líneas'
        ]
      ],
      [
        'Relacionado con el turno',
        [
          'Turno no capacitado',
          'Cambio de formato programado por tiempo',
          'Primera producción de un nuevo producto',
          'Cambios de turno'
        ]
      ],
      [
        'Cambios de formato planificados',
        [
          'Reconfiguración de tamaño (también puede ser “reajuste de formato” según contexto)',
          'Reconfiguración de producto en horario fijo',
          'Próxima reconfiguración de tamaño'
        ]
      ],
      ['Avería / Falla', ['Seguridad', 'Problema mecánico', 'Automatización', 'Proceso']],
      ['Corte de energía', []],
      ['Bloqueo por calidad', []],
      ['Problema en parámetros de proceso', []],
      ['Intervención de mantenimiento', []],
      ['Solicitud de producción', []],
      ['Plan de trabajo de máquina omitiendo fin de semana', []]
    ]
  ],
  [
    'Razones de materiales',
    [
      [
        'Entrega de material faltante',
        ['Entrega insuficiente', 'Dentro del margen del proveedor', 'No se entregó material']
      ],
      [
        'Calidad incorrecta',
        ['Debido al proveedor', 'Debido al almacén de materia prima (RM WH)', 'Brillo', 'Concentración']
      ],
      ['Entrega tardía de material', []],
      ['Problemas en almacén de materia prima (RM)', []],
      ['Estrategia de consumo (use up) +/-', []],
      ['Ajustes de inventario / problema de exactitud', []],
      ['Sin pulpa', ['RP1', 'RP2', 'Material virgen']]
    ]
  ],
  [
    'Razones de mercado',
    [
      ['Cambios en la demanda +/-', []],
      ['Error de planificación de la demanda (DP)', []],
      ['Pronósticos tardíos de reacondicionamiento', []]
    ]
  ],
  [
    'Operación logística',
    [
      ['Paletización', []],
      ['Capacidad de almacén', []],
      ['Asignación incorrecta', []],
      ['Órdenes combinadas', []],
      ['Ajuste de pallet completo', ['N/A']],
      ['Problema con AGV (vehículo guiado automáticamente)', []],
      ['Problema con grúa (crane) (posible corrección de “Krain”)', []],
      ['Almacén lleno', []]
    ]
  ],
  [
    'Actividades de iniciativa',
    [
      ['Planificación de pruebas / ensayos', ['Orden de prueba', 'Orden anterior a la orden de prueba']],
      ['Duración de las pruebas +/-', []],
      ['Arranque después de prueba/proyecto', []],
      ['Problemas de RI (puede mantenerse así si es acrónimo interno)', []],
      ['Otras actividades de proyecto', []]
    ]
  ],
  ['Errores de planificación de producción (PP)', []],
  ['Efecto dominó', [['N/A', []]]],
  ['Otros', [['Problemas de TS / del sistema', []]]],
  ['N/A', []]
];

/** Opciones del nivel 1 del S.A. */
function saN1Options(sel) {
  let h = `<option value="">—</option>`;
  for (const [n1] of SA_ARBOL) h += `<option value="${esc(n1)}" ${sel === n1 ? 'selected' : ''}>${esc(n1)}</option>`;
  if (sel && !SA_ARBOL.some(x => x[0] === sel)) h += `<option selected>${esc(sel)}</option>`;
  return h;
}

/** Opciones del nivel 2 del S.A según el nivel 1 (con el nivel 3 de la lista como ayuda). */
function saN2Options(n1, sel) {
  const L = (SA_ARBOL.find(x => x[0] === n1) || [null, []])[1];
  let h = `<option value="">—</option>`;
  for (const [n2, n3] of L)
    h += `<option value="${esc(n2)}" ${sel === n2 ? 'selected' : ''} title="${esc(n3.join(' · '))}">${esc(n2)}</option>`;
  if (sel && !L.some(x => x[0] === sel)) h += `<option selected>${esc(sel)}</option>`;
  return h;
}

/** ¿El nivel 1 tiene nivel 2 en la lista? */
const saTieneN2 = n1 => !!(SA_ARBOL.find(x => x[0] === n1) || [null, []])[1].length;

const SA_DOW = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/**
 * Configuración del S.A del mes (la crea con valores por defecto): dow = día del corte (2 = martes), hora =
 * 6, regla = "fin", meta.
 */
function saCfg() {
  S.saCfg = S.saCfg || {};
  const c = S.saCfg;
  if (c.dow == null) c.dow = 2;
  if (c.hora == null) c.hora = 6;
  if (!c.regla) c.regla = 'fin';
  if (!c.cortes) c.cortes = {}; // { W1: 'AAAA-MM-DD' } último día de producción incluido en la semana (ajuste manual)
  if (!c.mover) c.mover = {}; // { idOrden: 'W2' } orden forzada a una semana (sale de las demás)
  if (!c.extra) c.extra = {}; // { W2: [idOrden, …] } orden agregada a una semana además de la suya
  return c;
}

/** Fotos semanales guardadas (semana → órdenes evaluadas al cierre). */
const saCierres = () => (S.saCierres = S.saCierres || {});

/**
 * Semanas del mes entre cortes (ver sección 1).
 * @returns [{w: "W1", a: inicio, b: fin (corte), k: clave, estado}]
 */
function saWeeks() {
  const c = saCfg();
  const m0 = mesRef();
  const y = m0.getFullYear(),
    mo = m0.getMonth();
  const ini = new Date(y, mo, 1, c.hora),
    fin = new Date(y, mo + 1, 1, c.hora);
  const cuts = [];
  for (let d = new Date(ini); d < fin; d.setDate(d.getDate() + 1))
    if (d.getDay() === c.dow && d > ini) cuts.push(new Date(d));
  const pts = [ini, ...cuts, fin];
  // primera semana de menos de 4 días: se une a la siguiente
  if (pts.length > 2 && (pts[1] - pts[0]) / 864e5 < 4) pts.splice(1, 1);
  // última semana de menos de 4 días: se une a la anterior
  if (pts.length > 2 && (pts[pts.length - 1] - pts[pts.length - 2]) / 864e5 < 4) pts.splice(pts.length - 2, 1);
  // la clave de la semana (fotos, seguimiento diario) se toma ANTES del ajuste manual, para que mover un corte
  // no deje huérfanas las fotos de la semana siguiente
  const keys = pts.slice(0, -1).map((a, i) => 'W' + (i + 1) + '|' + dkey(a));
  // ajuste manual del corte: "producción incluida hasta el día X" → la semana termina al inicio del día X + 1
  for (let i = 1; i < pts.length - 1; i++) {
    const ov = c.cortes['W' + i];
    if (!ov) continue;
    const [yy, mm, dd] = ov.split('-').map(Number);
    const b = new Date(yy, mm - 1, dd + 1, c.hora);
    if (b > pts[i - 1] && b < pts[i + 1]) pts[i] = b; // solo si queda entre el inicio de la semana y el corte siguiente
  }
  const now = new Date();
  return pts.slice(0, -1).map((a, i) => {
    const b = pts[i + 1],
      w = 'W' + (i + 1),
      k = keys[i];
    return {
      w,
      a,
      b,
      k,
      ajustada: !!c.cortes[w],
      estado: saCierres()[k] ? 'cerrada' : b <= now ? 'lista' : a <= now ? 'curso' : 'futura'
    };
  });
}

/**
 * Semana que se muestra: la elegida, la que está en curso o la última que ya llegó a su corte.
 * qué semana se muestra: la elegida, o la última que ya llegó a su corte
 */
function saSel() {
  const ws = saWeeks();
  const w =
    ws.find(x => x.w === UI.saW) ||
    ws.find(x => x.estado === 'curso') ||
    [...ws].reverse().find(x => x.estado !== 'futura') ||
    ws[0] ||
    null;
  return {ws, w};
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 2. EVALUACIÓN DE CADA ORDEN
 *    Entra a la semana la orden cuyo FIN PROGRAMADO cae dentro de la semana (otras reglas opcionales:
 *    "fin programado o fin real", o "se cruza con la semana"). En Absorbentes y Wipes solo órdenes con OP.
 *    Con la producción de los días COMPLETOS antes del corte (N-1):
 *       cumple cantidad (cq)  si |cajas programadas − cajas producidas| ÷ programadas ≤ 10 %
 *       cumple tiempo  (ct)   si el fin real queda a menos de 12 h del fin programado
 *       S.A de la orden = 1 solo si cumple las dos.
 *    Estado al corte:
 *       cumple / incumple  → ya terminó (incumple también si pasaron 12 h de su fin programado y no ha terminado)
 *       en riesgo           → vence en menos de 24 h, debía arrancar hace 12 h y no lo ha
 *                           hecho, o arrancó > 12 h tarde
 *       pendiente           → aún a tiempo
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Evalúa las órdenes de una semana al corte (ver sección 2).
 * @param A, B   inicio y fin de la semana
 * @param cutIn  momento del corte (por defecto, el fin de la semana o ahora si todavía no llega)
 * @returns filas por orden: plan, real, dif, fechas programadas (ps, pe) y reales (rs, re), cq, ct, sa,
 *   estado y motivo
 */
function saEval(A, B, cutIn, wn) {
  const c = saCfg(),
    now = new Date(),
    cut = cutIn || (B < now ? B : now),
    rows = [];
  for (const o of S.ordenes) {
    if (o.tipo === 'paro' || !(+o.cajas > 0) || (LINE.tipo !== 'TAMPONES' && !o.op)) continue;
    const r = C.ord[o.id];
    if (!r || !r.end) continue;
    const ps = r.start,
      pe = r.end;
    let rs = r.realStart,
      re = r.realEnd;
    const inR = d => d && d >= A && d < B;
    const ok =
      c.regla === 'fin' // regla para que la orden entre a la semana
        ? inR(pe)
        : c.regla === 'finoreal'
          ? inR(pe) || inR(re)
          : (ps < B && pe >= A) || (rs && re && rs < B && re >= A);
    // ajustes manuales por semana: una orden movida solo cuenta en su semana destino; una orden extra se suma
    const mv = wn && c.mover[o.id],
      ex = wn && !mv && !ok && (c.extra[wn] || []).includes(o.id);
    if (wn && mv ? mv !== wn : !ok && !ex) continue;
    let real = 0,
      neg = 0;
    for (let i = 0; i < r.realC.length; i++)
      if (dayStart(i).getTime() + 864e5 <= cut.getTime() + 6e4) {
        real += r.realC[i];
        if (r.realN[i] < 0) neg += r.realN[i];
      } // N-1: solo días completos antes del corte
    if (cvpNeto() && neg < 0) real = Math.max(0, real + neg);
    let lim = 0;
    for (let i = 0; i < r.realC.length; i++) {
      const e = dayStart(i).getTime() + 864e5;
      if (e <= cut.getTime() + 6e4) lim = e; // lim = fin del último día completo antes del corte
    }
    // fechas reales posteriores al último día completo no cuentan todavía
    if (rs && rs.getTime() >= lim) rs = null;
    if (re && re.getTime() >= lim) re = null;
    if (!rs) real = 0;
    const plan = +o.cajas,
      dif = plan - real;
    const cq = Math.abs(dif) / plan <= 0.1 ? 1 : 0; // cantidad: ±10 %
    const ct = re && pe && (LINE.tiempo1 ? re - pe : Math.abs(re - pe)) / 864e5 < 0.5 ? 1 : 0; // tiempo: menos de 12 h
    const x = {
      id: o.id,
      maq: o.maq,
      op: o.op || '',
      ref: o.ref,
      desc: r.desc,
      conteo: r.conteo || 0,
      conteoR: r.conteoR || r.conteo || 0,
      plan,
      real,
      dif,
      ps,
      pe,
      rs,
      re,
      cq,
      ct,
      sa: cq && ct ? 1 : 0,
      enCurso: !re && real > 0,
      off: !!o.saOff,
      ajuste: mv ? 'movida' : ex ? 'extra' : ''
    };
    Object.assign(x, saEstado(x, cut));
    rows.push(x);
  }
  rows.sort(
    (a, b) => S.maquinas.findIndex(m => m.id === a.maq) - S.maquinas.findIndex(m => m.id === b.maq) || a.pe - b.pe
  );
  return rows;
}

/**
 * Estado de una orden al corte (ver sección 2): cumple / incumple / riesgo / pendiente, con el motivo en
 * texto y, si aplica, las horas de atraso.
 */
function saEstado(x, cut) {
  const H = 36e5,
    t = cut.getTime();
  if (x.re)
    return x.sa
      ? {est: 'cumple', why: x.ct ? '' : ''}
      : {
          est: 'incumple',
          why:
            !x.cq && !x.ct
              ? 'cantidad y tiempo'
              : !x.cq
                ? `cantidad (${pct(x.plan ? x.real / x.plan : 0)})`
                : `tiempo (${((x.re - x.pe) / H > 0 ? '+' : '') + n1((x.re - x.pe) / H)} h)`
        };
  const pe = x.pe.getTime();
  // pasaron 12 h de su fin programado y no ha terminado
  if (pe + 12 * H <= t)
    return {
      est: 'incumple',
      why: `debía terminar el ${fdt(x.pe)} y no ha terminado (${pct(x.plan ? x.real / x.plan : 0)})`,
      atrasoH: (t - pe) / H
    };
  // vence en las próximas 24 h
  if (pe < t + 24 * H) return {est: 'riesgo', why: `vence el ${fdt(x.pe)}; lleva ${pct(x.plan ? x.real / x.plan : 0)}`};
  if (!x.rs && x.ps.getTime() + 12 * H <= t)
    return {
      est: 'riesgo',
      why: `debía arrancar el ${fdt(x.ps)} y no registra producción`,
      atrasoH: (t - x.ps.getTime()) / H
    };
  if (x.rs && x.rs - x.ps > 12 * H)
    return {est: 'riesgo', why: `arrancó ${n1((x.rs - x.ps) / H)} h tarde`, atrasoH: (x.rs - x.ps) / H};
  return {est: x.rs ? 'pendiente' : 'pendiente', why: x.rs ? 'en curso, a tiempo' : 'aún no arranca'};
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 3. INDICADORES Y NIVELES (general, familia, máquina)
 *    Con n órdenes, f incumplidas y meta M (80 % por defecto):
 *       incumplimientos permitidos  perm   = ⌊ n × (1 − M) ⌋
 *       margen                      = perm − f        (cuántas más se pueden incumplir)
 *       S.A máximo posible          = (n − f) ÷ n
 *       S.A si fallan las de riesgo = (n − f − en riesgo) ÷ n
 *       S.A al corte                = cumplidas ÷ (cumplidas + incumplidas)
 *    Nivel:
 *       perdida → el máximo posible ya está por debajo de la meta
 *       limite  → margen 0 con alguna incumplida (no se puede incumplir ninguna más)
 *       atento  → margen 0 sin incumplidas y n ≥ 3 (una sola que falle baja de la meta)
 *       riesgo  → si fallan las que están en riesgo, queda por debajo de la meta
 *       ok      → en cualquier otro caso
 *    Ejemplo: n = 10, meta 80 % → perm = 2. Con f = 2 el margen es 0 (límite); con f = 3 el máximo es 70 %
 *    (perdida).
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** ¿La orden cuenta para el indicador? (no excluida a mano y de una máquina en indicadores) */
const saCuenta = x => !x.off && kpiOn(x.maq);

/** Conteos de un grupo de órdenes: n, cumplen cantidad, cumplen tiempo y cumplen S.A. */
const saStats = rows => {
  rows = rows.filter(saCuenta);
  return {
    n: rows.length,
    cq: rows.filter(x => x.cq).length,
    ct: rows.filter(x => x.ct).length,
    sa: rows.filter(x => x.sa).length
  };
};

/** a ÷ n como porcentaje ("–" si n = 0). */
const pctOf = (a, n) => (n ? pct(a / n) : '–');

/** Fila → texto (fechas en ISO) para guardarla en la foto semanal. */
const saSer = x =>
  Object.assign({}, x, {
    ps: x.ps && x.ps.toISOString(),
    pe: x.pe && x.pe.toISOString(),
    rs: x.rs && x.rs.toISOString(),
    re: x.re && x.re.toISOString()
  });

/** Fila guardada → fechas reales (inverso de saSer). */
const saDes = x =>
  Object.assign({}, x, {
    ps: x.ps && new Date(x.ps),
    pe: x.pe && new Date(x.pe),
    rs: x.rs && new Date(x.rs),
    re: x.re && new Date(x.re)
  });

/** Meta del S.A (0,8 = 80 % por defecto). */
const saMeta = () => {
  const c = saCfg();
  return c.meta == null ? 0.8 : c.meta;
};

/**
 * Corte del seguimiento diario: inicio del día siguiente al corte N-1, sin pasar del fin de la semana.
 * corte del día para el seguimiento diario: inicio del día siguiente al corte N-1, sin pasar del fin de la
 * semana
 */
const saCutDia = w => {
  const d = dayStart(corteIdx() + 1);
  return d < w.b ? d : w.b;
};

/**
 * Resumen de una semana al corte: si está cerrada usa la foto guardada; si no, la evalúa (las semanas futuras
 * se evalúan a su inicio). Incluye los indicadores de saNivel.
 */
function saResumen(w, mids) {
  const cierre = saCierres()[w.k],
    cut = cierre ? w.b : w.estado === 'futura' ? w.a : saCutDia(w);
  const all = cierre
    ? cierre.rows.map(saDes).map(x => Object.assign(x, x.est ? {} : saEstado(x, w.b)))
    : saEval(w.a, w.b, cut, w.w);
  const rows = all.filter(x => !mids || mids.includes(x.maq));
  return Object.assign({w, cierre, cut, rows, final: cierre || w.estado === 'lista'}, saNivel(rows));
}

/**
 * Indicadores de un grupo de órdenes frente a la meta (ver sección 3).
 * @returns {{n, c, f, rk, p, meta, perm, margen, nivel, alCorte, max, siRiesgo, sa}}
 */
function saNivel(rows) {
  const R = rows.filter(saCuenta);
  const k = e => R.filter(x => x.est === e).length;
  const n = R.length,
    c = k('cumple'),
    f = k('incumple'),
    rk = k('riesgo'),
    p = k('pendiente'),
    meta = saMeta();
  // incumplimientos permitidos y margen (cuántos más se pueden incumplir)
  const perm = Math.floor(n * (1 - meta) + 1e-9),
    margen = perm - f;
  const nivel = !n
    ? ''
    : (n - f) / n < meta
      ? 'perdida'
      : margen === 0
        ? f
          ? 'limite'
          : n >= 3
            ? 'atento'
            : 'ok'
        : (n - f - rk) / n < meta
          ? 'riesgo'
          : 'ok';
  return {
    n,
    c,
    f,
    rk,
    p,
    meta,
    perm,
    margen,
    nivel,
    alCorte: c + f ? c / (c + f) : null,
    max: n ? (n - f) / n : null,
    siRiesgo: n ? (n - f - rk) / n : null,
    sa: R.filter(x => x.sa).length
  };
}

/**
 * Niveles general de la línea, de cada familia (si hay más de una) y de cada máquina.
 * niveles: general de la línea, cada familia y cada máquina
 */
function saNiveles(Rz) {
  const out = [{tipo: 'gen', nombre: LINE.nombre || 'General', ...saNivel(Rz.rows)}];
  const fams = familias();
  for (const fm of fams) {
    const ms = S.maquinas.filter(m => famOf(m) === fm);
    const rf = Rz.rows.filter(x => ms.some(m => m.id === x.maq));
    if (!rf.length) continue;
    if (fams.length > 1) out.push({tipo: 'fam', nombre: fm, ...saNivel(rf)});
    for (const m of ms) {
      const rm = rf.filter(x => x.maq === m.id);
      if (rm.length) out.push({tipo: 'maq', nombre: m.nombre, m, fam: fm, ...saNivel(rm)});
    }
  }
  return out;
}

/**
 * Texto de la alerta de un nivel ("Ojo planta"), según su nivel: perdida, limite, atento, riesgo u ok.
 * texto de alerta dinámica de un nivel
 */
function saMsgNivel(L, w, final) {
  if (!L.n) return '';
  const quien = L.tipo === 'gen' ? `${L.nombre} (general)` : L.tipo === 'fam' ? `la familia ${L.nombre}` : L.nombre;
  const base = `${quien}: ${L.n} ${L.n > 1 ? 'órdenes' : 'orden'} programada${L.n > 1 ? 's' : ''} hasta el corte de ${w.w} (${fdt(w.b)})`;
  if (final) return `${base}; S.A final ${pct(L.n ? L.sa / L.n : 0)}.`;
  if (L.nivel === 'perdida')
    return `${base} y ${L.f} ya afectada${L.f > 1 ? 's' : ''}: el S.A máximo puede llegar a <b>${pct(L.max)}</b>, por debajo de la meta (${pct(L.meta)}).`;
  if (L.nivel === 'limite')
    return `${base} y ${L.f} ya afectada${L.f > 1 ? 's' : ''}: el S.A máximo puede llegar a <b>${pct(L.max)}</b>. <b>No se puede incumplir ninguna más</b> (bajaría a ${pct((L.n - L.f - 1) / L.n)}).`;
  if (L.nivel === 'atento')
    return `${base}, ninguna afectada; con tan pocas órdenes <b>una sola que falle</b> lo deja en ${pct((L.n - 1) / L.n)} (meta ${pct(L.meta)}).`;
  if (L.nivel === 'riesgo')
    return `${base}, ${L.f} afectada${L.f === 1 ? '' : 's'} y ${L.rk} en riesgo: máximo ${pct(L.max)}; si las de riesgo fallan, queda en <b>${pct(L.siRiesgo)}</b>.`;
  return `${base}, ${L.f} afectada${L.f === 1 ? '' : 's'}: máximo ${pct(L.max)}; se pueden incumplir ${L.margen} más.`;
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 4. FOTOS SEMANALES Y DIARIAS
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Guarda la foto de la semana: las órdenes evaluadas al corte quedan fijas aunque después cambie el programa.
 */
function saCerrar(w) {
  const rows = saEval(w.a, w.b, w.b, w.w);
  mutate(
    () => {
      saCierres()[w.k] = {
        w: w.w,
        a: w.a.toISOString(),
        b: w.b.toISOString(),
        at: new Date().toISOString(),
        rows: rows.map(saSer)
      };
    },
    `Foto semanal de ${w.w} guardada`,
    {
      log: {
        tipo: 'Schedule Adherence',
        desc: `${w.w} (${fdt(w.a)} → ${fdt(w.b)}): S.A ${pctOf(saStats(rows).sa, saStats(rows).n)} · ${saStats(rows).n} órdenes`
      }
    }
  );
}

/**
 * Foto diaria automática (sin Deshacer): guarda por día los conteos de la semana en curso (n, cumple,
 * incumple, riesgo, pendiente) para ver su evolución. Solo escribe si algo cambió.
 */
function saFotoDia(Rz) {
  if (Rz.cierre || Rz.w.estado === 'futura' || !Rz.n) return;
  const D = (S.saDia = S.saDia || {});
  const W = (D[Rz.w.k] = D[Rz.w.k] || {});
  const k = dkey(new Date(Rz.cut - 1));
  const v = {n: Rz.n, c: Rz.c, f: Rz.f, r: Rz.rk, p: Rz.p, at: new Date().toISOString()};
  const o = W[k];
  if (!o || o.n !== v.n || o.c !== v.c || o.f !== v.f || o.r !== v.r || o.p !== v.p) {
    W[k] = v;
    try {
      persist();
    } catch (e) {}
  }
}

/** Gráfica de la evolución diaria del S.A de la semana (a partir de las fotos diarias). */
function saChart(Rz) {
  const W = (S.saDia || {})[Rz.w.k] || {};
  const days = [];
  for (let d = new Date(Rz.w.a); d < Rz.w.b; d = new Date(d.getTime() + 864e5)) days.push(new Date(d));
  const pts = days.map(d => {
    const v = W[dkey(d)];
    return v ? {d, a: v.c + v.f ? v.c / (v.c + v.f) : null, m: v.n ? (v.n - v.f) / v.n : null, v} : {d};
  });
  const w = 520,
    h = 150,
    L = 34,
    T = 10,
    Bt = 26,
    X = i => L + (w - L - 10) * (days.length > 1 ? i / (days.length - 1) : 0.5),
    Y = v => T + (h - T - Bt) * (1 - v);
  const line = (k, col, dash) => {
    const P = pts.map((p, i) => (p[k] != null ? `${X(i).toFixed(1)},${Y(p[k]).toFixed(1)}` : null)).filter(Boolean);
    return P.length
      ? `<polyline points="${P.join(' ')}" fill="none" stroke="${col}" stroke-width="2" ${dash ? 'stroke-dasharray="4 3"' : ''}/>` +
          pts
            .map((p, i) =>
              p[k] != null
                ? `<circle cx="${X(i).toFixed(1)}" cy="${Y(p[k]).toFixed(1)}" r="4" fill="${col}" stroke="#fff" stroke-width="2"><title>${DOW[p.d.getDay()]} ${fd(p.d)} · ${k === 'a' ? 'S.A al corte' : 'Máximo posible'} ${pct(p[k])}</title></circle>`
                : ''
            )
            .join('')
      : '';
  };
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:${w}px;height:auto" role="img" aria-label="Evolución diaria del S.A">
    ${[0, 0.5, 1].map(v => `<line x1="${L}" x2="${w - 10}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eceef3"/><text x="${L - 6}" y="${Y(v) + 4}" font-size="10" text-anchor="end" fill="#7b8594">${v * 100}%</text>`).join('')}
    <line x1="${L}" x2="${w - 10}" y1="${Y(Rz.meta)}" y2="${Y(Rz.meta)}" stroke="#F50082" stroke-dasharray="5 4"/><text x="${w - 12}" y="${Y(Rz.meta) - 4}" font-size="10" text-anchor="end" fill="#F50082">Meta ${pct(Rz.meta)}</text>
    ${line('m', '#9aa0b8', true)}${line('a', '#3b5bdb')}
    ${days.map((d, i) => `<text x="${X(i)}" y="${h - 8}" font-size="10" text-anchor="middle" fill="${d < Rz.cut ? '#3d4452' : '#b3b8c4'}">${DOW[d.getDay()].slice(0, 3)} ${d.getDate()}</text>`).join('')}</svg>
    <div class="legend" style="margin-top:4px"><span><i style="background:#3b5bdb"></i>S.A al corte (cumplidas / evaluadas)</span><span><i style="background:#9aa0b8"></i>Máximo posible de la semana</span><span class="muted">Se guarda una foto por día al abrir esta página.</span></div>`;
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 5. PESTAÑA, DESCARGA Y ALERTAS
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Estados de una orden en el tablero: [texto, color]. */
const SA_EST = {
  cumple: ['Cumple', 'good', '✓'],
  incumple: ['Incumple', 'bad', '✗'],
  riesgo: ['En riesgo', 'warn', '!'],
  pendiente: ['Pendiente', '', '·'],
  excl: ['No cuenta', '', '–']
};

/**
 * Pestaña Schedule Adherence: selector de semana, alertas "Ojo planta", niveles general / familia / máquina,
 * tablero diario con una tarjeta por orden y tabla de detalle.
 */
function renderSA(main) {
  const c = saCfg(),
    ws = saWeeks();
  let w =
    ws.find(x => x.w === UI.saW) ||
    ws.find(x => x.estado === 'curso') ||
    [...ws].reverse().find(x => x.estado !== 'futura') ||
    ws[0];
  UI.saW = w ? w.w : UI.saW;
  UI.saVista = UI.saVista || 'tablero';
  const mids = UI.maq === 'ALL' ? null : [UI.maq];
  const est = {cerrada: '✓ foto guardada', lista: 'cerró · sin foto', curso: 'en curso · diario', futura: 'próxima'};
  const cer = ws
    .filter(x => saCierres()[x.k])
    .map(x => ({x, s: saStats(saCierres()[x.k].rows.filter(y => !mids || mids.includes(y.maq)))}));
  const acc = cer.reduce((a, {s}) => ({n: a.n + s.n, cq: a.cq + s.cq, ct: a.ct + s.ct, sa: a.sa + s.sa}), {
    n: 0,
    cq: 0,
    ct: 0,
    sa: 0
  });
  let h = `<div class="page-title"><h2>Schedule Adherence</h2><span class="sub">Seguimiento diario de la semana en curso y foto semanal entre cortes (${SA_DOW[c.dow]} ${pad(c.hora)}:00). Criterios de la hoja Cumplimiento: cantidad (±10 %), tiempo (< 12 h) y S.A = 1 solo si cumple ambos.</span></div>
  <section class="card"><div class="card-b">
    <div class="sa-weeks">${ws
      .map(
        x => `<button class="btn sm sa-w ${x.estado} ${w && w.w === x.w ? 'primary' : ''}" data-saw="${x.w}" title="${fdt(x.a)} → ${fdt(x.b)}">
      <b>${x.w}</b><span class="sa-d">${pad(x.a.getDate())}/${pad(x.a.getMonth() + 1)}–${pad(x.b.getDate())}/${pad(x.b.getMonth() + 1)}</span><span class="sa-e">${est[x.estado]}</span></button>`
      )
      .join('')}</div>
    <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:end;margin-top:12px">
      <div class="fld"><label>Qué órdenes entran a la semana</label><select class="inp" id="saRegla" style="width:auto">
        <option value="fin" ${c.regla === 'fin' ? 'selected' : ''}>Fin programado dentro de la semana</option>
        <option value="finoreal" ${c.regla === 'finoreal' ? 'selected' : ''}>Fin programado o fin real dentro de la semana</option>
        <option value="cruce" ${c.regla === 'cruce' ? 'selected' : ''}>Se producen durante la semana</option></select></div>
      <div class="fld"><label>Corte semanal</label><div style="display:flex;gap:6px"><select class="inp" id="saDow">${SA_DOW.map((d, i) => `<option value="${i}" ${c.dow === i ? 'selected' : ''}>${d}</option>`).join('')}</select><select class="inp" id="saHora">${Array.from({length: 24}, (_, i) => `<option value="${i}" ${c.hora === i ? 'selected' : ''}>${pad(i)}:00</option>`).join('')}</select></div></div>
      <div class="fld"><label>Meta S.A</label><div style="display:flex;align-items:center;gap:4px"><input class="inp num" id="saMeta" style="width:64px" value="${String(Math.round(saMeta() * 1000) / 10).replace('.', ',')}"> %</div></div>
      <div class="fld"><label>Corte diario (N-1)</label><input type="date" class="inp" id="corte" value="${UI.corte}" style="width:150px"></div>
      ${w && w !== ws[ws.length - 1] ? `<div class="fld" title="Si el corte real de ${w.w} se hizo otro día (p. ej. el miércoles y no el martes 06:00), indique el último día de producción que entra a ${w.w}. ${ws[ws.indexOf(w) + 1].w} empieza justo después."><label>Producción de ${w.w} incluida hasta ${w.ajustada ? '<span class="tag warn">ajustado</span>' : ''}</label><div style="display:flex;gap:6px"><input type="date" class="inp" id="saCorteW" data-w="${w.w}" value="${dkey(new Date(w.b.getTime() - 864e5))}" style="width:150px">${w.ajustada ? `<button class="btn sm" data-act="saCorteReset" data-w="${w.w}" title="Volver al corte automático (${SA_DOW[c.dow]} ${pad(c.hora)}:00)">↺</button>` : ''}</div></div>` : ''}
    </div></div></section>`;
  if (!w) {
    main.innerHTML = h;
    return;
  }
  const Rz = saResumen(w, mids);
  saFotoDia(Rz);
  const st = saStats(Rz.rows),
    rows = Rz.rows;
  const final = Rz.final,
    fut = w.estado === 'futura';
  const semaf = v => (v == null ? '' : v >= Rz.meta ? 'good' : v >= Rz.meta - 0.1 ? 'warn' : 'bad');
  // mensaje principal
  let msg = '';
  if (fut)
    msg = `<div class="note">${w.w} todavía no empieza: ${Rz.n} órdenes programadas. Con meta ${pct(Rz.meta)} se pueden incumplir como máximo <b>${Rz.perm}</b>.</div>`;
  else if (!final && Rz.n) {
    if (Rz.max < Rz.meta)
      msg = `<div class="sa-alert bad">⛔ <b>Schedule Adherence afectado · riesgo alto.</b> Con ${Rz.f} órdenes incumplidas de ${Rz.n}, ${w.w} ya no puede pasar de <b>${pct(Rz.max)}</b> y la meta es ${pct(Rz.meta)} (se permitían ${Rz.perm}).</div>`;
    else if (Rz.margen === 0)
      msg = `<div class="sa-alert bad">⛔ <b>Schedule Adherence afectado · riesgo alto.</b> Ya se usaron las ${Rz.perm} órdenes que se podían incumplir: <b>una más y ${w.w} queda por debajo del ${pct(Rz.meta)}</b> (bajaría a ${pct((Rz.n - Rz.f - 1) / Rz.n)}).${Rz.rk ? ` Hay ${Rz.rk} en riesgo.` : ''}</div>`;
    else if (Rz.siRiesgo < Rz.meta)
      msg = `<div class="sa-alert warn">⚠️ <b>Atención:</b> si las ${Rz.rk} órdenes en riesgo no se cumplen, ${w.w} cae a <b>${pct(Rz.siRiesgo)}</b> (meta ${pct(Rz.meta)}). Margen: se pueden incumplir ${Rz.margen} más.</div>`;
    else
      msg = `<div class="sa-alert good">✓ ${w.w} va bien: ${Rz.f} incumplidas, se pueden incumplir <b>${Rz.margen}</b> más sin bajar del ${pct(Rz.meta)}.</div>`;
  }
  h +=
    msg +
    `<div class="kpis">
    <div class="kpi"><div class="k">${final ? 'S.A ' + w.w : 'S.A al corte · ' + fd(new Date(Rz.cut - 1))}</div><div class="v"><span class="tag ${semaf(final ? (st.n ? st.sa / st.n : null) : Rz.alCorte)}" style="font-size:22px;padding:2px 10px">${final ? pctOf(st.sa, st.n) : Rz.alCorte == null ? '–' : pct(Rz.alCorte)}</span></div><div class="s">${final ? `${st.sa} de ${st.n} órdenes cumplen cantidad y tiempo` : `${Rz.c} cumplidas de ${Rz.c + Rz.f} que ya debían cumplirse`}</div></div>
    ${
      final
        ? ''
        : `<div class="kpi"><div class="k">Máximo posible de ${w.w}</div><div class="v">${Rz.max == null ? '–' : pct(Rz.max)}</div><div class="s">si se cumplen las ${Rz.rk + Rz.p} que faltan · si fallan las ${Rz.rk} en riesgo: ${Rz.siRiesgo == null ? '–' : pct(Rz.siRiesgo)}</div></div>
    <div class="kpi"><div class="k">Margen frente a la meta (${pct(Rz.meta)})</div><div class="v" style="color:${Rz.margen < 0 ? 'var(--bad)' : Rz.margen === 0 ? '#b45309' : 'var(--good)'}">${Rz.margen < 0 ? Rz.margen : Rz.margen}</div><div class="s">${Rz.margen < 0 ? `${-Rz.margen} órdenes por encima de lo permitido` : `órdenes que aún se pueden incumplir (permitidas ${Rz.perm} de ${Rz.n})`}</div></div>`
    }
    <div class="kpi"><div class="k">Órdenes de ${w.w}</div><div class="sa-cnt"><span class="good">✓ ${Rz.c}</span><span class="bad">✗ ${Rz.f}</span><span class="warn">! ${Rz.rk}</span><span>· ${Rz.p}</span></div><div class="s">cumplen · incumplen · en riesgo · pendientes${rows.length - Rz.n ? ` · ${rows.length - Rz.n} no cuentan` : ''}</div></div>
    <div class="kpi"><div class="k">S.A acumulado del mes (fotos semanales)</div><div class="v">${pctOf(acc.sa, acc.n)}</div><div class="s">${cer.length ? cer.map(({x}) => x.w).join(', ') + ' · ' + acc.n + ' órdenes' : 'ninguna foto semanal guardada aún'}</div></div>
  </div>
  ${(() => {
    if (fut && !Rz.n) return '';
    const NV = saNiveles(Rz);
    const lvI = {
      perdida: ['⛔', 'bad', 'Meta perdida'],
      limite: ['⛔', 'bad', 'Sin margen'],
      atento: ['⚠️', 'warn', 'Ninguna puede fallar'],
      riesgo: ['⚠️', 'warn', 'En riesgo'],
      ok: ['✓', 'good', 'Bien']
    };
    const alerts =
      final || fut
        ? []
        : NV.filter(L => L.tipo !== 'gen' && L.nivel && L.nivel !== 'ok' && (L.tipo !== 'maq' || kpiOn(L.m))); // el general ya va en el aviso de arriba
    return `<section class="card"><div class="card-h"><h3>${w.w} hasta el corte de la semana (${fdt(w.b)})</h3><span class="muted">Cada orden se evalúa en su propio corte: su fin programado (+12 h). General, por familia y por máquina · meta ${pct(saMeta())}</span></div>
    ${alerts.length ? `<div class="sa-alerts">${alerts.map(L => `<div class="sa-al ${lvI[L.nivel][1]}">${lvI[L.nivel][0]} <b>Ojo planta</b> · ${saMsgNivel(L, w, false)}</div>`).join('')}</div>` : ''}
    <div class="tscroll"><table class="t sa-niv"><thead><tr><th class="l">Nivel</th><th class="l">Familia</th><th>Programadas hasta ${pad(w.b.getDate())}/${pad(w.b.getMonth() + 1)}</th><th>✓ Cumplen</th><th>✗ Afectadas</th><th>! En riesgo</th><th>· Pendientes</th><th>S.A al corte</th><th>${final ? 'S.A final' : 'S.A máximo posible'}</th><th>Si fallan las de riesgo</th><th>Margen</th><th class="l">Estado</th></tr></thead><tbody>
    ${NV.map(L => {
      const E =
        L.tipo === 'maq' && !kpiOn(L.m)
          ? ['–', '', 'No afecta']
          : final
            ? L.n && L.sa / L.n >= L.meta
              ? ['✓', 'good', 'Cumple meta']
              : ['✗', 'bad', 'Bajo la meta']
            : lvI[L.nivel] || ['', '', ''];
      return `<tr class="lv-${L.tipo} ${L.tipo === 'maq' && !kpiOn(L.m) ? 'nokpi' : ''}"><td class="l">${L.tipo === 'maq' ? `<span style="display:inline-block;width:${familias().length > 1 ? 30 : 14}px"></span>${kpiBox(L.m)}<span class="mdot" style="background:${L.m.color};margin-right:6px"></span>${esc(L.nombre)}` : L.tipo === 'fam' ? `<span style="display:inline-block;width:14px"></span><b>${esc(L.nombre)}</b>` : `<b>${esc(L.nombre)} · general</b>`}</td>
        <td class="l">${L.tipo === 'maq' ? `<input class="inp sm" list="famList" data-fam="${L.m.id}" value="${esc(famOf(L.m))}" style="width:90px" title="Familia (línea) de la máquina">` : ''}</td>
        <td><b>${L.n}</b></td><td>${L.c}</td><td style="color:${L.f ? 'var(--bad)' : 'inherit'}"><b>${L.f}</b></td><td>${L.rk}</td><td>${L.p}</td><td>${L.alCorte == null ? '–' : pct(L.alCorte)}</td>
        <td><b>${final ? pctOf(L.sa, L.n) : L.max == null ? '–' : pct(L.max)}</b></td><td>${final || L.siRiesgo == null ? '–' : pct(L.siRiesgo)}</td><td style="color:${L.margen < 0 ? 'var(--bad)' : L.margen === 0 ? '#b45309' : 'inherit'}">${final ? '–' : L.margen}</td><td class="l"><span class="tag ${E[1]}">${E[0]} ${E[2]}</span></td></tr>`;
    }).join('')}
    </tbody></table></div><datalist id="famList">${familias()
      .map(f => `<option value="${esc(f)}">`)
      .join('')}</datalist></section>`;
  })()}
  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
    <div class="seg"><button data-act="saVista" data-v="tablero" class="${UI.saVista === 'tablero' ? 'on' : ''}">Tablero por día</button><button data-act="saVista" data-v="tabla" class="${UI.saVista === 'tabla' ? 'on' : ''}">Detalle</button></div>
    <div style="flex:1"></div>
    ${Rz.cierre ? `<span class="muted">Foto semanal del ${fdt(new Date(Rz.cierre.at))}</span><button class="btn sm" data-act="saRecalc" title="Vuelve a calcular y reemplaza la foto con los datos actuales (OP, ZP11N, BD)">↻ Rehacer foto</button>` : ''}
    ${w.estado === 'lista' ? `<button class="btn primary" data-act="saCerrar">📷 Guardar foto semanal de ${w.w}</button>` : ''}
    ${w.estado === 'curso' ? `<span class="muted" title="Se habilita al llegar el corte semanal">La foto semanal se habilita el ${SA_DOW[w.b.getDay()]} ${fdt(w.b)}</span>` : ''}
    <button class="btn" data-act="saXlsx">⤓ Descargar ${w.w} (Excel)</button></div>`;
  // tablero por día (fin programado)
  if (UI.saVista === 'tablero') {
    const days = [];
    for (let d = new Date(w.a); d < w.b; d = new Date(d.getTime() + 864e5)) days.push(new Date(d));
    const dayOf = x => {
      const t = x.pe.getTime();
      let k = days.length - 1;
      for (let i = 0; i < days.length; i++)
        if (t < days[i].getTime() + 864e5) {
          k = i;
          break;
        }
      return Math.max(0, k);
    };
    const cols = days.map(() => []);
    rows.forEach(x => cols[Math.min(days.length - 1, dayOf(x))].push(x));
    h += `<div class="grid2" style="grid-template-columns:minmax(0,2.2fr) minmax(0,1fr)"><section class="card"><div class="card-h"><h3>${w.w} día a día</h3><span class="muted">Cada orden en el día de su fin programado · ${fdt(w.a)} → ${fdt(w.b)} · para mover una orden de semana o agregar una extra use la vista “Detalle”</span></div>
      <div class="sa-board">${days
        .map((d, i) => {
          const L = cols[i],
            nowT = Date.now(),
            today = !final && d.getTime() <= nowT && nowT < d.getTime() + 864e5,
            past = !today && d.getTime() + 864e5 <= Math.max(Rz.cut.getTime(), final ? w.b.getTime() : 0);
          const cn = L.filter(saCuenta),
            ok = cn.filter(x => x.est === 'cumple').length,
            ev = cn.filter(x => x.est === 'cumple' || x.est === 'incumple').length;
          return `<div class="sa-col ${past ? 'past' : ''} ${today ? 'today' : ''}"><div class="sa-ch"><b>${DOW[d.getDay()]}</b> ${fd(d)}${today ? ' <span class="tag info">hoy</span>' : ''}<div class="muted" style="font-size:11px">${L.length ? `${cn.length} órd.${ev ? ' · ' + ok + '/' + ev + ' cumplen' : ''}` : 'sin órdenes'}</div></div>
          ${L.map(x => {
            const m = maqById(x.maq) || {nombre: x.maq, color: '#999'};
            const E = x.off || !kpiOn(x.maq) ? SA_EST.excl : SA_EST[x.est];
            return `<div class="sa-card ${x.off || !kpiOn(x.maq) ? 'excl' : x.est}" title="${esc(x.desc || '')}${x.why ? ' · ' + esc(x.why) : ''}"><div class="sa-card-h"><span class="mdot" style="background:${m.color}"></span><span>${esc(m.nombre)}</span><span class="tag ${E[1]}" style="margin-left:auto">${E[2]} ${E[0]}</span></div>
              <div><b>${esc(x.ref)}</b> ${x.op ? '<span class="muted">OP ' + esc(x.op) + '</span>' : ''}</div>
              <div class="sa-bar"><i style="width:${Math.min(100, x.plan ? (x.real / x.plan) * 100 : 0).toFixed(0)}%"></i></div>
              <div class="muted" style="font-size:11px">${n0(x.real)} / ${n0(x.plan)} cj · fin ${fdt(x.pe)}${x.why && x.est !== 'cumple' ? '<br>' + esc(x.why) : ''}</div>${(() => {
                const R = plResumenOP(x.id);
                return R
                  ? `<div class="sa-plane" data-plarb="${esc(x.id)}" title="Nivel 3 (PLAIN): causa con más minutos. Clic para ver la orden en el árbol de pérdidas">N3 · ${esc(plCorto(R.p3[0].txt))} ${pct(R.p3[0].p)} · ${n0(R.min)} min</div>`
                  : '';
              })()}</div>`;
          }).join('')}</div>`;
        })
        .join('')}</div></section>
      <section class="card"><div class="card-h"><h3>Evolución diaria</h3></div><div class="card-b">${saChart(Rz)}</div>
        <div class="card-h" style="border-top:1px solid var(--line)"><h3>Por máquina</h3></div><div class="tscroll"><table class="t"><thead><tr><th class="l">Máquina</th><th>Órd.</th><th>✓</th><th>✗</th><th>!</th><th>S.A</th></tr></thead><tbody>
        ${S.maquinas
          .filter(m => !mids || mids.includes(m.id))
          .map(m => {
            const L = rows.filter(x => x.maq === m.id && !x.off);
            if (!L.length) return '';
            const k = e => L.filter(x => x.est === e).length,
              c2 = k('cumple'),
              f2 = k('incumple');
            return `<tr class="${kpiOn(m) ? '' : 'nokpi'}"><td class="l">${kpiBox(m)}<span class="mdot" style="background:${m.color};margin-right:6px"></span>${esc(m.nombre)}${kpiTag(m)}</td><td>${L.length}</td><td>${c2}</td><td>${f2}</td><td>${k('riesgo')}</td><td><b>${final ? pctOf(L.filter(x => x.sa).length, L.length) : c2 + f2 ? pct(c2 / (c2 + f2)) : '–'}</b></td></tr>`;
          })
          .join('')}
        </tbody></table></div></section></div>`;
  } else {
    const ck = (v, t) =>
      v
        ? `<span class="ck ok" title="${esc(t || '')}">1</span>`
        : `<span class="ck no" title="${esc(t || '')}">0</span>`;
    h += `<section class="card"><div class="card-h"><h3>Órdenes de ${w.w}</h3><span class="muted">${fdt(w.a)} → ${fdt(w.b)} · desmarque “Cuenta” para sacar una orden del S.A · nivel 1 y 2 se eligen del árbol de pérdidas del S.A; el nivel 3 sale de PLAIN (clic para ver la orden en el árbol)</span></div><div class="tscroll"><table class="t sa-t"><thead>
    <tr><th class="l" colspan="5"></th><th colspan="4" class="grp">Desempeño previsto</th><th colspan="4" class="grp r">Desempeño real (al corte)</th><th colspan="4" class="grp c">Cumplimiento</th><th colspan="3" class="grp">Razón</th><th></th></tr>
    <tr><th>Cuenta</th><th class="l">Estado</th><th class="l">Máquina</th><th class="l">OP</th><th class="l">Referencia</th><th>Cajas prog</th><th>Unidades</th><th>Inicio</th><th>Fin</th><th>Cajas fabr.</th><th>Unidades</th><th>Inicio real</th><th>Fin real</th><th>Dif. cajas</th><th>Cantidad</th><th>Tiempo</th><th>S.A</th><th class="l" title="Árbol de pérdidas del S.A: nivel 1">Nivel 1</th><th class="l" title="Nivel 2 dentro del nivel 1 (al pasar el mouse por una opción se ven sus detalles)">Nivel 2</th><th class="l" title="Causa de PLAIN con más minutos en la orden (HARM_DESCRIPTION). Clic para ver la orden en el árbol de pérdidas (niveles 3, 4 y 5)">Nivel 3 (PLAIN)</th><th class="l" title="Mover la orden a otra semana o quitarla si fue agregada como extra">Semana</th></tr></thead><tbody>
    ${
      rows
        .map(x => {
          const m = maqById(x.maq) || {nombre: x.maq, color: '#999'};
          const o = S.ordenes.find(y => y.id === x.id);
          const hrs = x.re ? (x.re - x.pe) / 36e5 : null;
          const E = x.off || !kpiOn(x.maq) ? SA_EST.excl : SA_EST[x.est];
          return `<tr class="${x.off || !kpiOn(x.maq) ? 'nokpi' : x.est === 'incumple' ? 'sa-no' : ''}"><td>${o && !Rz.cierre ? `<input type="checkbox" data-saoff="${o.id}" ${x.off ? '' : 'checked'}>` : x.off ? '–' : '✓'}</td><td class="l"><span class="tag ${E[1]}" title="${esc(x.why || '')}">${E[2]} ${E[0]}</span></td><td class="l"><span class="mdot" style="background:${m.color};margin-right:6px"></span>${esc(m.nombre)}</td><td class="l">${esc(x.op) || '<span class="muted">sin OP</span>'}</td><td class="l" title="${esc(x.desc || '')}"><b>${esc(x.ref)}</b></td>
        <td>${n0(x.plan)}</td><td>${n0(x.plan * x.conteo)}</td><td>${fdt(x.ps)}</td><td>${fdt(x.pe)}</td><td>${n1(x.real)}</td><td>${n0(x.real * (x.conteoR || x.conteo))}</td><td>${x.rs ? fdt(x.rs) : '–'}</td><td>${x.re ? fdt(x.re) : x.enCurso ? '<span class="muted">en curso</span>' : '–'}</td>
        <td style="color:${x.dif > 0 ? 'var(--bad)' : 'inherit'}">${n1(x.dif)}</td><td>${ck(x.cq, pct(x.plan ? x.real / x.plan : 0))}</td><td>${ck(x.ct, hrs != null ? (hrs > 0 ? '+' : '') + n1(hrs) + ' h frente al plan' : 'sin terminar al corte')}</td><td><b>${ck(x.sa)}</b></td>
<td class="l">${o ? `<select class="inp sm" style="width:auto;max-width:190px" data-san1="${o.id}">${saN1Options(o.n1)}</select>` : ''}</td>
        <td class="l">${o ? `<select class="inp sm" style="width:auto;max-width:240px" data-san2="${o.id}" ${saTieneN2(o.n1) ? '' : 'disabled'}>${saN2Options(o.n1, o.n2)}</select>` : ''}</td>
        <td class="l nw">${plCeldaSA(x.id)}</td>
        <td class="l">${saSemanaCelda(x, o, ws, w, !!Rz.cierre)}</td></tr>`;
        })
        .join('') ||
      `<tr><td colspan="21" class="muted" style="padding:16px;text-align:center">Ninguna orden encaja en ${w.w} con el criterio elegido.</td></tr>`
    }
    </tbody></table></div>${Rz.cierre ? '' : saExtraPicker(w, rows)}</section>`;
  }
  h += `<section class="card"><div class="card-h"><h3>Semanas del mes</h3><span class="muted">Fotos semanales guardadas (no cambian aunque luego cambie la secuencia o el real)</span></div><div class="tscroll"><table class="t"><thead><tr><th class="l">Semana</th><th>Estado</th><th>Órdenes</th><th>Cantidad</th><th>Tiempo</th><th>S.A</th></tr></thead><tbody>
    ${ws
      .map(x => {
        const k = saCierres()[x.k];
        const s = k ? saStats(k.rows.filter(y => !mids || mids.includes(y.maq))) : null;
        return `<tr><td class="l"><b>${x.w}</b> <span class="muted">${pad(x.a.getDate())}/${pad(x.a.getMonth() + 1)}–${pad(x.b.getDate())}/${pad(x.b.getMonth() + 1)}</span></td><td><span class="tag ${x.estado === 'cerrada' ? 'good' : x.estado === 'lista' ? 'warn' : x.estado === 'curso' ? 'info' : ''}">${est[x.estado]}</span></td>
        <td>${s ? s.n : ''}</td><td>${s ? pctOf(s.cq, s.n) : ''}</td><td>${s ? pctOf(s.ct, s.n) : ''}</td><td><b>${s ? pctOf(s.sa, s.n) : ''}</b></td></tr>`;
      })
      .join('')}
    <tr class="total"><td class="l">Acumulado</td><td></td><td>${acc.n}</td><td>${pctOf(acc.cq, acc.n)}</td><td>${pctOf(acc.ct, acc.n)}</td><td><b>${pctOf(acc.sa, acc.n)}</b></td></tr></tbody></table></div></section>
  <div class="hint">Diario: el real es el de los días completos hasta el corte (N-1). Una orden <b>incumple</b> si terminó fuera de ±10 % o a más de 12 h de su fin programado, o si ya pasaron 12 h de su fin programado y no ha terminado; está <b>en riesgo</b> si vence hoy, no ha arrancado a tiempo o arrancó más de 12 h tarde. Las máquinas desmarcadas y las órdenes que no cuentan no entran al indicador.</div>`;
  main.innerHTML = h;
}

/**
 * Descarga el detalle de la semana en Excel (una fila por orden, con año, mes, semana, máquina, OP,
 * referencia, fechas, cantidades y resultado).
 */
function saDownload() {
  const w = saWeeks().find(x => x.w === UI.saW);
  if (!w) return;
  const Rz = saResumen(w, null);
  const rows = Rz.rows;
  const yy = mesRef().getFullYear(),
    mm = MESES_C[mesRef().getMonth()];
  const data = rows.map(x => {
    const o = S.ordenes.find(y => y.id === x.id);
    return {
      AÑO: yy,
      MES: mm,
      SEMANA: w.w,
      MÁQUINA: (maqById(x.maq) || {}).nombre || x.maq,
      OP: x.op ? numOrStr(opKey(x.op)) : '',
      REFERENCIA: numOrStr(x.ref),
      DESCRIPCIÓN: x.desc,
      'Cajas Plan': x.plan,
      'Unidades Plan': Math.round(x.plan * x.conteo),
      'Fecha Inicio Producción': x.ps,
      'Fecha Fin Producción': x.pe,
      'Cajas Fabricadas': +x.real.toFixed(2),
      'Unidades Fabricadas': Math.round(x.real * (x.conteoR || x.conteo)),
      'Fecha Inicio Producción Real': x.rs || null,
      'Fecha Fin Producción Real': x.re || null,
      'Dif. Cantidad': +x.dif.toFixed(2),
      'Cumplimiento Cantidad': x.cq,
      'Cumplimiento Tiempo': x.ct,
      'S.A.': x.sa,
      'Estado al corte': saCuenta(x) ? SA_EST[x.est][0] : 'No cuenta',
      Detalle: x.why || '',
      'Nivel 1': o ? o.n1 || '' : '',
      'Nivel 2': o ? o.n2 || '' : '',
      'Nivel 3 (PLAIN)': (R => (R ? R.p3[0].txt : ''))(plResumenOP(x.id)),
      'Minutos perdidos PLAIN': (R => (R ? Math.round(R.min) : null))(plResumenOP(x.id)),
      'Clase A PLAIN': (R =>
        R
          ? R.p3
              .filter(z => z.clase === 'A')
              .map(z => z.txt)
              .join(' | ')
          : '')(plResumenOP(x.id)),
      'Ajuste semana': x.ajuste === 'movida' ? 'Movida a ' + w.w : x.ajuste === 'extra' ? 'Agregada como extra' : ''
    };
  });
  const sh = XLSX.utils.json_to_sheet(data, {cellDates: true, dateNF: 'dd/mm/yyyy hh:mm'});
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sh, 'S.A');
  const res = [
    {
      Semana: w.w,
      Desde: w.a,
      Hasta: w.b,
      Corte: new Date(Rz.cut - 1),
      Meta: Rz.meta,
      Órdenes: Rz.n,
      Cumplen: Rz.c,
      Incumplen: Rz.f,
      'En riesgo': Rz.rk,
      Pendientes: Rz.p,
      'S.A al corte': Rz.alCorte,
      'Máximo posible': Rz.max,
      'Margen (órdenes)': Rz.margen
    }
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(res, {cellDates: true, dateNF: 'dd/mm/yyyy hh:mm'}),
    'Resumen'
  );
  const D = (S.saDia || {})[w.k];
  if (D)
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        Object.entries(D)
          .sort()
          .map(([k, v]) => ({
            Día: k,
            Órdenes: v.n,
            Cumplen: v.c,
            Incumplen: v.f,
            'En riesgo': v.r,
            Pendientes: v.p,
            'S.A al corte': v.c + v.f ? v.c / (v.c + v.f) : null,
            'Máximo posible': v.n ? (v.n - v.f) / v.n : null
          }))
      ),
      'Diario'
    );
  XLSX.writeFile(wb, `SA_${LINE.nombre}_${w.w}_${dkey(w.a)}.xlsx`);
}

/**
 * Agrega a Seguimiento las alertas del S.A de la semana en curso: niveles fuera de "ok", órdenes incumplidas
 * que siguen abiertas y órdenes en riesgo.
 * alertas del S.A de la semana en curso (para Seguimiento)
 */
function saAlertas(add) {
  const w = saWeeks().find(x => x.estado === 'curso');
  if (!w) return;
  const Rz = saResumen(w, null);
  if (!Rz.n) return;
  for (const L of saNiveles(Rz)) {
    if (!L.n || L.nivel === 'ok' || (L.tipo === 'maq' && !kpiOn(L.m))) continue;
    add(
      L.nivel === 'riesgo' || L.nivel === 'atento' ? 'media' : 'alta',
      L.tipo === 'maq' ? L.m.id : '',
      `<b>Schedule Adherence ${L.nivel === 'riesgo' || L.nivel === 'atento' ? 'en riesgo' : 'afectado'}</b> · ${saMsgNivel(L, w, false)}`,
      {tab: 'sa'}
    );
  }
  for (const x of Rz.rows.filter(x => saCuenta(x) && x.est === 'incumple' && !x.re)) {
    const m = maqById(x.maq);
    add('alta', x.maq, `S.A ${w.w} · ${m ? m.nombre : x.maq} · ${x.op ? 'OP ' + x.op : ''} ref ${x.ref}: ${x.why}.`, {
      tab: 'sa'
    });
  }
  for (const x of Rz.rows.filter(x => saCuenta(x) && x.est === 'riesgo')) {
    const m = maqById(x.maq);
    add(
      'media',
      x.maq,
      `S.A ${w.w} en riesgo · ${m ? m.nombre : x.maq} · ${x.op ? 'OP ' + x.op : ''} ref ${x.ref}: ${x.why}.`,
      {tab: 'sa'}
    );
  }
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════════════
 * AJUSTES MANUALES DE LA SEMANA
 *    El S.A se calcula con un criterio automático (fin programado dentro de la semana, etc.). Cuando la
 *    realidad no encaja, el programador puede:
 *       - mover una orden a otra semana (saCfg().mover[id] = 'W3'): solo cuenta en la semana destino;
 *       - agregar una orden extra a la semana (saCfg().extra['W2'] = [ids]): cuenta también en esa semana;
 *       - correr el corte de la semana (saCfg().cortes['W2'] = último día de producción incluido).
 *    Los ajustes quedan en el archivo del mes y se reflejan en la foto semanal y en el Excel descargado.
 * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Celda "Semana" del detalle: selector para mover la orden o botón para quitarla si es extra. */
function saSemanaCelda(x, o, ws, w, cerrada) {
  const tag =
    x.ajuste === 'movida'
      ? '<span class="tag info">movida</span> '
      : x.ajuste === 'extra'
        ? '<span class="tag info">extra</span> '
        : '';
  if (!o || cerrada) return tag;
  if (x.ajuste === 'extra')
    return `${tag}<button class="btn sm" data-act="saExtraDel" data-id="${o.id}" data-w="${w.w}" title="Quitar de ${w.w}">✕</button>`;
  const cur = saCfg().mover[o.id] || '';
  return `${tag}<select class="inp sm" style="width:auto" data-samv="${o.id}" title="Semana en la que cuenta esta orden">
    <option value="" ${cur ? '' : 'selected'}>Automática</option>${ws.map(s => `<option value="${s.w}" ${cur === s.w ? 'selected' : ''}>${s.w}</option>`).join('')}</select>`;
}

/** Selector para agregar a la semana una orden que el criterio automático dejó por fuera. */
function saExtraPicker(w, rows) {
  const dentro = new Set(rows.map(x => x.id));
  const ops = S.ordenes.filter(
    o =>
      o.tipo !== 'paro' &&
      +o.cajas > 0 &&
      (LINE.tipo === 'TAMPONES' || o.op) &&
      C.ord[o.id] &&
      C.ord[o.id].end &&
      !dentro.has(o.id)
  );
  if (!ops.length) return '';
  return `<div class="card-b" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-top:1px solid var(--line)">
    <b style="font-size:12.5px">＋ Orden extra en ${w.w}</b><select class="inp sm" id="saExtraSel" style="width:auto;max-width:420px">
    ${ops
      .map(o => {
        const m = maqById(o.maq) || {nombre: o.maq};
        return `<option value="${o.id}">${esc(m.nombre)} · ${o.op ? 'OP ' + esc(o.op) + ' · ' : ''}ref ${esc(o.ref)} · fin ${fdt(C.ord[o.id].end)}</option>`;
      })
      .join('')}</select><button class="btn sm" data-act="saExtraAdd" data-w="${w.w}">Agregar</button>
    <span class="muted" style="font-size:11.5px">Cuenta en ${w.w} además de su semana automática. Para que cuente SOLO aquí, use “Semana” y muévala.</span></div>`;
}
