/**
 * js/vistas/variaciones.js
 *
 * Clase Variaciones: TODO lo de variaciones. Volumen, reglas de reparto, histórico, página y sub-pestañas,
 * formulario, balanceo entre máquinas, tablas con comentarios, ejecución y resaltado.
 */
'use strict';

class Variaciones {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * VOLUMEN POR MÁQUINA (SR / FC / plan de producción)
   *    SR  = volumen comprometido del mes (Sales Requirement), en unidades;  FC = pronóstico.
   *    Plan de producción = Σ (cajas de cada orden × conteo) de la máquina.
   *    Disponible para balanceo = SR − plan de producción   (negativo = se programó más de lo comprometido).
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  // Lee de la hoja MOVIMIENTOS las casillas FC / SR <mes> / PP o Plan de producción de cada bloque "BALANCEO DE LÍNEA <máquina>"
  static parseVolMaq(rows, idOf) {
    const out = {};
    let mid = null;
    for (const r of rows) {
      if (!r) continue;
      for (const v of r)
        if (typeof v === 'string') {
          const m = /balanceo\s+de\s+l[ií]nea\s+(.+)$/i.exec(v.trim());
          if (m) {
            mid = idOf(m[1].trim());
            break;
          }
        }
      if (!mid) continue;
      const lb = typeof r[1] === 'string' ? r[1].trim() : '',
        x = r[2];
      if (!lb || typeof x !== 'number') continue;
      const V = (out[mid] = out[mid] || {});
      if (/^sr\b/i.test(lb) && V.sr == null) {
        V.sr = x;
        V.lbl = lb.replace(/\s+/g, ' ').replace(/^sr/i, 'SR');
      } else if (/^fc\b/i.test(lb) && V.fc == null) V.fc = x;
      else if (/^(pp|plan)/i.test(lb) && V.ppX == null) V.ppX = x;
    }
    return out;
  }

  /** Unidades en millones (3 decimales si es menos de 10 millones, si no 2). Ej.: 4.250.000 → "4,250". */
  static MM(v) {
    return v == null || v === '' || isNaN(v)
      ? '–'
      : (v / 1e6).toLocaleString('es-CO', {
          minimumFractionDigits: Math.abs(v) < 1e7 ? 3 : 2,
          maximumFractionDigits: Math.abs(v) < 1e7 ? 3 : 2
        });
  }

  /** Plan de producción de la máquina en unidades = Σ cajas × conteo de sus órdenes (+ extra). */
  static ppMaq(mid, extra = 0) {
    if (!C) return 0;
    let s = 0;
    for (const o of S.ordenes)
      if (o.maq === mid && o.tipo !== 'paro') {
        const r = C.ord[o.id];
        s += (+o.cajas || 0) * (r ? r.conteo || 0 : 0);
      }
    return s + extra;
  }

  /** Volumen de una máquina: {V (datos guardados), sr, pp (plan), disp = sr − pp}. */
  static volInfo(mid) {
    const V = (S.volMaq || {})[mid] || {};
    const pp = Variaciones.ppMaq(mid);
    const sr = V.sr != null && V.sr !== '' ? +V.sr : null;
    return {V, sr, pp, disp: sr == null ? null : sr - pp}; // disponible = SR − plan
  }

  /** Disponible en verde (positivo) o rojo (negativo). */
  static dispHtml(d) {
    return d == null
      ? '<span class="muted">sin SR</span>'
      : `<b style="color:${d < 0 ? 'var(--bad)' : 'var(--good)'}">${d > 0 ? '+' : ''}${Variaciones.MM(d)}</b>`;
  }

  /**
   * Tarjeta "Volumen por máquina": SR, FC, plan, disponible, % del SR usado (plan ÷ SR) y variaciones
   * ejecutadas.
   */
  static volCardHtml() {
    const maqs = S.maquinas;
    return `<section class="card"><div class="card-h"><h3>Volumen por máquina</h3><span class="muted">Millones de unidades · Disponible para balanceo = SR − plan de producción actual (se recalcula con cada variación y cambio en Movimientos)</span></div><div class="tscroll"><table class="t">
      <thead><tr><th class="l">Máquina</th><th class="l">Referencia del SR</th><th>SR (MM und)</th><th>FC (MM und)</th><th>Plan de producción</th><th>Disponible para balanceo</th><th>Uso del SR</th><th>Var. ejecutadas</th></tr></thead><tbody>
      ${maqs
        .map(m => {
          const {V, sr, pp, disp} = Variaciones.volInfo(m.id);
          const ve = S.ordenes
            .filter(o => o.maq === m.id && o.vars)
            .reduce((a, o) => a + o.vars.reduce((b, x) => b + x.delta, 0) * ((C.ord[o.id] || {}).conteo || 0), 0);
          return `<tr><td class="l"><span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}</td>
          <td class="l"><input class="inp sm" style="width:110px" data-vol="${m.id}" data-k="lbl" value="${Util.esc(V.lbl || '')}" placeholder="SR Nov.26"></td>
          <td><input class="inp sm num" style="width:90px" data-vol="${m.id}" data-k="sr" value="${sr == null ? '' : (sr / 1e6).toFixed(3).replace('.', ',')}" placeholder="0,000"></td>
          <td><input class="inp sm num" style="width:90px" data-vol="${m.id}" data-k="fc" value="${V.fc == null || V.fc === '' ? '' : (V.fc / 1e6).toFixed(3).replace('.', ',')}"></td>
          <td title="${Util.n0(pp)} und${V.ppX != null ? ' · en el Excel: ' + Util.n0(V.ppX) : ''}">${Variaciones.MM(pp)}</td><td>${Variaciones.dispHtml(disp)}</td>
          <td>${sr ? `<span class="tag ${pp / sr > 1.0001 ? 'bad' : pp / sr > 0.97 ? 'warn' : 'good'}">${Util.pct(pp / sr)}</span>` : ''}</td><td>${ve ? (ve > 0 ? '+' : '') + Variaciones.MM(ve) : '<span class="muted">–</span>'}</td></tr>`;
        })
        .join('')}
      </tbody></table></div></section>`;
  }

  /**
   * Impacto de un reparto [{id|o, cajas}] en el volumen de cada máquina:
   *   du   = Σ cajas × conteo (unidades que suma o resta)
   *   desp = disponible después = (SR − plan) − du
   */
  static volImpact(items) {
    const by = {};
    for (const it of items) {
      const o = it.o || S.ordenes.find(x => x.id === it.id);
      if (!o) continue;
      const r = C.ord[o.id];
      by[o.maq] = (by[o.maq] || 0) + (+it.cajas || 0) * (r ? r.conteo || 0 : 0);
    }
    return Object.entries(by).map(([mid, du]) => {
      const {sr, pp, disp} = Variaciones.volInfo(mid);
      return {mid, du, sr, pp, disp, desp: disp == null ? null : disp - du}; // disponible después de la variación
    });
  }

  /** Texto del impacto en volumen para mostrar antes de guardar o ejecutar. */
  static volImpactHtml(items) {
    const L = Variaciones.volImpact(items);
    if (!L.length) return '';
    return `<div class="volimp">${L.map(
      x =>
        `<div><b>${Util.esc(Motor.maqById(x.mid).nombre)}</b> · variación ${x.du > 0 ? '+' : ''}${Variaciones.MM(x.du)} MM und · ${
          x.sr == null
            ? 'sin SR configurado (agréguelo en “Volumen por máquina”)'
            : `SR ${Variaciones.MM(x.sr)} · plan ${Variaciones.MM(x.pp)} → ${Variaciones.MM(x.pp + x.du)} · disponible ${Variaciones.dispHtml(x.disp)} → ${Variaciones.dispHtml(x.desp)}${x.desp < 0 ? ` <span class="tag bad">supera el SR en ${Variaciones.MM(-x.desp)} MM</span>` : ''}`
        }</div>`
    ).join('')}</div>`;
  }

  /* ══════════════════════════════════════════════════════════════════════════════════════════════════════
   * TIEMPO LIBRE HASTA FIN DE MES (capacidad real para balancear)
   *    "Disponible vs SR" es VOLUMEN (cuánto falta para llegar al compromiso comercial) y no dice si cabe en
   *    el tiempo. Esta parte mide el TIEMPO que queda en la máquina:
   *       inicio  = fin de la última orden (fecha del Excel mientras se use su plan; si no, la calculada)
   *       libre   = minutos disponibles (MOT) desde ese momento hasta el fin del mes (sin días de traslape)
   *       ≈ und   = minutos libres × velocidad real de la última referencia programada
   *    Así se ve, por ejemplo, que 14,75 MM de SR disponible no caben en 19 h libres.
   * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Tiempo libre de una máquina hasta el fin del mes.
   * @returns {{min, und, vel, ref, desde, hasta, excede}}
   *   min     minutos disponibles libres (0 si el programa ya pasa del fin de mes)
   *   und     unidades que caben en ese tiempo a la velocidad de la última referencia
   *   excede  minutos de capacidad que el programa usa DESPUÉS del fin de mes (traslape)
   */
  static tiempoLibreMes(mid) {
    const M = C.maq[mid];
    let last = -1;
    for (let d = 0; d < S.dias; d++) if (Motor.inMonth(d)) last = d;
    // fin del mes: las 00:00 del día 1 siguiente (allí arranca el programa del mes siguiente)
    const hasta = new Date(Motor.dayStart(last + 1).getTime() - Motor.arranqueMin() * 6e4);
    const list = S.ordenes.filter(o => o.maq === mid);
    const ult = [...list].reverse().find(o => o.tipo !== 'paro' && C.ord[o.id]);
    const desde = M.fin || (list.length ? null : Motor.fillStart(mid, 0));
    const vel = ult ? C.ord[ult.id].velReal || 0 : 0; // unidades por minuto
    let min = 0,
      excede = 0;
    if (desde) {
      const H = hasta.getTime(),
        T = desde.getTime();
      for (let d = 0; d < S.dias; d++) {
        // minutos del día d: se llenan desde su inicio (el día 0 desde las 00:00 si tiene arranque)
        const a = Motor.fillStart(mid, d).getTime(),
          capd = Motor.capDay(mid, d) + (d === 0 ? Motor.preMin(mid) : 0);
        const clip = x => Math.max(0, Math.min(capd, (x - a) / 6e4));
        min += Math.max(0, clip(H) - clip(T)); // libre entre el fin de la última orden y el fin de mes
        if (T > H) excede += Math.max(0, clip(T) - clip(H)); // capacidad usada después del fin de mes
      }
    }
    return {min, und: min * vel, vel, ref: ult ? ult.ref : '', desde, hasta, excede};
  }

  /** Texto "19 h ≈ 1,23 MM und" del tiempo libre (o el exceso sobre el mes). */
  static libreHtml(T) {
    if (!T.desde) return '<span class="muted">sin fin calculado</span>';
    if (T.excede > 0)
      return `<span class="tag bad" title="El programa termina el ${Util.fdt(T.desde)}, después del fin de mes">pasa ${Util.fH(T.excede)} del mes</span>`;
    return `<b>${Util.fH(T.min)}</b>${T.vel ? ` <span class="muted">≈ ${Variaciones.MM(T.und)} MM und</span>` : ''}`;
  }

  /**
   * Estado de una variación (las importadas del Excel sin estado usan la columna "Aceptada": No → rechazada,
   * otro → registro).
   */
  static varEstado(v) {
    if (v.estado) return v.estado;
    return v.aceptada === 'Sí' ? 'historica' : v.aceptada === 'No' ? 'rechazada' : 'historica';
  }

  /** ¿La orden ya entró a producción? (tiene real o su inicio programado ya pasó) */
  static ordStarted(o) {
    const r = C.ord[o.id];
    return !!r && (r.prodC > 0 || (r.start && r.start <= new Date()));
  }

  /**
   * Órdenes candidatas para repartir una variación: las de esa referencia (y máquina), en orden de secuencia;
   * si se escribieron OP, solo esas.
   * @returns {{list, ops}}
   */
  static varCandidates(maq, ref, opsTxt) {
    const ops = String(opsTxt || '')
      .split(/[\s,;]+/)
      .map(Motor.opKey)
      .filter(Boolean);
    let list = S.ordenes.filter(
      o => o.tipo !== 'paro' && String(o.ref) === String(ref).trim() && (!maq || o.maq === maq)
    );
    if (ops.length) list = S.ordenes.filter(o => o.tipo !== 'paro' && ops.includes(Motor.opKey(o.op)));
    return {list, ops};
  }

  /**
   * Reparte el total de cajas entre las órdenes candidatas.
   *   - Ninguna ha entrado a producción → partes iguales:  base = total ÷ n (entero si el total es entero; si
   *     no, a 2 decimales); la última orden recibe el resto para que sume exacto.
   *   - Alguna ya entró → todo a la última OP de la referencia.
   * @returns {{items: [{id, cajas}], regla: texto que explica la regla aplicada}}
   */
  static varReparto(list, total) {
    total = +total || 0;
    if (!list.length || !total) return {items: [], regla: ''};
    const started = list.filter(Variaciones.ordStarted);
    if (!started.length) {
      const n = list.length,
        sg = Math.sign(total),
        abs = Math.abs(total),
        base = Number.isInteger(abs) ? Math.floor(abs / n) : Math.round((abs / n) * 100) / 100; // parte de cada orden
      const items = list.map((o, i) => ({
        id: o.id,
        cajas: sg * (i === n - 1 ? Math.round((abs - base * (n - 1)) * 100) / 100 : base) // la última se lleva el resto
      }));
      return {
        items,
        regla:
          n > 1
            ? `Ninguna de las ${n} OP ha entrado a producción: se reparte en partes iguales.`
            : 'Una sola OP: se asigna completa.'
      };
    }
    const last = list[list.length - 1];
    return {
      items: [{id: last.id, cajas: total}],
      regla: `${started.length} de ${list.length} OP ya ${started.length > 1 ? 'entraron' : 'entró'} a producción: se asigna completa a la última OP de la referencia.`
    };
  }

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
    return Variaciones.vhAll().find(e => e.id === (v.hid || v.id));
  }

  /**
   * Crea o actualiza la entrada del histórico de una variación con sus datos y su estado en el mes actual. Si
   * es una copia traída a otro mes, solo actualiza el estado de ese mes.
   */
  static vhUpsert(v) {
    let e = Variaciones.vhFind(v);
    const m = Motor.maqById(v.maq);
    if (!e) {
      e = {
        id: v.hid || v.id,
        origen: S.mes,
        creada: v.creada || new Date().toISOString(),
        eventos: [],
        meses: (v.mesesImp && v.mesesImp.length ? v.mesesImp : [S.mes]).slice()
      };
      Variaciones.vhAll().push(e);
    }
    if (v.hid && v.hid !== v.id && e.origen !== S.mes) {
      e.estado = e.estado || {};
      e.estado[S.mes] = Variaciones.varEstado(v);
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
    e.estado[S.mes] = Variaciones.varEstado(v);
    return e;
  }

  /**
   * Registra un evento en el histórico.
   * @param tipo   tipo de VH_EV (registrada, aceptada, ejecutada, revertida…)
   * @param delta  cajas aplicadas (+) o devueltas (−) en el mes del programa
   */
  static vhEvent(v, tipo, detalle = '', delta = 0, extra = null) {
    const e = Variaciones.vhUpsert(v);
    e.eventos.push(
      Object.assign(
        {
          t: new Date().toISOString(),
          mes: S.mes,
          tipo,
          detalle,
          delta: +delta || 0,
          usuario: S.usuario || ''
        },
        extra || {}
      )
    );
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
    return (+e.sol || 0) - Variaciones.vhAplicado(e);
  }

  /**
   * Agrega al histórico las variaciones del mes que todavía no están (por ejemplo, las que venían en la hoja
   * Variaciones del Excel), con su evento de ejecución si ya se ejecutaron.
   */
  static vhSyncMes() {
    let n = 0;
    for (const v of S.variaciones) {
      if (Variaciones.vhFind(v)) continue;
      const e = Variaciones.vhUpsert(v);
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
    return Variaciones.vhAll().filter(
      e => e.origen !== S.mes && (e.meses || []).includes(S.mes) && !here.has(e.id) && !(e.descartada || {})[S.mes]
    );
  }

  /**
   * Ventana para traer al programa una variación de otro mes: propone las cajas pendientes y la reparte con
   * varReparto.
   */
  static vhTraer(id) {
    const e = Variaciones.vhAll().find(x => x.id === id);
    if (!e) return;
    const m = S.maquinas.find(x => x.nombre === e.maqNombre);
    const pend = Variaciones.vhPendiente(e);
    Interfaz.modal({
      title: 'Traer variación a ' + Variaciones.ymName(S.mes),
      ok: 'Traer al programa',
      body: `<p>Variación registrada en <b>${Util.esc(Variaciones.ymName(e.origen))}</b> el ${e.fecha ? Util.fd(Util.parseLocal(e.fecha)) : ''} · ${Util.esc(e.maqNombre)} · ref <b>${Util.esc(e.ref)}</b> ${Util.esc(e.desc || '')}</p>
        <p>Solicitado: <b>${(e.sol > 0 ? '+' : '') + Util.n0(e.sol)} cj</b> · ya aplicado: ${
          Object.entries(
            e.eventos.reduce((a, x) => {
              if (x.tipo === 'ejecutada' || x.tipo === 'revertida') a[x.mes] = (a[x.mes] || 0) + x.delta;
              return a;
            }, {})
          )
            .filter(([, d]) => d)
            .map(([k, d]) => Variaciones.ymShort(k) + ' ' + (d > 0 ? '+' : '') + Util.n0(d))
            .join(', ') || 'nada'
        }${e.causa ? ' · causa: ' + Util.esc(e.causa) : ''}</p>
        <div class="frm" style="grid-template-columns:1fr 1fr"><div class="fld"><label>Cajas a aplicar en ${Util.esc(Variaciones.ymName(S.mes))}</label><input class="inp num" id="vhCj" value="${pend}"><div class="hint">Por defecto, lo que falta por aplicar (${Util.n0(pend)}).</div></div>
        <div class="fld"><label>Estado al traerla</label><select class="inp" id="vhEst"><option value="aceptada">Aceptada (lista para ejecutar)</option><option value="pendiente">Pendiente</option></select></div></div>
        ${m ? '' : `<div class="note warn">La máquina ${Util.esc(e.maqNombre)} no existe en este programa: la variación se repartirá entre todas las máquinas con la referencia.</div>`}`,
      onOk: ov => {
        const cj = Util.parseNum(Util.$('#vhCj', ov).value),
          est = Util.$('#vhEst', ov).value;
        if (isNaN(cj) || !cj) {
          Util.toast('Indique las cajas');
          return false;
        }
        const {v, rp} = Variaciones.vhCopia(e, cj, est);
        Estado.mutate(() => S.variaciones.push(v), 'Variación traída a ' + Variaciones.ymName(S.mes), {
          log: {
            tipo: 'Variaciones',
            desc: `Variación de ${Variaciones.ymName(e.origen)} traída al programa: ref ${e.ref} ${(cj > 0 ? '+' : '') + Util.n0(cj)} cj`,
            maq: v.maq
          }
        });
        Variaciones.vhEvent(
          v,
          'traida',
          `Traída de ${Variaciones.ymName(e.origen)} al programa de ${Variaciones.ymName(S.mes)} con ${(cj > 0 ? '+' : '') + Util.n0(cj)} cj · ${rp.regla || 'sin órdenes de la referencia'}`
        );
        UI.vtab = 'curso';
        Interfaz.render();
      }
    });
  }

  /** Copia de una variación del histórico para el programa activo, con su reparto entre las OP de este mes. */
  static vhCopia(e, cj, est) {
    const m = S.maquinas.find(x => x.nombre === e.maqNombre);
    const {list} = Variaciones.varCandidates(m ? m.id : '', e.ref, e.opsTxt);
    const rp = Variaciones.varReparto(list, cj);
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
      mesesImp: (e.meses || []).slice(),
      solicita: e.solicita,
      causa: e.causa,
      comPlanta: e.comPlanta || '',
      comPlanner: '',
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
    return {v, rp};
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * VARIACIONES ENTRE MESES (histórico transversal)
   *    El histórico (WS.varHist) es uno solo para todos los meses del programa. Cada vez que se abre un mes
   *    (cargar el Excel de un mes nuevo, cambiar de mes, abrir el archivo .json), se revisa el histórico:
   *    a) Variaciones YA EJECUTADAS en un mes anterior sobre OP que también están en este programa: si la OP
   *       todavía tiene las cajas de antes de la variación, se le aplica el cambio; si ya tiene las cajas de
   *       después, se marca como ya aplicada; si tiene otras cajas, la variación queda "Aceptada" para que el
   *       planner la revise y la ejecute.
   *    b) Variaciones que marcaron este mes como mes de impacto y aún tienen cajas por aplicar: se traen al
   *       programa con su estado (pendiente o aceptada), repartidas entre las OP de la referencia.
   *    Una variación procesada queda marcada en S.vhSync para no traerla dos veces; si se elimina o se marca
   *    "No aplica", no vuelve.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** "Enero" → "aaaa-mm" del mes con ese nombre más cercano al programa activo (de un mes antes a tres después). */
  static ymDeNombre(nombre) {
    const i = MESES_C.findIndex(m => m.toLowerCase() === String(nombre || '').trim().toLowerCase());
    if (i < 0) return null;
    for (const k of [0, 1, 2, 3, -1]) {
      const ym = Variaciones.ymAdd(S.mes, k);
      if (+ym.slice(5) === i + 1) return ym;
    }
    return null;
  }

  /** Número escrito como en la app ("3.800", "1.250,5") → número. */
  static numTxt(t) {
    return +String(t).replace(/\./g, '').replace(',', '.');
  }

  /**
   * Ejecuciones vigentes de una variación del histórico: [{mes, cambios: [{op, ref, maq, antes, despues}]}].
   * Se toman de los meses guardados (la variación con su ejec) y, si no están, de los eventos del histórico.
   */
  static vhEjecuciones(e) {
    const out = [];
    for (const st of Object.values(WS.meses || {}))
      for (const v of st.variaciones || [])
        if ((v.hid || v.id) === e.id && v.ejec && (v.ejec.cambios || []).length && !v.ejec.traida)
          out.push({mes: st.mes, cambios: v.ejec.cambios});
    if (out.length) return out;
    const porMes = {};
    for (const x of (e.eventos || []).slice().sort((a, b) => String(a.t).localeCompare(String(b.t)))) {
      if (x.tipo === 'ejecutada') {
        let cambios = x.cambios;
        if (!cambios) {
          cambios = [];
          const re = /OP\s+(\S+)\s+([\d.,]+)\s*→\s*([\d.,]+)/g;
          let m;
          while ((m = re.exec(x.detalle || '')))
            cambios.push({op: m[1], ref: e.ref, antes: Variaciones.numTxt(m[2]), despues: Variaciones.numTxt(m[3])});
        }
        if (cambios.length && !x.traida) porMes[x.mes] = cambios;
      } else if (x.tipo === 'revertida') delete porMes[x.mes];
    }
    return Object.entries(porMes).map(([mes, cambios]) => ({mes, cambios}));
  }

  /** Revisa el histórico y trae al programa activo lo que le corresponde (ver arriba). Devuelve cuántas trajo. */
  static vhSincronizar() {
    if (!S || !WS || Variaciones._sinc) return 0;
    Variaciones._sinc = true;
    try {
      C = Motor.compute();
      Variaciones.vhSyncMes();
      S.vhSync = S.vhSync || {};
      const aqui = new Set(S.variaciones.map(v => v.hid || v.id));
      const ahora = new Date(),
        dia = Util.dkey(ahora),
        nuevas = [],
        avisos = [];
      for (const e of Variaciones.vhAll()) {
        if (aqui.has(e.id) || S.vhSync[e.id] || (e.descartada || {})[S.mes]) continue;
        // a) ejecutada en un mes anterior sobre OP que están en este programa
        const ej = Variaciones.vhEjecuciones(e)
          .filter(x => x.mes < S.mes)
          .sort((a, b) => b.mes.localeCompare(a.mes))[0];
        const aplic = [],
          ya = [],
          rev = [];
        if (ej)
          for (const c of ej.cambios) {
            const o = S.ordenes.find(
              x => x.tipo !== 'paro' && c.op && Motor.opKey(x.op) === Motor.opKey(c.op) && (!c.ref || String(x.ref) === String(c.ref))
            );
            if (!o) continue;
            const cur = +o.cajas || 0;
            if (Math.abs(cur - c.antes) < 0.01) aplic.push({o, c});
            else if (Math.abs(cur - c.despues) < 0.01) ya.push({o, c});
            else rev.push({o, c, cur});
          }
        if (aplic.length || ya.length || rev.length) {
          const base = Variaciones.vhCopia(e, 0, 'aceptada').v;
          base.regla = '';
          if (aplic.length || ya.length) {
            const v = Object.assign(Util.clone(base), {id: Util.uid('v')});
            const cambios = [];
            for (const {o, c} of aplic) {
              o.cajas = c.despues;
              o.vars = (o.vars || []).concat([{vid: v.id, dia, delta: c.despues - c.antes}]);
              cambios.push({id: o.id, op: o.op, maq: o.maq, ref: o.ref, antes: c.antes, despues: c.despues});
            }
            Object.assign(v, {
              maq: (aplic[0] || ya[0]).o.maq,
              estado: 'ejecutada',
              aceptada: 'Sí',
              sol: [...aplic, ...ya].reduce((a, {c}) => a + c.despues - c.antes, 0),
              ini: [...aplic, ...ya].reduce((a, {c}) => a + c.antes, 0),
              real: cambios.reduce((a, c) => a + c.despues - c.antes, 0),
              reparto: [...aplic, ...ya].map(({o, c}) => ({id: o.id, op: o.op, maq: o.maq, cajas: c.despues - c.antes})),
              ejec: {t: ahora.toISOString(), cambios, traida: ej.mes},
              regla:
                `Ejecutada en el programa de ${Variaciones.ymName(ej.mes)}; se aplicó a las mismas OP de este programa` +
                (ya.length ? ` (${ya.map(({o}) => 'OP ' + o.op).join(', ')} ya venía con las cajas nuevas en el Excel)` : '')
            });
            S.variaciones.push(v);
            nuevas.push(v);
            Variaciones.vhEvent(
              v,
              'ejecutada',
              `Traída de ${Variaciones.ymName(ej.mes)} y aplicada en ${Variaciones.ymName(S.mes)}: ` +
                ([
                  ...cambios.map(c => 'OP ' + c.op + ' ' + Util.n0(c.antes) + ' → ' + Util.n0(c.despues) + ' cj'),
                  ...ya.map(({o}) => 'OP ' + o.op + ' ya tenía las cajas nuevas')
                ].join(' · ')),
              v.real,
              {cambios: cambios.map(c => ({op: c.op, ref: c.ref, maq: c.maq, antes: c.antes, despues: c.despues})), traida: true}
            );
          }
          if (rev.length) {
            const v = Object.assign(Util.clone(base), {id: Util.uid('v')});
            Object.assign(v, {
              maq: rev[0].o.maq,
              estado: 'aceptada',
              aceptada: 'Sí',
              sol: rev.reduce((a, {c}) => a + c.despues - c.antes, 0),
              ini: rev.reduce((a, {cur}) => a + cur, 0),
              reparto: rev.map(({o, c}) => ({id: o.id, op: o.op, maq: o.maq, cajas: c.despues - c.antes})),
              regla:
                `Ejecutada en ${Variaciones.ymName(ej.mes)}, pero en este programa la OP tiene otras cajas (` +
                rev.map(({o, c, cur}) => `OP ${o.op}: ${Util.n0(cur)} aquí, ${Util.n0(c.antes)} antes de la variación`).join('; ') +
                '). Revise y ejecute.'
            });
            S.variaciones.push(v);
            nuevas.push(v);
            avisos.push(v);
            Variaciones.vhEvent(v, 'traida', `Traída de ${Variaciones.ymName(ej.mes)} para revisar: ${v.regla}`);
          }
          S.vhSync[e.id] = 'op';
          continue;
        }
        // b) marcó este mes como mes de impacto y le faltan cajas por aplicar
        if (!(e.meses || []).includes(S.mes) || e.origen === S.mes) continue;
        const pend = Variaciones.vhPendiente(e);
        if (!pend) continue;
        const est =
          e.estadoIni === 'aceptada' || (e.eventos || []).some(x => x.tipo === 'aceptada') ? 'aceptada' : 'pendiente';
        const {v} = Variaciones.vhCopia(e, pend, est);
        S.variaciones.push(v);
        nuevas.push(v);
        Variaciones.vhEvent(
          v,
          'traida',
          `Traída automáticamente de ${Variaciones.ymName(e.origen)} al programa de ${Variaciones.ymName(S.mes)} con ${(pend > 0 ? '+' : '') + Util.n0(pend)} cj · ${v.regla || 'sin órdenes de la referencia en este programa'}`
        );
        S.vhSync[e.id] = 'traida';
      }
      if (nuevas.length) {
        const ej = nuevas.filter(v => v.estado === 'ejecutada').length;
        Estado.addLog(
          'Variaciones',
          `Se trajeron ${nuevas.length} variaciones de otros meses al programa de ${Variaciones.ymName(S.mes)}` +
            (ej ? ` (${ej} ya aplicadas a sus OP)` : '')
        );
        Estado.persist();
        Estado.setDirty(true);
        setTimeout(
          () =>
            Util.toast(
              `${nuevas.length} variación(es) de otros meses cargadas en ${Variaciones.ymName(S.mes)}` +
                (ej ? ` · ${ej} aplicadas a sus OP` : '') +
                (avisos.length ? ` · ${avisos.length} por revisar en “Por ejecutar”` : ''),
              6000
            ),
          50
        );
      }
      return nuevas.length;
    } finally {
      Variaciones._sinc = false;
    }
  }

  /** Se llama en cada render: sincroniza solo si cambió el mes activo, el histórico o las órdenes. */
  static vhAuto() {
    if (!S || !WS || Variaciones._sinc) return;
    const firma = () =>
      S.mes + '|' + Variaciones.vhAll().length + '|' + Variaciones.vhAll().reduce((a, e) => a + (e.eventos || []).length, 0) + '|' + S.ordenes.length;
    if (Variaciones._S === S && Variaciones._firma === firma()) return;
    Variaciones.vhSincronizar();
    Variaciones._S = S;
    Variaciones._firma = firma();
  }

  /** Ventana para agregar una nota o novedad a una variación del histórico. */
  static vhNovedad(id) {
    const e = Variaciones.vhAll().find(x => x.id === id);
    if (!e) return;
    Interfaz.modal({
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
        Interfaz.render();
        Util.toast('Novedad guardada');
      }
    });
  }

  /**
   * Ventana para elegir a qué meses impacta una variación (desde el mes anterior hasta tres meses después del
   * de origen).
   */
  static vhMeses(id) {
    const e = Variaciones.vhAll().find(x => x.id === id);
    if (!e) return;
    const opts = [-1, 0, 1, 2, 3].map(k => Variaciones.ymAdd(e.origen, k));
    Interfaz.modal({
      title: 'Meses a los que impacta',
      ok: 'Guardar',
      body: `<p class="muted">Ref ${Util.esc(e.ref)} · ${Util.esc(e.maqNombre)}. Marque los programas en los que debe aparecer esta variación.</p>
      <div style="display:flex;gap:14px;flex-wrap:wrap">${opts.map(k => `<label><input type="checkbox" data-vhm="${k}" ${(e.meses || []).includes(k) ? 'checked' : ''}> ${Util.esc(Variaciones.ymName(k))}</label>`).join('')}</div>`,
      onOk: ov => {
        const ms = Util.$$('[data-vhm]', ov)
          .filter(x => x.checked)
          .map(x => x.dataset.vhm);
        if (!ms.length) {
          Util.toast('Marque al menos un mes');
          return false;
        }
        const antes = (e.meses || []).map(Variaciones.ymShort).join(', ');
        e.meses = ms.sort();
        e.eventos.push({
          t: new Date().toISOString(),
          mes: S.mes,
          tipo: 'editada',
          detalle: `Meses de impacto: ${antes} → ${e.meses.map(Variaciones.ymShort).join(', ')}`,
          delta: 0
        });
        for (const v of S.variaciones) if ((v.hid || v.id) === e.id) v.mesesImp = e.meses.slice();
        Estado.persist();
        Estado.setDirty(true);
        Interfaz.render();
      }
    });
  }

  /** Tarjeta con las variaciones de otros meses pendientes por traer. */
  static vhCardExternas() {
    const L = Variaciones.vhExternas();
    if (!L.length) return '';
    return `<section class="card" style="border-left:4px solid var(--accent,#005AF5)"><div class="card-h"><h3>📥 Variaciones de otros meses que impactan ${Util.esc(Variaciones.ymName(S.mes))}</h3><span class="muted">Se registraron en otro programa y marcaron este mes como impacto</span></div><div class="tscroll"><table class="t">
      <thead><tr><th class="l">Registrada</th><th class="l">En el programa de</th><th class="l">Máquina</th><th class="l">Referencia</th><th>Solicitado</th><th>Ya aplicado</th><th>Pendiente</th><th class="l">Causa</th><th></th></tr></thead><tbody>
      ${L.map(
        e => `<tr><td class="l">${e.fecha ? Util.fd(Util.parseLocal(e.fecha)) : ''}</td><td class="l">${Util.esc(Variaciones.ymName(e.origen))}</td><td class="l">${Util.esc(e.maqNombre)}</td><td class="l"><b>${Util.esc(e.ref)}</b><div class="muted" style="font-size:11px">${Util.esc(e.desc || '')}</div></td>
        <td>${(e.sol > 0 ? '+' : '') + Util.n0(e.sol)}</td><td>${Util.n0(Variaciones.vhAplicado(e))}</td><td><b>${Util.n0(Variaciones.vhPendiente(e))}</b></td><td class="l" style="white-space:normal;max-width:240px">${Util.esc(e.causa || '')}</td>
        <td style="white-space:nowrap"><button class="btn sm primary" data-act="vhTraer" data-id="${e.id}">Traer a ${Util.esc(Variaciones.ymShort(S.mes))}</button> <button class="btn sm" data-act="vhNoAplica" data-id="${e.id}" title="No aplica a este mes">No aplica</button></td></tr>`
      ).join('')}
      </tbody></table></div></section>`;
  }

  /** Tabla del histórico general, con la línea de tiempo de eventos de cada variación. */
  static vhHistHtml() {
    const F = (UI.vhF = UI.vhF || {mes: '', maq: '', q: ''});
    const meses = [...new Set(Variaciones.vhAll().flatMap(e => [e.origen, ...(e.meses || [])]))].sort().reverse();
    const maqs = [
      ...new Set(
        Variaciones.vhAll()
          .map(e => e.maqNombre)
          .filter(Boolean)
      )
    ].sort();
    const L = Variaciones.vhAll()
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
        <div class="fld"><label>Mes (registrada o impacta)</label><select class="inp sm" data-vhf="mes" style="width:auto"><option value="">Todos</option>${meses.map(k => `<option value="${k}" ${F.mes === k ? 'selected' : ''}>${Util.esc(Variaciones.ymName(k))}</option>`).join('')}</select></div>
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
          return `<tr class="${open ? 'vh-open' : ''}"><td class="l">${e.fecha ? Util.fd(Util.parseLocal(e.fecha)) : Util.fd(new Date(e.creada))}</td><td class="l">${Util.esc(Variaciones.ymShort(e.origen))}</td><td class="l">${(e.meses || []).map(k => `<span class="tag ${k === S.mes ? 'info' : ''}">${Util.esc(Variaciones.ymShort(k))}</span>`).join(' ')}</td>
          <td class="l">${Util.esc(e.maqNombre)}</td><td class="l"><b>${Util.esc(e.ref)}</b><div class="muted" style="font-size:11px;max-width:200px;overflow:hidden;text-overflow:ellipsis">${Util.esc(e.desc || '')}</div></td>
          <td><b>${(e.sol > 0 ? '+' : '') + Util.n0(e.sol)}</b></td><td class="l">${
            Object.entries(ap)
              .filter(([, d]) => d)
              .map(([k, d]) => `${Util.esc(Variaciones.ymShort(k))} <b>${(d > 0 ? '+' : '') + Util.n0(d)}</b>`)
              .join(' · ') || '<span class="muted">—</span>'
          }</td>
          <td>${Variaciones.vhPendiente(e) ? `<span class="tag warn">${Util.n0(Variaciones.vhPendiente(e))}</span>` : '<span class="tag good">0</span>'}</td><td class="l"><span class="tag ${ec}">${Util.esc(el)}</span></td>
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
                    return `<div class="vh-item"><span class="vh-dot ${c}"></span><span class="muted">${Util.fd(t)} ${Util.pad(t.getHours())}:${Util.pad(t.getMinutes())}</span> <span class="tag ${c}">${Util.esc(l)}</span> <span class="muted">programa ${Util.esc(Variaciones.ymShort(x.mes))}</span> ${x.delta ? `<b>${(x.delta > 0 ? '+' : '') + Util.n0(x.delta)} cj</b>` : ''} ${Util.esc(x.detalle || '')}</div>`;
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
    const A = Variaciones.vhAll().map(e => ({
      Registrada: e.fecha || (e.creada || '').slice(0, 10),
      Programa: Variaciones.ymName(e.origen),
      Impacta: (e.meses || []).map(Variaciones.ymName).join(', '),
      Máquina: e.maqNombre,
      Referencia: ExportarExcel.numOrStr(e.ref),
      Descripción: e.desc,
      'Cajas solicitadas': e.sol,
      'Cajas aplicadas': Variaciones.vhAplicado(e),
      Pendiente: Variaciones.vhPendiente(e),
      Solicita: e.solicita,
      Causa: e.causa,
      OP: e.opsTxt,
      Novedades: e.eventos
        .filter(x => x.tipo === 'novedad')
        .map(x => x.detalle)
        .join(' | ')
    }));
    const B = Variaciones.vhAll()
      .flatMap(e =>
        e.eventos.map(x => ({
          Fecha: new Date(x.t),
          'Programa del evento': Variaciones.ymName(x.mes),
          Máquina: e.maqNombre,
          Referencia: ExportarExcel.numOrStr(e.ref),
          Evento: (VH_EV[x.tipo] || [x.tipo])[0],
          Cajas: x.delta || null,
          Detalle: x.detalle,
          'Variación (registrada)': e.fecha,
          'Programa de origen': Variaciones.ymName(e.origen)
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

  /**
   * Pestaña Variaciones: sub-pestañas Programar (formulario y balanceo), Por ejecutar, Histórico del mes,
   * Histórico general y Registro.
   */
  static renderVar(main) {
    UI.vtab = UI.vtab || 'prog';
    const V = S.variaciones;
    const cnt = k => V.filter(v => Variaciones.varEstado(v) === k).length;
    Variaciones.vhSyncMes();
    // el comentario de la versión anterior pasa a comentario de planta
    for (const v of V)
      if (v.coment != null && v.comPlanta == null) {
        v.comPlanta = v.coment;
        delete v.coment;
      }
    const tabs = [
      ['prog', 'Programar variación'],
      ['curso', `Por ejecutar (${cnt('pendiente') + cnt('aceptada')})`],
      ['hist', `Ejecutadas en el mes (${cnt('ejecutada')})`],
      ['gen', `Histórico general (${Variaciones.vhAll().length})`],
      ['reg', 'Registro del mes']
    ];
    let h = `<div class="page-title"><h2>Variaciones</h2><span class="sub">Solicitudes de ajuste de cantidad: se programan, se aceptan y se ejecutan sobre Movimientos y el Gantt</span><div style="flex:1"></div><button class="btn" data-act="varXlsx" title="Variaciones del mes con comentarios de planta y planner">⤓ Descargar variaciones (Excel)</button></div>
      <div class="seg" style="margin-bottom:14px">${tabs.map(([k, l]) => `<button data-vtab="${k}" class="${UI.vtab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (UI.vtab !== 'gen') h += Variaciones.vhCardExternas();
    if (UI.vtab === 'prog' || UI.vtab === 'curso') h += Variaciones.volCardHtml();
    if (UI.vtab === 'prog') h += Variaciones.varFormHtml();
    else if (UI.vtab === 'curso') h += Variaciones.varCursoHtml();
    else if (UI.vtab === 'hist') h += Variaciones.varHistHtml();
    else if (UI.vtab === 'gen') h += Variaciones.vhHistHtml();
    else h += Variaciones.varRegistroHtml();
    main.innerHTML = h;
    if (UI.vtab === 'prog') Variaciones.varFormBind(main);
  }

  /**
   * Formulario "Programar variación": fecha, máquina, referencia u OP, cajas (+/−), meses que impacta, quién
   * solicita y causa.
   */
  static varFormHtml() {
    const F = (UI.vf = UI.vf || {
      fecha: Util.dkey(new Date()),
      maq: UI.maq !== 'ALL' ? UI.maq : '',
      ref: '',
      cajas: '',
      ops: '',
      solicita: 'SNP',
      causa: '',
      mesSol: MESES_C[new Date().getMonth()],
      mesImp: MESES_C[Estado.mesRef().getMonth()],
      manual: {},
      meses: [S.mes]
    });
    F.meses = F.meses || [S.mes];
    F.mesImp = F.meses.length ? F.meses.map(k => MESES_C[+k.slice(5) - 1]).join(', ') : F.mesImp;
    const refs = [
      ...new Set(S.ordenes.filter(o => o.tipo !== 'paro' && (!F.maq || o.maq === F.maq)).map(o => String(o.ref)))
    ];
    const balSw = `<label class="vb-sw ${F.bal ? 'on' : ''}"><input type="checkbox" data-vbon ${F.bal ? 'checked' : ''}> ⇄ Balanceo de línea</label>`;
    if (F.bal)
      return `<section class="card"><div class="card-h"><h3>Nueva variación · balanceo de línea</h3><span class="muted">Se pasa volumen entre máquinas: una disminución en una y un aumento en otra (cada referencia queda como su propia variación)</span><div style="flex:1"></div>${balSw}</div><div class="card-b">
      <div class="frm" style="grid-template-columns:repeat(4,1fr)">
        <div class="fld"><label>Fecha de la solicitud</label><input class="inp" type="date" data-vf="fecha" value="${Util.esc(F.fecha)}"></div>
        <div class="fld"><label>Solicita</label><input class="inp" data-vf="solicita" value="${Util.esc(F.solicita)}"></div>
        <div class="fld"><label>Mes solicita / impacto</label><div style="display:flex;gap:6px"><select class="inp" data-vf="mesSol">${MESES_C.map(m => `<option ${F.mesSol === m ? 'selected' : ''}>${m}</option>`).join('')}</select><select class="inp" data-vf="mesImp">${MESES_C.map(m => `<option ${F.mesImp === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
        <div class="fld"><label>Causa / comentario</label><input class="inp" data-vf="causa" value="${Util.esc(F.causa)}" placeholder="Motivo del balanceo"></div>
        <div class="fld full"><label>Comentarios planta <span class="muted">(los ve el planner)</span></label><input class="inp" data-vf="comPlanta" value="${Util.esc(F.comPlanta || '')}" placeholder="Observaciones de planta sobre la variación"></div>
      </div>
      <div id="vbArea" style="margin-top:14px">${Variaciones.vbHtml()}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-act="vfClear">Limpiar</button><button class="btn" data-act="vfSave" data-est="pendiente">Registrar como pendiente</button><button class="btn primary" data-act="vfSave" data-est="aceptada">Registrar y aceptar</button></div>
    </div></section>`;
    return `<section class="card"><div class="card-h"><h3>Nueva variación</h3><span class="muted">Si la referencia corre más de una vez, la app reparte las cajas según la regla y puede ajustarlo a mano</span><div style="flex:1"></div>${balSw}</div><div class="card-b">
      <div class="frm" style="grid-template-columns:repeat(4,1fr)">
        <div class="fld"><label>Fecha de la solicitud</label><input class="inp" type="date" data-vf="fecha" value="${Util.esc(F.fecha)}"></div>
        <div class="fld"><label>Máquina</label><select class="inp" data-vf="maq"><option value="">Todas</option>${S.maquinas.map(m => `<option value="${m.id}" ${F.maq === m.id ? 'selected' : ''}>${Util.esc(m.nombre)}</option>`).join('')}</select></div>
        <div class="fld"><label>Referencia *</label><input class="inp" data-vf="ref" list="vfRefs" value="${Util.esc(F.ref)}" placeholder="p. ej. 203354"><datalist id="vfRefs">${refs.map(r => `<option value="${Util.esc(r)}">${Util.esc((Motor.findCat(F.maq, r) || {}).desc || '')}</option>`).join('')}</datalist></div>
        <div class="fld"><label>Variación (cajas) *</label><input class="inp num" data-vf="cajas" value="${Util.esc(F.cajas)}" placeholder="+3000 o -500"><div class="hint">Positivo aumenta, negativo disminuye.</div></div>
        <div class="fld" style="grid-column:span 2"><label>OP a las que aplica <span class="muted">(opcional)</span></label><input class="inp" data-vf="ops" value="${Util.esc(F.ops)}" placeholder="Vacío = todas las OP de la referencia · varias separadas por coma"></div>
        <div class="fld"><label>Solicita</label><input class="inp" data-vf="solicita" value="${Util.esc(F.solicita)}"></div>
        <div class="fld"><label>Mes solicita / impacto</label><div style="display:flex;gap:6px"><select class="inp" data-vf="mesSol">${MESES_C.map(m => `<option ${F.mesSol === m ? 'selected' : ''}>${m}</option>`).join('')}</select><select class="inp" data-vf="mesImp" title="Programa en el que se carga la variación">${MESES_C.map(m => `<option ${F.mesImp.split(', ')[0] === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
        <div class="fld full"><label>Impacta en los programas de</label><div style="display:flex;gap:16px;flex-wrap:wrap;padding-top:4px">${[
          -1, 0, 1, 2
        ]
          .map(k => Variaciones.ymAdd(S.mes, k))
          .map(
            k =>
              `<label class="muted" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-vfmes="${k}" ${F.meses.includes(k) ? 'checked' : ''}> ${Util.esc(Variaciones.ymName(k))}${k === S.mes ? ' (este)' : ''}</label>`
          )
          .join(
            ''
          )}</div><div class="hint">La variación se carga en el programa del mes que impacta. Si ese mes no es ${Util.esc(Variaciones.ymName(S.mes))}, este programa no se modifica: la variación queda en el histórico y aparece sola al abrir o cargar el programa de ese mes. Si aplica a los dos meses, marque los dos.</div>${F.meses.length && !F.meses.includes(S.mes) ? `<div class="note warn" style="margin-top:6px">Impacta ${Util.esc(F.meses.map(Variaciones.ymName).join(', '))}: no cambiará las cajas de ${Util.esc(Variaciones.ymName(S.mes))}.</div>` : ''}</div>
        <div class="fld full"><label>Causa / comentario</label><input class="inp" data-vf="causa" value="${Util.esc(F.causa)}" placeholder="Motivo de la solicitud"></div>
        <div class="fld full"><label>Comentarios planta <span class="muted">(los ve el planner)</span></label><input class="inp" data-vf="comPlanta" value="${Util.esc(F.comPlanta || '')}" placeholder="Observaciones de planta sobre la variación"></div>
      </div>
      <div id="vfPrev" style="margin-top:14px"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-act="vfClear">Limpiar</button><button class="btn" data-act="vfSave" data-est="pendiente">Registrar como pendiente</button><button class="btn primary" data-act="vfSave" data-est="aceptada">Registrar y aceptar</button></div>
    </div></section>`;
  }

  /**
   * Vista previa del reparto: candidatas, regla aplicada, cajas por orden (editables a mano) y aviso si alguna
   * queda por debajo de lo producido o si lo asignado no suma el total.
   */
  static varFormPreview() {
    const F = UI.vf,
      el = Util.$('#vfPrev');
    if (!el) return;
    const tot = Util.parseNum(F.cajas);
    if (F.meses && F.meses.length && !F.meses.includes(S.mes)) {
      el.innerHTML = `<div class="note">La variación se repartirá entre las OP del programa de ${Util.esc(F.meses.map(Variaciones.ymName).join(', '))} cuando se abra ese programa.</div>`;
      return;
    }
    if (!F.ref && !F.ops) {
      el.innerHTML = `<div class="note">Escriba la referencia (o las OP) y la cantidad para ver a qué órdenes se asigna.</div>`;
      return;
    }
    const {list} = Variaciones.varCandidates(F.maq, F.ref, F.ops);
    if (!list.length) {
      el.innerHTML = `<div class="note warn">No hay órdenes programadas ${F.ops ? 'con esas OP' : `de la referencia ${Util.esc(F.ref)}${F.maq ? ' en ' + Util.esc(Motor.maqById(F.maq).nombre) : ''}`}. Puede registrarla igual y programarla después en Movimientos.</div>`;
      return;
    }
    const rp = Variaciones.varReparto(list, isNaN(tot) ? 0 : tot);
    const asig = {};
    for (const it of rp.items) asig[it.id] = it.cajas;
    for (const [id, v] of Object.entries(F.manual || {})) if (list.some(o => o.id === id)) asig[id] = v;
    const sum = list.reduce((a, o) => a + (+asig[o.id] || 0), 0);
    el.innerHTML = `<div class="note" style="margin-bottom:8px">${Util.esc(rp.regla || 'Indique la cantidad.')}${Object.keys(F.manual || {}).length ? ' <b>Reparto ajustado a mano.</b> <button class="btn sm" data-act="vfAuto">Volver al reparto automático</button>' : ''}</div>
      <table class="t"><thead><tr><th class="l">Máquina</th><th class="l">#</th><th class="l">OP</th><th class="l">Referencia</th><th>Cajas actuales</th><th>Cajas producidas</th><th class="l">Estado</th><th>Variación asignada</th><th>Cajas resultantes</th></tr></thead><tbody>
      ${list
        .map(o => {
          const r = C.ord[o.id],
            a = +asig[o.id] || 0;
          const st = Variaciones.ordStarted(o);
          return `<tr><td class="l"><span class="mdot" style="background:${Motor.maqById(o.maq).color};margin-right:6px"></span>${Util.esc(Motor.maqById(o.maq).nombre)}</td><td class="l">${r.seq}</td><td class="l">${Util.esc(o.op) || '<span class="muted">sin OP</span>'}</td><td class="l">${Util.esc(o.ref)}</td>
          <td>${Util.n0(o.cajas)}</td><td>${Util.n1(r.prodC)}</td><td class="l">${st ? '<span class="tag info">En producción</span>' : '<span class="tag">Por producir</span>'}</td>
          <td><input class="inp sm num" style="width:100px" data-vfm="${o.id}" value="${a || ''}"></td><td><b style="color:${a && (+o.cajas || 0) + a < r.prodC ? 'var(--bad)' : 'inherit'}">${Util.n0(Math.max(0, (+o.cajas || 0) + a))}</b></td></tr>`;
        })
        .join('')}
      <tr class="total"><td class="l" colspan="7">Total asignado</td><td>${Util.n0(sum)}</td><td>${!isNaN(tot) && Math.abs(sum - tot) > 0.01 ? `<span class="tag warn">difiere de lo solicitado (${Util.n0(tot)})</span>` : ''}</td></tr></tbody></table>${Variaciones.volImpactHtml(list.map(o => ({o, cajas: +asig[o.id] || 0})))}`;
  }

  /** Conecta el formulario (por ahora solo dibuja la vista previa). */
  static varFormBind(main) {
    Variaciones.varFormPreview();
  }

  /**
   * Valida y guarda la variación (pendiente o aceptada) con su reparto, y registra el evento en el histórico.
   */
  static varSave(estado) {
    const F = UI.vf;
    const tot = Util.parseNum(F.cajas);
    if (!F.ref && !F.ops) return Util.toast('Indique la referencia o las OP');
    if (isNaN(tot) || !tot) return Util.toast('Indique la variación en cajas');
    const {list} = Variaciones.varCandidates(F.maq, F.ref, F.ops);
    const rp = Variaciones.varReparto(list, tot);
    const asig = {};
    for (const it of rp.items) asig[it.id] = it.cajas;
    for (const [id, v] of Object.entries(F.manual || {})) if (list.some(o => o.id === id)) asig[id] = v;
    const reparto = list.filter(o => +asig[o.id]).map(o => ({id: o.id, op: o.op, maq: o.maq, cajas: +asig[o.id]}));
    const ref = F.ref || (list[0] && list[0].ref) || '',
      maq = F.maq || (list[0] && list[0].maq) || '';
    const c = Motor.findCat(maq, ref);
    const v = {
      id: Util.uid('v'),
      fecha: F.fecha,
      maq,
      ref,
      desc: c ? c.desc : '',
      ini: list.reduce((a, o) => a + (+o.cajas || 0), 0),
      sol: tot,
      real: '',
      mesSol: F.mesSol,
      mesImp: F.mesImp,
      solicita: F.solicita,
      causa: F.causa,
      comPlanta: F.comPlanta || '',
      comPlanner: '',
      aceptada: estado === 'aceptada' ? 'Sí' : '',
      estado,
      opsTxt: F.ops,
      reparto,
      regla: Object.keys(F.manual || {}).length ? 'Reparto ajustado a mano' : rp.regla,
      creada: new Date().toISOString(),
      mesesImp: (F.meses && F.meses.length ? F.meses : [S.mes]).slice().sort()
    };
    if (v.mesesImp.length) v.mesImp = v.mesesImp.map(k => MESES_C[+k.slice(5) - 1]).join(', ');
    if (!v.mesesImp.includes(S.mes)) {
      // impacta solo otros meses: queda en el histórico y se carga en el programa de ese mes
      v.reparto = [];
      v.regla = '';
      const e = Variaciones.vhEvent(
        v,
        'registrada',
        `${tot > 0 ? '+' : ''}${Util.n0(tot)} cj · ${estado === 'aceptada' ? 'registrada y aceptada' : 'pendiente'} desde el programa de ${Variaciones.ymName(S.mes)} · impacta ${v.mesesImp.map(Variaciones.ymName).join(', ')} (no modifica este programa)`
      );
      e.estadoIni = estado;
      e.comPlanta = v.comPlanta;
      delete (e.estado || {})[S.mes];
      Estado.addLog(
        'Variaciones',
        `Variación registrada para ${v.mesesImp.map(Variaciones.ymName).join(', ')}: ref ${ref} ${tot > 0 ? '+' : ''}${Util.n0(tot)} cj (no modifica este programa)`,
        maq
      );
      Estado.persist();
      Estado.setDirty(true);
      UI.vf = null;
      UI.vtab = 'gen';
      Interfaz.render();
      const hay = v.mesesImp.filter(k => WS.meses[k]);
      return Util.toast(
        `Variación guardada para ${v.mesesImp.map(Variaciones.ymName).join(', ')}. No cambia ${Variaciones.ymName(S.mes)}: ` +
          (hay.length ? 'se carga al abrir ese programa.' : 'se cargará cuando se cree o cargue ese programa.'),
        6500
      );
    }
    const e0 = Variaciones.vhEvent(
      v,
      'registrada',
      `${tot > 0 ? '+' : ''}${Util.n0(tot)} cj · ${estado === 'aceptada' ? 'registrada y aceptada' : 'pendiente'} · impacta ${v.mesesImp.map(Variaciones.ymName).join(', ')} · ${reparto.map(r => (r.op ? 'OP ' + r.op : 'sin OP') + ' ' + (r.cajas > 0 ? '+' : '') + Util.n0(r.cajas)).join(', ') || 'sin órdenes en el programa'}`
    );
    e0.estadoIni = estado;
    e0.comPlanta = v.comPlanta;
    Estado.mutate(() => S.variaciones.push(v), 'Variación registrada', {
      log: {
        tipo: 'Variaciones',
        desc: `Variación ${estado === 'aceptada' ? 'registrada y aceptada' : 'registrada'}: ref ${ref} ${tot > 0 ? '+' : ''}${Util.n0(tot)} cj · ${reparto.map(r => (r.op ? 'OP ' + r.op : 'sin OP') + ' ' + (r.cajas > 0 ? '+' : '') + Util.n0(r.cajas)).join(', ') || 'sin órdenes asignadas'}`,
        maq
      }
    });
    UI.vf = null;
    UI.vtab = 'curso';
    Interfaz.render();
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * BALANCEO DE LÍNEA
   *    Mover volumen entre dos máquinas que pueden hacer las mismas referencias (p. ej. INCO 1 ⇄ INCO 2,
   *    FLATPACK 3 ⇄ 4).
   *    El usuario escribe ± cajas por orden en los dos paneles; por cada máquina se muestra:
   *       cajas programadas → cajas + Δ
   *       plan de producción (unidades) → plan + Σ(Δ cajas × conteo)
   *       disponible del SR → disponible − Σ(Δ unidades)
   *    Neto del balanceo = suma de Δ unidades de las dos máquinas (idealmente 0).
   *    Restricciones: no se tocan OP en cierre técnico (CTEC), ninguna orden puede quedar por debajo de lo ya
   *    producido y se validan las reglas de rueda de cada máquina. Se crea UNA variación por referencia.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Máquinas que se pueden balancear: las marcadas como balanceables (si hay al menos dos); si no, todas. */
  static balPool() {
    const c = S.maquinas.filter(RuedasCiclos.balOn);
    return c.length >= 2 ? c : S.maquinas;
  }

  /**
   * Dibuja los dos paneles del balanceo y calcula, por máquina, Δ cajas (dC) y Δ unidades (dU = Σ Δ cajas ×
   * conteo). Guarda en UI.vf._bal las validaciones: reglas de rueda violadas, OP en CTEC tocadas, órdenes por
   * debajo de lo producido y número de variaciones a crear.
   */
  static vbHtml() {
    const F = UI.vf;
    const pool = Variaciones.balPool();
    F.balQ = F.balQ || {};
    F.balM = (F.balM || []).filter(id => pool.some(m => m.id === id));
    for (const m of pool) if (F.balM.length < 2 && !F.balM.includes(m.id)) F.balM.push(m.id);
    const cajasM = mid =>
      S.ordenes.filter(o => o.maq === mid && o.tipo !== 'paro').reduce((a, o) => a + (+o.cajas || 0), 0);
    const tot = {};
    const viol = [],
      ctec = [],
      bajo = [];
    const panels = F.balM
      .map((mid, i) => {
        const m = Motor.maqById(mid);
        if (!m) return '';
        const L = S.ordenes
          .filter(o => o.maq === mid && o.tipo !== 'paro')
          .sort((a, b) => (C.ord[a.id] || {}).seq - (C.ord[b.id] || {}).seq);
        let dC = 0,
          dU = 0,
          dMin = 0; // minutos de máquina que suma o libera el balanceo
        for (const o of L) {
          const d = +F.balQ[o.id] || 0;
          if (!d) continue;
          dC += d;
          dU += d * ((C.ord[o.id] || {}).conteo || 0); // Δ unidades = Δ cajas × conteo
          const rr = C.ord[o.id] || {};
          if (rr.velReal > 0) dMin += (d * (rr.conteo || 0)) / rr.velReal; // Δ minutos = Δ unidades ÷ velocidad real
        }
        tot[mid] = {dC, dU, dMin};
        const TL = Variaciones.tiempoLibreMes(mid);
        const vi = Variaciones.volInfo(mid);
        const cj = cajasM(mid);
        const R = RuedasCiclos.rcReglas(m);
        return `<div class="vb-panel"><div class="vb-ph"><span class="mdot" style="background:${m.color}"></span><select class="inp sm" data-vbm="${i}" style="width:auto;font-weight:600">${pool.map(x => `<option value="${x.id}" ${x.id === mid ? 'selected' : ''} ${F.balM.includes(x.id) && x.id !== mid ? 'disabled' : ''}>${Util.esc(x.nombre)}</option>`).join('')}</select>
          ${R.length ? R.map(x => `<span class="tag warn" title="${Util.esc(x.nota || '')}">📌 ${x.tipo === 'nota' ? Util.esc(x.nota) : `${RC_TIPOS[x.tipo]} ${Util.esc(x.rueda)}`}${x.nota && x.tipo !== 'nota' ? ' · ' + Util.esc(x.nota) : ''}</span>`).join(' ') : '<span class="muted" style="font-size:11px">sin reglas de rueda</span>'}</div>
        <div class="vb-cap"><div><span>Cajas programadas</span><b>${Util.n0(cj)}</b> → <b class="${dC < 0 ? 'neg' : dC > 0 ? 'pos' : ''}">${Util.n0(cj + dC)}</b> <span class="muted">(${dC > 0 ? '+' : ''}${Util.n0(dC)})</span></div>
          <div><span>Plan de producción</span><b>${Variaciones.MM(vi.pp)}</b> → <b>${Variaciones.MM(vi.pp + dU)}</b> <span class="muted">MM und</span></div>
          <div title="VOLUMEN: SR − plan de producción, en millones de unidades. No dice si cabe en el tiempo de la máquina."><span>Falta para el SR (volumen)</span>${vi.disp == null ? '<span class="muted">sin SR (agréguelo en Volumen por máquina)</span>' : `${Variaciones.dispHtml(vi.disp)} → ${Variaciones.dispHtml(vi.disp - dU)} <span class="muted">MM und</span>${vi.disp - dU < 0 ? ' <span class="tag bad">supera el SR</span>' : ''}`}</div>
          <div title="TIEMPO: minutos disponibles del MOT desde el fin de la última orden hasta el fin del mes. Lo que se agregue en el balanceo consume este tiempo (Δ unidades ÷ velocidad real de cada orden)."><span>Tiempo libre hasta fin de mes</span>${Variaciones.libreHtml(TL)}${dMin ? ` → <b class="${TL.min - dMin < 0 ? 'neg' : ''}">${TL.min - dMin < 0 ? '−' + Util.fH(dMin - TL.min) : Util.fH(TL.min - dMin)}</b>${TL.min - dMin < 0 ? ' <span class="tag bad">no alcanza el tiempo del mes</span>' : ''}` : ''}</div></div>
        <div class="tscroll" style="max-height:420px"><table class="t vb-t"><thead><tr><th class="l">Referencia · OP</th><th class="l">${RuedasCiclos.rcHasRueda() ? 'Rueda' : 'Ciclo'}</th><th class="l">Estado</th><th>Cajas<div class="muted" style="font-weight:400">producidas</div></th><th>Variación</th><th>Quedan</th></tr></thead><tbody>
        ${
          L.map(o => {
            const r = C.ord[o.id] || {};
            const [et, ec] = RuedasCiclos.ordEstadoTxt(o);
            const ct = RuedasCiclos.isCTEC(o);
            const d = +F.balQ[o.id] || 0;
            const x = RuedasCiclos.rcOf(o.ref);
            const rule = d ? RuedasCiclos.rcPermite(m, o.ref, d) : '';
            const res = (+o.cajas || 0) + d;
            const under = d && res < (r.prodC || 0) - 0.01; // quedaría por debajo de lo ya producido
            if (rule) viol.push(rule + ` · ref ${o.ref}`);
            if (ct && d) ctec.push(o);
            if (under) bajo.push(o);
            return `<tr class="${ct ? 'vb-lock' : ''} ${d ? 'vb-on' : ''}"><td class="l" title="${Util.esc(r.desc || '')}"><span class="muted">${r.seq || ''}.</span> <b>${Util.esc(o.ref)}</b><div class="muted" style="font-size:11px">${o.op ? 'OP ' + Util.esc(o.op) : 'sin OP'}</div></td>
            <td class="l">${x ? Util.esc((RuedasCiclos.rcHasRueda() ? x.rueda : x.ciclo) || '—') : '<span class="muted">—</span>'}</td><td class="l"><span class="tag ${ec}" style="white-space:normal">${Util.esc(et)}</span></td><td>${Util.n0(o.cajas)}<div class="muted" style="font-size:11px">${Util.n1(r.prodC || 0)}</div></td>
            <td>${ct ? '<span class="muted" title="Cierre técnico: no se puede tocar">🔒</span>' : `<input class="inp sm num" style="width:84px" data-vbq="${o.id}" value="${d || ''}" placeholder="±">`}</td>
            <td><b class="${under ? 'neg' : ''}">${d ? Util.n0(res) : ''}</b>${rule ? `<div class="vb-rule" title="${Util.esc(rule)}">⛔ regla de rueda</div>` : ''}${under ? '<div class="vb-rule">por debajo de lo producido</div>' : ''}</td></tr>`;
          }).join('') || '<tr><td colspan="6" class="muted">Sin órdenes en esta máquina.</td></tr>'
        }
        </tbody></table></div></div>`;
      })
      .join('');
    const nV = Object.values(F.balQ).filter(v => +v).length;
    const dUs = Object.values(tot).map(x => x.dU),
      net = dUs.reduce((a, b) => a + b, 0); // neto del balanceo (debería quedar en 0)
    F._bal = {viol, ctec, bajo, nV};
    return `<div class="vb-grid">${panels}</div>
      <div class="vb-sum">${F.balM
        .map(mid => {
          const m = Motor.maqById(mid),
            x = tot[mid] || {dC: 0, dU: 0};
          return `<span><span class="mdot" style="background:${m.color}"></span> ${Util.esc(m.nombre)}: <b>${x.dC > 0 ? '+' : ''}${Util.n0(x.dC)} cj</b> <span class="muted">(${x.dU > 0 ? '+' : ''}${Variaciones.MM(x.dU)} MM und)</span></span>`;
        })
        .join('')}
        <span>Neto del balanceo: <b class="${Math.abs(net) > 1 ? 'neg' : ''}">${net > 0 ? '+' : ''}${Variaciones.MM(net)} MM und</b>${Math.abs(net) > 1 ? ' <span class="muted">(no queda en cero)</span>' : ' ✓'}</span>
        <span>Se crearán <b>${nV}</b> ${nV === 1 ? 'variación' : 'variaciones'} (una por referencia: aumentos y disminuciones)</span></div>
      ${viol.length ? `<div class="note warn" style="margin-top:8px"><b>Reglas de rueda:</b> ${viol.map(Util.esc).join('<br>')}<br><label style="display:inline-flex;gap:6px;margin-top:6px"><input type="checkbox" data-vbforce ${F.balForce ? 'checked' : ''}> Registrar de todas formas (queda anotado)</label></div>` : ''}`;
  }

  /** Vuelve a dibujar el balanceo conservando el cursor en el campo que se estaba escribiendo. */
  static vbRefresh(focusId) {
    const el = Util.$('#vbArea');
    if (!el) return;
    const pos = focusId ? (Util.$(`[data-vbq="${focusId}"]`) || {}).selectionStart : null;
    el.innerHTML = Variaciones.vbHtml();
    if (focusId) {
      const n = Util.$(`[data-vbq="${focusId}"]`);
      if (n) {
        n.focus();
        try {
          n.setSelectionRange(pos, pos);
        } catch (_) {}
      }
    }
  }

  /**
   * Valida y registra el balanceo: crea una variación por cada orden con Δ ≠ 0, todas unidas por el mismo id de
   * balanceo.
   */
  static balSave(estado) {
    const F = UI.vf;
    Variaciones.vbRefresh();
    const B = F._bal || {};
    if (!B.nV) return Util.toast('Indique la variación en cajas de al menos una referencia');
    if (B.ctec.length) return Util.toast('Hay referencias en cierre técnico (CTEC): no se pueden tocar');
    if (B.bajo.length) return Util.toast('Alguna referencia queda por debajo de lo ya producido');
    if (B.viol.length && !F.balForce)
      return Util.toast(
        'El balanceo no cumple las reglas de rueda de la máquina (marque “Registrar de todas formas” si está autorizado)',
        5000
      );
    const bid = Util.uid('b'),
      names = F.balM.map(id => Motor.maqById(id).nombre),
      now = new Date().toISOString();
    const meses = (F.meses && F.meses.length ? F.meses : [S.mes]).slice().sort();
    const vs = [];
    for (const mid of F.balM)
      for (const o of S.ordenes.filter(x => x.maq === mid && x.tipo !== 'paro')) {
        const d = +F.balQ[o.id] || 0;
        if (!d) continue;
        const c = Motor.findCat(o.maq, o.ref);
        vs.push({
          id: Util.uid('v'),
          fecha: F.fecha,
          maq: o.maq,
          ref: o.ref,
          desc: c ? c.desc : '',
          ini: +o.cajas || 0,
          sol: d,
          real: '',
          mesSol: F.mesSol,
          mesImp: meses.map(k => MESES_C[+k.slice(5) - 1]).join(', '),
          mesesImp: meses,
          solicita: F.solicita,
          comPlanta: F.comPlanta || '',
          comPlanner: '',
          causa:
            (F.causa ? F.causa + ' · ' : '') +
            `Balanceo ${names.join(' ⇄ ')}${B.viol.length ? ' (fuera de regla de rueda: ' + B.viol.join('; ') + ')' : ''}`,
          aceptada: estado === 'aceptada' ? 'Sí' : '',
          estado,
          opsTxt: o.op || '',
          reparto: [{id: o.id, op: o.op, maq: o.maq, cajas: d}],
          regla: 'Balanceo de línea',
          creada: now,
          bal: {id: bid, maqs: names}
        });
      }
    for (const v of vs)
      Variaciones.vhEvent(
        v,
        'registrada',
        `Balanceo ${names.join(' ⇄ ')}: ${v.sol > 0 ? '+' : ''}${Util.n0(v.sol)} cj · ${estado === 'aceptada' ? 'registrada y aceptada' : 'pendiente'}`
      );
    Estado.mutate(() => S.variaciones.push(...vs), `Balanceo registrado: ${vs.length} variaciones`, {
      log: {
        tipo: 'Variaciones',
        desc: `Balanceo ${names.join(' ⇄ ')} (${estado === 'aceptada' ? 'aceptado' : 'pendiente'}): ${vs.map(v => `${Motor.maqById(v.maq).nombre} ${v.op || ''} ref ${v.ref} ${v.sol > 0 ? '+' : ''}${Util.n0(v.sol)}`).join(' · ')}`
      }
    });
    UI.vf = null;
    UI.vtab = 'curso';
    Interfaz.render();
  }

  /** Ejecuta de una vez todas las variaciones ACEPTADAS de un balanceo (bloquea si alguna OP está en CTEC). */
  static varExecBal(bid) {
    const G = S.variaciones.filter(v => v.bal && v.bal.id === bid && Variaciones.varEstado(v) === 'aceptada');
    if (!G.length) return Util.toast('No hay variaciones aceptadas de ese balanceo');
    const items = G.flatMap(v =>
      (v.reparto || []).map(r => ({
        v,
        r,
        o: S.ordenes.find(o => o.id === r.id) || S.ordenes.find(o => r.op && Motor.opKey(o.op) === Motor.opKey(r.op))
      }))
    ).filter(x => x.o);
    const lock = items.filter(x => RuedasCiclos.isCTEC(x.o));
    if (lock.length)
      return Util.toast(
        `No se puede ejecutar: ${lock.map(x => x.o.op || x.o.ref).join(', ')} está en cierre técnico (CTEC)`,
        5000
      );
    Interfaz.modal({
      title: `Ejecutar balanceo ${G[0].bal.maqs.join(' ⇄ ')}`,
      ok: 'Ejecutar todo',
      body: `<ul>${items.map(({r, o}) => `<li>${Util.esc(Motor.maqById(o.maq).nombre)} · ${o.op ? 'OP ' + Util.esc(o.op) : 'sin OP'} ref ${Util.esc(o.ref)}: ${Util.n0(o.cajas)} → <b>${Util.n0(Math.max(0, (+o.cajas || 0) + r.cajas))}</b> cj</li>`).join('')}</ul>${Variaciones.volImpactHtml(items.map(({r, o}) => ({o, cajas: r.cajas})))}`,
      onOk: () => {
        const now = new Date(),
          dia = Util.dkey(now);
        const porV = {};
        Estado.mutate(
          () => {
            for (const {v, r, o} of items) {
              const antes = +o.cajas || 0,
                despues = Math.max(0, antes + r.cajas);
              o.cajas = despues;
              o.vars = (o.vars || []).concat([{vid: v.id, dia, delta: despues - antes}]);
              (porV[v.id] = porV[v.id] || []).push({id: o.id, op: o.op, maq: o.maq, ref: o.ref, antes, despues});
            }
            for (const v of G) {
              const cambios = porV[v.id] || [];
              v.estado = 'ejecutada';
              v.aceptada = 'Sí';
              v.ejec = {t: now.toISOString(), cambios};
              v.real = cambios.reduce((a, c) => a + c.despues - c.antes, 0);
              v.ini = cambios.reduce((a, c) => a + c.antes, 0);
            }
          },
          'Balanceo ejecutado',
          {
            log: {
              tipo: 'Variaciones',
              desc: `Balanceo ejecutado ${G[0].bal.maqs.join(' ⇄ ')}: ${items.map(({r, o}) => `${o.op ? 'OP ' + o.op : o.ref} ${r.cajas > 0 ? '+' : ''}${Util.n0(r.cajas)}`).join(' · ')}`
            }
          }
        );
        for (const v of G)
          Variaciones.vhEvent(
            v,
            'ejecutada',
            (porV[v.id] || [])
              .map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + Util.n0(c.antes) + ' → ' + Util.n0(c.despues) + ' cj')
              .join(' · ') + ' (balanceo)',
            (porV[v.id] || []).reduce((a, c) => a + c.despues - c.antes, 0)
          );
        UI.varHL = {dia};
      }
    });
  }

  /** Texto del reparto de una variación: "OP 123 +50 · OP 456 +50". */
  static repTxt(v) {
    return (
      (v.reparto || [])
        .map(r => {
          const o = S.ordenes.find(x => x.id === r.id);
          return `${o && o.op ? 'OP ' + Util.esc(o.op) : r.op ? 'OP ' + Util.esc(r.op) : 'sin OP'} <b>${r.cajas > 0 ? '+' : ''}${Util.n0(r.cajas)}</b>`;
        })
        .join(' · ') || '<span class="muted">sin órdenes asignadas</span>'
    );
  }

  /**
   * Comentarios de una variación (planta y planner), editables en la tabla; se guardan con data-var/data-k como
   * las demás columnas del registro y salen en la descarga y en la hoja Variaciones del Excel.
   */
  static varComHtml(v) {
    const i = S.variaciones.indexOf(v);
    const f = (k, ph) =>
      `<textarea class="cell-in vcom" rows="2" data-var="${i}" data-k="${k}" placeholder="${ph}">${Util.esc(v[k] || '')}</textarea>`;
    return `${f('comPlanta', 'Comentario planta')}${f('comPlanner', 'Comentario planner')}`;
  }

  /** Fila de una variación con sus botones de acción. */
  static varRow(v, acts) {
    const e = Variaciones.varEstado(v),
      [lbl, cls] = VAR_EST[e] || ['', ''];
    const m = Motor.maqById(v.maq);
    return `<tr class="${UI.varHL && UI.varHL.vid === v.id ? 'vhl' : ''}"><td class="l">${v.fecha ? Util.fd(Util.parseLocal(v.fecha)) : ''}</td><td class="l">${m ? `<span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}` : Util.esc(v.maq || '')}</td>
      <td class="l"><b>${Util.esc(v.ref)}</b>${v.bal ? ` <span class="tag info" title="Balanceo ${Util.esc(v.bal.maqs.join(' ⇄ '))}">⇄ balanceo</span>` : ''}${v.hid && v.origen && v.origen !== S.mes ? ` <span class="tag" title="Registrada en el programa de ${Util.esc(Variaciones.ymName(v.origen))}">de ${Util.esc(Variaciones.ymShort(v.origen))}</span>` : ''}<div class="muted" style="font-size:11px;max-width:220px;overflow:hidden;text-overflow:ellipsis">${Util.esc((Motor.findCat(v.maq, v.ref) || {}).desc || v.desc || '')}</div></td>
      <td><b>${(+v.sol > 0 ? '+' : '') + Util.n0(v.sol)}</b></td><td class="l" style="white-space:normal">${Variaciones.repTxt(v)}${v.regla ? `<div class="muted" style="font-size:11px">${Util.esc(v.regla)}</div>` : ''}</td>
      <td class="l">${Util.esc(v.solicita || '')}</td><td class="l" style="white-space:normal;max-width:240px">${Util.esc(v.causa || '')}</td><td class="l">${Variaciones.varComHtml(v)}</td><td class="l"><span class="tag ${cls}">${lbl}</span></td><td style="white-space:nowrap">${acts}</td></tr>`;
  }

  /** Tabla de variaciones por ejecutar (pendientes y aceptadas). */
  static varCursoHtml() {
    const L = S.variaciones.filter(v => ['pendiente', 'aceptada'].includes(Variaciones.varEstado(v)));
    return `<section class="card"><div class="card-h"><h3>Variaciones por ejecutar</h3><span class="muted">Una variación aceptada se ejecuta con el botón ▶: cambia las cajas en Movimientos y el Gantt y queda marcada</span></div><div class="tscroll"><table class="t">${varHead}<tbody>
      ${
        L.map(v =>
          Variaciones.varRow(
            v,
            (Variaciones.varEstado(v) === 'pendiente'
              ? `<button class="btn sm" data-act="varAcc" data-id="${v.id}">✓ Aceptar</button> <button class="btn sm danger" data-act="varRej" data-id="${v.id}">Rechazar</button>`
              : `<button class="btn sm primary" data-act="varExec" data-id="${v.id}">▶ Ejecutar</button>${v.bal && S.variaciones.filter(x => x.bal && x.bal.id === v.bal.id && Variaciones.varEstado(x) === 'aceptada').length > 1 ? ` <button class="btn sm" data-act="varExecBal" data-bid="${v.bal.id}" title="Ejecuta todas las variaciones aceptadas de este balanceo">▶▶ Todo el balanceo</button>` : ''}`) +
              ` <button class="btn sm" data-act="varRecalc" data-id="${v.id}" title="Volver a repartir con la regla según el estado actual de las OP">↻</button> <button class="iconbtn del" data-act="varDel" data-id="${v.id}" title="Eliminar">✕</button>`
          )
        ).join('') ||
        `<tr><td colspan="10" class="muted" style="padding:16px;text-align:center">No hay variaciones pendientes. Prográmelas en “Programar variación”.</td></tr>`
      }
      </tbody></table></div></section>`;
  }

  /** Tabla de variaciones del mes (ejecutadas, rechazadas y registro). */
  static varHistHtml() {
    const L = S.variaciones.filter(v => Variaciones.varEstado(v) === 'ejecutada' && v.ejec);
    const byDay = {};
    for (const v of L) (byDay[v.ejec.t.slice(0, 10)] = byDay[v.ejec.t.slice(0, 10)] || []).push(v);
    const days = Object.keys(byDay).sort().reverse();
    if (!days.length)
      return `<section class="card"><div class="card-b muted" style="text-align:center;padding:24px">Aún no se han ejecutado variaciones en ${Util.esc(Estado.mesNombre(S.mes))}.</div></section>`;
    return days
      .map(d => {
        const vs = byDay[d],
          dd = Util.parseLocal(d);
        const on = UI.varHL && UI.varHL.dia === d;
        return `<section class="card ${on ? 'vcard-on' : ''}"><div class="card-h"><h3>📌 Variaciones hechas el ${DOW[dd.getDay()]} ${Util.fd(dd)}</h3><span class="muted">${vs.length} variación(es) · ${vs.reduce((a, v) => a + (v.ejec.cambios || []).length, 0)} OP modificadas</span><div style="flex:1"></div>
        <button class="btn sm ${on ? 'primary' : ''}" data-act="varSee" data-dia="${d}" data-to="mov">Ver en Movimientos</button><button class="btn sm" data-act="varSee" data-dia="${d}" data-to="gantt">Ver en el Gantt</button></div>
        <div class="tscroll"><table class="t"><thead><tr><th class="l">Hora</th><th class="l">Máquina</th><th class="l">Referencia</th><th>Variación</th><th class="l">Cambios ejecutados</th><th class="l">Solicita</th><th class="l">Causa</th><th class="l">Comentarios</th><th></th></tr></thead><tbody>
        ${vs
          .map(v => {
            const t = new Date(v.ejec.t);
            const m = Motor.maqById(v.maq);
            return `<tr><td class="l">${Util.pad(t.getHours())}:${Util.pad(t.getMinutes())}</td><td class="l">${m ? `<span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}` : Util.esc(v.maq)}</td><td class="l"><b>${Util.esc(v.ref)}</b>${v.ejec.traida ? ` <span class="tag info" title="${Util.esc(v.regla || '')}">traída de ${Util.esc(Variaciones.ymShort(v.ejec.traida))}</span>` : v.hid && v.origen && v.origen !== S.mes ? ` <span class="tag" title="Registrada en el programa de ${Util.esc(Variaciones.ymName(v.origen))}">de ${Util.esc(Variaciones.ymShort(v.origen))}</span>` : ''}</td><td><b>${(+v.sol > 0 ? '+' : '') + Util.n0(v.sol)}</b></td>
            <td class="l" style="white-space:normal">${(v.ejec.cambios || []).map(c => `${c.op ? 'OP ' + Util.esc(c.op) : 'sin OP'} (${Util.esc(Motor.maqById(c.maq) ? Motor.maqById(c.maq).nombre : c.maq)}): ${Util.n0(c.antes)} → <b>${Util.n0(c.despues)}</b> cj`).join('<br>')}</td>
            <td class="l">${Util.esc(v.solicita || '')}</td><td class="l" style="white-space:normal;max-width:240px">${Util.esc(v.causa || '')}</td><td class="l">${Variaciones.varComHtml(v)}</td>
            <td style="white-space:nowrap"><button class="btn sm" data-act="varSee" data-vid="${v.id}" data-to="mov">Ver</button> <button class="btn sm danger" data-act="varRev" data-id="${v.id}">Revertir</button></td></tr>`;
          })
          .join('')}
        </tbody></table></div></section>`;
      })
      .join('');
  }

  /** Registro completo con el mismo formato de la hoja Variaciones del Excel; las columnas se pueden corregir a mano. */
  static varRegistroHtml() {
    const V = S.variaciones;
    return `<section class="card"><div class="card-h"><h3>Registro completo</h3><span class="muted">Mismo formato de la hoja Variaciones del Excel; las columnas se pueden corregir a mano</span></div><div class="tscroll"><table class="cfg"><thead><tr><th>No.</th><th>Estado</th><th>Fecha</th><th>Máquina</th><th>Referencia</th><th>Descripción</th><th>Cant. inicial CJ</th><th>Ajuste solicitado</th><th>Ajuste realizado</th><th>Cant. final CJ</th><th>Mes solicita</th><th>Mes impacto</th><th>Solicita</th><th>Causa</th><th>Comentarios planta</th><th>Comentarios planner</th><th></th></tr></thead><tbody>
      ${
        V.map((v, i) => {
          const c = Motor.findCat(v.maq, v.ref);
          const cf = (+v.ini || 0) + (v.real === '' || v.real == null ? 0 : +v.real);
          const [lbl, cls] = VAR_EST[Variaciones.varEstado(v)] || ['', ''];
          const f = (k, w, t = 'text') =>
            `<input class="cell-in ${t === 'number' ? 'num' : ''}" style="width:${w}px" data-var="${i}" data-k="${k}" value="${Util.esc(v[k] ?? '')}" ${t === 'date' ? 'type="date"' : ''}>`;
          return `<tr><td>${i + 1}</td><td><span class="tag ${cls}">${lbl}</span></td><td>${f('fecha', 135, 'date')}</td><td>${Util.esc(v.maq)}</td><td>${f('ref', 80)}</td><td style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${Util.esc(c ? c.desc : v.desc || '')}</td>
          <td>${f('ini', 80, 'number')}</td><td>${f('sol', 80, 'number')}</td><td>${f('real', 80, 'number')}</td><td style="text-align:right"><b>${Util.n0(cf)}</b></td>
          <td>${Variaciones.selMes(i, 'mesSol', v.mesSol)}</td><td>${Variaciones.selMes(i, 'mesImp', v.mesImp)}</td><td>${f('solicita', 60)}</td><td>${f('causa', 220)}</td><td>${f('comPlanta', 220)}</td><td>${f('comPlanner', 220)}</td>
          <td><button class="iconbtn del" data-act="varDel" data-id="${v.id || ''}" data-i="${i}" title="Eliminar">✕</button></td></tr>`;
        }).join('') ||
        `<tr><td colspan="17" class="muted" style="padding:16px;text-align:center">Sin variaciones registradas.</td></tr>`
      }
      </tbody></table></div></section>`;
  }

  /** Selector de mes para un campo de la variación. */
  static selMes(i, k, v) {
    return `<select class="cell-in" data-var="${i}" data-k="${k}" style="width:110px"><option value=""></option>${MESES_C.map(m => `<option ${m.toLowerCase() === (v || '').toLowerCase() ? 'selected' : ''}>${m}</option>`).join('')}</select>`;
  }

  /**
   * Descarga las variaciones del mes en Excel con formato (ExcelJS), una fila por variación:
   * fecha, máquina, referencia, descripción, cajas, OP, solicita, causa, estado y comentarios.
   */
  static async varDownload() {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Programa de ' + LINE.nombre;
    wb.created = new Date();
    const hexA = h => 'FF' + h.replace('#', '').toUpperCase(),
      fill = h => ({type: 'pattern', pattern: 'solid', fgColor: {argb: hexA(h)}});
    const thin = {style: 'thin', color: {argb: 'FFD5DAE1'}},
      border = {top: thin, left: thin, bottom: thin, right: thin};
    const ws = wb.addWorksheet('Variaciones', {views: [{state: 'frozen', ySplit: 3}]});
    // título
    ws.getCell(1, 1).value = `VARIACIONES · ${LINE.nombre.toUpperCase()} · ${Estado.mesNombre(S.mes).toUpperCase()}`;
    ws.getCell(1, 1).font = {bold: true, size: 13, color: {argb: hexA(LINE.xl[0])}};
    ws.getCell(2, 1).value = `Generado el ${Util.fdt(new Date())}`;
    ws.getCell(2, 1).font = {size: 9, italic: true, color: {argb: 'FF6B7280'}};
    // columnas: [título, ancho]
    const cols = [
      ['No.', 6],
      ['FECHA', 12],
      ['MÁQUINA', 16],
      ['REFERENCIA', 12],
      ['DESCRIPCIÓN', 36],
      ['CANT. INICIAL CJ', 12],
      ['AJUSTE SOLICITADO', 12],
      ['AJUSTE REALIZADO', 12],
      ['CANT. FINAL CJ', 12],
      ['REPARTO POR OP', 30],
      ['SOLICITA', 12],
      ['CAUSA', 36],
      ['ESTADO', 12],
      ['COMENTARIOS PLANTA', 40],
      ['COMENTARIOS PLANNER', 40]
    ];
    cols.forEach(([t, w], i) => {
      const c = ws.getCell(3, i + 1);
      c.value = t;
      c.fill = fill(LINE.xl[0]);
      c.font = {bold: true, color: {argb: 'FFFFFFFF'}, size: 9};
      c.alignment = {vertical: 'middle', horizontal: 'center', wrapText: true};
      c.border = border;
      ws.getColumn(i + 1).width = w;
    });
    // una fila por variación
    S.variaciones.forEach((v, i) => {
      const m = Motor.maqById(v.maq),
        cat = Motor.findCat(v.maq, v.ref);
      const real = v.real === '' || v.real == null ? null : +v.real;
      const ops = v.ejec
        ? (v.ejec.cambios || []).map(
            c => `${c.op ? 'OP ' + c.op : 'sin OP'}: ${Util.n0(c.antes)} → ${Util.n0(c.despues)}`
          )
        : (v.reparto || []).map(r => `${r.op ? 'OP ' + r.op : 'sin OP'}: ${r.cajas > 0 ? '+' : ''}${Util.n0(r.cajas)}`);
      const fila = [
        i + 1,
        v.fecha
          ? (d => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())))(Util.parseLocal(v.fecha))
          : null,
        m ? m.nombre : v.maq,
        ExportarExcel.numOrStr(v.ref),
        (cat || {}).desc || v.desc || '',
        v.ini === '' || v.ini == null ? null : +v.ini,
        v.sol === '' || v.sol == null ? null : +v.sol,
        real,
        (+v.ini || 0) + (real || 0),
        ops.join('\n'),
        v.solicita || '',
        v.causa || '',
        (VAR_EST[Variaciones.varEstado(v)] || [''])[0],
        v.comPlanta || '',
        v.comPlanner || ''
      ];
      const r = ws.getRow(4 + i);
      fila.forEach((x, k) => {
        const c = r.getCell(k + 1);
        c.value = x;
        c.font = {size: 9};
        c.border = border;
        c.alignment = {vertical: 'top', wrapText: [4, 9, 11, 13, 14].includes(k)};
        if (k === 1) c.numFmt = 'dd/mm/yyyy';
        if (k >= 5 && k <= 8) c.numFmt = '#,##0';
      });
    });
    ws.autoFilter = {from: {row: 3, column: 1}, to: {row: 3, column: cols.length}};
    const name = `Variaciones_${LINE.nombre}_${Estado.mesNombre(S.mes).replace(' ', '_')}.xlsx`;
    const buf = await wb.xlsx.writeBuffer();
    Util.download(new Blob([buf], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), name);
  }

  /**
   * Ejecuta una variación: a cada orden del reparto le suma sus cajas (sin bajar de 0), marca la orden con la
   * variación (o.vars) para resaltarla, guarda el antes/después y registra el evento.
   *   cajas después = máx(0, cajas antes + cajas de la variación)
   * Avisa si alguna orden queda por debajo de lo ya producido.
   */
  static varExec(id) {
    const v = S.variaciones.find(x => x.id === id);
    if (!v) return;
    const items = (v.reparto || [])
      .map(r => ({
        r,
        o: S.ordenes.find(o => o.id === r.id) || S.ordenes.find(o => r.op && Motor.opKey(o.op) === Motor.opKey(r.op))
      }))
      .filter(x => x.o);
    if (!items.length)
      return Util.toast(
        'La variación no tiene órdenes asignadas en el programa. Use ↻ para repartirla de nuevo.',
        4500
      );
    const warn = items.filter(({r, o}) => (+o.cajas || 0) + r.cajas < C.ord[o.id].prodC).map(({o}) => o.op || o.ref);
    Interfaz.modal({
      title: 'Ejecutar variación',
      ok: 'Ejecutar',
      body: `<p>Se modificarán las cajas programadas en Movimientos y el Gantt:</p><ul>${items.map(({r, o}) => `<li>${Util.esc(Motor.maqById(o.maq).nombre)} · ${o.op ? 'OP ' + Util.esc(o.op) : 'sin OP'} ref ${Util.esc(o.ref)}: ${Util.n0(o.cajas)} → <b>${Util.n0(Math.max(0, (+o.cajas || 0) + r.cajas))}</b> cj</li>`).join('')}</ul>
      ${Variaciones.volImpactHtml(items.map(({r, o}) => ({o, cajas: Math.max(0, (+o.cajas || 0) + r.cajas) - (+o.cajas || 0)})))}
      ${warn.length ? `<div class="note warn">Quedan por debajo de lo ya producido: ${warn.map(Util.esc).join(', ')}.</div>` : ''}${items.some(({o}) => S.planX && S.planX[o.maq]) ? '<div class="note" style="margin-top:8px">La máquina pasará a “Plan recalculado (lógica SECUENCIA)”, porque cambian las cantidades frente al Excel.</div>' : ''}`,
      onOk: () => {
        const now = new Date(),
          dia = Util.dkey(now),
          cambios = [];
        Estado.mutate(
          () => {
            for (const {r, o} of items) {
              const antes = +o.cajas || 0,
                despues = Math.max(0, antes + r.cajas); // nunca por debajo de 0
              o.cajas = despues;
              o.vars = (o.vars || []).concat([{vid: v.id, dia, delta: despues - antes}]);
              cambios.push({id: o.id, op: o.op, maq: o.maq, ref: o.ref, antes, despues});
            }
            v.estado = 'ejecutada';
            v.aceptada = 'Sí';
            v.ejec = {t: now.toISOString(), cambios};
            v.real = cambios.reduce((a, c) => a + c.despues - c.antes, 0);
            v.ini = cambios.reduce((a, c) => a + c.antes, 0);
          },
          'Variación ejecutada',
          {
            log: () => ({
              tipo: 'Variaciones',
              desc: `Variación ejecutada ref ${v.ref}: ${cambios.map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + Util.n0(c.antes) + ' → ' + Util.n0(c.despues) + ' cj').join(', ')}`,
              maq: v.maq
            })
          }
        );
        Variaciones.vhEvent(
          v,
          'ejecutada',
          cambios
            .map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + Util.n0(c.antes) + ' → ' + Util.n0(c.despues) + ' cj')
            .join(' · '),
          cambios.reduce((a, c) => a + c.despues - c.antes, 0),
          {cambios: cambios.map(c => ({op: c.op, ref: c.ref, maq: c.maq, antes: c.antes, despues: c.despues}))}
        );
        UI.varHL = {dia};
      }
    });
  }

  /**
   * Revierte una variación ejecutada: devuelve las cajas de cada orden a su valor anterior y la deja
   * "aceptada".
   */
  static varRevert(id) {
    const v = S.variaciones.find(x => x.id === id);
    if (!v || !v.ejec) return;
    Interfaz.modal({
      title: 'Revertir variación',
      ok: 'Revertir',
      body: `Las cajas de las OP vuelven a como estaban antes de ejecutar la variación de la ref ${Util.esc(v.ref)} (${(+v.sol > 0 ? '+' : '') + Util.n0(v.sol)} cj). La variación queda “Aceptada” para ejecutarla de nuevo si se requiere.`,
      onOk: () => {
        const dev = (v.ejec.cambios || []).reduce((a, c) => a + c.despues - c.antes, 0),
          det = (v.ejec.cambios || [])
            .map(c => (c.op ? 'OP ' + c.op : 'sin OP') + ' ' + Util.n0(c.despues) + ' → ' + Util.n0(c.antes) + ' cj')
            .join(' · ');
        Estado.mutate(
          () => {
            for (const c of v.ejec.cambios || []) {
              const o = S.ordenes.find(x => x.id === c.id);
              if (!o) continue;
              o.cajas = Math.max(0, (+o.cajas || 0) - (c.despues - c.antes));
              o.vars = (o.vars || []).filter(x => x.vid !== v.id);
              if (!o.vars.length) delete o.vars;
            }
            v.estado = 'aceptada';
            v.real = '';
            delete v.ejec;
          },
          'Variación revertida',
          {
            log: {
              tipo: 'Variaciones',
              desc: `Variación revertida ref ${v.ref} (${(+v.sol > 0 ? '+' : '') + Util.n0(v.sol)} cj)`,
              maq: v.maq
            }
          }
        );
        Variaciones.vhEvent(v, 'revertida', det, -dev, {revierte: true});
      }
    });
  }

  /**
   * ¿La orden debe resaltarse? (fue tocada por la variación o el día que se está resaltando)
   * Resaltado de variaciones en Movimientos / Gantt
   */
  static varHLMatch(o) {
    const H = UI.varHL;
    if (!H || !o.vars) return false;
    return o.vars.some(x => (H.dia && x.dia === H.dia) || (H.vid && x.vid === H.vid));
  }

  /** Insignia "VAR ±n" con el total de variaciones ejecutadas sobre la orden y su detalle por fecha. */
  static varBadge(o) {
    if (!o.vars || !o.vars.length) return '';
    const t = o.vars.reduce((a, x) => a + x.delta, 0);
    const tt = o.vars
      .map(x => {
        const v = S.variaciones.find(y => y.id === x.vid);
        return `${Util.fd(Util.parseLocal(x.dia))}: ${x.delta > 0 ? '+' : ''}${Util.n0(x.delta)} cj${v && v.causa ? ' · ' + v.causa : ''}`;
      })
      .join('\n');
    return ` <span class="vbadge" title="${Util.esc(tt)}">VAR ${t > 0 ? '+' : ''}${Util.n0(t)}</span>`;
  }

  /** Aviso superior "resaltando variaciones de…" con botón para quitar el resaltado. */
  static varBanner() {
    const H = UI.varHL;
    if (!H) return '';
    const n = S.ordenes.filter(Variaciones.varHLMatch).length;
    const v = H.vid ? S.variaciones.find(x => x.id === H.vid) : null;
    return `<div class="vbanner">📌 Resaltando ${v ? `la variación de la ref ${Util.esc(v.ref)}` : `las variaciones hechas el ${Util.fd(Util.parseLocal(H.dia))}`} · ${n} OP <div style="flex:1"></div><button class="btn sm" data-act="varSee" data-to="var">Ver en Variaciones</button><button class="btn sm" data-act="varHLoff">Quitar resaltado</button></div>`;
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * REGLAS DE LAS VARIACIONES
 *    Una VARIACIÓN es una solicitud de aumentar (+) o disminuir (−) las cajas de una referencia.
 *    Ciclo de vida:  pendiente → aceptada → ejecutada (cambia las cajas del programa)   ·   o rechazada.
 *    Al registrarla se REPARTE entre las órdenes de esa referencia (o las OP indicadas):
 *       - si NINGUNA OP ha entrado a producción → partes iguales;
 *       - si alguna ya entró                     → todo a la ÚLTIMA OP de la referencia.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Estados de una variación: [texto, color]. */
const VAR_EST = {
  pendiente: ['Pendiente', 'warn'],
  aceptada: ['Aceptada', 'info'],
  ejecutada: ['Ejecutada', 'good'],
  rechazada: ['Rechazada', 'bad'],
  historica: ['Registro', '']
};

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

/** Encabezado de las tablas de variaciones. */
const varHead = `<thead><tr><th class="l">Fecha</th><th class="l">Máquina</th><th class="l">Referencia</th><th>Cajas</th><th class="l">Reparto por OP</th><th class="l">Solicita</th><th class="l">Causa</th><th class="l">Comentarios</th><th class="l">Estado</th><th></th></tr></thead>`;
