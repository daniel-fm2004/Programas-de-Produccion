/**
 * @modulo vistas/datos.js
 *
 * Pestaña DATOS: parámetros, velocidades y columnas particulares por referencia y máquina.
 *
 * Clase VistaDatos — métodos: dxW, renderDatos
 * Usa:    nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/movimientos.js
 */
'use strict';
class VistaDatos {
  /** Ancho en píxeles de una columna de DATOS según su nombre (descripciones y telas más anchas). */
  static dxW(l) {
    return /DESC|TELA$|^TELA/i.test(l) && !/GRUPO|CODIGO|CÓDIGO/i.test(l)
      ? 230
      : /GRUPO/i.test(l)
        ? 150
        : /MIN|BASE/i.test(l)
          ? 90
          : 80;
  }

  /**
   * Pestaña DATOS (equivale a la hoja DATOS del Excel), por máquina: parámetros (nombre en la ZP11N, color,
   * cambios) y tabla de referencias con velocidad nominal, ME, conteo y columnas particulares.
   * ME promedio = promedio simple de la ME de las referencias que se usan en el programa de esa máquina.
   */
  static renderDatos(main) {
    const mid = (UI.dm = UI.dm && Motor.maqById(UI.dm) ? UI.dm : S.maquinas[0].id);
    const m = Motor.maqById(mid);
    const f = (UI.dFilter || '').toLowerCase();
    const rows = S.catalogo
      .map((c, i) => ({c, i}))
      .filter(
        x =>
          x.c.maq === mid &&
          (!f || (x.c.ref + ' ' + x.c.desc + ' ' + Object.values(x.c.x || {}).join(' ')).toLowerCase().includes(f))
      );
    const used = new Set(S.ordenes.filter(o => o.maq === mid).map(o => String(o.ref)));
    const DXL = S.datosCols || []; // todas las columnas particulares de la hoja DATOS (también las vacías, para poder llenarlas)
    const meP = rows.filter(x => used.has(String(x.c.ref)) && x.c.velNom > 0);
    const meAvg = meP.length ? meP.reduce((a, x) => a + x.c.me, 0) / meP.length : null; // ME promedio de las referencias en uso
    let h = `<div class="page-title"><h2>Datos</h2><span class="sub">Parámetros y eficiencias por máquina (equivale a la hoja DATOS del Excel). Cada cambio recalcula el programa como la hoja SECUENCIA.</span></div>
      <div class="seg" style="margin-bottom:14px;flex-wrap:wrap">${S.maquinas.map(x => `<button data-dm="${x.id}" class="${x.id === mid ? 'on' : ''}"><span class="mdot" style="background:${x.color};margin-right:6px"></span>${Util.esc(x.nombre)}</button>`).join('')}</div>
      <div class="grid2">
      <section class="card"><div class="card-h"><h3>Parámetros de ${Util.esc(m.nombre)}</h3></div><div class="card-b"><div class="frm">
        <div class="fld"><label>Nombre en la ZP11N</label><input class="inp" data-mqf="zpNombre" value="${Util.esc(m.zpNombre || '')}"></div>
        <div class="fld"><label>Color</label><input type="color" data-mqf="color" value="${m.color}" style="width:60px;height:34px;border:0;background:none"></div>
        <div class="fld"><label>Cambio por defecto (min)</label><input class="inp num" type="number" data-mqf="cambioDef" value="${m.cambioDef || 0}"></div>
        <div class="fld"><label>Cambio misma referencia (min)</label><input class="inp num" type="number" data-mqf="mismaRef" value="${m.mismaRef || 0}"></div>
      </div></div></section>
      <section class="card"><div class="card-h"><h3>Eficiencia (%ME) de la máquina</h3></div><div class="card-b">
        <div class="stats"><span>Referencias <b>${rows.length}</b></span><span>En el programa <b>${meP.length}</b></span><span>%ME promedio (refs. programadas) <b>${meAvg == null ? '–' : Util.pct(meAvg)}</b></span></div>
        <div style="display:flex;gap:8px;align-items:center;margin-top:12px"><label class="muted">Aplicar %ME a todas las referencias de ${Util.esc(m.nombre)}</label><input class="inp sm num" id="meAll" placeholder="85" style="width:80px"><span class="muted">%</span><button class="btn sm" data-act="meAll">Aplicar</button></div>
        <div class="hint">Vel. real = vel. nominal × %ME. Puede editar el %ME o directamente la velocidad real de cada referencia.${DXL.length ? ` Además se muestran las particularidades de la hoja DATOS${(S.datosCols || []).includes('Grupo de tela') ? ' y de las hojas “Grupos de telas” y “FRECUENCIAS - CICLOS”' : ''} (${DXL.length} columnas, a la derecha de la tabla). Si entre dos órdenes seguidas cambia FID, mordaza, doblez, fuelle, troquel o grupo de tela, Movimientos lo marca.` : ''}</div>
      </div></section></div>
      <section class="card"><div class="card-h"><h3>Referencias de ${Util.esc(m.nombre)}</h3><div style="flex:1"></div><input class="inp sm" id="dFilter" placeholder="Buscar referencia…" value="${Util.esc(UI.dFilter || '')}" style="width:200px"><button class="btn sm" data-act="addCatM" data-m="${mid}">＋ Referencia</button></div>
      <div class="tscroll"><table class="cfg"><thead><tr><th>Referencia</th><th>Descripción</th><th>%ME</th><th>Vel. nominal (und/min)</th><th>Vel. real (und/min)</th><th>Conteo (und/caja)</th><th>Cajas/hora</th>${DXL.map(l => `<th class="dx">${Util.esc(l)}</th>`).join('')}<th>Uso</th><th></th></tr></thead><tbody>
      ${
        rows
          .map(
            ({
              c,
              i
            }) => `<tr class="${used.has(String(c.ref)) ? '' : 'muted'}"><td><input class="cell-in" style="width:90px" data-cat="${i}" data-k="ref" value="${Util.esc(c.ref)}"></td><td><input class="cell-in" style="min-width:300px" data-cat="${i}" data-k="desc" value="${Util.esc(c.desc)}"></td>
        <td><input class="cell-in num" style="width:70px" data-cat="${i}" data-k="mePct" value="${(c.me * 100).toFixed(1).replace('.', ',')}"> %</td><td><input class="cell-in num" style="width:90px" data-cat="${i}" data-k="velNom" value="${c.velNom}"></td>
        <td><input class="cell-in num" style="width:90px" data-cat="${i}" data-k="velReal" value="${Util.n1(c.velNom * c.me)}"></td><td><input class="cell-in num" style="width:80px" data-cat="${i}" data-k="conteo" value="${c.conteo}"></td>
        <td style="text-align:right">${c.conteo ? Util.n1((c.velNom * c.me * 60) / c.conteo) : '–'}</td>${DXL.map(l => {
          const v = c.x && c.x[l];
          return `<td class="dx"><input class="cell-in" style="width:${VistaDatos.dxW(l)}px" data-catx="${i}" data-xk="${Util.esc(l)}" value="${Util.esc(v == null ? '' : typeof v === 'number' ? String(+v.toFixed(4)).replace('.', ',') : v)}"></td>`;
        }).join(
          ''
        )}<td>${used.has(String(c.ref)) ? `<span class="tag info">${S.ordenes.filter(o => o.maq === mid && String(o.ref) === String(c.ref)).length} orden(es)</span>` : ''}</td>
        <td><button class="iconbtn del" data-act="delCat" data-i="${i}" title="Eliminar">✕</button></td></tr>`
          )
          .join('') ||
        `<tr><td colspan="${9 + DXL.length}" class="muted" style="padding:14px;text-align:center">Sin referencias</td></tr>`
      }
      </tbody></table></div></section>`;
    main.innerHTML = h;
  }
}
