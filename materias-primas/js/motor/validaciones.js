/**
 * @modulo motor/validaciones.js
 *
 * Validaciones del programa antes de exportar.
 *
 * Define: keyOC, validate
 * Usa:    interfaz/popover-programar.js, interfaz/utilidades.js, motor/constantes-del-modelo.js,
 *         motor/fechas-y-utilidades.js, motor/zp11n2-y-vinculo-sap.js
 */
'use strict';

/** OC normalizada (antes de "/"). */
const keyOC = v => (v === null || v === undefined || v === '' ? null : String(v).trim().split('/')[0]);

/**
 * Revisa el programa y devuelve alertas (error, aviso, info), por ejemplo: más órdenes que filas en el bloque
 * de MOVIMIENTOS, paro inicial que el Excel no aplica o paro negativo, minutos digitados a mano en SECUENCIA,
 * órdenes sin velocidad o sin cantidad, órdenes que terminan después de la entrega o fuera del mes, y
 * diferencias con la ZP11N2 (OP de otro semielaborado, kg asignados de más o sin repartir).
 */
function validate(p, sim) {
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
        msg: `Paro negativo de ${m.paro_dias} días: todas las órdenes se adelantan ${fmtN(-m.paro_dias * 24, 1)} h (la secuencia arranca antes del inicio del mes). El Excel no admite paros negativos (con tiempo ≤ 0 la hoja SECUENCIA deja sin fecha el resto de la secuencia): al exportar se escribe un paro mínimo y en el Excel las fechas saldrán ${fmtN(-m.paro_dias * 24, 1)} h más tarde.`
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
          msg: `${fmtDM(f)}: ${mins} min disponibles digitados a mano en la hoja oculta SECUENCIA (${ov}); no salen del calendario de MOVIMIENTOS.`
        });
    m.active.forEach((o, i) => {
      const r = rows[i],
        tag = `Orden ${o.ref} (${fmtKg(o.kg)} kg)`,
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
        if (lastReal && lastReal > isoDate(o.fecha_entrega))
          issues.push({
            nivel: 'error',
            maq: m.name,
            uid: o.uid,
            msg: `${tag}${oc}: ya producida, pero se terminó el ${fmtDM(new Date(lastReal + 'T00:00Z'))} (real) y la entrega era el ${fmtDM(o.fecha_entrega)} → ${Math.round((new Date(lastReal + 'T00:00Z') - o.fecha_entrega) / DAY)} días tarde.`
          });
      } else if (o.fecha_entrega && r.fin > addDays(o.fecha_entrega, 1))
        issues.push({
          nivel: 'error',
          maq: m.name,
          uid: o.uid,
          msg: `${tag}${oc}: según la secuencia termina ${fmtDMHM(r.fin)} y la entrega es el ${fmtDM(o.fecha_entrega)} → ${((r.fin - o.fecha_entrega) / DAY).toFixed(1)} días tarde.`
        });
      else if (o.fecha_entrega && r.fin > o.fecha_entrega)
        issues.push({
          nivel: 'aviso',
          maq: m.name,
          uid: o.uid,
          msg: `${tag}${oc}: termina el mismo día de la entrega (${fmtDMHM(r.fin)}).`
        });
      if (r.fin > p.monthEnd && r.ini < p.monthEnd)
        issues.push({
          nivel: 'aviso',
          maq: m.name,
          uid: o.uid,
          msg: `${tag}: se sale del mes (termina ${fmtDMHM(r.fin)}).`
        });
      else if (r.ini >= p.monthEnd)
        issues.push({
          nivel: 'aviso',
          maq: m.name,
          uid: o.uid,
          msg: `${tag}: queda completa fuera del mes (inicia ${fmtDM(r.ini)}).`
        });
      const k = keyOC(o.oc);
      if (k) (scheduled[k] = scheduled[k] || []).push([m.name, o.uid, r.fin, o.kg || 0]);
    });
    for (const o of m.parked) {
      const k = keyOC(o.oc);
      if (k) (scheduled[k] = scheduled[k] || []).push([m.name + ' (en espera)', o.uid, null, o.kg || 0]);
    }
  }
  if (p.zp)
    for (const zo of p.zp.orders) {
      const {children, wrong} = zpChildren(p, zo);
      for (const w of wrong)
        issues.push({
          nivel: 'aviso',
          maq: w.m.name,
          uid: w.o.uid,
          msg: `La orden ${w.o.ref} tiene la OP ${zo.op}, pero en SAP esa OP es del semielaborado ${zo.material} y esta orden sale del ${w.se}. Revisa la OP (no se le asigna producción de SAP).`
        });
      const c = (p.zpCfg || {})[opKey(zo.op)];
      if (children.length && c) {
        const asig = children.reduce((s, ch) => s + (c.alloc[ch.o.uid] || 0), 0);
        if (asig > zo.producido + 0.5)
          issues.push({
            nivel: 'error',
            maq: children[0].m.name,
            uid: children[0].o.uid,
            msg: `OP ${zo.op} (${zo.material}): se asignaron ${fmtKg(asig)} kg a las hijas pero SAP solo reporta ${fmtKg(zo.producido)} kg producidos.`
          });
        else if (zo.producido - asig > 0.5)
          issues.push({
            nivel: 'aviso',
            maq: children[0].m.name,
            uid: children[0].o.uid,
            msg: `OP ${zo.op} (${zo.material}): quedan ${fmtKg(zo.producido - asig)} kg producidos en SAP sin repartir a las referencias hijas (hoja Alimentación).`
          });
      }
      const mach = Object.values(p.machines).find(
        m => m.name.replace(/\s/g, '').toUpperCase() === zo.maquina.replace(/\s/g, '').toUpperCase()
      );
      if (!children.length && mach && zo.total)
        issues.push({
          nivel: 'info',
          maq: mach.name,
          msg: `La orden SAP ${zo.op} (${zo.material}, ${ZP_ESTADOS[zo.estado] || zo.estado}, ${fmtKg(zo.producido)} de ${fmtKg(zo.total)} kg) no está vinculada a ninguna orden del programa.`
        });
    }
  const pedidos = p.pedidos.map(pd => {
    const hit = scheduled[keyOC(pd.oc)];
    let estado = hit && hit[0][2] ? 'programado' : hit ? 'en espera' : 'sin programar';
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
      order_uid: hit ? hit[0][1] : null,
      fin,
      tarde: !!(fin && pd.entrega && fin > addDays(pd.entrega, 1)),
      kg_prog: hit ? hit.reduce((s, h) => s + h[3], 0) : 0
    };
  });
  const ord = {error: 0, aviso: 1, info: 2};
  issues.sort((a, b) => ord[a.nivel] - ord[b.nivel]);
  return {issues, pedidos};
}
