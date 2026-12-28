/**
 * js/nucleo/modelo-rl.js
 *
 * Clase ModeloRL: modelo híbrido de secuenciación (capa de memoria GRU + agente PPO + máscara de acciones)
 * dentro de la app. La política se entrena aparte con modelo/modelo_rl_mp.py sobre el simulador; aquí se:
 *   1. arma el ESTADO AL CORTE con lo cargado (GANTT, MOVIMIENTOS, DATOS, MOT, PEDIDOS CLIENTES): máquinas
 *      con sus minutos por día, órdenes en curso / planeadas / nuevas y la historia diaria de cada máquina;
 *   2. corre el MISMO simulador de eventos discretos del entrenamiento (cada vez que una máquina queda libre,
 *      el agente escoge su siguiente orden) con la máscara de acciones;
 *   3. lee la historia con la GRU (vector de contexto) y puntúa las candidatas con la red de la política;
 *      se toma la más probable (sin azar);
 *   4. devuelve la propuesta en el mismo formato de la propuesta de la app (pestaña Propuesta de secuencia).
 * Cualquier cambio a las reglas del simulador debe hacerse igual en modelo_rl_mp.py (clase Sim).
 */
'use strict';

class ModeloRL {
  // ══════════ 1. estado al corte ══════════
  /** Estado al corte en el formato del entrenamiento (JSON). corteIso = AAAA-MM-DD; dias = número o 'mes'. */
  static estado(p, corteIso, dias = 7) {
    return ModeloSecuencia.proponer(p, corteIso, dias, {soloEstado: true});
  }

  /** Se llama desde ModeloSecuencia.proponer con lo que ya calculó (planeado, prioridades, candidatos…). */
  static armarEstado(X) {
    const {p, corteIso, t0D, finD, origin, maqs, candidatos, tArranque, sim, completas, inicioMes} = X;
    const minDe = d => (+d - +origin) / 6e4;
    const t0m = minDe(t0D),
      k0 = Math.round(t0m / 1440),
      nd = Math.max(1, Math.ceil((+finD - +t0D) / 864e5 - 1e-9));
    const iso = d => (d ? Util.isoMin(d) : null);
    const maquinas = [],
      ordenes = [],
      ultimo = {};
    for (const M of Object.values(maqs)) {
      const m = M.m;
      // historia diaria (desde el inicio del programa hasta el corte) para la capa de memoria
      const planDia = {},
        realDia = {};
      for (const r of (sim[M.key] && sim[M.key].rows) || []) for (const [d, kg] of Object.entries(r.daily || {})) planDia[d] = (planDia[d] || 0) + kg;
      for (const o of m.active)
        for (const [d, v] of Object.entries(o.real || {})) {
          const di = Math.round((+new Date(d + 'T06:00:00Z') - +origin) / 864e5);
          realDia[di] = (realDia[di] || 0) + (+v || 0);
        }
      const ultDia = inicioMes ? -1 : k0 - 1; // último día con real (el corte)
      const planes = Object.values(planDia).filter(v => v > 1);
      const ref = planes.length ? planes.reduce((a, b) => a + b, 0) / planes.length : 1;
      const serie = [];
      let back = 0;
      for (let d = 0; d <= ultDia; d++) {
        const pk = planDia[d] || 0,
          rk = realDia[d] || 0;
        back += pk - rk;
        const att = pk > 1 ? Math.min(2, rk / pk) : rk > 1 ? 2 : 1;
        serie.push({x: [Modelo.availMin(m, origin, d) / 1440, pk / ref, rk / ref, att, Math.max(-2, Math.min(2, back / ref / 5))], y: null, _pk: pk});
      }
      for (let i = 0; i + 1 < serie.length; i++) if (serie[i + 1]._pk > 1) serie[i].y = serie[i + 1].x[3];
      serie.forEach(s => delete s._pk);
      const cap = Array.from({length: nd}, (_, i) => Modelo.availMin(m, origin, k0 + i));
      maquinas.push({
        nombre: m.name,
        cap_dia: cap,
        arranque: Math.max(0, tArranque[m.name] - t0m),
        hist: serie.slice(-ModeloRL.VENTANA).map(s => s.x),
        hist_real: serie.some(s => s.x[2] > 0),
        serie,
        completas: (completas[m.name] || []).length
      });
      // lo último que se hizo en la máquina (para el cambio de la primera orden)
      const ult = (completas[m.name] || []).slice(-1)[0];
      if (ult) {
        const se = String(p.info(ult.pt).ref_se ?? ult.pt);
        ultimo[m.name] = [se, ModeloSecuencia.gramaje(p.info(ult.pt).desc_se || p.info(ult.pt).desc)];
      }
      const base = [...M.fijos, ...M.plan];
      base.forEach((x, i) => {
        const tipo = x.tipo === 'en curso' ? 'curso' : x.tipo === 'paro' ? 'paro' : 'planeado';
        ordenes.push({
          id: x.tipo === 'paro' ? `PARO-${m.name}-${i + 1}` : `${x.id}·${m.name}·${i + 1}`,
          tipo,
          maq: m.name,
          maquinas: [m.name],
          vel: x.vel ? {[m.name]: x.vel} : {},
          kg: x.kg || 0,
          min: x.tipo === 'paro' ? x.min : undefined,
          se: x.se == null ? null : String(x.se),
          gram: x.gram ?? null,
          entrega: iso(x.entrega),
          holgura: x.holgura ?? 60,
          prioridad: x.prioridad ?? 0,
          riesgo: x.riesgo ?? 0,
          pos_plan: x.pos_plan || i + 1, // posición real en MOVIMIENTOS
          bloqueado: false,
          pt: x.pt,
          desc_pt: x.desc_pt,
          desc_se: x.desc_se,
          cliente: x.cliente,
          oc: x.oc ?? null,
          uid: x.uid || null,
          ref_id: x.id
        });
      });
    }
    for (const x of candidatos)
      ordenes.push({
        id: x.id,
        tipo: 'nuevo',
        maq: null,
        maquinas: x.opc.map(o => o.M.m.name),
        vel: Object.fromEntries(x.opc.map(o => [o.M.m.name, o.v])),
        kg: x.kg,
        se: x.se == null ? null : String(x.se),
        gram: x.gram ?? null,
        entrega: iso(x.entrega),
        holgura: x.holgura ?? 60,
        prioridad: x.prioridad ?? 0,
        riesgo: x.riesgo ?? 0,
        pos_plan: 0,
        bloqueado: !!x.bloqueado,
        pt: x.pt,
        desc_pt: x.desc_pt,
        desc_se: x.desc_se,
        cliente: x.cliente,
        oc: x.oc ?? null,
        ref_id: x.id
      });
    return {
      version: 1,
      corte: corteIso,
      modo: inicioMes ? 'inicio' : 'corte',
      t0: iso(t0D),
      hasta: iso(finD),
      hasta_fin_mes: +finD >= +p.monthEnd,
      cambio: {se: (p.cambio || Modelo.CAMBIO).se, gram: (p.cambio || Modelo.CAMBIO).gram},
      maquinas,
      ordenes,
      ultimo,
      sin_maquina: X.sinMaquina.map(x => ({id: x.id, pt: x.pt, se: x.se, cliente: x.cliente}))
    };
  }

  // ══════════ redes (solo hacia adelante) ══════════
  static mm(x, W) {
    const out = new Array(W[0].length).fill(0);
    for (let i = 0; i < x.length; i++) {
      const xi = x[i],
        Wi = W[i];
      if (xi) for (let j = 0; j < out.length; j++) out[j] += xi * Wi[j];
    }
    return out;
  }
  static sig(v) {
    return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, v))));
  }

  /** Capa de memoria: último h y cumplimiento previsto del día siguiente. */
  static gru(G, X) {
    const n = G.bz.length;
    let h = new Array(n).fill(0);
    if (!X || !X.length) return [h, 1];
    for (const x of X) {
      const a = ModeloRL.mm(x, G.Wz),
        b = ModeloRL.mm(h, G.Uz),
        c = ModeloRL.mm(x, G.Wr),
        d = ModeloRL.mm(h, G.Ur);
      const z = a.map((v, i) => ModeloRL.sig(v + b[i] + G.bz[i])),
        r = c.map((v, i) => ModeloRL.sig(v + d[i] + G.br[i]));
      const e = ModeloRL.mm(x, G.Wh),
        f = ModeloRL.mm(
          h.map((v, i) => v * r[i]),
          G.Uh
        );
      const hc = e.map((v, i) => Math.tanh(v + f[i] + G.bh[i]));
      h = h.map((v, i) => (1 - z[i]) * v + z[i] * hc[i]);
    }
    const y = h.reduce((s, v, i) => s + v * G.wo[i], 0) + G.bo[0];
    return [h, y];
  }

  /** Red densa tanh → salida lineal (1 número). */
  static densa(P, x) {
    let a = x;
    let i = 0;
    while (P['W' + i]) {
      const z = ModeloRL.mm(a, P['W' + i]).map((v, j) => v + P['b' + i][j]);
      a = P['W' + (i + 1)] ? z.map(Math.tanh) : z;
      i++;
    }
    return a[0];
  }

  // ══════════ 2. simulador (igual a la clase Sim de modelo_rl_mp.py) ══════════
  static crearSim(est, pol) {
    const S = {est, maqs: est.maquinas.map(m => m.nombre), cap: {}, ctx: {}, ritmo: {}, prevision: {}};
    const t0 = new Date(est.t0 + ':00Z');
    S.t0 = t0;
    S.tfin = (+new Date(est.hasta + ':00Z') - +t0) / 6e4;
    S.cambio = est.cambio || {se: 60, gram: 90};
    for (const m of est.maquinas) {
      S.cap[m.nombre] = m.cap_dia.slice();
      const [h, y] = pol ? ModeloRL.gru(pol.gru, m.hist) : [new Array(ModeloRL.GRU_H).fill(0), 1];
      S.ctx[m.nombre] = h;
      S.prevision[m.nombre] = m.hist_real ? Math.min(1.2, Math.max(0.6, y)) : 1;
      S.ritmo[m.nombre] = 1; // determinístico: velocidades de DATOS
    }
    S.ord = est.ordenes.map(o => ({...o, _ent: o.entrega ? (+new Date(o.entrega + ':00Z') - +t0) / 6e4 : null, _hecha: false}));
    S.t = Object.fromEntries(est.maquinas.map(m => [m.nombre, +m.arranque || 0]));
    S.ult = Object.fromEntries(S.maqs.map(q => [q, (est.ultimo || {})[q] || null]));
    S.abierta = Object.fromEntries(S.maqs.map(q => [q, true]));
    S.nPlan = Object.fromEntries(S.maqs.map(q => [q, 0]));
    S.planRes = Object.fromEntries(S.maqs.map(q => [q, S.ord.filter(o => ['curso', 'planeado'].includes(o.tipo) && o.maq === q).sort((a, b) => a.pos_plan - b.pos_plan)]));
    S.log = Object.fromEntries(S.maqs.map(q => [q, []]));
    S.costo = 0;
    return S;
  }
  static disp(S, q, d) {
    const c = S.cap[q];
    return d >= 0 && d < c.length ? c[d] : 0;
  }
  static correr(S, q, t, mins) {
    let ini = null,
      rem = mins,
      g = 0;
    while (rem > 1e-9 && g++ < 5000) {
      const d = Math.floor(t / 1440 + 1e-12);
      if (d >= S.cap[q].length) {
        t += rem;
        if (ini === null) ini = t - rem;
        rem = 0;
        break;
      }
      const finD = d * 1440 + ModeloRL.disp(S, q, d);
      if (t >= finD - 1e-9) {
        t = (d + 1) * 1440;
        continue;
      }
      if (ini === null) ini = t;
      const u = Math.min(rem, finD - t);
      t += u;
      rem -= u;
    }
    return [ini === null ? t : ini, t];
  }
  static libre(S, q, t) {
    let tot = 0;
    for (let d = Math.floor(t / 1440 + 1e-12); d * 1440 < S.tfin && d < S.cap[q].length; d++) {
      const a = Math.max(d * 1440, t),
        b = Math.min(S.tfin, d * 1440 + ModeloRL.disp(S, q, d));
      if (b > a) tot += b - a;
    }
    return tot;
  }
  static cambioMin(S, q, o) {
    if (o.tipo === 'paro') return 0;
    const u = S.ult[q];
    if (!u || u[0] === o.se) return 0;
    return u[1] != null && o.gram != null && u[1] !== o.gram ? +S.cambio.gram : +S.cambio.se;
  }
  /** Minutos que necesita lo planeado pendiente de q (sin `excluir`), en su orden y con sus cambios, desde `ult`. */
  static cargaPlan(S, q, ult, excluir) {
    let tot = 0,
      u = ult;
    const lst = S.ord.filter(o => !o._hecha && ['planeado', 'paro'].includes(o.tipo) && o.maq === q).sort((a, b) => a.pos_plan - b.pos_plan);
    for (const o of lst) {
      if (o === excluir) continue;
      if (o.tipo === 'planeado') {
        if (u && u[0] !== o.se) tot += u[1] != null && o.gram != null && u[1] !== o.gram ? +S.cambio.gram : +S.cambio.se;
        u = [o.se, o.gram];
      }
      tot += ModeloRL.dur(S, q, o) || 0;
    }
    return tot;
  }
  /** Cuántas planeadas pendientes de q (sin `excluir`) alcanzan en `libres` minutos, en su orden y con sus cambios. */
  static nCaben(S, q, ult, libres, excluir) {
    let n = 0,
      usado = 0,
      u = ult,
      salto = false;
    const lst = S.ord.filter(o => !o._hecha && ['planeado', 'paro'].includes(o.tipo) && o.maq === q).sort((a, b) => a.pos_plan - b.pos_plan);
    for (const o of lst) {
      if (o === excluir) continue;
      if (o.tipo === 'paro' && salto) break; // una planeada antes del paro no cabe: lo de después no se alcanza
      let c = 0;
      if (o.tipo === 'planeado' && u && u[0] !== o.se) c = u[1] != null && o.gram != null && u[1] !== o.gram ? +S.cambio.gram : +S.cambio.se;
      const d = ModeloRL.dur(S, q, o) || 0;
      if (usado + c + d <= libres + 1e-6) {
        usado += c + d;
        if (o.tipo === 'planeado') {
          n++;
          u = [o.se, o.gram];
        }
      } else if (o.tipo === 'paro') break;
      else salto = true;
    }
    return n;
  }
  static dur(S, q, o) {
    if (o.tipo === 'paro') return o.maq === q ? +o.min : null;
    const v = (o.vel || {})[q];
    return v ? o.kg / Math.max(v * S.ritmo[q], 0.05) : null;
  }
  static siguiente(S) {
    const ab = S.maqs.filter(q => S.abierta[q]);
    if (!ab.length) return null;
    return ab.reduce((b, q) => (S.t[q] < S.t[b] ? q : b), ab[0]);
  }
  /** 3. Capa de robustez: [{o | null (cerrar), ok, motivo}] */
  static candidatas(S, q) {
    const FIJO = ['curso', 'planeado', 'paro'];
    const pend = S.ord.filter(o => !o._hecha);
    const curso = pend.filter(o => o.tipo === 'curso' && o.maq === q);
    const libre = ModeloRL.libre(S, q, S.t[q]);
    // reserva para lo planeado: producción + un cambio de semielaborado por cada planeada (así los cambios que
    // metan los pedidos nuevos no sacan del horizonte a lo planeado)
    // cuántas planeadas alcanzan hoy en el horizonte: ninguna decisión puede bajar ese número
    const nHoy = ModeloRL.nCaben(S, q, S.ult[q], libre, null);
    // un paro de la secuencia separa tramos: lo que va después no puede pasar antes que él, y el paro solo
    // entra cuando se terminó lo planeado que iba antes
    const fijosQ = pend.filter(o => FIJO.includes(o.tipo) && o.maq === q && o.tipo !== 'curso');
    const paroSig = fijosQ.filter(o => o.tipo === 'paro').reduce((b, o) => (!b || o.pos_plan < b.pos_plan ? o : b), null);
    const out = [];
    let planValida = false;
    for (const o of pend) {
      let ok = true,
        motivo = '';
      if (curso.length && o !== curso[0]) (ok = false), (motivo = 'hay una orden en curso');
      if (paroSig && o.maq === q && o.tipo === 'planeado' && o.pos_plan > paroSig.pos_plan) (ok = false), (motivo = motivo || 'va después de un paro de la secuencia');
      if (o.tipo === 'paro' && o.maq === q && (o !== paroSig || fijosQ.some(x => x.tipo === 'planeado' && x.pos_plan < o.pos_plan))) (ok = false), (motivo = motivo || 'el paro va en su lugar de la secuencia');
      if (FIJO.includes(o.tipo) && o.maq !== q) (ok = false), (motivo = motivo || 'es de otra máquina');
      if (o.tipo === 'nuevo' && !(o.maquinas || []).includes(q)) (ok = false), (motivo = motivo || 'máquina no permitida en DATOS');
      if (o.bloqueado) (ok = false), (motivo = motivo || 'falta materia prima o está bloqueado');
      const d = ok ? ModeloRL.dur(S, q, o) : null;
      if (ok && d == null) (ok = false), (motivo = 'sin velocidad en DATOS');
      if (ok) {
        const c = ModeloRL.cambioMin(S, q, o);
        const [, fin] = ModeloRL.correr(S, q, S.t[q], c + d);
        if (fin > S.tfin + 1e-6) (ok = false), (motivo = 'no cabe en el horizonte');
        else if (o.tipo === 'nuevo' && ModeloRL.nCaben(S, q, [o.se, o.gram], libre - (c + d), null) < nHoy) (ok = false), (motivo = 'le quitaría capacidad a lo planeado');
        else if (o.tipo === 'planeado' && ModeloRL.nCaben(S, q, [o.se, o.gram], libre - (c + d), o) < nHoy - 1) (ok = false), (motivo = 'dejaría por fuera otra planeada que sí cabía');
      }
      if (ok && FIJO.includes(o.tipo)) planValida = true;
      out.push({o, ok, motivo});
    }
    out.push({o: null, ok: !planValida});
    return out;
  }
  static rasgos(S, q, cands) {
    const libre = Math.max(ModeloRL.libre(S, q, S.t[q]), 1),
      capQ = Math.max(ModeloRL.libre(S, q, 0), 1);
    const planPend = S.ord.filter(o => !o._hecha && ['planeado', 'paro'].includes(o.tipo) && o.maq === q);
    const fracPlan = planPend.length / Math.max(S.planRes[q].length, 1);
    const sig = planPend.length ? Math.min(...planPend.map(o => o.pos_plan)) : 0;
    const base = [...S.ctx[q], ...ModeloRL.MAQUINAS.map(m => (m === q ? 1 : 0))];
    const clip = (v, a, b) => Math.max(a, Math.min(b, v));
    return cands.map(({o}) => {
      const f = new Array(ModeloRL.N_CAND).fill(0);
      if (!o) f[0] = 1;
      else {
        const d = ModeloRL.dur(S, q, o) || 0,
          c = ModeloRL.cambioMin(S, q, o);
        const [, fin] = ModeloRL.correr(S, q, S.t[q], c + d);
        f[1] = o.tipo === 'curso' ? 1 : 0;
        f[2] = o.tipo === 'planeado' ? 1 : 0;
        f[3] = o.tipo === 'nuevo' ? 1 : 0;
        f[4] = ['planeado', 'paro'].includes(o.tipo) ? (o.pos_plan - sig) / 10 : 0;
        if (o.tipo !== 'paro') {
          f[5] = clip(o.holgura / 30, -2, 3);
          f[6] = o.prioridad;
          f[7] = o.riesgo;
          f[8] = o.kg / 10000;
          f[9] = Math.min(1.5, (c + d) / libre);
          f[10] = c / 90;
          f[11] = S.ult[q] && S.ult[q][0] === o.se ? 1 : 0;
          const atr = o._ent != null ? Math.max(0, (fin - o._ent) / 1440) : 0;
          f[12] = Math.min(3, atr / 7);
          f[13] = (o.maquinas || [q]).length / 4;
          f[14] = clip(o._ent != null ? (o._ent - fin) / 1440 / 7 : 3, -3, 3);
        }
      }
      f[15] = 1 - libre / capQ;
      f[16] = fracPlan;
      for (let i = 0; i < base.length; i++) f[17 + i] = base[i];
      return f;
    });
  }
  static paso(S, q, o) {
    if (!o) {
      S.abierta[q] = false;
      return;
    }
    const c = ModeloRL.cambioMin(S, q, o),
      d = ModeloRL.dur(S, q, o);
    const [iniC, finC] = c ? ModeloRL.correr(S, q, S.t[q], c) : [S.t[q], S.t[q]];
    const [ini, fin] = ModeloRL.correr(S, q, finC, d);
    S.t[q] = fin;
    if (o.tipo !== 'paro') S.ult[q] = [o.se, o.gram];
    o._hecha = true;
    let k = 0,
      atr = 0;
    if (o.tipo !== 'paro') {
      const p = o.prioridad;
      atr = o._ent != null ? Math.max(0, (fin - o._ent) / 1440) : 0;
      k = 100 * (1 + 9 * p) * atr + c + (p * fin) / 1440;
      if (o.tipo === 'planeado') {
        S.nPlan[q]++;
        const rango = S.planRes[q].filter(x => x.tipo === 'planeado').findIndex(x => x.id === o.id) + 1;
        k += 60 * Math.abs(S.nPlan[q] - rango);
      }
    }
    S.costo += k;
    S.log[q].push({o, c, ini, fin, iniC, atr});
  }

  // ══════════ 3-4. propuesta ══════════
  /** Castigo por lo que quedó por fuera (igual que Sim.costo_final de modelo_rl_mp.py). */
  static castigoFinal(S) {
    let k = 0;
    const sig = S.tfin + 3 * 1440;
    for (const o of S.ord) {
      if (o._hecha || o.tipo === 'paro') continue;
      const p = o.prioridad,
        atrSig = o._ent != null ? Math.max(0, (sig - o._ent) / 1440) : 0;
      k += 100 * (1 + 9 * p) * (atrSig + 1) + 2000 * p;
      if (['curso', 'planeado'].includes(o.tipo)) {
        const d = ModeloRL.dur(S, o.maq, o);
        if (d != null && d <= ModeloRL.libre(S, o.maq, 0)) k += 3000;
      }
    }
    return k;
  }

  /**
   * Propuesta con la política entrenada (pol = null: regla base). Con política, también se simula la regla base
   * y se entrega la de menor costo (la política nunca deja una propuesta peor que la regla).
   */
  static proponer(p, corteIso, dias, pol) {
    const est = ModeloRL.estado(p, corteIso, dias);
    const A = ModeloRL.correrSim(est, pol);
    if (!pol) return ModeloRL.salida(p, est, A.S, null);
    const B = ModeloRL.correrSim(est, null);
    const gana = A.total <= B.total ? A : B;
    const out = ModeloRL.salida(p, est, gana.S, gana === A ? pol : null);
    out.comparacion = {politica: Math.round(A.total), regla_base: Math.round(B.total), gana: gana === A ? 'politica' : 'regla_base', diferencia_pct: B.total ? Math.round((1000 * (B.total - A.total)) / B.total) / 10 : 0};
    if (gana === B) out.archivo = `Regla base (la política daba ${Math.abs(out.comparacion.diferencia_pct).toLocaleString('es-CO')} % más costo en este corte)`;
    else out.archivo += ` · ${out.comparacion.diferencia_pct.toLocaleString('es-CO')} % menos costo que la regla base`;
    return out;
  }

  /** Corre el simulador completo con la política (o la regla base). Devuelve {S, total}. */
  static correrSim(est, pol) {
    const S = ModeloRL.crearSim(est, pol);
    let guard = 0;
    const decisiones = [];
    while (guard++ < 3000) {
      const q = ModeloRL.siguiente(S);
      if (q == null) break;
      const cands = ModeloRL.candidatas(S, q);
      if (!cands.some(c => c.ok)) {
        S.abierta[q] = false;
        continue;
      }
      let a,
        prob = null;
      if (pol) {
        const F = ModeloRL.rasgos(S, q, cands);
        const lg = F.map((f, i) => (cands[i].ok ? ModeloRL.densa(pol.politica, f) : -Infinity)); // máscara: −∞
        const mx = Math.max(...lg);
        const e = lg.map(v => (v === -Infinity ? 0 : Math.exp(v - mx)));
        const z = e.reduce((s, v) => s + v, 0);
        const pr = e.map(v => v / z);
        a = pr.indexOf(Math.max(...pr));
        prob = pr[a];
      } else {
        const idx = cands.map((c, i) => i).filter(i => cands[i].ok);
        const clave = i => {
          const o = cands[i].o;
          if (!o) return [3, 0, 0];
          if (o.tipo !== 'nuevo') return [o.tipo === 'curso' ? 0 : 1, o.pos_plan, 0];
          // regla base (igual que en modelo_rl_mp.py): prioridad ponderada / tiempo de máquina (WSPT)
          const t = ModeloRL.cambioMin(S, q, o) + (ModeloRL.dur(S, q, o) || 1e9);
          return [2, -(1 + 9 * o.prioridad) / Math.max(t, 1), o._ent ?? 9e9];
        };
        const cmp = (i, j) => {
          const x = clave(i),
            y = clave(j);
          return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
        };
        a = idx.slice().sort(cmp)[0];
      }
      const o = cands[a].o;
      if (o) decisiones.push({q, id: o.id, prob, validas: cands.filter(c => c.ok).length});
      if (o) o._prob = prob;
      if (o) o._validas = cands.filter(c => c.ok).length;
      ModeloRL.paso(S, q, o);
    }
    return {S, total: S.costo + ModeloRL.castigoFinal(S)};
  }

  /** Convierte el resultado del simulador al formato de la propuesta que muestra la app. */
  static salida(p, est, S, pol) {
    const fecha = m => Util.addMin(S.t0, m);
    const iso = d => (d ? Util.isoMin(d) : null);
    const fmtH = m => `${(m / 60).toFixed(1).replace('.', ',')} h`;
    const TIPO = {curso: 'en curso', planeado: 'planeado', nuevo: 'nuevo', paro: 'paro'};
    const out = {
      origen: 'app',
      modelo: pol ? 'rl' : 'base',
      archivo: pol ? `Red + RL (política del ${String(pol.generado || '').slice(0, 10)})` : 'Regla base del simulador',
      modo: est.modo,
      corte: est.t0,
      corte_dia: est.corte,
      hasta: est.hasta,
      hasta_fin_mes: est.hasta_fin_mes,
      horizonte_dias: Math.round((S.tfin / 1440) * 10) / 10,
      generado: Util.isoMin(new Date(Date.now() - 5 * 36e5)),
      resumen: {completas: est.maquinas.reduce((s, m) => s + (m.completas || 0), 0), en_curso: 0, planeadas: 0, planeadas_fuera: 0, nuevas: 0, no_caben: 0, libre_min: 0},
      maquinas: {},
      cambios: [],
      pendientes: [],
      sin_maquina: est.sin_maquina || [],
      memoria: Object.fromEntries(S.maqs.map(q => [q, Math.round(S.prevision[q] * 100) / 100])),
      costo: Math.round(S.costo)
    };
    for (const q of S.maqs) {
      const capTot = ModeloRL.libre(S, q, 0);
      const fila = (x, pos, dentro) => {
        const o = x.o;
        const razon = [];
        if (o.tipo === 'curso') razon.push('en producción al corte: va primero');
        if (o.tipo === 'planeado' && pos !== o.pos_plan) razon.push(o.pos_plan > pos ? `sube del puesto ${o.pos_plan} al ${pos}` : `baja del puesto ${o.pos_plan} al ${pos}`);
        if (o.tipo === 'nuevo') razon.push('nuevo: cabe en la capacidad libre sin quitarle a lo planeado');
        if (o.entrega) razon.push(`entrega ${Util.fmtDM(new Date(o.entrega + ':00Z'))}${o.holgura < -0.5 ? ', ya vencido' : `, holgura ${Math.round(o.holgura)} d`}`);
        if (x.c === 0 && pos > 1 && o.tipo !== 'paro') razon.push('mismo semielaborado que el anterior');
        if (x._prob != null && o.tipo !== 'curso' && x._validas > 1) razon.push(`la política la escogió entre ${x._validas} opciones (${Math.round(x._prob * 100)} %)`);
        if (!dentro) razon.push(est.hasta_fin_mes ? 'no alcanza antes del fin de mes' : 'pasa al siguiente horizonte');
        return {
          pos,
          tipo: TIPO[o.tipo],
          pos_plan: o.tipo === 'nuevo' ? null : o.pos_plan,
          dentro,
          id: o.ref_id || o.id,
          oc: o.oc,
          cliente: o.cliente,
          pt: o.pt,
          desc_pt: o.desc_pt,
          se: o.se,
          desc_se: o.desc_se,
          kg: Math.round(o.kg || 0),
          inicio: x.ini == null ? null : iso(fecha(x.ini)),
          fin: x.fin == null ? null : iso(fecha(x.fin)),
          entrega: o.entrega ? o.entrega.slice(0, 10) : null,
          cambio_min: Math.round(x.c || 0),
          atraso_dias: Math.round((x.atr || 0) * 10) / 10,
          prioridad: o.tipo === 'paro' ? null : Math.round(o.prioridad * 100) / 100,
          riesgo: o.tipo === 'paro' ? null : Math.round(o.riesgo * 100) / 100,
          razon: razon.join('; ')
        };
      };
      const sec = S.log[q].map((x, i) => fila({...x, _prob: x.o._prob, _validas: x.o._validas}, i + 1, true));
      // lo planeado que no alcanzó queda después, como en la propuesta de la app
      const fuera = S.ord.filter(o => !o._hecha && o.maq === q && o.tipo !== 'nuevo' && o.tipo !== 'paro').sort((a, b) => a.pos_plan - b.pos_plan);
      fuera.forEach((o, i) => sec.push(fila({o, c: 0, ini: null, fin: null, atr: 0}, sec.length + 1, false)));
      const usado = capTot - ModeloRL.libre(S, q, S.t[q]);
      for (const r of sec) {
        if (r.tipo === 'en curso') out.resumen.en_curso++;
        if (r.tipo === 'planeado') r.dentro ? out.resumen.planeadas++ : out.resumen.planeadas_fuera++;
        if (r.tipo === 'nuevo') out.resumen.nuevas++;
        if (r.tipo === 'planeado' && r.dentro && r.pos_plan && r.pos_plan > r.pos)
          out.cambios.push({maquina: q, tipo: 'sube', txt: `${r.pt} (${r.id}) sube del puesto ${r.pos_plan} al ${r.pos}`, por: r.razon});
        if (r.tipo === 'nuevo') out.cambios.push({maquina: q, tipo: 'nuevo', txt: `${r.pt} (${r.id}) entra en el puesto ${r.pos}`, por: r.razon});
      }
      if (fuera.length) out.cambios.push({maquina: q, tipo: 'tope', txt: `${fuera.length} pedido(s) planeado(s) no alcanzan ${est.hasta_fin_mes ? 'antes del fin de mes' : 'en este horizonte'}`, por: 'lo planeado ya llena la capacidad: no entra nada nuevo'});
      out.maquinas[q] = {
        capacidad_min: Math.round(capTot),
        usado_min: Math.round(usado),
        libre_min: Math.max(0, Math.round(capTot - usado)),
        ocupacion: capTot ? Math.round((usado / capTot) * 1000) / 1000 : 0,
        completas: (est.maquinas.find(m => m.nombre === q) || {}).completas || 0,
        prevision: Math.round(S.prevision[q] * 100) / 100,
        secuencia: sec
      };
      out.resumen.libre_min += Math.max(0, Math.round(capTot - usado));
    }
    // pedidos nuevos que no entraron, con el motivo que dio la máscara al final
    for (const o of S.ord.filter(o => !o._hecha && o.tipo === 'nuevo').sort((a, b) => b.prioridad - a.prioridad)) {
      const qs = o.maquinas || [];
      let motivo = o.bloqueado ? 'falta materia prima o está bloqueado' : 'sin capacidad libre en el horizonte';
      if (!o.bloqueado) {
        // ¿la capacidad que queda está reservada para lo planeado que todavía falta?
        const planFalta = q => S.ord.some(x => !x._hecha && x.maq === q && ['planeado', 'paro', 'curso'].includes(x.tipo));
        const libres = qs.filter(q => !planFalta(q));
        if (!libres.length && qs.length) motivo = `lo planeado que todavía falta en ${qs.join(' y ')} ocupa toda la capacidad del horizonte`;
        else {
          const libreMax = Math.max(0, ...libres.map(q => ModeloRL.libre(S, q, S.t[q])));
          const nec = Math.min(...libres.map(q => ModeloRL.dur(S, q, o) || Infinity));
          if (libreMax > 30 && isFinite(nec)) motivo = `necesita ${fmtH(nec)} y solo quedan ${fmtH(libreMax)} libres`;
        }
      }
      out.pendientes.push({id: o.ref_id || o.id, pt: o.pt, desc_pt: o.desc_pt, se: o.se, cliente: o.cliente, kg: Math.round(o.kg), entrega: o.entrega ? o.entrega.slice(0, 10) : null, prioridad: Math.round(o.prioridad * 100) / 100, maquina: qs.join(' o '), motivo});
    }
    out.resumen.no_caben = out.pendientes.length;
    for (const q of S.maqs)
      if (!out.cambios.some(c => c.maquina === q && c.tipo === 'tope') && out.pendientes.some(x => x.maquina.split(' o ').includes(q)))
        out.cambios.push({maquina: q, tipo: 'tope', txt: `Sin más capacidad: quedan ${fmtH(out.maquinas[q].libre_min)} libres`, por: 'los pedidos que siguen no caben en ese tiempo'});
    return out;
  }

  // ══════════ política guardada (navegador) ══════════
  static KEY = 'mp-politica-rl';
  static cargada() {
    try {
      const t = localStorage.getItem(ModeloRL.KEY);
      return t ? JSON.parse(t) : null;
    } catch (e) {
      return null;
    }
  }
  static guardar(pol) {
    if (!pol || !pol.gru || !pol.politica) throw new Error('El archivo no es una política del modelo (falta gru o politica).');
    if (pol.rasgos !== ModeloRL.N_CAND) throw new Error(`La política tiene ${pol.rasgos} rasgos y la app espera ${ModeloRL.N_CAND}: vuelva a entrenarla con esta versión de modelo_rl_mp.py.`);
    try {
      localStorage.setItem(ModeloRL.KEY, JSON.stringify(pol));
    } catch (e) {
      /* sin almacenamiento: queda solo en esta sesión */
    }
    ModeloRL._pol = pol;
    return pol;
  }
  static politica() {
    return ModeloRL._pol || (ModeloRL._pol = ModeloRL.cargada());
  }
  static olvidar() {
    try {
      localStorage.removeItem(ModeloRL.KEY);
    } catch (e) {
      /* nada */
    }
    ModeloRL._pol = null;
  }
}
ModeloRL.VENTANA = 14;
ModeloRL.GRU_H = 8;
ModeloRL.MAQUINAS = ['CAST LINE 1', 'CAST LINE 2', 'PERFORADORA', 'INYECTORA 2'];
ModeloRL.N_CAND = 17 + ModeloRL.GRU_H + ModeloRL.MAQUINAS.length;
