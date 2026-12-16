/**
 * @modulo indicadores/schedule-adherence.js
 *
 * Schedule Adherence diario y semanal para materias primas.
 *
 * Define: saAjMP, saWeeksMP, saEvalMP, saCuentaMP, saNivelMP, saResumenMP, saMsgMP, SAE, renderSA,
 *         saSemanaMP, saExtraMP
 * Usa:    indicadores/ajustes-compartidos.js, interfaz/api-y-mensajes.js, interfaz/estado.js,
 *         interfaz/utilidades.js, motor/constantes-del-modelo.js
 */
'use strict';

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
function saAjMP() {
  const A = (MPCFG.saAj[ST.file] = MPCFG.saAj[ST.file] || {});
  A.cortes = A.cortes || {};
  A.mover = A.mover || {};
  A.extra = A.extra || {};
  return A;
}

/** Semanas del mes entre cortes, con su estado (futura, en curso, lista, cerrada). */
function saWeeksMP() {
  const C = ST.cumpl,
    ini = dayIniMP(C.first),
    fin = new Date(dayIniMP(C.last).getTime() + 864e5),
    now = new Date();
  const cuts = [];
  for (let d = new Date(ini); d <= fin; d = new Date(d.getTime() + 36e5))
    if (d.getDay() === MPCFG.dow && d.getHours() === MPCFG.hora && d.getMinutes() === 0 && d > ini)
      cuts.push(new Date(d));
  if (!cuts.length || cuts[cuts.length - 1] < fin) cuts.push(fin);
  // corte manual: "producción incluida hasta el día X" → la semana termina al inicio del día X + 1
  const A = saAjMP();
  for (let i = 0; i < cuts.length - 1; i++) {
    const ov = A.cortes['W' + (i + 1)];
    if (!ov) continue;
    const b = new Date(dayIniMP(ov).getTime() + 864e5);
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
function saEvalMP(w, cut) {
  const rows = [],
    H = 36e5;
  const cutIso = isoOf(new Date(cut.getTime() - 864e5 + 6e4 - mpHora() * H)); // último día de producción completo antes del corte
  for (const m of ST.machines)
    m.active.forEach((o, i) => {
      if (+o.ref === PARO_REF || !(o.kg > 0)) return;
      const pe = D(o.fin),
        ps = D(o.ini);
      // entra si su fin cae en la semana; una orden movida solo cuenta en su semana destino; una extra se suma
      const A = saAjMP(),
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
      const nxt = m.active.slice(i + 1).some(q => Object.entries(q.real || {}).some(([d, v]) => d <= cutIso && v > 0));
      const term = !!(o.closed || real >= o.kg * 0.9 || (nxt && real > 0)); // terminada: cerrada, ≥ 90 % o ya arrancó la siguiente
      const re = term && last ? new Date(dayIniMP(last).getTime() + 12 * H) : null; // mitad del último día con producción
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
                      ? `cantidad (${pctS(real / o.kg, 0)})`
                      : `tiempo (terminó el ${fmtD(last, false)}, debía el ${fdt2(pe)})`
              }
        );
      else if (pe.getTime() + 24 * H <= t)
        Object.assign(x, {
          est: 'incumple',
          why: `debía terminar el ${fdt2(pe)} y no ha terminado (${pctS(real / o.kg, 0)})`
        });
      else if (pe.getTime() < t + 24 * H)
        Object.assign(x, {est: 'riesgo', why: `vence el ${fdt2(pe)}; lleva ${pctS(real / o.kg, 0)}`});
      else if (!first && ps && ps.getTime() + 24 * H <= t)
        Object.assign(x, {est: 'riesgo', why: `debía arrancar el ${fdt2(ps)} y no registra producción`});
      else Object.assign(x, {est: 'pendiente', why: first ? 'en curso, a tiempo' : 'aún no arranca'});
      rows.push(x);
    });
  return rows.sort((a, b) => a.pe - b.pe);
}

/** ¿La orden cuenta? (no excluida y de una máquina en indicadores) */
const saCuentaMP = x => !x.off && mpKpiOn(x.maq);

/**
 * Indicadores frente a la meta: permitidas = ⌊n × (1 − meta)⌋, margen = permitidas − incumplidas, máximo
 * posible = (n − f) ÷ n, y nivel (perdida, limite, atento, riesgo, ok).
 */
function saNivelMP(rows) {
  const R = rows.filter(saCuentaMP);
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
function saResumenMP(w) {
  const cutD = (() => {
    const C = ST.cumpl;
    const d = new Date(dayIniMP(C.cutoff).getTime() + 864e5);
    return d < w.b ? d : w.b;
  })();
  const cut = w.estado === 'lista' || w.estado === 'cerrada' ? w.b : w.estado === 'futura' ? w.a : cutD;
  const rows = saEvalMP(w, cut);
  const nv = [{tipo: 'gen', nombre: 'Materias primas', ...saNivelMP(rows)}];
  const fams = mpFams();
  for (const fm of fams) {
    const ms = ST.machines.filter(m => mpFam(m.name) === fm);
    const rf = rows.filter(x => ms.some(m => m.name === x.maq));
    if (!rf.length) continue;
    if (fams.length > 1) nv.push({tipo: 'fam', nombre: fm, ...saNivelMP(rf)});
    for (const m of ms) {
      const rm = rf.filter(x => x.maq === m.name);
      if (rm.length) nv.push({tipo: 'maq', nombre: m.name, ...saNivelMP(rm)});
    }
  }
  return {w, cut, rows, nv, final: w.estado === 'lista' || w.estado === 'cerrada', ...nv[0]};
}

/** Texto de la alerta de un nivel ("Ojo planta"). */
function saMsgMP(L, w) {
  const quien = L.tipo === 'gen' ? 'Materias primas (general)' : L.tipo === 'fam' ? `la familia ${L.nombre}` : L.nombre;
  const base = `${quien}: ${L.n} ${L.n > 1 ? 'órdenes' : 'orden'} programada${L.n > 1 ? 's' : ''} hasta el corte de ${w.w} (${fdt2(w.b)})`;
  if (L.nivel === 'perdida')
    return `${base} y ${L.f} ya afectada${L.f > 1 ? 's' : ''}: el S.A máximo puede llegar a <b>${pctS(L.max)}</b>, por debajo de la meta (${pctS(L.meta, 0)}).`;
  if (L.nivel === 'limite')
    return `${base} y ${L.f} ya afectada${L.f > 1 ? 's' : ''}: máximo <b>${pctS(L.max)}</b>. <b>No se puede incumplir ninguna más</b> (bajaría a ${pctS((L.n - L.f - 1) / L.n)}).`;
  if (L.nivel === 'atento')
    return `${base}, ninguna afectada; con tan pocas órdenes <b>una sola que falle</b> lo deja en ${pctS((L.n - 1) / L.n)}.`;
  if (L.nivel === 'riesgo')
    return `${base}, ${L.f} afectada${L.f === 1 ? '' : 's'} y ${L.rk} en riesgo: si las de riesgo fallan queda en <b>${pctS(L.siRiesgo)}</b>.`;
  return `${base}, ${L.f} afectada${L.f === 1 ? '' : 's'}: máximo ${pctS(L.max)}; se pueden incumplir ${L.margen} más.`;
}

/** Estados de una orden: [texto, color]. */
const SAE = {
  cumple: ['✓ Cumple', 'ok'],
  incumple: ['✗ Incumple', 'late'],
  riesgo: ['! En riesgo', 'warn'],
  pendiente: ['· Pendiente', ''],
  excl: ['– No cuenta', '']
};

/** Hoja Schedule Adherence: semanas, alertas, niveles, tablero diario y detalle. */
function renderSA() {
  if (!ST.cumpl) {
    $('#sheet').innerHTML = '';
    return;
  }
  const ws = saWeeksMP();
  V.saW = V.saW || '';
  let w =
    ws.find(x => x.w === V.saW) ||
    ws.find(x => x.estado === 'curso') ||
    [...ws].reverse().find(x => x.estado !== 'futura') ||
    ws[0];
  V.saW = w.w;
  $('#toolbar').innerHTML =
    `<b>Schedule Adherence</b><span class="sep"></span>${ws.map(x => `<button class="small ${x.w === w.w ? 'primary' : ''}" data-saw="${x.w}" title="${fdt2(x.a)} → ${fdt2(x.b)}">${x.w} <span class="muted small">${pad(x.a.getDate())}/${pad(x.a.getMonth() + 1)}–${pad(x.b.getDate())}/${pad(x.b.getMonth() + 1)} · ${{cerrada: 'foto ✓', lista: 'cerró', curso: 'en curso', futura: 'próxima'}[x.estado]}</span></button>`).join('')}
    <span class="sep"></span><label>Meta <input id="saMeta" size="3" value="${fmtN(MPCFG.meta * 100, 0)}">%</label>
    <label>Corte <select id="saDow">${DOWL.map((d, i) => `<option value="${i}" ${MPCFG.dow === i ? 'selected' : ''}>${d}</option>`).join('')}</select><select id="saHora">${Array.from({length: 24}, (_, i) => `<option value="${i}" ${MPCFG.hora === i ? 'selected' : ''}>${pad(i)}:00</option>`).join('')}</select></label>
    ${w !== ws[ws.length - 1] ? `<span class="sep"></span><label title="Si el corte real de ${w.w} se hizo otro día, indique el último día de producción que entra a ${w.w}">${w.w} incluye hasta <input type="date" id="saCorteW" value="${isoOf(new Date(w.b.getTime() - 864e5))}">${w.ajustada ? ' <button class="small" id="saCorteReset" title="Volver al corte automático">↺</button>' : ''}</label>` : ''}
    <span class="grow"></span>${w.estado === 'lista' ? `<button class="primary" id="saFoto">📷 Guardar foto semanal de ${w.w}</button>` : ''}`;
  const Rz = saResumenMP(w);
  const nvI = {
    perdida: ['⛔', 'late', 'Meta perdida'],
    limite: ['⛔', 'late', 'Sin margen'],
    atento: ['⚠️', 'warn', 'Ninguna puede fallar'],
    riesgo: ['⚠️', 'warn', 'En riesgo'],
    ok: ['✓', 'ok', 'Bien']
  };
  // foto diaria (evolución)
  if (w.estado === 'curso' && Rz.n) {
    const B = (MPCFG.dias[ST.file] = MPCFG.dias[ST.file] || {});
    const W = (B[w.k] = B[w.k] || {});
    const k = ST.cumpl.cutoff;
    const v = {n: Rz.n, c: Rz.c, f: Rz.f, r: Rz.rk};
    if (JSON.stringify(W[k]) !== JSON.stringify(v)) {
      W[k] = v;
      mpSave();
    }
  }
  const fotos = MPCFG.fotos[ST.file] || {};
  const alerts = Rz.final
    ? []
    : Rz.nv.filter(L => L.nivel && L.nivel !== 'ok' && (L.tipo !== 'maq' || mpKpiOn(L.nombre)));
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
        return `<div class="mpx-col ${today ? 'today' : ''}"><div class="mpx-ch"><b>${DIA[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}</b>${today ? ' <span class="tag info">hoy</span>' : ''}</div>
        ${cols[i]
          .map(x => {
            const E = saCuentaMP(x) ? SAE[x.est] : SAE.excl;
            return `<div class="mpx-card ${saCuentaMP(x) ? x.est : 'excl'}" title="${esc(x.desc || '')}${x.why ? ' · ' + esc(x.why) : ''}"><div class="mpx-cardh"><span>${esc(x.maq)}</span><span class="tag ${E[1]}">${E[0]}</span></div>
          <div><b>${esc(x.ref)}</b> ${x.op ? `<span class="muted small">OP ${esc(x.op)}</span>` : ''}</div><div class="mpx-pb"><i style="width:${Math.min(100, (x.real / x.plan) * 100).toFixed(0)}%"></i></div>
          <div class="muted small">${fmtN(x.real)} / ${fmtN(x.plan)} · fin ${fdt2(x.pe)}${x.why && x.est !== 'cumple' ? '<br>' + esc(x.why) : ''}</div></div>`;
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
        ? `<div class="mpx-al ok">✓ ${w.w} va bien: ${G.f} incumplidas, se pueden incumplir <b>${G.margen}</b> más sin bajar del ${pctS(G.meta, 0)}.</div>`
        : `<div class="mpx-al ${nvI[G.nivel][1]}">${nvI[G.nivel][0]} <b>Ojo planta</b> · ${saMsgMP(G, w)}</div>`;
  }
  h += alerts
    .filter(L => L.tipo !== 'gen')
    .map(L => `<div class="mpx-al ${nvI[L.nivel][1]}">${nvI[L.nivel][0]} <b>Ojo planta</b> · ${saMsgMP(L, w)}</div>`)
    .join('');
  h += `<div class="block"><div class="blockhead"><h3>${w.w} hasta el corte de la semana (${fdt2(w.b)})</h3><span class="meta">Cada orden se evalúa en su propio corte (su fin programado) · cantidad ±10 % y tiempo: terminó el día de su fin programado · meta ${pctS(MPCFG.meta, 0)}</span></div>
    <div class="scroller" data-id="sa-niv"><table class="xl"><thead><tr class="only"><th>Nivel</th><th>Familia</th><th class="num">Programadas</th><th class="num">✓ Cumplen</th><th class="num">✗ Afectadas</th><th class="num">! En riesgo</th><th class="num">· Pendientes</th><th class="num">S.A al corte</th><th class="num">${Rz.final ? 'S.A final' : 'S.A máximo posible'}</th><th class="num">Si fallan las de riesgo</th><th class="num">Margen</th><th>Estado</th></tr></thead><tbody>
    ${Rz.nv
      .map(L => {
        const off = L.tipo === 'maq' && !mpKpiOn(L.nombre);
        const E = off
          ? ['–', '', 'No afecta']
          : Rz.final
            ? L.n && L.c / L.n >= L.meta
              ? ['✓', 'ok', 'Cumple meta']
              : ['✗', 'late', 'Bajo la meta']
            : nvI[L.nivel] || ['', '', ''];
        return `<tr class="${L.tipo === 'gen' ? 'macro' : ''} ${off ? 'mpx-off' : ''}"><td>${L.tipo === 'maq' ? `<span style="display:inline-block;width:20px"></span>${kpiBoxMP(L.nombre)} ${esc(L.nombre)}` : `<b>${esc(L.nombre)}${L.tipo === 'gen' ? ' · general' : ''}</b>`}</td>
        <td>${L.tipo === 'maq' ? `<input class="mpx-fam" data-fam="${esc(L.nombre)}" value="${esc(mpFam(L.nombre))}" size="12">` : ''}</td><td class="num"><b>${L.n}</b></td><td class="num">${L.c}</td><td class="num" style="color:${L.f ? 'var(--err)' : ''}"><b>${L.f}</b></td><td class="num">${L.rk}</td><td class="num">${L.p}</td>
        <td class="num">${pctS(L.alCorte)}</td><td class="num"><b>${Rz.final ? pctS(L.n ? L.c / L.n : null) : pctS(L.max)}</b></td><td class="num">${Rz.final ? '–' : pctS(L.siRiesgo)}</td><td class="num">${Rz.final ? '–' : L.margen}</td><td><span class="tag ${E[1]}">${E[0]} ${E[2]}</span></td></tr>`;
      })
      .join('')}</tbody></table></div></div>
    <div class="block"><div class="blockhead"><h3>${w.w} día a día</h3><span class="meta">Cada orden en el día de su fin programado</span></div>${board}</div>
    <div class="block"><div class="blockhead"><h3>Detalle de órdenes</h3><span class="meta">Desmarque “Cuenta” para sacar una orden del S.A</span></div><div class="scroller" data-id="sa-det"><table class="xl"><thead><tr class="only"><th>Cuenta</th><th>Estado</th><th>Máquina</th><th>OP</th><th>Referencia</th><th class="num">Programado</th><th>Inicio</th><th>Fin programado</th><th class="num">Real al corte</th><th>Último día real</th><th>Cant.</th><th>Tiempo</th><th>S.A</th><th>Detalle</th><th title="Mover la orden a otra semana o quitarla si es extra">Semana</th></tr></thead><tbody>
    ${
      Rz.rows
        .map(x => {
          const E = saCuentaMP(x) ? SAE[x.est] : SAE.excl;
          return `<tr class="${saCuentaMP(x) ? '' : 'mpx-off'}"><td class="c"><input type="checkbox" data-saoff="${x.uid}" ${x.off ? '' : 'checked'}></td><td><span class="tag ${E[1]}">${E[0]}</span></td><td>${esc(x.maq)}</td><td>${esc(x.op)}</td><td><b>${esc(x.ref)}</b> <span class="muted small">${esc(x.desc || '')}</span></td>
      <td class="num">${fmtN(x.plan)}</td><td>${fdt2(x.ps)}</td><td>${fdt2(x.pe)}</td><td class="num">${fmtN(x.real)}</td><td>${x.last ? fmtD(x.last, false) : '–'}</td><td class="c">${x.cq ? '1' : '0'}</td><td class="c">${x.ct ? '1' : '0'}</td><td class="c"><b>${x.sa}</b></td><td class="small">${esc(x.why || '')}</td><td>${saSemanaMP(x, ws, w)}</td></tr>`;
        })
        .join('') || '<tr><td colspan="15" class="muted">Ninguna orden termina en esta semana.</td></tr>'
    }</tbody></table></div>${saExtraMP(w, Rz.rows)}</div>
    <div class="block"><div class="blockhead"><h3>Semanas del mes</h3><span class="meta">Fotos semanales guardadas</span></div><table class="xl"><thead><tr class="only"><th>Semana</th><th>Estado</th><th class="num">Órdenes</th><th class="num">S.A</th></tr></thead><tbody>
    ${ws
      .map(x => {
        const f = fotos[x.k];
        return `<tr><td><b>${x.w}</b> <span class="muted small">${pad(x.a.getDate())}/${pad(x.a.getMonth() + 1)}–${pad(x.b.getDate())}/${pad(x.b.getMonth() + 1)}</span></td><td>${{cerrada: 'foto guardada', lista: 'cerró · sin foto', curso: 'en curso', futura: 'próxima'}[x.estado]}</td><td class="num">${f ? f.n : ''}</td><td class="num"><b>${f ? pctS(f.n ? f.sa / f.n : null) : ''}</b></td></tr>`;
      })
      .join('')}</tbody></table></div>`;
  $('#sheet').innerHTML = h;
  $$('[data-saw]').forEach(
    b =>
      (b.onclick = () => {
        V.saW = b.dataset.saw;
        render();
      })
  );
  $('#saMeta').onchange = e => {
    const v = parseFloat(String(e.target.value).replace(',', '.'));
    if (v > 0 && v <= 100) {
      MPCFG.meta = v / 100;
      mpSave();
    }
    render();
  };
  $('#saDow').onchange = e => {
    MPCFG.dow = +e.target.value;
    mpSave();
    render();
  };
  $('#saHora').onchange = e => {
    MPCFG.hora = +e.target.value;
    mpSave();
    render();
  };
  if ($('#saFoto'))
    $('#saFoto').onclick = () => {
      const R = Rz.rows.filter(saCuentaMP);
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
      mpSave();
      toast(`Foto semanal de ${w.w} guardada`);
      render();
    };
  // ajustes manuales de la semana
  const A = saAjMP();
  const cw = $('#saCorteW');
  if (cw)
    cw.onchange = () => {
      if (cw.value) A.cortes[w.w] = cw.value;
      else delete A.cortes[w.w];
      mpSave();
      render();
    };
  const cr = $('#saCorteReset');
  if (cr)
    cr.onclick = () => {
      delete A.cortes[w.w];
      mpSave();
      render();
    };
  $$('[data-samv]').forEach(
    s =>
      (s.onchange = () => {
        if (s.value) A.mover[s.dataset.samv] = s.value;
        else delete A.mover[s.dataset.samv];
        for (const k in A.extra) A.extra[k] = A.extra[k].filter(u => u !== s.dataset.samv);
        mpSave();
        render();
      })
  );
  $$('[data-saexdel]').forEach(
    b =>
      (b.onclick = () => {
        A.extra[w.w] = (A.extra[w.w] || []).filter(u => u !== b.dataset.saexdel);
        mpSave();
        render();
      })
  );
  const ea = $('#saExtraAdd');
  if (ea)
    ea.onclick = () => {
      const v = $('#saExtraSel').value;
      if (!v) return;
      (A.extra[w.w] = A.extra[w.w] || []).push(v);
      mpSave();
      render();
    };
  $$('[data-saoff]').forEach(
    c =>
      (c.onchange = () => {
        if (c.checked) delete MPCFG.saOff[c.dataset.saoff];
        else MPCFG.saOff[c.dataset.saoff] = 1;
        mpSave();
        render();
      })
  );
  $$('input.mpx-fam').forEach(
    i =>
      (i.onchange = () => {
        const v = i.value.trim().toUpperCase();
        if (v) MPCFG.fam[mpKey(i.dataset.fam)] = v;
        else delete MPCFG.fam[mpKey(i.dataset.fam)];
        mpSave();
        render();
      })
  );
  bindKpiMP();
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * AJUSTES MANUALES DE LA SEMANA (igual que en los otros programas)
 *    - mover una orden a otra semana: solo cuenta en la semana destino;
 *    - agregar una orden extra: cuenta también en esa semana;
 *    - correr el corte: "producción incluida hasta el día X".
 *    Se guardan en la configuración local (MPCFG.saAj) por archivo.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Celda "Semana": selector para mover la orden o botón para quitarla si es extra. */
function saSemanaMP(x, ws, w) {
  const tag = x.ajuste ? `<span class="tag">${x.ajuste}</span> ` : '';
  if (x.ajuste === 'extra')
    return `${tag}<button class="small" data-saexdel="${x.uid}" title="Quitar de ${w.w}">✕</button>`;
  const cur = saAjMP().mover[x.uid] || '';
  return `${tag}<select data-samv="${x.uid}"><option value="">Automática</option>${ws.map(s => `<option value="${s.w}" ${cur === s.w ? 'selected' : ''}>${s.w}</option>`).join('')}</select>`;
}

/** Selector para agregar a la semana una orden que quedó por fuera. */
function saExtraMP(w, rows) {
  const dentro = new Set(rows.map(x => x.uid));
  const ops = [];
  for (const m of ST.machines)
    for (const o of m.active) if (+o.ref !== PARO_REF && o.kg > 0 && D(o.fin) && !dentro.has(o.uid)) ops.push({m, o});
  if (!ops.length) return '';
  return `<div style="display:flex;gap:8px;align-items:center;padding:8px 10px"><b class="small">＋ Orden extra en ${w.w}</b><select id="saExtraSel">${ops
    .map(
      ({m, o}) =>
        `<option value="${o.uid}">${esc(m.name)} · ${o.op_sap ? 'OP ' + esc(o.op_sap) + ' · ' : ''}ref ${esc(o.ref)} · fin ${fdt2(D(o.fin))}</option>`
    )
    .join(
      ''
    )}</select><button class="small" id="saExtraAdd">Agregar</button><span class="muted small">Cuenta además de su semana automática; para que cuente solo aquí, muévala con “Semana”.</span></div>`;
}
