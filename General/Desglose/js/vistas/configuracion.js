/**
 * js/vistas/configuracion.js
 *
 * Clase VistaConfiguracion: catálogo de referencias, máquinas y razones.
 */
'use strict';

class VistaConfiguracion {
  /**
   * Pestaña Configuración: datos generales del mes, máquinas, catálogo de referencias, matriz de cambios y
   * árbol de pérdidas (razones de incumplimiento).
   */
  static renderCfg(main) {
    const f = UI.catFilter.toLowerCase();
    const cat = S.catalogo
      .map((c, i) => ({c, i}))
      .filter(x => !f || (x.c.ref + ' ' + x.c.desc + ' ' + x.c.maq).toLowerCase().includes(f));
    let h = `<div class="page-title"><h2>Configuración</h2><span class="sub">Datos maestros del programa: horizonte, máquinas, referencias y matriz de cambios</span></div>
    <div class="grid2">
    <section class="card"><div class="card-h"><h3>General</h3></div><div class="card-b"><div class="frm">
      <div class="fld full"><label>Nombre del programa</label><input class="inp" data-g="nombre" value="${Util.esc(S.nombre)}"></div>
      <div class="fld"><label>Inicio del programa (día 1 y hora de inicio del día productivo, formato 24 h)</label><div style="display:flex;gap:6px"><input class="inp" type="date" data-ginid="1" value="${Util.esc(String(S.inicio).slice(0, 10))}">${Mot.horaSel('class="inp" data-motini="1" style="width:auto"', Motor.fmtHHMM(Motor.startMinOfDay()))}</div></div>
      <div class="fld"><label>Días del horizonte (columnas del Gantt)</label><input class="inp" type="number" min="7" max="62" data-g="dias" value="${S.dias}"></div>
      <div class="fld full"><label>Minutos disponibles por día de la semana (plantilla base; los paros se restan)</label>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${[1, 2, 3, 4, 5, 6, 0].map(k => `<div><div class="muted" style="font-size:11px;text-align:center">${DOW[k]}</div><input class="inp sm num" type="number" data-pl="${k}" value="${S.plantilla[k]}"></div>`).join('')}</div>
        <div class="hint">1440 = 24 h. Un día puntual se ajusta desde el calendario de cada máquina (pestaña Movimientos o fila “Horas disponibles” del Gantt).</div></div>
      <div class="fld full"><label>Fuente del plan (de dónde salen el plan diario y las fechas de cada orden)</label>
      <div class="seg" style="margin-bottom:6px"><button class="${S.planFuente !== 'excel' ? 'on' : ''}" data-act="planFuente" data-v="app">Cálculo de la app</button><button class="${S.planFuente === 'excel' ? 'on' : ''}" data-act="planFuente" data-v="excel">Excel mientras no cambie</button></div>
      <div class="hint"><b>Cálculo de la app (recomendado):</b> el plan y las fechas salen del cálculo propio con DATOS, MOVIMIENTOS, el MOT y los tiempos de cambio: cada orden empieza cuando termina la anterior más su cambio, sin saltos hacia atrás (solo un paro negativo puede adelantar la siguiente). <b>Excel mientras no cambie:</b> copia el plan del GANTT importado hasta que se le cambie algo a la máquina; si el Excel trae una orden que empieza antes de que termine la anterior, esa máquina se calcula en la app.</div></div>
    </div></div></section>
    <section class="card"><div class="card-h"><h3>Máquinas</h3><div style="flex:1"></div><button class="btn sm" data-act="addMaq">＋ Máquina</button></div><div class="card-b" style="padding:0"><table class="cfg"><thead><tr><th>Código</th><th>Nombre</th><th>Color</th><th title="Cómo aparece la máquina en la ZP11N">Nombre en ZP11N</th><th title="Minutos de alistamiento entre dos OP de la misma referencia">Cambio misma ref. (min)</th><th title="Minutos cuando el par no está en la matriz">Cambio por defecto (min)</th><th title="Regla por familia (columna ${Util.esc(S.campoFamilia || 'FID')} de DATOS): minutos cuando cambia la familia. Vacío = no se usa la regla y se usa la matriz.">Cambio de familia (min)</th><th title="Regla por familia: minutos cuando cambia la referencia dentro de la misma familia">Cambio de referencia (min)</th><th></th></tr></thead><tbody>
      ${S.maquinas
        .map(
          (
            m,
            i
          ) => `<tr><td><input class="cell-in" style="width:60px" data-mq="${i}" data-k="id" value="${Util.esc(m.id)}"></td><td><input class="cell-in" data-mq="${i}" data-k="nombre" value="${Util.esc(m.nombre)}"></td>
        <td><input type="color" data-mq="${i}" data-k="color" value="${m.color}" style="border:0;width:36px;height:26px;background:none;cursor:pointer"></td>
        <td><input class="cell-in" style="width:170px" data-mq="${i}" data-k="zpNombre" value="${Util.esc(m.zpNombre || '')}" placeholder="se asigna al cargar la ZP11N"></td>
        <td><input class="cell-in num" style="width:90px" type="number" data-mq="${i}" data-k="mismaRef" value="${m.mismaRef}"></td><td><input class="cell-in num" style="width:90px" type="number" data-mq="${i}" data-k="cambioDef" value="${m.cambioDef}"></td>
        <td><input class="cell-in num" style="width:90px" type="number" data-mq="${i}" data-k="cambioFam" value="${m.cambioFam ?? ''}" placeholder="—"></td><td><input class="cell-in num" style="width:90px" type="number" data-mq="${i}" data-k="cambioRef" value="${m.cambioRef ?? ''}" placeholder="—"></td>
        <td><button class="iconbtn del" data-act="delMaq" data-i="${i}" title="Eliminar máquina">✕</button></td></tr>`
        )
        .join('')}
    </tbody></table>
    <div class="hint" style="padding:8px 12px">Tiempo de cambio de cada orden: 1) el digitado en Movimientos; 2) si la máquina tiene <b>cambio de familia y de referencia</b>, se compara la columna <input class="cell-in" id="campoFamilia" style="width:90px" value="${Util.esc(S.campoFamilia || 'FID')}" title="Columna de DATOS que define la familia"> de DATOS con la orden anterior (misma familia → cambio de referencia; distinta → cambio de familia; después de un paro, sin cambio); 3) si no, la matriz de cambios, el cambio de misma referencia o el cambio por defecto. </div>
    <div style="padding:0 12px 10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b style="font-size:12.5px">El tiempo de cambio</b>
      <div class="seg"><button class="${S.cambioModo === 'consume' ? 'on' : ''}" data-act="cambioModo" data-v="consume" title="La máquina no produce durante el cambio: la orden empieza a producir después del cambio y todo lo que sigue se corre">consume tiempo de máquina</button><button class="${S.cambioModo !== 'consume' ? 'on' : ''}" data-act="cambioModo" data-v="excel" title="Igual que las hojas SECUENCIA y MOVIMIENTOS del Excel: el cambio solo corre la fecha de inicio mostrada; la producción y la fecha final no cambian">solo corre la fecha de inicio (como el Excel)</button></div></div></section></div>
    <section class="card"><div class="card-h"><h3>Catálogo de referencias</h3><span class="muted">Vel. real = Vel. nominal × %ME · Unidades = cajas × conteo por caja</span><div style="flex:1"></div>
      <input class="inp sm" id="catFilter" placeholder="Buscar referencia…" value="${Util.esc(UI.catFilter)}" style="width:200px"><button class="btn sm" data-act="addCat">＋ Referencia</button></div>
      <div class="tscroll"><table class="cfg"><thead><tr><th>Máquina</th><th>Referencia</th><th>Descripción</th><th title="Eficiencia mecánica como fracción: 0,765 = 76,5%">%ME (0–1)</th><th>Vel. nominal (und/min)</th><th>Vel. real</th><th>Conteo por caja</th><th>Familia</th><th>En programa</th><th></th></tr></thead><tbody>
      ${cat
        .map(({c, i}) => {
          const used = S.ordenes.filter(o => o.ref === c.ref && o.maq === c.maq).length;
          return `<tr><td><select class="cell-in" data-cat="${i}" data-k="maq" style="width:80px">${S.maquinas.map(m => `<option ${m.id === c.maq ? 'selected' : ''}>${m.id}</option>`).join('')}</select></td>
        <td><input class="cell-in" style="width:90px" data-cat="${i}" data-k="ref" value="${Util.esc(c.ref)}"></td><td><input class="cell-in" style="min-width:300px" data-cat="${i}" data-k="desc" value="${Util.esc(c.desc)}"></td>
        <td><input class="cell-in num" style="width:70px" data-cat="${i}" data-k="me" value="${c.me}"></td><td><input class="cell-in num" style="width:80px" data-cat="${i}" data-k="velNom" value="${c.velNom}"></td>
        <td style="text-align:right">${Util.n1(c.velNom * c.me)}</td><td><input class="cell-in num" style="width:80px" data-cat="${i}" data-k="conteo" value="${c.conteo}"></td>
        <td><input class="cell-in" style="width:130px" data-cat="${i}" data-k="familia" value="${Util.esc(c.familia || '')}"></td><td>${used ? `<span class="tag info">${used} OP</span>` : ''}</td>
        <td><button class="iconbtn del" data-act="delCat" data-i="${i}" title="Eliminar">✕</button></td></tr>`;
        })
        .join('')}
      </tbody></table></div></section>
    <section class="card"><div class="card-h"><h3>Matriz de cambios</h3><span class="muted">Horas de alistamiento al pasar de la referencia de la fila a la de la columna. Vacío = cambio por defecto de la máquina.</span></div>
      <div class="card-b" style="display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start">
      ${S.maquinas
        .map(m => {
          const refs = [...new Set(S.catalogo.filter(c => c.maq === m.id).map(c => c.ref))];
          const mx = S.matriz[m.id] || {};
          if (!refs.length) return `<div><b>${Util.esc(m.nombre)}</b><div class="muted">Sin referencias</div></div>`;
          return `<div><div style="font-weight:600;margin-bottom:6px"><span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}</div><table class="mx"><thead><tr><th>De \\ A</th>${refs.map(r => `<th>${Util.esc(r)}</th>`).join('')}</tr></thead><tbody>
        ${refs.map(a => `<tr><th>${Util.esc(a)}</th>${refs.map(b => (a === b ? `<td class="diag" title="Misma referencia: ${m.mismaRef} min">${(m.mismaRef / 60).toFixed(1).replace('.', ',')}</td>` : `<td><input data-mx="${m.id}" data-k="${Util.esc(a + '>' + b)}" value="${mx[a + '>' + b] != null ? String(+(mx[a + '>' + b] / 60).toFixed(2)).replace('.', ',') : ''}" placeholder="${(m.cambioDef / 60).toFixed(1).replace('.', ',')}"></td>`)).join('')}</tr>`).join('')}
        </tbody></table></div>`;
        })
        .join('')}
      </div></section>
    <section class="card"><div class="card-h"><h3>Árbol de pérdidas (razones de incumplimiento)</h3></div><div class="card-b"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px">
      ${S.razones.map(r => `<div style="border:1px solid var(--line);border-radius:8px;padding:8px 10px"><b>${Util.esc(r.expl)}</b> <span class="tag">${Util.esc(r.area || 'N/A')}</span><div class="muted" style="font-size:12px;margin-top:3px">${r.motivos.map(Util.esc).join('<br>')}</div></div>`).join('')}
    </div></div></section>`;
    main.innerHTML = h;
  }
}
