/**
 * js/vistas/movimientos.js
 *
 * Clase Movimientos: secuencia de órdenes por máquina, arrastrar para reordenar, y columnas propias de Wipes
 * (ciclo, mordaza, doblez, tela, tapas).
 */
'use strict';

class Movimientos {
  /**
   * Pestaña Movimientos: una tabla por máquina con la secuencia de órdenes (arrastrar para reordenar o pasar a
   * otra máquina), edición en línea de OP, referencia, cajas y cambio, y el calendario de capacidad por día.
   */
  static renderMov(main) {
    let h = `<div class="page-title"><h2>Movimientos · balanceo de línea</h2><span class="sub">Arrastre las filas (⋮⋮) para cambiar la secuencia o moverlas a otra máquina. Edite OP, referencia y cajas en línea.</span>
      <div style="flex:1"></div><div class="toolbar"><span class="mvcolbox"><button class="btn" id="mvColBtn" title="Mostrar u ocultar columnas de las tablas">Columnas ▾</button><div class="mvcolmenu" id="mvColMenu"></div></span><button class="btn primary" data-act="addOrder">＋ Programar referencia</button><button class="btn" data-act="addParo">＋ Paro programado</button>${MV_DX.some(l => (S.datosCols || []).includes(l)) ? `<button class="btn" data-act="mvDxTog" title="Ciclos, mordaza, doblez y tipo de tela de cada orden">${UI.mvDx === false ? 'Mostrar' : 'Ocultar'} particularidades</button>` : ''}${!S.tapa ? '<button class="btn" data-act="tapaInit" title="Requerimiento de tapas por orden, inventario y llegadas">＋ Control de tapas</button>' : `<button class="btn" data-act="tapaTog" title="${Movimientos.tapaOn() ? 'Oculta las columnas y el cuadro de tapas y quita sus alertas (los datos se conservan)' : 'Vuelve a mostrar el control de tapas y sus alertas'}">${Movimientos.tapaOn() ? 'Ocultar tapas' : 'Mostrar tapas'}</button>`}</div></div>
      ${Variaciones.varBanner()}<div class="mv-grid">`;
    const RCC = RuedasCiclos.rcRows().length > 0,
      RCR = RCC && RuedasCiclos.rcHasRueda();
    const DXM = Movimientos.mvDxCols().filter(l => !(RCC && l === 'Ciclo')),
      TP = Movimientos.tapaOn(),
      TX = TP ? Movimientos.tapaCalc() : null;
    if (TP) h += Movimientos.renderTapaCard();
    for (const m of Interfaz.visMaqs()) {
      const M = C.maq[m.id],
        list = S.ordenes.filter(o => o.maq === m.id);
      const OC = M.ocup || {pct: M.capTot ? M.usedTot / M.capTot : 0},
        occ = OC.pct,
        FIDC = list.some(o => o.tipo !== 'paro' && Motor.familiaRef(m.id, o.ref)),
        TL = Variaciones.tiempoLibreMes(m.id);
      const occTit = OC.cap != null
        ? `Ocupación del mes (desde el inicio del programa hasta el fin de mes, sin los días del mes siguiente):\nMOT disponible ${Util.fH(OC.cap)} − paros programados ${Util.fH(OC.paro)} = ${Util.fH(OC.disp)} para producir\nProducción ${Util.fH(OC.prod)} + cambios ${Util.fH(OC.cambio)} = ${Util.fH(OC.prod + OC.cambio)}\nOcupación = ${Util.fH(OC.prod + OC.cambio)} ÷ ${Util.fH(OC.disp)} = ${Util.pct(occ)} · libre ${Util.fH(OC.libre)}${OC.traslape > 0 ? `\nAdemás ${Util.fH(OC.traslape)} programadas en días del mes siguiente` : ''}`
        : '';
      h += `<section class="card" data-mcard="${m.id}"><div class="card-h">
        <h3><span class="mdot" style="background:${m.color}"></span>Balanceo de línea ${Util.esc(m.nombre)}</h3>
        <div class="stats"><span>Órdenes <b>${M.n}</b>${M.nParos ? ` <span class="muted">+ ${M.nParos} paro${M.nParos > 1 ? 's' : ''}</span>` : ''}</span><span>Cajas <b>${Util.n0(M.cajas)}</b></span><span>Unidades <b>${Util.n0(M.planU.reduce((a, b) => a + b, 0))}</b></span>
        <span title="${Util.esc(occTit)}">Ocupación <b>${Util.pct(occ)}</b> <span class="occ"><i style="width:${Math.min(100, occ * 100)}%"></i></span>${OC.traslape > 0 ? ` <span class="tag bad">+${Util.fH(OC.traslape)} en el mes siguiente</span>` : ''}</span>
        <span title="Minutos disponibles (MOT) desde el fin de la última orden hasta el fin del mes, y las unidades que caben a la velocidad de la última referencia">Libre hasta fin de mes ${Variaciones.libreHtml(TL)}</span>${(() => {
          const vi = Variaciones.volInfo(m.id);
          return vi.sr == null
            ? ''
            : `<span title="VOLUMEN, no tiempo: SR ${Variaciones.MM(vi.sr)} MM − plan ${Variaciones.MM(vi.pp)} MM = lo que falta para el compromiso comercial (millones de unidades). Para saber si cabe, compárelo con el tiempo libre.">${Util.esc(vi.V.lbl || 'SR')} <b>${Variaciones.MM(vi.sr)}</b> · Falta vs SR ${Variaciones.dispHtml(vi.disp)} <span class="muted">MM</span>${vi.disp > 0 && TL.desde && !TL.excede && vi.disp > TL.und * 1.0001 ? ` <span class="tag warn" title="Lo que falta para el SR (${Variaciones.MM(vi.disp)} MM) no cabe en el tiempo libre: caben ≈ ${Variaciones.MM(TL.und)} MM a la velocidad de la última referencia">no cabe: ≈ ${Variaciones.MM(TL.und)} MM</span>` : ''}</span>`;
        })()}
        <span>Fin <b>${M.overflow ? '<span class="tag bad">excede horizonte</span>' : M.fin ? Util.fdt(M.fin) : '–'}</b></span>${Gantt.planSrcTag(M)}</div>
        <div style="flex:1"></div><button class="btn sm" data-act="addOrder" data-m="${m.id}">＋ Referencia</button><button class="btn sm" data-act="addParo" data-m="${m.id}">＋ Paro</button></div>
        <div class="tscroll"><table class="mv"><thead><tr><th></th><th>#</th><th>OP <span class="muted" style="text-transform:none;font-weight:400">(opcional)</span></th><th>Referencia</th><th>Descripción</th><th style="text-align:right">Cajas prog</th>
        <th style="text-align:right">Unidades</th><th>Tipo</th>${FIDC ? `<th title="Familia (columna ${Util.esc(S.campoFamilia || 'FID')} de DATOS). Clic para ver el detalle del FID. Resaltado = cambia de familia frente a la orden anterior.">FID</th>` : ''}${RCC ? `<th title="De ${RuedasCiclos.RC_NOM()} (menú ⋯). Resaltado = cambia ${RCR ? 'de rueda' : 'de ciclo'} frente a la orden anterior.">${RCR ? 'Rueda · ciclo' : 'Ciclo'}</th>` : ''}${DXM.map(l => `<th title="${Util.esc(l)} (hoja DATOS${l === 'Grupo de tela' ? ' / Grupos de telas' : l === 'Ciclo' ? ' / FRECUENCIAS -CICLOS' : ''}). Resaltado = cambia frente a la orden anterior. Editable: cambia la referencia en Datos.">${Util.esc(Movimientos.mvDxLbl(l))}</th>`).join('')}${TP ? '<th title="La referencia lleva tapa (hoja Hoja1 del Excel)">Tapa</th><th style="text-align:right" title="Cajas × tapas por caja × (1 + merma)">Req. tapa</th>' : ''}${(S.datosCols || []).some(l => DX_CAMBIO.test(Util.normName(l))) ? '<th title="Atributos de la hoja DATOS que cambian frente a la orden anterior (FID, mordaza, doblez, fuelle, troquel, grupo de tela…)">Cambia</th>' : ''}<th style="text-align:right" title="Minutos de cambio. Vacío = automático según matriz">Cambio (min)</th><th style="text-align:right">T. prod.</th><th>Fecha inicial</th><th>Fecha final</th>
        <th style="text-align:right">Vel. nom.</th><th style="text-align:right">Vel. real</th><th></th></tr></thead><tbody data-drop="${m.id}">`;
      for (const o of list) {
        const r = C.ord[o.id],
          paro = o.tipo === 'paro';
        const autoCh = paro ? '' : r.setupMin;
        h += `<tr draggable="true" data-oid="${o.id}" class="${o.vars ? 'varrow' : ''} ${Variaciones.varHLMatch(o) ? 'varhl' : ''} ${(UI.movFijas || []).includes(o.id) ? 'fijada' : ''}">
          <td><span class="handle" title="Arrastrar">⋮⋮</span></td>
          <td><b>${r.seq}</b></td>
          <td>${paro ? '<span class="muted">—</span>' : `<input class="cell-in w-op" data-f="op" data-id="${o.id}" value="${Util.esc(o.op)}" placeholder="sin OP">`}</td>
          <td>${paro ? '<b>PARO</b>' : `<select class="cell-in w-ref" data-f="ref" data-id="${o.id}">${Movimientos.refOptions(m.id, o.ref)}</select>`}</td>
          <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis" title="${Util.esc(r.desc)}">${paro ? `<input class="cell-in" data-f="nota" data-id="${o.id}" value="${Util.esc(o.nota)}" placeholder="Motivo del paro">` : Util.esc(r.desc)}${Variaciones.varBadge(o)} ${r.warn.length ? `<span class="warnic" title="${Util.esc(r.warn.join('\n'))}">⚠</span>` : ''}</td>
          <td>${paro ? `<input class="cell-in num w-cj" data-f="horas" data-id="${o.id}" value="${o.horas ?? ''}" title="Horas de paro"> <span class="muted">h</span>` : `<input class="cell-in num w-cj" data-f="cajas" data-id="${o.id}" value="${o.cajas ?? ''}">`}</td>
          <td style="text-align:right">${paro ? '' : Util.n0(r.units)}</td>
          <td><select class="cell-in" data-f="tipo" data-id="${o.id}" style="width:auto">${TIPOS.map(([k, l]) => `<option value="${k}" ${o.tipo === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
          ${
            FIDC
              ? (() => {
                  if (paro) return '<td></td>';
                  const f = Motor.familiaRef(m.id, o.ref);
                  if (!f) return '<td><span class="muted">—</span></td>';
                  const ant = (() => {
                    for (let j = list.indexOf(o) - 1; j >= 0; j--) if (list[j].tipo !== 'paro') return Motor.familiaRef(m.id, list[j].ref);
                    return null;
                  })();
                  const chg = ant != null && ant !== f;
                  return `<td class="fidv ${chg ? 'chg' : ''}"><a class="fidlink" data-act="fidInfo" data-m="${m.id}" data-fid="${Util.esc(f)}" title="Ver el detalle del ${Util.esc(f)}${chg ? ` · cambia de ${Util.esc(ant || '—')}` : ''}">${Util.esc(f.replace(/\s+/g, ''))}</a></td>`;
                })()
              : ''
          }
          ${
            RCC
              ? (() => {
                  if (paro) return '<td></td>';
                  const x = RuedasCiclos.rcOf(o.ref);
                  const prev = (() => {
                    for (let j = list.indexOf(o) - 1; j >= 0; j--)
                      if (list[j].tipo !== 'paro') return RuedasCiclos.rcOf(list[j].ref);
                    return null;
                  })();
                  const k = RCR ? 'rueda' : 'ciclo',
                    chg = x && prev && (x[k] || '') !== (prev[k] || '');
                  return x
                    ? `<td class="rcv ${chg ? 'chg' : ''}" title="${Util.esc([x.tipo, x.frec ? 'Frecuencia: ' + x.frec : '', 'Ciclo: ' + (x.ciclo || '—'), RCR ? 'Rueda: ' + (x.rueda || '—') : ''].filter(Boolean).join(' · '))}${chg ? ` · cambia de ${Util.esc(prev[k] || '—')}` : ''}">${RCR ? `<b>${Util.esc(x.rueda || '—')}</b> <span class="muted">${Util.esc(x.ciclo || '')}</span>` : `<b>${Util.esc(x.ciclo || '—')}</b>`}</td>`
                    : `<td class="rcv"><a class="explink" data-act="openRC" title="Esta referencia no está en ${RuedasCiclos.RC_NOM()}">sin dato</a></td>`;
                })()
              : ''
          }
          ${
            DXM.length || TP
              ? (() => {
                  const c = paro ? null : Motor.findCat(m.id, o.ref),
                    ci = c ? S.catalogo.indexOf(c) : -1;
                  const ch = paro ? [] : ImportarExcel.dxCambios(m.id, list, list.indexOf(o));
                  return (
                    DXM.map(l => {
                      if (!c) return '<td></td>';
                      const v = c.x ? c.x[l] : null,
                        x = ch.find(y => y.lbl === l);
                      return `<td class="dxv ${x ? 'chg' : ''}"${x ? ` title="Cambia: ${Util.esc(x.de)} → ${Util.esc(x.a)}"` : ` title="${Util.esc(v == null ? '' : v)}"`}><input class="cell-in" style="width:${{Ciclo: 96, Mordaza: 74, Doblez: 52, 'Grupo de tela': 140}[l] || 80}px" data-catx="${ci}" data-xk="${Util.esc(l)}" value="${Util.esc(v == null ? '' : v)}" placeholder="#N/A"></td>`;
                    }).join('') +
                    (TP
                      ? paro
                        ? '<td></td><td></td>'
                        : `<td style="text-align:center"><input type="checkbox" data-tapa="${Util.esc(o.ref)}" ${Movimientos.tapaRef(o.ref) ? 'checked' : ''} title="Lleva tapa"></td><td class="tpq ${TX.by[o.id] ? TX.by[o.id].est : ''}" title="${TX.by[o.id] ? 'Saldo de tapas al iniciar: ' + Util.n0(TX.by[o.id].saldoIni) : ''}">${Movimientos.tapaReq(o) ? Util.n0(Movimientos.tapaReq(o)) : ''}</td>`
                      : '')
                  );
                })()
              : ''
          }
          ${
            (S.datosCols || []).some(l => DX_CAMBIO.test(Util.normName(l)))
              ? `<td class="dxch">${ImportarExcel.dxCambios(m.id, list, list.indexOf(o))
                  .filter(x => !DXM.includes(x.lbl))
                  .map(
                    x =>
                      `<span class="tag warn" title="${Util.esc(x.lbl)}: ${Util.esc(x.de)} → ${Util.esc(x.a)}">${Util.esc(x.lbl.replace(/^Grupo de tela$/, 'Tela'))}</span>`
                  )
                  .join(' ')}</td>`
              : ''
          }
          <td>${paro ? '' : `<input class="cell-in num w-ch" data-f="cambio" data-id="${o.id}" value="${o.cambio ?? ''}" placeholder="${Util.n0(autoCh)}" title="${o.cambio != null && o.cambio !== '' ? 'Valor manual (borre para automático)' : 'Automático: ' + TIPO_CAMBIO_TXT[r.tipoCambio] + ' (' + Util.n0(autoCh) + ' min)'}">${r.tipoCambio && r.tipoCambio !== 'inicio' ? `<span class="tcambio ${r.tipoCambio === 'familia' ? 'fam' : ''}">${TIPO_CAMBIO_CORTO[r.tipoCambio] || ''}</span>` : ''}`}</td>
          <td style="text-align:right">${Util.fH(paro ? r.setupMin : r.prodMin)}</td>
          <td>${Util.fdt(r.start)}</td><td>${r.end ? Util.fdt(r.end) : r.overflowMin ? '<span class="tag bad">fuera de horizonte</span>' : ''}</td>
          <td style="text-align:right">${paro ? '' : Util.n0(r.velNom)}</td><td style="text-align:right">${paro ? '' : Util.n1(r.velReal)}</td>
          <td style="white-space:nowrap"><button class="iconbtn" data-act="mvUp" data-id="${o.id}" title="Subir">▲</button><button class="iconbtn" data-act="mvDn" data-id="${o.id}" title="Bajar">▼</button>
            <button class="iconbtn" data-act="split" data-id="${o.id}" title="Dividir orden">✂</button><button class="iconbtn" data-act="dup" data-id="${o.id}" title="Duplicar">⧉</button>
            <button class="iconbtn del" data-act="del" data-id="${o.id}" title="Eliminar">✕</button></td></tr>`;
      }
      h += `</tbody></table>${!list.length ? `<div class="empty-drop" data-drop-empty="${m.id}">Arrastre aquí una orden o use “＋ Referencia”.</div>` : ''}</div>
        <details class="calbox" ${UI.calOpen?.[m.id] ? 'open' : ''} data-cal="${m.id}"><summary>Disponibilidad y paros de ${Util.esc(m.nombre)} · MOT disponible ${Util.fH(M.capTot)} · paros ${Util.fH(Array.from({length: S.dias}, (_, d) => Motor.dayParos(m.id, d)).reduce((a, b) => a + b, 0))}</summary>
        <div class="cal">${Array.from({length: S.dias}, (_, d) => {
          const ds = Motor.dayStart(d),
            cap = M.cap[d],
            p = Motor.dayParos(m.id, d),
            e = Motor.dayCfg(m.id, d);
          const we = ds.getDay() === 0 || ds.getDay() === 6,
            u = cap ? Math.min(1, M.used[d] / cap) : 0;
          const tt =
            (e && e.paros ? e.paros.map(x => x.motivo + ': ' + Util.fH(x.min)).join('\n') : 'Sin paros') +
            `\nDisponible: ${Util.fH(cap)} · Programado: ${Util.fH(M.used[d])}`;
          return `<div class="cd ${we ? 'we' : ''} ${p ? 'paro' : ''} ${cap <= 0 ? 'zero' : ''} ${Motor.inMonth(d) ? '' : 'out'}" data-act="editDay" data-m="${m.id}" data-d="${d}" title="${Util.esc(tt)}">
            <div class="w">${DOW[ds.getDay()]}</div><div class="n">${ds.getDate()}</div><div class="h">${(cap / 60).toFixed(cap % 60 ? 1 : 0).replace('.', ',')} h</div>${p ? `<div class="pm">${Util.esc(Mot.paroMotivoDia(m.id, d))}</div>` : ''}<div class="bar"><i style="width:${u * 100}%"></i></div></div>`;
        }).join('')}</div></details>
        </section>`;
    }
    h += `</div>`;
    main.innerHTML = h;
    Movimientos.bindDrag(main);
    Movimientos.aplicarColumnas(main);
  }

  // ── columnas visibles de Movimientos (se recuerdan en este navegador, por programa) ──
  static COL_FIJAS = ['', '#', 'REFERENCIA'];
  static colClave() {
    return 'mv-columnas-ocultas-' + LINE.nombre;
  }
  static colOcultas() {
    try {
      return new Set(JSON.parse(localStorage.getItem(Movimientos.colClave()) || '[]'));
    } catch (e) {
      return new Set();
    }
  }
  static colNombre(th) {
    return (th.childNodes[0] && th.childNodes[0].nodeType === 3 ? th.childNodes[0].textContent : th.textContent).trim().toUpperCase();
  }
  /** Oculta en todas las tablas de Movimientos las columnas marcadas y arma el menú «Columnas». */
  static aplicarColumnas(root) {
    const ocultas = Movimientos.colOcultas(),
      todas = [],
      etq = {};
    Util.$$('table.mv', root).forEach(t => {
      const ths = Util.$$('thead th', t);
      const idx = [];
      ths.forEach((th, i) => {
        const n = Movimientos.colNombre(th);
        if (n && !Movimientos.COL_FIJAS.includes(n) && i < ths.length - 1 && !todas.includes(n)) {
          todas.push(n);
          etq[n] = (th.childNodes[0] && th.childNodes[0].nodeType === 3 ? th.childNodes[0].textContent : th.textContent).trim();
        }
        if (ocultas.has(n) && !Movimientos.COL_FIJAS.includes(n)) idx.push(i);
      });
      if (!idx.length) return;
      for (const tr of t.rows) idx.forEach(i => tr.cells[i] && (tr.cells[i].style.display = 'none'));
    });
    const menu = Util.$('#mvColMenu', root),
      btn = Util.$('#mvColBtn', root);
    if (!menu || !btn) return;
    btn.textContent = `Columnas${ocultas.size ? ` (${[...ocultas].filter(n => todas.includes(n)).length} ocultas)` : ''} ▾`;
    menu.innerHTML =
      `<div class="mvcolh"><b>Columnas visibles</b><a href="#" id="mvColTodas">mostrar todas</a></div>` +
      todas.map(n => `<label><input type="checkbox" data-mvcol="${Util.esc(n)}" ${ocultas.has(n) ? '' : 'checked'}> ${Util.esc(etq[n] || n)}</label>`).join('');
    btn.onclick = e => {
      e.stopPropagation();
      menu.classList.toggle('open');
    };
    menu.onclick = e => e.stopPropagation();
    const guardar = s => {
      localStorage.setItem(Movimientos.colClave(), JSON.stringify([...s]));
      Interfaz.render();
      setTimeout(() => {
        const m2 = Util.$('#mvColMenu');
        if (m2) m2.classList.add('open');
      }, 0);
    };
    Util.$$('[data-mvcol]', menu).forEach(
      c =>
        (c.onchange = () => {
          const s = Movimientos.colOcultas();
          c.checked ? s.delete(c.dataset.mvcol) : s.add(c.dataset.mvcol);
          guardar(s);
        })
    );
    Util.$('#mvColTodas', menu).onclick = e => {
      e.preventDefault();
      guardar(new Set());
    };
    if (!Movimientos._colDoc) {
      Movimientos._colDoc = true;
      document.addEventListener('click', () => {
        const m2 = Util.$('#mvColMenu');
        if (m2) m2.classList.remove('open');
      });
    }
  }

  /**
   * Opciones de referencia para una máquina: primero las configuradas para esa máquina y después las de otras
   * máquinas.
   */
  static refOptions(mid, sel) {
    const own = S.catalogo.filter(c => c.maq === mid),
      other = S.catalogo.filter(c => c.maq !== mid && !own.some(x => x.ref === c.ref));
    let h = own
      .map(
        c =>
          `<option value="${Util.esc(c.ref)}" ${c.ref === sel ? 'selected' : ''} title="${Util.esc(c.desc)}">${Util.esc(c.ref)}</option>`
      )
      .join('');
    if (other.length)
      h +=
        `<optgroup label="Otras máquinas">` +
        other
          .map(
            c =>
              `<option value="${Util.esc(c.ref)}" ${c.ref === sel ? 'selected' : ''} title="${Util.esc(c.desc)}">${Util.esc(c.ref)} (${Util.esc((Motor.maqById(c.maq) || {}).nombre || c.maq)})</option>`
          )
          .join('') +
        `</optgroup>`;
    if (sel && !S.catalogo.some(c => c.ref === sel))
      h += `<option selected value="${Util.esc(sel)}">${Util.esc(sel)} (no en catálogo)</option>`;
    return h;
  }

  /** Conecta el arrastrar y soltar de las filas de Movimientos (dentro de la máquina o hacia otra). */
  static bindDrag(root) {
    Util.$$('tr[draggable]', root).forEach(tr => {
      tr.addEventListener('dragstart', e => {
        if (
          !e.target.closest('.handle') &&
          document.activeElement &&
          document.activeElement.closest('tr') === tr &&
          /INPUT|SELECT/.test(document.activeElement.tagName)
        ) {
        }
        dragId = tr.dataset.oid;
        tr.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', dragId);
        } catch (_) {}
      });
      tr.addEventListener('dragend', () => {
        tr.classList.remove('dragging');
        Util.$$('.drag-over-top,.drag-over-bot', root).forEach(x =>
          x.classList.remove('drag-over-top', 'drag-over-bot')
        );
      });
      tr.addEventListener('dragover', e => {
        if (!dragId) return;
        e.preventDefault();
        const r = tr.getBoundingClientRect(),
          top = e.clientY < r.top + r.height / 2;
        Util.$$('.drag-over-top,.drag-over-bot', root).forEach(x =>
          x.classList.remove('drag-over-top', 'drag-over-bot')
        );
        tr.classList.add(top ? 'drag-over-top' : 'drag-over-bot');
      });
      tr.addEventListener('drop', e => {
        e.preventDefault();
        if (!dragId || dragId === tr.dataset.oid) return;
        const r = tr.getBoundingClientRect(),
          before = e.clientY < r.top + r.height / 2;
        Movimientos.moveOrder(dragId, tr.dataset.oid, before, tr.closest('[data-drop]').dataset.drop);
        dragId = null;
      });
    });
    Util.$$('[data-drop-empty]', root).forEach(z => {
      z.addEventListener('dragover', e => {
        if (dragId) {
          e.preventDefault();
          z.classList.add('over');
        }
      });
      z.addEventListener('dragleave', () => z.classList.remove('over'));
      z.addEventListener('drop', e => {
        e.preventDefault();
        if (dragId) {
          Movimientos.moveOrder(dragId, null, false, z.dataset.dropEmpty);
          dragId = null;
        }
      });
    });
    Util.$$('input,select', root).forEach(el => {
      el.addEventListener('mousedown', () => {
        const tr = el.closest('tr[draggable]');
        if (tr) tr.draggable = false;
      });
      el.addEventListener('blur', () => {
        const tr = el.closest('tr[data-oid]');
        if (tr) tr.draggable = true;
      });
    });
  }

  /**
   * Mueve una orden antes o después de otra (targetId) o al final de la máquina maq, y registra la novedad con
   * la posición anterior y la nueva. Si la referencia no está configurada en la máquina destino, avisa.
   */
  static moveOrder(id, targetId, before, maq) {
    const o0 = S.ordenes.find(o => o.id === id),
      from0 = o0.maq,
      p0 = posOf(o0);
    Estado.mutate(
      () => {
        const i = S.ordenes.findIndex(o => o.id === id);
        const [o] = S.ordenes.splice(i, 1);
        const from = o.maq;
        o.maq = maq;
        if (targetId) {
          let j = S.ordenes.findIndex(x => x.id === targetId);
          if (!before) j++;
          S.ordenes.splice(j, 0, o);
        } else S.ordenes.push(o);
        if (from !== maq && o.tipo !== 'paro' && !Motor.findCat(maq, o.ref, true))
          setTimeout(
            () =>
              Util.toast(
                '⚠ La referencia ' +
                  o.ref +
                  ' no está configurada en ' +
                  Motor.maqById(maq).nombre +
                  '. Revise el catálogo.',
                4200
              ),
            50
          );
      },
      'Secuencia actualizada',
      {
        log: () => ({
          tipo: 'Secuencia',
          desc:
            from0 !== maq
              ? `${oDesc(o0)} movida de ${Motor.maqById(from0).nombre} (posición ${p0}) a ${Motor.maqById(maq).nombre} (posición ${Movimientos.posOfId(id)})`
              : `${oDesc(o0)} movida de la posición ${p0} a la ${Movimientos.posOfId(id)}`,
          maq
        })
      }
    );
  }

  /** Posición (1, 2, 3…) de una orden en la secuencia de su máquina. */
  static posOfId(id) {
    const o = S.ordenes.find(x => x.id === id);
    return o ? posOf(o) : '?';
  }

  /** Sube (dir = −1) o baja (dir = +1) una orden un puesto, intercambiándola con la vecina. */
  static moveStep(id, dir) {
    const o = S.ordenes.find(x => x.id === id),
      same = S.ordenes.filter(x => x.maq === o.maq);
    const k = same.indexOf(o),
      t = same[k + dir];
    if (!t) return;
    Estado.mutate(
      () => {
        const a = S.ordenes.indexOf(o),
          b = S.ordenes.indexOf(t);
        [S.ordenes[a], S.ordenes[b]] = [S.ordenes[b], S.ordenes[a]];
      },
      null,
      {
        log: {
          tipo: 'Secuencia',
          desc: `${oDesc(o)} movida de la posición ${k + 1} a la ${k + 1 + dir} (intercambio con ${oDesc(t)})`,
          maq: o.maq
        }
      }
    );
  }

  /** Columnas de DATOS visibles (las que existen en el mes; ninguna si el usuario las ocultó). */
  /**
   * Detalle de un FID (familia) en una máquina:
   *   - atributos de DATOS de sus referencias (los que comparten todas y los que varían);
   *   - referencias de DATOS con ese FID en la máquina (velocidad, ME, conteo);
   *   - órdenes del programa con ese FID: cajas, unidades, horas de producción y cambio, fechas;
   *   - corridas: cuántas veces entra la máquina a esa familia (cada entrada es un cambio de familia).
   */
  static fidInfo(mid, fid) {
    const m = Motor.maqById(mid);
    if (!m) return;
    const norm = v => String(v ?? '').replace(/\s+/g, '').toUpperCase(),
      F = norm(fid);
    const refsCat = S.catalogo.filter(c => c.maq === mid && norm(Motor.familiaRef(mid, c.ref)) === F);
    const list = S.ordenes.filter(o => o.maq === mid);
    const ords = list.filter(o => o.tipo !== 'paro' && norm(Motor.familiaRef(mid, o.ref)) === F);
    let corridas = 0,
      prevF = null;
    for (const o of list) {
      if (o.tipo === 'paro') continue;
      const f = norm(Motor.familiaRef(mid, o.ref));
      if (f === F && prevF !== F) corridas++;
      prevF = f;
    }
    const campo = Util.normName(S.campoFamilia || 'FID');
    const cols = (S.datosCols || []).filter(l => Util.normName(l) !== campo);
    const fmt = v => (typeof v === 'number' && !Number.isInteger(v) ? Util.n1(v) : String(v ?? '').trim());
    const vals = l => [...new Set(refsCat.map(c => fmt((c.x || {})[l])).filter(v => v && !/^(#N\/A|N\/A|-|0)$/i.test(v)))];
    const comunes = [],
      varian = [];
    for (const l of cols) {
      const v = vals(l);
      if (!v.length) continue;
      (v.length === 1 ? comunes : varian).push([l, v]);
    }
    const tot = ords.reduce(
      (a, o) => {
        const r = C.ord[o.id];
        a.cj += +o.cajas || 0;
        a.u += r ? r.units : 0;
        a.p += r ? r.prodMin : 0;
        a.c += r ? r.setupMin || 0 : 0;
        return a;
      },
      {cj: 0, u: 0, p: 0, c: 0}
    );
    const ini = ords.map(o => C.ord[o.id] && C.ord[o.id].start).filter(Boolean),
      fin = ords.map(o => C.ord[o.id] && C.ord[o.id].end).filter(Boolean);
    const body = `<div class="fidres">
        <div><span class="muted">Órdenes</span><b>${ords.length}</b></div><div><span class="muted">Corridas</span><b>${corridas}</b></div>
        <div><span class="muted">Cajas</span><b>${Util.n0(tot.cj)}</b></div><div><span class="muted">Unidades</span><b>${Util.n0(tot.u)}</b></div>
        <div><span class="muted">Producción</span><b>${Util.fH(tot.p)}</b></div><div><span class="muted">Cambios</span><b>${Util.fH(tot.c)}</b></div>
        <div><span class="muted">Primera / última</span><b>${ini.length ? Util.fdt(new Date(Math.min(...ini))) : '–'} → ${fin.length ? Util.fdt(new Date(Math.max(...fin))) : '–'}</b></div></div>
      <h4 class="fidh">Atributos en DATOS</h4>
      ${comunes.length || varian.length ? `<table class="t fidattr"><tbody>${comunes.map(([l, v]) => `<tr><td class="muted">${Util.esc(l)}</td><td><b>${Util.esc(v[0])}</b></td></tr>`).join('')}${varian.map(([l, v]) => `<tr><td class="muted">${Util.esc(l)}</td><td>${v.map(Util.esc).join(' · ')} <span class="tag warn">varía entre referencias</span></td></tr>`).join('')}</tbody></table>` : '<div class="muted">Sin más atributos en DATOS.</div>'}
      <h4 class="fidh">Referencias de DATOS con ${Util.esc(fid)} en ${Util.esc(m.nombre)} (${refsCat.length})</h4>
      <div class="tscroll" style="max-height:220px"><table class="t"><thead><tr><th>Referencia</th><th>Descripción</th><th style="text-align:right">Vel. nom.</th><th style="text-align:right">ME</th><th style="text-align:right">Vel. real</th><th style="text-align:right">Conteo</th><th style="text-align:right">En el programa</th></tr></thead><tbody>
      ${refsCat.map(c => { const n = ords.filter(o => String(o.ref) === String(c.ref)).length; return `<tr><td>${Util.esc(c.ref)}</td><td>${Util.esc(c.desc || '')}</td><td style="text-align:right">${Util.n0(c.velNom)}</td><td style="text-align:right">${Util.pct(c.me)}</td><td style="text-align:right">${Util.n1(c.velNom * c.me)}</td><td style="text-align:right">${Util.n0(c.conteo)}</td><td style="text-align:right">${n ? `<b>${n}</b>` : '<span class="muted">–</span>'}</td></tr>`; }).join('')}</tbody></table></div>
      <h4 class="fidh">Órdenes del programa</h4>
      ${ords.length ? `<div class="tscroll" style="max-height:240px"><table class="t"><thead><tr><th>#</th><th>OP</th><th>Referencia</th><th style="text-align:right">Cajas</th><th style="text-align:right">Unidades</th><th>Cambio</th><th style="text-align:right">T. prod.</th><th>Inicio</th><th>Fin</th></tr></thead><tbody>
      ${ords.map(o => { const r = C.ord[o.id] || {}; return `<tr><td>${r.seq || ''}</td><td>${Util.esc(o.op || '')}</td><td>${Util.esc(o.ref)}</td><td style="text-align:right">${Util.n0(+o.cajas || 0)}</td><td style="text-align:right">${Util.n0(r.units || 0)}</td><td>${r.tipoCambio ? Util.esc(TIPO_CAMBIO_TXT[r.tipoCambio] || r.tipoCambio) + ' · ' + Util.n0(r.setupMin || 0) + ' min' : ''}</td><td style="text-align:right">${Util.fH(r.prodMin || 0)}</td><td>${Util.fdt(r.start)}</td><td>${r.end ? Util.fdt(r.end) : '–'}</td></tr>`; }).join('')}</tbody></table></div>` : `<div class="muted">No hay órdenes de ${Util.esc(fid)} programadas en ${Util.esc(m.nombre)}.</div>`}`;
    Interfaz.modal({title: `${Util.esc(fid)} · ${Util.esc(m.nombre)}`, body, ok: null, cancel: 'Cerrar', wide: true});
  }

  static mvDxCols() {
    return UI.mvDx === false ? [] : MV_DX.filter(l => (S.datosCols || []).includes(l));
  }

  /** Título corto de la columna ("Grupo de tela" → "Tipo tela", "Ciclo" → "Ciclos"). */
  static mvDxLbl(l) {
    return l === 'Grupo de tela' ? 'Tipo tela' : l === 'Ciclo' ? 'Ciclos' : l;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 2. CONTROL DE TAPAS (Wipes)
   *    Algunas referencias de Wipes llevan tapa. El control compara lo que piden las órdenes contra el
   *    inventario:
   *       tapas requeridas por orden = cajas × tapas por caja × (1 + merma)          (por defecto 24 tapas/caja y 3
   *       % de merma)
   *       disponible en una fecha    = inventario inicial + llegadas con "disponible desde" ≤ esa fecha
   *    Las órdenes se recorren en orden de INICIO programado acumulando el requerido:
   *       cubierta              si acumulado ≤ disponible al INICIO de la orden
   *       depende de una llegada si acumulado ≤ disponible al FIN de la orden
   *       sin tapa suficiente   si no alcanza ni al final.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** ¿El control de tapas está activo en el mes? */
  static tapaOn() {
    return !!S.tapa && S.tapa.on !== false;
  }

  /** ¿La referencia lleva tapa? */
  static tapaRef(ref) {
    return Movimientos.tapaOn() && (S.tapa.refs || []).includes(String(ref));
  }

  /**
   * Tapas requeridas por una orden = cajas × tapas por caja × (1 + merma). 0 si es un paro o la referencia no
   * lleva tapa.
   */
  static tapaReq(o) {
    return o.tipo !== 'paro' && Movimientos.tapaRef(o.ref)
      ? (+o.cajas || 0) * (S.tapa.porCaja ?? 24) * (1 + (S.tapa.merma ?? 0.03))
      : 0;
  }

  /**
   * Configuración de tapas vacía (o copiando parámetros y referencias de la anterior): 24 tapas/caja, 3 % de
   * merma, 80 unidades por tapa, sin inventario ni llegadas.
   */
  static tapaNew(prev) {
    return {
      refs: prev ? (prev.refs || []).slice() : [],
      porCaja: prev ? (prev.porCaja ?? 24) : 24,
      merma: prev ? (prev.merma ?? 0.03) : 0.03,
      undsTapa: prev ? (prev.undsTapa ?? 80) : 80,
      inicial: 0,
      llegadas: []
    };
  }

  /**
   * Balance de tapas orden por orden (ver explicación de la sección).
   * @returns {{ords, by, L, req, disp, dispTot, bal, falta, ult}}
   *   ords    órdenes con tapa ordenadas por inicio, cada una con acumulado, disponible y estado
   *   by      las mismas, por id de orden
   *   L       llegadas ordenadas por fecha (marca "tarde" si llegan después de la última orden)
   *   req     tapas requeridas en total
   *   disp    inicial + llegadas a tiempo;  dispTot = inicial + todas las llegadas
   *   bal     disp − req (negativo = faltan)
   *   falta   primera orden sin tapa suficiente
   */
  static tapaCalc() {
    const T = S.tapa;
    const ini = +T.inicial || 0;
    const L = (T.llegadas || [])
      .map((x, i) => ({...x, i, d: Util.parseLocal(x.desde || x.llega)}))
      .filter(x => x.d)
      .sort((a, b) => a.d - b.d);
    // disponible en la fecha t = inventario inicial + llegadas disponibles hasta esa fecha
    const dispA = t => ini + L.filter(l => l.d <= t).reduce((a, l) => a + (+l.cant || 0), 0);
    const ords = S.ordenes
      .filter(o => Movimientos.tapaReq(o) > 0)
      .map(o => ({o, r: C.ord[o.id], req: Movimientos.tapaReq(o)}))
      .filter(x => x.r && x.r.start)
      .sort((a, b) => a.r.start - b.r.start);
    let cum = 0;
    const by = {};
    let falta = null;
    for (const x of ords) {
      const prev = cum;
      cum += x.req;
      const dI = dispA(x.r.start),
        dF = dispA(x.r.end || x.r.start);
      x.cum = cum;
      x.dispIni = dI;
      // saldo al iniciar la orden = disponible − lo que ya consumieron las órdenes anteriores
      x.saldoIni = dI - prev;
      // estado: cubierta con lo disponible al inicio / al fin de la orden / sin tapa (0,5 de tolerancia por
      // redondeo)
      x.est = cum <= dI + 0.5 ? 'ok' : cum <= dF + 0.5 ? 'parcial' : 'falta';
      if (x.est === 'falta' && !falta) falta = x;
      by[x.o.id] = x;
    }
    const ult = ords.length ? ords[ords.length - 1].r.start : null;
    L.forEach(l => {
      l.tarde = ult ? l.d > ult : false;
    });
    const disp = ini + L.filter(l => !l.tarde).reduce((a, l) => a + (+l.cant || 0), 0),
      dispTot = ini + L.reduce((a, l) => a + (+l.cant || 0), 0);
    return {ords, by, L, req: cum, disp, dispTot, bal: disp - cum, falta, ult};
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 3. LECTURA DEL CUADRO DE TAPAS DEL EXCEL
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Lee un número del cuadro de tapas aceptando "12.500" (miles con punto) o "12,5". */
  static tpNum(v) {
    const t = String(v ?? '')
      .trim()
      .replace(/\s/g, '');
    return /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? Util.parseNum(t.replace(/\./g, '')) : Util.parseNum(t);
  }

  /**
   * Lee del MOVIMIENTOS del Excel la configuración de tapas:
   *   - referencias marcadas "SI" en la columna "Tapa Gp" (y en la hoja auxiliar H1);
   *   - tapas por caja = tapas ÷ cajas de la primera fila con datos;
   *   - merma = "Req tapa" ÷ tapas − 1;
   *   - inventario inicial de la celda "Iniciamos mes con";
   *   - unidades por tapa desde "Mio unds";
   *   - llegadas de las filas "llega 4 dic", con su nota "disponible desde el …" (si el día es menor, es del
   *     mes siguiente).
   * @returns configuración de tapas o null si el Excel no trae el cuadro
   */
  static parseTapa(MV, H1, refS, ini) {
    const nN = v => Util.normName(v == null ? '' : String(v));
    let found = false;
    const T = Movimientos.tapaNew();
    const refs = new Set();
    const xl = {lleg: []};
    let rat = null,
      mer = null;
    for (let i = 0; i < MV.length; i++) {
      const r = MV[i] || [];
      const cT = r.findIndex(x => nN(x) === 'TAPA GP');
      if (cT < 0) continue;
      found = true;
      const cRq = r.findIndex(x => nN(x) === 'REQ TAPA');
      const cRef = r.findIndex(x => nN(x) === 'REFERENCIA');
      for (let k = i + 1; k < Math.min(MV.length, i + 200); k++) {
        const rr = MV[k] || [];
        if (cRef >= 0 && rr.some(x => nN(x) === 'REFERENCIA')) break;
        if (nN(rr[cT]) !== 'SI') continue;
        const ref = cRef >= 0 ? refS(rr[cRef]) : '';
        if (ref) refs.add(ref);
        const cj = cRef >= 0 ? +rr[cRef + 1] : NaN,
          ae = +rr[cT + 1],
          af = cRq >= 0 ? +rr[cRq] : NaN;
        // tapas por caja = tapas ÷ cajas
        if (!rat && cj > 0 && ae > 0) rat = ae / cj;
        // merma = requerido con merma ÷ tapas sin merma − 1
        if (mer == null && ae > 0 && af > 0) mer = af / ae - 1;
      }
    }
    for (const r of H1 || []) {
      if (r && r[0] != null && nN(r[1]) === 'SI') {
        refs.add(refS(r[0]));
        found = true;
      }
    }
    const y = ini.getFullYear(),
      m0 = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + 15).getMonth();
    for (let i = 0; i < MV.length; i++) {
      const r = MV[i] || [];
      r.forEach((v, c) => {
        const k = nN(v);
        if (k.startsWith('INICIAMOS MES CON')) {
          T.inicial = +r[c + 1] || 0;
          xl.ini = [i, c + 1];
          xl.c = c;
          found = true;
        }
        if (k === 'MIO UNDS') {
          const tot = (MV[i + 1] || [])[c - 2];
          const u = +(MV[i + 1] || [])[c];
          if (+tot && u) T.undsTapa = Math.round(u / +tot);
        }
      });
    }
    if (xl.c != null)
      for (let i = 0; i < MV.length; i++) {
        const r = MV[i] || [];
        const v = r[xl.c];
        if (!/^LLEGA/.test(nN(v))) continue;
        const s = String(v);
        const md = s.match(/(\d{1,2})\s*(?:de\s*)?([a-zA-ZáéíóúÁÉÍÓÚ]{3})/);
        let mm = m0,
          dd = null;
        if (md) {
          dd = +md[1];
          const ix = MES_ABR.indexOf(nN(md[2]).slice(0, 3));
          if (ix >= 0) mm = ix;
        }
        const yy = mm < m0 - 6 ? y + 1 : y;
        const llega = dd ? Util.toLocalISO(new Date(yy, mm, dd)).slice(0, 10) : '';
        const nota = typeof r[xl.c + 2] === 'string' ? r[xl.c + 2].trim() : '';
        const dz = nota.match(/(?:desde|partir)\s*(?:de|del|el)?\s*(?:el\s*)?(\d{1,2})/i);
        let desde = llega;
        if (dz && dd) {
          const d2 = +dz[1];
          desde = Util.toLocalISO(new Date(yy, d2 < dd ? mm + 1 : mm, d2)).slice(0, 10);
        }
        T.llegadas.push({id: Util.uid(), llega, desde, cant: +r[xl.c + 1] || 0, nota});
        xl.lleg.push(i);
      }
    if (!found) return null;
    T.refs = [...refs].filter(Boolean);
    if (rat) T.porCaja = Math.round(rat * 1000) / 1000;
    if (mer != null && isFinite(mer)) T.merma = Math.round(mer * 1e4) / 1e4;
    T.xl = xl.ini ? xl : null;
    return T;
  }

  /**
   * Tarjeta "Control de tapas" de Movimientos: parámetros, llegadas, referencias con tapa y tabla por orden con
   * su estado.
   */
  static renderTapaCard() {
    const T = S.tapa,
      X = Movimientos.tapaCalc();
    const F = UI.tapaOpen !== false;
    const refsCat = [...new Set(S.catalogo.map(c => String(c.ref)))].filter(r => !(T.refs || []).includes(r));
    const est = {
      ok: '<span class="tag good">cubierta</span>',
      parcial: '<span class="tag warn">depende de una llegada</span>',
      falta: '<span class="tag bad">sin tapa suficiente</span>'
    };
    return `<section class="card tapacard"><details ${F ? 'open' : ''} data-tapaopen><summary class="card-h" style="cursor:pointer"><h3>Control de tapas</h3>
      <div class="stats"><span>Requerido <b>${Util.n0(X.req)}</b></span><span>Disponible <b>${Util.n0(X.disp)}</b></span><span>${X.bal < 0 ? 'Faltan' : 'Sobran'} <b class="${X.bal < 0 ? 'neg' : ''}">${Util.n0(Math.abs(X.bal))}</b>${X.bal < 0 ? ` <span class="muted">≈ ${Util.n1((-X.bal * (T.undsTapa || 0)) / 1e6)} M und</span>` : ''}</span>
      ${X.falta ? `<span class="tag bad">Primera falta: ${Util.fdt(X.falta.r.start)} · ${Util.esc(Motor.maqById(X.falta.o.maq).nombre)} ref ${Util.esc(X.falta.o.ref)}</span>` : X.ords.length ? '<span class="tag good">Programa cubierto</span>' : ''}</div></summary>
      <div class="tapagrid"><div>
        <h4>Parámetros</h4>
        <div class="tpar"><label>Iniciamos mes con<input class="cell-in num" data-tp="inicial" value="${Util.n0(T.inicial || 0)}"></label>
        <label>Tapas por caja<input class="cell-in num" data-tp="porCaja" value="${String(T.porCaja ?? 24).replace('.', ',')}"></label>
        <label>Merma %<input class="cell-in num" data-tp="merma" value="${String(Math.round((T.merma ?? 0.03) * 1e4) / 100).replace('.', ',')}"></label>
        <label title="Para expresar el faltante en unidades (en el Excel: Mio unds = faltante × 80)">Unidades por tapa<input class="cell-in num" data-tp="undsTapa" value="${String(T.undsTapa ?? 80).replace('.', ',')}"></label></div>
        <div class="muted" style="font-size:11px;margin:4px 0 10px">Req. tapa = cajas × ${String(T.porCaja ?? 24).replace('.', ',')} × (1 + ${String(Math.round((T.merma ?? 0.03) * 1e4) / 100).replace('.', ',')} %), igual que las columnas AE y AF del Excel.</div>
        <h4>Llegadas <button class="btn sm" data-act="tapaAddLl">＋ Llegada</button></h4>
        <div class="tscroll"><table class="t tapall"><thead><tr><th>Llega</th><th>Disponible desde</th><th style="text-align:right">Cantidad</th><th>Nota</th><th></th></tr></thead><tbody>
        ${
          (T.llegadas || [])
            .map((l, i) => {
              const x = X.L.find(y => y.i === i);
              return `<tr><td><input type="date" class="cell-in" data-tpl="${i}" data-k="llega" value="${Util.esc(l.llega || '')}"></td><td><input type="date" class="cell-in" data-tpl="${i}" data-k="desde" value="${Util.esc(l.desde || '')}"></td>
          <td><input class="cell-in num" style="width:80px" data-tpl="${i}" data-k="cant" value="${Util.n0(l.cant || 0)}"></td><td><input class="cell-in" style="width:150px" data-tpl="${i}" data-k="nota" value="${Util.esc(l.nota || '')}" placeholder="opcional"> ${x && x.tarde ? '<span class="tag info" title="Llega después de la última orden con tapa: no cuenta en el disponible del programa (queda para el mes siguiente)">próximo mes</span>' : ''}</td>
          <td><button class="iconbtn del" data-act="tapaDelLl" data-i="${i}" title="Eliminar">✕</button></td></tr>`;
            })
            .join('') || '<tr><td colspan="5" class="muted">Sin llegadas registradas.</td></tr>'
        }</tbody></table></div>
        <h4 style="margin-top:12px">Referencias que llevan tapa</h4>
        <div class="tapachips">${
          (T.refs || [])
            .map(r => {
              const c = S.catalogo.find(x => String(x.ref) === r);
              return `<span class="tag info" title="${Util.esc(c ? c.desc : '')}">${Util.esc(r)} <a data-act="tapaDelRef" data-r="${Util.esc(r)}" title="Quitar">×</a></span>`;
            })
            .join(' ') || '<span class="muted">Ninguna</span>'
        }
          <select class="cell-in" id="tapaAddRef" style="width:auto"><option value="">＋ agregar referencia…</option>${refsCat
            .map(r => {
              const c = S.catalogo.find(x => String(x.ref) === r);
              return `<option value="${Util.esc(r)}">${Util.esc(r)} · ${Util.esc(c ? c.desc : '')}</option>`;
            })
            .join('')}</select></div>
        <div style="margin-top:12px"><button class="btn sm" data-act="tapaOff">Quitar control de tapas</button></div>
      </div><div>
        <h4>Consumo orden por orden</h4>
        <div class="tscroll" style="max-height:340px"><table class="t"><thead><tr><th>Inicio</th><th>Máquina</th><th>Ref</th><th>OP</th><th style="text-align:right">Cajas</th><th style="text-align:right">Req. tapa</th><th style="text-align:right">Acumulado</th><th style="text-align:right" title="Inventario inicial + llegadas disponibles al inicio de la orden, menos lo que consumen las órdenes anteriores">Saldo al iniciar</th><th>Estado</th></tr></thead><tbody>
        ${X.ords.map(x => `<tr><td>${Util.fdt(x.r.start)}</td><td>${Util.esc(Motor.maqById(x.o.maq).nombre)}</td><td>${Util.esc(x.o.ref)}</td><td>${Util.esc(x.o.op || '')}</td><td style="text-align:right">${Util.n0(x.o.cajas)}</td><td style="text-align:right">${Util.n0(x.req)}</td><td style="text-align:right">${Util.n0(x.cum)}</td><td style="text-align:right" class="${x.saldoIni < x.req ? 'neg' : ''}">${Util.n0(x.saldoIni)}</td><td>${est[x.est]}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No hay órdenes programadas de referencias con tapa.</td></tr>'}</tbody>
        ${X.ords.length ? `<tfoot><tr><th colspan="5">Total</th><th style="text-align:right">${Util.n0(X.req)}</th><th></th><th style="text-align:right">${Util.n0(X.bal)}</th><th></th></tr></tfoot>` : ''}</table></div>
      </div></div></details></section>`;
  }
}

/** Id de la orden que se está arrastrando. */
let dragId = null;

/** Tipo de cambio calculado por el motor (cambioInfo): texto largo para la ayuda y etiqueta corta en la celda. */
const TIPO_CAMBIO_TXT = {
  manual: 'valor digitado',
  inicio: 'primera orden',
  familia: 'cambio de familia (FID distinto)',
  referencia: 'cambio de referencia (misma familia)',
  'sin cambio': 'sin cambio (viene de un paro o la referencia no tiene familia en DATOS)',
  'misma ref': 'misma referencia',
  matriz: 'matriz de cambios',
  defecto: 'cambio por defecto de la máquina'
};
const TIPO_CAMBIO_CORTO = {
  manual: 'manual',
  familia: 'familia',
  referencia: 'ref.',
  'sin cambio': '—',
  'misma ref': 'misma',
  matriz: 'matriz',
  defecto: 'defecto'
};

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. COLUMNAS DE DATOS POR ORDEN (Wipes)
 *    Columnas de la hoja DATOS que se muestran en Movimientos para cada orden: ciclo, mordaza, doblez y tipo
 *    de tela.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Columnas de DATOS que se pueden mostrar en Movimientos. */
const MV_DX = ['Ciclo', 'Mordaza', 'Doblez', 'Grupo de tela'];

/** Meses abreviados en mayúscula, para leer textos como "llega 4 dic". */
const MES_ABR = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
