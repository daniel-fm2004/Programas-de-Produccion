/**
 * js/interfaz/interfaz.js
 *
 * Clase Interfaz: render() dibuja la pestaña activa; ventanas emergentes (modal) y las de órdenes
 * (programar referencia, agregar paro, editar día, dividir orden); familias de máquinas e indicadores.
 */
'use strict';

class Interfaz {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 1. DIBUJO GENERAL
   *    Cada cambio termina en render(): recalcula todo el programa (compute) y vuelve a dibujar la pestaña
   *    activa desde cero. Las vistas no guardan estado propio; leen S (datos) y C (cálculo).
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Recalcula el programa (C = compute()) y dibuja la pestaña activa (UI.tab) en <main>.
   * Conserva la posición del scroll horizontal del GANTT y vertical de la página, y actualiza los contadores
   * del menú lateral (alertas de seguimiento y celdas por alimentar).
   */
  static render() {
    if (LineaNegocio.esGeneral()) {
      LineaNegocio.lnAplicar(); // nombre, logo y colores de la línea de negocio
      if (!S.maquinas.length) UI.tab = 'lin'; // sin máquinas solo tiene sentido la pestaña de la línea
    }
    Util.$$('.solo-general').forEach(b => b.classList.toggle('hidden', !LineaNegocio.esGeneral()));
    Util.$$('.no-general').forEach(b => b.classList.toggle('hidden', LineaNegocio.esGeneral()));
    if (typeof Variaciones !== 'undefined') Variaciones.vhAuto(); // variaciones de otros meses que impactan este
    C = Motor.compute();
    Util.$('#projName').textContent = S.nombre;
    Util.$('#lineT1').textContent = 'Programa de producción · ' + LINE.nombre;
    Util.$('#lineLogo').textContent = LINE.logo;
    Util.$$('.snav button[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === UI.tab));
    Interfaz.renderFilter();
    const main = Util.$('#main');
    const sx = main.querySelector('.gwrap')?.scrollLeft,
      sy = window.scrollY;
    Interfaz.renderMesMenu();
    ({
      gantt: Gantt.renderGantt,
      ali: Alimentacion.renderAli,
      mov: Movimientos.renderMov,
      cump: Cumplimiento.renderCump,
      var: Variaciones.renderVar,
      nov: Novedades.renderNov,
      cfg: VistaConfiguracion.renderCfg,
      datos: VistaDatos.renderDatos,
      mot: Mot.renderMot,
      sa: ScheduleAdherence.renderSA,
      cdi: ReporteCdi.renderCdi,
      seg: Seguimiento.renderSeg,
      arbol: ArbolPerdidas.renderArbol,
      rc: RuedasCiclos.renderRC,
      lin: LineaNegocio.renderLinea
    })[UI.tab](main);
    Seguimiento.segBadge();
    const pn = Alimentacion.aliPending();
    const bd = Util.$('#aliBadge');
    bd.textContent = pn;
    bd.classList.toggle('hidden', !pn);
    bd.title = pn + ' celdas de fin de semana por alimentar';
    const gw = main.querySelector('.gwrap');
    if (gw && sx != null) Util.$$('.gwrap', main).forEach(g => (g.scrollLeft = sx));
    window.scrollTo(0, sy);
  }

  /** Dibuja el menú de meses guardados del encabezado. */
  static renderMesMenu() {
    Util.$('#mesTxt').textContent = Estado.mesNombre(S.mes);
    const ks = Object.keys(WS.meses).sort().reverse();
    Util.$('#mesPop').innerHTML =
      `<div class="sec">Programas guardados</div>` +
      ks
        .map(k => {
          const st = WS.meses[k];
          const nz = (st.zpCargas || []).length;
          return `<button class="mi ${k === S.mes ? 'on' : ''}" data-act="goMes" data-k="${k}">📅 ${Util.esc(Estado.mesNombre(k))}<small>${(st.ordenes || []).length} órdenes${nz ? ' · ' + nz + ' ZP11N' : ''}</small></button>`;
        })
        .join('') +
      `<hr><button class="mi" data-act="new">＋ Nuevo mes…</button><button class="mi" data-act="meses">📚 Gestionar meses…</button>`;
  }

  /**
   * Dibuja el filtro de máquinas (chips) en las pestañas que lo usan: GANTT, Movimientos, Cumplimiento y
   * Alimentación.
   */
  static renderFilter() {
    const showF = ['gantt', 'mov', 'cump', 'ali'].includes(UI.tab);
    const el = Util.$('#mfilter');
    Util.$('#mfilterBox').classList.toggle('hidden', !showF);
    el.innerHTML =
      `<button class="chip ${UI.maq === 'ALL' ? 'on' : ''}" data-m="ALL">Todas</button>` +
      S.maquinas
        .map(
          m =>
            `<button class="chip ${UI.maq === m.id ? 'on' : ''}" data-m="${m.id}"><i style="background:${m.color}"></i>${Util.esc(m.nombre)}</button>`
        )
        .join('');
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 2. MÁQUINAS QUE AFECTAN LOS INDICADORES Y FAMILIAS
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Máquinas visibles según el filtro (todas o la elegida). */
  static visMaqs() {
    return S.maquinas.filter(m => UI.maq === 'ALL' || UI.maq === m.id);
  }

  /**
   * Valor por defecto de "afecta indicadores": en Wipes, FLATPACK 2 y SOFIA no afectan; las demás sí.
   * máquinas que afectan los indicadores (CVP, S.A, seguimiento). Por defecto todas, salvo en Wipes FLATPACK 2
   * (apagada) y SOFIA (piloto)
   */
  static kpiDef(m) {
    return !(LINE.tipo === 'WIPES' && /^(FLATPACK\s*2|SOFIA)/i.test(String(m.nombre || '').trim()));
  }

  /**
   * ¿La máquina afecta los indicadores (CVP, Schedule Adherence, Seguimiento)? Usa la casilla de la máquina
   * (m.kpi) o el valor por defecto.
   */
  static kpiOn(m) {
    if (typeof m === 'string') m = Motor.maqById(m);
    return !m ? true : m.kpi != null ? m.kpi !== false : Interfaz.kpiDef(m);
  }

  /** Casilla HTML para marcar o desmarcar una máquina en los indicadores. */
  static kpiBox(m) {
    return `<input type="checkbox" data-kpi="${m.id}" ${Interfaz.kpiOn(m) ? 'checked' : ''} title="${Interfaz.kpiOn(m) ? 'Afecta los indicadores (CVP, Schedule Adherence, seguimiento). Desmarque para excluirla.' : 'No afecta los indicadores. Marque para incluirla.'}" style="margin-right:6px;vertical-align:-2px">`;
  }

  /** Etiqueta "no afecta" para máquinas fuera de los indicadores. */
  static kpiTag(m) {
    return Interfaz.kpiOn(m) ? '' : ' <span class="tag" title="Excluida de los indicadores">no afecta</span>';
  }

  /**
   * Familia por defecto de una máquina (agrupa el Schedule Adherence), por el nombre de la máquina:
   *   KOALA → TAMPONES;  SOFIA → POMYS;  FLATPACK / FP / CROSSFOLDING / SACHET → WIPES;
   *   SARA / SILVIA → FEMPRO;  INCO / FLOW → INCO.
   * Si el nombre no coincide: Tampones → TAMPONES, Wipes → WIPES; si no, la familia de la hoja IOP donde aparece la
   * máquina (si hay varias) o el nombre de la línea. La familia escrita a mano en el S.A (m.familia) manda sobre esta.
   */
  static famDef(m) {
    const n = String(m.nombre || '').toUpperCase();
    // Tampones: KOALA 1, 2 y 3
    if (/KOALA/.test(n)) return 'TAMPONES';
    // POMYS: SOFIA 1 (va antes que Wipes para que no quede en WIPES)
    if (/SOFIA/.test(n)) return 'POMYS';
    // Wipes: FLATPACK 3 y 4, CROSSFOLDING 2 y SACHET
    if (/FLATPACK|^FP|CROSS|SACHET/.test(n)) return 'WIPES';
    // Absorbentes: líneas FEMPRO e INCO
    if (/SARA|SILVIA/.test(n)) return 'FEMPRO';
    if (/INCO|FLOW/.test(n)) return 'INCO';
    // respaldo por programa, para máquinas con otro nombre
    if (LINE.tipo === 'TAMPONES') return 'TAMPONES';
    if (LINE.tipo === 'WIPES') return 'WIPES';
    for (const [k, v] of Object.entries(S.iop || {}))
      if ((v.maqs || []).includes(m.id) && Object.keys(S.iop).length > 1) return k;
    return LINE.nombre || 'General';
  }

  /** Familia de una máquina: la elegida por el usuario (m.familia) o la de famDef. */
  static famOf(m) {
    if (typeof m === 'string') m = Motor.maqById(m);
    return !m ? '' : m.familia || Interfaz.famDef(m);
  }

  /** Lista de familias distintas del mes. */
  static familias() {
    return [...new Set(S.maquinas.map(Interfaz.famOf))];
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 3. AYUDANTES DE PRESENTACIÓN
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Color de la barra de una orden: mantenimiento, ensayo y prioridad tienen color propio; las demás, el de la
   * máquina.
   */
  static typeColor(o, m) {
    return {mant: 'var(--mant)', ensayo: 'var(--ensayo)', prio: 'var(--prio)'}[o.tipo] || m.color;
  }

  /** Opciones del selector de razón (árbol de pérdidas) con la razón actual seleccionada. */
  static razonOptions(sel) {
    let h = `<option value="">—</option>`;
    for (const r of S.razones)
      h += `<option value="${Util.esc(r.expl)}" ${sel === r.expl ? 'selected' : ''} title="${Util.esc(r.motivos.join(' · '))}">${Util.esc(r.expl)}</option>`;
    if (sel && !S.razones.some(r => r.expl === sel)) h += `<option selected>${Util.esc(sel)}</option>`;
    return h;
  }

  /** Índice del día productivo de hoy. */
  static todayIdx() {
    return Motor.dayIndexOf(new Date());
  }

  /**
   * Abre una ventana emergente y la devuelve (elemento .overlay).
   * @param title  título
   * @param body   HTML del contenido
   * @param ok     texto del botón principal (null = sin botón)
   * @param cancel texto del botón cancelar (null = sin botón)
   * @param wide   ventana ancha
   * @param onOk   función(ov) al aceptar; si devuelve false, la ventana no se cierra
   * @param onOpen función(ov) apenas se abre (para conectar eventos)
   * @param extra  HTML adicional a la izquierda de los botones
   * Se cierra con ✕, Cancelar, Escape o clic fuera; Enter en un campo equivale a Aceptar.
   */
  static modal({title, body, ok = 'Aceptar', cancel = 'Cancelar', wide = false, onOk, onOpen, extra = ''}) {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="modal-h"><h3>${title}</h3><button class="iconbtn" data-x>✕</button></div><div class="modal-b">${body}</div>
      <div class="modal-f">${extra}<div style="flex:1"></div>${cancel ? `<button class="btn" data-x>${cancel}</button>` : ''}${ok ? `<button class="btn primary" data-ok>${ok}</button>` : ''}</div></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('mousedown', e => {
      if (e.target === ov) close();
    });
    Util.$$('[data-x]', ov).forEach(b => (b.onclick = close));
    const okb = Util.$('[data-ok]', ov);
    if (okb)
      okb.onclick = () => {
        if (onOk && onOk(ov) === false) return;
        close();
      };
    ov.addEventListener('keydown', e => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && okb) okb.click();
    });
    if (onOpen) onOpen(ov);
    setTimeout(() => {
      const f = Util.$('input:not([type=hidden]),select', ov);
      if (f) f.focus();
    }, 30);
    return ov;
  }

  /**
   * Ventana "Programar referencia": elige máquina, posición en la secuencia, referencia, cajas, OP y tipo, y
   * agrega la orden.
   */
  static addOrderModal(maq) {
    maq = maq || (UI.maq !== 'ALL' ? UI.maq : S.maquinas[0].id);
    const posOpts = m =>
      `<option value="end">Al final de la secuencia</option>` +
      S.ordenes
        .filter(o => o.maq === m)
        .map(
          (o, k) =>
            `<option value="${o.id}">Después de #${k + 1} · ${o.tipo === 'paro' ? 'PARO' : Util.esc(o.ref)}${o.op ? ' (OP ' + Util.esc(o.op) + ')' : ''}</option>`
        )
        .join('');
    Interfaz.modal({
      title: 'Programar referencia',
      ok: 'Agregar al programa',
      body: `<div class="frm">
      <div class="fld"><label>Máquina</label><select class="inp" id="aoM">${S.maquinas.map(m => `<option value="${m.id}" ${m.id === maq ? 'selected' : ''}>${Util.esc(m.nombre)}</option>`).join('')}</select></div>
      <div class="fld"><label>Posición</label><select class="inp" id="aoP">${posOpts(maq)}</select></div>
      <div class="fld full"><label>Referencia *</label><input class="inp" id="aoR" list="aoRL" placeholder="Código o descripción"><datalist id="aoRL"></datalist><div class="hint" id="aoRD"></div></div>
      <div class="fld"><label>Cajas programadas *</label><input class="inp num" id="aoC" type="number" min="0" step="any"></div>
      <div class="fld"><label>Orden de producción (OP) <span class="muted">— opcional</span></label><input class="inp" id="aoO" placeholder="Se puede asignar después en el Gantt"></div>
      <div class="fld"><label>Tipo</label><select class="inp" id="aoT">${TIPOS.filter(t => t[0] !== 'paro')
        .map(([k, l]) => `<option value="${k}">${l}</option>`)
        .join('')}</select></div>
      <div class="fld"><label>Nota</label><input class="inp" id="aoN"></div>
      <div class="full note">Las referencias de ${Util.esc(LINE.nombre.toLowerCase())} son lineales: no hay madres ni hijas. La orden se identifica por su <b>referencia</b> y, cuando exista, por su <b>OP</b>; con la OP, la ZP11N alimenta la producción real automáticamente.</div>
    </div>`,
      onOpen: ov => {
        const fill = () => {
          const m = Util.$('#aoM', ov).value;
          Util.$('#aoRL', ov).innerHTML = S.catalogo
            .filter(c => c.maq === m)
            .concat(S.catalogo.filter(c => c.maq !== m))
            .map(c => `<option value="${Util.esc(c.ref)}">${Util.esc(c.desc)} · ${c.maq}</option>`)
            .join('');
          Util.$('#aoP', ov).innerHTML = posOpts(m);
          upd();
        };
        const upd = () => {
          const m = Util.$('#aoM', ov).value,
            r = Util.$('#aoR', ov).value.trim();
          const c = Motor.findCat(m, r);
          Util.$('#aoRD', ov).innerHTML = !r
            ? ''
            : c
              ? `${Util.esc(c.desc)} · conteo ${c.conteo}/caja · vel. real ${Util.n1(c.velNom * c.me)} und/min${Motor.findCat(m, r, true) ? '' : ' · <b style="color:var(--warn)">configurada en ' + c.maq + '</b>'}`
              : '<span style="color:var(--bad)">No existe en el catálogo: se creará al agregar (complete sus datos en Configuración).</span>';
          const cj = +Util.$('#aoC', ov).value;
          if (c && cj)
            Util.$('#aoRD', ov).innerHTML +=
              ` · ${Util.n0(cj * c.conteo)} und ≈ ${Util.fH((cj * c.conteo) / (c.velNom * c.me || 1))}`;
        };
        Util.$('#aoM', ov).onchange = fill;
        Util.$('#aoR', ov).oninput = upd;
        Util.$('#aoC', ov).oninput = upd;
        fill();
      },
      onOk: ov => {
        const m = Util.$('#aoM', ov).value,
          ref = Util.$('#aoR', ov).value.trim(),
          cj = Util.parseNum(Util.$('#aoC', ov).value);
        if (!ref) {
          Util.toast('Indique la referencia');
          return false;
        }
        if (!(cj > 0)) {
          Util.toast('Indique las cajas programadas');
          return false;
        }
        Estado.mutate(
          () => {
            if (!S.catalogo.some(c => c.ref === ref))
              S.catalogo.push({
                ref,
                desc: 'REFERENCIA ' + ref,
                maq: m,
                me: 0.6,
                velNom: 120,
                conteo: 1300,
                familia: ''
              });
            const o = {
              id: Util.uid(),
              maq: m,
              op: Util.$('#aoO', ov).value.trim(),
              ref,
              cajas: cj,
              tipo: Util.$('#aoT', ov).value,
              nota: Util.$('#aoN', ov).value,
              razon: '',
              real: {}
            };
            const pos = Util.$('#aoP', ov).value;
            if (pos === 'end') {
              const last = [...S.ordenes].reverse().find(x => x.maq === m);
              const j = last ? S.ordenes.indexOf(last) + 1 : S.ordenes.length;
              S.ordenes.splice(j, 0, o);
            } else S.ordenes.splice(S.ordenes.findIndex(x => x.id === pos) + 1, 0, o);
          },
          'Referencia ' + ref + ' programada',
          {
            log: {
              tipo: 'Secuencia',
              desc: `Referencia ${ref} programada: ${Util.n0(cj)} cj${Util.$('#aoO', ov).value.trim() ? ', OP ' + Util.$('#aoO', ov).value.trim() : ', sin OP'} (${Util.$('#aoP', ov).value === 'end' ? 'al final' : Util.$('#aoP', ov).selectedOptions[0].textContent.toLowerCase()})`,
              maq: m
            }
          }
        );
      }
    });
  }

  /**
   * Ventana "Paro programado en la secuencia": agrega un paro con duración en horas (negativa = devuelve tiempo
   * y adelanta la secuencia).
   */
  static addParoModal(maq) {
    maq = maq || (UI.maq !== 'ALL' ? UI.maq : S.maquinas[0].id);
    Interfaz.modal({
      title: 'Paro programado en la secuencia',
      ok: 'Agregar',
      body: `<div class="frm">
      <div class="fld"><label>Máquina</label><select class="inp" id="apM">${S.maquinas.map(m => `<option value="${m.id}" ${m.id === maq ? 'selected' : ''}>${Util.esc(m.nombre)}</option>`).join('')}</select></div>
      <div class="fld"><label>Duración (horas)</label><input class="inp num" id="apH" type="number" step="any" value="8"><div class="hint">Negativo (p. ej. −4) adelanta las órdenes siguientes ese tiempo: úselo para recuperar tiempo o corregir un paro que no ocurrió.</div></div>
      <div class="fld full"><label>Motivo</label><input class="inp" id="apN" placeholder="Mantenimiento, ensayo, limpieza…"></div>
      <div class="full note">El paro ocupa su posición en la secuencia y desplaza las órdenes siguientes. Para un paro en una fecha fija (plenaria, mantenimiento calendario), use mejor el calendario de disponibilidad.</div></div>`,
      onOk: ov => {
        const m = Util.$('#apM', ov).value,
          hrs = Util.parseNum(Util.$('#apH', ov).value);
        if (!hrs) {
          Util.toast('Indique las horas (positivas = paro, negativas = adelanto)');
          return false;
        }
        Estado.mutate(
          () => {
            const last = [...S.ordenes].reverse().find(x => x.maq === m);
            const j = last ? S.ordenes.indexOf(last) + 1 : S.ordenes.length;
            S.ordenes.splice(j, 0, {
              id: Util.uid(),
              maq: m,
              op: '',
              ref: '99999',
              cajas: 0,
              horas: hrs,
              tipo: 'paro',
              nota: Util.$('#apN', ov).value || 'Paro programado',
              razon: '',
              real: {}
            });
          },
          'Paro agregado',
          {
            log: {
              tipo: 'Secuencia',
              desc: `Paro en la secuencia: ${Util.$('#apN', ov).value || 'Paro programado'} · ${hrs} h`,
              maq: m
            }
          }
        );
      }
    });
  }

  /** Ventana para editar un día de una máquina: minutos de turno y paros del día (motivo y minutos). */
  static editDayModal(mid, d) {
    const m = Motor.maqById(mid),
      e = Util.clone(Motor.dayCfg(mid, d) || {}),
      ds = Motor.dayStart(d);
    const paros = e.paros || [];
    const base = e.base != null ? e.base : S.plantilla[ds.getDay()];
    const row = (p = {motivo: '', min: ''}) =>
      `<div class="pr"><input class="inp sm" list="paroL" placeholder="Motivo" value="${Util.esc(p.motivo)}"><input class="inp sm num" type="number" placeholder="minutos" value="${p.min}"><button class="iconbtn del" data-rm>✕</button></div>`;
    Interfaz.modal({
      title: `${Util.esc(m.nombre)} · ${DOW[ds.getDay()]} ${Util.fd(ds)}`,
      ok: 'Guardar día',
      body: `
      <div class="frm"><div class="fld"><label>Minutos base del día</label><input class="inp num" type="number" id="edB" value="${base}"><div class="hint">Plantilla para ${DOW[ds.getDay()]}: ${S.plantilla[ds.getDay()]} min</div></div>
      <div class="fld"><label>Disponible resultante</label><div class="inp" id="edR" style="background:var(--surface-2)"></div></div>
      <div class="fld full"><label>Paros del día</label><div class="parolist" id="edP">${paros.map(row).join('')}</div><button class="btn sm" id="edAdd">＋ Agregar paro</button>
        <datalist id="paroL"><option>Mantenimiento</option><option>Plenaria interna</option><option>Plenaria gerencial</option><option>Entrenamiento</option><option>Falta de material</option><option>Festivo</option><option>Limpieza profunda</option></datalist></div>
      <div class="fld full"><label><input type="checkbox" id="edAll"> Aplicar este día a todas las máquinas</label></div></div>`,
      onOpen: ov => {
        const calc = () => {
          const b = +Util.$('#edB', ov).value || 0;
          const p = Util.$$('.pr', ov).reduce((a, r) => a + (+Util.$$('input', r)[1].value || 0), 0);
          Util.$('#edR', ov).textContent =
            `${Util.fH(Math.max(0, b - p))} (${Math.max(0, b - p)} min) · paros ${Util.fH(p)}`;
        };
        Util.$('#edAdd', ov).onclick = () => {
          Util.$('#edP', ov).insertAdjacentHTML('beforeend', row());
          calc();
        };
        ov.addEventListener('input', calc);
        ov.addEventListener('click', e => {
          if (e.target.closest('[data-rm]')) {
            e.target.closest('.pr').remove();
            calc();
          }
        });
        calc();
      },
      onOk: ov => {
        const b = +Util.$('#edB', ov).value;
        const ps = Util.$$('.pr', ov)
          .map(r => {
            const [a, c] = Util.$$('input', r);
            return {motivo: a.value.trim() || 'Paro', min: +c.value || 0};
          })
          .filter(p => p.min !== 0);
        const targets = Util.$('#edAll', ov).checked ? S.maquinas.map(x => x.id) : [mid];
        Estado.mutate(
          () => {
            for (const t of targets) {
              const ne = {};
              if (b !== S.plantilla[ds.getDay()]) ne.base = b;
              if (ps.length) ne.paros = ps;
              if (Object.keys(ne).length) S.calendario[t][d] = ne;
              else delete S.calendario[t][d];
            }
          },
          'Disponibilidad actualizada',
          {
            log: {
              tipo: 'Disponibilidad',
              desc: `${targets.length > 1 ? 'Todas las máquinas' : m.nombre} · ${DOW[ds.getDay()]} ${Util.fd(ds)}: base ${b} min${ps.length ? ', paros ' + ps.map(p => p.motivo + ' ' + p.min + ' min').join(', ') : ', sin paros'} → disponible ${Util.fH(Math.max(0, b - ps.reduce((a, p) => a + p.min, 0)))}`,
              maq: targets.length > 1 ? '' : mid
            }
          }
        );
      }
    });
  }

  /**
   * Ventana "Dividir orden": parte una orden en dos.
   *   orden original = A cajas;  orden nueva = total − A cajas (justo después, con la OP que se indique y sin
   *   real).
   */
  static splitModal(id) {
    const o = S.ordenes.find(x => x.id === id);
    Interfaz.modal({
      title: `Dividir orden ${o.op ? 'OP ' + Util.esc(o.op) : Util.esc(o.ref)}`,
      ok: 'Dividir',
      body: `<div class="frm"><div class="fld"><label>Cajas que quedan en esta orden</label><input class="inp num" id="spA" type="number" value="${Math.round(o.cajas / 2)}"></div>
      <div class="fld"><label>Cajas de la nueva orden</label><input class="inp num" id="spB" type="number" value="${o.cajas - Math.round(o.cajas / 2)}" disabled></div>
      <div class="fld full"><label>OP de la nueva orden (opcional)</label><input class="inp" id="spO"></div></div>`,
      onOpen: ov => {
        Util.$('#spA', ov).oninput = () =>
          (Util.$('#spB', ov).value = Util.n1(o.cajas - (+Util.$('#spA', ov).value || 0)));
      },
      onOk: ov => {
        const a = +Util.$('#spA', ov).value;
        if (!(a > 0 && a < o.cajas)) {
          Util.toast('Cantidad no válida');
          return false;
        }
        Estado.mutate(
          () => {
            const b = o.cajas - a;
            o.cajas = a;
            const n = Object.assign(Util.clone(o), {
              id: Util.uid(),
              cajas: b,
              op: Util.$('#spO', ov).value.trim(),
              real: {},
              razon: '',
              vars: undefined
            });
            S.ordenes.splice(S.ordenes.indexOf(o) + 1, 0, n);
          },
          'Orden dividida',
          {
            log: {
              tipo: 'Cantidad',
              desc: `Orden dividida: ${oDesc(o)} ${Util.n0(o.cajas)} cj → ${Util.n0(a)} + ${Util.n0(o.cajas - a)} cj`,
              maq: o.maq
            }
          }
        );
      }
    });
  }
}

/** Tipos de orden que se pueden elegir. */
const TIPOS = [
  ['normal', 'Normal'],
  ['prio', 'Prioridad fabricación'],
  ['ensayo', 'Ensayo / 1ra producción'],
  ['mant', 'Mantenimiento'],
  ['paro', 'Paro programado']
];
