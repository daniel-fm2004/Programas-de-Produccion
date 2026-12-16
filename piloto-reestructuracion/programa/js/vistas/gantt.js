/**
 * @modulo vistas/gantt.js
 *
 * Pestaña GANTT: barras por máquina y día, plan vs real, origen del plan (Excel o app).
 *
 * Clase Gantt — métodos: renderGantt, planSrcTag, fM, ckMark, mesLabel
 * Usa:    datos-sap/mb51.js, interfaz/render.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js,
 *         vistas/cumplimiento.js, vistas/mot.js, vistas/variaciones/resaltado.js
 */
'use strict';
class Gantt {
  /**
   * Pestaña GANTT. Por cada máquina visible dibuja una tarjeta con:
   *   - resumen: órdenes, cajas programadas y producidas, ocupación (minutos usados ÷ disponibles) y fin del
   *     programa;
   *   - una fila "Prog" y una fila "Real" por orden, con una columna por día;
   *   - filas de totales: unidades programadas, unidades reales y cumplimiento diario.
   * Colores de la fila Real: "ok" si el real queda a ±10 % del plan del día (o lo supera), "lo" si queda por
   * debajo.
   */
  static renderGantt(main) {
    const N = S.dias,
      ti = Render.todayIdx();
    const g = UI.groups;
    let h = `<div class="page-title">
      <h2>Gantt de producción</h2><span class="sub">${Util.esc(Gantt.mesLabel())} · inicio ${Util.fdt(Motor.startDate())} · ${N} días</span>
      <div class="hspacer" style="flex:1"></div>
      <div class="toolbar no-print">
        <span class="muted">Columnas:</span>
        <div class="seg">
          <button data-grp="prev" class="${g.prev ? 'on' : ''}">Previsto</button>
          <button data-grp="real" class="${g.real ? 'on' : ''}">Real</button>
          <button data-grp="ind" class="${g.ind ? 'on' : ''}">Indicadores</button>
        </div>
        <button class="btn" data-act="addOrder">＋ Orden</button>
      </div></div>
      <div class="legend" style="margin:-4px 0 12px">
        ${S.maquinas.map(m => `<span><i style="background:${m.color}"></i>${Util.esc(m.nombre)}</span>`).join('')}
        <span><i style="background:var(--prio)"></i>Prioridad fabricación</span>
        <span><i style="background:var(--ensayo)"></i>Ensayo / 1ra producción</span>
        <span><i style="background:var(--mant)"></i>Mantenimiento</span>
        <span><i style="background:repeating-linear-gradient(45deg,#db2777 0 2px,#fff 2px 4px)"></i>Día con cambio de referencia</span>
        <span><b style="color:#1d4ed8">123</b>&nbsp;Real desde ZP11N</span>
        <span><b style="color:#8a4b00">123</b>&nbsp;Real digitado</span>
        <span><span class="vbadge">VAR</span>&nbsp;OP con variación ejecutada</span>
        ${S.zpMeta ? `<span class="tag info" data-act="zpfiles" style="cursor:pointer" title="Ver archivos cargados">ZP11N: ${Util.esc(S.zpMeta.archivo)} · ${Util.esc(S.zpMeta.fecha)}</span>` : `<span class="tag">Sin ZP11N cargada en ${Util.esc(Estado.mesNombre(S.mes))}</span>`}
      </div>${VariacionesResaltado.varBanner()}`;
    for (const m of Render.visMaqs()) {
      const M = C.maq[m.id];
      // ocupación = minutos ocupados (cambios + producción + paros) ÷ minutos disponibles del mes
      const occ = M.capTot ? M.usedTot / M.capTot : 0;
      h += `<section class="card"><div class="card-h">
        <h3><span class="mdot" style="background:${m.color}"></span>${Util.esc(m.nombre)}</h3>
        <div class="stats"><span>Órdenes <b>${M.n}</b>${M.nParos ? ` <span class="muted">+ ${M.nParos} paro${M.nParos > 1 ? 's' : ''}</span>` : ''}</span><span>Cajas prog. <b>${Util.n0(M.cajas)}</b></span><span>Cajas prod. <b>${Util.n0(M.prodC)}</b></span>
        <span>Ocupación <b>${Util.pct(occ)}</b> <span class="occ"><i style="width:${Math.min(100, occ * 100)}%"></i></span></span>
        <span>Fin programa <b>${M.overflow ? '<span class="tag bad">excede horizonte</span>' : M.fin ? Util.fdt(M.fin) : '–'}</b></span>${Gantt.planSrcTag(M)}</div>
        <div style="flex:1"></div><button class="btn sm no-print" data-act="addOrder" data-m="${m.id}">＋ Orden</button></div>
        ${Mot.paroChips(m.id)}
        <div class="gwrap"><table class="g ${g.prev ? '' : 'hide-prev'} ${g.real ? '' : 'hide-real'} ${g.ind ? '' : 'hide-ind'}">
        <thead>
        <tr class="r1"><th class="gi stk c0"></th><th class="gi stk c1"></th><th class="gi stk c2"></th><th class="gi" style="text-align:left">Información OP</th>
          <th class="gp gcol-prev" colspan="5">Desempeño previsto</th><th class="gr gcol-real" colspan="5">Desempeño real</th><th class="gn gcol-ind" colspan="4">Indicadores</th>
          <th class="gi"></th><th class="gg" colspan="${N}" style="text-align:left">Gantt producción (cajas)</th></tr>
        <tr class="r2"><th class="stk c0">#</th><th class="stk c1">Orden de producción</th><th class="stk c2">Referencia</th><th style="text-align:left">Descripción</th>
          <th class="num gcol-prev">Cajas prog</th><th class="num gcol-prev">Unidades</th><th class="num gcol-prev">Duración (días)</th><th class="gcol-prev">Inicio</th><th class="gcol-prev">Fin</th>
          <th class="num gcol-real">Cajas prod</th><th class="num gcol-real">Unidades</th><th class="num gcol-real">Duración real</th><th class="gcol-real">Inicio real</th><th class="gcol-real">Fin real</th>
          <th class="num gcol-ind">Diferencia</th><th class="gcol-ind">Cumpl. prod.</th><th class="gcol-ind">Cumpl. tiempo</th><th class="gcol-ind">Razón incumplimiento</th><th></th>
          ${Array.from({length: N}, (_, d) => {
            const ds = Motor.dayStart(d),
              we = ds.getDay() === 0 || ds.getDay() === 6;
            return `<th class="day ${we ? 'we' : ''} ${d === ti ? 'today' : ''} ${Motor.inMonth(d) ? '' : 'out'}">${Util.pad(ds.getDate())}<br><span style="font-weight:400">${DOW[ds.getDay()]}</span></th>`;
          }).join('')}</tr>
        <tr class="r3"><th class="stk c0"></th><th class="stk c1"></th><th class="stk c2"></th><th style="text-align:left">Horas disponibles</th>
          <th class="gcol-prev" colspan="5"></th><th class="gcol-real" colspan="5"></th><th class="gcol-ind" colspan="4"></th><th></th>
          ${Array.from({length: N}, (_, d) => {
            const cap = M.cap[d],
              p = Motor.dayParos(m.id, d),
              e = Motor.dayCfg(m.id, d);
            const tt = e && e.paros ? e.paros.map(x => x.motivo + ': ' + Util.fH(x.min)).join('\n') : '';
            return `<th class="day ${d === ti ? 'today' : ''}" style="${cap <= 0 ? 'background:repeating-linear-gradient(45deg,#f1d3d2 0 3px,#fbeaea 3px 6px);color:#c4312f' : p ? 'background:#fdeceb;color:#c4312f' : ''}" title="${Util.esc(tt)}" data-act="editDay" data-m="${m.id}" data-d="${d}">${(cap / 60).toFixed(cap % 60 ? 1 : 0).replace('.', ',')}${p ? `<span class="pm">${Util.esc(Mot.paroMotivoDia(m.id, d))}</span>` : ''}</th>`;
          }).join('')}</tr>
        </thead><tbody>`;
      const list = S.ordenes.filter(o => o.maq === m.id);
      if (!list.length)
        h += `<tr><td colspan="${19 + N}" class="muted" style="padding:18px;text-align:center">Sin órdenes programadas. Use “＋ Orden”.</td></tr>`;
      for (const o of list) {
        const r = C.ord[o.id],
          paro = o.tipo === 'paro';
        const warn = r.warn.length ? ` <span class="warnic" title="${Util.esc(r.warn.join('\n'))}">⚠</span>` : '';
        const col = Render.typeColor(o, m);
        const vhl = VariacionesResaltado.varHLMatch(o);
        h += `<tr class="rp ${o.vars ? 'gvar' : ''} ${vhl ? 'gvhl' : ''}">
          <td class="stk c0" rowspan="2" style="box-shadow:inset 3px 0 0 ${col}${o.vars ? ',inset -3px 0 0 #f59e0b' : ''}"><b>${r.seq}</b></td>
          <td class="stk c1 opc" rowspan="2">${paro ? '<span class="muted" style="padding:0 6px">—</span>' : `<input data-op="${o.id}" value="${Util.esc(o.op)}" placeholder="sin OP" title="Orden de producción (opcional)">`}</td>
          <td class="stk c2" rowspan="2"><b>${paro ? 'PARO' : Util.esc(o.ref)}</b></td>
          <td class="desc" rowspan="2" title="${Util.esc(r.desc)}">${o.tipo !== 'normal' ? `<span class="ordtype" style="background:${col}"></span>` : ''}${Util.esc(r.desc)}${VariacionesResaltado.varBadge(o)}${warn}</td>
          <td class="num gcol-prev" rowspan="2"><b>${paro ? '' : Util.n0(o.cajas)}</b></td>
          <td class="num gcol-prev" rowspan="2">${paro ? '' : Util.n0(r.units)}</td>
          <td class="num gcol-prev" rowspan="2">${r.durDias != null ? Util.n2(r.durDias) : ''}</td>
          <td class="gcol-prev" rowspan="2">${Util.fdt(r.start)}</td>
          <td class="gcol-prev" rowspan="2">${r.end ? Util.fdt(r.end) : r.overflowMin ? '<span class="tag bad">fuera</span>' : ''}</td>
          <td class="num gcol-real" rowspan="2">${r.hasReal ? Util.n1(r.prodC) : '<span class="muted">0</span>'}</td>
          <td class="num gcol-real" rowspan="2">${r.hasReal ? Util.n0(r.prodU) : ''}</td>
          <td class="num gcol-real" rowspan="2">${r.durReal != null ? Util.n2(r.durReal) : ''}</td>
          <td class="gcol-real" rowspan="2" title="${Mb51.fechaTip(r)}">${r.realStart ? (r.realEst ? '~' : '') + Util.fdt(r.realStart) : ''}</td>
          <td class="gcol-real" rowspan="2" title="${Mb51.fechaTip(r)}">${r.realEnd ? (r.realEst ? '~' : '') + Util.fdt(r.realEnd) : ''}</td>
          <td class="num gcol-ind ${r.dif > 0 && r.hasReal ? 'bad' : ''}" rowspan="2">${paro ? '' : Util.n1(r.dif)}</td>
          <td class="gcol-ind" rowspan="2" style="text-align:center">${paro ? '' : Gantt.ckMark(r.cumpProd, r.hasReal)}</td>
          <td class="gcol-ind" rowspan="2" style="text-align:center">${paro ? '' : Gantt.ckMark(r.cumpTiempo, r.hasReal)}</td>
          <td class="gcol-ind rz" rowspan="2">${paro ? '' : `<select data-rz="${o.id}">${Render.razonOptions(o.razon)}</select>`}</td>
          <td class="lbl">Prog</td>
          ${Array.from({length: N}, (_, d) => {
            const v = r.planC[d],
              su = r.setup[d],
              pr = r.paroDay[d];
            const cls = `day ${d === ti ? 'today' : ''} ${Motor.inMonth(d) ? '' : 'out'}`;
            if (pr > 0)
              return `<td class="${cls} pl paro" title="${Util.esc(r.desc)} · ${Util.fH(pr)}">${o.nota && o.nota !== 'Paro programado' ? `<span class="pm">${Util.esc(o.nota)}</span>` : 'PARO'}</td>`;
            if (r.negDay && r.negDay[d] > 0)
              return `<td class="${cls} pl paroneg" title="${Util.esc(r.desc)} · paro negativo: devuelve ${Util.fH(r.negDay[d])} y adelanta la secuencia">−${Util.fH(r.negDay[d]).replace(' h', '')}h</td>`;
            if (v > 0.0001 || su > 0) {
              const tt = `${o.op ? 'OP ' + o.op + ' · ' : ''}${o.ref} · ${Util.n1(v)} cj (${Util.n0(r.planU[d])} und)${su ? '\nCambio: ' + Util.fH(su) : ''}`;
              return `<td class="${cls} pl ${su ? 'setup' : ''}" style="background:${col}" title="${Util.esc(tt)}">${v > 0.0001 ? Util.n1(v) : ''}</td>`;
            }
            return `<td class="${cls}"></td>`;
          }).join('')}
        </tr><tr class="rr"><td class="lbl">Real</td>
          ${Array.from({length: N}, (_, d) => {
            if (paro) return `<td class="day ${d === ti ? 'today' : ''}"></td>`;
            const v = r.realC[d],
              src = r.realSrc[d],
              p = r.planC[d];
            let st = '';
            // cumple si el real está a ±10 % del plan del día o lo supera
            if (v > 0 && p > 0) st = Math.abs(v / p - 1) <= 0.1 || v > p ? 'ok' : 'lo';
            return `<td class="day rc ${src} ${st} ${d === ti ? 'today' : ''}"><input data-rc="${o.id}" data-d="${d}" ${Util.fxAttr(o, d, v)} value="${v ? Util.n1(v) : src === 'neg' ? Util.n1(r.realN[d]) : ''}" title="${Util.fxTitle(o, d, v)}${src === 'neg' ? (Motor.cvpNeto() ? 'Reversión en SAP (ZP11N): se resta de lo producido' : 'Reversión en SAP (ZP11N): no se resta (solo informativa)') : src === 'zp' ? 'Desde ZP11N (escriba para sobrescribir)' : src === 'man' ? 'Digitado manualmente (borre para volver a ZP11N)' : 'Digite cajas producidas'}"></td>`;
          }).join('')}
        </tr>`;
      }
      // totales
      const pl = M.planU,
        re = M.realU;
      const sumP = pl.reduce((a, b) => a + b, 0),
        sumR = re.reduce((a, b) => a + b, 0);
      h += `<tr class="tot"><td class="stk c0"></td><td class="stk c1"><b>TOTAL</b></td><td class="stk c2"></td><td>Unidades programadas</td>
        <td class="num gcol-prev">${Util.n0(M.cajas)}</td><td class="num gcol-prev">${Util.n0(sumP)}</td><td class="gcol-prev" colspan="3"></td>
        <td class="num gcol-real">${Util.n1(M.prodC)}</td><td class="num gcol-real">${Util.n0(sumR)}</td><td class="gcol-real" colspan="3"></td>
        <td class="gcol-ind" colspan="4"></td><td class="lbl">Prog</td>
        ${pl.map((v, d) => `<td class="day num ${d === ti ? 'today' : ''}" style="font-size:10.5px">${v ? Util.n0(v / 1000) + 'k' : ''}</td>`).join('')}</tr>
        <tr class="tot"><td class="stk c0"></td><td class="stk c1"></td><td class="stk c2"></td><td>Unidades reales</td>
        <td class="gcol-prev" colspan="5"></td><td class="gcol-real" colspan="5"></td><td class="gcol-ind" colspan="4"></td><td class="lbl">Real</td>
        ${re.map((v, d) => `<td class="day num ${d === ti ? 'today' : ''}" style="font-size:10.5px">${v ? Util.n0(v / 1000) + 'k' : ''}</td>`).join('')}</tr>
        <tr class="tot pct"><td class="stk c0"></td><td class="stk c1"></td><td class="stk c2"></td><td>Cumplimiento diario (±10%)</td>
        <td class="gcol-prev" colspan="5"></td><td class="gcol-real" colspan="5"></td><td class="gcol-ind" colspan="4"></td><td class="lbl">%</td>
        ${pl
          .map((v, d) => {
            if (!v || !re[d]) return `<td class="day ${d === ti ? 'today' : ''}"></td>`;
            // cumplimiento del día = unidades reales ÷ unidades programadas; verde si queda entre 90 % y 110 %
            const p = re[d] / v;
            const ok = Math.abs(p - 1) <= 0.1;
            return `<td class="day ${ok ? 'ok' : 'bad'} ${d === ti ? 'today' : ''}" style="font-size:10.5px">${Math.round(p * 100)}%</td>`;
          })
          .join('')}</tr>`;
      h += `</tbody></table></div></section>`;
    }
    h += `<div class="foot">Doble clic no es necesario: escriba directamente en la fila “Real”. Clic en las horas disponibles para registrar paros. Los cambios se guardan automáticamente en este navegador; use “Guardar” para el archivo.</div>`;
    main.innerHTML = h;
    // sincronizar scroll horizontal entre máquinas
    const ws = Util.$$('.gwrap', main);
    ws.forEach(w =>
      w.addEventListener('scroll', () => {
        if (w._sync) return;
        ws.forEach(o => {
          if (o !== w) {
            o._sync = true;
            o.scrollLeft = w.scrollLeft;
            o._sync = false;
          }
        });
      })
    );
  }

  /**
   * Etiqueta que dice de dónde sale el plan de la máquina: del Excel (por orden o solo total diario) o
   * calculado por la app.
   */
  static planSrcTag(M) {
    return (
      {
        excel:
          '<span class="tag info" title="Plan diario y fechas tomados del Excel importado. Si cambia la secuencia, la app lo recalcula.">Plan del Excel</span>',
        'excel-tot':
          '<span class="tag info" title="Totales diarios del Excel; el reparto por orden lo calcula la app.">Plan del Excel (totales)</span>',
        'app-mod':
          '<span class="tag warn" title="La secuencia, cantidades o disponibilidad cambiaron respecto al Excel importado; el plan se recalcula como la hoja SECUENCIA del Excel: orden por orden, primero el tiempo de cambio (familia o referencia) y luego la producción con los minutos disponibles del día × velocidad real.">Plan recalculado (lógica SECUENCIA)</span>' +
          (M.id && S.planX && S.planX[M.id] && S.planX[M.id].base
            ? ` <button class="btn sm" data-act="restorePX" data-m="${M.id}" title="Volver a la secuencia y el plan del Excel">↺ Restaurar plan del Excel</button>`
            : ''),
        app:
          S.planFuente === 'app'
            ? '<span class="tag" title="Configuración → Fuente del plan = cálculo de la app: el plan, las fechas y los cambios salen de DATOS, MOVIMIENTOS y el MOT, sin usar el GANTT del Excel.">Cálculo de la app</span>'
            : ''
      }[M.planSrc] || ''
    );
  }

  /** Unidades en millones con 2 decimales (3 si es menos de un millón). Ej.: 1.234.567 → "1,23". */
  static fM(v) {
    const m = (v || 0) / 1e6,
      dd = Math.abs(m) < 1 ? 3 : 2;
    return m.toLocaleString('es-CO', {minimumFractionDigits: dd, maximumFractionDigits: dd});
  }

  /** Marca ✓ / ✗ (o "–" si todavía no hay dato) para cumplimiento en cantidad o tiempo. */
  static ckMark(v, has) {
    return !has
      ? '<span class="muted">–</span>'
      : v
        ? '<span class="ck ok" title="Cumple">✓ 1</span>'
        : '<span class="ck no" title="No cumple">✗ 0</span>';
  }

  /** Nombre del mes del programa: "Diciembre 2026". */
  static mesLabel() {
    const d = Estado.mesRef();
    return MES[d.getMonth()].replace(/^./, c => c.toUpperCase()) + ' ' + d.getFullYear();
  }
}
