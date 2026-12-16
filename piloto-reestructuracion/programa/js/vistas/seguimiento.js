/**
 * @modulo vistas/seguimiento.js
 *
 * Pestaña Seguimiento y alertas: días de adelanto/atraso por máquina frente al plan acumulado (con
 * explicación paso a paso), proyección de cierre y alertas.
 *
 * Clase Seguimiento — métodos: planOrdMaq, segMaq, segExplica, segDiasTxt, segAlertas, segSpark, renderSeg,
 *         segBadge
 * Usa:    excel/importar-datos.js, interfaz/modal.js, interfaz/render.js, nucleo/estado.js, nucleo/motor.js,
 *         nucleo/utilidades.js, vistas/cumplimiento.js, vistas/movimientos-tapas-wipes.js,
 *         vistas/schedule-adherence.js, vistas/variaciones/historico.js, vistas/variaciones/reparto.js
 */
'use strict';
class Seguimiento {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 1. DÍAS DE ADELANTO / ATRASO DE UNA MÁQUINA
   *    Se compara lo PRODUCIDO hasta el corte contra el PLAN ACUMULADO del mes (en unidades).
   *       plan acumulado cum[k] = suma del plan de los días 0 … k−1 (solo días del mes)
   *       R = real producido hasta el corte          P = plan acumulado al corte (t0 = corte + 1)
   *    Se busca en qué "momento" x del plan acumulado se alcanza exactamente R:
   *       - si R < P (atrasada): se retrocede día a día hasta el día k donde cum[k−1] ≤ R, y se interpola dentro
   *         de ese día
   *            x = (k − 1) + (R − cum[k−1]) ÷ (plan del día k−1)
   *       - si R > P (adelantada): se avanza hasta el día k donde cum[k+1] ≥ R, interpolando igual;
   *            si R supera todo el plan del mes, se extiende al ritmo promedio (plan total ÷ días del mes).
   *       días de adelanto (+) o atraso (−) = x − t0
   *       (sin contar los días de paro total del MOT entre x y t0; el plan acumulado tampoco incluye paros)
   *    Ejemplo: al corte el plan acumulado pide 10,0 M; se produjeron 9,2 M; 9,2 M se alcanzaban a mitad del
   *    día anterior → x = t0 − 1,5 → 1,5 días de atraso.
   *    Proyecciones de cierre del mes:
   *       si mantiene el desfase = plan acumulado en (fin de mes + días de desfase)
   *       al ritmo de 7 días      = R + (real de los últimos 7 días ÷ 7) × días que faltan del mes
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Plan diario de la máquina SOLO con sus referencias: Σ plan de cada orden que no es paro.
   * El seguimiento (adelanto/atraso, proyecciones, alertas) se mide contra este plan y no contra el total diario
   * del Excel, porque ese total a veces carga producción en días de paro (p. ej. una máquina que arranca el 17 y el
   * RESUMEN le pone plan desde el 1). Así un paro nunca se cuenta como atraso.
   * @returns {number[]} unidades por día
   */
  static planOrdMaq(mid) {
    const out = Array(S.dias).fill(0);
    for (const o of S.ordenes) {
      if (o.maq !== mid || o.tipo === 'paro') continue;
      const r = C.ord[o.id];
      if (r && r.planU) for (let i = 0; i < S.dias; i++) out[i] += r.planU[i] || 0;
    }
    return out;
  }

  /**
   * Posición de una máquina frente a su plan acumulado al corte (ver explicación de la sección).
   * @param m   máquina
   * @param ci  índice del día de corte
   * @returns {{R, P, T, dias, r7, p7, proyPlan, proyRitmo, finUlt, ult, actual, cum, Nm, idx, x, t0}}
   *   R, P, T     real al corte, plan al corte y plan total del mes (unidades)
   *   dias        adelanto (+) / atraso (−) en días
   *   r7, p7      real y plan de los últimos 7 días
   *   proyPlan    cierre si mantiene el desfase;  proyRitmo = cierre al ritmo de los últimos 7 días
   *   finUlt      fin estimado de la última orden = fin programado − desfase
   *   actual      orden que está corriendo al corte
   */
  static segMaq(m, ci) {
    const M = C.maq[m.id],
      N = S.dias;
    const PO = Seguimiento.planOrdMaq(m.id); // plan diario SOLO de referencias (sin paros)
    const idx = [];
    for (let i = 0; i < N; i++) if (Motor.inMonth(i)) idx.push(i);
    const Nm = idx.length ? idx[idx.length - 1] + 1 : N; // fin del mes (en índice de día, exclusivo)
    // plan acumulado: cum[k] = plan del día 0 al día k−1
    const cum = [0];
    for (let i = 0; i < Nm; i++) cum.push(cum[i] + (Motor.inMonth(i) ? PO[i] || 0 : 0)); // cum[k] = plan acumulado al final del día k-1
    // plan acumulado en un momento x con decimales (interpolación lineal dentro del día)
    const at = x => {
      x = Math.max(0, Math.min(Nm, x));
      const k = Math.floor(x);
      return k >= Nm ? cum[Nm] : cum[k] + (cum[k + 1] - cum[k]) * (x - k);
    };
    ci = Math.min(ci, Nm - 1); // mes ya terminado: se evalúa al cierre // mes ya terminado: se evalúa al cierre
    // R = real hasta el corte, P = plan acumulado al corte, T = plan del mes, t0 = momento del corte
    const R = Cumplimiento.sumRange(M.realU, 0, ci),
      P = cum[Math.min(ci + 1, Nm)],
      T = cum[Nm],
      t0 = ci + 1;
    let x = t0;
    if (R < P - 1e-6) {
      // atrasada: último punto donde el plan acumulado todavía no supera lo producido
      let k = t0;
      while (k > 0 && cum[k - 1] > R) k--;
      x = k - 1 + (cum[k] - cum[k - 1] ? (R - cum[k - 1]) / (cum[k] - cum[k - 1]) : 1); // interpolación dentro del día k−1
      x = Math.max(0, x);
    } else if (R > P + 1e-6) {
      // adelantada: primer punto donde el plan acumulado alcanza lo producido
      let k = t0;
      while (k < Nm && cum[k + 1] < R) k++;
      x =
        k >= Nm
          ? Nm + (R - T) / Math.max(1, T / Nm) // supera el plan del mes: se extiende al ritmo promedio
          : k + (cum[k + 1] - cum[k] ? (R - cum[k]) / (cum[k + 1] - cum[k]) : 0);
    }
    const diasCal = x - t0; // + adelanto / − atraso, en días calendario
    // los días de paro total (capacidad 0 en el MOT) entre ese punto y hoy no cuentan como atraso ni adelanto
    let paroD = 0;
    const lo = Math.min(x, t0),
      hi = Math.max(x, t0);
    for (let d = Math.max(0, Math.floor(lo)); d < Math.min(N, Math.ceil(hi)); d++)
      if (Motor.capDay(m.id, d) === 0) paroD += Math.min(hi, d + 1) - Math.max(lo, d);
    const dias = Math.sign(diasCal) * Math.max(0, Math.abs(diasCal) - paroD); // días productivos de adelanto/atraso
    const a7 = Math.max(0, ci - 6),
      r7 = Cumplimiento.sumRange(M.realU, a7, ci),
      p7 = Cumplimiento.sumRange(PO, a7, ci);
    const restantes = Math.max(0, Nm - 1 - ci); // días del mes después del corte
    const proyPlan = at(Nm + diasCal),
      proyRitmo = R + (r7 / Math.max(1, ci - a7 + 1)) * restantes; // real + promedio diario de los últimos 7 días × días restantes
    const ords = S.ordenes.filter(o => o.maq === m.id && o.tipo !== 'paro' && C.ord[o.id] && C.ord[o.id].end);
    const ult = ords.length ? ords.reduce((a, o) => (C.ord[o.id].end > C.ord[a.id].end ? o : a)) : null;
    const finUlt = ult ? new Date(C.ord[ult.id].end.getTime() - diasCal * 864e5) : null; // fin estimado de la última orden corrido por el desfase
    const corteFin = Motor.dayStart(ci + 1);
    const actual =
      ords.find(o => {
        const r = C.ord[o.id];
        return r.start < corteFin && r.end >= corteFin;
      }) ||
      ords.find(o => {
        const r = C.ord[o.id];
        return r.realStart && r.realStart < corteFin && !(r.realEnd && r.realEnd < corteFin);
      });
    return {
      m,
      M,
      PO,
      R,
      P,
      T,
      dias,
      diasCal,
      paroD,
      r7,
      p7,
      proyPlan,
      proyRitmo,
      finUlt,
      ult,
      actual,
      cum,
      Nm,
      idx,
      x,
      t0
    };
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 2. EXPLICACIÓN PASO A PASO ("¿cómo se calcula?")
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Ventana "¿Cómo se calcula?" de una máquina: muestra con la tabla de plan acumulado vs real, día a día, de
   * dónde sale el número de días de adelanto o atraso, y lo compara con las órdenes (cuántas horas tarde
   * terminó cada una y cuánto de ese atraso heredó de la anterior).
   */
  static segExplica(mid) {
    const m = Motor.maqById(mid),
      ci = Cumplimiento.corteIdx(),
      G = Seguimiento.segMaq(m, ci),
      M = G.M,
      cum = G.cum,
      t0 = G.t0,
      x = G.x;
    const H = 36e5,
      mill = v => Util.n0(v);
    const tAt = v => new Date(Motor.dayStart(Math.floor(v)).getTime() + (v - Math.floor(v)) * 864e5);
    const corteFin = Motor.dayStart(t0);
    const kx = Math.min(G.Nm - 1, Math.max(0, Math.floor(x))),
      a = Math.max(0, Math.min(kx, t0 - 1) - 1),
      b = Math.min(G.Nm - 1, Math.max(kx, t0 - 1) + 1);
    let rc = 0;
    for (let i = 0; i < a; i++) rc += M.realU[i] || 0;
    const filas = [];
    for (let i = a; i <= b; i++) {
      if (i <= t0 - 1) rc += M.realU[i] || 0;
      filas.push({
        i,
        d: Motor.dayStart(i),
        p: Motor.inMonth(i) ? G.PO[i] || 0 : 0,
        pc: cum[i + 1],
        r: i <= t0 - 1 ? M.realU[i] || 0 : null,
        rcum: i <= t0 - 1 ? rc : null
      });
    }
    const frac = x - kx,
      pD = cum[kx + 1] - cum[kx];
    const atr = G.dias < -0.05,
      adl = G.dias > 0.05;
    // órdenes: atraso en horas frente al fin programado, heredado de la anterior y propio
    const ords = S.ordenes
      .filter(o => o.maq === mid && o.tipo !== 'paro' && C.ord[o.id] && C.ord[o.id].end)
      .map(o => ({o, r: C.ord[o.id]}))
      .filter(y => y.r.realStart && y.r.realStart < corteFin)
      .sort((p, q) => p.r.start - q.r.start);
    let prevA = null;
    const OR = ords.map(y => {
      const re = y.r.realEnd && y.r.realEnd <= corteFin ? y.r.realEnd : null;
      const atH = re ? (re - y.r.end) / H : null; // horas de atraso de la orden (+ tarde / − antes)
      const her = prevA != null && prevA > 0 ? prevA : 0;
      const z = {
        o: y.o,
        r: y.r,
        re,
        atH,
        her: atH != null ? her : null,
        prop: atH != null ? atH - her : null, // atraso propio = total − heredado de la orden anterior
        curso: !re
      };
      if (atH != null) prevA = atH;
      return z;
    });
    const ultT = [...OR].reverse().find(z => z.atH != null),
      cur = OR.find(z => z.curso);
    const hhmm = d => `${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}`,
      diaLargo = d => `${DOW[d.getDay()]} ${Util.pad(d.getDate())}/${Util.pad(d.getMonth() + 1)}`;
    const tX = tAt(x),
      hoy = corteFin;
    const sinReal = [];
    for (let i = Math.max(0, t0 - 3); i < t0; i++)
      if (!(M.realU[i] > 0) && (G.PO[i] || 0) > 0) sinReal.push(Motor.dayStart(i));
    const pctR = G.P ? Math.min(100, (G.R / G.P) * 100) : 0;
    const estado = atr ? 'atrasada' : adl ? 'adelantada' : 'al día';
    const col = atr ? 'var(--bad)' : adl ? 'var(--good)' : 'var(--ink)';
    const fmtH = h => {
      const a = Math.abs(h);
      return a >= 24 ? `${Util.n1(a / 24)} días (${Util.n0(a)} h)` : `${Util.n1(a)} h`;
    };
    const body = `
    <div class="exp2">
      <div class="exp-hero" style="border-color:${col}">
        <div class="exp-big" style="color:${col}">${m.nombre} va ${Math.abs(G.dias) < 0.05 ? 'al día' : `${Util.n1(Math.abs(G.dias))} días ${estado}`}</div>
        <div>Lo que lleva producido hoy es lo que el plan esperaba tener el <b>${diaLargo(tX)} a las ${hhmm(tX)}</b>.
        ${Math.abs(G.dias) < 0.05 ? '' : `De ahí a hoy (${diaLargo(hoy)} ${hhmm(hoy)}) hay <b>${Util.n1(Math.abs(G.dias))} días</b> de ${atr ? 'atraso' : 'adelanto'}.`}</div>
      </div>
      ${sinReal.length ? `<div class="exp-warn">⚠️ <b>Ojo:</b> ${sinReal.map(diaLargo).join(' y ')} ${sinReal.length > 1 ? 'no tienen' : 'no tiene'} producción cargada. Si falta subir la ZP11N de ${sinReal.length > 1 ? 'esos días' : 'ese día'}, cárgala: el atraso va a bajar.</div>` : ''}

      <div class="exp-bar"><div class="exp-bar-l"><span>Plan hasta ayer</span><b>${mill(G.P)}</b></div><div class="exp-track"><i style="width:100%;background:#d9dcea"></i></div>
        <div class="exp-bar-l"><span>Real hasta ayer</span><b>${mill(G.R)}</b></div><div class="exp-track"><i style="width:${pctR.toFixed(1)}%;background:${col}"></i></div>
        <div class="muted" style="font-size:12px;margin-top:4px">${G.R < G.P ? `Faltan <b>${mill(G.P - G.R)}</b> unidades para estar al día.` : `Lleva <b>${mill(G.R - G.P)}</b> unidades más de lo planeado.`}</div></div>

      <h4>¿Cómo se saca ese número? En 3 pasos</h4>
      <div class="exp-step"><span class="n">1</span><div><b>Cuánto llevamos.</b> Se suma todo lo producido en el mes hasta ayer: <b>${mill(G.R)} unidades</b>.</div></div>
      <div class="exp-step"><span class="n">2</span><div><b>Cuándo debíamos llevar eso.</b> Se va sumando el plan día a día hasta llegar a ${mill(G.R)}:
        <table class="t exp-t"><thead><tr><th class="l">Al final del día</th><th>El plan esperaba llevar</th><th class="l"></th></tr></thead><tbody>
        ${filas
          .filter(f => f.i <= Math.max(kx, t0 - 1))
          .map(
            f =>
              `<tr class="${f.i === kx ? 'hl' : ''}"><td class="l">${diaLargo(f.d)}</td><td>${mill(f.pc)}</td><td class="l">${f.i === kx ? `← aquí se pasa de ${mill(G.R)}` : f.i === t0 - 1 ? '← ayer (corte)' : ''}</td></tr>`
          )
          .join('')}
        </tbody></table>
        El ${diaLargo(Motor.dayStart(kx))} el plan pedía ${mill(pD)} en el día. Para llegar a ${mill(G.R)} solo hacía falta el ${Util.n0(frac * 100)} % de ese día → eso es a las <b>${hhmm(tX)}</b>.</div></div>
      <div class="exp-step"><span class="n">3</span><div><b>Se cuentan los días</b> desde ese momento hasta hoy: del ${diaLargo(tX)} ${hhmm(tX)} al ${diaLargo(hoy)} ${hhmm(hoy)} = <b style="color:${col}">${Util.n1(Math.abs(G.dias))} días ${estado}</b>${G.paroD > 0.05 ? ` (${Util.n1(Math.abs(G.diasCal))} días calendario menos ${Util.n1(G.paroD)} de paro total, que no cuentan)` : ''}.</div></div>

      <h4>¿Y las horas del Schedule Adherence?</h4>
      <p>Esas horas son <b>de cada orden</b>: cuánto antes o después terminó frente a su hora programada. Las órdenes van una detrás de otra, entonces si una se atrasa <b>empuja a la siguiente</b>. Por eso <b>no se suman</b>: la última orden ya trae el atraso de las anteriores.</p>
      ${
        OR.length
          ? `<table class="t exp-t"><thead><tr><th class="l">Orden</th><th>Debía terminar</th><th>Terminó</th><th class="l">Resultado</th></tr></thead><tbody>
        ${OR.map(
          z => `<tr><td class="l">${z.o.op ? 'OP ' + Util.esc(z.o.op) : ''} · ${Util.esc(z.o.ref)}</td><td>${Util.fdt(z.r.end)}</td><td>${z.re ? Util.fdt(z.re) : '<span class="muted">sigue produciendo</span>'}</td>
          <td class="l">${z.atH == null ? '<span class="muted">aún no se mide</span>' : Math.abs(z.atH) < 0.5 ? 'a tiempo' : `<b style="color:${z.atH > 0 ? 'var(--bad)' : 'var(--good)'}">${fmtH(z.atH)} ${z.atH > 0 ? 'tarde' : 'antes'}</b>${z.her > 0.5 && z.atH > 0 ? ` <span class="muted">(${fmtH(Math.min(z.her, z.atH))} venían de la orden anterior)</span>` : ''}`}</td></tr>`
        ).join('')}
        </tbody></table>`
          : '<p class="muted">Esta máquina no tiene órdenes con producción en el mes.</p>'
      }
      ${ultT ? `<p>👉 Según las órdenes, la máquina va <b>${Math.abs(ultT.atH) < 0.5 ? 'a tiempo' : fmtH(ultT.atH) + (ultT.atH > 0 ? ' tarde' : ' adelantada')}</b> (la última orden que terminó).</p>` : ''}

      <h4>¿Por qué los dos números no dan igual?</h4>
      <ul class="exp-ul">
        <li><b>Miden cosas distintas:</b> los días miden <b>cuántas unidades faltan</b>; las horas miden <b>a qué hora terminó cada orden</b>. Si la máquina corre más lenta, faltan unidades aunque las órdenes no se vean tan corridas.</li>
        ${cur ? `<li><b>Hay una orden andando</b> (${Util.esc(cur.o.ref)}): las horas todavía no la cuentan porque no ha terminado; los días sí cuentan lo que le falta.</li>` : ''}
        <li><b>No todos los días pesan igual:</b> si el plan de un día es bajo (paros, cambios), las mismas unidades que faltan equivalen a más días.</li>
      </ul>
    </div>`;
    Modal.modal({title: `Cómo se calcula · ${m.nombre}`, ok: null, cancel: 'Cerrar', wide: true, body});
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 3. ALERTAS
   *    Se generan al corte y se ordenan por severidad (alta → media → info):
   *       - ZP11N desactualizada o sin cargar;
   *       - máquina atrasada ≥ 1 día (alta) o ≥ 0,5 días (media); adelantada ≥ 1 día (info);
   *       - cierre proyectado < 95 % (alta) o < 98 % (media) si mantiene el desfase;
   *       - últimos 7 días por debajo del 85 % de lo programado;
   *       - órdenes que debían terminar (o iniciar) hace más de 12 h y no lo han hecho;
   *       - órdenes cerradas fuera de ±10 % sin razón del árbol de pérdidas;
   *       - OP con producción en la ZP11N que no están en el programa;
   *       - Schedule Adherence de la semana, conteo por caja distinto entre GANTT y DATOS, tapas y variaciones
   *         pendientes.
   *    Solo cuentan las máquinas marcadas para indicadores.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Texto de los días: "al día" (menos de 0,05), "1,5 días atrasada", "0,8 día adelantada". */
  static segDiasTxt(d) {
    return Math.abs(d) < 0.05
      ? 'al día'
      : `${Util.n1(Math.abs(d))} día${Math.abs(d) >= 1.05 ? 's' : ''} ${d > 0 ? 'adelantada' : 'atrasada'}`;
  }

  /**
   * Lista de alertas al corte (ver explicación de la sección).
   * @returns [{sev: "alta"|"media"|"info", maq, txt (HTML), act: a dónde lleva el clic}]
   */
  static segAlertas(ci) {
    const A = [],
      corteFin = Motor.dayStart(ci + 1),
      ck = Util.dkey(Motor.dayStart(ci));
    const add = (sev, maq, txt, act) => A.push({sev, maq, txt, act});
    // datos de producción al día
    let ult = -1;
    for (const m of S.maquinas)
      C.maq[m.id].realU.forEach((v, i) => {
        if (v > 0 && i <= ci && i > ult) ult = i;
      });
    if (ult < ci && S.zpMeta)
      add(
        'alta',
        '',
        `La ZP11N cargada tiene producción solo hasta el ${ult >= 0 ? Util.fd(Motor.dayStart(ult)) : '—'} y el corte es el ${Util.fd(Motor.dayStart(ci))}: cargue la ZP11N del día para que el seguimiento esté completo.`,
        {tab: 'cump'}
      );
    if (!S.zpMeta) add('media', '', 'No hay ZP11N cargada: el real y el seguimiento salen en cero.', null);
    for (const m of S.maquinas) {
      const G = Seguimiento.segMaq(m, ci);
      if (!G.T || !Render.kpiOn(m)) continue;
      if (G.dias <= -1)
        add(
          'alta',
          m.id,
          `${m.nombre} va <b>${Seguimiento.segDiasTxt(G.dias)}</b>: real ${Util.n1(G.R / 1e6)} M und frente a ${Util.n1(G.P / 1e6)} M programadas al corte. <a class="explink" data-act="segExp" data-m="${m.id}">¿Cómo se calcula?</a>`,
          {tab: 'gantt', maq: m.id}
        );
      else if (G.dias <= -0.5)
        add('media', m.id, `${m.nombre} va ${Seguimiento.segDiasTxt(G.dias)} (${Util.n1((G.R - G.P) / 1e6)} M und).`, {
          tab: 'gantt',
          maq: m.id
        });
      else if (G.dias >= 1)
        add('info', m.id, `${m.nombre} va ${Seguimiento.segDiasTxt(G.dias)} frente al plan.`, {
          tab: 'gantt',
          maq: m.id
        });
      // cierre proyectado (si mantiene el desfase) ÷ plan del mes
      const pc = G.proyPlan / G.T;
      if (pc < 0.95)
        add(
          'alta',
          m.id,
          `${m.nombre} cerraría el mes en <b>${Util.pct(pc)}</b> si mantiene el desfase actual (faltarían ${Util.n1((G.T - G.proyPlan) / 1e6)} M und).`,
          {tab: 'seg'}
        );
      else if (pc < 0.98)
        add('media', m.id, `${m.nombre} cerraría el mes en ${Util.pct(pc)} si mantiene el desfase actual.`, {
          tab: 'seg'
        });
      // últimos 7 días por debajo del 85 % de lo programado
      if (G.p7 > 0 && G.r7 / G.p7 < 0.85)
        add('media', m.id, `${m.nombre}: en los últimos 7 días produjo el ${Util.pct(G.r7 / G.p7)} de lo programado.`, {
          tab: 'cump'
        });
    }
    // órdenes
    for (const o of S.ordenes) {
      if (o.tipo === 'paro' || !Render.kpiOn(o.maq)) continue;
      const r = C.ord[o.id];
      if (!r || !r.end) continue;
      const m = Motor.maqById(o.maq);
      const id = `${o.op ? 'OP ' + o.op : 'ref'} ${o.ref}`;
      const x = Cumplimiento.cumpAlCorte(o, r, ci);
      // debía terminar hace más de 12 h y no ha terminado
      if (r.end <= new Date(corteFin - 12 * 36e5) && !x.re) {
        const h = (corteFin - r.end) / 36e5;
        add(
          h > 24 ? 'alta' : 'media',
          o.maq,
          `${m.nombre} · ${id}: debía terminar el ${Util.fdt(r.end)} y al corte lleva ${Util.pct(+o.cajas || 0 ? x.q / o.cajas : 0)} (${Util.n0(x.q)} de ${Util.n0(o.cajas)} cj).`,
          {tab: 'mov', maq: o.maq}
        );
      } else if (r.start <= new Date(corteFin - 12 * 36e5) && x.q <= 0 && !x.re)
        add('media', o.maq, `${m.nombre} · ${id}: debía iniciar el ${Util.fdt(r.start)} y no registra producción.`, {
          tab: 'mov',
          maq: o.maq
        });
      if (x.re && !x.cq && !o.razon)
        add(
          'media',
          o.maq,
          `${m.nombre} · ${id}: cerró con ${Util.pct(+o.cajas || 0 ? x.q / o.cajas : 0)} de lo programado y no tiene razón asignada (árbol de pérdidas).`,
          {tab: 'cump', maq: o.maq}
        );
    }
    // OP con producción que no están en el programa
    const progOps = new Set(S.ordenes.map(o => (o.op ? Motor.opKey(o.op) : '')).filter(Boolean));
    for (const [op, z] of Object.entries(S.zp || {})) {
      if (progOps.has(op)) continue;
      const q = Object.entries(z.days || {})
        .filter(([k]) => k <= ck)
        .reduce((a, [, v]) => a + v, 0);
      if (q > 0) {
        const m = Motor.maqById(z.maq);
        add(
          'alta',
          z.maq || '',
          `OP ${op}${z.ref ? ' (ref ' + z.ref + ')' : ''}${m ? ' en ' + m.nombre : ''} tiene ${Util.n0(q)} cj en la ZP11N y no está en el programa: no suma al real.`,
          {tab: 'mov', maq: z.maq}
        );
      }
    }
    // schedule adherence de la semana en curso
    try {
      ScheduleAdherence.saAlertas(add);
    } catch (e) {
      /* sin semanas */
    }
    // conteo por caja del GANTT distinto al de DATOS
    {
      const G = {};
      for (const x of ImportarDatos.cxDif()) (G[x.o.maq] = G[x.o.maq] || []).push(x);
      for (const [mid, L] of Object.entries(G))
        add(
          L.some(x => x.cx < 0.1 * x.dat || x.cx > 10 * x.dat) ? 'alta' : 'media',
          mid,
          `Conteo por caja: ${L.length} ${L.length > 1 ? 'órdenes' : 'orden'} de ${Motor.maqById(mid).nombre} tiene${L.length > 1 ? 'n' : ''} en el GANTT del Excel un conteo distinto al de DATOS (${L.slice(
            0,
            4
          )
            .map(x => `ref ${x.ref}${x.op ? ' OP ' + x.op : ''}: ${Util.n0(x.cx)} vs ${Util.n0(x.dat)}`)
            .join(
              ' · '
            )}${L.length > 4 ? ' …' : ''}). El real se lleva a unidades con el del GANTT, como el indicador del Excel; corrija el que esté mal.`,
          {tab: 'cump'}
        );
    }
    // tapas
    if (MovimientosTapasWipes.tapaOn()) {
      const X = MovimientosTapasWipes.tapaCalc();
      if (X.falta)
        add(
          'alta',
          X.falta.o.maq,
          `Tapas: desde el ${Util.fdt(X.falta.r.start)} (${Motor.maqById(X.falta.o.maq).nombre} · ref ${X.falta.o.ref}${X.falta.o.op ? ' · OP ' + X.falta.o.op : ''}) no alcanzan; saldo al iniciar ${Util.n0(X.falta.saldoIni)} frente a ${Util.n0(X.falta.req)} requeridas.`,
          {tab: 'mov'}
        );
      if (X.bal < 0)
        add(
          X.falta ? 'media' : 'alta',
          '',
          `Tapas: el programa requiere ${Util.n0(X.req)} y hay ${Util.n0(X.disp)} disponibles en el mes; faltan ${Util.n0(-X.bal)} (≈ ${Util.n1((-X.bal * (S.tapa.undsTapa || 0)) / 1e6)} M und).`,
          {tab: 'mov'}
        );
      const nd = S.ordenes.filter(
        o =>
          o.tipo !== 'paro' &&
          MovimientosTapasWipes.tapaRef(o.ref) &&
          C.ord[o.id] &&
          C.ord[o.id].start &&
          C.ord[o.id].start > corteFin
      );
      if (!(S.tapa.llegadas || []).length && nd.length)
        add('media', '', 'Tapas: no hay llegadas registradas y quedan órdenes con tapa por producir.', {tab: 'mov'});
    }
    // variaciones
    const pend = S.variaciones.filter(v => ['pendiente', 'aceptada'].includes(VariacionesReparto.varEstado(v)));
    if (pend.length)
      add(
        'media',
        '',
        `${pend.length} variación(es) sin ejecutar (${pend
          .map(v => 'ref ' + v.ref + ' ' + (v.sol > 0 ? '+' : '') + Util.n0(v.sol))
          .slice(0, 4)
          .join(', ')}${pend.length > 4 ? '…' : ''}).`,
        {tab: 'var', vtab: 'curso'}
      );
    const ext = VariacionesHistorico.vhExternas();
    if (ext.length)
      add(
        'media',
        '',
        `${ext.length} variación(es) registradas en otro mes impactan ${VariacionesHistorico.ymName(S.mes)} y aún no se han traído al programa.`,
        {tab: 'var', vtab: 'curso'}
      );
    const rank = {alta: 0, media: 1, info: 2};
    return A.sort((a, b) => rank[a.sev] - rank[b.sev]);
  }

  /** Mini gráfica de la máquina: plan acumulado (línea) frente al real acumulado hasta el corte. */
  static segSpark(G, ci) {
    const W = 150,
      H = 40,
      Nm = G.Nm,
      mx = Math.max(G.T, G.R) || 1;
    const X = i => 4 + ((W - 8) * i) / Nm,
      Y = v => H - 4 - ((H - 10) * v) / mx;
    const pl = G.cum.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    let acc = 0;
    const rl = ['4,' + Y(0).toFixed(1)];
    for (let i = 0; i <= Math.min(ci, Nm - 1); i++) {
      acc += G.M.realU[i] || 0;
      rl.push(`${X(i + 1).toFixed(1)},${Y(acc).toFixed(1)}`);
    }
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Plan acumulado frente a real"><line x1="${X(ci + 1)}" x2="${X(ci + 1)}" y1="2" y2="${H - 2}" stroke="#d5d8e4" stroke-dasharray="2 2"/>
      <polyline points="${pl}" fill="none" stroke="#9aa0b8" stroke-width="2"/><polyline points="${rl.join(' ')}" fill="none" stroke="${G.dias <= -0.5 ? '#F50082' : '#00005A'}" stroke-width="2"/></svg>`;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 4. PESTAÑA SEGUIMIENTO Y ALERTAS
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Pestaña Seguimiento y alertas: tabla por máquina (adelanto/atraso, real vs plan, proyecciones, orden
   * actual) con totales de las máquinas en indicadores, y lista de alertas filtrable por severidad.
   */
  static renderSeg(main) {
    const ci = Cumplimiento.corteIdx(),
      maqs = Render.visMaqs();
    const G = maqs.map(m => Seguimiento.segMaq(m, ci)).filter(g => g.T > 0);
    const tot = G.filter(g => Render.kpiOn(g.m)).reduce(
      (a, g) => ({R: a.R + g.R, P: a.P + g.P, T: a.T + g.T, pp: a.pp + g.proyPlan, pr: a.pr + g.proyRitmo}),
      {R: 0, P: 0, T: 0, pp: 0, pr: 0}
    );
    const AL = Seguimiento.segAlertas(ci).filter(a => UI.maq === 'ALL' || !a.maq || a.maq === UI.maq);
    const nA = k => AL.filter(a => a.sev === k).length;
    const dcls = d => (d <= -1 ? 'bad' : d <= -0.5 ? 'warn' : d >= 0.5 ? 'good' : '');
    const sevI = {alta: ['⛔', 'bad', 'Alta'], media: ['⚠️', 'warn', 'Media'], info: ['ℹ️', 'info', 'Info']};
    UI.segSev = UI.segSev || 'todas';
    main.innerHTML = `<div class="page-title"><h2>Seguimiento y alertas</h2><span class="sub">Cómo va cada máquina frente al plan al corte (N-1), hacia dónde va el cierre del mes y qué requiere atención</span><div style="flex:1"></div>
      <div class="toolbar"><label class="muted">Fecha de corte</label><input type="date" class="inp sm" id="corte" value="${UI.corte}" style="width:150px"></div></div>
    <div class="kpis">
      <div class="kpi"><div class="k">CVP mes a la fecha</div><div class="v">${tot.P ? Util.pct(tot.R / tot.P) : '–'}</div><div class="s">Real ${Util.n1(tot.R / 1e6)} M / Prog ${Util.n1(tot.P / 1e6)} M und</div></div>
      <div class="kpi"><div class="k">Cierre proyectado (mantiene el desfase)</div><div class="v">${tot.T ? Util.pct(tot.pp / tot.T) : '–'}</div><div class="s">${Util.n1(tot.pp / 1e6)} M de ${Util.n1(tot.T / 1e6)} M und del mes</div></div>
      <div class="kpi"><div class="k">Cierre al ritmo de los últimos 7 días</div><div class="v">${tot.T ? Util.pct(tot.pr / tot.T) : '–'}</div><div class="s">${Util.n1(tot.pr / 1e6)} M und</div></div>
      <div class="kpi"><div class="k">Alertas</div><div class="v" style="font-size:24px"><span style="color:var(--bad)">${nA('alta')}</span> · <span style="color:#b45309">${nA('media')}</span> · <span style="color:var(--muted)">${nA('info')}</span></div><div class="s">alta · media · informativas</div></div>
    </div>
    <section class="card"><div class="card-h"><h3>Posición frente al plan por máquina</h3><span class="muted">Días de adelanto o atraso = en qué punto del plan acumulado va lo producido hasta el corte</span></div><div class="tscroll"><table class="t seg-t"><thead><tr>
      <th class="l">Máquina</th><th>Programa al corte</th><th>Real al corte</th><th>Diferencia</th><th>% CVP</th><th class="l">Posición</th><th>Cierre si mantiene el desfase</th><th>Cierre al ritmo de 7 días</th><th class="l">Fin estimado del programa</th><th class="l">En curso al corte</th><th class="l">Plan vs real acumulado</th></tr></thead><tbody>
      ${G.map(g => {
        const a = g.actual,
          ar = a ? C.ord[a.id] : null,
          ax = a ? Cumplimiento.cumpAlCorte(a, ar, ci) : null;
        return `<tr class="${Render.kpiOn(g.m) ? '' : 'nokpi'}"><td class="l">${Render.kpiBox(g.m)}<span class="mdot" style="background:${g.m.color};margin-right:6px"></span><b>${Util.esc(g.m.nombre)}</b>${Render.kpiTag(g.m)}</td><td>${Util.n1(g.P / 1e6)}</td><td>${Util.n1(g.R / 1e6)}</td><td style="color:${g.R < g.P ? 'var(--bad)' : 'inherit'}">${(g.R >= g.P ? '+' : '') + Util.n1((g.R - g.P) / 1e6)}</td><td><b>${g.P ? Util.pct(g.R / g.P) : '–'}</b></td>
          <td class="l"><span class="tag ${dcls(g.dias)}" style="font-size:12px;cursor:pointer" data-act="segExp" data-m="${g.m.id}" title="Ver cómo se calcula">${g.dias > 0.05 ? '▲' : g.dias < -0.05 ? '▼' : '●'} ${Seguimiento.segDiasTxt(g.dias)}</span> <a class="explink" data-act="segExp" data-m="${g.m.id}">¿cómo?</a></td>
          <td>${Util.pct(g.proyPlan / g.T)}<div class="muted" style="font-size:11px">${Util.n1(g.proyPlan / 1e6)} de ${Util.n1(g.T / 1e6)} M</div></td><td>${Util.pct(g.proyRitmo / g.T)}<div class="muted" style="font-size:11px">ritmo ${g.p7 ? Util.pct(g.r7 / g.p7) : '–'} del plan</div></td>
          <td class="l">${g.finUlt ? Util.fdt(g.finUlt) : '–'}${g.ult ? `<div class="muted" style="font-size:11px">plan: ${Util.fdt(C.ord[g.ult.id].end)}</div>` : ''}</td>
          <td class="l">${a ? `${a.op ? 'OP ' + Util.esc(a.op) : ''} <b>${Util.esc(a.ref)}</b><div class="muted" style="font-size:11px">${Util.pct(+a.cajas || 0 ? ax.q / a.cajas : 0)} de ${Util.n0(a.cajas)} cj · plan termina ${Util.fdt(ar.end)}</div>` : '<span class="muted">—</span>'}</td>
          <td class="l">${Seguimiento.segSpark(g, ci)}</td></tr>`;
      }).join('')}
      <tr class="total"><td class="l">TOTAL</td><td>${Util.n1(tot.P / 1e6)}</td><td>${Util.n1(tot.R / 1e6)}</td><td>${(tot.R >= tot.P ? '+' : '') + Util.n1((tot.R - tot.P) / 1e6)}</td><td>${tot.P ? Util.pct(tot.R / tot.P) : '–'}</td><td></td><td>${Util.pct(tot.pp / tot.T)}</td><td>${Util.pct(tot.pr / tot.T)}</td><td colspan="3"></td></tr>
    </tbody></table></div>
    <div class="hint" style="padding:8px 16px 14px">Millones de unidades. <b>Posición:</b> si lo producido hasta el ${Util.fd(Motor.dayStart(ci))} equivale al plan acumulado de 1,5 días antes, la máquina va 1,5 días atrasada (en días calendario). <b>Cierre si mantiene el desfase:</b> “si todo sale según el plan de aquí en adelante”, el programa se corre esos días y lo que quede por fuera del mes no se alcanza. <b>Fin estimado:</b> fin programado de la última orden corrido por el desfase. Líneas: gris = plan acumulado, azul/rosado = real acumulado.</div></section>
    <section class="card"><div class="card-h"><h3>Alertas</h3><div class="seg" style="margin-left:12px">${['todas', 'alta', 'media', 'info'].map(k => `<button data-segsev="${k}" class="${UI.segSev === k ? 'on' : ''}">${k === 'todas' ? 'Todas (' + AL.length + ')' : sevI[k][2] + ' (' + nA(k) + ')'}</button>`).join('')}</div></div>
      <div class="seg-al">${
        AL.filter(a => UI.segSev === 'todas' || a.sev === UI.segSev)
          .map(
            a =>
              `<div class="seg-a ${a.sev}"><span class="seg-i">${sevI[a.sev][0]}</span><span class="tag ${sevI[a.sev][1]}">${sevI[a.sev][2]}</span><span class="seg-tx">${a.txt}</span>${a.act ? `<button class="btn sm" data-act="segGo" data-tab="${a.act.tab}" data-maq="${a.act.maq || ''}" data-vtab="${a.act.vtab || ''}">Ver →</button>` : ''}</div>`
          )
          .join('') ||
        '<div class="muted" style="padding:18px;text-align:center">Sin alertas: todo va según el plan.</div>'
      }</div></section>`;
  }

  /** Actualiza el número rojo de la pestaña Seguimiento (alertas altas). */
  static segBadge() {
    try {
      const n = Seguimiento.segAlertas(Cumplimiento.corteIdx()).filter(a => a.sev === 'alta').length;
      const b = Util.$('#segBadge');
      if (b) {
        b.textContent = n;
        b.classList.toggle('hidden', !n);
        b.title = n + ' alertas altas';
      }
    } catch (e) {
      /* sin datos */
    }
  }
}
