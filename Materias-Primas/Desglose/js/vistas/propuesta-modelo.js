/**
 * js/vistas/propuesta-modelo.js
 *
 * Clase Propuesta: hoja Propuesta de secuencia (resultado del modelo por máquina).
 */
'use strict';

class Propuesta {
  /** Hoja Propuesta de secuencia. */
  static renderProp() {
    const SIG = V.prop && V.prop.sig && MesSiguiente.actual ? MesSiguiente.actual : null;
    const P = SIG ? SIG.prop : ST.propuesta,
      corteDef = Interfaz.isoDay(ST.cumpl && ST.cumpl.cutoff) || Interfaz.dayKey(new Date(Date.now() - 864e5));
    V.prop = V.prop || {corte: corteDef, maq: null, dias: 7};
    const POL = ModeloRL.politica();
    if (!V.prop.modelo) V.prop.modelo = POL ? 'rl' : 'app';
    if (V.prop.modelo === 'rl' && !POL) V.prop.modelo = 'app';
    Interfaz.$('#toolbar').innerHTML =
      `<label class="small">Corte <input type="date" id="propCorte" value="${V.prop.corte}" title="Lo producido hasta este día ya se descuenta de cada pedido"></label>
      <label class="small">Horizonte <select id="propDias">${[
        [7, '7 días'],
        [14, '14 días'],
        ['mes', 'Hasta fin de mes']
      ]
        .map(([d, t]) => `<option value="${d}" ${String(V.prop.dias) === String(d) ? 'selected' : ''}>${t}</option>`)
        .join('')}</select></label>
      <label class="small">Modelo <select id="propMod" title="Heurística de la app: reglas de prioridad y capacidad. Red + RL: capa de memoria GRU + agente PPO con máscara de acciones (necesita una política entrenada)."><option value="app" ${V.prop.modelo === 'app' ? 'selected' : ''}>Heurística de la app</option><option value="rl" ${V.prop.modelo === 'rl' ? 'selected' : ''} ${POL ? '' : 'disabled'}>Red + RL (GRU · PPO)${POL ? '' : ' · sin política'}</option></select></label>
      <button id="propGen" class="primary" title="Arma la secuencia con lo cargado: GANTT, MOVIMIENTOS, DATOS, MOT y PEDIDOS CLIENTES">Generar propuesta</button>
      <button id="propSig" title="Propuesta de todo el mes siguiente, para crear con ella el programa nuevo">Proponer ${Interfaz.esc(MesSiguiente.nombreMes(MesSiguiente.fechas(Engine.S.plan).origen))}</button>
      <span class="grow"></span>
      ${P ? `<span class="small muted">${Interfaz.esc(P.archivo || '')} · ${Interfaz.fmtD(P.generado)}</span>` : ''}`;
    Interfaz.$('#propCorte').onchange = e => (V.prop.corte = e.target.value || corteDef);
    Interfaz.$('#propDias').onchange = e => (V.prop.dias = e.target.value === 'mes' ? 'mes' : +e.target.value || 7);
    Interfaz.$('#propMod').onchange = e => (V.prop.modelo = e.target.value);
    Interfaz.$('#propGen').onclick = async () => {
      Interfaz.busy('Armando la propuesta de secuencia…');
      await new Promise(r => setTimeout(r, 30));
      try {
        Interfaz.setState(Engine.generarPropuesta(V.prop.corte, V.prop.dias, V.prop.modelo));
        Interfaz.toast(V.prop.modelo === 'rl' ? 'Propuesta generada con la red + RL' : 'Propuesta generada con los datos del programa');
      } catch (e) {
        Interfaz.toast(e.message, true);
      } finally {
        Interfaz.busy(null);
      }
    };

    Interfaz.$('#propSig').onclick = async () => {
      Interfaz.busy('Preparando el mes siguiente…');
      try {
        const cal = await MesSiguiente.leerCalendario();
        const pj = await MesSiguiente.preparar(Engine.S.plan, cal);
        const prop = MesSiguiente.proponer(pj, V.prop.modelo);
        MesSiguiente.actual = {pj, prop};
        V.prop.sig = true;
        V.prop.maq = null;
        Interfaz.render();
        Interfaz.toast(`Propuesta de ${pj._sig.mes}: revísela y, si está bien, cree el programa nuevo`);
      } catch (e) {
        Interfaz.toast(e.message, true);
      } finally {
        Interfaz.busy(null);
      }
    };
    if (P && P.modo === 'inicio' && !SIG) V.prop.sig = false;

    const ev = POL && POL.evaluacion;
    const avanzado = `<details class="feedhelp propadv"><summary><b>Modelo avanzado: red + aprendizaje por refuerzo</b> · ${
      POL
        ? `política del ${Interfaz.esc(String(POL.generado || '').slice(0, 10))}${ev ? ` · ${ev.cortes} cortes · ${Interfaz.fmtN(ev.mejora_pct, 1)} % menos costo que la regla base en el simulador` : ''}`
        : 'sin política cargada'
    }</summary>
      <div class="rlbox">
        <div class="rlcapas">
          <div><b>1 · Memoria (GRU)</b><span>Lee los últimos 14 días de cada máquina (MOT, plan, real, cumplimiento y atraso acumulado) y entrega un vector de contexto.</span></div>
          <div><b>2 · Decisión (PPO)</b><span>Cada vez que una máquina queda libre, puntúa las órdenes candidatas y escoge la siguiente.</span></div>
          <div><b>3 · Robustez (máscara)</b><span>Cerradas, máquina no permitida, sin capacidad, falta de MP, lo que le quitaría capacidad a lo planeado, lo que dejaría por fuera otra planeada o pasaría por encima de un paro: probabilidad 0. Además, cada propuesta se compara con la regla base y se entrega la de menor costo.</span></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">
          <button id="rlExp" title="Estado al corte para entrenar (un archivo por semana)">Exportar estado para entrenar</button>
          <button id="rlLoad" class="primary">Cargar política entrenada…</button><input type="file" id="rlFile" accept=".json" hidden>
          ${POL ? '<button id="rlDel">Quitar política</button>' : ''}
        </div>
        <div class="small muted">Entrenamiento (en el PC, con Python y numpy): <code>python modelo_rl_mp.py entrenar --estados estado_rl_*.json --salida politica_mp.json</code>. Con más cortes (semanas distintas) la política aprende mejor.</div>
      </div>`;
    const fuentes = `<div class="propsteps">
        <div class="pstep"><span class="pn">1</span><div><b>Primero lo planeado</b><div class="small muted">La secuencia de MOVIMIENTOS / GANTT. Con lo producido hasta el corte separa las completas, la que está en curso (la última con producción real: queda fija de primera) y las que faltan. Las anteriores a la que está en curso que no llegaron al 95 % se dan por cerradas.</div></div></div>
        <div class="pstep"><span class="pn">2</span><div><b>Calcula las fechas en el orden del GANTT</b><div class="small muted">Lo planeado sigue en su orden, desde el corte, con el MOT de cada día, la velocidad de DATOS y los cambios (60 min de semielaborado, 90 si cambia el gramaje). No se reordena.</div></div></div>
        <div class="pstep"><span class="pn">3</span><div><b>Llena lo que sobra</b><div class="small muted">Solo después de lo planeado de cada máquina: los pedidos sin programar de PEDIDOS CLIENTES entran del más prioritario al menos, si caben en el tiempo libre del MOT antes del fin del horizonte o del mes. Si lo planeado ya llena la máquina, no entra nada nuevo.</div></div></div>
      </div>`;
    const bindAvanzado = () => {
      Interfaz.$('#rlExp').onclick = () => {
        try {
          const est = ModeloRL.estado(Engine.S.plan, V.prop.corte, V.prop.dias);
          Interfaz.download([JSON.stringify(est)], `estado_rl_${V.prop.corte}.json`, 'application/json');
          Interfaz.toast(`Estado exportado: ${est.ordenes.length} órdenes, ${est.maquinas.length} máquinas`);
        } catch (e) {
          Interfaz.toast(e.message, true);
        }
      };
      Interfaz.$('#rlLoad').onclick = () => Interfaz.$('#rlFile').click();
      Interfaz.$('#rlFile').onchange = async e => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try {
          ModeloRL.guardar(JSON.parse(await f.text()));
          V.prop.modelo = 'rl';
          Interfaz.toast('Política cargada: el modelo Red + RL queda disponible');
          Interfaz.render();
        } catch (x) {
          Interfaz.toast(x.message, true);
        }
      };
      if (Interfaz.$('#rlDel'))
        Interfaz.$('#rlDel').onclick = () => {
          ModeloRL.olvidar();
          V.prop.modelo = 'app';
          Interfaz.render();
        };
    };
    if (!P) {
      Interfaz.$('#sheet').innerHTML =
        `<div class="block"><div class="blockhead"><h3>Propuesta de secuencia</h3></div><div style="padding:18px">
        <p style="margin-top:0">Escoge el corte (último día con producción reportada) y el horizonte, y pulsa <b>Generar propuesta</b>. Si el corte es anterior al inicio del mes, arma la secuencia completa del programa nuevo.</p>
        ${fuentes}
        <p class="muted small">Tiempos con la velocidad real de cada referencia en cada máquina (DATOS) y los minutos de cada día del MOT. Cambio de semielaborado: 60 min; si además cambia el gramaje: 90 min.</p>
        </div></div>${avanzado}</details>`;
      bindAvanzado();
      return;
    }
    // propuesta del modelo en Python (formato anterior): se muestra igual, sin las columnas de plan
    const maqs = Object.entries(P.maquinas || {}).sort((a, b) => a[0].localeCompare(b[0])),
      R = P.resumen || {},
      pend = P.pendientes || [],
      hh = m => Interfaz.fmtN((m || 0) / 60, 1) + ' h';
    if (!V.prop.maq || !P.maquinas[V.prop.maq]) V.prop.maq = maqs.length ? maqs[0][0] : null;
    const pct = x => Interfaz.fmtN((x || 0) * 100, 0) + '%';
    const TIPO = {
      'en curso': '<span class="tag info">En curso</span>',
      planeado: '<span class="tag">Planeado</span>',
      nuevo: '<span class="tag ok">Nuevo</span>',
      paro: '<span class="tag warn">Paro</span>'
    };
    let html = SIG ? MesSiguiente.bannerHtml(SIG) : '';
    html += `<div class="propkpis">
        <div class="pk"><div class="lbl">${P.modo === 'inicio' ? 'Programa nuevo · desde' : 'Desde (corte ' + Interfaz.fmtD(P.corte_dia, false) + ')'}</div><b>${Interfaz.fmtD(P.corte, false)}</b><div class="small muted">hasta ${Interfaz.fmtD(P.hasta, false)}${P.hasta_fin_mes ? ' · fin de mes' : ''}</div></div>
        <div class="pk"><div class="lbl">Completas al corte</div><b>${R.completas ?? '—'}</b><div class="small muted">${R.en_curso || 0} en curso</div></div>
        <div class="pk"><div class="lbl">Planeado que falta</div><b>${(R.planeadas || 0) + (R.planeadas_fuera || 0)}</b><div class="small muted">${R.planeadas_fuera ? `<span class="warnt">${R.planeadas_fuera} no alcanzan</span>` : 'todo cabe en el horizonte'}</div></div>
        <div class="pk ${R.nuevas ? 'ok' : ''}"><div class="lbl">Nuevos que entran</div><b>${R.nuevas || 0}</b><div class="small muted">por capacidad libre</div></div>
        <div class="pk ${pend.length ? 'warn' : ''}"><div class="lbl">No caben</div><b>${pend.length}</b><div class="small muted">${hh(R.libre_min)} libres en total</div></div>
      </div>
      <div class="propmaqs">${maqs
        .map(
          ([k, m]) => `<button class="pm ${k === V.prop.maq ? 'on' : ''}" data-pmaq="${Interfaz.esc(k)}"><b>${Interfaz.esc(k)}</b>
          <span class="pbar ${m.ocupacion >= 0.98 ? 'done' : 'run'}"><span style="width:${Math.min(100, (m.ocupacion || 0) * 100)}%"></span></span>
          <span class="small">${(m.secuencia || []).filter(r => r.tipo !== 'paro').length} pedidos · ocupación ${pct(m.ocupacion)}${m.libre_min != null ? ' · libre ' + hh(m.libre_min) : ''}${m.prevision != null ? ` · memoria: cumplimiento previsto ${Interfaz.fmtN(m.prevision * 100, 0)} %` : ''}</span></button>`
        )
        .join('')}</div>`;
    const m = V.prop.maq ? P.maquinas[V.prop.maq] : null;
    const camb = (P.cambios || []).filter(c => c.maquina === V.prop.maq);
    if (camb.length)
      html += `<div class="block propcamb"><div class="blockhead"><h3>Qué cambia frente al plan · ${Interfaz.esc(V.prop.maq)}</h3></div><ol>${camb
        .map(c => `<li class="${c.tipo}"><b>${Interfaz.esc(c.txt)}</b><div class="small muted">${Interfaz.esc(c.por || '')}</div></li>`)
        .join('')}</ol></div>`;
    else if (P.cambios && m) html += `<div class="block propcamb"><div class="blockhead"><h3>Qué cambia frente al plan · ${Interfaz.esc(V.prop.maq)}</h3></div><p class="small muted" style="padding:0 18px">Se mantiene la secuencia planeada; no hay pedidos nuevos que quepan.</p></div>`;
    if (m) {
      const fdm = s => (s ? Util.fmtDM(new Date(s + (s.length <= 16 ? ':00Z' : ''))) + ' ' + String(s).slice(11, 16) : '—');
      const atrasoG = m.gantt_fin && m.fin_plan ? (+new Date(m.fin_plan + ':00Z') - +new Date(m.gantt_fin + ':00Z')) / 36e5 : null;
      const desglose =
        m.plan_min != null
          ? `<div class="propdesg small"><span>Horizonte <b>${fdm(m.inicio)} → ${fdm(m.hasta)}</b>: ${hh(m.capacidad_min)} de MOT</span>
            <span>Lo planeado que falta (en curso + planeadas + paros): <b>${hh(m.plan_min)}</b>, termina el <b>${fdm(m.fin_plan)}</b>${m.plan_fuera ? ' <span class="tag bad">no alcanza en el horizonte</span>' : ''}</span>
            ${atrasoG != null && Math.abs(atrasoG) >= 1 ? `<span>En el GANTT terminaba el ${fdm(m.gantt_fin)}: la máquina va <b>${atrasoG > 0 ? Interfaz.fmtN(atrasoG, 1) + ' h atrasada' : Interfaz.fmtN(-atrasoG, 1) + ' h adelantada'}</b> frente al plan (lo producido al corte es ${atrasoG > 0 ? 'menos' : 'más'} de lo previsto)</span>` : ''}
            <span>Pedidos nuevos: <b>${hh(m.nuevo_min)}</b> · libre: <b>${hh(m.libre_min)}</b></span></div>`
          : '';
      html += `<div class="block"><div class="blockhead"><h3>${Interfaz.esc(V.prop.maq)}</h3><span class="meta">${hh(m.usado_min)} usadas de ${hh(m.capacidad_min)} disponibles (MOT) desde el corte hasta el fin del horizonte${m.completas ? ` · ${m.completas} órdenes ya completas o cerradas` : ''}</span></div>${desglose}
        <div class="scroller" data-id="prop"><table class="xl proptab"><thead><tr class="only">
          <th>#</th><th>Tipo</th><th>Pedido</th><th>Cliente</th><th>Referencia (PT)</th><th>Semielaborado</th><th class="num">kg</th>
          <th>Inicio → fin</th><th>Entrega</th><th class="num">Cambio</th><th class="num">Atraso</th><th class="num">Prioridad</th><th>Por qué va aquí</th></tr></thead><tbody>
          ${(m.secuencia || [])
            .map(
              r => `<tr class="${(r.atraso_dias || 0) > 0.05 ? 'late' : ''} ${r.dentro === false ? 'fuera' : ''} t-${(r.tipo || '').replace(' ', '')}">
            <td class="num"><b>${r.pos}</b>${r.pos_plan && r.pos_plan !== r.pos ? `<div class="small ${r.pos_plan > r.pos ? 'up' : 'muted'}">${r.pos_plan > r.pos ? '▲' : '▼'} ${r.pos_plan}</div>` : ''}</td>
            <td>${TIPO[r.tipo] || ''}</td>
            <td class="small">${Interfaz.esc(r.id || '')}</td><td>${r.cliente ? `<span class="tag info">${Interfaz.esc(r.cliente)}</span>` : ''}</td>
            <td><b>${Interfaz.esc(r.pt)}</b><div class="small muted">${Interfaz.esc(r.desc_pt || '')}</div></td>
            <td>${r.se ? `<span class="swatch" style="background:${Interfaz.colorFor(r.se)}"></span>${Interfaz.esc(r.se)}` : ''}<div class="small muted">${Interfaz.esc(r.desc_se || '')}</div></td>
            <td class="num">${r.kg ? Interfaz.fmtN(r.kg) : ''}</td>
            <td class="small">${Interfaz.fmtD(r.inicio)} → ${Interfaz.fmtD(r.fin)}</td>
            <td class="small">${Interfaz.fmtD(r.entrega, false)}</td>
            <td class="num">${r.cambio_min ? Interfaz.fmtN(r.cambio_min) + ' min' : '<span class="muted">—</span>'}</td>
            <td class="num">${r.tipo === 'paro' ? '' : (r.atraso_dias || 0) > 0.05 ? `<span class="tag warn">${Interfaz.fmtN(r.atraso_dias, 1)} d</span>` : '<span class="tag ok">a tiempo</span>'}</td>
            <td class="num">${r.prioridad == null ? '' : `<span class="prio" style="--p:${Math.round((r.prioridad || 0) * 100)}%">${Interfaz.fmtN((r.prioridad || 0) * 100, 0)}</span>`}</td>
            <td class="small">${Interfaz.esc(r.razon || '')}</td></tr>`
            )
            .join('')}</tbody></table></div></div>`;
    }
    const pendM = pend.filter(r => !V.prop.maq || String(r.maquina || '').split(' o ').includes(V.prop.maq));
    html += `<details class="block propend" ${pendM.length ? 'open' : ''}><summary class="blockhead"><h3>No caben${V.prop.maq ? ' · ' + Interfaz.esc(V.prop.maq) : ''}</h3><span class="meta">${pendM.length} pedidos sin programar que ya no entran, por prioridad</span></summary>
      <table class="xl"><thead><tr class="only"><th>Pedido</th><th>Cliente</th><th>PT</th><th>SE</th><th class="num">kg</th><th>Entrega</th><th class="num">Prioridad</th><th>Máquina</th><th>Motivo</th></tr></thead><tbody>
      ${pendM
        .map(
          r =>
            `<tr><td class="small">${Interfaz.esc(r.id)}</td><td>${Interfaz.esc(r.cliente || '')}</td><td><b>${Interfaz.esc(r.pt)}</b><div class="small muted">${Interfaz.esc(r.desc_pt || '')}</div></td><td>${Interfaz.esc(r.se || '')}</td><td class="num">${Interfaz.fmtN(r.kg)}</td><td class="small">${Interfaz.fmtD(r.entrega, false)}</td><td class="num">${Interfaz.fmtN((r.prioridad || 0) * 100, 0)}</td><td class="small">${Interfaz.esc(r.maquina || '')}</td><td class="small">${Interfaz.esc(r.motivo || '')}</td></tr>`
        )
        .join('')}</tbody></table></details>
      ${
        (P.sin_maquina || []).length
          ? `<div class="mpx-al warn small" style="margin:10px 0"><i class="sev warn"></i>${P.sin_maquina.length} pedidos no entran a la propuesta porque su referencia no tiene máquina en DATOS: ${P.sin_maquina
              .slice(0, 8)
              .map(x => Interfaz.esc(x.pt))
              .join(', ')}${P.sin_maquina.length > 8 ? '…' : ''}</div>`
          : ''
      }
      <details class="feedhelp"><summary><b>¿Cómo se armó?</b></summary>${fuentes}</details>${avanzado}</details>`;
    Interfaz.$('#sheet').innerHTML = html;
    bindAvanzado();
    if (SIG) MesSiguiente.bindBanner();
    Interfaz.$$('[data-pmaq]').forEach(
      b =>
        (b.onclick = () => {
          V.prop.maq = b.dataset.pmaq;
          Interfaz.render();
        })
    );
  }
}
