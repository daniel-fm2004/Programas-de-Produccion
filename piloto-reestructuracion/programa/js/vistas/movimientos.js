/**
 * @modulo vistas/movimientos.js
 *
 * Pestaña Movimientos: secuencia de órdenes por máquina (balanceo de línea), arrastrar para reordenar y
 * edición en línea.
 *
 * Clase Movimientos — métodos: renderMov, refOptions, bindDrag, moveOrder, posOfId, moveStep
 *
 * Define: dragId, TIPO_CAMBIO_TXT, TIPO_CAMBIO_CORTO
 * Usa:    excel/importar-datos.js, interfaz/eventos.js, interfaz/render.js, nucleo/estado.js,
 *         nucleo/motor.js, nucleo/utilidades.js, vistas/gantt.js, vistas/mot.js,
 *         vistas/movimientos-tapas-wipes.js, vistas/ruedas-y-ciclos.js, vistas/variaciones/resaltado.js,
 *         vistas/variaciones/volumen.js
 */
'use strict';
class Movimientos {
  /**
   * Pestaña Movimientos: una tabla por máquina con la secuencia de órdenes (arrastrar para reordenar o pasar a
   * otra máquina), edición en línea de OP, referencia, cajas y cambio, y el calendario de capacidad por día.
   */
  static renderMov(main) {
    let h = `<div class="page-title"><h2>Movimientos · balanceo de línea</h2><span class="sub">Arrastre las filas (⋮⋮) para cambiar la secuencia o moverlas a otra máquina. Edite OP, referencia y cajas en línea.</span>
      <div style="flex:1"></div><div class="toolbar"><button class="btn primary" data-act="addOrder">＋ Programar referencia</button><button class="btn" data-act="addParo">＋ Paro programado</button>${MV_DX.some(l => (S.datosCols || []).includes(l)) ? `<button class="btn" data-act="mvDxTog" title="Ciclos, mordaza, doblez y tipo de tela de cada orden">${UI.mvDx === false ? 'Mostrar' : 'Ocultar'} particularidades</button>` : ''}${!S.tapa ? '<button class="btn" data-act="tapaInit" title="Requerimiento de tapas por orden, inventario y llegadas">＋ Control de tapas</button>' : `<button class="btn" data-act="tapaTog" title="${MovimientosTapasWipes.tapaOn() ? 'Oculta las columnas y el cuadro de tapas y quita sus alertas (los datos se conservan)' : 'Vuelve a mostrar el control de tapas y sus alertas'}">${MovimientosTapasWipes.tapaOn() ? 'Ocultar tapas' : 'Mostrar tapas'}</button>`}</div></div>
      ${VariacionesResaltado.varBanner()}<div class="mv-grid">`;
    const RCC = RuedasCiclos.rcRows().length > 0,
      RCR = RCC && RuedasCiclos.rcHasRueda();
    const DXM = MovimientosTapasWipes.mvDxCols().filter(l => !(RCC && l === 'Ciclo')),
      TP = MovimientosTapasWipes.tapaOn(),
      TX = TP ? MovimientosTapasWipes.tapaCalc() : null;
    if (TP) h += MovimientosTapasWipes.renderTapaCard();
    for (const m of Render.visMaqs()) {
      const M = C.maq[m.id],
        list = S.ordenes.filter(o => o.maq === m.id);
      const occ = M.capTot ? M.usedTot / M.capTot : 0;
      h += `<section class="card" data-mcard="${m.id}"><div class="card-h">
        <h3><span class="mdot" style="background:${m.color}"></span>Balanceo de línea ${Util.esc(m.nombre)}</h3>
        <div class="stats"><span>Órdenes <b>${M.n}</b>${M.nParos ? ` <span class="muted">+ ${M.nParos} paro${M.nParos > 1 ? 's' : ''}</span>` : ''}</span><span>Cajas <b>${Util.n0(M.cajas)}</b></span><span>Unidades <b>${Util.n0(M.planU.reduce((a, b) => a + b, 0))}</b></span>
        <span>Ocupación <b>${Util.pct(occ)}</b> <span class="occ"><i style="width:${Math.min(100, occ * 100)}%"></i></span></span>
        <span title="Minutos disponibles (MOT) desde el fin de la última orden hasta el fin del mes, y las unidades que caben a la velocidad de la última referencia">Libre hasta fin de mes ${VariacionesVolumen.libreHtml(VariacionesVolumen.tiempoLibreMes(m.id))}</span>${(() => {
          const vi = VariacionesVolumen.volInfo(m.id);
          return vi.sr == null
            ? ''
            : `<span title="VOLUMEN, no tiempo: SR ${VariacionesVolumen.MM(vi.sr)} MM − plan ${VariacionesVolumen.MM(vi.pp)} MM = lo que falta para el compromiso comercial (millones de unidades). Para saber si cabe, compárelo con el tiempo libre.">${Util.esc(vi.V.lbl || 'SR')} <b>${VariacionesVolumen.MM(vi.sr)}</b> · Falta vs SR ${VariacionesVolumen.dispHtml(vi.disp)} <span class="muted">MM</span></span>`;
        })()}
        <span>Fin <b>${M.overflow ? '<span class="tag bad">excede horizonte</span>' : M.fin ? Util.fdt(M.fin) : '–'}</b></span>${Gantt.planSrcTag(M)}</div>
        <div style="flex:1"></div><button class="btn sm" data-act="addOrder" data-m="${m.id}">＋ Referencia</button><button class="btn sm" data-act="addParo" data-m="${m.id}">＋ Paro</button></div>
        <div class="tscroll"><table class="mv"><thead><tr><th></th><th>#</th><th>OP <span class="muted" style="text-transform:none;font-weight:400">(opcional)</span></th><th>Referencia</th><th>Descripción</th><th style="text-align:right">Cajas prog</th>
        <th style="text-align:right">Unidades</th><th>Tipo</th>${RCC ? `<th title="De ${RuedasCiclos.RC_NOM()} (menú ⋯). Resaltado = cambia ${RCR ? 'de rueda' : 'de ciclo'} frente a la orden anterior.">${RCR ? 'Rueda · ciclo' : 'Ciclo'}</th>` : ''}${DXM.map(l => `<th title="${Util.esc(l)} (hoja DATOS${l === 'Grupo de tela' ? ' / Grupos de telas' : l === 'Ciclo' ? ' / FRECUENCIAS -CICLOS' : ''}). Resaltado = cambia frente a la orden anterior. Editable: cambia la referencia en Datos.">${Util.esc(MovimientosTapasWipes.mvDxLbl(l))}</th>`).join('')}${TP ? '<th title="La referencia lleva tapa (hoja Hoja1 del Excel)">Tapa</th><th style="text-align:right" title="Cajas × tapas por caja × (1 + merma)">Req. tapa</th>' : ''}${(S.datosCols || []).some(l => DX_CAMBIO.test(Util.normName(l))) ? '<th title="Atributos de la hoja DATOS que cambian frente a la orden anterior (FID, mordaza, doblez, fuelle, troquel, grupo de tela…)">Cambia</th>' : ''}<th style="text-align:right" title="Minutos de cambio. Vacío = automático según matriz">Cambio (min)</th><th style="text-align:right">T. prod.</th><th>Fecha inicial</th><th>Fecha final</th>
        <th style="text-align:right">Vel. nom.</th><th style="text-align:right">Vel. real</th><th></th></tr></thead><tbody data-drop="${m.id}">`;
      for (const o of list) {
        const r = C.ord[o.id],
          paro = o.tipo === 'paro';
        const autoCh = paro ? '' : r.setupMin;
        h += `<tr draggable="true" data-oid="${o.id}" class="${o.vars ? 'varrow' : ''} ${VariacionesResaltado.varHLMatch(o) ? 'varhl' : ''} ${(UI.movFijas || []).includes(o.id) ? 'fijada' : ''}">
          <td><span class="handle" title="Arrastrar">⋮⋮</span></td>
          <td><b>${r.seq}</b></td>
          <td>${paro ? '<span class="muted">—</span>' : `<input class="cell-in w-op" data-f="op" data-id="${o.id}" value="${Util.esc(o.op)}" placeholder="sin OP">`}</td>
          <td>${paro ? '<b>PARO</b>' : `<select class="cell-in w-ref" data-f="ref" data-id="${o.id}">${Movimientos.refOptions(m.id, o.ref)}</select>`}</td>
          <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis" title="${Util.esc(r.desc)}">${paro ? `<input class="cell-in" data-f="nota" data-id="${o.id}" value="${Util.esc(o.nota)}" placeholder="Motivo del paro">` : Util.esc(r.desc)}${VariacionesResaltado.varBadge(o)} ${r.warn.length ? `<span class="warnic" title="${Util.esc(r.warn.join('\n'))}">⚠</span>` : ''}</td>
          <td>${paro ? `<input class="cell-in num w-cj" data-f="horas" data-id="${o.id}" value="${o.horas ?? ''}" title="Horas de paro"> <span class="muted">h</span>` : `<input class="cell-in num w-cj" data-f="cajas" data-id="${o.id}" value="${o.cajas ?? ''}">`}</td>
          <td style="text-align:right">${paro ? '' : Util.n0(r.units)}</td>
          <td><select class="cell-in" data-f="tipo" data-id="${o.id}" style="width:auto">${TIPOS.map(([k, l]) => `<option value="${k}" ${o.tipo === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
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
                  const ch = paro ? [] : ImportarDatos.dxCambios(m.id, list, list.indexOf(o));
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
                        : `<td style="text-align:center"><input type="checkbox" data-tapa="${Util.esc(o.ref)}" ${MovimientosTapasWipes.tapaRef(o.ref) ? 'checked' : ''} title="Lleva tapa"></td><td class="tpq ${TX.by[o.id] ? TX.by[o.id].est : ''}" title="${TX.by[o.id] ? 'Saldo de tapas al iniciar: ' + Util.n0(TX.by[o.id].saldoIni) : ''}">${MovimientosTapasWipes.tapaReq(o) ? Util.n0(MovimientosTapasWipes.tapaReq(o)) : ''}</td>`
                      : '')
                  );
                })()
              : ''
          }
          ${
            (S.datosCols || []).some(l => DX_CAMBIO.test(Util.normName(l)))
              ? `<td class="dxch">${ImportarDatos.dxCambios(m.id, list, list.indexOf(o))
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
          `<option value="${Util.esc(c.ref)}" ${c.ref === sel ? 'selected' : ''}>${Util.esc(c.ref)} · ${Util.esc(c.desc)}</option>`
      )
      .join('');
    if (other.length)
      h +=
        `<optgroup label="Otras máquinas">` +
        other
          .map(
            c =>
              `<option value="${Util.esc(c.ref)}" ${c.ref === sel ? 'selected' : ''}>${Util.esc(c.ref)} · ${Util.esc(c.desc)} (${c.maq})</option>`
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
      p0 = Eventos.posOf(o0);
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
              ? `${Eventos.oDesc(o0)} movida de ${Motor.maqById(from0).nombre} (posición ${p0}) a ${Motor.maqById(maq).nombre} (posición ${Movimientos.posOfId(id)})`
              : `${Eventos.oDesc(o0)} movida de la posición ${p0} a la ${Movimientos.posOfId(id)}`,
          maq
        })
      }
    );
  }

  /** Posición (1, 2, 3…) de una orden en la secuencia de su máquina. */
  static posOfId(id) {
    const o = S.ordenes.find(x => x.id === id);
    return o ? Eventos.posOf(o) : '?';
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
          desc: `${Eventos.oDesc(o)} movida de la posición ${k + 1} a la ${k + 1 + dir} (intercambio con ${Eventos.oDesc(t)})`,
          maq: o.maq
        }
      }
    );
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
