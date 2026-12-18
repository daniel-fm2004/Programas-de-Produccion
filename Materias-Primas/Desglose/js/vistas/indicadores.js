/**
 * js/vistas/indicadores.js
 *
 * Clase Indicadores: ajustes compartidos, seguimiento, Schedule Adherence, alertas, actualizar y lectura MHTML.
 */
'use strict';

class Indicadores {
  /** Guarda la configuración local. */
  static mpSave() {
    try {
      localStorage.setItem('mpCfg', JSON.stringify(MPCFG));
    } catch (e) {}
  }

  /** Nombre de máquina normalizado (mayúsculas, espacios simples). */
  static mpKey(n) {
    return String(n || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  /** ¿La máquina afecta los indicadores? */
  static mpKpiOn(name) {
    return !MPCFG.kpiOff[Indicadores.mpKey(name)];
  }

  /** Familia de la máquina: la elegida, o INYECCIÓN para la inyectora y MATERIAS PRIMAS para las demás. */
  static mpFam(name) {
    return MPCFG.fam[Indicadores.mpKey(name)] || (/INYECTORA/i.test(name) ? 'INYECCIÓN' : 'MATERIAS PRIMAS');
  }

  /** Familias distintas de las máquinas. */
  static mpFams() {
    return [...new Set((ST.machines || []).map(m => Indicadores.mpFam(m.name)))];
  }

  /** Casilla para marcar o desmarcar una máquina en los indicadores. */
  static kpiBoxMP(name) {
    return `<input type="checkbox" class="mpk" data-kpi="${Interfaz.esc(name)}" ${Indicadores.mpKpiOn(name) ? 'checked' : ''} title="${Indicadores.mpKpiOn(name) ? 'Afecta los indicadores (TOTAL, seguimiento, S.A). Desmarque para excluirla.' : 'No afecta los indicadores. Marque para incluirla.'}">`;
  }

  /** Conecta las casillas de indicadores: guarda el cambio y recalcula el cumplimiento. */
  static bindKpiMP() {
    Interfaz.$$('input.mpk').forEach(
      c =>
        (c.onchange = () => {
          const k = Indicadores.mpKey(c.dataset.kpi);
          if (c.checked) delete MPCFG.kpiOff[k];
          else MPCFG.kpiOff[k] = 1;
          Indicadores.mpSave();
          Interfaz.toast(`${c.dataset.kpi} ${c.checked ? 'vuelve a afectar' : 'ya no afecta'} los indicadores`);
          Interfaz.run(Interfaz.api('/api/cutoff', {cutoff: ST.cumpl ? ST.cumpl.cutoff : null}));
        })
    );
  }

  /** Fracción como porcentaje ("–" si no es válida). */
  static pctS(v, d = 1) {
    return v == null || !isFinite(v) ? '–' : Interfaz.fmtN(v * 100, d) + '%';
  }

  /**
   * Hora de inicio del día de producción (la del origen del programa, normalmente 06:00).
   * día de producción: empieza a la hora del origen del programa (06:00)
   */
  static mpHora() {
    const o = Interfaz.D(ST.origin);
    return o ? o.getHours() + o.getMinutes() / 60 : 6;
  }

  /** Inicio del día de producción de una fecha "aaaa-mm-dd" (esa fecha a la hora del origen). */
  static dayIniMP(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const h = Indicadores.mpHora();
    return new Date(y, m - 1, d, Math.floor(h), Math.round((h % 1) * 60));
  }

  /** Fecha → "aaaa-mm-dd". */
  static isoOf(dt) {
    return `${dt.getFullYear()}-${Interfaz.pad(dt.getMonth() + 1)}-${Interfaz.pad(dt.getDate())}`;
  }

  /** Fecha → "lun 01/12 06:00". */
  static fdt2(d) {
    return d
      ? `${DIA[d.getDay()]} ${Interfaz.pad(d.getDate())}/${Interfaz.pad(d.getMonth() + 1)} ${Interfaz.pad(d.getHours())}:${Interfaz.pad(d.getMinutes())}`
      : '–';
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * DÍAS DE ADELANTO / ATRASO (mismo método que los otros programas)
   *    Se compara lo producido hasta el corte (R) contra el plan acumulado del mes:
   *       cum[k] = plan del día 0 al día k−1;  Pc = plan acumulado al corte;  T = plan del mes;  t0 = corte + 1
   *    Se busca el momento x en que el plan acumulado alcanza R, interpolando dentro del día:
   *       x = k + (R − cum[k]) ÷ (cum[k+1] − cum[k])
   *       días de adelanto (+) o atraso (−) = x − t0
   *    Proyecciones:  cierre si mantiene el desfase = R + (T − Pc)   ·   al ritmo de 7 días = R +
   *                   promedio diario × días restantes
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Adelanto o atraso de una máquina (ver sección).
   * @param l línea de ST.cumpl.lines (plan y real por día)
   * @returns {{days, cum, R, Pc, T, x, t0, dias, r7, p7, proyPlan, proyRitmo, Nm, sinReal, und}}
   */
  static segMP(l) {
    const C = ST.cumpl,
      days = [];
    for (
      let d = Interfaz.D(C.first);
      Indicadores.isoOf(d) <= C.last;
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
    )
      days.push(Indicadores.isoOf(d));
    const P = l.planAll || {},
      Rr = l.realAll || {},
      ti = days.indexOf(C.cutoff),
      t0 = ti + 1;
    const cum = [0];
    days.forEach((d, i) => cum.push(cum[i] + (P[d] || 0)));
    let R = 0;
    for (let i = 0; i < t0; i++) R += Rr[days[i]] || 0;
    const Pc = cum[t0],
      T = cum[days.length],
      Nm = days.length;
    let x;
    if (R >= Pc) {
      let k = t0;
      while (k < Nm && cum[k + 1] <= R) k++;
      x = k >= Nm ? Nm + (R - T) / Math.max(1, T / Nm) : k + (R - cum[k]) / Math.max(1e-9, cum[k + 1] - cum[k]); // adelantada: interpolación (o extensión al ritmo promedio)
    } else {
      let k = t0;
      while (k > 0 && cum[k - 1] >= R) k--;
      k = Math.max(1, k);
      x = k - 1 + (R - cum[k - 1]) / Math.max(1e-9, cum[k] - cum[k - 1]); // atrasada: interpolación dentro del día
      if (!isFinite(x)) x = 0;
    }
    const dias = x - t0;
    let r7 = 0,
      p7 = 0;
    for (let i = Math.max(0, t0 - 7); i < t0; i++) {
      r7 += Rr[days[i]] || 0;
      p7 += P[days[i]] || 0;
    }
    const nd = Math.min(7, t0),
      rest = Nm - t0;
    const proyPlan = R + (T - Pc), // cierre si mantiene el desfase / al ritmo de los últimos 7 días
      proyRitmo = R + (nd ? r7 / nd : 0) * rest;
    const sinReal = [];
    for (let i = Math.max(0, t0 - 3); i < t0; i++)
      if (!(Rr[days[i]] > 0) && (P[days[i]] || 0) > 0) sinReal.push(days[i]);
    return {
      l,
      days,
      cum,
      R,
      Pc,
      T,
      x,
      t0,
      dias,
      r7,
      p7,
      proyPlan,
      proyRitmo,
      Nm,
      sinReal,
      und: l.unidades ? 'und' : 'kg'
    };
  }

  /** Texto de los días: "al día", "1,5 días atrasada"… */
  static segTxtMP(d) {
    return Math.abs(d) < 0.05 ? 'al día' : `${Interfaz.fmtN(Math.abs(d), 1)} días ${d < 0 ? 'atrasada' : 'adelantada'}`;
  }

  /** Fecha y hora que corresponde al momento x (en días con decimales) del plan. */
  static tAtMP(G, v) {
    const i = Math.floor(v);
    const base = Indicadores.dayIniMP(G.days[Math.min(G.days.length - 1, Math.max(0, i))]);
    return new Date(base.getTime() + (v - i) * 864e5 + (i >= G.days.length ? (i - G.days.length + 1) * 864e5 : 0));
  }

  /** Ventana "¿cómo se calcula?" de una máquina: los 3 pasos con la tabla de plan acumulado día a día. */
  static segExplicaMP(name) {
    const l = ST.cumpl.lines.find(x => x.name === name);
    if (!l) return;
    const G = Indicadores.segMP(l);
    const atr = G.dias < -0.05,
      adl = G.dias > 0.05,
      col = atr ? 'var(--err)' : adl ? '#1f7a45' : 'inherit';
    const tX = Indicadores.tAtMP(G, G.x),
      hoy = Indicadores.dayIniMP(G.days[Math.min(G.t0, G.days.length - 1)]);
    if (G.t0 >= G.days.length) hoy.setDate(hoy.getDate() + 1);
    const kx = Math.min(G.Nm - 1, Math.max(0, Math.floor(G.x))),
      pD = G.cum[kx + 1] - G.cum[kx],
      frac = G.x - kx;
    const rows = [];
    for (let i = Math.max(0, Math.min(kx, G.t0 - 1) - 1); i <= Math.min(G.Nm - 1, Math.max(kx, G.t0 - 1)); i++)
      rows.push(i);
    const dl = iso => {
      const d = Interfaz.D(iso);
      return `${DIA[d.getDay()]} ${Interfaz.fmtD(iso, false)}`;
    };
    Interfaz.modal(`<div class="mpx-exp"><h3>Cómo se calcula · ${Interfaz.esc(name)}</h3>
      <div class="mpx-hero" style="border-color:${col}"><div class="mpx-big" style="color:${col}">${Interfaz.esc(name)} va ${Indicadores.segTxtMP(G.dias)}</div>
        Lo que lleva producido hoy es lo que el plan esperaba tener el <b>${Indicadores.fdt2(tX)}</b>.${Math.abs(G.dias) < 0.05 ? '' : ` De ahí a hoy (${Indicadores.fdt2(hoy)}) hay <b>${Interfaz.fmtN(Math.abs(G.dias), 1)} días</b> de ${atr ? 'atraso' : 'adelanto'}.`}</div>
      ${G.sinReal.length ? `<div class="mpx-warn"><i class="sev warn"></i><b>Ojo:</b> ${G.sinReal.map(dl).join(' y ')} no ${G.sinReal.length > 1 ? 'tienen' : 'tiene'} producción cargada. Si falta subir el archivo de producción, cárgalo: el atraso va a bajar.</div>` : ''}
      <div class="mpx-bar"><span>Plan hasta ayer</span><b>${Interfaz.fmtN(G.Pc)} ${G.und}</b><div class="mpx-track"><i style="width:100%;background:#d9dcea"></i></div>
        <span>Real hasta ayer</span><b>${Interfaz.fmtN(G.R)} ${G.und}</b><div class="mpx-track"><i style="width:${G.Pc ? Math.min(100, (G.R / G.Pc) * 100) : 0}%;background:${col}"></i></div></div>
      <p class="muted small">${G.R < G.Pc ? `Faltan <b>${Interfaz.fmtN(G.Pc - G.R)} ${G.und}</b> para estar al día.` : `Lleva <b>${Interfaz.fmtN(G.R - G.Pc)} ${G.und}</b> más de lo planeado.`}</p>
      <h4>¿Cómo se saca ese número? En 3 pasos</h4>
      <div class="mpx-step"><span>1</span><div><b>Cuánto llevamos.</b> Todo lo producido en el mes hasta ayer: <b>${Interfaz.fmtN(G.R)} ${G.und}</b>.</div></div>
      <div class="mpx-step"><span>2</span><div><b>Cuándo debíamos llevar eso.</b> Se va sumando el plan día a día:
        <table class="xl mpx-t"><thead><tr class="only"><th>Al final del día</th><th class="num">El plan esperaba llevar</th><th></th></tr></thead><tbody>
        ${rows.map(i => `<tr class="${i === kx ? 'mpx-hl' : ''}"><td>${dl(G.days[i])}</td><td class="num">${Interfaz.fmtN(G.cum[i + 1])}</td><td>${i === kx ? `← aquí se pasa de ${Interfaz.fmtN(G.R)}` : i === G.t0 - 1 ? '← ayer (corte)' : ''}</td></tr>`).join('')}</tbody></table>
        ${pD > 0 ? `El ${dl(G.days[kx])} el plan pedía ${Interfaz.fmtN(pD)} ${G.und}; para llegar a ${Interfaz.fmtN(G.R)} hacía falta el ${Interfaz.fmtN(frac * 100, 0)} % de ese día → <b>${Indicadores.fdt2(tX)}</b>.` : ''}</div></div>
      <div class="mpx-step"><span>3</span><div><b>Se cuentan los días</b> de ese momento a hoy: <b style="color:${col}">${Indicadores.segTxtMP(G.dias)}</b>.</div></div>
      <h4>¿Por qué no coincide con el atraso de las órdenes?</h4>
      <ul class="small"><li><b>Mide cosas distintas:</b> aquí cuenta cuánto volumen falta; las órdenes miden a qué hora terminó cada una.</li><li><b>Las órdenes van en fila:</b> si una se atrasa empuja a la siguiente; por eso sus atrasos no se suman.</li><li><b>No todos los días pesan igual:</b> si el plan de un día es bajo (paros), lo que falta equivale a más días.</li></ul>
      <div class="modalbtns"><button class="primary" id="mpxClose">Cerrar</button></div></div>`);
    Interfaz.$('#mpxClose').onclick = Interfaz.closeModal;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * SCHEDULE ADHERENCE DE MATERIAS PRIMAS
   *    Semanas entre cortes (por defecto martes 06:00). Entra a la semana la orden cuyo FIN programado cae en
   *    ella.
   *    Como la ZP11N2 trae la producción POR DÍA (sin hora), el tiempo se mide así:
   *       terminada  si está cerrada, si lleva ≥ 90 % de los kg, o si la orden siguiente ya tiene producción
   *       fin real   = mitad (12:00 h después del inicio) del último día con producción
   *       cumple tiempo    si |fin real − fin programado| ≤ 18 h
   *       cumple cantidad  si |kg reales − kg programados| ÷ programados ≤ 10 %
   *    Estado al corte: cumple / incumple (también si pasaron 24 h de su fin sin terminar) / riesgo (vence en
   *    menos de 24 h, o debía arrancar hace 24 h sin producción) / pendiente.
   *    Niveles y meta: igual que en los otros programas (permitidas = ⌊n × (1 − meta)⌋, margen = permitidas −
   *    incumplidas).
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Ajustes manuales del S.A del archivo abierto (corte por semana, órdenes movidas y extra). */
  static saAjMP() {
    const A = (MPCFG.saAj[ST.file] = MPCFG.saAj[ST.file] || {});
    A.cortes = A.cortes || {};
    A.mover = A.mover || {};
    A.extra = A.extra || {};
    return A;
  }

  /** Semanas del mes entre cortes, con su estado (futura, en curso, lista, cerrada). */
  static saWeeksMP() {
    const C = ST.cumpl,
      ini = Indicadores.dayIniMP(C.first),
      fin = new Date(Indicadores.dayIniMP(C.last).getTime() + 864e5),
      now = new Date();
    const cuts = [];
    for (let d = new Date(ini); d <= fin; d = new Date(d.getTime() + 36e5))
      if (d.getDay() === MPCFG.dow && d.getHours() === MPCFG.hora && d.getMinutes() === 0 && d > ini)
        cuts.push(new Date(d));
    if (!cuts.length || cuts[cuts.length - 1] < fin) cuts.push(fin);
    // corte manual: "producción incluida hasta el día X" → la semana termina al inicio del día X + 1
    const A = Indicadores.saAjMP();
    for (let i = 0; i < cuts.length - 1; i++) {
      const ov = A.cortes['W' + (i + 1)];
      if (!ov) continue;
      const b = new Date(Indicadores.dayIniMP(ov).getTime() + 864e5);
      if (b > (i ? cuts[i - 1] : ini) && b < cuts[i + 1]) cuts[i] = b;
    }
    const ws = [];
    let a = ini;
    cuts.forEach((b, i) => {
      const k = `W${i + 1}`;
      const ce = !!(MPCFG.fotos[ST.file] || {})[k];
      ws.push({
        w: k,
        k,
        a,
        b,
        ajustada: !!A.cortes[k],
        estado: ce ? 'cerrada' : b <= now ? 'lista' : a <= now ? 'curso' : 'futura'
      });
      a = b;
    });
    return ws;
  }

  /**
   * Evalúa las órdenes de la semana al corte (ver sección).
   * @returns filas por orden: plan, real, fechas, terminada, cq, ct, sa, estado y motivo
   */
  static saEvalMP(w, cut) {
    const rows = [],
      H = 36e5;
    const cutIso = Indicadores.isoOf(new Date(cut.getTime() - 864e5 + 6e4 - Indicadores.mpHora() * H)); // último día de producción completo antes del corte
    for (const m of ST.machines)
      m.active.forEach((o, i) => {
        if (+o.ref === PARO_REF || !(o.kg > 0)) return;
        const pe = Interfaz.D(o.fin),
          ps = Interfaz.D(o.ini);
        // entra si su fin cae en la semana; una orden movida solo cuenta en su semana destino; una extra se suma
        const A = Indicadores.saAjMP(),
          mv = A.mover[o.uid],
          nat = !!pe && pe >= w.a && pe < w.b,
          ex = !mv && !nat && (A.extra[w.w] || []).includes(o.uid);
        if (!pe || (mv ? mv !== w.w : !nat && !ex)) return;
        let real = 0,
          last = null,
          first = null;
        for (const [d, v] of Object.entries(o.real || {}).sort())
          if (d <= cutIso && v > 0) {
            real += v;
            last = last && last > d ? last : d;
            first = first || d;
          }
        const nxt = m.active
          .slice(i + 1)
          .some(q => Object.entries(q.real || {}).some(([d, v]) => d <= cutIso && v > 0));
        const term = !!(o.closed || real >= o.kg * 0.9 || (nxt && real > 0)); // terminada: cerrada, ≥ 90 % o ya arrancó la siguiente
        const re = term && last ? new Date(Indicadores.dayIniMP(last).getTime() + 12 * H) : null; // mitad del último día con producción
        const cq = Math.abs(real - o.kg) / o.kg <= 0.1 ? 1 : 0, // cantidad ±10 % · tiempo ≤ 18 h
          ct = re ? (Math.abs(re - pe) <= 18 * H ? 1 : 0) : 0;
        const x = {
          uid: o.uid,
          maq: m.name,
          ref: o.ref,
          desc: o.desc,
          op: o.op_sap || '',
          plan: o.kg,
          real,
          ps,
          pe,
          last,
          first,
          term,
          cq,
          ct,
          sa: cq && ct && term ? 1 : 0,
          off: !!MPCFG.saOff[o.uid],
          ajuste: mv ? 'movida' : ex ? 'extra' : ''
        };
        const t = cut.getTime();
        if (term)
          Object.assign(
            x,
            x.sa
              ? {est: 'cumple', why: ''}
              : {
                  est: 'incumple',
                  why:
                    !cq && !ct
                      ? 'cantidad y tiempo'
                      : !cq
                        ? `cantidad (${Indicadores.pctS(real / o.kg, 0)})`
                        : `tiempo (terminó el ${Interfaz.fmtD(last, false)}, debía el ${Indicadores.fdt2(pe)})`
                }
          );
        else if (pe.getTime() + 24 * H <= t)
          Object.assign(x, {
            est: 'incumple',
            why: `debía terminar el ${Indicadores.fdt2(pe)} y no ha terminado (${Indicadores.pctS(real / o.kg, 0)})`
          });
        else if (pe.getTime() < t + 24 * H)
          Object.assign(x, {
            est: 'riesgo',
            why: `vence el ${Indicadores.fdt2(pe)}; lleva ${Indicadores.pctS(real / o.kg, 0)}`
          });
        else if (!first && ps && ps.getTime() + 24 * H <= t)
          Object.assign(x, {est: 'riesgo', why: `debía arrancar el ${Indicadores.fdt2(ps)} y no registra producción`});
        else Object.assign(x, {est: 'pendiente', why: first ? 'en curso, a tiempo' : 'aún no arranca'});
        rows.push(x);
      });
    return rows.sort((a, b) => a.pe - b.pe);
  }

  /** ¿La orden cuenta? (no excluida y de una máquina en indicadores) */
  static saCuentaMP(x) {
    return !x.off && Indicadores.mpKpiOn(x.maq);
  }

  /**
   * Indicadores frente a la meta: permitidas = ⌊n × (1 − meta)⌋, margen = permitidas − incumplidas, máximo
   * posible = (n − f) ÷ n, y nivel (perdida, limite, atento, riesgo, ok).
   */
  static saNivelMP(rows) {
    const R = rows.filter(Indicadores.saCuentaMP);
    const k = e => R.filter(x => x.est === e).length;
    const n = R.length,
      c = k('cumple'),
      f = k('incumple'),
      rk = k('riesgo'),
      p = k('pendiente'),
      meta = MPCFG.meta,
      perm = Math.floor(n * (1 - meta) + 1e-9),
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
      siRiesgo: n ? (n - f - rk) / n : null
    };
  }

  /** Resumen de la semana al corte: filas, nivel general, por familia y por máquina. */
  static saResumenMP(w) {
    const cutD = (() => {
      const C = ST.cumpl;
      const d = new Date(Indicadores.dayIniMP(C.cutoff).getTime() + 864e5);
      return d < w.b ? d : w.b;
    })();
    const cut = w.estado === 'lista' || w.estado === 'cerrada' ? w.b : w.estado === 'futura' ? w.a : cutD;
    const rows = Indicadores.saEvalMP(w, cut);
    const nv = [{tipo: 'gen', nombre: 'Materias primas', ...Indicadores.saNivelMP(rows)}];
    const fams = Indicadores.mpFams();
    for (const fm of fams) {
      const ms = ST.machines.filter(m => Indicadores.mpFam(m.name) === fm);
      const rf = rows.filter(x => ms.some(m => m.name === x.maq));
      if (!rf.length) continue;
      if (fams.length > 1) nv.push({tipo: 'fam', nombre: fm, ...Indicadores.saNivelMP(rf)});
      for (const m of ms) {
        const rm = rf.filter(x => x.maq === m.name);
        if (rm.length) nv.push({tipo: 'maq', nombre: m.name, ...Indicadores.saNivelMP(rm)});
      }
    }
    return {w, cut, rows, nv, final: w.estado === 'lista' || w.estado === 'cerrada', ...nv[0]};
  }

  /** Texto de la alerta de un nivel ("Ojo planta"). */
  static saMsgMP(L, w) {
    const quien =
      L.tipo === 'gen' ? 'Materias primas (general)' : L.tipo === 'fam' ? `la familia ${L.nombre}` : L.nombre;
    const base = `${quien}: ${L.n} ${L.n > 1 ? 'órdenes' : 'orden'} programada${L.n > 1 ? 's' : ''} hasta el corte de ${w.w} (${Indicadores.fdt2(w.b)})`;
    if (L.nivel === 'perdida')
      return `${base} y ${L.f} ya afectada${L.f > 1 ? 's' : ''}: el S.A máximo puede llegar a <b>${Indicadores.pctS(L.max)}</b>, por debajo de la meta (${Indicadores.pctS(L.meta, 0)}).`;
    if (L.nivel === 'limite')
      return `${base} y ${L.f} ya afectada${L.f > 1 ? 's' : ''}: máximo <b>${Indicadores.pctS(L.max)}</b>. <b>No se puede incumplir ninguna más</b> (bajaría a ${Indicadores.pctS((L.n - L.f - 1) / L.n)}).`;
    if (L.nivel === 'atento')
      return `${base}, ninguna afectada; con tan pocas órdenes <b>una sola que falle</b> lo deja en ${Indicadores.pctS((L.n - 1) / L.n)}.`;
    if (L.nivel === 'riesgo')
      return `${base}, ${L.f} afectada${L.f === 1 ? '' : 's'} y ${L.rk} en riesgo: si las de riesgo fallan queda en <b>${Indicadores.pctS(L.siRiesgo)}</b>.`;
    return `${base}, ${L.f} afectada${L.f === 1 ? '' : 's'}: máximo ${Indicadores.pctS(L.max)}; se pueden incumplir ${L.margen} más.`;
  }

  /** Hoja Schedule Adherence: semanas, alertas, niveles, tablero diario y detalle. */
  static renderSA() {
    if (!ST.cumpl) {
      Interfaz.$('#sheet').innerHTML = '';
      return;
    }
    const ws = Indicadores.saWeeksMP();
    V.saW = V.saW || '';
    let w =
      ws.find(x => x.w === V.saW) ||
      ws.find(x => x.estado === 'curso') ||
      [...ws].reverse().find(x => x.estado !== 'futura') ||
      ws[0];
    V.saW = w.w;
    Interfaz.$('#toolbar').innerHTML =
      `<b>Schedule Adherence</b><span class="sep"></span>${ws.map(x => `<button class="small ${x.w === w.w ? 'primary' : ''}" data-saw="${x.w}" title="${Indicadores.fdt2(x.a)} → ${Indicadores.fdt2(x.b)}">${x.w} <span class="muted small">${Interfaz.pad(x.a.getDate())}/${Interfaz.pad(x.a.getMonth() + 1)}–${Interfaz.pad(x.b.getDate())}/${Interfaz.pad(x.b.getMonth() + 1)} · ${{cerrada: 'foto ✓', lista: 'cerró', curso: 'en curso', futura: 'próxima'}[x.estado]}</span></button>`).join('')}
      <span class="sep"></span><label>Meta <input id="saMeta" size="3" value="${Interfaz.fmtN(MPCFG.meta * 100, 0)}">%</label>
      <label>Corte <select id="saDow">${DOWL.map((d, i) => `<option value="${i}" ${MPCFG.dow === i ? 'selected' : ''}>${d}</option>`).join('')}</select><select id="saHora">${Array.from({length: 24}, (_, i) => `<option value="${i}" ${MPCFG.hora === i ? 'selected' : ''}>${Interfaz.pad(i)}:00</option>`).join('')}</select></label>
      ${w !== ws[ws.length - 1] ? `<span class="sep"></span><label title="Si el corte real de ${w.w} se hizo otro día, indique el último día de producción que entra a ${w.w}">${w.w} incluye hasta <input type="date" id="saCorteW" value="${Indicadores.isoOf(new Date(w.b.getTime() - 864e5))}">${w.ajustada ? ' <button class="small" id="saCorteReset" title="Volver al corte automático">↺</button>' : ''}</label>` : ''}
      <span class="grow"></span>${w.estado === 'lista' ? `<button class="primary" id="saFoto">Guardar foto semanal de ${w.w}</button>` : ''}`;
    const Rz = Indicadores.saResumenMP(w);
    const nvI = {
      perdida: ['<i class="sev late"></i>', 'late', 'Meta perdida'],
      limite: ['<i class="sev late"></i>', 'late', 'Sin margen'],
      atento: ['<i class="sev warn"></i>', 'warn', 'Ninguna puede fallar'],
      riesgo: ['<i class="sev warn"></i>', 'warn', 'En riesgo'],
      ok: ['<i class="sev ok"></i>', 'ok', 'Bien']
    };
    // foto diaria (evolución)
    if (w.estado === 'curso' && Rz.n) {
      const B = (MPCFG.dias[ST.file] = MPCFG.dias[ST.file] || {});
      const W = (B[w.k] = B[w.k] || {});
      const k = ST.cumpl.cutoff;
      const v = {n: Rz.n, c: Rz.c, f: Rz.f, r: Rz.rk};
      if (JSON.stringify(W[k]) !== JSON.stringify(v)) {
        W[k] = v;
        Indicadores.mpSave();
      }
    }
    const fotos = MPCFG.fotos[ST.file] || {};
    const alerts = Rz.final
      ? []
      : Rz.nv.filter(L => L.nivel && L.nivel !== 'ok' && (L.tipo !== 'maq' || Indicadores.mpKpiOn(L.nombre)));
    const board = (() => {
      const days = [];
      for (let d = new Date(w.a); d < w.b; d = new Date(d.getTime() + 864e5)) days.push(new Date(d));
      const cols = days.map(() => []);
      Rz.rows.forEach(x => {
        let k = days.length - 1;
        for (let i = 0; i < days.length; i++)
          if (x.pe < days[i].getTime() + 864e5) {
            k = i;
            break;
          }
        cols[k].push(x);
      });
      return `<div class="mpx-board">${days
        .map((d, i) => {
          const now = Date.now(),
            today = d.getTime() <= now && now < d.getTime() + 864e5 && !Rz.final;
          return `<div class="mpx-col ${today ? 'today' : ''}"><div class="mpx-ch"><b>${DIA[d.getDay()]} ${Interfaz.pad(d.getDate())}/${Interfaz.pad(d.getMonth() + 1)}</b>${today ? ' <span class="tag info">hoy</span>' : ''}</div>
          ${cols[i]
            .map(x => {
              const E = Indicadores.saCuentaMP(x) ? SAE[x.est] : SAE.excl;
              return `<div class="mpx-card ${Indicadores.saCuentaMP(x) ? x.est : 'excl'}" title="${Interfaz.esc(x.desc || '')}${x.why ? ' · ' + Interfaz.esc(x.why) : ''}"><div class="mpx-cardh"><span>${Interfaz.esc(x.maq)}</span><span class="tag ${E[1]}">${E[0]}</span></div>
            <div><b>${Interfaz.esc(x.ref)}</b> ${x.op ? `<span class="muted small">OP ${Interfaz.esc(x.op)}</span>` : ''}</div><div class="mpx-pb"><i style="width:${Math.min(100, (x.real / x.plan) * 100).toFixed(0)}%"></i></div>
            <div class="muted small">${Interfaz.fmtN(x.real)} / ${Interfaz.fmtN(x.plan)} · fin ${Indicadores.fdt2(x.pe)}${x.why && x.est !== 'cumple' ? '<br>' + Interfaz.esc(x.why) : ''}</div></div>`;
            })
            .join('')}</div>`;
        })
        .join('')}</div>`;
    })();
    let h = '';
    if (!Rz.final && Rz.n) {
      const G = Rz.nv[0];
      h +=
        G.nivel === 'ok'
          ? `<div class="mpx-al ok">✓ ${w.w} va bien: ${G.f} incumplidas, se pueden incumplir <b>${G.margen}</b> más sin bajar del ${Indicadores.pctS(G.meta, 0)}.</div>`
          : `<div class="mpx-al ${nvI[G.nivel][1]}">${nvI[G.nivel][0]} <b>Ojo planta</b> · ${Indicadores.saMsgMP(G, w)}</div>`;
    }
    h += alerts
      .filter(L => L.tipo !== 'gen')
      .map(
        L =>
          `<div class="mpx-al ${nvI[L.nivel][1]}">${nvI[L.nivel][0]} <b>Ojo planta</b> · ${Indicadores.saMsgMP(L, w)}</div>`
      )
      .join('');
    h += `<div class="block"><div class="blockhead"><h3>${w.w} hasta el corte de la semana (${Indicadores.fdt2(w.b)})</h3><span class="meta">Cada orden se evalúa en su propio corte (su fin programado) · cantidad ±10 % y tiempo: terminó el día de su fin programado · meta ${Indicadores.pctS(MPCFG.meta, 0)}</span></div>
      <div class="scroller" data-id="sa-niv"><table class="xl"><thead><tr class="only"><th>Nivel</th><th>Familia</th><th class="num">Programadas</th><th class="num">✓ Cumplen</th><th class="num">✗ Afectadas</th><th class="num">! En riesgo</th><th class="num">· Pendientes</th><th class="num">S.A al corte</th><th class="num">${Rz.final ? 'S.A final' : 'S.A máximo posible'}</th><th class="num">Si fallan las de riesgo</th><th class="num">Margen</th><th>Estado</th></tr></thead><tbody>
      ${Rz.nv
        .map(L => {
          const off = L.tipo === 'maq' && !Indicadores.mpKpiOn(L.nombre);
          const E = off
            ? ['–', '', 'No afecta']
            : Rz.final
              ? L.n && L.c / L.n >= L.meta
                ? ['✓', 'ok', 'Cumple meta']
                : ['✗', 'late', 'Bajo la meta']
              : nvI[L.nivel] || ['', '', ''];
          return `<tr class="${L.tipo === 'gen' ? 'macro' : ''} ${off ? 'mpx-off' : ''}"><td>${L.tipo === 'maq' ? `<span style="display:inline-block;width:20px"></span>${Indicadores.kpiBoxMP(L.nombre)} ${Interfaz.esc(L.nombre)}` : `<b>${Interfaz.esc(L.nombre)}${L.tipo === 'gen' ? ' · general' : ''}</b>`}</td>
          <td>${L.tipo === 'maq' ? `<input class="mpx-fam" data-fam="${Interfaz.esc(L.nombre)}" value="${Interfaz.esc(Indicadores.mpFam(L.nombre))}" size="12">` : ''}</td><td class="num"><b>${L.n}</b></td><td class="num">${L.c}</td><td class="num" style="color:${L.f ? 'var(--err)' : ''}"><b>${L.f}</b></td><td class="num">${L.rk}</td><td class="num">${L.p}</td>
          <td class="num">${Indicadores.pctS(L.alCorte)}</td><td class="num"><b>${Rz.final ? Indicadores.pctS(L.n ? L.c / L.n : null) : Indicadores.pctS(L.max)}</b></td><td class="num">${Rz.final ? '–' : Indicadores.pctS(L.siRiesgo)}</td><td class="num">${Rz.final ? '–' : L.margen}</td><td><span class="tag ${E[1]}">${E[0]} ${E[2]}</span></td></tr>`;
        })
        .join('')}</tbody></table></div></div>
      <div class="block"><div class="blockhead"><h3>${w.w} día a día</h3><span class="meta">Cada orden en el día de su fin programado</span></div>${board}</div>
      <div class="block"><div class="blockhead"><h3>Detalle de órdenes</h3><span class="meta">Desmarque “Cuenta” para sacar una orden del S.A</span></div><div class="scroller" data-id="sa-det"><table class="xl"><thead><tr class="only"><th>Cuenta</th><th>Estado</th><th>Máquina</th><th>OP</th><th>Referencia</th><th class="num">Programado</th><th>Inicio</th><th>Fin programado</th><th class="num">Real al corte</th><th>Último día real</th><th>Cant.</th><th>Tiempo</th><th>S.A</th><th>Detalle</th><th title="Mover la orden a otra semana o quitarla si es extra">Semana</th></tr></thead><tbody>
      ${
        Rz.rows
          .map(x => {
            const E = Indicadores.saCuentaMP(x) ? SAE[x.est] : SAE.excl;
            return `<tr class="${Indicadores.saCuentaMP(x) ? '' : 'mpx-off'}"><td class="c"><input type="checkbox" data-saoff="${x.uid}" ${x.off ? '' : 'checked'}></td><td><span class="tag ${E[1]}">${E[0]}</span></td><td>${Interfaz.esc(x.maq)}</td><td>${Interfaz.esc(x.op)}</td><td><b>${Interfaz.esc(x.ref)}</b> <span class="muted small">${Interfaz.esc(x.desc || '')}</span></td>
        <td class="num">${Interfaz.fmtN(x.plan)}</td><td>${Indicadores.fdt2(x.ps)}</td><td>${Indicadores.fdt2(x.pe)}</td><td class="num">${Interfaz.fmtN(x.real)}</td><td>${x.last ? Interfaz.fmtD(x.last, false) : '–'}</td><td class="c">${x.cq ? '1' : '0'}</td><td class="c">${x.ct ? '1' : '0'}</td><td class="c"><b>${x.sa}</b></td><td class="small">${Interfaz.esc(x.why || '')}</td><td>${Indicadores.saSemanaMP(x, ws, w)}</td></tr>`;
          })
          .join('') || '<tr><td colspan="15" class="muted">Ninguna orden termina en esta semana.</td></tr>'
      }</tbody></table></div>${Indicadores.saExtraMP(w, Rz.rows)}</div>
      <div class="block"><div class="blockhead"><h3>Semanas del mes</h3><span class="meta">Fotos semanales guardadas</span></div><table class="xl"><thead><tr class="only"><th>Semana</th><th>Estado</th><th class="num">Órdenes</th><th class="num">S.A</th></tr></thead><tbody>
      ${ws
        .map(x => {
          const f = fotos[x.k];
          return `<tr><td><b>${x.w}</b> <span class="muted small">${Interfaz.pad(x.a.getDate())}/${Interfaz.pad(x.a.getMonth() + 1)}–${Interfaz.pad(x.b.getDate())}/${Interfaz.pad(x.b.getMonth() + 1)}</span></td><td>${{cerrada: 'foto guardada', lista: 'cerró · sin foto', curso: 'en curso', futura: 'próxima'}[x.estado]}</td><td class="num">${f ? f.n : ''}</td><td class="num"><b>${f ? Indicadores.pctS(f.n ? f.sa / f.n : null) : ''}</b></td></tr>`;
        })
        .join('')}</tbody></table></div>`;
    Interfaz.$('#sheet').innerHTML = h;
    Interfaz.$$('[data-saw]').forEach(
      b =>
        (b.onclick = () => {
          V.saW = b.dataset.saw;
          Interfaz.render();
        })
    );
    Interfaz.$('#saMeta').onchange = e => {
      const v = parseFloat(String(e.target.value).replace(',', '.'));
      if (v > 0 && v <= 100) {
        MPCFG.meta = v / 100;
        Indicadores.mpSave();
      }
      Interfaz.render();
    };
    Interfaz.$('#saDow').onchange = e => {
      MPCFG.dow = +e.target.value;
      Indicadores.mpSave();
      Interfaz.render();
    };
    Interfaz.$('#saHora').onchange = e => {
      MPCFG.hora = +e.target.value;
      Indicadores.mpSave();
      Interfaz.render();
    };
    if (Interfaz.$('#saFoto'))
      Interfaz.$('#saFoto').onclick = () => {
        const R = Rz.rows.filter(Indicadores.saCuentaMP);
        (MPCFG.fotos[ST.file] = MPCFG.fotos[ST.file] || {})[w.k] = {
          n: R.length,
          sa: R.filter(x => x.sa).length,
          at: new Date().toISOString(),
          rows: Rz.rows.map(x => ({
            maq: x.maq,
            op: x.op,
            ref: x.ref,
            plan: x.plan,
            real: x.real,
            cq: x.cq,
            ct: x.ct,
            sa: x.sa
          }))
        };
        Indicadores.mpSave();
        Interfaz.toast(`Foto semanal de ${w.w} guardada`);
        Interfaz.render();
      };
    // ajustes manuales de la semana
    const A = Indicadores.saAjMP();
    const cw = Interfaz.$('#saCorteW');
    if (cw)
      cw.onchange = () => {
        if (cw.value) A.cortes[w.w] = cw.value;
        else delete A.cortes[w.w];
        Indicadores.mpSave();
        Interfaz.render();
      };
    const cr = Interfaz.$('#saCorteReset');
    if (cr)
      cr.onclick = () => {
        delete A.cortes[w.w];
        Indicadores.mpSave();
        Interfaz.render();
      };
    Interfaz.$$('[data-samv]').forEach(
      s =>
        (s.onchange = () => {
          if (s.value) A.mover[s.dataset.samv] = s.value;
          else delete A.mover[s.dataset.samv];
          for (const k in A.extra) A.extra[k] = A.extra[k].filter(u => u !== s.dataset.samv);
          Indicadores.mpSave();
          Interfaz.render();
        })
    );
    Interfaz.$$('[data-saexdel]').forEach(
      b =>
        (b.onclick = () => {
          A.extra[w.w] = (A.extra[w.w] || []).filter(u => u !== b.dataset.saexdel);
          Indicadores.mpSave();
          Interfaz.render();
        })
    );
    const ea = Interfaz.$('#saExtraAdd');
    if (ea)
      ea.onclick = () => {
        const v = Interfaz.$('#saExtraSel').value;
        if (!v) return;
        (A.extra[w.w] = A.extra[w.w] || []).push(v);
        Indicadores.mpSave();
        Interfaz.render();
      };
    Interfaz.$$('[data-saoff]').forEach(
      c =>
        (c.onchange = () => {
          if (c.checked) delete MPCFG.saOff[c.dataset.saoff];
          else MPCFG.saOff[c.dataset.saoff] = 1;
          Indicadores.mpSave();
          Interfaz.render();
        })
    );
    Interfaz.$$('input.mpx-fam').forEach(
      i =>
        (i.onchange = () => {
          const v = i.value.trim().toUpperCase();
          if (v) MPCFG.fam[Indicadores.mpKey(i.dataset.fam)] = v;
          else delete MPCFG.fam[Indicadores.mpKey(i.dataset.fam)];
          Indicadores.mpSave();
          Interfaz.render();
        })
    );
    Indicadores.bindKpiMP();
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * AJUSTES MANUALES DE LA SEMANA (igual que en los otros programas)
   *    - mover una orden a otra semana: solo cuenta en la semana destino;
   *    - agregar una orden extra: cuenta también en esa semana;
   *    - correr el corte: "producción incluida hasta el día X".
   *    Se guardan en la configuración local (MPCFG.saAj) por archivo.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Celda "Semana": selector para mover la orden o botón para quitarla si es extra. */
  static saSemanaMP(x, ws, w) {
    const tag = x.ajuste ? `<span class="tag">${x.ajuste}</span> ` : '';
    if (x.ajuste === 'extra')
      return `${tag}<button class="small" data-saexdel="${x.uid}" title="Quitar de ${w.w}">✕</button>`;
    const cur = Indicadores.saAjMP().mover[x.uid] || '';
    return `${tag}<select data-samv="${x.uid}"><option value="">Automática</option>${ws.map(s => `<option value="${s.w}" ${cur === s.w ? 'selected' : ''}>${s.w}</option>`).join('')}</select>`;
  }

  /** Selector para agregar a la semana una orden que quedó por fuera. */
  static saExtraMP(w, rows) {
    const dentro = new Set(rows.map(x => x.uid));
    const ops = [];
    for (const m of ST.machines)
      for (const o of m.active)
        if (+o.ref !== PARO_REF && o.kg > 0 && Interfaz.D(o.fin) && !dentro.has(o.uid)) ops.push({m, o});
    if (!ops.length) return '';
    return `<div style="display:flex;gap:8px;align-items:center;padding:8px 10px"><b class="small">＋ Orden extra en ${w.w}</b><select id="saExtraSel">${ops
      .map(
        ({m, o}) =>
          `<option value="${o.uid}">${Interfaz.esc(m.name)} · ${o.op_sap ? 'OP ' + Interfaz.esc(o.op_sap) + ' · ' : ''}ref ${Interfaz.esc(o.ref)} · fin ${Indicadores.fdt2(Interfaz.D(o.fin))}</option>`
      )
      .join(
        ''
      )}</select><button class="small" id="saExtraAdd">Agregar</button><span class="muted small">Cuenta además de su semana automática; para que cuente solo aquí, muévala con “Semana”.</span></div>`;
  }

  /**
   * Alertas al corte: máquinas atrasadas (≥ 1 día alta, ≥ 0,5 media), cierre proyectado < 95 % / < 98 %,
   * últimos 7 días < 85 % del plan, días sin real cargado, órdenes que debían terminar o arrancar, ZP11N2
   * desactualizada o sin cargar, y niveles del S.A afectados.
   */
  static alertasMP() {
    const A = [],
      add = (sev, txt, act) => A.push({sev, txt, act});
    const C = ST.cumpl;
    if (!C) return A;
    for (const l of C.lines) {
      if (!Indicadores.mpKpiOn(l.name)) continue;
      const G = Indicadores.segMP(l);
      if (!G.T) continue;
      if (G.dias <= -1)
        add(
          'alta',
          `${Interfaz.esc(l.name)} va <b>${Indicadores.segTxtMP(G.dias)}</b>: real ${Interfaz.fmtN(G.R)} frente a ${Interfaz.fmtN(G.Pc)} ${G.und} programados al corte. <a class="mpx-link" data-exp="${Interfaz.esc(l.name)}">¿Cómo se calcula?</a>`
        );
      else if (G.dias <= -0.5)
        add(
          'media',
          `${Interfaz.esc(l.name)} va ${Indicadores.segTxtMP(G.dias)}. <a class="mpx-link" data-exp="${Interfaz.esc(l.name)}">¿Cómo se calcula?</a>`
        );
      const pp = G.proyPlan / G.T;
      if (pp < 0.95)
        add(
          'alta',
          `${Interfaz.esc(l.name)}: si todo sale según el plan desde hoy, el mes cierra en <b>${Indicadores.pctS(pp)}</b>.`
        );
      else if (pp < 0.98) add('media', `${Interfaz.esc(l.name)}: cierre proyectado ${Indicadores.pctS(pp)}.`);
      if (G.p7 > 0 && G.r7 / G.p7 < 0.85)
        add(
          'media',
          `${Interfaz.esc(l.name)}: los últimos 7 días produjo el ${Indicadores.pctS(G.r7 / G.p7, 0)} de lo programado.`
        );
      if (G.sinReal.length)
        add(
          'media',
          `${Interfaz.esc(l.name)}: ${G.sinReal.map(d => Interfaz.fmtD(d, false)).join(', ')} sin producción cargada con plan > 0 (¿falta cargar el archivo de producción?).`
        );
    }
    const cutEnd = new Date(Indicadores.dayIniMP(C.cutoff).getTime() + 864e5);
    for (const m of ST.machines) {
      if (!Indicadores.mpKpiOn(m.name)) continue;
      for (const o of m.active) {
        if (+o.ref === PARO_REF || !(o.kg > 0) || o.closed) continue;
        const fe = Interfaz.D(o.fin),
          ie = Interfaz.D(o.ini);
        if (fe && fe.getTime() + 864e5 <= cutEnd.getTime() && (o.avance || 0) < 0.9)
          add(
            'alta',
            `${Interfaz.esc(m.name)} · ref ${Interfaz.esc(o.ref)}${o.op_sap ? ' · OP ' + Interfaz.esc(o.op_sap) : ''}: debía terminar el ${Indicadores.fdt2(fe)} y lleva ${Indicadores.pctS(o.avance || 0, 0)}.`
          );
        else if (ie && ie.getTime() + 864e5 <= cutEnd.getTime() && !(o.kg_real > 0) && fe > cutEnd)
          add(
            'media',
            `${Interfaz.esc(m.name)} · ref ${Interfaz.esc(o.ref)}: debía arrancar el ${Indicadores.fdt2(ie)} y no registra producción.`
          );
      }
    }
    if (ST.zp && ST.zp.dias && ST.zp.dias[1] && ST.zp.dias[1] < C.cutoff)
      add(
        'media',
        `La producción cargada llega hasta el ${Interfaz.fmtD(ST.zp.dias[1], false)} y el corte es el ${Interfaz.fmtD(C.cutoff, false)}: cargue la más reciente.`
      );
    else if (!ST.zp) add('media', 'No hay producción de la planta cargada: el real puede estar incompleto.');
    try {
      const w = Indicadores.saWeeksMP().find(x => x.estado === 'curso');
      if (w) {
        const Rz = Indicadores.saResumenMP(w);
        for (const L of Rz.nv) {
          if (!L.n || L.nivel === 'ok' || (L.tipo === 'maq' && !Indicadores.mpKpiOn(L.nombre))) continue;
          add(
            L.nivel === 'riesgo' || L.nivel === 'atento' ? 'media' : 'alta',
            `<b>Schedule Adherence ${L.nivel === 'riesgo' || L.nivel === 'atento' ? 'en riesgo' : 'afectado'}</b> · ${Indicadores.saMsgMP(L, w)}`
          );
        }
      }
    } catch (e) {
      console.warn(e);
    }
    return A.sort((a, b) => (a.sev === 'alta' ? 0 : 1) - (b.sev === 'alta' ? 0 : 1));
  }

  /** Hoja Seguimiento y alertas: tabla por máquina y lista de alertas. */
  static renderSeg() {
    const C = ST.cumpl;
    if (!C) {
      Interfaz.$('#sheet').innerHTML = '';
      return;
    }
    Interfaz.$('#toolbar').innerHTML =
      `<b>Seguimiento y alertas</b><span class="sep"></span><label>Corte (N-1) <input type="date" id="sgCut" value="${C.cutoff}" min="${C.first}" max="${C.last}"></label><span class="muted small">Clic en los días de una máquina para ver el cálculo paso a paso</span>`;
    Interfaz.$('#sgCut').onchange = e => Interfaz.run(Interfaz.api('/api/cutoff', {cutoff: e.target.value}));
    const G = C.lines.map(Indicadores.segMP).filter(g => g.T > 0);
    const A = Indicadores.alertasMP();
    const tot = G.filter(g => Indicadores.mpKpiOn(g.l.name)).reduce(
      (a, g) => {
        const f = g.l.unidades ? 0.008 : 1;
        a.R += g.R * f;
        a.Pc += g.Pc * f;
        a.T += g.T * f;
        a.pp += g.proyPlan * f;
        a.pr += g.proyRitmo * f;
        return a;
      },
      {R: 0, Pc: 0, T: 0, pp: 0, pr: 0}
    );
    const dcls = d => (d <= -1 ? 'late' : d <= -0.5 ? 'warn' : d >= 0.5 ? 'ok' : '');
    Interfaz.$('#sheet').innerHTML =
      `<div class="mpx-kpis"><div><span>Real al corte</span><b>${Indicadores.pctS(tot.Pc ? tot.R / tot.Pc : null)}</b><small>${Interfaz.fmtN(tot.R)} de ${Interfaz.fmtN(tot.Pc)} kg</small></div><div><span>Cierre si todo sale según el plan</span><b>${Indicadores.pctS(tot.T ? tot.pp / tot.T : null)}</b><small>del plan del mes (${Interfaz.fmtN(tot.T)} kg)</small></div><div><span>Cierre al ritmo de 7 días</span><b>${Indicadores.pctS(tot.T ? tot.pr / tot.T : null)}</b><small>proyección</small></div><div><span>Alertas</span><b>${A.filter(a => a.sev === 'alta').length} altas · ${A.length - A.filter(a => a.sev === 'alta').length} medias</b><small>${A.length ? 'abajo el detalle' : 'todo en orden'}</small></div></div>
    <div class="block"><div class="blockhead"><h3>Posición de cada máquina</h3><span class="meta">Días de atraso o adelanto = en qué momento el plan acumulado valía lo que hoy está producido · INYECTORA en unidades (× 0,008 en el total)</span></div>
      <div class="scroller" data-id="sg-m"><table class="xl"><thead><tr class="only"><th>Máquina</th><th>Posición</th><th class="num">Real al corte</th><th class="num">Plan al corte</th><th class="num">Plan del mes</th><th class="num">Cierre según plan</th><th class="num">Cierre al ritmo de 7 días</th><th>Fin del programa</th></tr></thead><tbody>
      ${G.map(g => {
        const m = ST.machines.find(x => x.key === g.l.key) || {};
        return `<tr class="${Indicadores.mpKpiOn(g.l.name) ? '' : 'mpx-off'}"><td>${Indicadores.kpiBoxMP(g.l.name)} <b>${Interfaz.esc(g.l.name)}</b> <span class="muted small">${g.und}</span>${Indicadores.mpKpiOn(g.l.name) ? '' : ' <span class="tag">no afecta</span>'}</td>
        <td><span class="tag ${dcls(g.dias)} mpx-link" data-exp="${Interfaz.esc(g.l.name)}" style="cursor:pointer">${g.dias > 0.05 ? '▲' : g.dias < -0.05 ? '▼' : '●'} ${Indicadores.segTxtMP(g.dias)}</span> <a class="mpx-link" data-exp="${Interfaz.esc(g.l.name)}">¿cómo?</a></td>
        <td class="num">${Interfaz.fmtN(g.R)}</td><td class="num">${Interfaz.fmtN(g.Pc)}</td><td class="num">${Interfaz.fmtN(g.T)}</td><td class="num">${Indicadores.pctS(g.proyPlan / g.T)}</td><td class="num">${Indicadores.pctS(g.proyRitmo / g.T)}</td><td>${m.fin ? Interfaz.fmtD(m.fin) : '–'}</td></tr>`;
      }).join('')}</tbody></table></div></div>
    <div class="block"><div class="blockhead"><h3>Alertas</h3><span class="meta">Máquinas atrasadas, cierre proyectado, órdenes vencidas, producción cargada y Schedule Adherence de la semana en curso</span></div>
      <div class="mpx-alist">${A.map(a => `<div class="mpx-al ${a.sev === 'alta' ? 'late' : 'warn'}"><i class="sev ${a.sev === 'alta' ? 'late' : 'warn'}"></i>${a.txt}</div>`).join('') || '<div class="muted" style="padding:12px">Sin alertas.</div>'}</div></div>`;
    Interfaz.$$('[data-exp]').forEach(b => (b.onclick = () => Indicadores.segExplicaMP(b.dataset.exp)));
    Indicadores.bindKpiMP();
  }

  /** Actualizar: vuelve a leer el Excel base guardado con esta versión, conservando el trabajo. */
  static async actualizarMP() {
    if (!Engine.bookId) return Interfaz.toast('Primero abra el programa del mes', true);
    Interfaz.modal(`<h3>Actualizar desde el Excel</h3><p>Se vuelve a leer <b>${Interfaz.esc(ST.file)}</b> (guardado en este navegador) con esta versión del programa.</p>
      <p class="muted small">Se conservan tus cambios guardados: secuencia, producción real, producción de la planta cargada, pedidos, escenarios e historial. Lo que viene del Excel (DATOS, velocidades, plan de SECUENCIA, RESUMEN INDICADORES) se vuelve a leer.</p>
      <div class="modalbtns"><button id="actNo">Cancelar</button><button class="primary" id="actSi">↻ Actualizar</button></div>`);
    Interfaz.$('#actNo').onclick = Interfaz.closeModal;
    Interfaz.$('#actSi').onclick = async () => {
      Interfaz.closeModal();
      await Archivo.doSave();
      DATOS = null;
      const st = await Interfaz.run(
        Engine.resume(Engine.bookId, m => Interfaz.busy(m)),
        'Actualizando desde el Excel…'
      );
      if (st && st.loaded) Interfaz.toast('Programa actualizado desde el Excel');
    };
  }

  /**
   * Lee una ZP11N2 o MB51 exportada como página web (.MHTML): decodifica el HTML y devuelve las filas de la
   * tabla más grande (null si el archivo es un .xlsx).
   */
  static mhtmlRowsMP(buf) {
    const u8 = new Uint8Array(buf);
    if (u8[0] === 0x50 && u8[1] === 0x4b) return null; // es un .xlsx (zip)
    const txt = new TextDecoder('latin1').decode(u8);
    if (!/MIME-Version|multipart\/related|<table/i.test(txt.slice(0, 4000))) return null;
    let parts = [];
    const bm = /boundary="?([^"\r\n;]+)"?/i.exec(txt);
    if (bm)
      for (const p of txt.split('--' + bm[1])) {
        const k = p.search(/\r?\n\r?\n/);
        if (k < 0) continue;
        const hdr = p.slice(0, k),
          body = p.slice(k).replace(/^\s+/, '');
        if (!/text\/html/i.test(hdr)) continue;
        let html = body;
        if (/quoted-printable/i.test(hdr)) {
          const b2 = body.replace(/=\r?\n/g, ''),
            bytes = [];
          for (let i = 0; i < b2.length; i++) {
            if (b2[i] === '=' && /^[0-9A-F]{2}$/i.test(b2.substr(i + 1, 2))) {
              bytes.push(parseInt(b2.substr(i + 1, 2), 16));
              i += 2;
            } else bytes.push(b2.charCodeAt(i) & 255);
          }
          html = new TextDecoder('windows-1252').decode(new Uint8Array(bytes));
        }
        if (/<table/i.test(html)) parts.push(html);
      }
    else parts = [txt];
    let best = null;
    for (const html of parts) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      for (const t of doc.querySelectorAll('table')) {
        const rows = [...t.rows].map(tr =>
          [...tr.cells].flatMap(td => {
            const v = td.textContent.replace(/\s+/g, ' ').trim();
            return [v === '' ? null : v, ...Array(Math.max(0, (+td.colSpan || 1) - 1)).fill(null)];
          })
        );
        if (!best || rows.length > best.length) best = rows;
      }
    }
    return best;
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * AJUSTES COMPARTIDOS CON LOS OTROS PROGRAMAS
 *    Se guardan en el navegador de cada equipo (localStorage "mpCfg"), no en el Excel.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Configuración local: máquinas fuera del indicador (kpiOff), familias, órdenes excluidas del S.A (saOff),
 * fotos semanales y diarias, meta (80 %), día (2 = martes) y hora (6) del corte.
 * configuración local (por equipo): máquinas fuera del indicador, familias, meta y corte del S.A, órdenes que
 * no cuentan y fotos semanales
 */
const MPCFG = (() => {
  let c = {};
  try {
    c = JSON.parse(localStorage.getItem('mpCfg') || '{}');
  } catch (e) {}
  c.kpiOff = c.kpiOff || {};
  c.fam = c.fam || {};
  c.saOff = c.saOff || {};
  c.fotos = c.fotos || {};
  c.dias = c.dias || {};
  c.saAj = c.saAj || {}; // ajustes manuales del S.A por archivo: {cortes:{W1:'AAAA-MM-DD'}, mover:{uid:'W2'}, extra:{W2:[uid]}}
  if (c.meta == null) c.meta = 0.8;
  if (c.dow == null) c.dow = 2;
  if (c.hora == null) c.hora = 6;
  return c;
})();

/** Días de la semana completos. */
const DOWL = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Estados de una orden: [texto, color]. */
const SAE = {
  cumple: ['✓ Cumple', 'ok'],
  incumple: ['✗ Incumple', 'late'],
  riesgo: ['! En riesgo', 'warn'],
  pendiente: ['· Pendiente', ''],
  excl: ['– No cuenta', '']
};
