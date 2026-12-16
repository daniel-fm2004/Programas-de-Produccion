/**
 * @modulo vistas/variaciones/formulario.js
 *
 * Formulario "Programar variación": vista previa del reparto y guardado.
 *
 * Clase VariacionesFormulario — métodos: varFormHtml, varFormPreview, varFormBind, varSave
 * Usa:    interfaz/render.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/movimientos.js,
 *         vistas/variaciones/balanceo.js, vistas/variaciones/historico.js, vistas/variaciones/reparto.js,
 *         vistas/variaciones/volumen.js
 */
'use strict';
class VariacionesFormulario {
  /**
   * Formulario "Programar variación": fecha, máquina, referencia u OP, cajas (+/−), meses que impacta, quién
   * solicita y causa.
   */
  static varFormHtml() {
    const F = (UI.vf = UI.vf || {
      fecha: Util.dkey(new Date()),
      maq: UI.maq !== 'ALL' ? UI.maq : '',
      ref: '',
      cajas: '',
      ops: '',
      solicita: 'SNP',
      causa: '',
      mesSol: MESES_C[new Date().getMonth()],
      mesImp: MESES_C[Estado.mesRef().getMonth()],
      manual: {},
      meses: [S.mes]
    });
    F.meses = F.meses || [S.mes];
    const refs = [
      ...new Set(S.ordenes.filter(o => o.tipo !== 'paro' && (!F.maq || o.maq === F.maq)).map(o => String(o.ref)))
    ];
    const balSw = `<label class="vb-sw ${F.bal ? 'on' : ''}"><input type="checkbox" data-vbon ${F.bal ? 'checked' : ''}> ⇄ Balanceo de línea</label>`;
    if (F.bal)
      return `<section class="card"><div class="card-h"><h3>Nueva variación · balanceo de línea</h3><span class="muted">Se pasa volumen entre máquinas: una disminución en una y un aumento en otra (cada referencia queda como su propia variación)</span><div style="flex:1"></div>${balSw}</div><div class="card-b">
      <div class="frm" style="grid-template-columns:repeat(4,1fr)">
        <div class="fld"><label>Fecha de la solicitud</label><input class="inp" type="date" data-vf="fecha" value="${Util.esc(F.fecha)}"></div>
        <div class="fld"><label>Solicita</label><input class="inp" data-vf="solicita" value="${Util.esc(F.solicita)}"></div>
        <div class="fld"><label>Mes solicita / impacto</label><div style="display:flex;gap:6px"><select class="inp" data-vf="mesSol">${MESES_C.map(m => `<option ${F.mesSol === m ? 'selected' : ''}>${m}</option>`).join('')}</select><select class="inp" data-vf="mesImp">${MESES_C.map(m => `<option ${F.mesImp === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
        <div class="fld"><label>Causa / comentario</label><input class="inp" data-vf="causa" value="${Util.esc(F.causa)}" placeholder="Motivo del balanceo"></div>
        <div class="fld full"><label>Comentarios planta <span class="muted">(los ve el planner)</span></label><input class="inp" data-vf="comPlanta" value="${Util.esc(F.comPlanta || '')}" placeholder="Observaciones de planta sobre la variación"></div>
      </div>
      <div id="vbArea" style="margin-top:14px">${VariacionesBalanceo.vbHtml()}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-act="vfClear">Limpiar</button><button class="btn" data-act="vfSave" data-est="pendiente">Registrar como pendiente</button><button class="btn primary" data-act="vfSave" data-est="aceptada">Registrar y aceptar</button></div>
    </div></section>`;
    return `<section class="card"><div class="card-h"><h3>Nueva variación</h3><span class="muted">Si la referencia corre más de una vez, la app reparte las cajas según la regla y puede ajustarlo a mano</span><div style="flex:1"></div>${balSw}</div><div class="card-b">
      <div class="frm" style="grid-template-columns:repeat(4,1fr)">
        <div class="fld"><label>Fecha de la solicitud</label><input class="inp" type="date" data-vf="fecha" value="${Util.esc(F.fecha)}"></div>
        <div class="fld"><label>Máquina</label><select class="inp" data-vf="maq"><option value="">Todas</option>${S.maquinas.map(m => `<option value="${m.id}" ${F.maq === m.id ? 'selected' : ''}>${Util.esc(m.nombre)}</option>`).join('')}</select></div>
        <div class="fld"><label>Referencia *</label><input class="inp" data-vf="ref" list="vfRefs" value="${Util.esc(F.ref)}" placeholder="p. ej. 203354"><datalist id="vfRefs">${refs.map(r => `<option value="${Util.esc(r)}">${Util.esc((Motor.findCat(F.maq, r) || {}).desc || '')}</option>`).join('')}</datalist></div>
        <div class="fld"><label>Variación (cajas) *</label><input class="inp num" data-vf="cajas" value="${Util.esc(F.cajas)}" placeholder="+3000 o -500"><div class="hint">Positivo aumenta, negativo disminuye.</div></div>
        <div class="fld" style="grid-column:span 2"><label>OP a las que aplica <span class="muted">(opcional)</span></label><input class="inp" data-vf="ops" value="${Util.esc(F.ops)}" placeholder="Vacío = todas las OP de la referencia · varias separadas por coma"></div>
        <div class="fld"><label>Solicita</label><input class="inp" data-vf="solicita" value="${Util.esc(F.solicita)}"></div>
        <div class="fld"><label>Mes solicita / impacto</label><div style="display:flex;gap:6px"><select class="inp" data-vf="mesSol">${MESES_C.map(m => `<option ${F.mesSol === m ? 'selected' : ''}>${m}</option>`).join('')}</select><select class="inp" data-vf="mesImp">${MESES_C.map(m => `<option ${F.mesImp === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
        <div class="fld full"><label>Impacta en los programas de</label><div style="display:flex;gap:16px;flex-wrap:wrap;padding-top:4px">${[
          -1, 0, 1, 2
        ]
          .map(k => VariacionesHistorico.ymAdd(S.mes, k))
          .map(
            k =>
              `<label class="muted" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-vfmes="${k}" ${F.meses.includes(k) ? 'checked' : ''}> ${Util.esc(VariacionesHistorico.ymName(k))}${k === S.mes ? ' (este)' : ''}</label>`
          )
          .join(
            ''
          )}</div><div class="hint">Si la solicitud llega a fin de mes y también aplica al siguiente, marque los dos: la variación aparecerá en el programa del otro mes para traerla y ejecutarla allá.</div></div>
        <div class="fld full"><label>Causa / comentario</label><input class="inp" data-vf="causa" value="${Util.esc(F.causa)}" placeholder="Motivo de la solicitud"></div>
        <div class="fld full"><label>Comentarios planta <span class="muted">(los ve el planner)</span></label><input class="inp" data-vf="comPlanta" value="${Util.esc(F.comPlanta || '')}" placeholder="Observaciones de planta sobre la variación"></div>
      </div>
      <div id="vfPrev" style="margin-top:14px"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-act="vfClear">Limpiar</button><button class="btn" data-act="vfSave" data-est="pendiente">Registrar como pendiente</button><button class="btn primary" data-act="vfSave" data-est="aceptada">Registrar y aceptar</button></div>
    </div></section>`;
  }

  /**
   * Vista previa del reparto: candidatas, regla aplicada, cajas por orden (editables a mano) y aviso si alguna
   * queda por debajo de lo producido o si lo asignado no suma el total.
   */
  static varFormPreview() {
    const F = UI.vf,
      el = Util.$('#vfPrev');
    if (!el) return;
    const tot = Util.parseNum(F.cajas);
    if (!F.ref && !F.ops) {
      el.innerHTML = `<div class="note">Escriba la referencia (o las OP) y la cantidad para ver a qué órdenes se asigna.</div>`;
      return;
    }
    const {list} = VariacionesReparto.varCandidates(F.maq, F.ref, F.ops);
    if (!list.length) {
      el.innerHTML = `<div class="note warn">No hay órdenes programadas ${F.ops ? 'con esas OP' : `de la referencia ${Util.esc(F.ref)}${F.maq ? ' en ' + Util.esc(Motor.maqById(F.maq).nombre) : ''}`}. Puede registrarla igual y programarla después en Movimientos.</div>`;
      return;
    }
    const rp = VariacionesReparto.varReparto(list, isNaN(tot) ? 0 : tot);
    const asig = {};
    for (const it of rp.items) asig[it.id] = it.cajas;
    for (const [id, v] of Object.entries(F.manual || {})) if (list.some(o => o.id === id)) asig[id] = v;
    const sum = list.reduce((a, o) => a + (+asig[o.id] || 0), 0);
    el.innerHTML = `<div class="note" style="margin-bottom:8px">${Util.esc(rp.regla || 'Indique la cantidad.')}${Object.keys(F.manual || {}).length ? ' <b>Reparto ajustado a mano.</b> <button class="btn sm" data-act="vfAuto">Volver al reparto automático</button>' : ''}</div>
      <table class="t"><thead><tr><th class="l">Máquina</th><th class="l">#</th><th class="l">OP</th><th class="l">Referencia</th><th>Cajas actuales</th><th>Cajas producidas</th><th class="l">Estado</th><th>Variación asignada</th><th>Cajas resultantes</th></tr></thead><tbody>
      ${list
        .map(o => {
          const r = C.ord[o.id],
            a = +asig[o.id] || 0;
          const st = VariacionesReparto.ordStarted(o);
          return `<tr><td class="l"><span class="mdot" style="background:${Motor.maqById(o.maq).color};margin-right:6px"></span>${Util.esc(Motor.maqById(o.maq).nombre)}</td><td class="l">${r.seq}</td><td class="l">${Util.esc(o.op) || '<span class="muted">sin OP</span>'}</td><td class="l">${Util.esc(o.ref)}</td>
          <td>${Util.n0(o.cajas)}</td><td>${Util.n1(r.prodC)}</td><td class="l">${st ? '<span class="tag info">En producción</span>' : '<span class="tag">Por producir</span>'}</td>
          <td><input class="inp sm num" style="width:100px" data-vfm="${o.id}" value="${a || ''}"></td><td><b style="color:${a && (+o.cajas || 0) + a < r.prodC ? 'var(--bad)' : 'inherit'}">${Util.n0(Math.max(0, (+o.cajas || 0) + a))}</b></td></tr>`;
        })
        .join('')}
      <tr class="total"><td class="l" colspan="7">Total asignado</td><td>${Util.n0(sum)}</td><td>${!isNaN(tot) && Math.abs(sum - tot) > 0.01 ? `<span class="tag warn">difiere de lo solicitado (${Util.n0(tot)})</span>` : ''}</td></tr></tbody></table>${VariacionesVolumen.volImpactHtml(list.map(o => ({o, cajas: +asig[o.id] || 0})))}`;
  }

  /** Conecta el formulario (por ahora solo dibuja la vista previa). */
  static varFormBind(main) {
    VariacionesFormulario.varFormPreview();
  }

  /**
   * Valida y guarda la variación (pendiente o aceptada) con su reparto, y registra el evento en el histórico.
   */
  static varSave(estado) {
    const F = UI.vf;
    const tot = Util.parseNum(F.cajas);
    if (!F.ref && !F.ops) return Util.toast('Indique la referencia o las OP');
    if (isNaN(tot) || !tot) return Util.toast('Indique la variación en cajas');
    const {list} = VariacionesReparto.varCandidates(F.maq, F.ref, F.ops);
    const rp = VariacionesReparto.varReparto(list, tot);
    const asig = {};
    for (const it of rp.items) asig[it.id] = it.cajas;
    for (const [id, v] of Object.entries(F.manual || {})) if (list.some(o => o.id === id)) asig[id] = v;
    const reparto = list.filter(o => +asig[o.id]).map(o => ({id: o.id, op: o.op, maq: o.maq, cajas: +asig[o.id]}));
    const ref = F.ref || (list[0] && list[0].ref) || '',
      maq = F.maq || (list[0] && list[0].maq) || '';
    const c = Motor.findCat(maq, ref);
    const v = {
      id: Util.uid('v'),
      fecha: F.fecha,
      maq,
      ref,
      desc: c ? c.desc : '',
      ini: list.reduce((a, o) => a + (+o.cajas || 0), 0),
      sol: tot,
      real: '',
      mesSol: F.mesSol,
      mesImp: F.mesImp,
      solicita: F.solicita,
      causa: F.causa,
      comPlanta: F.comPlanta || '',
      comPlanner: '',
      aceptada: estado === 'aceptada' ? 'Sí' : '',
      estado,
      opsTxt: F.ops,
      reparto,
      regla: Object.keys(F.manual || {}).length ? 'Reparto ajustado a mano' : rp.regla,
      creada: new Date().toISOString(),
      mesesImp: (F.meses && F.meses.length ? F.meses : [S.mes]).slice().sort()
    };
    if (v.mesesImp.length) v.mesImp = v.mesesImp.map(k => MESES_C[+k.slice(5) - 1]).join(', ');
    VariacionesHistorico.vhEvent(
      v,
      'registrada',
      `${tot > 0 ? '+' : ''}${Util.n0(tot)} cj · ${estado === 'aceptada' ? 'registrada y aceptada' : 'pendiente'} · impacta ${v.mesesImp.map(VariacionesHistorico.ymName).join(', ')} · ${reparto.map(r => (r.op ? 'OP ' + r.op : 'sin OP') + ' ' + (r.cajas > 0 ? '+' : '') + Util.n0(r.cajas)).join(', ') || 'sin órdenes en el programa'}`
    );
    Estado.mutate(() => S.variaciones.push(v), 'Variación registrada', {
      log: {
        tipo: 'Variaciones',
        desc: `Variación ${estado === 'aceptada' ? 'registrada y aceptada' : 'registrada'}: ref ${ref} ${tot > 0 ? '+' : ''}${Util.n0(tot)} cj · ${reparto.map(r => (r.op ? 'OP ' + r.op : 'sin OP') + ' ' + (r.cajas > 0 ? '+' : '') + Util.n0(r.cajas)).join(', ') || 'sin órdenes asignadas'}`,
        maq
      }
    });
    UI.vf = null;
    UI.vtab = 'curso';
    Render.render();
  }
}
