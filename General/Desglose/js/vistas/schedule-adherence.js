/**
 * js/vistas/schedule-adherence.js
 *
 * Clase ScheduleAdherence: S.A semana a semana, niveles, razones, pasar OP a una semana.
 */
'use strict';

class ScheduleAdherence {
  /** Opciones del nivel 1 del S.A. */
  static saN1Options(sel) {
    let h = `<option value="">—</option>`;
    for (const [n1] of SA_ARBOL)
      h += `<option value="${Util.esc(n1)}" ${sel === n1 ? 'selected' : ''}>${Util.esc(n1)}</option>`;
    if (sel && !SA_ARBOL.some(x => x[0] === sel)) h += `<option selected>${Util.esc(sel)}</option>`;
    return h;
  }

  /** Opciones del nivel 2 del S.A según el nivel 1 (con el nivel 3 de la lista como ayuda). */
  static saN2Options(n1, sel) {
    const L = (SA_ARBOL.find(x => x[0] === n1) || [null, []])[1];
    let h = `<option value="">—</option>`;
    for (const [n2, n3] of L)
      h += `<option value="${Util.esc(n2)}" ${sel === n2 ? 'selected' : ''} title="${Util.esc(n3.join(' · '))}">${Util.esc(n2)}</option>`;
    if (sel && !L.some(x => x[0] === sel)) h += `<option selected>${Util.esc(sel)}</option>`;
    return h;
  }

  /** ¿El nivel 1 tiene nivel 2 en la lista? */
  static saTieneN2(n1) {
    return !!(SA_ARBOL.find(x => x[0] === n1) || [null, []])[1].length;
  }

  /**
   * Configuración del S.A del mes (la crea con valores por defecto): dow = día del corte (2 = martes), hora =
   * 6, regla = "fin", meta.
   */
  static saCfg() {
    S.saCfg = S.saCfg || {};
    const c = S.saCfg;
    if (c.dow == null) c.dow = 2;
    if (c.hora == null) c.hora = 6;
    if (!c.regla) c.regla = 'fin';
    if (!c.previsto) c.previsto = 'excel'; // fechas previstas: 'excel' = programa publicado (GANTT del Excel) · 'app'
    if (!c.cortes) c.cortes = {}; // { W1: 'AAAA-MM-DD' } último día de producción incluido en la semana (ajuste manual)
    if (!c.mover) c.mover = {}; // { idOrden: 'W2' } orden forzada a una semana (sale de las demás)
    if (!c.extra) c.extra = {}; // { W2: [idOrden, …] } orden agregada a una semana además de la suya
    return c;
  }

  /** Fotos semanales guardadas (semana → órdenes evaluadas al cierre). */
  static saCierres() {
    return (S.saCierres = S.saCierres || {});
  }

  /**
   * Semanas del mes entre cortes (ver sección 1).
   * @returns [{w: "W1", a: inicio, b: fin (corte), k: clave, estado}]
   */
  static saWeeks() {
    const c = ScheduleAdherence.saCfg();
    const m0 = Estado.mesRef();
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
    const keys = pts.slice(0, -1).map((a, i) => 'W' + (i + 1) + '|' + Util.dkey(a));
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
        estado: ScheduleAdherence.saCierres()[k] ? 'cerrada' : b <= now ? 'lista' : a <= now ? 'curso' : 'futura'
      };
    });
  }

  /**
   * Semana que se muestra: la elegida, la que está en curso o la última que ya llegó a su corte.
   * qué semana se muestra: la elegida, o la última que ya llegó a su corte
   */
  static saSel() {
    const ws = ScheduleAdherence.saWeeks();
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
   *       cumple tiempo  (ct)   si el fin real NO pasa de 12 h después del fin programado (terminar antes
   *                             cumple), igual que la hoja S.A: SI((fin real − fin previsto) < 0,5; 1; 0)
   *    Fechas previstas: las del programa publicado (FECHA INICIO / FINAL del GANTT del Excel importado), que son
   *    las del compromiso; si la orden no estaba en el Excel o se escoge "calculadas por la app", las de la app.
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
  static saEval(A, B, cutIn, wn) {
    const c = ScheduleAdherence.saCfg(),
      now = new Date(),
      cut = cutIn || (B < now ? B : now),
      rows = [];
    for (const o of S.ordenes) {
      if (o.tipo === 'paro' || !(+o.cajas > 0) || (LINE.tipo !== 'TAMPONES' && !o.op)) continue;
      const r = C.ord[o.id];
      if (!r) continue;
      const PP = ScheduleAdherence.saPrevisto(o, r),
        ps = PP.ps,
        pe = PP.pe;
      if (!pe || !ps) continue;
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
        if (Motor.dayStart(i).getTime() + 864e5 <= cut.getTime() + 6e4) {
          real += r.realC[i];
          if (r.realN[i] < 0) neg += r.realN[i];
        } // N-1: solo días completos antes del corte
      if (Motor.cvpNeto() && neg < 0) real = Math.max(0, real + neg);
      let lim = 0;
      for (let i = 0; i < r.realC.length; i++) {
        const e = Motor.dayStart(i).getTime() + 864e5;
        if (e <= cut.getTime() + 6e4) lim = e; // lim = fin del último día completo antes del corte
      }
      // fechas reales posteriores al último día completo no cuentan todavía
      if (rs && rs.getTime() >= lim) rs = null;
      if (re && re.getTime() >= lim) re = null;
      if (!rs) real = 0;
      const plan = +o.cajas,
        dif = plan - real;
      const cq = Math.abs(dif) / plan <= 0.1 ? 1 : 0; // cantidad: ±10 %
      const ct = re && pe && (re - pe) / 864e5 < 0.5 ? 1 : 0; // tiempo: no termina más de 12 h tarde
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
        src: PP.src,
        enCurso: !re && real > 0,
        off: !!o.saOff,
        ajuste: mv ? 'movida' : ex ? 'extra' : ''
      };
      Object.assign(x, ScheduleAdherence.saEstado(x, cut));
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
  /** Fechas previstas de una orden para el S.A: las del programa publicado (Excel) o las de la app. */
  static saPrevisto(o, r) {
    const px = S.planX && S.planX[o.maq] && S.planX[o.maq].ord ? S.planX[o.maq].ord[o.id] : null;
    if (ScheduleAdherence.saCfg().previsto === 'excel' && px && px.ini && px.fin) {
      const ps = Util.parseLocal(px.ini),
        pe = Util.parseLocal(px.fin);
      if (ps && pe && pe >= ps) return {ps, pe, src: 'excel'};
    }
    return {ps: r.start, pe: r.end, src: 'app'};
  }

  static saEstado(x, cut) {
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
                  ? `cantidad (${Util.pct(x.plan ? x.real / x.plan : 0)})`
                  : `tiempo (${((x.re - x.pe) / H > 0 ? '+' : '') + Util.n1((x.re - x.pe) / H)} h)`
          };
    const pe = x.pe.getTime();
    // pasaron 12 h de su fin programado y no ha terminado
    if (pe + 12 * H <= t)
      return {
        est: 'incumple',
        why: `debía terminar el ${Util.fdt(x.pe)} y no ha terminado (${Util.pct(x.plan ? x.real / x.plan : 0)})`,
        atrasoH: (t - pe) / H
      };
    // vence en las próximas 24 h
    if (pe < t + 24 * H)
      return {est: 'riesgo', why: `vence el ${Util.fdt(x.pe)}; lleva ${Util.pct(x.plan ? x.real / x.plan : 0)}`};
    if (!x.rs && x.ps.getTime() + 12 * H <= t)
      return {
        est: 'riesgo',
        why: `debía arrancar el ${Util.fdt(x.ps)} y no registra producción`,
        atrasoH: (t - x.ps.getTime()) / H
      };
    if (x.rs && x.rs - x.ps > 12 * H)
      return {est: 'riesgo', why: `arrancó ${Util.n1((x.rs - x.ps) / H)} h tarde`, atrasoH: (x.rs - x.ps) / H};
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
  static saCuenta(x) {
    return !x.off && Interfaz.kpiOn(x.maq);
  }

  /** Conteos de un grupo de órdenes: n, cumplen cantidad, cumplen tiempo y cumplen S.A. */
  static saStats(rows) {
    rows = rows.filter(ScheduleAdherence.saCuenta);
    return {
      n: rows.length,
      cq: rows.filter(x => x.cq).length,
      ct: rows.filter(x => x.ct).length,
      sa: rows.filter(x => x.sa).length
    };
  }

  /** a ÷ n como porcentaje ("–" si n = 0). */
  static pctOf(a, n) {
    return n ? Util.pct(a / n) : '–';
  }

  /** Fila → texto (fechas en ISO) para guardarla en la foto semanal. */
  static saSer(x) {
    return Object.assign({}, x, {
      ps: x.ps && x.ps.toISOString(),
      pe: x.pe && x.pe.toISOString(),
      rs: x.rs && x.rs.toISOString(),
      re: x.re && x.re.toISOString()
    });
  }

  /** Fila guardada → fechas reales (inverso de saSer). */
  static saDes(x) {
    return Object.assign({}, x, {
      ps: x.ps && new Date(x.ps),
      pe: x.pe && new Date(x.pe),
      rs: x.rs && new Date(x.rs),
      re: x.re && new Date(x.re)
    });
  }

  /** Meta del S.A (0,8 = 80 % por defecto). */
  static saMeta() {
    const c = ScheduleAdherence.saCfg();
    return c.meta == null ? 0.8 : c.meta;
  }

  /**
   * Corte del seguimiento diario: inicio del día siguiente al corte N-1, sin pasar del fin de la semana.
   * corte del día para el seguimiento diario: inicio del día siguiente al corte N-1, sin pasar del fin de la
   * semana
   */
  static saCutDia(w) {
    const d = Motor.dayStart(Cumplimiento.corteIdx() + 1);
    return d < w.b ? d : w.b;
  }

  /**
   * Resumen de una semana al corte: si está cerrada usa la foto guardada; si no, la evalúa (las semanas futuras
   * se evalúan a su inicio). Incluye los indicadores de saNivel.
   */
  static saResumen(w, mids) {
    const cierre = ScheduleAdherence.saCierres()[w.k],
      cut = cierre ? w.b : w.estado === 'futura' ? w.a : ScheduleAdherence.saCutDia(w);
    const all = cierre
      ? cierre.rows
          .map(ScheduleAdherence.saDes)
          .map(x => Object.assign(x, x.est ? {} : ScheduleAdherence.saEstado(x, w.b)))
      : ScheduleAdherence.saEval(w.a, w.b, cut, w.w);
    const rows = all.filter(x => !mids || mids.includes(x.maq));
    return Object.assign(
      {w, cierre, cut, rows, final: cierre || w.estado === 'lista'},
      ScheduleAdherence.saNivel(rows)
    );
  }

  /**
   * Indicadores de un grupo de órdenes frente a la meta (ver sección 3).
   * @returns {{n, c, f, rk, p, meta, perm, margen, nivel, alCorte, max, siRiesgo, sa}}
   */
  static saNivel(rows) {
    const R = rows.filter(ScheduleAdherence.saCuenta);
    const k = e => R.filter(x => x.est === e).length;
    const n = R.length,
      c = k('cumple'),
      f = k('incumple'),
      rk = k('riesgo'),
      p = k('pendiente'),
      meta = ScheduleAdherence.saMeta();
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
  static saNiveles(Rz) {
    const out = [{tipo: 'gen', nombre: LINE.nombre || 'General', ...ScheduleAdherence.saNivel(Rz.rows)}];
    const fams = Interfaz.familias();
    for (const fm of fams) {
      const ms = S.maquinas.filter(m => Interfaz.famOf(m) === fm);
      const rf = Rz.rows.filter(x => ms.some(m => m.id === x.maq));
      if (!rf.length) continue;
      if (fams.length > 1) out.push({tipo: 'fam', nombre: fm, ...ScheduleAdherence.saNivel(rf)});
      for (const m of ms) {
        const rm = rf.filter(x => x.maq === m.id);
        if (rm.length) out.push({tipo: 'maq', nombre: m.nombre, m, fam: fm, ...ScheduleAdherence.saNivel(rm)});
      }
    }
    return out;
  }

  /**
   * Texto de la alerta de un nivel ("Ojo planta"), según su nivel: perdida, limite, atento, riesgo u ok.
   * texto de alerta dinámica de un nivel
   */
  static saMsgNivel(L, w, final) {
    if (!L.n) return '';
    const quien = L.tipo === 'gen' ? `${L.nombre} (general)` : L.tipo === 'fam' ? `la familia ${L.nombre}` : L.nombre;
    const base = `${quien}: ${L.n} ${L.n > 1 ? 'órdenes' : 'orden'} programada${L.n > 1 ? 's' : ''} hasta el corte de ${w.w} (${Util.fdt(w.b)})`;
    if (final) return `${base}; S.A final ${Util.pct(L.n ? L.sa / L.n : 0)}.`;
    if (L.nivel === 'perdida')
      return `${base} y ${L.f} ya afectada${L.f > 1 ? 's' : ''}: el S.A máximo puede llegar a <b>${Util.pct(L.max)}</b>, por debajo de la meta (${Util.pct(L.meta)}).`;
    if (L.nivel === 'limite')
      return `${base} y ${L.f} ya afectada${L.f > 1 ? 's' : ''}: el S.A máximo puede llegar a <b>${Util.pct(L.max)}</b>. <b>No se puede incumplir ninguna más</b> (bajaría a ${Util.pct((L.n - L.f - 1) / L.n)}).`;
    if (L.nivel === 'atento')
      return `${base}, ninguna afectada; con tan pocas órdenes <b>una sola que falle</b> lo deja en ${Util.pct((L.n - 1) / L.n)} (meta ${Util.pct(L.meta)}).`;
    if (L.nivel === 'riesgo')
      return `${base}, ${L.f} afectada${L.f === 1 ? '' : 's'} y ${L.rk} en riesgo: máximo ${Util.pct(L.max)}; si las de riesgo fallan, queda en <b>${Util.pct(L.siRiesgo)}</b>.`;
    return `${base}, ${L.f} afectada${L.f === 1 ? '' : 's'}: máximo ${Util.pct(L.max)}; se pueden incumplir ${L.margen} más.`;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 4. FOTOS SEMANALES Y DIARIAS
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Guarda la foto de la semana: las órdenes evaluadas al corte quedan fijas aunque después cambie el programa.
   */
  static saCerrar(w) {
    const rows = ScheduleAdherence.saEval(w.a, w.b, w.b, w.w);
    Estado.mutate(
      () => {
        ScheduleAdherence.saCierres()[w.k] = {
          w: w.w,
          a: w.a.toISOString(),
          b: w.b.toISOString(),
          at: new Date().toISOString(),
          rows: rows.map(ScheduleAdherence.saSer)
        };
      },
      `Foto semanal de ${w.w} guardada`,
      {
        log: {
          tipo: 'Schedule Adherence',
          desc: `${w.w} (${Util.fdt(w.a)} → ${Util.fdt(w.b)}): S.A ${ScheduleAdherence.pctOf(ScheduleAdherence.saStats(rows).sa, ScheduleAdherence.saStats(rows).n)} · ${ScheduleAdherence.saStats(rows).n} órdenes`
        }
      }
    );
  }

  /**
   * Foto diaria automática (sin Deshacer): guarda por día los conteos de la semana en curso (n, cumple,
   * incumple, riesgo, pendiente) para ver su evolución. Solo escribe si algo cambió.
   */
  static saFotoDia(Rz) {
    if (Rz.cierre || Rz.w.estado === 'futura' || !Rz.n) return;
    const D = (S.saDia = S.saDia || {});
    const W = (D[Rz.w.k] = D[Rz.w.k] || {});
    const k = Util.dkey(new Date(Rz.cut - 1));
    const v = {n: Rz.n, c: Rz.c, f: Rz.f, r: Rz.rk, p: Rz.p, at: new Date().toISOString()};
    const o = W[k];
    if (!o || o.n !== v.n || o.c !== v.c || o.f !== v.f || o.r !== v.r || o.p !== v.p) {
      W[k] = v;
      try {
        Estado.persist();
      } catch (e) {}
    }
  }

  /** Gráfica de la evolución diaria del S.A de la semana (a partir de las fotos diarias). */
  static saChart(Rz) {
    const W = (S.saDia || {})[Rz.w.k] || {};
    const days = [];
    for (let d = new Date(Rz.w.a); d < Rz.w.b; d = new Date(d.getTime() + 864e5)) days.push(new Date(d));
    const pts = days.map(d => {
      const v = W[Util.dkey(d)];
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
                  ? `<circle cx="${X(i).toFixed(1)}" cy="${Y(p[k]).toFixed(1)}" r="4" fill="${col}" stroke="#fff" stroke-width="2"><title>${DOW[p.d.getDay()]} ${Util.fd(p.d)} · ${k === 'a' ? 'S.A al corte' : 'Máximo posible'} ${Util.pct(p[k])}</title></circle>`
                  : ''
              )
              .join('')
        : '';
    };
    return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:${w}px;height:auto" role="img" aria-label="Evolución diaria del S.A">
      ${[0, 0.5, 1].map(v => `<line x1="${L}" x2="${w - 10}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eceef3"/><text x="${L - 6}" y="${Y(v) + 4}" font-size="10" text-anchor="end" fill="#7b8594">${v * 100}%</text>`).join('')}
      <line x1="${L}" x2="${w - 10}" y1="${Y(Rz.meta)}" y2="${Y(Rz.meta)}" stroke="#005AF5" stroke-dasharray="5 4"/><text x="${w - 12}" y="${Y(Rz.meta) - 4}" font-size="10" text-anchor="end" fill="#005AF5">Meta ${Util.pct(Rz.meta)}</text>
      ${line('m', '#9aa0b8', true)}${line('a', 'var(--brand-2)')}
      ${days.map((d, i) => `<text x="${X(i)}" y="${h - 8}" font-size="10" text-anchor="middle" fill="${d < Rz.cut ? '#3d4452' : '#b3b8c4'}">${DOW[d.getDay()].slice(0, 3)} ${d.getDate()}</text>`).join('')}</svg>
      <div class="legend" style="margin-top:4px"><span><i style="background:var(--brand-2)"></i>S.A al corte (cumplidas / evaluadas)</span><span><i style="background:#9aa0b8"></i>Máximo posible de la semana</span><span class="muted">Se guarda una foto por día al abrir esta página.</span></div>`;
  }

  /**
   * Pestaña Schedule Adherence: selector de semana, alertas "Ojo planta", niveles general / familia / máquina,
   * tablero diario con una tarjeta por orden y tabla de detalle.
   */
  static renderSA(main) {
    const c = ScheduleAdherence.saCfg(),
      ws = ScheduleAdherence.saWeeks();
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
      .filter(x => ScheduleAdherence.saCierres()[x.k])
      .map(x => ({
        x,
        s: ScheduleAdherence.saStats(ScheduleAdherence.saCierres()[x.k].rows.filter(y => !mids || mids.includes(y.maq)))
      }));
    const acc = cer.reduce((a, {s}) => ({n: a.n + s.n, cq: a.cq + s.cq, ct: a.ct + s.ct, sa: a.sa + s.sa}), {
      n: 0,
      cq: 0,
      ct: 0,
      sa: 0
    });
    let h = `<div class="page-title"><h2>Schedule Adherence</h2><span class="sub">Seguimiento diario de la semana en curso y foto semanal entre cortes (${SA_DOW[c.dow]} ${Util.pad(c.hora)}:00). Criterios de la hoja Cumplimiento: cantidad (±10 %), tiempo (< 12 h) y S.A = 1 solo si cumple ambos.</span></div>
    <section class="card"><div class="card-b">
      <div class="sa-weeks">${ws
        .map(
          x => `<button class="btn sm sa-w ${x.estado} ${w && w.w === x.w ? 'primary' : ''}" data-saw="${x.w}" title="${Util.fdt(x.a)} → ${Util.fdt(x.b)}">
        <b>${x.w}</b><span class="sa-d">${Util.pad(x.a.getDate())}/${Util.pad(x.a.getMonth() + 1)}–${Util.pad(x.b.getDate())}/${Util.pad(x.b.getMonth() + 1)}</span><span class="sa-e">${est[x.estado]}</span></button>`
        )
        .join('')}</div>
      <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:end;margin-top:12px">
        <div class="fld"><label>Qué órdenes entran a la semana</label><select class="inp" id="saRegla" style="width:auto">
          <option value="fin" ${c.regla === 'fin' ? 'selected' : ''}>Fin programado dentro de la semana</option>
          <option value="finoreal" ${c.regla === 'finoreal' ? 'selected' : ''}>Fin programado o fin real dentro de la semana</option>
          <option value="cruce" ${c.regla === 'cruce' ? 'selected' : ''}>Se producen durante la semana</option></select></div>
        <div class="fld" title="Programa publicado: FECHA INICIO y FINAL del GANTT del Excel del mes (el compromiso, como la hoja S.A). Calculadas por la app: las fechas que la app recalcula con el MOT, los paros y los cambios."><label>Fechas previstas</label><select class="inp" id="saPrev" style="width:auto">
          <option value="excel" ${c.previsto !== 'app' ? 'selected' : ''}>Programa publicado (Excel)</option>
          <option value="app" ${c.previsto === 'app' ? 'selected' : ''}>Calculadas por la app</option></select></div>
        <div class="fld"><label>Corte semanal</label><div style="display:flex;gap:6px"><select class="inp" id="saDow">${SA_DOW.map((d, i) => `<option value="${i}" ${c.dow === i ? 'selected' : ''}>${d}</option>`).join('')}</select><select class="inp" id="saHora">${Array.from({length: 24}, (_, i) => `<option value="${i}" ${c.hora === i ? 'selected' : ''}>${Util.pad(i)}:00</option>`).join('')}</select></div></div>
        <div class="fld"><label>Meta S.A</label><div style="display:flex;align-items:center;gap:4px"><input class="inp num" id="saMeta" style="width:64px" value="${String(Math.round(ScheduleAdherence.saMeta() * 1000) / 10).replace('.', ',')}"> %</div></div>
        <div class="fld"><label>Corte diario (N-1)</label><input type="date" class="inp" id="corte" value="${UI.corte}" style="width:150px"></div>
        ${w && w !== ws[ws.length - 1] ? `<div class="fld" title="Si el corte real de ${w.w} se hizo otro día (p. ej. el miércoles y no el martes 06:00), indique el último día de producción que entra a ${w.w}. ${ws[ws.indexOf(w) + 1].w} empieza justo después."><label>Producción de ${w.w} incluida hasta ${w.ajustada ? '<span class="tag warn">ajustado</span>' : ''}</label><div style="display:flex;gap:6px"><input type="date" class="inp" id="saCorteW" data-w="${w.w}" value="${Util.dkey(new Date(w.b.getTime() - 864e5))}" style="width:150px">${w.ajustada ? `<button class="btn sm" data-act="saCorteReset" data-w="${w.w}" title="Volver al corte automático (${SA_DOW[c.dow]} ${Util.pad(c.hora)}:00)">↺</button>` : ''}</div></div>` : ''}
      </div></div></section>`;
    if (!w) {
      main.innerHTML = h;
      return;
    }
    const Rz = ScheduleAdherence.saResumen(w, mids);
    ScheduleAdherence.saFotoDia(Rz);
    const st = ScheduleAdherence.saStats(Rz.rows),
      rows = Rz.rows;
    const final = Rz.final,
      fut = w.estado === 'futura';
    const semaf = v => (v == null ? '' : v >= Rz.meta ? 'good' : v >= Rz.meta - 0.1 ? 'warn' : 'bad');
    // mensaje principal
    let msg = '';
    if (fut)
      msg = `<div class="note">${w.w} todavía no empieza: ${Rz.n} órdenes programadas. Con meta ${Util.pct(Rz.meta)} se pueden incumplir como máximo <b>${Rz.perm}</b>.</div>`;
    else if (!final && Rz.n) {
      if (Rz.max < Rz.meta)
        msg = `<div class="sa-alert bad">⛔ <b>Schedule Adherence afectado · riesgo alto.</b> Con ${Rz.f} órdenes incumplidas de ${Rz.n}, ${w.w} ya no puede pasar de <b>${Util.pct(Rz.max)}</b> y la meta es ${Util.pct(Rz.meta)} (se permitían ${Rz.perm}).</div>`;
      else if (Rz.margen === 0)
        msg = `<div class="sa-alert bad">⛔ <b>Schedule Adherence afectado · riesgo alto.</b> Ya se usaron las ${Rz.perm} órdenes que se podían incumplir: <b>una más y ${w.w} queda por debajo del ${Util.pct(Rz.meta)}</b> (bajaría a ${Util.pct((Rz.n - Rz.f - 1) / Rz.n)}).${Rz.rk ? ` Hay ${Rz.rk} en riesgo.` : ''}</div>`;
      else if (Rz.siRiesgo < Rz.meta)
        msg = `<div class="sa-alert warn">⚠️ <b>Atención:</b> si las ${Rz.rk} órdenes en riesgo no se cumplen, ${w.w} cae a <b>${Util.pct(Rz.siRiesgo)}</b> (meta ${Util.pct(Rz.meta)}). Margen: se pueden incumplir ${Rz.margen} más.</div>`;
      else
        msg = `<div class="sa-alert good">✓ ${w.w} va bien: ${Rz.f} incumplidas, se pueden incumplir <b>${Rz.margen}</b> más sin bajar del ${Util.pct(Rz.meta)}.</div>`;
    }
    h +=
      msg +
      `<div class="kpis">
      <div class="kpi"><div class="k">${final ? 'S.A ' + w.w : 'S.A al corte · ' + Util.fd(new Date(Rz.cut - 1))}</div><div class="v"><span class="tag ${semaf(final ? (st.n ? st.sa / st.n : null) : Rz.alCorte)}" style="font-size:22px;padding:2px 10px">${final ? ScheduleAdherence.pctOf(st.sa, st.n) : Rz.alCorte == null ? '–' : Util.pct(Rz.alCorte)}</span></div><div class="s">${final ? `${st.sa} de ${st.n} órdenes cumplen cantidad y tiempo` : `${Rz.c} cumplidas de ${Rz.c + Rz.f} que ya debían cumplirse`}</div></div>
      ${
        final
          ? ''
          : `<div class="kpi"><div class="k">Máximo posible de ${w.w}</div><div class="v">${Rz.max == null ? '–' : Util.pct(Rz.max)}</div><div class="s">si se cumplen las ${Rz.rk + Rz.p} que faltan · si fallan las ${Rz.rk} en riesgo: ${Rz.siRiesgo == null ? '–' : Util.pct(Rz.siRiesgo)}</div></div>
      <div class="kpi"><div class="k">Margen frente a la meta (${Util.pct(Rz.meta)})</div><div class="v" style="color:${Rz.margen < 0 ? 'var(--bad)' : Rz.margen === 0 ? '#b45309' : 'var(--good)'}">${Rz.margen < 0 ? Rz.margen : Rz.margen}</div><div class="s">${Rz.margen < 0 ? `${-Rz.margen} órdenes por encima de lo permitido` : `órdenes que aún se pueden incumplir (permitidas ${Rz.perm} de ${Rz.n})`}</div></div>`
      }
      <div class="kpi"><div class="k">Órdenes de ${w.w}</div><div class="sa-cnt"><span class="good">✓ ${Rz.c}</span><span class="bad">✗ ${Rz.f}</span><span class="warn">! ${Rz.rk}</span><span>· ${Rz.p}</span></div><div class="s">cumplen · incumplen · en riesgo · pendientes${rows.length - Rz.n ? ` · ${rows.length - Rz.n} no cuentan` : ''}</div></div>
      <div class="kpi"><div class="k">S.A acumulado del mes (fotos semanales)</div><div class="v">${ScheduleAdherence.pctOf(acc.sa, acc.n)}</div><div class="s">${cer.length ? cer.map(({x}) => x.w).join(', ') + ' · ' + acc.n + ' órdenes' : 'ninguna foto semanal guardada aún'}</div></div>
    </div>
    ${(() => {
      if (fut && !Rz.n) return '';
      const NV = ScheduleAdherence.saNiveles(Rz);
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
          : NV.filter(
              L => L.tipo !== 'gen' && L.nivel && L.nivel !== 'ok' && (L.tipo !== 'maq' || Interfaz.kpiOn(L.m))
            ); // el general ya va en el aviso de arriba
      return `<section class="card"><div class="card-h"><h3>${w.w} hasta el corte de la semana (${Util.fdt(w.b)})</h3><span class="muted">Cada orden se evalúa en su propio corte: su fin programado (+12 h). General, por familia y por máquina · meta ${Util.pct(ScheduleAdherence.saMeta())}</span></div>
      ${alerts.length ? `<div class="sa-alerts">${alerts.map(L => `<div class="sa-al ${lvI[L.nivel][1]}">${lvI[L.nivel][0]} <b>Ojo planta</b> · ${ScheduleAdherence.saMsgNivel(L, w, false)}</div>`).join('')}</div>` : ''}
      <div class="tscroll"><table class="t sa-niv"><thead><tr><th class="l">Nivel</th><th class="l">Familia</th><th>Programadas hasta ${Util.pad(w.b.getDate())}/${Util.pad(w.b.getMonth() + 1)}</th><th>✓ Cumplen</th><th>✗ Afectadas</th><th>! En riesgo</th><th>· Pendientes</th><th>S.A al corte</th><th>${final ? 'S.A final' : 'S.A máximo posible'}</th><th>Si fallan las de riesgo</th><th>Margen</th><th class="l">Estado</th></tr></thead><tbody>
      ${NV.map(L => {
        const E =
          L.tipo === 'maq' && !Interfaz.kpiOn(L.m)
            ? ['–', '', 'No afecta']
            : final
              ? L.n && L.sa / L.n >= L.meta
                ? ['✓', 'good', 'Cumple meta']
                : ['✗', 'bad', 'Bajo la meta']
              : lvI[L.nivel] || ['', '', ''];
        return `<tr class="lv-${L.tipo} ${L.tipo === 'maq' && !Interfaz.kpiOn(L.m) ? 'nokpi' : ''}"><td class="l">${L.tipo === 'maq' ? `<span style="display:inline-block;width:${Interfaz.familias().length > 1 ? 30 : 14}px"></span>${Interfaz.kpiBox(L.m)}<span class="mdot" style="background:${L.m.color};margin-right:6px"></span>${Util.esc(L.nombre)}` : L.tipo === 'fam' ? `<span style="display:inline-block;width:14px"></span><b>${Util.esc(L.nombre)}</b>` : `<b>${Util.esc(L.nombre)} · general</b>`}</td>
          <td class="l">${L.tipo === 'maq' ? `<input class="inp sm" list="famList" data-fam="${L.m.id}" value="${Util.esc(Interfaz.famOf(L.m))}" style="width:90px" title="Familia (línea) de la máquina">` : ''}</td>
          <td><b>${L.n}</b></td><td>${L.c}</td><td style="color:${L.f ? 'var(--bad)' : 'inherit'}"><b>${L.f}</b></td><td>${L.rk}</td><td>${L.p}</td><td>${L.alCorte == null ? '–' : Util.pct(L.alCorte)}</td>
          <td><b>${final ? ScheduleAdherence.pctOf(L.sa, L.n) : L.max == null ? '–' : Util.pct(L.max)}</b></td><td>${final || L.siRiesgo == null ? '–' : Util.pct(L.siRiesgo)}</td><td style="color:${L.margen < 0 ? 'var(--bad)' : L.margen === 0 ? '#b45309' : 'inherit'}">${final ? '–' : L.margen}</td><td class="l"><span class="tag ${E[1]}">${E[0]} ${E[2]}</span></td></tr>`;
      }).join('')}
      </tbody></table></div><datalist id="famList">${Interfaz.familias()
        .map(f => `<option value="${Util.esc(f)}">`)
        .join('')}</datalist></section>`;
    })()}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
      <div class="seg"><button data-act="saVista" data-v="tablero" class="${UI.saVista === 'tablero' ? 'on' : ''}">Tablero por día</button><button data-act="saVista" data-v="tabla" class="${UI.saVista === 'tabla' ? 'on' : ''}">Detalle</button></div>
      <div style="flex:1"></div>
      ${Rz.cierre ? `<span class="muted">Foto semanal del ${Util.fdt(new Date(Rz.cierre.at))}</span><button class="btn sm" data-act="saRecalc" title="Vuelve a calcular y reemplaza la foto con los datos actuales (OP, ZP11N, BD)">↻ Rehacer foto</button>` : ''}
      ${w.estado === 'lista' ? `<button class="btn primary" data-act="saCerrar">📷 Guardar foto semanal de ${w.w}</button>` : ''}
      ${w.estado === 'curso' ? `<span class="muted" title="Se habilita al llegar el corte semanal">La foto semanal se habilita el ${SA_DOW[w.b.getDay()]} ${Util.fdt(w.b)}</span>` : ''}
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
      h += `<div class="grid2" style="grid-template-columns:minmax(0,2.2fr) minmax(0,1fr)"><section class="card"><div class="card-h"><h3>${w.w} día a día</h3><span class="muted">Cada orden en el día de su fin programado · ${Util.fdt(w.a)} → ${Util.fdt(w.b)} · para mover una orden de semana o agregar una extra use la vista “Detalle”</span></div>
        <div class="sa-board">${days
          .map((d, i) => {
            const L = cols[i],
              nowT = Date.now(),
              today = !final && d.getTime() <= nowT && nowT < d.getTime() + 864e5,
              past = !today && d.getTime() + 864e5 <= Math.max(Rz.cut.getTime(), final ? w.b.getTime() : 0);
            const cn = L.filter(ScheduleAdherence.saCuenta),
              ok = cn.filter(x => x.est === 'cumple').length,
              ev = cn.filter(x => x.est === 'cumple' || x.est === 'incumple').length;
            return `<div class="sa-col ${past ? 'past' : ''} ${today ? 'today' : ''}"><div class="sa-ch"><b>${DOW[d.getDay()]}</b> ${Util.fd(d)}${today ? ' <span class="tag info">hoy</span>' : ''}<div class="muted" style="font-size:11px">${L.length ? `${cn.length} órd.${ev ? ' · ' + ok + '/' + ev + ' cumplen' : ''}` : 'sin órdenes'}</div></div>
            ${L.map(x => {
              const m = Motor.maqById(x.maq) || {nombre: x.maq, color: '#999'};
              const E = x.off || !Interfaz.kpiOn(x.maq) ? SA_EST.excl : SA_EST[x.est];
              return `<div class="sa-card ${x.off || !Interfaz.kpiOn(x.maq) ? 'excl' : x.est}" title="${Util.esc(x.desc || '')}${x.why ? ' · ' + Util.esc(x.why) : ''}"><div class="sa-card-h"><span class="mdot" style="background:${m.color}"></span><span>${Util.esc(m.nombre)}</span><span class="tag ${E[1]}" style="margin-left:auto">${E[2]} ${E[0]}</span></div>
                <div><b>${Util.esc(x.ref)}</b> ${x.op ? '<span class="muted">OP ' + Util.esc(x.op) + '</span>' : ''}</div>
                <div class="sa-bar"><i style="width:${Math.min(100, x.plan ? (x.real / x.plan) * 100 : 0).toFixed(0)}%"></i></div>
                <div class="muted" style="font-size:11px">${Util.n0(x.real)} / ${Util.n0(x.plan)} cj · fin ${Util.fdt(x.pe)}${x.why && x.est !== 'cumple' ? '<br>' + Util.esc(x.why) : ''}</div>${(() => {
                  const R = ArbolPerdidas.plResumenOP(x.id);
                  return R
                    ? `<div class="sa-plane" data-plarb="${Util.esc(x.id)}" title="Nivel 3 (PLAIN): causa con más minutos. Clic para ver la orden en el árbol de pérdidas">N3 · ${Util.esc(ArbolPerdidas.plCorto(R.p3[0].txt))} ${Util.pct(R.p3[0].p)} · ${Util.n0(R.min)} min</div>`
                    : '';
                })()}</div>`;
            }).join('')}</div>`;
          })
          .join('')}</div></section>
        <section class="card"><div class="card-h"><h3>Evolución diaria</h3></div><div class="card-b">${ScheduleAdherence.saChart(Rz)}</div>
          <div class="card-h" style="border-top:1px solid var(--line)"><h3>Por máquina</h3></div><div class="tscroll"><table class="t"><thead><tr><th class="l">Máquina</th><th>Órd.</th><th>✓</th><th>✗</th><th>!</th><th>S.A</th></tr></thead><tbody>
          ${S.maquinas
            .filter(m => !mids || mids.includes(m.id))
            .map(m => {
              const L = rows.filter(x => x.maq === m.id && !x.off);
              if (!L.length) return '';
              const k = e => L.filter(x => x.est === e).length,
                c2 = k('cumple'),
                f2 = k('incumple');
              return `<tr class="${Interfaz.kpiOn(m) ? '' : 'nokpi'}"><td class="l">${Interfaz.kpiBox(m)}<span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}${Interfaz.kpiTag(m)}</td><td>${L.length}</td><td>${c2}</td><td>${f2}</td><td>${k('riesgo')}</td><td><b>${final ? ScheduleAdherence.pctOf(L.filter(x => x.sa).length, L.length) : c2 + f2 ? Util.pct(c2 / (c2 + f2)) : '–'}</b></td></tr>`;
            })
            .join('')}
          </tbody></table></div></section></div>`;
    } else {
      const ck = (v, t) =>
        v
          ? `<span class="ck ok" title="${Util.esc(t || '')}">1</span>`
          : `<span class="ck no" title="${Util.esc(t || '')}">0</span>`;
      h += `<section class="card"><div class="card-h"><h3>Órdenes de ${w.w}</h3><span class="muted">${Util.fdt(w.a)} → ${Util.fdt(w.b)} · desmarque “Cuenta” para sacar una orden del S.A · nivel 1 y 2 se eligen del árbol de pérdidas del S.A; el nivel 3 sale de PLAIN (clic para ver la orden en el árbol)</span></div><div class="tscroll"><table class="t sa-t"><thead>
      <tr><th class="l" colspan="5"></th><th colspan="4" class="grp">Desempeño previsto</th><th colspan="4" class="grp r">Desempeño real (al corte)</th><th colspan="4" class="grp c">Cumplimiento</th><th colspan="3" class="grp">Razón</th><th></th></tr>
      <tr><th>Cuenta</th><th class="l">Estado</th><th class="l">Máquina</th><th class="l">OP</th><th class="l">Referencia</th><th>Cajas prog</th><th>Unidades</th><th>Inicio</th><th>Fin</th><th>Cajas fabr.</th><th>Unidades</th><th>Inicio real</th><th>Fin real</th><th>Dif. cajas</th><th>Cantidad</th><th>Tiempo</th><th>S.A</th><th class="l" title="Árbol de pérdidas del S.A: nivel 1">Nivel 1</th><th class="l" title="Nivel 2 dentro del nivel 1 (al pasar el mouse por una opción se ven sus detalles)">Nivel 2</th><th class="l" title="Causa de PLAIN con más minutos en la orden (HARM_DESCRIPTION). Clic para ver la orden en el árbol de pérdidas (niveles 3, 4 y 5)">Nivel 3 (PLAIN)</th><th class="l" title="Mover la orden a otra semana o quitarla si fue agregada como extra">Semana</th></tr></thead><tbody>
      ${
        rows
          .map(x => {
            const m = Motor.maqById(x.maq) || {nombre: x.maq, color: '#999'};
            const o = S.ordenes.find(y => y.id === x.id);
            const hrs = x.re ? (x.re - x.pe) / 36e5 : null;
            const E = x.off || !Interfaz.kpiOn(x.maq) ? SA_EST.excl : SA_EST[x.est];
            return `<tr class="${x.off || !Interfaz.kpiOn(x.maq) ? 'nokpi' : x.est === 'incumple' ? 'sa-no' : ''}"><td>${o && !Rz.cierre ? `<input type="checkbox" data-saoff="${o.id}" ${x.off ? '' : 'checked'}>` : x.off ? '–' : '✓'}</td><td class="l"><span class="tag ${E[1]}" title="${Util.esc(x.why || '')}">${E[2]} ${E[0]}</span></td><td class="l"><span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}</td><td class="l">${Util.esc(x.op) || '<span class="muted">sin OP</span>'}</td><td class="l" title="${Util.esc(x.desc || '')}"><b>${Util.esc(x.ref)}</b></td>
          <td>${Util.n0(x.plan)}</td><td>${Util.n0(x.plan * x.conteo)}</td><td title="${x.src === 'app' ? 'Fecha calculada por la app' : 'Fecha del programa publicado (Excel)'}">${Util.fdt(x.ps)}</td><td title="${x.src === 'app' ? 'Fecha calculada por la app' : 'Fecha del programa publicado (Excel)'}">${Util.fdt(x.pe)}${x.src === 'app' && ScheduleAdherence.saCfg().previsto === 'excel' ? ' <span class="tag info" title="No estaba en el Excel publicado: fecha de la app">app</span>' : ''}</td><td>${Util.n1(x.real)}</td><td>${Util.n0(x.real * (x.conteoR || x.conteo))}</td><td>${x.rs ? Util.fdt(x.rs) : '–'}</td><td>${x.re ? Util.fdt(x.re) : x.enCurso ? '<span class="muted">en curso</span>' : '–'}</td>
          <td style="color:${x.dif > 0 ? 'var(--bad)' : 'inherit'}">${Util.n1(x.dif)}</td><td>${ck(x.cq, Util.pct(x.plan ? x.real / x.plan : 0))}</td><td>${ck(x.ct, hrs != null ? (hrs > 0 ? '+' : '') + Util.n1(hrs) + ' h frente al plan (no cumple solo si pasa de +12 h)' : 'sin terminar al corte')}</td><td><b>${ck(x.sa)}</b></td>
  <td class="l">${o ? `<select class="inp sm" style="width:auto;max-width:190px" data-san1="${o.id}">${ScheduleAdherence.saN1Options(o.n1)}</select>` : ''}</td>
          <td class="l">${o ? `<select class="inp sm" style="width:auto;max-width:240px" data-san2="${o.id}" ${ScheduleAdherence.saTieneN2(o.n1) ? '' : 'disabled'}>${ScheduleAdherence.saN2Options(o.n1, o.n2)}</select>` : ''}</td>
          <td class="l nw">${ArbolPerdidas.plCeldaSA(x.id)}</td>
          <td class="l">${ScheduleAdherence.saSemanaCelda(x, o, ws, w, !!Rz.cierre)}</td></tr>`;
          })
          .join('') ||
        `<tr><td colspan="21" class="muted" style="padding:16px;text-align:center">Ninguna orden encaja en ${w.w} con el criterio elegido.</td></tr>`
      }
      </tbody></table></div></section>`;
    }
    // órdenes que van hasta el corte y quedaron por fuera: se ven en las dos vistas (tablero y detalle)
    if (!Rz.cierre) h += `<section class="card">${ScheduleAdherence.saExtraPicker(w, rows)}</section>`;
    h += `<section class="card"><div class="card-h"><h3>Semanas del mes</h3><span class="muted">Fotos semanales guardadas (no cambian aunque luego cambie la secuencia o el real)</span></div><div class="tscroll"><table class="t"><thead><tr><th class="l">Semana</th><th>Estado</th><th>Órdenes</th><th>Cantidad</th><th>Tiempo</th><th>S.A</th></tr></thead><tbody>
      ${ws
        .map(x => {
          const k = ScheduleAdherence.saCierres()[x.k];
          const s = k ? ScheduleAdherence.saStats(k.rows.filter(y => !mids || mids.includes(y.maq))) : null;
          return `<tr><td class="l"><b>${x.w}</b> <span class="muted">${Util.pad(x.a.getDate())}/${Util.pad(x.a.getMonth() + 1)}–${Util.pad(x.b.getDate())}/${Util.pad(x.b.getMonth() + 1)}</span></td><td><span class="tag ${x.estado === 'cerrada' ? 'good' : x.estado === 'lista' ? 'warn' : x.estado === 'curso' ? 'info' : ''}">${est[x.estado]}</span></td>
          <td>${s ? s.n : ''}</td><td>${s ? ScheduleAdherence.pctOf(s.cq, s.n) : ''}</td><td>${s ? ScheduleAdherence.pctOf(s.ct, s.n) : ''}</td><td><b>${s ? ScheduleAdherence.pctOf(s.sa, s.n) : ''}</b></td></tr>`;
        })
        .join('')}
      <tr class="total"><td class="l">Acumulado</td><td></td><td>${acc.n}</td><td>${ScheduleAdherence.pctOf(acc.cq, acc.n)}</td><td>${ScheduleAdherence.pctOf(acc.ct, acc.n)}</td><td><b>${ScheduleAdherence.pctOf(acc.sa, acc.n)}</b></td></tr></tbody></table></div></section>
    <div class="hint">Diario: el real es el de los días completos hasta el corte (N-1). Una orden <b>incumple</b> si terminó fuera de ±10 % o más de 12 h después de su fin previsto (terminar antes cumple), o si ya pasaron 12 h de su fin programado y no ha terminado; está <b>en riesgo</b> si vence hoy, no ha arrancado a tiempo o arrancó más de 12 h tarde. Las máquinas desmarcadas y las órdenes que no cuentan no entran al indicador.</div>`;
    main.innerHTML = h;
  }

  /**
   * Descarga el detalle de la semana en Excel (una fila por orden, con año, mes, semana, máquina, OP,
   * referencia, fechas, cantidades y resultado).
   */
  static saDownload() {
    const w = ScheduleAdherence.saWeeks().find(x => x.w === UI.saW);
    if (!w) return;
    const Rz = ScheduleAdherence.saResumen(w, null);
    const rows = Rz.rows;
    const yy = Estado.mesRef().getFullYear(),
      mm = MESES_C[Estado.mesRef().getMonth()];
    const data = rows.map(x => {
      const o = S.ordenes.find(y => y.id === x.id);
      return {
        AÑO: yy,
        MES: mm,
        SEMANA: w.w,
        MÁQUINA: (Motor.maqById(x.maq) || {}).nombre || x.maq,
        OP: x.op ? ExportarExcel.numOrStr(Motor.opKey(x.op)) : '',
        REFERENCIA: ExportarExcel.numOrStr(x.ref),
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
        'Estado al corte': ScheduleAdherence.saCuenta(x) ? SA_EST[x.est][0] : 'No cuenta',
        Detalle: x.why || '',
        'Nivel 1': o ? o.n1 || '' : '',
        'Nivel 2': o ? o.n2 || '' : '',
        'Nivel 3 (PLAIN)': (R => (R ? R.p3[0].txt : ''))(ArbolPerdidas.plResumenOP(x.id)),
        'Minutos perdidos PLAIN': (R => (R ? Math.round(R.min) : null))(ArbolPerdidas.plResumenOP(x.id)),
        'Clase A PLAIN': (R =>
          R
            ? R.p3
                .filter(z => z.clase === 'A')
                .map(z => z.txt)
                .join(' | ')
            : '')(ArbolPerdidas.plResumenOP(x.id)),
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
    XLSX.writeFile(wb, `SA_${LINE.nombre}_${w.w}_${Util.dkey(w.a)}.xlsx`);
  }

  /**
   * Agrega a Seguimiento las alertas del S.A de la semana en curso: niveles fuera de "ok", órdenes incumplidas
   * que siguen abiertas y órdenes en riesgo.
   * alertas del S.A de la semana en curso (para Seguimiento)
   */
  static saAlertas(add) {
    const w = ScheduleAdherence.saWeeks().find(x => x.estado === 'curso');
    if (!w) return;
    const Rz = ScheduleAdherence.saResumen(w, null);
    if (!Rz.n) return;
    for (const L of ScheduleAdherence.saNiveles(Rz)) {
      if (!L.n || L.nivel === 'ok' || (L.tipo === 'maq' && !Interfaz.kpiOn(L.m))) continue;
      add(
        L.nivel === 'riesgo' || L.nivel === 'atento' ? 'media' : 'alta',
        L.tipo === 'maq' ? L.m.id : '',
        `<b>Schedule Adherence ${L.nivel === 'riesgo' || L.nivel === 'atento' ? 'en riesgo' : 'afectado'}</b> · ${ScheduleAdherence.saMsgNivel(L, w, false)}`,
        {tab: 'sa'}
      );
    }
    for (const x of Rz.rows.filter(x => ScheduleAdherence.saCuenta(x) && x.est === 'incumple' && !x.re)) {
      const m = Motor.maqById(x.maq);
      add('alta', x.maq, `S.A ${w.w} · ${m ? m.nombre : x.maq} · ${x.op ? 'OP ' + x.op : ''} ref ${x.ref}: ${x.why}.`, {
        tab: 'sa'
      });
    }
    for (const x of Rz.rows.filter(x => ScheduleAdherence.saCuenta(x) && x.est === 'riesgo')) {
      const m = Motor.maqById(x.maq);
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
  static saSemanaCelda(x, o, ws, w, cerrada) {
    const tag =
      x.ajuste === 'movida'
        ? '<span class="tag info">movida</span> '
        : x.ajuste === 'extra'
          ? '<span class="tag info">extra</span> '
          : '';
    if (!o || cerrada) return tag;
    if (x.ajuste === 'extra')
      return `${tag}<button class="btn sm" data-act="saExtraDel" data-id="${o.id}" data-w="${w.w}" title="Quitar de ${w.w}">✕</button>`;
    const cur = ScheduleAdherence.saCfg().mover[o.id] || '';
    return `${tag}<select class="inp sm" style="width:auto" data-samv="${o.id}" title="Semana en la que cuenta esta orden">
      <option value="" ${cur ? '' : 'selected'}>Automática</option>${ws.map(s => `<option value="${s.w}" ${cur === s.w ? 'selected' : ''}>${s.w}</option>`).join('')}</select>`;
  }

  /**
   * Órdenes que llegan hasta el corte y el criterio automático dejó por fuera de la semana: terminan poco después
   * del corte, estaban en producción al corte o tuvieron producción durante la semana. Se marcan y se pasan en
   * bloque (cuentan solo en esta semana) o se agregan como extra (cuentan también en su semana). También se
   * pueden pegar varias OP a la vez.
   */
  static saCandidatas(w, rows) {
    const dentro = new Set(rows.map(x => x.id)),
      c = ScheduleAdherence.saCfg(),
      D = 864e5,
      out = [];
    for (const o of S.ordenes) {
      if (o.tipo === 'paro' || !(+o.cajas > 0) || (LINE.tipo !== 'TAMPONES' && !o.op) || dentro.has(o.id)) continue;
      const r = C.ord[o.id];
      if (!r) continue;
      const {ps, pe} = ScheduleAdherence.saPrevisto(o, r);
      if (!ps || !pe) continue;
      let enSemana = 0;
      for (let i = 0; i < r.realC.length; i++) {
        const a = Motor.dayStart(i);
        if (a >= w.a && a < w.b) enSemana += r.realC[i] || 0;
      }
      let motivo = '',
        orden = 9;
      if (pe >= w.b && pe < w.b.getTime() + 3 * D) (motivo = `termina ${Util.n1((pe - w.b) / 36e5)} h después del corte`), (orden = 1);
      else if (ps < w.b && pe >= w.b) (motivo = 'en producción al corte'), (orden = 2);
      else if (enSemana > 0) (motivo = `${Util.n0(enSemana)} cj producidas en la semana`), (orden = 3);
      else if (pe < w.a && pe >= w.a.getTime() - 2 * D && r.prodC > 0 && r.prodC < 0.9 * +o.cajas) (motivo = 'debía terminar antes y sigue abierta'), (orden = 4);
      if (!motivo) continue;
      // se marcan de una vez las que terminan hasta 24 h después del corte o estaban en producción al corte
      const marca = (orden === 1 && pe - w.b <= D) || (orden === 2 && r.prodC > 0);
      out.push({o, r, ps, pe, motivo, orden, marca, en: c.mover[o.id] || ''});
    }
    out.sort((a, b) => S.maquinas.findIndex(m => m.id === a.o.maq) - S.maquinas.findIndex(m => m.id === b.o.maq) || a.pe - b.pe);
    return out;
  }

  static saExtraPicker(w, rows) {
    const L = ScheduleAdherence.saCandidatas(w, rows);
    const fila = x => {
      const m = Motor.maqById(x.o.maq) || {nombre: x.o.maq, color: '#999'};
      const pct = +x.o.cajas ? x.r.prodC / +x.o.cajas : 0;
      return `<tr><td><input type="checkbox" data-sacand="${x.o.id}" ${x.marca ? 'checked' : ''}></td><td class="l"><span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}</td><td class="l">${Util.esc(x.o.op || '')}</td><td class="l" title="${Util.esc(x.r.desc || '')}"><b>${Util.esc(x.o.ref)}</b></td><td>${Util.n0(+x.o.cajas)}</td><td>${Util.fdt(x.ps)}</td><td>${Util.fdt(x.pe)}</td><td>${Util.pct(pct)}</td><td class="l">${Util.esc(x.motivo)}${x.en ? ` <span class="tag info">cuenta en ${x.en}</span>` : ''}</td></tr>`;
    };
    return `<details class="card-b sa-cand" ${L.length ? 'open' : ''} style="border-top:1px solid var(--line)"><summary><b style="font-size:12.5px">Órdenes que van hasta el corte de ${w.w} y quedaron por fuera (${L.length})</b> <span class="muted" style="font-size:11.5px">· marcadas: las que terminan hasta 24 h después del corte o estaban en producción al corte</span></summary>
      ${L.length ? `<div class="tscroll" style="margin-top:8px"><table class="t"><thead><tr><th><input type="checkbox" id="saCandTodas" title="Marcar o desmarcar todas"></th><th class="l">Máquina</th><th class="l">OP</th><th class="l">Referencia</th><th>Cajas prog</th><th>Inicio previsto</th><th>Fin previsto</th><th>Producido</th><th class="l">Por qué aparece</th></tr></thead><tbody>${L.map(fila).join('')}</tbody></table></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn sm primary" data-act="saCandPasar" data-modo="mover" data-w="${w.w}">Pasar marcadas a ${w.w}</button><button class="btn sm" data-act="saCandPasar" data-modo="extra" data-w="${w.w}">Agregar marcadas como extra</button><span class="muted" style="font-size:11.5px;align-self:center">Pasar: cuentan solo en ${w.w}. Extra: cuentan en ${w.w} y también en su semana. Para devolver una orden, en la columna “Semana” elija “Automática”.</span></div>` : '<div class="muted" style="margin-top:6px">No hay órdenes cerca del corte por fuera de la semana.</div>'}
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px"><b style="font-size:12.5px">＋ Pasar OP a ${w.w}</b><input class="inp sm" id="saOpIn" placeholder="Una o varias OP: 1470197, 1470201…" style="width:300px" data-w="${w.w}"><button class="btn sm" data-act="saOpPasar" data-w="${w.w}">Pasar a ${w.w}</button></div></details>`;
  }

  /** Pasa a la semana w las órdenes con la OP escrita en el campo "Pasar OP" (cuentan solo en esa semana). */
  /** Pasa (modo 'mover') o agrega como extra (modo 'extra') las órdenes marcadas en la lista de candidatas. */
  static saCandPasar(w, modo) {
    const ids = Util.$$('[data-sacand]')
      .filter(x => x.checked)
      .map(x => x.dataset.sacand);
    if (!ids.length) return Util.toast('Marque al menos una orden');
    const L = S.ordenes.filter(o => ids.includes(o.id));
    Estado.mutate(
      () => {
        const c = ScheduleAdherence.saCfg();
        for (const o of L) {
          if (modo === 'extra') {
            if (!(c.extra[w] || []).includes(o.id)) (c.extra[w] = c.extra[w] || []).push(o.id);
          } else {
            c.mover[o.id] = w;
            for (const k in c.extra) c.extra[k] = c.extra[k].filter(x => x !== o.id);
          }
        }
      },
      `${L.length} orden${L.length > 1 ? 'es' : ''} ${modo === 'extra' ? 'agregada' + (L.length > 1 ? 's' : '') + ' como extra a' : 'pasada' + (L.length > 1 ? 's' : '') + ' a'} ${w}`,
      {log: {tipo: 'Schedule Adherence', desc: `${modo === 'extra' ? 'Extra en' : 'Pasadas a'} ${w}: ${L.map(o => (o.op ? 'OP ' + o.op : 'ref ' + o.ref)).join(', ')}`}}
    );
  }

  static saPasarOp(w) {
    const inp = Util.$('#saOpIn');
    const ops = String((inp && inp.value) || '')
      .replace(/OP/gi, ' ')
      .split(/[\s,;]+/)
      .map(x => x.trim())
      .filter(Boolean);
    if (!ops.length) return Util.toast('Escriba la OP');
    const op = ops.join(', ');
    const L = S.ordenes.filter(o => o.tipo !== 'paro' && ops.includes(String(o.op || '').trim()));
    if (!L.length) return Util.toast(`No hay ninguna orden con la OP ${op} en el programa`);
    Estado.mutate(
      () => {
        const c = ScheduleAdherence.saCfg();
        for (const o of L) {
          c.mover[o.id] = w;
          for (const k in c.extra) c.extra[k] = c.extra[k].filter(x => x !== o.id); // una orden movida deja de ser extra
        }
      },
      `OP ${op} pasada a ${w}`,
      {
        log: {
          tipo: 'Schedule Adherence',
          desc: `OP ${op} (${L.map(o => 'ref ' + o.ref).join(', ')}): cuenta solo en ${w}`
        }
      }
    );
  }
}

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

const SA_DOW = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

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
