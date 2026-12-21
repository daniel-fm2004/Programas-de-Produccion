/**
 * js/vistas/propuesta-modelo.js
 *
 * Clase Propuesta: hoja Propuesta de secuencia (resultado del modelo por máquina).
 */
'use strict';

class Propuesta {
  /** Hoja Propuesta de secuencia. */
  static renderProp() {
    const P = ST.propuesta,
      corteDef = Interfaz.isoDay(ST.cumpl && ST.cumpl.cutoff) || Interfaz.dayKey(new Date(Date.now() - 864e5));
    V.prop = V.prop || {corte: corteDef, maq: null, dias: 7};
    Interfaz.$('#toolbar').innerHTML =
      `<label class="small">Corte <input type="date" id="propCorte" value="${V.prop.corte}" title="Lo producido hasta este día ya se descuenta de cada pedido"></label>
      <label class="small">Horizonte <select id="propDias">${[
        [7, '7 días'],
        [14, '14 días'],
        ['mes', 'Hasta fin de mes']
      ]
        .map(([d, t]) => `<option value="${d}" ${String(V.prop.dias) === String(d) ? 'selected' : ''}>${t}</option>`)
        .join('')}</select></label>
      <button id="propGen" class="primary" title="Arma la secuencia con lo cargado: GANTT, MOVIMIENTOS, DATOS, MOT y PEDIDOS CLIENTES">Generar propuesta</button>
      <span class="grow"></span>
      ${P ? `<span class="small muted">${Interfaz.esc(P.archivo || '')} · ${Interfaz.fmtD(P.generado)}</span>` : ''}`;
    Interfaz.$('#propCorte').onchange = e => (V.prop.corte = e.target.value || corteDef);
    Interfaz.$('#propDias').onchange = e => (V.prop.dias = e.target.value === 'mes' ? 'mes' : +e.target.value || 7);
    Interfaz.$('#propGen').onclick = async () => {
      Interfaz.busy('Armando la propuesta de secuencia…');
      await new Promise(r => setTimeout(r, 30));
      try {
        Interfaz.setState(Engine.generarPropuesta(V.prop.corte, V.prop.dias));
        Interfaz.toast('Propuesta generada con los datos del programa');
      } catch (e) {
        Interfaz.toast(e.message, true);
      } finally {
        Interfaz.busy(null);
      }
    };

    const avanzado = `<details class="feedhelp propadv"><summary><b>Modelo avanzado en Python (opcional)</b> · usa además el historial de pedidos para pronosticar la demanda por cliente</summary>
      <div style="display:flex;gap:8px;margin:10px 0"><button id="propExp">Exportar estado al corte</button><button id="propLoad">Cargar propuesta del modelo…</button><input type="file" id="propFile" accept=".json" hidden></div>`;
    const pasos = `<div class="propsteps">
        <div class="pstep"><span class="pn">1</span><div><b>Exporta el estado al corte</b><div class="small muted">Lo producido por pedido hasta el corte, los pedidos (también los del correo) y los minutos disponibles de cada máquina en la semana, descontando paros.</div></div></div>
        <div class="pstep"><span class="pn">2</span><div><b>Corre el modelo</b><div class="small muted"><code>python modelo_mp.py --programa PROGRAMA.xlsm --historial PEDIDOS.xlsx --estado estado_al_corte.json</code></div></div></div>
        <div class="pstep"><span class="pn">3</span><div><b>Carga la propuesta</b><div class="small muted">El archivo <code>propuesta_mp.json</code>: aquí ves la secuencia de cada máquina y la razón de cada posición.</div></div></div>
      </div>`;
    const fuentes = `<div class="propsteps">
        <div class="pstep"><span class="pn">1</span><div><b>Primero lo planeado</b><div class="small muted">La secuencia de MOVIMIENTOS / GANTT. Con lo producido hasta el corte separa las completas, la que está en curso (queda fija) y las que faltan; estas ocupan la capacidad primero.</div></div></div>
        <div class="pstep"><span class="pn">2</span><div><b>Reordena por prioridad</b><div class="small muted">Si un pedido planeado es más urgente (entrega, riesgo de atraso, tamaño) sube, siempre que no cueste más en cambios de referencia.</div></div></div>
        <div class="pstep"><span class="pn">3</span><div><b>Llena lo que sobra</b><div class="small muted">Los pedidos sin programar de PEDIDOS CLIENTES entran del más prioritario al menos, solo si caben en el tiempo libre del MOT antes del fin del horizonte o del mes. Cuando ya no cabe nada, se detiene.</div></div></div>
      </div>`;
    const bindAvanzado = () => {
      Interfaz.$('#propExp').onclick = () => {
        try {
          const txt = Engine.estadoCorte(V.prop.corte, V.prop.dias);
          Interfaz.download([txt], `estado_al_corte_${V.prop.corte}.json`, 'application/json');
          Interfaz.toast('Estado al corte exportado. Córrelo en el modelo y carga aquí la propuesta.');
        } catch (e) {
          Interfaz.toast(e.message, true);
        }
      };
      Interfaz.$('#propLoad').onclick = () => Interfaz.$('#propFile').click();
      Interfaz.$('#propFile').onchange = async e => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        const fd = new FormData();
        fd.append('file', f);
        const st = await Interfaz.run(Interfaz.api('/api/propuesta', fd), 'Leyendo la propuesta…');
        if (st) {
          Interfaz.toast('Propuesta cargada');
          Interfaz.render();
        }
      };
    };
    if (!P) {
      Interfaz.$('#sheet').innerHTML =
        `<div class="block"><div class="blockhead"><h3>Propuesta de secuencia</h3></div><div style="padding:18px">
        <p style="margin-top:0">Escoge el corte (último día con producción reportada) y el horizonte, y pulsa <b>Generar propuesta</b>. Si el corte es anterior al inicio del mes, arma la secuencia completa del programa nuevo.</p>
        ${fuentes}
        <p class="muted small">Tiempos con la velocidad real de cada referencia en cada máquina (DATOS) y los minutos de cada día del MOT. Cambio de semielaborado: 60 min; si además cambia el gramaje: 90 min.</p>
        </div></div>${avanzado}${pasos}</details>`;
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
    let html = `<div class="propkpis">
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
          <span class="small">${(m.secuencia || []).filter(r => r.tipo !== 'paro').length} pedidos · ocupación ${pct(m.ocupacion)}${m.libre_min != null ? ' · libre ' + hh(m.libre_min) : ''}</span></button>`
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
      html += `<div class="block"><div class="blockhead"><h3>${Interfaz.esc(V.prop.maq)}</h3><span class="meta">${hh(m.usado_min)} usadas de ${hh(m.capacidad_min)} disponibles (MOT)${m.completas ? ` · ${m.completas} órdenes ya completas` : ''}</span></div>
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
      <details class="feedhelp"><summary><b>¿Cómo se armó?</b></summary>${fuentes}</details>${avanzado}${pasos}</details>`;
    Interfaz.$('#sheet').innerHTML = html;
    bindAvanzado();
    Interfaz.$$('[data-pmaq]').forEach(
      b =>
        (b.onclick = () => {
          V.prop.maq = b.dataset.pmaq;
          Interfaz.render();
        })
    );
  }
}
