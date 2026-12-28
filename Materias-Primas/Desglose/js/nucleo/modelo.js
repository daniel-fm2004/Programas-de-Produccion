/**
 * js/nucleo/modelo.js
 *
 * Clase Modelo: constantes del modelo, plan de materias primas, simulación de la secuencia y validaciones.
 */
'use strict';

class Modelo {
  /** ¿Es un número finito? */
  static isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  /** Número o null. */
  static num(v) {
    return Modelo.isNum(v) ? v : null;
  }

  /** Texto sin espacios a los lados (null si queda vacío); otros valores igual. */
  static norm(v) {
    if (typeof v === 'string') {
      v = v.trim();
      return v || null;
    }
    return v === undefined ? null : v;
  }

  /** Date, serial de Excel → Date; otro → null. */
  static asDate(v) {
    return v instanceof Date ? v : Modelo.isNum(v) ? Util.fromSerial(v) : null;
  }

  /** Identificador aleatorio de 10 caracteres. */
  static uid() {
    return Math.random().toString(16).slice(2, 12).padEnd(10, '0');
  }

  /** Copia profunda (structuredClone). */
  static clone(x) {
    return structuredClone(x);
  }

  /** Kilos con separador de miles. */
  static fmtKg(v) {
    return Number(v || 0).toLocaleString('en-US', {maximumFractionDigits: 0});
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * SIMULACIÓN DE LA HOJA SECUENCIA
   *    Reproduce el cálculo de la hoja SECUENCIA del Excel. El tiempo se mide en MINUTOS desde el origen del
   *    mes (MOVIMIENTOS!C4, normalmente el día 1 a las 06:00); cada día productivo dura 1.440 min, de los
   *    cuales están disponibles los que diga el calendario de la máquina (el resto es paro).
   *    Para cada máquina, en orden de secuencia:
   *       1. paro de arranque (referencia 99999): ocupa "días de paro" × 1.440 min; si es NEGATIVO, la secuencia
   *          arranca esos días ANTES del inicio del mes (adelanta todas las órdenes);
   *       2. cada orden: minutos de producción = kg ÷ velocidad real (kg/min, hoja DATOS);
   *          se van llenando los minutos disponibles de cada día y los kg se reparten por día en proporción:
   *             kg del día = kg de la orden × minutos usados ese día ÷ minutos totales de la orden
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Minutos disponibles de la máquina en un día (según su calendario; 1.440 si no aparece). El primer día
   * cuenta completo si el paro de arranque no consume tiempo.
   */
  static availMin(m, origin, day) {
    if (day === 0 && !m.paro_cuenta) return 1440;
    const t = Util.isoDate(Util.addDays(origin, day));
    for (const c of m.calendar) if (Util.isoDate(c[0]) === t) return Math.max(0, c[1]);
    return 1440;
  }

  /**
   * Ocupa "minutes" minutos desde el minuto t, saltando el tiempo no disponible de cada día.
   * Si se pasan daily y kg, reparte los kg por día en proporción a los minutos usados.
   * @returns [minuto de inicio, minuto de fin]
   */
  static runMin(m, origin, t, minutes, daily, kg) {
    let start = null,
      rem = minutes;
    const total = minutes > 0 ? minutes : 1;
    let guard = 0;
    while (rem > 1e-9 && ++guard < 2000) {
      const day = Math.floor(t / 1440 + 1e-12),
        dayEnd = day * 1440 + Modelo.availMin(m, origin, day);
      if (t >= dayEnd - 1e-9) {
        t = (day + 1) * 1440;
        continue;
      }
      if (start === null) start = t;
      const use = Math.min(rem, dayEnd - t);
      if (daily && kg) daily[day] = (daily[day] || 0) + (kg * use) / total; // kg del día ∝ minutos usados
      t += use;
      rem -= use;
    }
    return [start === null ? t : start, t];
  }

  /**
   * ¿El fin e cae justo en el límite del tiempo disponible del día? (el Excel lo muestra en el inicio del día
   * siguiente)
   */
  static atBoundary(m, origin, e) {
    const day = Math.floor((e - 1e-6) / 1440);
    return Math.abs(e - (day * 1440 + Modelo.availMin(m, origin, day))) < 0.01;
  }

  /**
   * Simula la secuencia de todas las máquinas (ver explicación de la sección).
   * @returns {[máquina]: {rows: [{uid, ini, fin, min, vel_nom, vel_real, daily: {día: kg}, borde}], paro, fin}}
   */
  /**
   * Minutos de cambio entre dos órdenes seguidas de la misma máquina: 0 si siguen con el mismo semielaborado
   * (rollo madre), 60 si cambia el semielaborado y 90 si además cambia el gramaje. Se configura en p.cambio.
   */
  static cambioMin(p, refA, refB) {
    if (refA == null) return 0;
    const C = p.cambio || Modelo.CAMBIO;
    if (C.activo === false) return 0;
    const ia = p.info(refA),
      ib = p.info(refB);
    const sa = String(ia.ref_se ?? refA),
      sb = String(ib.ref_se ?? refB);
    if (sa === sb) return 0;
    const ga = ModeloSecuencia.gramaje(ia.desc_se || ia.desc),
      gb = ModeloSecuencia.gramaje(ib.desc_se || ib.desc);
    return ga != null && gb != null && ga !== gb ? +C.gram || 0 : +C.se || 0;
  }

  static simulate(p) {
    const origin = p.origin,
      out = {};
    for (const [key, m] of Object.entries(p.machines)) {
      let t = 0,
        paro = null;
      const rows = [];
      if (m.paro_row !== null && m.paro_dias > 0 && m.paro_cuenta) {
        const [s, e] = Modelo.runMin(m, origin, t, m.paro_dias * 1440);
        paro = {
          ini: Util.addMin(origin, s),
          fin: Util.addMin(origin, e),
          dias: m.paro_dias,
          borde: Modelo.atBoundary(m, origin, e)
        };
        t = e;
      } else if (m.paro_row !== null && m.paro_dias < 0) {
        // PARO NEGATIVO: la secuencia arranca |días| antes del inicio del mes (adelanta todas las órdenes); lo que cae antes del mes no suma al plan del mes
        t = m.paro_dias * 1440; // arranca |días| antes del origen
        paro = {ini: Util.addMin(origin, t), fin: origin, dias: m.paro_dias, negativo: true};
      } else if (m.paro_row !== null) paro = {ini: origin, fin: origin, dias: m.paro_dias, ignorado: m.paro_dias > 0};
      let prevRef = null; // referencia anterior (para el tiempo de cambio)
      for (const o of m.active) {
        // cambio: consume tiempo de máquina antes de la producción (la orden empieza cuando termina la
        // anterior más su cambio; nunca antes)
        const paroSec = String(o.ref) === String(PARO_REF);
        const cMin = paroSec ? 0 : Modelo.cambioMin(p, prevRef, o.ref);
        let cIni = null;
        if (cMin > 0) {
          const [cs, ce] = Modelo.runMin(m, origin, t, cMin);
          cIni = cs;
          t = ce;
        }
        if (!paroSec) prevRef = o.ref;
        const sp = p.speed(m.name, o.ref),
          vel = sp ? sp[1] : null,
          kg = +(o.kg || 0);
        const prod = vel ? kg / vel : 0, // minutos de producción = kg ÷ velocidad real
          daily = {};
        const [s, e] = Modelo.runMin(m, origin, t, prod, daily, kg);
        t = e;
        rows.push({
          uid: o.uid,
          ini: Util.addMin(origin, s),
          fin: Util.addMin(origin, e),
          min: prod,
          cambio: cMin,
          ini_cambio: cIni == null ? null : Util.addMin(origin, cIni),
          vel_nom: sp ? sp[0] : null,
          vel_real: vel,
          daily,
          borde: prod > 0 && Modelo.atBoundary(m, origin, e)
        });
      }
      out[key] = {rows, paro, fin: Util.addMin(origin, t)};
    }
    return out;
  }

  /**
   * Amarre pedido ↔ orden del programa (puede ser varios a varios: una orden de semielaborado cubre varios
   * pedidos y un pedido grande puede repartirse en varias órdenes). Se reparten los kg de cada orden entre sus
   * pedidos por fecha de entrega, en este orden:
   *   0. manual: lo que el planeador amarró a mano (p.vinc) manda; "sin orden" suelta el pedido.
   *   1. OC: la orden tiene la OC del pedido (si la OC tiene varias referencias, la misma referencia).
   *   2. referencia: órdenes sin OC de pedido (vacía o un texto) con la misma referencia del pedido.
   *   3. semielaborado: órdenes del semielaborado del pedido (las "Necesidades…" o inventario).
   * @returns {porPedido: {uid: [{orden, maq, tipo, kg, fin, espera}]}, porOrden: {uid: [{ped, kg, tipo}]}}
   */
  static vinculos(p, sim) {
    const vinc = p.vinc || {},
      ords = [],
      filas = {};
    for (const [k, m] of Object.entries(p.machines)) {
      for (const r of (sim[k] && sim[k].rows) || []) filas[r.uid] = r;
      m.active.forEach((o, i) => String(o.ref) !== String(PARO_REF) && ords.push({o, m, i, espera: false}));
      m.parked.forEach((o, i) => ords.push({o, m, i: 1e4 + i, espera: true}));
    }
    for (const x of ords) {
      const r = filas[x.o.uid];
      x.fin = r && r.fin ? +r.fin : 9e15 + x.i;
      x.cap = +x.o.kg || 0;
      x.oc = Modelo.keyOC(x.o.oc);
      x.ocNum = !!x.oc && /^\d{6,}$/.test(x.oc);
    }
    ords.sort((a, b) => a.espera - b.espera || a.fin - b.fin);
    const porUid = Object.fromEntries(ords.map(x => [x.o.uid, x]));
    const peds = p.pedidos
      .filter(pd => !String(pd.ajuste || '').toLowerCase().includes('cancel'))
      .map(pd => ({
        pd,
        oc: Modelo.keyOC(pd.oc),
        mat: String(pd.material ?? ''),
        se: String(pd.semi ?? p.info(pd.material).ref_se ?? ''),
        ent: pd.entrega ? +pd.entrega : 9e15,
        falta: Number(pd.cant_semi) || (Number(pd.cantidad) || 0) * 1.1
      }))
      .sort((a, b) => a.ent - b.ent);
    const ocsPedido = new Set(peds.map(x => x.oc).filter(Boolean));
    const porPedido = {},
      porOrden = {};
    const amarrar = (P, x, tipo, forzar) => {
      const kg = forzar ? P.falta : Math.min(P.falta, x.cap);
      if (kg <= 0.5 && !forzar) return;
      P.falta -= kg;
      x.cap = Math.max(0, x.cap - kg);
      (porPedido[P.pd.uid] = porPedido[P.pd.uid] || []).push({orden: x.o.uid, maq: x.m.name, tipo, kg: Math.round(kg), fin: x.fin < 9e15 ? Util.isoMin(new Date(x.fin)) : null, espera: x.espera});
      (porOrden[x.o.uid] = porOrden[x.o.uid] || []).push({ped: P.pd.uid, kg: Math.round(kg), tipo});
    };
    const libres = P => !vinc[P.pd.uid] && P.falta > 0.5;
    // 0. manual
    for (const P of peds) {
      const v = vinc[P.pd.uid];
      if (!v || !v.ordenes) continue;
      for (const u of v.ordenes) if (porUid[u]) amarrar(P, porUid[u], 'manual', true);
    }
    // 1. OC
    for (const P of peds)
      if (libres(P) && P.oc) {
        const deOc = ords.filter(x => x.oc === P.oc);
        const mismas = deOc.filter(x => String(x.o.ref) === P.mat || String(x.o.ref) === P.se);
        for (const x of mismas.length ? mismas : deOc) if (P.falta > 0.5) amarrar(P, x, 'OC', !mismas.length && deOc.length === 1);
      }
    // 2. misma referencia, orden sin OC de pedido
    for (const P of peds)
      if (libres(P))
        for (const x of ords)
          if (P.falta > 0.5 && x.cap > 0.5 && String(x.o.ref) === P.mat && !(x.ocNum && ocsPedido.has(x.oc))) amarrar(P, x, 'referencia');
    // 3. orden del semielaborado
    for (const P of peds)
      if (libres(P) && P.se && P.se !== P.mat)
        for (const x of ords)
          if (P.falta > 0.5 && x.cap > 0.5 && String(x.o.ref) === P.se && !(x.ocNum && ocsPedido.has(x.oc))) amarrar(P, x, 'semielaborado');
    return {porPedido, porOrden};
  }

  /** OC normalizada (antes de "/"). */
  static keyOC(v) {
    return v === null || v === undefined || v === '' ? null : String(v).trim().split('/')[0];
  }

  /**
   * Revisa el programa y devuelve alertas (error, aviso, info), por ejemplo: más órdenes que filas en el bloque
   * de MOVIMIENTOS, paro inicial que el Excel no aplica o paro negativo, minutos digitados a mano en SECUENCIA,
   * órdenes sin velocidad o sin cantidad, órdenes que terminan después de la entrega o fuera del mes, y
   * diferencias con la ZP11N2 (OP de otro semielaborado, kg asignados de más o sin repartir).
   */
  static validate(p, sim) {
    const issues = [],
      scheduled = {};
    for (const [key, m] of Object.entries(p.machines)) {
      const rows = sim[key].rows;
      if (m.active.length + m.parked.length + (m.paro_row ? 1 : 0) > m.last_row - m.first_row + 1)
        issues.push({
          nivel: 'error',
          maq: m.name,
          msg: `Hay más órdenes que filas disponibles en el bloque de MOVIMIENTOS (${m.last_row - m.first_row + 1}). No se podrá exportar.`
        });
      if (m.paro_row && m.paro_dias > 0.001 && !m.paro_cuenta)
        issues.push({
          nivel: 'info',
          maq: m.name,
          msg: `El paro programado inicial (${m.paro_dias} días) no lo está aplicando el Excel (la hoja SECUENCIA lo omite en esta máquina).`
        });
      const paro = sim[key].paro;
      if (paro && paro.negativo)
        issues.push({
          nivel: 'info',
          maq: m.name,
          msg: `Paro negativo de ${m.paro_dias} días: todas las órdenes se adelantan ${Interfaz.fmtN(-m.paro_dias * 24, 1)} h (la secuencia arranca antes del inicio del mes). El Excel no admite paros negativos (con tiempo ≤ 0 la hoja SECUENCIA deja sin fecha el resto de la secuencia): al exportar se escribe un paro mínimo y en el Excel las fechas saldrán ${Interfaz.fmtN(-m.paro_dias * 24, 1)} h más tarde.`
        });
      if (paro && paro.borde && m.active.length)
        issues.push({
          nivel: 'error',
          maq: m.name,
          msg: `El paro inicial (${m.paro_dias} días) termina justo al final del día de producción: las fórmulas del Excel dejan sin fechas la secuencia. Usa por ejemplo ${Math.max(m.paro_dias - 0.01, 0)} días.`
        });
      for (const [f, mins, , ov] of m.calendar)
        if (ov)
          issues.push({
            nivel: 'info',
            maq: m.name,
            msg: `${Util.fmtDM(f)}: ${mins} min disponibles digitados a mano en la hoja oculta SECUENCIA (${ov}); no salen del calendario de MOVIMIENTOS.`
          });
      m.active.forEach((o, i) => {
        const r = rows[i],
          tag = `Orden ${o.ref} (${Modelo.fmtKg(o.kg)} kg)`,
          oc = o.oc ? ` OC ${o.oc}` : '';
        if (r.borde && i < m.active.length - 1)
          issues.push({
            nivel: 'error',
            maq: m.name,
            uid: o.uid,
            msg: `${tag}: termina justo al final del día de producción; las fórmulas del Excel dejarán sin fechas las órdenes siguientes. Ajusta un poco la cantidad.`
          });
        if (r.vel_real === null)
          issues.push({
            nivel: 'error',
            maq: m.name,
            uid: o.uid,
            msg: `${tag}: no hay velocidad para esta referencia en ${m.name} (hoja DATOS).`
          });
        if (!o.kg) issues.push({nivel: 'aviso', maq: m.name, uid: o.uid, msg: `${tag}: sin cantidad.`});
        const rp = Object.entries(o.real || {})
          .filter(([, v]) => v > 0)
          .map(([d]) => d)
          .sort();
        const hecha =
          o.closed ||
          (o.kg && rp.length && Object.values(o.real).reduce((a, v) => a + (v > 0 ? v : 0), 0) >= 0.95 * o.kg);
        if (hecha && o.fecha_entrega) {
          const lastReal = rp[rp.length - 1];
          if (lastReal && lastReal > Util.isoDate(o.fecha_entrega))
            issues.push({
              nivel: 'error',
              maq: m.name,
              uid: o.uid,
              msg: `${tag}${oc}: ya producida, pero se terminó el ${Util.fmtDM(new Date(lastReal + 'T00:00Z'))} (real) y la entrega era el ${Util.fmtDM(o.fecha_entrega)} → ${Math.round((new Date(lastReal + 'T00:00Z') - o.fecha_entrega) / DAY)} días tarde.`
            });
        } else if (o.fecha_entrega && r.fin > Util.addDays(o.fecha_entrega, 1))
          issues.push({
            nivel: 'error',
            maq: m.name,
            uid: o.uid,
            msg: `${tag}${oc}: según la secuencia termina ${Util.fmtDMHM(r.fin)} y la entrega es el ${Util.fmtDM(o.fecha_entrega)} → ${((r.fin - o.fecha_entrega) / DAY).toFixed(1)} días tarde.`
          });
        else if (o.fecha_entrega && r.fin > o.fecha_entrega)
          issues.push({
            nivel: 'aviso',
            maq: m.name,
            uid: o.uid,
            msg: `${tag}${oc}: termina el mismo día de la entrega (${Util.fmtDMHM(r.fin)}).`
          });
        if (r.fin > p.monthEnd && r.ini < p.monthEnd)
          issues.push({
            nivel: 'aviso',
            maq: m.name,
            uid: o.uid,
            msg: `${tag}: se sale del mes (termina ${Util.fmtDMHM(r.fin)}).`
          });
        else if (r.ini >= p.monthEnd)
          issues.push({
            nivel: 'aviso',
            maq: m.name,
            uid: o.uid,
            msg: `${tag}: queda completa fuera del mes (inicia ${Util.fmtDM(r.ini)}).`
          });
        const k = Modelo.keyOC(o.oc);
        if (k) (scheduled[k] = scheduled[k] || []).push([m.name, o.uid, r.fin, o.kg || 0]);
      });
      for (const o of m.parked) {
        const k = Modelo.keyOC(o.oc);
        if (k) (scheduled[k] = scheduled[k] || []).push([m.name + ' (en espera)', o.uid, null, o.kg || 0]);
      }
    }
    if (p.zp)
      for (const zo of p.zp.orders) {
        const {children, wrong} = DatosSap.zpChildren(p, zo);
        for (const w of wrong)
          issues.push({
            nivel: 'aviso',
            maq: w.m.name,
            uid: w.o.uid,
            msg: `La orden ${w.o.ref} tiene la OP ${zo.op}, pero en SAP esa OP es del semielaborado ${zo.material} y esta orden sale del ${w.se}. Revisa la OP (no se le asigna producción de SAP).`
          });
        const c = (p.zpCfg || {})[DatosSap.opKey(zo.op)];
        if (children.length && c) {
          const asig = children.reduce((s, ch) => s + (c.alloc[ch.o.uid] || 0), 0);
          if (asig > zo.producido + 0.5)
            issues.push({
              nivel: 'error',
              maq: children[0].m.name,
              uid: children[0].o.uid,
              msg: `OP ${zo.op} (${zo.material}): se asignaron ${Modelo.fmtKg(asig)} kg a las hijas pero SAP solo reporta ${Modelo.fmtKg(zo.producido)} kg producidos.`
            });
          else if (zo.producido - asig > 0.5)
            issues.push({
              nivel: 'aviso',
              maq: children[0].m.name,
              uid: children[0].o.uid,
              msg: `OP ${zo.op} (${zo.material}): quedan ${Modelo.fmtKg(zo.producido - asig)} kg producidos en SAP sin repartir a las referencias hijas (hoja Alimentación).`
            });
        }
        const mach = Object.values(p.machines).find(
          m => m.name.replace(/\s/g, '').toUpperCase() === zo.maquina.replace(/\s/g, '').toUpperCase()
        );
        if (!children.length && mach && zo.total)
          issues.push({
            nivel: 'info',
            maq: mach.name,
            msg: `La orden SAP ${zo.op} (${zo.material}, ${ZP_ESTADOS[zo.estado] || zo.estado}, ${Modelo.fmtKg(zo.producido)} de ${Modelo.fmtKg(zo.total)} kg) no está vinculada a ninguna orden del programa.`
          });
      }
    // máquinas donde se puede producir cada referencia, según la hoja DATOS (velocidad por máquina + referencia)
    const maqDe = {};
    for (const k of p.speeds.keys()) {
      const i = k.indexOf('|'),
        ref = k.slice(i + 1);
      (maqDe[ref] = maqDe[ref] || new Set()).add(k.slice(0, i));
    }
    const posibles = pd => {
      const s = new Set([...(maqDe[String(pd.material)] || []), ...(maqDe[String(pd.semi)] || [])]);
      const se = p.info(pd.material).ref_se;
      if (!s.size && se != null) for (const m of maqDe[String(se)] || []) s.add(m);
      return [...s].sort();
    };
    const V = Modelo.vinculos(p, sim);
    p._vinculos = V;
    const pedidos = p.pedidos.map(pd => {
      const vs = V.porPedido[pd.uid] || [];
      const hit = vs.length ? vs.map(v => [v.espera ? v.maq + ' (en espera)' : v.maq, v.orden, v.espera || !v.fin ? null : new Date(v.fin + ':00Z'), v.kg]) : null;
      let estado = hit && hit.some(h => h[2]) ? 'programado' : hit ? 'en espera' : 'sin programar';
      if (
        String(pd.ajuste || '')
          .toLowerCase()
          .includes('cancel')
      )
        estado = 'cancelado';
      else if (
        !hit &&
        String(pd.tipo || '')
          .toLowerCase()
          .includes('impreso')
      )
        estado = 'vía semielaborado';
      const fins = hit ? hit.map(h => h[2]).filter(Boolean) : [];
      const fin = fins.length ? new Date(Math.max(...fins)) : null;
      return {
        uid: pd.uid,
        estado,
        maquina: hit ? hit[0][0] : '',
        maquinas_datos: posibles(pd),
        order_uid: hit ? hit[0][1] : null,
        fin,
        tarde: !!(fin && pd.entrega && fin > Util.addDays(pd.entrega, 1)),
        kg_prog: hit ? hit.reduce((s, h) => s + h[3], 0) : 0,
        vinculos: vs.map(v => ({...v})),
        vinc_manual: (p.vinc || {})[pd.uid] ? ((p.vinc || {})[pd.uid].ordenes || []).length ? 'manual' : 'suelto' : null,
        cobertura: vs.length ? Math.min(1, vs.reduce((s, v) => s + v.kg, 0) / (Number(pd.cant_semi) || (Number(pd.cantidad) || 0) * 1.1 || 1)) : 0
      };
    });
    const ord = {error: 0, aviso: 1, info: 2};
    issues.sort((a, b) => ord[a.nivel] - ord[b.nivel]);
    return {issues, pedidos};
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * CONSTANTES Y UTILIDADES DEL MODELO
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Referencia que el Excel usa para el paro de arranque de cada máquina. */
const PARO_REF = 99999;

/** Columnas de PEDIDOS CLIENTES (A…R) en orden. */
const PED_COLS = [
  'fecha_pedido',
  'centro',
  'oc',
  'posicion',
  'material',
  'texto',
  'fecha_doc',
  'entrega',
  'cantidad',
  'um',
  'dias',
  'pedido_venta',
  'orden_imp',
  'tipo',
  'semi',
  'desc_semi',
  'cant_semi',
  'ajuste'
];

/** Columnas de pedidos que son fechas. */
const PED_DATES = new Set(['fecha_pedido', 'fecha_doc', 'entrega']);

/** Letras de las columnas de pedidos. */
const PED_LETTERS = 'ABCDEFGHIJKLMNOPQR'.split('');

/**
 * MODELO DEL PROGRAMA DE MATERIAS PRIMAS. Se arma leyendo directamente el XML del .xlsm:
 *   MOVIMIENTOS          origen y fin del mes, bloques por máquina (rangos con nombre E:V),
 *                        órdenes (referencia, kg, pedido, cliente, OC), paro de arranque y calendario (columnas
 *                        X:Y);
 *   DATOS                maestro de referencias (semielaborado, ME, empaque), velocidades por máquina y BOM;
 *   SECUENCIA            calendario efectivo por máquina;
 *   PEDIDOS CLIENTES     pedidos y resumen de necesidades;
 *   GANTT                OP por orden y su fila;
 *   RESUMEN INDICADORES  "Pn esperada" y plan diario del Excel (DESEMPEÑO REAL).
 * Órdenes de una máquina: active (en la secuencia) y parked (debajo de un renglón vacío: no se programan).
 */
class Plan {
  /**
   * Abre el .xlsm y arma el Plan (ver descripción de la clase). Guarda una copia del estado original
   * (snapshot) para comparar y restaurar.
   * @param progress función para mostrar el avance
   */
  static async load(buf, name, progress = () => {}) {
    const p = new Plan();
    p.sourceName = name;
    const z = (p.zip = new Zip(buf));
    progress('Leyendo la estructura del libro…');
    const paths = (p.paths = await ExcelXml.sheetPaths(z));
    for (const s of ['MOVIMIENTOS', 'DATOS'])
      if (!paths[s]) throw new Error(`El archivo no tiene la hoja ${s}. ¿Es el programa de producción?`);
    const sst = (p.sst = await ExcelXml.sharedStrings(z));
    const wbx = await z.text('xl/workbook.xml');
    const names = {};
    for (const m of wbx.matchAll(/<definedName name="([^"]+)"[^>]*>([^<]+)<\/definedName>/g))
      names[m[1]] = Util.unescapeXml(m[2]);

    progress('Leyendo MOVIMIENTOS…');
    const movXml = await z.text(paths['MOVIMIENTOS']);
    const mv = ExcelXml.readCells(
      movXml,
      new Set(['B', 'C', 'E', 'F', 'G', 'K', 'L', 'M', 'N', 'O', 'P', 'R', 'S', 'X', 'Y']),
      sst
    );
    const c = (col, row) => ExcelXml.cv(mv, col, row);
    p.origin = Modelo.asDate(c('C', 4));
    if (!p.origin) throw new Error('No encontré la fecha de arranque en MOVIMIENTOS!C4');
    for (let r = 1; r < 40; r++)
      if (typeof c('B', r) === 'string' && c('B', r).trim().toUpperCase() === 'FIN MES')
        p.monthEnd = Modelo.asDate(c('C', r));
    if (!p.monthEnd) {
      const o = p.origin;
      p.monthEnd = new Date(Date.UTC(o.getUTCFullYear(), o.getUTCMonth() + 1, 1, o.getUTCHours(), o.getUTCMinutes()));
    }

    progress('Leyendo DATOS…');
    p.loadMaster(
      ExcelXml.readCells(
        await z.text(paths['DATOS']),
        new Set(['B', 'C', 'D', 'E', 'H', 'I', 'J', 'M', 'O', 'P', 'Q', 'S', 'W', 'X', 'Y']),
        sst
      )
    );

    const blocks = [];
    for (const [nm, ref] of Object.entries(names)) {
      const m = /^'?MOVIMIENTOS'?!\$E\$(\d+):\$V\$(\d+)$/.exec(ref.trim());
      if (m) blocks.push([+m[1], +m[2], nm]);
    }
    blocks.sort((a, b) => a[0] - b[0]);
    if (!blocks.length) throw new Error('No encontré los bloques de máquinas (rangos con nombre en MOVIMIENTOS)');
    p.machines = {};
    for (const [hdr, last, key] of blocks) {
      const m = {
        key,
        name: String(c('E', hdr) || key).trim(),
        header_row: hdr,
        first_row: hdr + 1,
        last_row: last,
        paro_row: null,
        paro_dias: 0,
        paro_cuenta: true,
        active: [],
        parked: [],
        calendar: []
      };
      for (let r = hdr; r < hdr + 73; r++) {
        const f = Modelo.asDate(c('X', r));
        if (!f) continue;
        const mins = Modelo.num(c('Y', r));
        m.calendar.push([f, mins === null ? 1440 : mins, r, null]);
      }
      let gap = false;
      for (let r = m.first_row; r <= last; r++) {
        const ref = Modelo.norm(c('F', r));
        if (ref === null) {
          if (m.active.length || m.paro_row) gap = true;
          continue;
        }
        if (ref === PARO_REF && m.paro_row === null && !m.active.length && !gap) {
          m.paro_row = r;
          m.paro_dias = Modelo.num(c('O', r)) || Modelo.num(c('G', r)) || 0;
          continue;
        }
        const o = {
          uid: Modelo.uid(),
          ref,
          kg: Modelo.num(c('G', r)),
          fecha_pedido: Modelo.asDate(c('K', r)),
          fecha_entrega: Modelo.asDate(c('L', r)),
          cliente: Modelo.norm(c('M', r)),
          oc: Modelo.norm(c('N', r)),
          nota: '',
          op_sap: null,
          real: {},
          orig_machine: key,
          orig_row: r,
          _xl_ini: Modelo.asDate(c('R', r))
        };
        (gap ? m.parked : m.active).push(o);
      }
      if (m.paro_row && m.active.length && m.paro_dias * 1440 > 5 && m.active[0]._xl_ini)
        // ¿el paro de arranque consume tiempo? solo si en el Excel la primera orden no arranca en el origen (más
        // de 2 min de diferencia)
        m.paro_cuenta = Math.abs(m.active[0]._xl_ini - p.origin) > 120000;
      p.machines[key] = m;
    }
    if (paths['SECUENCIA']) {
      progress('Leyendo el calendario (SECUENCIA)…');
      await p.loadEffectiveCalendar();
    }
    p.pedidos = [];
    p.ped_summary = [];
    p.pedLimit = 990;
    if (paths['PEDIDOS CLIENTES']) {
      progress('Leyendo PEDIDOS CLIENTES…');
      await p.loadPedidos();
    }
    p.gantt = {};
    if (paths['GANTT']) {
      progress('Leyendo GANTT…');
      await p.loadGantt();
    }
    p.esperada = [];
    if (paths['RESUMEN INDICADORES']) {
      progress('Leyendo RESUMEN INDICADORES…');
      await p.loadEsperada();
    }
    p.feed = {};
    p.original = p.snapshot();
    return p;
  }

  /**
   * Lee la hoja DATOS: maestro por referencia (primera fila que aparece), velocidades [nominal, real] por
   * máquina + referencia, tipo de material y BOM (material → semielaborado).
   */
  loadMaster(d) {
    this.master = {};
    this.speeds = new Map();
    this.tipo_mat = {};
    this.bom = {};
    let maxRow = 0;
    for (const k of d.keys()) maxRow = Math.max(maxRow, +k.split(':')[1]);
    for (let r = 3; r <= maxRow; r++) {
      const g = col => ExcelXml.cv(d, col, r);
      const q = Modelo.norm(g('Q'));
      if (q !== null && !(q in this.tipo_mat)) this.tipo_mat[q] = Modelo.norm(g('S')) || '';
      const w = Modelo.norm(g('W'));
      if (w !== null && !(w in this.bom)) this.bom[w] = [Modelo.norm(g('X')), Modelo.norm(g('Y')) || ''];
      const ref = Modelo.norm(g('B'));
      if (ref === null) continue;
      if (!(ref in this.master))
        this.master[ref] = {
          desc: Modelo.norm(g('C')) || '',
          ref_se: Modelo.norm(g('D')),
          desc_se: Modelo.norm(g('E')) || '',
          me: Modelo.num(g('H')),
          vel: Modelo.num(g('I')),
          emb: Modelo.num(g('J')) ?? 1
        };
      const maq = Modelo.norm(g('M')),
        vn = Modelo.num(g('O')),
        vr = Modelo.num(g('P'));
      const k = maq + '|' + ref;
      if (maq && !this.speeds.has(k) && vr) this.speeds.set(k, [vn, vr]);
    }
  }

  /** Datos del maestro de una referencia. */
  info(ref) {
    return this.master[ref] || {desc: '', ref_se: null, desc_se: ''};
  }

  /** Velocidad [nominal, real] (kg/min) de una referencia en una máquina, o null. */
  speed(mname, ref) {
    return this.speeds.get(mname + '|' + ref) || null;
  }

  /** Referencias que tienen velocidad configurada para la máquina. */
  refsOf(mname) {
    const out = [];
    for (const k of this.speeds.keys()) {
      const i = k.indexOf('|');
      if (k.slice(0, i) === mname) out.push(k.slice(i + 1));
    }
    return out;
  }

  /**
   * Calendario efectivo de cada máquina desde la hoja SECUENCIA (minutos disponibles por día; si la celda no
   * es fórmula se recuerda para escribirla al exportar).
   */
  async loadEffectiveCalendar() {
    const xml = await this.zip.text(this.paths['SECUENCIA']);
    const cells = ExcelXml.readCells(xml, new Set(['B', 'D']), this.sst);
    const B = new Map();
    for (const [k, v] of cells) if (k[0] === 'B') B.set(+k.slice(2), v[0]);
    for (const m of Object.values(this.machines)) {
      const movBy = new Map(m.calendar.map(([f, mins, r]) => [Util.isoDate(f), [mins, r]]));
      let start = null;
      for (const [r, v] of [...B.entries()].sort((a, b) => a[0] - b[0]))
        if (
          typeof v === 'string' &&
          v.trim() === m.name &&
          String(B.get(r + 1) || '')
            .trim()
            .toUpperCase() === 'DIA MES'
        ) {
          start = r + 2;
          break;
        }
      const cal = [];
      if (start !== null) {
        for (let r = start; Modelo.isNum(B.get(r)) && cal.length < 80; r++) {
          const day = Util.fromSerial(B.get(r));
          const dc = cells.get('D:' + r) || [null, true];
          const [mm, mr] = movBy.get(Util.isoDate(day)) || [1440, null];
          let mins = Modelo.isNum(dc[0]) ? dc[0] : mm;
          if (mins <= 0.0001) mins = 0;
          cal.push([day, mins, mr, dc[1] ? null : 'D' + r]);
        }
      }
      if (cal.length) m.calendar = cal;
    }
  }

  /**
   * Lee PEDIDOS CLIENTES: lista de pedidos y, debajo de "necesidad", el resumen por semielaborado (necesidad,
   * IOP, variación, stock de seguridad, a programar).
   */
  async loadPedidos() {
    const cells = ExcelXml.readCells(
      await this.zip.text(this.paths['PEDIDOS CLIENTES']),
      new Set(PED_LETTERS),
      this.sst
    );
    let maxRow = 0;
    for (const k of cells.keys()) maxRow = Math.max(maxRow, +k.split(':')[1]);
    let summaryAt = null;
    for (let r = 2; r <= maxRow; r++) {
      if (
        String(ExcelXml.cv(cells, 'M', r) || '')
          .trim()
          .toLowerCase() === 'necesidad'
      ) {
        summaryAt = r;
        break;
      }
      if (ExcelXml.cv(cells, 'C', r) === null || ExcelXml.cv(cells, 'C', r) === '') continue;
      const pd = {uid: Modelo.uid(), row: r};
      PED_COLS.forEach((k, i) => {
        const v = ExcelXml.cv(cells, PED_LETTERS[i], r);
        pd[k] = PED_DATES.has(k) ? Modelo.asDate(v) : Modelo.norm(v);
      });
      pd.cantidad = Modelo.num(pd.cantidad) || 0;
      pd.cant_semi = Modelo.num(pd.cant_semi) || 0;
      pd.ajuste = pd.ajuste || '';
      this.pedidos.push(pd);
    }
    this.pedLimit = summaryAt ? summaryAt - 2 : maxRow + 200;
    if (summaryAt)
      for (let r = summaryAt + 1; r <= maxRow; r++) {
        const semi = Modelo.norm(ExcelXml.cv(cells, 'K', r));
        if (semi === null) continue;
        this.ped_summary.push({
          row: r,
          semi,
          desc: Modelo.norm(ExcelXml.cv(cells, 'L', r)) || '',
          necesidad: Modelo.num(ExcelXml.cv(cells, 'M', r)),
          iop: Modelo.num(ExcelXml.cv(cells, 'N', r)),
          var: Modelo.num(ExcelXml.cv(cells, 'O', r)),
          ss: Modelo.num(ExcelXml.cv(cells, 'P', r)),
          a_programar: Modelo.num(ExcelXml.cv(cells, 'Q', r))
        });
      }
  }
  /** Bloque "Pn esperada" de RESUMEN INDICADORES (productividad, calendario y paros por máquina). */
  async loadEsperada() {
    const L = [];
    for (let i = 1; i <= 26; i++) L.push(Util.colLetter(i));
    const xml = await this.zip.text(this.paths['RESUMEN INDICADORES']);
    const cells = ExcelXml.readCells(xml, new Set(L), this.sst);
    let hdr = null,
      cols = {};
    for (const [k, v] of cells) {
      if (typeof v[0] === 'string' && ExcelArchivos.hkey(v[0]) === 'pn esperada') {
        const r = +k.split(':')[1];
        for (const c of L) {
          const h = ExcelArchivos.hkey(ExcelXml.cv(cells, c, r));
          if (h && !(h in cols)) cols[h] = c;
        }
        if (cols['maquina'] && cols['productividad']) {
          hdr = r;
          break;
        }
        cols = {};
      }
    }
    // Tabla DESEMPEÑO REAL: plan diario que calcula el Excel (SECUENCIA) por máquina, tal como quedó guardado
    this.xlPlan = {};
    const nrm = x =>
      String(x || '')
        .replace(/\s/g, '')
        .toUpperCase();
    for (const [k, v] of cells) {
      if (!(typeof v[0] === 'string' && ExcelArchivos.hkey(v[0]) === 'produccion plan')) continue;
      const r = +k.split(':')[1];
      if (r < 3 || this.xlPlan.__row) continue;
      this.xlPlan.__row = r;
      for (const c of L) {
        const name = ExcelXml.cv(cells, c, r - 1);
        if (!name) continue;
        const mach = Object.values(this.machines).find(m => nrm(m.name) === nrm(name));
        if (!mach) continue;
        const map = {};
        for (let rr = r + 1; rr < r + 70; rr++) {
          const d = ExcelXml.cv(cells, 'B', rr);
          if (typeof d !== 'number' || d < 30000) break;
          const pv = ExcelXml.cv(cells, c, rr);
          if (typeof pv === 'number') map[Util.isoDate(Util.fromSerial(d))] = pv;
        }
        this.xlPlan[mach.key] = map;
      }
    }
    delete this.xlPlan.__row;
    if (!hdr) return;
    const norm2 = x =>
      String(x || '')
        .replace(/\s/g, '')
        .toUpperCase();
    for (let r = hdr + 1; r < hdr + 12; r++) {
      const name = ExcelXml.cv(cells, cols['maquina'], r);
      if (!name || norm2(name) === 'TOTAL') break;
      const mach = Object.values(this.machines).find(m => norm2(m.name) === norm2(name));
      const fRow = new RegExp(`<c r="${cols['pn real']}${r}"[^>]*>\\s*<f>([^<]*)</f>`).exec(xml);
      const factor =
        fRow && /\*\s*([\d.]+)\s*$/.test(Util.unescapeXml(fRow[1]))
          ? +/\*\s*([\d.]+)\s*$/.exec(Util.unescapeXml(fRow[1]))[1]
          : 1;
      this.esperada.push({
        name: String(name).trim(),
        key: mach ? mach.key : null,
        row: r,
        productividad: Modelo.num(ExcelXml.cv(cells, cols['productividad'], r)),
        calendar: Modelo.num(ExcelXml.cv(cells, cols['calendar time'], r)),
        paro: Modelo.num(ExcelXml.cv(cells, cols['tiempos de paro'], r)),
        dias_xl: Modelo.num(ExcelXml.cv(cells, cols['dias trabajados'], r)),
        real_xl: Modelo.num(ExcelXml.cv(cells, cols['pn real'], r)),
        factor,
        pp: Modelo.num(ExcelXml.cv(cells, cols['pp'], r))
      });
    }
  }

  /**
   * Completa un pedido: tipo de material, semielaborado según el BOM y cantidad de semielaborado = cantidad ×
   * 1,1 (10 % adicional).
   */
  pedCalc(pd) {
    const mat = pd.material;
    pd.tipo = mat in this.tipo_mat ? this.tipo_mat[mat] : pd.tipo || '';
    const b = this.bom[mat];
    if (b) {
      pd.semi = b[0];
      pd.desc_semi = b[1];
    }
    pd.cant_semi = (pd.cantidad || 0) * 1.1; // semielaborado = cantidad + 10 %
    return pd;
  }

  /** Lee el GANTT del Excel: para cada bloque de máquina, la OP de cada fila de la secuencia. */
  async loadGantt() {
    const xml = await this.zip.text(this.paths['GANTT']);
    const dayCols = [];
    for (let i = Util.colIdx('AB'); i <= Util.colIdx('CU'); i++) dayCols.push(Util.colLetter(i));
    const cells = ExcelXml.readCells(xml, new Set(['E', 'H', 'I', ...dayCols]), this.sst);
    const E = new Map();
    for (const [k, v] of cells) if (k.startsWith('E:')) E.set(+k.slice(2), v[0]);
    const rows = [...E.keys()].sort((a, b) => a - b);
    for (const r of rows) {
      if (E.get(r) !== 'OP' || ExcelXml.cv(cells, 'H', r) !== 'ORDEN DE PRODUCCION') continue;
      let frm = '';
      for (const rr of [r + 3, r + 5]) {
        const m = new RegExp(`<c r="I${rr}"[^>]*>\\s*<f[^>]*>([\\s\\S]*?)</f>`).exec(xml);
        if (m) {
          frm = Util.unescapeXml(m[1]);
          break;
        }
      }
      let mach = null;
      for (const [k, mm] of Object.entries(this.machines))
        if (new RegExp(`\\b${Util.escRe(k)}\\b`).test(frm) || frm.includes(`$E$${mm.header_row}:`)) mach = mm;
      if (!mach) continue;
      const seqRow = {};
      let end = null;
      for (let rr = r + 1; rr < r + 200; rr++) {
        const v = E.get(rr);
        if (v === 'TOTAL') {
          end = rr;
          break;
        }
        if (Modelo.isNum(v)) seqRow[v] = rr;
      }
      const days = {};
      for (const col of dayCols) {
        const v = ExcelXml.cv(cells, col, r);
        if (Modelo.isNum(v)) days[Util.isoDate(Util.fromSerial(v))] = col;
      }
      this.gantt[mach.key] = {hdr: r - 1, rows: seqRow, days, end};
      for (const o of [...mach.active, ...mach.parked]) {
        const gr = seqRow[o.orig_row - mach.header_row];
        if (!gr) continue;
        o.op_sap = Modelo.norm(ExcelXml.cv(cells, 'H', gr));
        for (const [d, col] of Object.entries(days)) {
          const v = ExcelXml.cv(cells, col, gr + 1);
          if (Modelo.isNum(v) && v) o.real[d] = v;
        }
      }
    }
  }

  /**
   * Busca una orden por uid en todas las máquinas.
   * @returns [máquina, lista ("active"|"parked"), posición, orden]
   */
  find(id) {
    for (const m of Object.values(this.machines))
      for (const l of ['active', 'parked']) {
        const i = m[l].findIndex(o => o.uid === id);
        if (i >= 0) return [m, l, i, m[l][i]];
      }
    throw new Error('La orden ya no existe (puede que se haya deshecho el cambio).');
  }

  /** Busca un pedido por uid. @returns [posición, pedido] */
  findPed(id) {
    const i = this.pedidos.findIndex(p => p.uid === id);
    if (i < 0) throw new Error('El pedido ya no existe.');
    return [i, this.pedidos[i]];
  }
  /** Firma de lo que mueve el plan de una máquina (orden, cantidades, calendario, paro): si no cambió, el plan diario del Excel sigue vigente. */
  planSig(k, src) {
    const m = src ? {active: src.m[k][0], calendar: src.m[k][2], paro_dias: src.m[k][3]} : this.machines[k];
    return JSON.stringify([m.active.map(o => [o.uid, String(o.ref), +o.kg || 0]), m.calendar, m.paro_dias]);
  }

  /**
   * Copia del estado modificable (secuencias, calendarios, paros, pedidos, alimentación y ZP11N2) para
   * Deshacer y escenarios.
   */
  snapshot() {
    const m = {};
    for (const [k, x] of Object.entries(this.machines)) m[k] = [x.active, x.parked, x.calendar, x.paro_dias];
    return Modelo.clone({
      m,
      ped: this.pedidos,
      feed: this.feed,
      zp: this.zp || null,
      zpCfg: this.zpCfg || {},
      zpUpd: this.zpUpd || null,
      calParos: this.calParos || null,
      vinc: this.vinc || {},
      cambio: this.cambio || null
    });
  }

  /** Restaura una copia hecha con snapshot(). */
  restore(s) {
    s = Modelo.clone(s);
    for (const [k, [a, pk, cal, paro]] of Object.entries(s.m))
      Object.assign(this.machines[k], {active: a, parked: pk, calendar: cal, paro_dias: paro});
    this.pedidos = s.ped;
    this.feed = s.feed;
    this.zp = s.zp || null;
    this.zpCfg = s.zpCfg || {};
    this.zpUpd = s.zpUpd || null;
    this.calParos = s.calParos || null;
    this.vinc = s.vinc || {};
    this.cambio = s.cambio || null;
  }
}

/** Tiempos de cambio por defecto del programa de MP (min). */
Modelo.CAMBIO = {activo: true, se: 60, gram: 90};
