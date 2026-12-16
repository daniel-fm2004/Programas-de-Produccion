/**
 * @modulo interfaz/render.js
 *
 * Render general: dibuja la vista activa según UI.tab, el menú de meses y el filtro de máquina. Incluye las
 * reglas de indicadores por máquina (kpiOn) y familias para el S.A.
 *
 * Clase Render — métodos: render, renderMesMenu, renderFilter, visMaqs, kpiDef, kpiOn, kpiBox, kpiTag,
 *         famDef, famOf, familias, typeColor, razonOptions, todayIdx
 *
 * Define: TIPOS
 * Usa:    configuracion-linea.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js,
 *         vistas/alimentacion.js, vistas/arbol-perdidas.js, vistas/configuracion.js, vistas/cumplimiento.js,
 *         vistas/datos.js, vistas/gantt.js, vistas/mot.js, vistas/movimientos.js, vistas/novedades.js,
 *         vistas/reporte-cdi.js, vistas/ruedas-y-ciclos.js, vistas/schedule-adherence.js,
 *         vistas/seguimiento.js, vistas/variaciones/pagina.js
 */
'use strict';
class Render {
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
    C = Motor.compute();
    Util.$('#projName').textContent = S.nombre;
    Util.$('#lineT1').textContent = 'Programa de producción · ' + LINE.nombre;
    Util.$('#lineLogo').textContent = LINE.logo;
    Util.$$('.snav button[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === UI.tab));
    Render.renderFilter();
    const main = Util.$('#main');
    const sx = main.querySelector('.gwrap')?.scrollLeft,
      sy = window.scrollY;
    Render.renderMesMenu();
    ({
      gantt: Gantt.renderGantt,
      ali: Alimentacion.renderAli,
      mov: Movimientos.renderMov,
      cump: Cumplimiento.renderCump,
      var: VariacionesPagina.renderVar,
      nov: Novedades.renderNov,
      cfg: VistaConfiguracion.renderCfg,
      datos: VistaDatos.renderDatos,
      mot: Mot.renderMot,
      sa: ScheduleAdherence.renderSA,
      cdi: ReporteCdi.renderCdi,
      seg: Seguimiento.renderSeg,
      arbol: ArbolPerdidas.renderArbol,
      rc: RuedasCiclos.renderRC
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
    return !m ? true : m.kpi != null ? m.kpi !== false : Render.kpiDef(m);
  }

  /** Casilla HTML para marcar o desmarcar una máquina en los indicadores. */
  static kpiBox(m) {
    return `<input type="checkbox" data-kpi="${m.id}" ${Render.kpiOn(m) ? 'checked' : ''} title="${Render.kpiOn(m) ? 'Afecta los indicadores (CVP, Schedule Adherence, seguimiento). Desmarque para excluirla.' : 'No afecta los indicadores. Marque para incluirla.'}" style="margin-right:6px;vertical-align:-2px">`;
  }

  /** Etiqueta "no afecta" para máquinas fuera de los indicadores. */
  static kpiTag(m) {
    return Render.kpiOn(m) ? '' : ' <span class="tag" title="Excluida de los indicadores">no afecta</span>';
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
    return !m ? '' : m.familia || Render.famDef(m);
  }

  /** Lista de familias distintas del mes. */
  static familias() {
    return [...new Set(S.maquinas.map(Render.famOf))];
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
}

/** Tipos de orden que se pueden elegir. */
const TIPOS = [
  ['normal', 'Normal'],
  ['prio', 'Prioridad fabricación'],
  ['ensayo', 'Ensayo / 1ra producción'],
  ['mant', 'Mantenimiento'],
  ['paro', 'Paro programado']
];
