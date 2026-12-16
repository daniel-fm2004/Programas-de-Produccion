/**
 * @modulo vistas/variaciones/historico.js
 *
 * Histórico general de variaciones (vive en el espacio de trabajo, no en un mes): eventos de cada variación,
 * variaciones de otros meses que impactan este y descarga.
 *
 * Clase VariacionesHistorico — métodos: vhAll, ymAdd, ymName, ymShort, vhFind, vhUpsert, vhEvent, vhAplicado,
 *         vhPendiente, vhSyncMes, vhExternas, vhTraer, vhNovedad, vhMeses, vhCardExternas, vhHistHtml,
 *         vhDownload
 *
 * Define: VH_EV
 * Usa:    configuracion-linea.js, excel/xml-plantilla.js, interfaz/modal.js, interfaz/render.js,
 *         nucleo/estado.js, nucleo/meses.js, nucleo/motor.js, nucleo/utilidades.js,
 *         vistas/variaciones/reparto.js
 */
'use strict';
class VariacionesHistorico {
  /** Lista del histórico general (la crea si no existe). */
  static vhAll() {
    return (WS.varHist = WS.varHist || []);
  }

  /** Suma k meses a "aaaa-mm". */
  static ymAdd(ym, k) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + k, 1);
    return d.getFullYear() + '-' + Util.pad(d.getMonth() + 1);
  }

  /** "2026-12" → "Diciembre 2026". */
  static ymName(ym) {
    const [y, m] = ym.split('-').map(Number);
    return MESES_C[m - 1] + ' ' + y;
  }

  /** "2026-12" → "Dic 26". */
  static ymShort(ym) {
    const [y, m] = ym.split('-').map(Number);
    return MESES_C[m - 1].slice(0, 3) + ' ' + String(y).slice(2);
  }

  /** Entrada del histórico de una variación (por su id original, hid, si es una copia traída de otro mes). */
  static vhFind(v) {
    return VariacionesHistorico.vhAll().find(e => e.id === (v.hid || v.id));
  }

  /**
   * Crea o actualiza la entrada del histórico de una variación con sus datos y su estado en el mes actual. Si
   * es una copia traída a otro mes, solo actualiza el estado de ese mes.
   */
  static vhUpsert(v) {
    let e = VariacionesHistorico.vhFind(v);
    const m = Motor.maqById(v.maq);
    if (!e) {
      e = {
        id: v.hid || v.id,
        origen: S.mes,
        creada: v.creada || new Date().toISOString(),
        eventos: [],
        meses: (v.mesesImp && v.mesesImp.length ? v.mesesImp : [S.mes]).slice()
      };
      VariacionesHistorico.vhAll().push(e);
    }
    if (v.hid && v.hid !== v.id && e.origen !== S.mes) {
      e.estado = e.estado || {};
      e.estado[S.mes] = VariacionesReparto.varEstado(v);
      return e;
    } // copia traída a otro mes: no cambia la solicitud original
    Object.assign(e, {
      fecha: v.fecha || e.fecha,
      maqNombre: m ? m.nombre : e.maqNombre || v.maq || '',
      ref: String(v.ref || e.ref || ''),
      desc: (Motor.findCat(v.maq, v.ref) || {}).desc || v.desc || e.desc || '',
      sol: +v.sol || 0,
      solicita: v.solicita || '',
      causa: v.causa || '',
      opsTxt: v.opsTxt || '',
      mesSol: v.mesSol || e.mesSol || ''
    });
    if (v.mesesImp && v.mesesImp.length) e.meses = [...new Set(v.mesesImp)].sort();
    e.estado = e.estado || {};
    e.estado[S.mes] = VariacionesReparto.varEstado(v);
    return e;
  }

  /**
   * Registra un evento en el histórico.
   * @param tipo   tipo de VH_EV (registrada, aceptada, ejecutada, revertida…)
   * @param delta  cajas aplicadas (+) o devueltas (−) en el mes del programa
   */
  static vhEvent(v, tipo, detalle = '', delta = 0) {
    const e = VariacionesHistorico.vhUpsert(v);
    e.eventos.push({
      t: new Date().toISOString(),
      mes: S.mes,
      tipo,
      detalle,
      delta: +delta || 0,
      usuario: S.usuario || ''
    });
    Estado.persist();
    return e;
  }

  /** Cajas aplicadas de una variación = suma de los eventos ejecutada / revertida (de un mes o de todos). */
  static vhAplicado(e, ym) {
    return e.eventos
      .filter(x => (!ym || x.mes === ym) && (x.tipo === 'ejecutada' || x.tipo === 'revertida'))
      .reduce((a, x) => a + (x.delta || 0), 0);
  }

  /** Cajas pendientes = solicitadas − aplicadas. */
  static vhPendiente(e) {
    return (+e.sol || 0) - VariacionesHistorico.vhAplicado(e);
  }

  /**
   * Agrega al histórico las variaciones del mes que todavía no están (por ejemplo, las que venían en la hoja
   * Variaciones del Excel), con su evento de ejecución si ya se ejecutaron.
   */
  static vhSyncMes() {
    let n = 0;
    for (const v of S.variaciones) {
      if (VariacionesHistorico.vhFind(v)) continue;
      const e = VariacionesHistorico.vhUpsert(v);
      e.eventos.push({
        t: v.creada || new Date().toISOString(),
        mes: S.mes,
        tipo: v._xl ? 'importada' : 'registrada',
        detalle: v._xl ? 'Registrada en la hoja Variaciones del Excel del programa' : 'Ya estaba en el programa',
        delta: 0
      });
      if (v.ejec)
        e.eventos.push({
          t: v.ejec.t,
          mes: S.mes,
          tipo: 'ejecutada',
          detalle: (v.ejec.cambios || [])
            .map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + Util.n0(c.antes) + ' → ' + Util.n0(c.despues))
            .join(' · '),
          delta: (v.ejec.cambios || []).reduce((a, c) => a + c.despues - c.antes, 0)
        });
      n++;
    }
    if (n) Estado.persist();
  }

  /**
   * Variaciones registradas en OTROS meses que impactan el mes de este programa y aún no se han traído (ni
   * descartado).
   */
  static vhExternas() {
    const here = new Set(S.variaciones.map(v => v.hid || v.id));
    return VariacionesHistorico.vhAll().filter(
      e => e.origen !== S.mes && (e.meses || []).includes(S.mes) && !here.has(e.id) && !(e.descartada || {})[S.mes]
    );
  }

  /**
   * Ventana para traer al programa una variación de otro mes: propone las cajas pendientes y la reparte con
   * varReparto.
   */
  static vhTraer(id) {
    const e = VariacionesHistorico.vhAll().find(x => x.id === id);
    if (!e) return;
    const m = S.maquinas.find(x => x.nombre === e.maqNombre);
    const pend = VariacionesHistorico.vhPendiente(e);
    Modal.modal({
      title: 'Traer variación a ' + VariacionesHistorico.ymName(S.mes),
      ok: 'Traer al programa',
      body: `<p>Variación registrada en <b>${Util.esc(VariacionesHistorico.ymName(e.origen))}</b> el ${e.fecha ? Util.fd(Util.parseLocal(e.fecha)) : ''} · ${Util.esc(e.maqNombre)} · ref <b>${Util.esc(e.ref)}</b> ${Util.esc(e.desc || '')}</p>
        <p>Solicitado: <b>${(e.sol > 0 ? '+' : '') + Util.n0(e.sol)} cj</b> · ya aplicado: ${
          Object.entries(
            e.eventos.reduce((a, x) => {
              if (x.tipo === 'ejecutada' || x.tipo === 'revertida') a[x.mes] = (a[x.mes] || 0) + x.delta;
              return a;
            }, {})
          )
            .filter(([, d]) => d)
            .map(([k, d]) => VariacionesHistorico.ymShort(k) + ' ' + (d > 0 ? '+' : '') + Util.n0(d))
            .join(', ') || 'nada'
        }${e.causa ? ' · causa: ' + Util.esc(e.causa) : ''}</p>
        <div class="frm" style="grid-template-columns:1fr 1fr"><div class="fld"><label>Cajas a aplicar en ${Util.esc(VariacionesHistorico.ymName(S.mes))}</label><input class="inp num" id="vhCj" value="${pend}"><div class="hint">Por defecto, lo que falta por aplicar (${Util.n0(pend)}).</div></div>
        <div class="fld"><label>Estado al traerla</label><select class="inp" id="vhEst"><option value="aceptada">Aceptada (lista para ejecutar)</option><option value="pendiente">Pendiente</option></select></div></div>
        ${m ? '' : `<div class="note warn">La máquina ${Util.esc(e.maqNombre)} no existe en este programa: la variación se repartirá entre todas las máquinas con la referencia.</div>`}`,
      onOk: ov => {
        const cj = Util.parseNum(Util.$('#vhCj', ov).value),
          est = Util.$('#vhEst', ov).value;
        if (isNaN(cj) || !cj) {
          Util.toast('Indique las cajas');
          return false;
        }
        const {list} = VariacionesReparto.varCandidates(m ? m.id : '', e.ref, e.opsTxt);
        const rp = VariacionesReparto.varReparto(list, cj);
        const v = {
          id: Util.uid('v'),
          hid: e.id,
          fecha: e.fecha,
          maq: m ? m.id : list[0] ? list[0].maq : '',
          ref: e.ref,
          desc: e.desc,
          ini: list.reduce((a, o) => a + (+o.cajas || 0), 0),
          sol: cj,
          real: '',
          mesSol: e.mesSol,
          mesImp: MESES_C[Estado.mesRef().getMonth()],
          mesesImp: e.meses,
          solicita: e.solicita,
          causa: e.causa,
          aceptada: est === 'aceptada' ? 'Sí' : '',
          estado: est,
          opsTxt: e.opsTxt,
          reparto: rp.items.map(it => {
            const o = S.ordenes.find(x => x.id === it.id);
            return {id: it.id, op: o.op, maq: o.maq, cajas: it.cajas};
          }),
          regla: rp.regla,
          creada: new Date().toISOString(),
          origen: e.origen
        };
        Estado.mutate(() => S.variaciones.push(v), 'Variación traída a ' + VariacionesHistorico.ymName(S.mes), {
          log: {
            tipo: 'Variaciones',
            desc: `Variación de ${VariacionesHistorico.ymName(e.origen)} traída al programa: ref ${e.ref} ${(cj > 0 ? '+' : '') + Util.n0(cj)} cj`,
            maq: v.maq
          }
        });
        VariacionesHistorico.vhEvent(
          v,
          'traida',
          `Traída de ${VariacionesHistorico.ymName(e.origen)} al programa de ${VariacionesHistorico.ymName(S.mes)} con ${(cj > 0 ? '+' : '') + Util.n0(cj)} cj · ${rp.regla || 'sin órdenes de la referencia'}`
        );
        UI.vtab = 'curso';
        Render.render();
      }
    });
  }

  /** Ventana para agregar una nota o novedad a una variación del histórico. */
  static vhNovedad(id) {
    const e = VariacionesHistorico.vhAll().find(x => x.id === id);
    if (!e) return;
    Modal.modal({
      title: 'Agregar novedad',
      ok: 'Guardar',
      body: `<p class="muted">Ref ${Util.esc(e.ref)} · ${Util.esc(e.maqNombre)} · ${(e.sol > 0 ? '+' : '') + Util.n0(e.sol)} cj</p><div class="fld"><label>Novedad</label><textarea class="inp" id="vhTxt" rows="3" placeholder="p. ej. SNP confirma que el saldo pasa a enero"></textarea></div>`,
      onOk: ov => {
        const t = Util.$('#vhTxt', ov).value.trim();
        if (!t) {
          Util.toast('Escriba la novedad');
          return false;
        }
        e.eventos.push({t: new Date().toISOString(), mes: S.mes, tipo: 'novedad', detalle: t, delta: 0});
        Estado.persist();
        Estado.setDirty(true);
        Render.render();
        Util.toast('Novedad guardada');
      }
    });
  }

  /**
   * Ventana para elegir a qué meses impacta una variación (desde el mes anterior hasta tres meses después del
   * de origen).
   */
  static vhMeses(id) {
    const e = VariacionesHistorico.vhAll().find(x => x.id === id);
    if (!e) return;
    const opts = [-1, 0, 1, 2, 3].map(k => VariacionesHistorico.ymAdd(e.origen, k));
    Modal.modal({
      title: 'Meses a los que impacta',
      ok: 'Guardar',
      body: `<p class="muted">Ref ${Util.esc(e.ref)} · ${Util.esc(e.maqNombre)}. Marque los programas en los que debe aparecer esta variación.</p>
      <div style="display:flex;gap:14px;flex-wrap:wrap">${opts.map(k => `<label><input type="checkbox" data-vhm="${k}" ${(e.meses || []).includes(k) ? 'checked' : ''}> ${Util.esc(VariacionesHistorico.ymName(k))}</label>`).join('')}</div>`,
      onOk: ov => {
        const ms = Util.$$('[data-vhm]', ov)
          .filter(x => x.checked)
          .map(x => x.dataset.vhm);
        if (!ms.length) {
          Util.toast('Marque al menos un mes');
          return false;
        }
        const antes = (e.meses || []).map(VariacionesHistorico.ymShort).join(', ');
        e.meses = ms.sort();
        e.eventos.push({
          t: new Date().toISOString(),
          mes: S.mes,
          tipo: 'editada',
          detalle: `Meses de impacto: ${antes} → ${e.meses.map(VariacionesHistorico.ymShort).join(', ')}`,
          delta: 0
        });
        for (const v of S.variaciones) if ((v.hid || v.id) === e.id) v.mesesImp = e.meses.slice();
        Estado.persist();
        Estado.setDirty(true);
        Render.render();
      }
    });
  }

  /** Tarjeta con las variaciones de otros meses pendientes por traer. */
  static vhCardExternas() {
    const L = VariacionesHistorico.vhExternas();
    if (!L.length) return '';
    return `<section class="card" style="border-left:4px solid var(--accent,#F50082)"><div class="card-h"><h3>📥 Variaciones de otros meses que impactan ${Util.esc(VariacionesHistorico.ymName(S.mes))}</h3><span class="muted">Se registraron en otro programa y marcaron este mes como impacto</span></div><div class="tscroll"><table class="t">
      <thead><tr><th class="l">Registrada</th><th class="l">En el programa de</th><th class="l">Máquina</th><th class="l">Referencia</th><th>Solicitado</th><th>Ya aplicado</th><th>Pendiente</th><th class="l">Causa</th><th></th></tr></thead><tbody>
      ${L.map(
        e => `<tr><td class="l">${e.fecha ? Util.fd(Util.parseLocal(e.fecha)) : ''}</td><td class="l">${Util.esc(VariacionesHistorico.ymName(e.origen))}</td><td class="l">${Util.esc(e.maqNombre)}</td><td class="l"><b>${Util.esc(e.ref)}</b><div class="muted" style="font-size:11px">${Util.esc(e.desc || '')}</div></td>
        <td>${(e.sol > 0 ? '+' : '') + Util.n0(e.sol)}</td><td>${Util.n0(VariacionesHistorico.vhAplicado(e))}</td><td><b>${Util.n0(VariacionesHistorico.vhPendiente(e))}</b></td><td class="l" style="white-space:normal;max-width:240px">${Util.esc(e.causa || '')}</td>
        <td style="white-space:nowrap"><button class="btn sm primary" data-act="vhTraer" data-id="${e.id}">Traer a ${Util.esc(VariacionesHistorico.ymShort(S.mes))}</button> <button class="btn sm" data-act="vhNoAplica" data-id="${e.id}" title="No aplica a este mes">No aplica</button></td></tr>`
      ).join('')}
      </tbody></table></div></section>`;
  }

  /** Tabla del histórico general, con la línea de tiempo de eventos de cada variación. */
  static vhHistHtml() {
    const F = (UI.vhF = UI.vhF || {mes: '', maq: '', q: ''});
    const meses = [...new Set(VariacionesHistorico.vhAll().flatMap(e => [e.origen, ...(e.meses || [])]))]
      .sort()
      .reverse();
    const maqs = [
      ...new Set(
        VariacionesHistorico.vhAll()
          .map(e => e.maqNombre)
          .filter(Boolean)
      )
    ].sort();
    const L = VariacionesHistorico.vhAll()
      .filter(
        e =>
          (!F.mes || e.origen === F.mes || (e.meses || []).includes(F.mes)) &&
          (!F.maq || e.maqNombre === F.maq) &&
          (!F.q ||
            (e.ref + ' ' + e.desc + ' ' + e.causa + ' ' + e.solicita + ' ' + e.eventos.map(x => x.detalle).join(' '))
              .toLowerCase()
              .includes(F.q.toLowerCase()))
      )
      .sort((a, b) => (b.creada || '').localeCompare(a.creada || ''));
    const estTxt = e => {
      const last = [...e.eventos].reverse().find(x => x.tipo !== 'novedad' && x.tipo !== 'editada');
      return last ? VH_EV[last.tipo] || [last.tipo, ''] : ['', ''];
    };
    return `<section class="card"><div class="card-h"><h3>Histórico general de variaciones</h3><span class="muted">Todas las variaciones de todos los meses de este programa, con su trazabilidad · se guarda en el navegador junto con los programas</span><div style="flex:1"></div><button class="btn sm" data-act="vhXlsx">⤓ Descargar histórico (Excel)</button></div>
      <div class="card-b" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
        <div class="fld"><label>Mes (registrada o impacta)</label><select class="inp sm" data-vhf="mes" style="width:auto"><option value="">Todos</option>${meses.map(k => `<option value="${k}" ${F.mes === k ? 'selected' : ''}>${Util.esc(VariacionesHistorico.ymName(k))}</option>`).join('')}</select></div>
        <div class="fld"><label>Máquina</label><select class="inp sm" data-vhf="maq" style="width:auto"><option value="">Todas</option>${maqs.map(k => `<option ${F.maq === k ? 'selected' : ''}>${Util.esc(k)}</option>`).join('')}</select></div>
        <div class="fld" style="flex:1;min-width:200px"><label>Buscar</label><input class="inp sm" data-vhf="q" value="${Util.esc(F.q)}" placeholder="Referencia, OP, causa, novedad…"></div>
        <span class="muted">${L.length} variación(es)</span></div>
      <div class="tscroll"><table class="t vh-t"><thead><tr><th class="l">Registrada</th><th class="l">Programa</th><th class="l">Impacta</th><th class="l">Máquina</th><th class="l">Referencia</th><th>Solicitado</th><th class="l">Aplicado por mes</th><th>Pendiente</th><th class="l">Último estado</th><th class="l">Solicita / causa</th><th class="l">Trazabilidad</th></tr></thead><tbody>
      ${
        L.map(e => {
          const [el, ec] = estTxt(e);
          const ap = e.eventos.reduce((a, x) => {
            if (x.tipo === 'ejecutada' || x.tipo === 'revertida') a[x.mes] = (a[x.mes] || 0) + x.delta;
            return a;
          }, {});
          const open = UI.vhOpen === e.id;
          const nov = e.eventos.filter(x => x.tipo === 'novedad').length;
          return `<tr class="${open ? 'vh-open' : ''}"><td class="l">${e.fecha ? Util.fd(Util.parseLocal(e.fecha)) : Util.fd(new Date(e.creada))}</td><td class="l">${Util.esc(VariacionesHistorico.ymShort(e.origen))}</td><td class="l">${(e.meses || []).map(k => `<span class="tag ${k === S.mes ? 'info' : ''}">${Util.esc(VariacionesHistorico.ymShort(k))}</span>`).join(' ')}</td>
          <td class="l">${Util.esc(e.maqNombre)}</td><td class="l"><b>${Util.esc(e.ref)}</b><div class="muted" style="font-size:11px;max-width:200px;overflow:hidden;text-overflow:ellipsis">${Util.esc(e.desc || '')}</div></td>
          <td><b>${(e.sol > 0 ? '+' : '') + Util.n0(e.sol)}</b></td><td class="l">${
            Object.entries(ap)
              .filter(([, d]) => d)
              .map(([k, d]) => `${Util.esc(VariacionesHistorico.ymShort(k))} <b>${(d > 0 ? '+' : '') + Util.n0(d)}</b>`)
              .join(' · ') || '<span class="muted">—</span>'
          }</td>
          <td>${VariacionesHistorico.vhPendiente(e) ? `<span class="tag warn">${Util.n0(VariacionesHistorico.vhPendiente(e))}</span>` : '<span class="tag good">0</span>'}</td><td class="l"><span class="tag ${ec}">${Util.esc(el)}</span></td>
          <td class="l" style="white-space:normal;max-width:220px"><b>${Util.esc(e.solicita || '')}</b> ${Util.esc(e.causa || '')}</td>
          <td style="white-space:nowrap"><button class="btn sm" data-act="vhOpen" data-id="${e.id}">${open ? '▾' : '▸'} ${e.eventos.length}${nov ? ' · ' + nov + ' nov.' : ''}</button> <button class="btn sm" data-act="vhNov" data-id="${e.id}" title="Agregar novedad">+ Nov.</button> <button class="btn sm" data-act="vhMeses" data-id="${e.id}" title="Meses a los que impacta">📅</button></td></tr>
          ${
            open
              ? `<tr class="vh-ev"><td colspan="11"><div class="vh-tl">${e.eventos
                  .slice()
                  .sort((a, b) => a.t.localeCompare(b.t))
                  .map(x => {
                    const [l, c] = VH_EV[x.tipo] || [x.tipo, ''];
                    const t = new Date(x.t);
                    return `<div class="vh-item"><span class="vh-dot ${c}"></span><span class="muted">${Util.fd(t)} ${Util.pad(t.getHours())}:${Util.pad(t.getMinutes())}</span> <span class="tag ${c}">${Util.esc(l)}</span> <span class="muted">programa ${Util.esc(VariacionesHistorico.ymShort(x.mes))}</span> ${x.delta ? `<b>${(x.delta > 0 ? '+' : '') + Util.n0(x.delta)} cj</b>` : ''} ${Util.esc(x.detalle || '')}</div>`;
                  })
                  .join('')}</div></td></tr>`
              : ''
          }`;
        }).join('') ||
        `<tr><td colspan="11" class="muted" style="padding:16px;text-align:center">Aún no hay variaciones en el histórico.</td></tr>`
      }
      </tbody></table></div></section>`;
  }

  /**
   * Descarga el histórico general de variaciones en Excel (una fila por variación con lo solicitado, aplicado y
   * pendiente).
   */
  static async vhDownload() {
    const wb = XLSX.utils.book_new();
    const A = VariacionesHistorico.vhAll().map(e => ({
      Registrada: e.fecha || (e.creada || '').slice(0, 10),
      Programa: VariacionesHistorico.ymName(e.origen),
      Impacta: (e.meses || []).map(VariacionesHistorico.ymName).join(', '),
      Máquina: e.maqNombre,
      Referencia: XmlPlantilla.numOrStr(e.ref),
      Descripción: e.desc,
      'Cajas solicitadas': e.sol,
      'Cajas aplicadas': VariacionesHistorico.vhAplicado(e),
      Pendiente: VariacionesHistorico.vhPendiente(e),
      Solicita: e.solicita,
      Causa: e.causa,
      OP: e.opsTxt,
      Novedades: e.eventos
        .filter(x => x.tipo === 'novedad')
        .map(x => x.detalle)
        .join(' | ')
    }));
    const B = VariacionesHistorico.vhAll()
      .flatMap(e =>
        e.eventos.map(x => ({
          Fecha: new Date(x.t),
          'Programa del evento': VariacionesHistorico.ymName(x.mes),
          Máquina: e.maqNombre,
          Referencia: XmlPlantilla.numOrStr(e.ref),
          Evento: (VH_EV[x.tipo] || [x.tipo])[0],
          Cajas: x.delta || null,
          Detalle: x.detalle,
          'Variación (registrada)': e.fecha,
          'Programa de origen': VariacionesHistorico.ymName(e.origen)
        }))
      )
      .sort((a, b) => a.Fecha - b.Fecha);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(A), 'Variaciones');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(B, {cellDates: true, dateNF: 'dd/mm/yyyy hh:mm'}),
      'Trazabilidad'
    );
    XLSX.writeFile(wb, `Historico_variaciones_${LINE.nombre}_${Util.dkey(new Date())}.xlsx`);
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * HISTÓRICO GENERAL DE VARIACIONES
 *    Vive en el espacio de trabajo (WS.varHist), no en un mes: así una variación solicitada en un mes puede
 *    impactar el programa de otro. Cada entrada guarda la solicitud y una lista de eventos (registrada,
 *    aceptada, ejecutada, revertida…). Cajas aplicadas = suma de los eventos "ejecutada" y "revertida";
 *    pendiente = solicitado − aplicado.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Tipos de evento del histórico: [texto, color]. */
const VH_EV = {
  registrada: ['Registrada', ''],
  importada: ['Desde el Excel', ''],
  aceptada: ['Aceptada', 'info'],
  rechazada: ['Rechazada', 'bad'],
  ejecutada: ['Ejecutada', 'good'],
  revertida: ['Revertida', 'warn'],
  eliminada: ['Eliminada del programa', 'bad'],
  traida: ['Traída a otro mes', 'info'],
  repartida: ['Reparto recalculado', ''],
  novedad: ['Novedad', 'info'],
  editada: ['Editada', '']
};
