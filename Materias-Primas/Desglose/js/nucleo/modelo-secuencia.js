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
   * Propuesta de secuencia con los datos cargados.
   * @param {Plan} p plan abierto
   * @param {string} corteIso fecha de corte (AAAA-MM-DD): lo producido hasta ese día ya se descuenta
   * @param {number} dias horizonte en días (la propuesta arranca el día siguiente al corte a las 06:00)
   */
  static proponer(p, corteIso, dias = 7) {
    const E = ModeloSecuencia.estadoCorte(p, corteIso, dias);
    const t0 = Util.addDays(new Date(corteIso + 'T06:00:00'), 1);
    const maquinas = Object.values(p.machines).map(m => m.name);
    // minutos disponibles de cada máquina, día por día, desde el día siguiente al corte (MOT ya sin paros)
    const diasCap = {};
    for (const m of Object.values(p.machines)) {
      const porDia = new Map(m.calendar.map(c => [Util.isoDate(new Date(c[0])), Math.max(0, c[1])]));
      diasCap[m.name] = Array.from({length: dias}, (_, i) => {
        const k = Util.isoDate(Util.addDays(t0, i));
        return porDia.has(k) ? porDia.get(k) : 1440;
      });
    }
    const capTot = Object.fromEntries(Object.entries(diasCap).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0)]));
    // minuto de trabajo acumulado → fecha y hora (salta lo que no está disponible de cada día)
    const fecha = (maq, min) => {
      let acc = 0;
      const v = diasCap[maq];
      for (let i = 0; i < v.length; i++) {
        if (min <= acc + v[i]) return new Date(Util.addDays(t0, i).getTime() + (min - acc) * 6e4);
        acc += v[i];
      }
      return new Date(Util.addDays(t0, v.length).getTime());
    };
    // máquinas y velocidad (kg/min) por referencia, de DATOS
    const vel = {};
    for (const [k, [vn, vr]] of p.speeds) {
      const i = k.indexOf('|');
      (vel[k.slice(i + 1)] = vel[k.slice(i + 1)] || {})[k.slice(0, i)] = +(vr || vn) || 0;
    }
    const velMedia = {};
    for (const q of maquinas) {
      const xs = Object.values(vel)
        .map(x => x[q])
        .filter(x => x > 0);
      velMedia[q] = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 5;
    }
    const opciones = pd => {
      const s = {...(vel[pd.se] || {}), ...(vel[pd.pt] || {})};
      const ms = Object.keys(s).filter(q => maquinas.includes(q));
      return ms.length ? ms : pd.maquinas_programa.length ? pd.maquinas_programa : [];
    };
    const v = (tk, q) => (vel[tk.pt] && vel[tk.pt][q]) || (vel[tk.se] && vel[tk.se][q]) || velMedia[q] || 5;
    // 1. tareas
    const sinMaquina = [];
    let tareas = [];
    for (const pd of E.pedidos) {
      if (pd.cancelado || !pd.se) continue;
      const pend = (pd.kg || 0) - (pd.kg_producido || 0);
      if (pend <= 1) continue;
      const ms = opciones(pd);
      if (!ms.length) {
        sinMaquina.push(pd);
        continue;
      }
      const ent = pd.fecha_entrega ? new Date(pd.fecha_entrega + 'T06:00:00') : null;
      const hol = ent ? (ent - t0) / 864e5 : 60;
      tareas.push({...pd, kg_pend: pend, entrega: ent, holgura: hol, maquinas: ms, gram: ModeloSecuencia.gramaje(pd.desc_se)});
    }
    // 2. riesgo: carga que entrega antes o igual / minutos disponibles hasta la entrega en sus máquinas
    for (const tk of tareas) {
      const dur = q => tk.kg_pend / v(tk, q);
      const carga = tareas
        .filter(x => x.maquinas.some(q => tk.maquinas.includes(q)) && (!x.entrega || !tk.entrega || x.entrega <= tk.entrega))
        .reduce((a, x) => a + Math.min(...x.maquinas.filter(q => tk.maquinas.includes(q)).map(q => x.kg_pend / v(x, q))) / Math.max(1, x.maquinas.length), 0);
      const hastaEnt = Math.max(1, Math.min(tk.holgura, dias)) / dias;
      const disp = tk.maquinas.reduce((a, q) => a + capTot[q] * hastaEnt, 0) || 1;
      tk.riesgo = tk.holgura < 0 ? 1 : Math.max(0, Math.min(1, ((carga + Math.min(...tk.maquinas.map(dur))) / disp - 0.5) / 0.7));
      tk.prioridad = ModeloSecuencia.prioridad(tk.holgura, tk.riesgo, tk.kg_pend);
    }
    // 3. genético
    const n = tareas.length,
      rnd = ModeloSecuencia.azar(7),
      cambio = (a, b) => (!a || a.se === b.se ? 0 : a.gram !== b.gram ? 90 : 60);
    const evaluar = ([orden, mq], plan) => {
      const tLibre = {},
        ult = {};
      let costo = 0;
      for (const i of orden) {
        const tk = tareas[i],
          q = mq[i];
        const c = cambio(ult[q], tk);
        const ini = (tLibre[q] || 0) + c,
          fin = ini + tk.kg_pend / v(tk, q);
        if (fin > capTot[q]) {
          const atrSig = tk.entrega ? Math.max(0, (Util.addDays(t0, dias + 3) - tk.entrega) / 864e5) : 0;
          costo += (atrSig + 1) * (1 + 9 * tk.prioridad) * 100 + 2000 * tk.prioridad;
          if (plan) (plan.pend = plan.pend || []).push({i, q});
          continue;
        }
        tLibre[q] = fin;
        ult[q] = tk;
        const finD = fecha(q, fin);
        const atr = tk.entrega ? Math.max(0, (finD - tk.entrega) / 864e5) : 0;
        costo += atr * (1 + 9 * tk.prioridad) * 100 + c + (fin / 1440) * tk.prioridad;
        if (plan) (plan[q] = plan[q] || []).push({i, ini, fin, c});
      }
      return costo;
    };
    let mejor = null;
    if (n) {
      const azarInd = () => {
        const o = [...Array(n).keys()];
        for (let i = n - 1; i > 0; i--) {
          const j = Math.floor(rnd() * (i + 1));
          [o[i], o[j]] = [o[j], o[i]];
        }
        return [o, tareas.map(tk => tk.maquinas[Math.floor(rnd() * tk.maquinas.length)])];
      };
      const edd = () => {
        const o = [...Array(n).keys()].sort((a, b) => (tareas[a].entrega || 9e15) - (tareas[b].entrega || 9e15) || tareas[b].prioridad - tareas[a].prioridad);
        const carga = {},
          mq = Array(n);
        for (const i of o) {
          const tk = tareas[i];
          const q = tk.maquinas.reduce((b, x) => ((carga[x] || 0) < (carga[b] || 0) ? x : b), tk.maquinas[0]);
          mq[i] = q;
          carga[q] = (carga[q] || 0) + tk.kg_pend / v(tk, q);
        }
        return [o, mq];
      };
      const POB = 60,
        GEN = n > 150 ? 150 : 250;
      let pob = [edd(), ...Array.from({length: POB - 1}, azarInd)];
      let pts = pob.map(x => evaluar(x));
      for (let g = 0; g < GEN; g++) {
        const idx = [...pob.keys()].sort((a, b) => pts[a] - pts[b]);
        const nueva = idx.slice(0, 4).map(i => pob[i]);
        const torneo = () => {
          let b = Math.floor(rnd() * pob.length);
          for (let k = 0; k < 2; k++) {
            const c = Math.floor(rnd() * pob.length);
            if (pts[c] < pts[b]) b = c;
          }
          return pob[b];
        };
        while (nueva.length < POB) {
          const pa = torneo(),
            pb = torneo();
          // cruce de orden (OX)
          let x1 = Math.floor(rnd() * (n + 1)),
            x2 = Math.floor(rnd() * (n + 1));
          if (x1 > x2) [x1, x2] = [x2, x1];
          const tramo = pa[0].slice(x1, x2),
            en = new Set(tramo);
          const resto = pb[0].filter(i => !en.has(i));
          const o = [...resto.slice(0, x1), ...tramo, ...resto.slice(x1)];
          const mq = pa[1].map((q, i) => (rnd() < 0.5 ? q : pb[1][i]));
          if (rnd() < 0.25 && n > 1) {
            const a = Math.floor(rnd() * n),
              b = Math.floor(rnd() * n);
            [o[a], o[b]] = [o[b], o[a]];
          }
          if (rnd() < 0.25) {
            const i = Math.floor(rnd() * n);
            mq[i] = tareas[i].maquinas[Math.floor(rnd() * tareas[i].maquinas.length)];
          }
          nueva.push([o, mq]);
        }
        pob = nueva;
        pts = pob.map(x => evaluar(x));
      }
      const bi = [...pob.keys()].sort((a, b) => pts[a] - pts[b])[0];
      mejor = [pob[bi][0].slice(), pob[bi][1].slice()];
      // búsqueda local: intercambiar pedidos vecinos mientras baje el costo
      let costo = pts[bi],
        mejoro = true,
        vueltas = 0;
      while (mejoro && vueltas++ < 20) {
        mejoro = false;
        for (let k = 0; k < n - 1; k++) {
          const o = mejor[0];
          [o[k], o[k + 1]] = [o[k + 1], o[k]];
          const c = evaluar(mejor);
          if (c < costo - 1e-9) {
            costo = c;
            mejoro = true;
          } else [o[k], o[k + 1]] = [o[k + 1], o[k]];
        }
      }
    }
    // 4. salida (mismo formato que propuesta_mp.json del modelo en Python)
    const plan = {};
    if (mejor) evaluar(mejor, plan);
    const iso = d => (d ? Util.isoMin(d) : null);
    const razon = (tk, q, c, atr, primero) => {
      const r = [];
      if (tk.entrega) r.push(`entrega ${Util.fmtDM(tk.entrega)}, holgura ${Math.round(tk.holgura)} días`);
      if (atr > 0) r.push(`termina ${atr.toFixed(1).replace('.', ',')} días tarde`);
      if (c === 0 && !primero) r.push('mismo semielaborado que el anterior (sin cambio)');
      if (tk.maquinas.length === 1) r.push(`solo puede ir en ${q}`);
      r.push(`prioridad ${tk.prioridad.toFixed(2).replace('.', ',')}, riesgo ${Math.round(tk.riesgo * 100)} %`);
      return r.join('; ');
    };
    const salida = {
      origen: 'app',
      archivo: 'Generada en la app',
      corte: Util.isoMin(t0),
      horizonte_dias: dias,
      generado: Util.isoMin(new Date()),
      maquinas: {},
      pendientes: [],
      sin_maquina: sinMaquina.map(x => ({id: x.id, pt: x.pt, se: x.se, cliente: x.cliente}))
    };
    for (const q of maquinas) {
      const lista = plan[q] || [];
      salida.maquinas[q] = {
        capacidad_min: Math.round(capTot[q]),
        usado_min: Math.round(lista.length ? lista[lista.length - 1].fin : 0),
        ocupacion: Math.round(((lista.length ? lista[lista.length - 1].fin : 0) / Math.max(1, capTot[q])) * 1000) / 1000,
        secuencia: lista.map((x, k) => {
          const tk = tareas[x.i],
            fin = fecha(q, x.fin),
            atr = tk.entrega ? Math.max(0, (fin - tk.entrega) / 864e5) : 0;
          return {
            pos: k + 1,
            id: tk.id,
            cliente: tk.cliente,
            pt: tk.pt,
            desc_pt: tk.desc_pt,
            se: tk.se,
            desc_se: tk.desc_se,
            kg: Math.round(tk.kg_pend),
            inicio: iso(fecha(q, x.ini)),
            fin: iso(fin),
            entrega: tk.entrega ? Util.isoDate(tk.entrega) : null,
            cambio_min: Math.round(x.c),
            atraso_dias: Math.round(atr * 10) / 10,
            prioridad: Math.round(tk.prioridad * 100) / 100,
            riesgo: Math.round(tk.riesgo * 100) / 100,
            razon: razon(tk, q, x.c, atr, k === 0)
          };
        })
      };
    }
    for (const x of plan.pend || []) {
      const tk = tareas[x.i];
      salida.pendientes.push({
        id: tk.id,
        pt: tk.pt,
        se: tk.se,
        cliente: tk.cliente,
        kg: Math.round(tk.kg_pend),
        entrega: tk.entrega ? Util.isoDate(tk.entrega) : null,
        prioridad: Math.round(tk.prioridad * 100) / 100,
        maquina: x.q
      });
    }
    salida.pendientes.sort((a, b) => b.prioridad - a.prioridad);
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
