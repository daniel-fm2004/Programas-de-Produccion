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
      <label class="small">Horizonte <select id="propDias">${[7, 14]
        .map(d => `<option value="${d}" ${+V.prop.dias === d ? 'selected' : ''}>${d} días</option>`)
        .join('')}</select></label>
      <button id="propGen" class="primary" title="Arma la secuencia con lo cargado: GANTT, MOVIMIENTOS, DATOS, MOT y PEDIDOS CLIENTES">Generar propuesta</button>
      <span class="grow"></span>
      ${P ? `<span class="small muted">${Interfaz.esc(P.archivo || '')} · ${Interfaz.fmtD(P.generado)}</span>` : ''}`;
    Interfaz.$('#propCorte').onchange = e => (V.prop.corte = e.target.value || corteDef);
    Interfaz.$('#propDias').onchange = e => (V.prop.dias = +e.target.value || 7);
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
        <div class="pstep"><span class="pn">1</span><div><b>Lo que pasó al corte</b><div class="small muted">GANTT y MOVIMIENTOS: lo producido por cada pedido hasta el corte se descuenta.</div></div></div>
        <div class="pstep"><span class="pn">2</span><div><b>Lo que falta y para cuándo</b><div class="small muted">PEDIDOS CLIENTES (también los importados del correo): kg de semielaborado pendientes y fecha de entrega.</div></div></div>
        <div class="pstep"><span class="pn">3</span><div><b>Dónde y con qué capacidad</b><div class="small muted">DATOS (máquinas permitidas y velocidad real) y MOT (minutos de cada día, ya sin paros).</div></div></div>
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
        `<div class="block"><div class="blockhead"><h3>Propuesta de secuencia semanal</h3></div><div style="padding:18px">
        <p style="margin-top:0">Escoge el corte y pulsa <b>Generar propuesta</b>. La secuencia sale de lo que ya está cargado en el programa:</p>
        ${fuentes}
        <p class="muted small">Cada pedido va solo a las máquinas que permite DATOS (p. ej. los PCR solo en CAST LINE 1). La prioridad sale de lógica difusa (holgura de entrega, riesgo de atraso y tamaño) y el orden de un algoritmo genético que cuida los cambios de semielaborado (60 min) y de gramaje (90 min).</p>
        </div></div>${avanzado}${pasos}</details>`;
      bindAvanzado();
      return;
    }
    const maqs = Object.entries(P.maquinas || {}).sort((a, b) => a[0].localeCompare(b[0])),
      sec = maqs.flatMap(([, m]) => m.secuencia || []),
      atr = sec.filter(r => (r.atraso_dias || 0) > 0.05).length,
      pend = P.pendientes || [],
      kgSec = sec.reduce((s, r) => s + (r.kg || 0), 0);
    if (!V.prop.maq || !P.maquinas[V.prop.maq]) V.prop.maq = maqs.length ? maqs[0][0] : null;
    const pct = x => Interfaz.fmtN((x || 0) * 100, 0) + '%';
    let html = `<div class="propkpis">
        <div class="pk"><div class="lbl">Corte</div><b>${Interfaz.fmtD(P.corte, false)}</b><div class="small muted">horizonte ${P.horizonte_dias || 7} días</div></div>
        <div class="pk"><div class="lbl">Pedidos en secuencia</div><b>${sec.length}</b><div class="small muted">${Interfaz.fmtN(kgSec)} kg</div></div>
        <div class="pk ${atr ? 'warn' : 'ok'}"><div class="lbl">Terminan después de la entrega</div><b>${atr}</b><div class="small muted">${atr ? 'pedidos ya vencidos o sin holgura' : 'todos a tiempo'}</div></div>
        <div class="pk"><div class="lbl">Quedan para la próxima semana</div><b>${pend.length}</b><div class="small muted">no caben en la capacidad</div></div>
        ${
          P.pronostico_demanda_kg
            ? `<div class="pk wide"><div class="lbl">Demanda esperada · próxima semana (red neuronal)</div><div class="pdem">${Object.entries(
                P.pronostico_demanda_kg
              )
                .map(([c, v]) => `<span>${Interfaz.esc(c)} <b>${Interfaz.fmtN(v)}</b> kg</span>`)
                .join('')}</div></div>`
            : ''
        }
      </div>
      <div class="propmaqs">${maqs
        .map(
          ([
            k,
            m
          ]) => `<button class="pm ${k === V.prop.maq ? 'on' : ''}" data-pmaq="${Interfaz.esc(k)}"><b>${Interfaz.esc(k)}</b>
          <span class="pbar ${m.ocupacion >= 0.98 ? 'done' : 'run'}"><span style="width:${Math.min(100, (m.ocupacion || 0) * 100)}%"></span></span>
          <span class="small">${(m.secuencia || []).length} pedidos · ocupación ${pct(m.ocupacion)}</span></button>`
        )
        .join('')}</div>`;
    const m = V.prop.maq ? P.maquinas[V.prop.maq] : null;
    if (m) {
      html += `<div class="block"><div class="blockhead"><h3>${Interfaz.esc(V.prop.maq)}</h3><span class="meta">${Interfaz.fmtN(m.usado_min / 60, 1)} h usadas de ${Interfaz.fmtN(m.capacidad_min / 60, 1)} h disponibles</span></div>
        <div class="scroller" data-id="prop"><table class="xl proptab"><thead><tr class="only">
          <th>#</th><th>Pedido</th><th>Cliente</th><th>Referencia (PT)</th><th>Semielaborado</th><th class="num">kg</th>
          <th>Inicio → fin</th><th>Entrega</th><th class="num">Cambio</th><th class="num">Atraso</th><th class="num">Prioridad</th><th>Por qué va aquí</th></tr></thead><tbody>
          ${(m.secuencia || [])
            .map(
              r => `<tr class="${(r.atraso_dias || 0) > 0.05 ? 'late' : ''}">
            <td class="num"><b>${r.pos}</b></td><td class="small">${Interfaz.esc(r.id)}</td><td><span class="tag info">${Interfaz.esc(r.cliente || '')}</span></td>
            <td><b>${Interfaz.esc(r.pt)}</b><div class="small muted">${Interfaz.esc(r.desc_pt || '')}</div></td>
            <td><span class="swatch" style="background:${Interfaz.colorFor(r.se)}"></span>${Interfaz.esc(r.se)}<div class="small muted">${Interfaz.esc(r.desc_se || '')}</div></td>
            <td class="num">${Interfaz.fmtN(r.kg)}</td>
            <td class="small">${Interfaz.fmtD(r.inicio)} → ${Interfaz.fmtD(r.fin)}</td>
            <td class="small">${Interfaz.fmtD(r.entrega, false)}</td>
            <td class="num">${r.cambio_min ? Interfaz.fmtN(r.cambio_min) + ' min' : '<span class="muted">—</span>'}</td>
            <td class="num">${(r.atraso_dias || 0) > 0.05 ? `<span class="tag warn">${Interfaz.fmtN(r.atraso_dias, 1)} d</span>` : '<span class="tag ok">a tiempo</span>'}</td>
            <td class="num"><span class="prio" style="--p:${Math.round((r.prioridad || 0) * 100)}%">${Interfaz.fmtN((r.prioridad || 0) * 100, 0)}</span></td>
            <td class="small">${Interfaz.esc(r.razon || '')}</td></tr>`
            )
            .join('')}</tbody></table></div></div>`;
    }
    const pendM = pend.filter(r => !V.prop.maq || r.maquina === V.prop.maq);
    html += `<details class="block propend"><summary class="blockhead"><h3>Pendientes${V.prop.maq ? ' · ' + Interfaz.esc(V.prop.maq) : ''}</h3><span class="meta">${pendM.length} pedidos que no caben esta semana, por prioridad</span></summary>
      <table class="xl"><thead><tr class="only"><th>Pedido</th><th>Cliente</th><th>PT</th><th>SE</th><th class="num">kg</th><th>Entrega</th><th class="num">Prioridad</th></tr></thead><tbody>
      ${pendM
        .map(
          r =>
            `<tr><td class="small">${Interfaz.esc(r.id)}</td><td>${Interfaz.esc(r.cliente || '')}</td><td>${Interfaz.esc(r.pt)}</td><td>${Interfaz.esc(r.se)}</td><td class="num">${Interfaz.fmtN(r.kg)}</td><td class="small">${Interfaz.fmtD(r.entrega, false)}</td><td class="num">${Interfaz.fmtN((r.prioridad || 0) * 100, 0)}</td></tr>`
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
