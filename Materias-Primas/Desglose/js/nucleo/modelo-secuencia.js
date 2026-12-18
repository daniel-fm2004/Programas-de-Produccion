/**
 * js/nucleo/modelo-secuencia.js
 *
 * Clase ModeloSecuencia: puente con el modelo modelo/modelo_mp.py (exporta el estado al corte y lee la propuesta).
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
