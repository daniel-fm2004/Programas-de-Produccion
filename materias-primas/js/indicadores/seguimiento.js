/**
 * @modulo indicadores/seguimiento.js
 *
 * Seguimiento: días de atraso/adelanto por máquina (por volumen frente al plan acumulado) y su explicación.
 *
 * Define: segMP, segTxtMP, tAtMP, segExplicaMP
 * Usa:    indicadores/ajustes-compartidos.js, interfaz/api-y-mensajes.js, interfaz/utilidades.js,
 *         motor/constantes-del-modelo.js, motor/modelo-plan.js
 */
'use strict';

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
function segMP(l) {
  const C = ST.cumpl,
    days = [];
  for (let d = D(C.first); isoOf(d) <= C.last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
    days.push(isoOf(d));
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
  for (let i = Math.max(0, t0 - 3); i < t0; i++) if (!(Rr[days[i]] > 0) && (P[days[i]] || 0) > 0) sinReal.push(days[i]);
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
const segTxtMP = d =>
  Math.abs(d) < 0.05 ? 'al día' : `${fmtN(Math.abs(d), 1)} días ${d < 0 ? 'atrasada' : 'adelantada'}`;

/** Fecha y hora que corresponde al momento x (en días con decimales) del plan. */
const tAtMP = (G, v) => {
  const i = Math.floor(v);
  const base = dayIniMP(G.days[Math.min(G.days.length - 1, Math.max(0, i))]);
  return new Date(base.getTime() + (v - i) * 864e5 + (i >= G.days.length ? (i - G.days.length + 1) * 864e5 : 0));
};

/** Ventana "¿cómo se calcula?" de una máquina: los 3 pasos con la tabla de plan acumulado día a día. */
function segExplicaMP(name) {
  const l = ST.cumpl.lines.find(x => x.name === name);
  if (!l) return;
  const G = segMP(l);
  const atr = G.dias < -0.05,
    adl = G.dias > 0.05,
    col = atr ? 'var(--err)' : adl ? '#1f7a45' : 'inherit';
  const tX = tAtMP(G, G.x),
    hoy = dayIniMP(G.days[Math.min(G.t0, G.days.length - 1)]);
  if (G.t0 >= G.days.length) hoy.setDate(hoy.getDate() + 1);
  const kx = Math.min(G.Nm - 1, Math.max(0, Math.floor(G.x))),
    pD = G.cum[kx + 1] - G.cum[kx],
    frac = G.x - kx;
  const rows = [];
  for (let i = Math.max(0, Math.min(kx, G.t0 - 1) - 1); i <= Math.min(G.Nm - 1, Math.max(kx, G.t0 - 1)); i++)
    rows.push(i);
  const dl = iso => {
    const d = D(iso);
    return `${DIA[d.getDay()]} ${fmtD(iso, false)}`;
  };
  modal(`<div class="mpx-exp"><h3>Cómo se calcula · ${esc(name)}</h3>
    <div class="mpx-hero" style="border-color:${col}"><div class="mpx-big" style="color:${col}">${esc(name)} va ${segTxtMP(G.dias)}</div>
      Lo que lleva producido hoy es lo que el plan esperaba tener el <b>${fdt2(tX)}</b>.${Math.abs(G.dias) < 0.05 ? '' : ` De ahí a hoy (${fdt2(hoy)}) hay <b>${fmtN(Math.abs(G.dias), 1)} días</b> de ${atr ? 'atraso' : 'adelanto'}.`}</div>
    ${G.sinReal.length ? `<div class="mpx-warn">⚠️ <b>Ojo:</b> ${G.sinReal.map(dl).join(' y ')} no ${G.sinReal.length > 1 ? 'tienen' : 'tiene'} producción cargada. Si falta subir la ZP11N2, cárgala: el atraso va a bajar.</div>` : ''}
    <div class="mpx-bar"><span>Plan hasta ayer</span><b>${fmtN(G.Pc)} ${G.und}</b><div class="mpx-track"><i style="width:100%;background:#d9dcea"></i></div>
      <span>Real hasta ayer</span><b>${fmtN(G.R)} ${G.und}</b><div class="mpx-track"><i style="width:${G.Pc ? Math.min(100, (G.R / G.Pc) * 100) : 0}%;background:${col}"></i></div></div>
    <p class="muted small">${G.R < G.Pc ? `Faltan <b>${fmtN(G.Pc - G.R)} ${G.und}</b> para estar al día.` : `Lleva <b>${fmtN(G.R - G.Pc)} ${G.und}</b> más de lo planeado.`}</p>
    <h4>¿Cómo se saca ese número? En 3 pasos</h4>
    <div class="mpx-step"><span>1</span><div><b>Cuánto llevamos.</b> Todo lo producido en el mes hasta ayer: <b>${fmtN(G.R)} ${G.und}</b>.</div></div>
    <div class="mpx-step"><span>2</span><div><b>Cuándo debíamos llevar eso.</b> Se va sumando el plan día a día:
      <table class="xl mpx-t"><thead><tr class="only"><th>Al final del día</th><th class="num">El plan esperaba llevar</th><th></th></tr></thead><tbody>
      ${rows.map(i => `<tr class="${i === kx ? 'mpx-hl' : ''}"><td>${dl(G.days[i])}</td><td class="num">${fmtN(G.cum[i + 1])}</td><td>${i === kx ? `← aquí se pasa de ${fmtN(G.R)}` : i === G.t0 - 1 ? '← ayer (corte)' : ''}</td></tr>`).join('')}</tbody></table>
      ${pD > 0 ? `El ${dl(G.days[kx])} el plan pedía ${fmtN(pD)} ${G.und}; para llegar a ${fmtN(G.R)} hacía falta el ${fmtN(frac * 100, 0)} % de ese día → <b>${fdt2(tX)}</b>.` : ''}</div></div>
    <div class="mpx-step"><span>3</span><div><b>Se cuentan los días</b> de ese momento a hoy: <b style="color:${col}">${segTxtMP(G.dias)}</b>.</div></div>
    <h4>¿Por qué no coincide con el atraso de las órdenes?</h4>
    <ul class="small"><li><b>Mide cosas distintas:</b> aquí cuenta cuánto volumen falta; las órdenes miden a qué hora terminó cada una.</li><li><b>Las órdenes van en fila:</b> si una se atrasa empuja a la siguiente; por eso sus atrasos no se suman.</li><li><b>No todos los días pesan igual:</b> si el plan de un día es bajo (paros), lo que falta equivale a más días.</li></ul>
    <div class="modalbtns"><button class="primary" id="mpxClose">Cerrar</button></div></div>`);
  $('#mpxClose').onclick = closeModal;
}
