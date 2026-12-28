/**
 * js/nucleo/modelo-secuencia.js
 *
 * Clase ModeloSecuencia: propuesta de secuencia semanal por máquina.
 *   - proponer(): el modelo dentro de la app, con los datos ya cargados (sin Python).
 *   - estadoCorte() / leerPropuesta(): puente opcional con modelo/modelo_mp.py (versión avanzada con historial).
 */
'use strict';

class ModeloSecuencia {
  /** Clave de OC para cruzar pedidos y órdenes del programa (lo que va antes de "/"). */
  static ocKey(v) {
    return String(v ?? '')
      .split('/')[0]
      .trim();
  }

  /** Fecha ISO (AAAA-MM-DD) o null. */
  static isoOrNull(v) {
    const d = Sesion.isoAny(v);
    return d ? String(d).slice(0, 10) : null;
  }

  /**
   * Estado al corte para el modelo.
   * @param {Plan} p plan abierto
   * @param {string} corteIso fecha de corte (AAAA-MM-DD): se cuenta la producción real hasta ese día inclusive
   * @param {number} dias horizonte de la propuesta (días)
   */
  static estadoCorte(p, corteIso, dias = 7) {
    // producción real de cada orden del programa hasta el corte
    const ordenes = [];
    for (const m of Object.values(p.machines))
      for (const lst of ['active', 'parked'])
        for (const o of m[lst]) {
          if (String(o.ref) === String(PARO_REF)) continue;
          const real = Object.entries(o.real || {})
            .filter(([d, v]) => v > 0 && d <= corteIso)
            .reduce((s, [, v]) => s + v, 0);
          ordenes.push({o, maquina: m.name, real, se: String(p.info(o.ref).ref_se ?? o.ref)});
        }
    const pedidos = [];
    for (const pd of p.pedidos) {
      const k = ModeloSecuencia.ocKey(pd.oc),
        mat = String(pd.material ?? '').trim();
      if (!mat) continue;
      // órdenes del programa del pedido: misma OC y misma referencia (o, si la OC tiene una sola orden, esa)
      const deOc = k ? ordenes.filter(x => ModeloSecuencia.ocKey(x.o.oc) === k) : [];
      const mias = deOc.filter(x => String(x.o.ref) === mat);
      const usadas = mias.length ? mias : deOc.length === 1 ? deOc : [];
      const se = String(pd.semi ?? p.info(mat).ref_se ?? '').trim() || null;
      const cant = Number(pd.cantidad) || 0;
      pedidos.push({
        id: `${k}-${pd.posicion ?? 10}`,
        centro: String(pd.centro ?? '').trim(),
        cliente: CENTROS_MP[String(pd.centro ?? '').trim()] || 'RIONEGRO',
        pt: mat,
        desc_pt: String(pd.texto ?? p.info(mat).desc ?? '').trim(),
        se,
        desc_se: String(pd.desc_semi ?? (se ? p.info(se).desc : '') ?? '').trim(),
        tipo: String(pd.tipo ?? '').trim(),
        fecha_pedido: ModeloSecuencia.isoOrNull(pd.fecha_pedido) || ModeloSecuencia.isoOrNull(pd.fecha_doc),
        fecha_entrega: ModeloSecuencia.isoOrNull(pd.entrega),
        kg: Number(pd.cant_semi) || cant * 1.1,
        kg_producido: Math.round(usadas.reduce((s, x) => s + x.real, 0)),
        cancelado: /CANCEL/i.test(String(pd.ajuste ?? '')),
        maquinas_programa: [...new Set(usadas.map(x => x.maquina))]
      });
    }
    // capacidad de la semana: minutos del calendario de cada máquina en el horizonte, menos los paros programados
    const ini = new Date(corteIso + 'T06:00:00'),
      fin = new Date(ini.getTime() + dias * 864e5),
      sim = Modelo.simulate(p);
    const capacidad = {};
    for (const [k, m] of Object.entries(p.machines)) {
      let cal = 0,
        nCal = 0;
      for (const c of m.calendar || []) {
        const t = +new Date(c[0]);
        if (t >= +ini - 6 * 36e5 && t < +fin - 6 * 36e5) {
          cal += Number(c[1]) || 0;
          nCal++;
        }
      }
      let total = nCal ? cal + (dias - nCal) * 1440 : dias * 1440;
      const uidsParo = new Set(m.active.filter(o => String(o.ref) === String(PARO_REF)).map(o => o.uid));
      for (const r of (sim[k] && sim[k].rows) || [])
        if (uidsParo.has(r.uid) && r.ini && r.fin) {
          const a = Math.max(+new Date(r.ini), +ini),
            b = Math.min(+new Date(r.fin), +fin);
          if (b > a) total -= (b - a) / 6e4;
        }
      capacidad[m.name.toUpperCase()] = Math.max(0, Math.round(total));
    }
    return {
      formato: 'estado-al-corte-mp/1',
      programa: p.sourceName,
      generado: new Date().toISOString().slice(0, 19),
      corte: corteIso + 'T06:00:00',
      horizonte_dias: dias,
      reemplaza_pedidos: true,
      pedidos,
      pedidos_nuevos: [],
      capacidad_min: capacidad
    };
  }

  /* ══════════════════════════════════════════════════════════════════════════════════════════════════════
   * PROPUESTA DENTRO DE LA APP (sin Python)
   *   Sale de lo que ya está cargado: GANTT y MOVIMIENTOS (lo producido por pedido hasta el corte), DATOS
   *   (máquinas permitidas y velocidad real de cada referencia), MOT (minutos disponibles de cada día, ya sin
   *   paros) y PEDIDOS CLIENTES (cantidades y fechas de entrega).
   *   1. Tareas: cada pedido no cancelado con kg de semielaborado pendientes.
   *   2. Riesgo de atraso: carga de las máquinas que pueden hacerlo con pedidos que entregan antes o igual,
   *      frente a los minutos disponibles hasta su entrega.
   *   3. Prioridad con lógica difusa (holgura, riesgo y tamaño), las mismas reglas de modelo_mp.py.
   *   4. Algoritmo genético + búsqueda local: una secuencia por máquina dentro de la capacidad del horizonte,
   *      minimizando atraso × prioridad y los cambios (60 min de semielaborado, 90 si cambia el gramaje).
   *   Lo que no cabe queda como pendiente para la semana siguiente.
   * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Pertenencia triangular (a = b o b = c deja el triángulo abierto hacia ese lado). */
  static tri(x, a, b, c) {
    if (x < a || x > c) return 0;
    if (x === b) return 1;
    if (x < b) return b === a ? 1 : (x - a) / (b - a);
    return c === b ? 1 : (c - x) / (c - b);
  }

  /** Prioridad 0 a 1 (inferencia de Mamdani, centro de gravedad). */
  static prioridad(holgura, riesgo, kg) {
    const D = ModeloSecuencia.DIFUSA,
      T = ModeloSecuencia.tri;
    const g = {
      h: Object.fromEntries(Object.entries(D.holgura).map(([k, v]) => [k, T(Math.max(-60, Math.min(90, holgura)), ...v)])),
      r: Object.fromEntries(Object.entries(D.riesgo).map(([k, v]) => [k, T(riesgo, ...v)])),
      t: Object.fromEntries(Object.entries(D.tamano).map(([k, v]) => [k, T(Math.min(kg, 20000), ...v)]))
    };
    const fuerza = {};
    for (const [[h, r, t], sal] of D.reglas) {
      const w = Math.min(h ? g.h[h] : 1, r ? g.r[r] : 1, t ? g.t[t] : 1);
      fuerza[sal] = Math.max(fuerza[sal] || 0, w);
    }
    let num = 0,
      den = 0;
    for (let i = 0; i <= 100; i++) {
      const x = i / 100;
      let mu = 0;
      for (const [sal, w] of Object.entries(fuerza)) mu = Math.max(mu, Math.min(w, T(x, ...D.prioridad[sal])));
      num += x * mu;
      den += mu;
    }
    return den ? num / den : 0.5;
  }

  /** Gramaje de una descripción ("PE SW 16G/M2 …" → 16). */
  static gramaje(desc) {
    const m = /(\d+(?:[.,]\d+)?)\s*G(?:R|\/|\s|M|$)/i.exec(String(desc || ''));
    return m ? +m[1].replace(',', '.') : null;
  }

  /** Generador pseudoaleatorio con semilla (misma semilla y mismos datos = misma propuesta). */
  static azar(semilla) {
    let a = semilla >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Propuesta de secuencia con los datos cargados, en el mismo orden en que la arma el planeador:
   *   1. MOVIMIENTOS / GANTT: la secuencia planeada de cada máquina. Con lo producido hasta el corte se separan
   *      las órdenes completas, la que está en curso (queda fija de primera) y las que faltan.
   *   2. Capacidad: desde el día siguiente al corte a las 06:00 hasta el fin del horizonte (nunca más allá del
   *      FIN MES de MOVIMIENTOS), con los minutos de cada día del MOT (ya sin paros) y la velocidad real de
   *      cada referencia (DATOS). Lo planeado pendiente ocupa esa capacidad primero.
   *   3. Prioridad (lógica difusa: holgura de entrega, riesgo de atraso y tamaño) y reordenamiento de lo
   *      planeado: un pedido solo sube si con eso baja el atraso ponderado por prioridad más de lo que cuesta
   *      en cambios de referencia (60 min de semielaborado, 90 si cambia el gramaje) y en mover el plan.
   *   4. Pedidos nuevos (PEDIDOS CLIENTES sin programar), del más prioritario al menos: entran solo si queda
   *      capacidad libre después de lo planeado, en la posición que menos atraso y cambios genera.
   *      Cuando ya no cabe ninguno, la propuesta se detiene y dice por qué.
   * @param {Plan} p plan abierto
   * @param {string} corteIso último día con producción reportada (AAAA-MM-DD); antes del inicio del mes = programa nuevo
   * @param {number|'mes'} dias horizonte en días, o 'mes' para llegar hasta el FIN MES
   */
  static proponer(p, corteIso, dias = 7, opts = {}) {
    const DIA = 864e5,
      origin = p.origin,
      finMes = p.monthEnd;
    const corteD = new Date(corteIso + 'T06:00:00Z');
    const inicioMes = +Util.addDays(corteD, 1) <= +origin;
    const t0D = inicioMes ? origin : Util.addDays(corteD, 1);
    const finD = dias === 'mes' ? finMes : new Date(Math.min(+finMes, +t0D + dias * DIA));
    if (+t0D >= +finMes) throw new Error('El corte ya llega al fin del mes: no queda tiempo para programar en este programa.');
    const minDe = d => (+d - +origin) / 6e4,
      fechaDe = m => Util.addMin(origin, m),
      tFin = minDe(finD);
    const sim = Modelo.simulate(p),
      VIN = Modelo.vinculos(p, sim),
      pedUid = Object.fromEntries(p.pedidos.map(pd => [pd.uid, pd]));
    const iso = d => (d ? Util.isoMin(d) : null);
    const gram = ref => ModeloSecuencia.gramaje(p.info(ref).desc_se || p.info(ref).desc);
    // pedidos por OC (para fecha de entrega, cliente y descripción de las órdenes planeadas)
    const pedOC = {};
    for (const pd of p.pedidos) {
      const k = ModeloSecuencia.ocKey(pd.oc);
      if (k) (pedOC[k] = pedOC[k] || []).push(pd);
    }
    const realHasta = o =>
      Object.entries(o.real || {})
        .filter(([d, v]) => v > 0 && d <= corteIso)
        .reduce((s, [, v]) => s + v, 0);
    const velDe = (maq, ref, se) => {
      const s = p.speed(maq, ref) || (se != null ? p.speed(maq, se) : null);
      return s ? +(s[1] || s[0]) || null : null;
    };
    const item = x => {
      x.se = String(p.info(x.pt).ref_se ?? x.se ?? x.pt);
      x.desc_se = x.desc_se || p.info(x.se).desc || p.info(x.pt).desc_se || '';
      x.gram = ModeloSecuencia.gramaje(x.desc_se) ?? gram(x.pt);
      return x;
    };

    // ── 1. lo planeado en cada máquina ───────────────────────────────────────────────────────────────────────
    const maqs = {},
      completas = {},
      ocProgramadas = new Set();
    let nCompletas = 0;
    for (const [key, m] of Object.entries(p.machines)) {
      const filas = new Map(((sim[key] && sim[key].rows) || []).map(r => [r.uid, r]));
      const fijos = [],
        plan = [];
      completas[m.name] = [];
      m.active.forEach((o, i) => {
        const k = ModeloSecuencia.ocKey(o.oc);
        if (k) ocProgramadas.add(k);
        const r = filas.get(o.uid);
        if (String(o.ref) === String(PARO_REF)) {
          // paro dentro de la secuencia: tiempo fijo, solo si todavía no ha pasado
          if (r && +r.fin > +t0D) fijos.push({tipo: 'paro', id: 'PARO', pt: String(PARO_REF), desc_pt: o.nota || 'Paro en la secuencia', min: (+r.fin - Math.max(+r.ini, +t0D)) / 6e4, kg: 0, pos_plan: i + 1, se: null});
          return;
        }
        const real = realHasta(o),
          kg = +o.kg || 0,
          hecha = o.closed || (kg > 0 && real >= 0.95 * kg);
        // pedidos amarrados a la orden (OC, referencia, semielaborado o manual): la entrega más próxima manda
        const amarrados = (VIN.porOrden[o.uid] || []).map(v => pedUid[v.ped]).filter(Boolean);
        const pd = amarrados.slice().sort((a, b) => (+Modelo.asDate(a.entrega) || 9e15) - (+Modelo.asDate(b.entrega) || 9e15))[0] || (pedOC[k] || [])[0];
        const entrega = (pd && Modelo.asDate(pd.entrega)) || o.fecha_entrega || null;
        const base = {
          oc: o.oc,
          id: pd ? `${ModeloSecuencia.ocKey(pd.oc)}-${pd.posicion ?? 10}${amarrados.length > 1 ? ` +${amarrados.length - 1}` : ''}` : k || 'sin pedido',
          cliente: o.cliente || (pd && CENTROS_MP[String(pd.centro || '').trim()]) || '',
          pt: String(o.ref),
          desc_pt: p.info(o.ref).desc || (pd && pd.texto) || '',
          entrega,
          pos_plan: i + 1,
          uid: o.uid
        };
        if (hecha) {
          nCompletas++;
          completas[m.name].push({...base, kg: Math.round(kg), real: Math.round(real)});
          return;
        }
        const pend = Math.max(0, kg - real),
          v = velDe(m.name, o.ref) || (r && r.vel_real) || null;
        const x = item({...base, kg: Math.round(pend), kg_plan: Math.round(kg), real: Math.round(real), vel: v, min: v ? pend / v : 0, sin_vel: !v}, o);
        if (real > 0 && !fijos.some(f => f.tipo === 'en curso')) fijos.push({...x, tipo: 'en curso'});
        else plan.push({...x, tipo: 'planeado'});
      });
      maqs[m.name] = {m, key, fijos, plan};
    }

    // ── tiempo de una secuencia en la máquina (calendario del MOT, saltando lo no disponible) ────────────────
    const tArranque = {};
    for (const M of Object.values(maqs)) {
      const ps = sim[M.key] && sim[M.key].paro;
      tArranque[M.m.name] = Math.max(minDe(t0D), ps && !ps.negativo && !ps.ignorado ? minDe(ps.fin) : -Infinity);
    }
    const correr = (M, seq) => {
      let t = tArranque[M.m.name],
        prev = null;
      return seq.map(x => {
        const c = x.tipo === 'paro' || !prev || prev.se === x.se ? 0 : prev.gram !== x.gram ? 90 : 60;
        const [s, e] = Modelo.runMin(M.m, origin, t, c + (x.min || 0));
        t = e;
        if (x.tipo !== 'paro') prev = x;
        return {x, c, ini: Math.min(e, s + c), fin: e};
      });
    };
    // minutos disponibles (MOT) de la máquina entre dos minutos del programa
    const dispEntre = (M, a, b) => {
      let tot = 0;
      for (let d = Math.floor(a / 1440); d * 1440 < b; d++) {
        const x = Math.max(d * 1440, a),
          y = Math.min(b, d * 1440 + Modelo.availMin(M.m, origin, d));
        if (y > x) tot += y - x;
      }
      return tot;
    };
    const atraso = (x, fin) => (x.entrega ? Math.max(0, (+fechaDe(fin) - +x.entrega) / DIA) : 0);
    // costo: atraso ponderado por prioridad + minutos de cambio + mover lo planeado (respeta el plan)
    const costo = (M, seq) =>
      correr(M, seq).reduce(
        (s, r) => s + atraso(r.x, r.fin) * (1 + 9 * (r.x.prioridad || 0)) * 100 + r.c,
        0
      ) + seq.reduce((s, x, i) => s + (x.tipo === 'planeado' ? 60 * Math.abs(i - x.ord0) : 0), 0);

    // ── 2-3. riesgo y prioridad de lo planeado; reordenamiento ──────────────────────────────────────────────
    const prio = (x, finMin) => {
      const hol = x.entrega ? (+x.entrega - +t0D) / DIA : 60;
      const rAtr = x.entrega && finMin != null ? Math.max(0, Math.min(1, 0.5 + ((+fechaDe(finMin) - +x.entrega) / DIA) / 6)) : 0;
      x.holgura = hol;
      x.riesgo = Math.max(rAtr, Math.max(0, Math.min(1, 1 - hol / 21)));
      x.prioridad = ModeloSecuencia.prioridad(hol, x.riesgo, x.kg || 0);
    };
    const cambios = [];
    for (const M of Object.values(maqs)) {
      const base = [...M.fijos, ...M.plan];
      correr(M, base).forEach(r => r.x.tipo !== 'paro' && prio(r.x, r.fin));
      M.plan.forEach((x, i) => (x.ord0 = i));
      base.forEach((x, i) => (x.pos_plan_seq = i + 1));
      if (opts.soloEstado) continue; // para el modelo RL: sin reordenar (el agente decide)
      // búsqueda local por inserción: sacar un pedido y ponerlo más adelante o más atrás si baja el costo
      let seq = M.plan.slice(),
        mejor = costo(M, [...M.fijos, ...seq]),
        vueltas = 0,
        mejoro = true;
      while (mejoro && vueltas++ < 12) {
        mejoro = false;
        for (let i = 0; i < seq.length; i++)
          for (let j = 0; j < seq.length; j++) {
            if (i === j) continue;
            const s2 = seq.slice(),
              [x] = s2.splice(i, 1);
            s2.splice(j, 0, x);
            const c = costo(M, [...M.fijos, ...s2]);
            if (c < mejor - 1) {
              mejor = c;
              seq = s2;
              mejoro = true;
            }
          }
      }
      M.plan = seq;
    }

    // ── 4. capacidad libre y pedidos nuevos ─────────────────────────────────────────────────────────────────
    const finSeq = M => {
      const r = correr(M, [...M.fijos, ...M.plan]);
      return r.length ? r[r.length - 1].fin : tArranque[M.m.name];
    };
    const sinMaquina = [],
      candidatos = [];
    for (const pd of p.pedidos) {
      const k = ModeloSecuencia.ocKey(pd.oc),
        mat = String(pd.material ?? '').trim();
      if (!mat) continue;
      if (/CANCEL/i.test(String(pd.ajuste ?? '')) || /impreso/i.test(String(pd.tipo ?? ''))) continue;
      // lo que ya cubren las órdenes amarradas (OC, referencia, semielaborado o manual) no se vuelve a programar
      const cubierto = (VIN.porPedido[pd.uid] || []).reduce((s, v) => s + v.kg, 0);
      const kg = (Number(pd.cant_semi) || (Number(pd.cantidad) || 0) * 1.1) - cubierto;
      if (kg <= 1) continue;
      const se = String(pd.semi ?? p.info(mat).ref_se ?? '').trim() || null;
      const opc = Object.values(maqs)
        .map(M => ({M, v: velDe(M.m.name, mat, se)}))
        .filter(o => o.v);
      const x = item(
        {
          tipo: 'nuevo',
          oc: pd.oc,
          id: `${k}-${pd.posicion ?? 10}`,
          cliente: CENTROS_MP[String(pd.centro ?? '').trim()] || '',
          pt: mat,
          desc_pt: String(pd.texto ?? p.info(mat).desc ?? '').trim(),
          se,
          desc_se: String(pd.desc_semi ?? '').trim(),
          kg: Math.round(kg),
          entrega: Modelo.asDate(pd.entrega) || null,
          // falta de materia prima / bloqueado (columna de ajustes): la máscara del modelo RL no lo deja programar
          bloqueado: /falta|materia prima|sin mp|bloque/i.test(String(pd.ajuste ?? ''))
        },
        null
      );
      if (se) x.se = se;
      if (!opc.length) {
        sinMaquina.push(x);
        continue;
      }
      x.opc = opc;
      prio(x, null);
      candidatos.push(x);
    }
    candidatos.sort((a, b) => b.prioridad - a.prioridad || (+a.entrega || 9e15) - (+b.entrega || 9e15));
    if (opts.soloEstado)
      return ModeloRL.armarEstado({p, corteIso, t0D, finD, origin, maqs, candidatos, sinMaquina, tArranque, sim, completas, inicioMes});
    const noCaben = [];
    for (const x of candidatos) {
      let best = null;
      for (const {M, v} of x.opc) {
        const libre = dispEntre(M, finSeq(M), tFin);
        const y = {...x, vel: v, min: x.kg / v};
        if (libre < y.min) continue;
        for (let j = 0; j <= M.plan.length; j++) {
          const s2 = M.plan.slice();
          s2.splice(j, 0, y);
          const r = correr(M, [...M.fijos, ...s2]);
          if (r[r.length - 1].fin > tFin + 1e-6) continue;
          const c = costo(M, [...M.fijos, ...s2]) - costo(M, [...M.fijos, ...M.plan]);
          if (!best || c < best.c) best = {M, j, y, c};
        }
      }
      if (best) {
        best.M.plan.splice(best.j, 0, best.y);
        delete best.y.opc;
      } else {
        const libreMax = Math.max(...x.opc.map(({M}) => dispEntre(M, finSeq(M), tFin)));
        noCaben.push({...x, opc: undefined, maquina: x.opc.map(o => o.M.m.name).join(' o '), necesita_min: Math.round(Math.min(...x.opc.map(o => x.kg / o.v))), libre_min: Math.max(0, Math.round(libreMax))});
      }
    }

    // ── salida ──────────────────────────────────────────────────────────────────────────────────────────────
    const fmtH = m => `${(m / 60).toFixed(1).replace('.', ',')} h`;
    const salida = {
      origen: 'app',
      archivo: inicioMes ? 'Secuencia de inicio de mes' : 'Secuencia al corte',
      modo: inicioMes ? 'inicio' : 'corte',
      corte: Util.isoMin(t0D),
      corte_dia: corteIso,
      hasta: Util.isoMin(finD),
      hasta_fin_mes: +finD >= +finMes,
      horizonte_dias: Math.round(((+finD - +t0D) / DIA) * 10) / 10,
      generado: Util.isoMin(new Date(Date.now() - 5 * 36e5)),
      resumen: {completas: nCompletas, en_curso: 0, planeadas: 0, planeadas_fuera: 0, nuevas: 0, no_caben: noCaben.length, libre_min: 0},
      maquinas: {},
      completas,
      cambios,
      pendientes: noCaben.map(x => ({
        id: x.id,
        pt: x.pt,
        desc_pt: x.desc_pt,
        se: x.se,
        cliente: x.cliente,
        kg: x.kg,
        entrega: x.entrega ? Util.isoDate(x.entrega) : null,
        prioridad: Math.round(x.prioridad * 100) / 100,
        maquina: x.maquina,
        motivo: x.libre_min > 30 ? `necesita ${fmtH(x.necesita_min)} y solo quedan ${fmtH(x.libre_min)} libres` : 'sin capacidad libre en el horizonte'
      })),
      sin_maquina: sinMaquina.map(x => ({id: x.id, pt: x.pt, se: x.se, cliente: x.cliente}))
    };
    for (const M of Object.values(maqs)) {
      const seq = [...M.fijos, ...M.plan],
        r = correr(M, seq);
      // minutos disponibles del horizonte en la máquina (MOT)
      const disp = dispEntre(M, tArranque[M.m.name], tFin),
        usado = dispEntre(M, tArranque[M.m.name], Math.min(tFin, r.length ? r[r.length - 1].fin : 0));
      let pos = 0;
      const sec = r.map(({x, c, ini, fin}) => {
        const dentro = ini < tFin - 1e-6;
        if (x.tipo === 'en curso') salida.resumen.en_curso++;
        if (x.tipo === 'planeado') dentro && fin <= tFin + 1 ? salida.resumen.planeadas++ : salida.resumen.planeadas_fuera++;
        if (x.tipo === 'nuevo') salida.resumen.nuevas++;
        const atr = atraso(x, fin);
        pos++;
        const razon = [];
        if (x.tipo === 'en curso') razon.push(`en producción: ${Math.round(x.real)} de ${Math.round(x.kg_plan)} kg al corte`);
        if (x.tipo === 'planeado' && x.pos_plan_seq && x.pos_plan_seq !== pos) razon.push(x.pos_plan_seq > pos ? `sube del puesto ${x.pos_plan_seq} al ${pos}` : `baja del puesto ${x.pos_plan_seq} al ${pos}`);
        if (x.tipo === 'nuevo') razon.push('nuevo: cabe en la capacidad libre');
        if (x.entrega) razon.push(`entrega ${Util.fmtDM(x.entrega)}${x.holgura < -0.5 ? ', ya vencido' : `, holgura ${Math.round(x.holgura)} d`}`);
        if (c === 0 && pos > 1 && x.tipo !== 'paro') razon.push('mismo semielaborado que el anterior');
        if (!dentro || fin > tFin + 1) razon.push(salida.hasta_fin_mes ? 'no alcanza antes del fin de mes' : 'pasa al siguiente horizonte');
        if (x.sin_vel) razon.push('sin velocidad en DATOS');
        return {
          pos,
          tipo: x.tipo,
          pos_plan: x.tipo === 'planeado' || x.tipo === 'en curso' ? x.pos_plan_seq || null : null,
          dentro: dentro && fin <= tFin + 1,
          id: x.id,
          oc: x.oc,
          cliente: x.cliente,
          pt: x.pt,
          desc_pt: x.desc_pt,
          se: x.se,
          desc_se: x.desc_se,
          kg: Math.round(x.kg || 0),
          inicio: iso(fechaDe(ini)),
          fin: iso(fechaDe(fin)),
          entrega: x.entrega ? Util.isoDate(x.entrega) : null,
          cambio_min: Math.round(c),
          atraso_dias: Math.round(atr * 10) / 10,
          prioridad: x.tipo === 'paro' ? null : Math.round((x.prioridad || 0) * 100) / 100,
          riesgo: x.tipo === 'paro' ? null : Math.round((x.riesgo || 0) * 100) / 100,
          razon: razon.join('; ')
        };
      });
      salida.maquinas[M.m.name] = {
        capacidad_min: Math.round(disp),
        usado_min: Math.round(Math.min(usado, disp)),
        libre_min: Math.max(0, Math.round(disp - usado)),
        ocupacion: disp ? Math.round((Math.min(usado, disp) / disp) * 1000) / 1000 : 0,
        completas: completas[M.m.name].length,
        secuencia: sec
      };
      salida.resumen.libre_min += Math.max(0, Math.round(disp - usado));
      // qué cambió frente al plan
      for (const r of sec) {
        if (r.tipo === 'planeado' && r.pos_plan && r.pos_plan > r.pos)
          cambios.push({maquina: M.m.name, tipo: 'sube', txt: `${r.pt} (${r.id}) sube del puesto ${r.pos_plan} al ${r.pos}`, por: r.razon});
        if (r.tipo === 'nuevo') cambios.push({maquina: M.m.name, tipo: 'nuevo', txt: `${r.pt} (${r.id}) entra en el puesto ${r.pos}`, por: r.razon});
      }
      const fuera = sec.filter(r => r.tipo === 'planeado' && !r.dentro).length;
      if (fuera)
        cambios.push({maquina: M.m.name, tipo: 'tope', txt: `${fuera} pedido(s) planeado(s) no alcanzan ${salida.hasta_fin_mes ? 'antes del fin de mes' : 'en este horizonte'}`, por: 'lo planeado ya llena la capacidad: no entra nada nuevo'});
      else if (salida.pendientes.some(x => x.maquina.split(' o ').includes(M.m.name)))
        cambios.push({maquina: M.m.name, tipo: 'tope', txt: `Sin más capacidad: quedan ${fmtH(Math.max(0, disp - usado))} libres`, por: 'los pedidos que siguen no caben en ese tiempo'});
    }
    return salida;
  }

  /** Valida la propuesta del modelo (JSON) y la deja lista para mostrar. */
  static leerPropuesta(txt, nombre) {
    let d;
    try {
      d = JSON.parse(txt);
    } catch (e) {
      throw new Error('El archivo no es una propuesta del modelo (JSON inválido).');
    }
    if (!d || typeof d.maquinas !== 'object' || !d.corte)
      throw new Error('El archivo no es una propuesta del modelo (faltan «maquinas» y «corte»).');
    d.archivo = nombre;
    return d;
  }
}

/** Centro de SAP → cliente (igual que en el modelo). */
const CENTROS_MP = {CO12: 'RIONEGRO', CO50: 'RIONEGRO', CO60: 'CAUCA', CO61: 'CAUCA', EC10: 'ECUADOR'};

/** Lógica difusa: conjuntos (a, b, c) y reglas, iguales a los de modelo/modelo_mp.py. */
ModeloSecuencia.DIFUSA = {
  holgura: {vencido: [-60, -60, 0], critica: [-2, 2, 6], ajustada: [3, 8, 14], amplia: [10, 30, 90]},
  riesgo: {bajo: [0, 0, 0.4], medio: [0.2, 0.5, 0.8], alto: [0.6, 1, 1]},
  tamano: {pequeno: [0, 0, 3000], mediano: [1500, 5000, 9000], grande: [7000, 20000, 20000]},
  prioridad: {baja: [0, 0, 0.4], media: [0.25, 0.5, 0.75], alta: [0.6, 0.8, 0.95], urgente: [0.85, 1, 1]},
  // (holgura, riesgo, tamaño) → prioridad · null = cualquiera
  reglas: [
    [['vencido', null, null], 'urgente'],
    [['critica', 'alto', null], 'urgente'],
    [['critica', 'medio', null], 'alta'],
    [['critica', 'bajo', null], 'alta'],
    [['ajustada', 'alto', null], 'alta'],
    [['ajustada', 'medio', 'grande'], 'alta'],
    [['ajustada', 'medio', null], 'media'],
    [['ajustada', 'bajo', null], 'media'],
    [['amplia', 'alto', null], 'media'],
    [['amplia', 'medio', 'grande'], 'media'],
    [['amplia', null, 'pequeno'], 'baja'],
    [['amplia', 'bajo', null], 'baja']
  ]
};
