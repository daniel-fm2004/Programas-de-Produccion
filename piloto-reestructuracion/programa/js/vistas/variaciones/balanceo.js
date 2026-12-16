/**
 * @modulo vistas/variaciones/balanceo.js
 *
 * Balanceo de línea entre máquinas (p. ej. INCO 1 ⇄ INCO 2, FLATPACK 3 ⇄ FLATPACK 4): dos paneles, capacidad
 * dinámica, bloqueo de OP en CTEC y ejecución del balanceo completo.
 *
 * Clase VariacionesBalanceo — métodos: balPool, vbHtml, vbRefresh, balSave, varExecBal
 * Usa:    interfaz/modal.js, interfaz/render.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js,
 *         vistas/ruedas-y-ciclos.js, vistas/variaciones/historico.js, vistas/variaciones/reparto.js,
 *         vistas/variaciones/volumen.js
 */
'use strict';
class VariacionesBalanceo {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * BALANCEO DE LÍNEA
   *    Mover volumen entre dos máquinas que pueden hacer las mismas referencias (p. ej. INCO 1 ⇄ INCO 2,
   *    FLATPACK 3 ⇄ 4).
   *    El usuario escribe ± cajas por orden en los dos paneles; por cada máquina se muestra:
   *       cajas programadas → cajas + Δ
   *       plan de producción (unidades) → plan + Σ(Δ cajas × conteo)
   *       disponible del SR → disponible − Σ(Δ unidades)
   *    Neto del balanceo = suma de Δ unidades de las dos máquinas (idealmente 0).
   *    Restricciones: no se tocan OP en cierre técnico (CTEC), ninguna orden puede quedar por debajo de lo ya
   *    producido y se validan las reglas de rueda de cada máquina. Se crea UNA variación por referencia.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Máquinas que se pueden balancear: las marcadas como balanceables (si hay al menos dos); si no, todas. */
  static balPool() {
    const c = S.maquinas.filter(RuedasCiclos.balOn);
    return c.length >= 2 ? c : S.maquinas;
  }

  /**
   * Dibuja los dos paneles del balanceo y calcula, por máquina, Δ cajas (dC) y Δ unidades (dU = Σ Δ cajas ×
   * conteo). Guarda en UI.vf._bal las validaciones: reglas de rueda violadas, OP en CTEC tocadas, órdenes por
   * debajo de lo producido y número de variaciones a crear.
   */
  static vbHtml() {
    const F = UI.vf;
    const pool = VariacionesBalanceo.balPool();
    F.balQ = F.balQ || {};
    F.balM = (F.balM || []).filter(id => pool.some(m => m.id === id));
    for (const m of pool) if (F.balM.length < 2 && !F.balM.includes(m.id)) F.balM.push(m.id);
    const cajasM = mid =>
      S.ordenes.filter(o => o.maq === mid && o.tipo !== 'paro').reduce((a, o) => a + (+o.cajas || 0), 0);
    const tot = {};
    const viol = [],
      ctec = [],
      bajo = [];
    const panels = F.balM
      .map((mid, i) => {
        const m = Motor.maqById(mid);
        if (!m) return '';
        const L = S.ordenes
          .filter(o => o.maq === mid && o.tipo !== 'paro')
          .sort((a, b) => (C.ord[a.id] || {}).seq - (C.ord[b.id] || {}).seq);
        let dC = 0,
          dU = 0,
          dMin = 0; // minutos de máquina que suma o libera el balanceo
        for (const o of L) {
          const d = +F.balQ[o.id] || 0;
          if (!d) continue;
          dC += d;
          dU += d * ((C.ord[o.id] || {}).conteo || 0); // Δ unidades = Δ cajas × conteo
          const rr = C.ord[o.id] || {};
          if (rr.velReal > 0) dMin += (d * (rr.conteo || 0)) / rr.velReal; // Δ minutos = Δ unidades ÷ velocidad real
        }
        tot[mid] = {dC, dU, dMin};
        const TL = VariacionesVolumen.tiempoLibreMes(mid);
        const vi = VariacionesVolumen.volInfo(mid);
        const cj = cajasM(mid);
        const R = RuedasCiclos.rcReglas(m);
        return `<div class="vb-panel"><div class="vb-ph"><span class="mdot" style="background:${m.color}"></span><select class="inp sm" data-vbm="${i}" style="width:auto;font-weight:600">${pool.map(x => `<option value="${x.id}" ${x.id === mid ? 'selected' : ''} ${F.balM.includes(x.id) && x.id !== mid ? 'disabled' : ''}>${Util.esc(x.nombre)}</option>`).join('')}</select>
          ${R.length ? R.map(x => `<span class="tag warn" title="${Util.esc(x.nota || '')}">📌 ${x.tipo === 'nota' ? Util.esc(x.nota) : `${RC_TIPOS[x.tipo]} ${Util.esc(x.rueda)}`}${x.nota && x.tipo !== 'nota' ? ' · ' + Util.esc(x.nota) : ''}</span>`).join(' ') : '<span class="muted" style="font-size:11px">sin reglas de rueda</span>'}</div>
        <div class="vb-cap"><div><span>Cajas programadas</span><b>${Util.n0(cj)}</b> → <b class="${dC < 0 ? 'neg' : dC > 0 ? 'pos' : ''}">${Util.n0(cj + dC)}</b> <span class="muted">(${dC > 0 ? '+' : ''}${Util.n0(dC)})</span></div>
          <div><span>Plan de producción</span><b>${VariacionesVolumen.MM(vi.pp)}</b> → <b>${VariacionesVolumen.MM(vi.pp + dU)}</b> <span class="muted">MM und</span></div>
          <div title="VOLUMEN: SR − plan de producción, en millones de unidades. No dice si cabe en el tiempo de la máquina."><span>Falta para el SR (volumen)</span>${vi.disp == null ? '<span class="muted">sin SR (agréguelo en Volumen por máquina)</span>' : `${VariacionesVolumen.dispHtml(vi.disp)} → ${VariacionesVolumen.dispHtml(vi.disp - dU)} <span class="muted">MM und</span>${vi.disp - dU < 0 ? ' <span class="tag bad">supera el SR</span>' : ''}`}</div>
          <div title="TIEMPO: minutos disponibles del MOT desde el fin de la última orden hasta el fin del mes. Lo que se agregue en el balanceo consume este tiempo (Δ unidades ÷ velocidad real de cada orden)."><span>Tiempo libre hasta fin de mes</span>${VariacionesVolumen.libreHtml(TL)}${dMin ? ` → <b class="${TL.min - dMin < 0 ? 'neg' : ''}">${TL.min - dMin < 0 ? '−' + Util.fH(dMin - TL.min) : Util.fH(TL.min - dMin)}</b>${TL.min - dMin < 0 ? ' <span class="tag bad">no alcanza el tiempo del mes</span>' : ''}` : ''}</div></div>
        <div class="tscroll" style="max-height:420px"><table class="t vb-t"><thead><tr><th class="l">Referencia · OP</th><th class="l">${RuedasCiclos.rcHasRueda() ? 'Rueda' : 'Ciclo'}</th><th class="l">Estado</th><th>Cajas<div class="muted" style="font-weight:400">producidas</div></th><th>Variación</th><th>Quedan</th></tr></thead><tbody>
        ${
          L.map(o => {
            const r = C.ord[o.id] || {};
            const [et, ec] = RuedasCiclos.ordEstadoTxt(o);
            const ct = RuedasCiclos.isCTEC(o);
            const d = +F.balQ[o.id] || 0;
            const x = RuedasCiclos.rcOf(o.ref);
            const rule = d ? RuedasCiclos.rcPermite(m, o.ref, d) : '';
            const res = (+o.cajas || 0) + d;
            const under = d && res < (r.prodC || 0) - 0.01; // quedaría por debajo de lo ya producido
            if (rule) viol.push(rule + ` · ref ${o.ref}`);
            if (ct && d) ctec.push(o);
            if (under) bajo.push(o);
            return `<tr class="${ct ? 'vb-lock' : ''} ${d ? 'vb-on' : ''}"><td class="l" title="${Util.esc(r.desc || '')}"><span class="muted">${r.seq || ''}.</span> <b>${Util.esc(o.ref)}</b><div class="muted" style="font-size:11px">${o.op ? 'OP ' + Util.esc(o.op) : 'sin OP'}</div></td>
            <td class="l">${x ? Util.esc((RuedasCiclos.rcHasRueda() ? x.rueda : x.ciclo) || '—') : '<span class="muted">—</span>'}</td><td class="l"><span class="tag ${ec}" style="white-space:normal">${Util.esc(et)}</span></td><td>${Util.n0(o.cajas)}<div class="muted" style="font-size:11px">${Util.n1(r.prodC || 0)}</div></td>
            <td>${ct ? '<span class="muted" title="Cierre técnico: no se puede tocar">🔒</span>' : `<input class="inp sm num" style="width:84px" data-vbq="${o.id}" value="${d || ''}" placeholder="±">`}</td>
            <td><b class="${under ? 'neg' : ''}">${d ? Util.n0(res) : ''}</b>${rule ? `<div class="vb-rule" title="${Util.esc(rule)}">⛔ regla de rueda</div>` : ''}${under ? '<div class="vb-rule">por debajo de lo producido</div>' : ''}</td></tr>`;
          }).join('') || '<tr><td colspan="6" class="muted">Sin órdenes en esta máquina.</td></tr>'
        }
        </tbody></table></div></div>`;
      })
      .join('');
    const nV = Object.values(F.balQ).filter(v => +v).length;
    const dUs = Object.values(tot).map(x => x.dU),
      net = dUs.reduce((a, b) => a + b, 0); // neto del balanceo (debería quedar en 0)
    F._bal = {viol, ctec, bajo, nV};
    return `<div class="vb-grid">${panels}</div>
      <div class="vb-sum">${F.balM
        .map(mid => {
          const m = Motor.maqById(mid),
            x = tot[mid] || {dC: 0, dU: 0};
          return `<span><span class="mdot" style="background:${m.color}"></span> ${Util.esc(m.nombre)}: <b>${x.dC > 0 ? '+' : ''}${Util.n0(x.dC)} cj</b> <span class="muted">(${x.dU > 0 ? '+' : ''}${VariacionesVolumen.MM(x.dU)} MM und)</span></span>`;
        })
        .join('')}
        <span>Neto del balanceo: <b class="${Math.abs(net) > 1 ? 'neg' : ''}">${net > 0 ? '+' : ''}${VariacionesVolumen.MM(net)} MM und</b>${Math.abs(net) > 1 ? ' <span class="muted">(no queda en cero)</span>' : ' ✓'}</span>
        <span>Se crearán <b>${nV}</b> ${nV === 1 ? 'variación' : 'variaciones'} (una por referencia: aumentos y disminuciones)</span></div>
      ${viol.length ? `<div class="note warn" style="margin-top:8px"><b>Reglas de rueda:</b> ${viol.map(Util.esc).join('<br>')}<br><label style="display:inline-flex;gap:6px;margin-top:6px"><input type="checkbox" data-vbforce ${F.balForce ? 'checked' : ''}> Registrar de todas formas (queda anotado)</label></div>` : ''}`;
  }

  /** Vuelve a dibujar el balanceo conservando el cursor en el campo que se estaba escribiendo. */
  static vbRefresh(focusId) {
    const el = Util.$('#vbArea');
    if (!el) return;
    const pos = focusId ? (Util.$(`[data-vbq="${focusId}"]`) || {}).selectionStart : null;
    el.innerHTML = VariacionesBalanceo.vbHtml();
    if (focusId) {
      const n = Util.$(`[data-vbq="${focusId}"]`);
      if (n) {
        n.focus();
        try {
          n.setSelectionRange(pos, pos);
        } catch (_) {}
      }
    }
  }

  /**
   * Valida y registra el balanceo: crea una variación por cada orden con Δ ≠ 0, todas unidas por el mismo id de
   * balanceo.
   */
  static balSave(estado) {
    const F = UI.vf;
    VariacionesBalanceo.vbRefresh();
    const B = F._bal || {};
    if (!B.nV) return Util.toast('Indique la variación en cajas de al menos una referencia');
    if (B.ctec.length) return Util.toast('Hay referencias en cierre técnico (CTEC): no se pueden tocar');
    if (B.bajo.length) return Util.toast('Alguna referencia queda por debajo de lo ya producido');
    if (B.viol.length && !F.balForce)
      return Util.toast(
        'El balanceo no cumple las reglas de rueda de la máquina (marque “Registrar de todas formas” si está autorizado)',
        5000
      );
    const bid = Util.uid('b'),
      names = F.balM.map(id => Motor.maqById(id).nombre),
      now = new Date().toISOString();
    const meses = (F.meses && F.meses.length ? F.meses : [S.mes]).slice().sort();
    const vs = [];
    for (const mid of F.balM)
      for (const o of S.ordenes.filter(x => x.maq === mid && x.tipo !== 'paro')) {
        const d = +F.balQ[o.id] || 0;
        if (!d) continue;
        const c = Motor.findCat(o.maq, o.ref);
        vs.push({
          id: Util.uid('v'),
          fecha: F.fecha,
          maq: o.maq,
          ref: o.ref,
          desc: c ? c.desc : '',
          ini: +o.cajas || 0,
          sol: d,
          real: '',
          mesSol: F.mesSol,
          mesImp: meses.map(k => MESES_C[+k.slice(5) - 1]).join(', '),
          mesesImp: meses,
          solicita: F.solicita,
          comPlanta: F.comPlanta || '',
          comPlanner: '',
          causa:
            (F.causa ? F.causa + ' · ' : '') +
            `Balanceo ${names.join(' ⇄ ')}${B.viol.length ? ' (fuera de regla de rueda: ' + B.viol.join('; ') + ')' : ''}`,
          aceptada: estado === 'aceptada' ? 'Sí' : '',
          estado,
          opsTxt: o.op || '',
          reparto: [{id: o.id, op: o.op, maq: o.maq, cajas: d}],
          regla: 'Balanceo de línea',
          creada: now,
          bal: {id: bid, maqs: names}
        });
      }
    for (const v of vs)
      VariacionesHistorico.vhEvent(
        v,
        'registrada',
        `Balanceo ${names.join(' ⇄ ')}: ${v.sol > 0 ? '+' : ''}${Util.n0(v.sol)} cj · ${estado === 'aceptada' ? 'registrada y aceptada' : 'pendiente'}`
      );
    Estado.mutate(() => S.variaciones.push(...vs), `Balanceo registrado: ${vs.length} variaciones`, {
      log: {
        tipo: 'Variaciones',
        desc: `Balanceo ${names.join(' ⇄ ')} (${estado === 'aceptada' ? 'aceptado' : 'pendiente'}): ${vs.map(v => `${Motor.maqById(v.maq).nombre} ${v.op || ''} ref ${v.ref} ${v.sol > 0 ? '+' : ''}${Util.n0(v.sol)}`).join(' · ')}`
      }
    });
    UI.vf = null;
    UI.vtab = 'curso';
    Render.render();
  }

  /** Ejecuta de una vez todas las variaciones ACEPTADAS de un balanceo (bloquea si alguna OP está en CTEC). */
  static varExecBal(bid) {
    const G = S.variaciones.filter(v => v.bal && v.bal.id === bid && VariacionesReparto.varEstado(v) === 'aceptada');
    if (!G.length) return Util.toast('No hay variaciones aceptadas de ese balanceo');
    const items = G.flatMap(v =>
      (v.reparto || []).map(r => ({
        v,
        r,
        o: S.ordenes.find(o => o.id === r.id) || S.ordenes.find(o => r.op && Motor.opKey(o.op) === Motor.opKey(r.op))
      }))
    ).filter(x => x.o);
    const lock = items.filter(x => RuedasCiclos.isCTEC(x.o));
    if (lock.length)
      return Util.toast(
        `No se puede ejecutar: ${lock.map(x => x.o.op || x.o.ref).join(', ')} está en cierre técnico (CTEC)`,
        5000
      );
    Modal.modal({
      title: `Ejecutar balanceo ${G[0].bal.maqs.join(' ⇄ ')}`,
      ok: 'Ejecutar todo',
      body: `<ul>${items.map(({r, o}) => `<li>${Util.esc(Motor.maqById(o.maq).nombre)} · ${o.op ? 'OP ' + Util.esc(o.op) : 'sin OP'} ref ${Util.esc(o.ref)}: ${Util.n0(o.cajas)} → <b>${Util.n0(Math.max(0, (+o.cajas || 0) + r.cajas))}</b> cj</li>`).join('')}</ul>${VariacionesVolumen.volImpactHtml(items.map(({r, o}) => ({o, cajas: r.cajas})))}`,
      onOk: () => {
        const now = new Date(),
          dia = Util.dkey(now);
        const porV = {};
        Estado.mutate(
          () => {
            for (const {v, r, o} of items) {
              const antes = +o.cajas || 0,
                despues = Math.max(0, antes + r.cajas);
              o.cajas = despues;
              o.vars = (o.vars || []).concat([{vid: v.id, dia, delta: despues - antes}]);
              (porV[v.id] = porV[v.id] || []).push({id: o.id, op: o.op, maq: o.maq, ref: o.ref, antes, despues});
            }
            for (const v of G) {
              const cambios = porV[v.id] || [];
              v.estado = 'ejecutada';
              v.aceptada = 'Sí';
              v.ejec = {t: now.toISOString(), cambios};
              v.real = cambios.reduce((a, c) => a + c.despues - c.antes, 0);
              v.ini = cambios.reduce((a, c) => a + c.antes, 0);
            }
          },
          'Balanceo ejecutado',
          {
            log: {
              tipo: 'Variaciones',
              desc: `Balanceo ejecutado ${G[0].bal.maqs.join(' ⇄ ')}: ${items.map(({r, o}) => `${o.op ? 'OP ' + o.op : o.ref} ${r.cajas > 0 ? '+' : ''}${Util.n0(r.cajas)}`).join(' · ')}`
            }
          }
        );
        for (const v of G)
          VariacionesHistorico.vhEvent(
            v,
            'ejecutada',
            (porV[v.id] || [])
              .map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + Util.n0(c.antes) + ' → ' + Util.n0(c.despues) + ' cj')
              .join(' · ') + ' (balanceo)',
            (porV[v.id] || []).reduce((a, c) => a + c.despues - c.antes, 0)
          );
        UI.varHL = {dia};
      }
    });
  }
}
