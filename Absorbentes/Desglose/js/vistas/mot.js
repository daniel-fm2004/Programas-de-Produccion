/**
 * js/vistas/mot.js
 *
 * Clase Mot: minutos disponibles por día y máquina, paros y regímenes.
 */
'use strict';

class Mot {
  /** Turnos de la planta (formato 24 h): se marcan en los selectores de hora. */
  static TURNOS = {'06:00': 'T1', '14:00': 'T2', '22:00': 'T3'};

  /**
   * Selector de hora en formato 24 h (00:00 … 23:00, cada hora) con los turnos marcados.
   * Se usa un selector y no un campo de hora del navegador para que nunca aparezca a. m. / p. m.
   */
  static horaSel(attrs, val, extra = '') {
    const opts = Array.from({length: 24}, (_, h) => `${Util.pad(h)}:00`);
    if (val && !opts.includes(val)) opts.push(val);
    return `<select ${attrs} ${extra}>${opts
      .sort()
      .map(o => `<option value="${o}" ${o === val ? 'selected' : ''}>${o}${Mot.TURNOS[o] ? ' · ' + Mot.TURNOS[o] : ''}</option>`)
      .join('')}</select>`;
  }

  /** Hora de arranque de un día: "HH:MM" (la del inicio del día productivo = arranque normal). */
  static setArranque(mid, d, val) {
    const normal = Motor.fmtHHMM(Motor.startMinOfDay());
    return Mot.motSet(
      mid,
      d,
      e => {
        if (!val || val === normal) delete e.arranque;
        else e.arranque = val;
      },
      `arranque a las ${val || normal}`
    );
  }

  /** Fecha del día 1 del programa ("AAAA-MM-DD"), conservando la hora de inicio del día productivo. */
  static setInicioFecha(val) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(val || '')) return;
    const nuevo = `${val}T${Motor.fmtHHMM(Motor.startMinOfDay())}`;
    return Estado.mutate(
      () => {
        S.inicio = nuevo;
      },
      null,
      {log: {tipo: 'Configuración', desc: `General: inicio → ${nuevo.replace('T', ' ')}`}}
    );
  }

  /**
   * Hora de inicio del día productivo para todo el programa (p. ej. 06:00 en lugar de 00:00). Cambia la hora de
   * S.inicio: todos los días productivos empiezan a esa hora y los cortes de cumplimiento se hacen a esa hora.
   */
  static setInicioHora(val) {
    const h = Motor.hhmm(val);
    if (h == null) return;
    const b = Motor.startDate();
    const nuevo = `${b.getFullYear()}-${Util.pad(b.getMonth() + 1)}-${Util.pad(b.getDate())}T${Motor.fmtHHMM(h)}`;
    return Estado.mutate(
      () => {
        S.inicio = nuevo;
        S.inicioHoraManual = true;
      },
      `El día productivo empieza a las ${Motor.fmtHHMM(h)}`,
      {log: {tipo: 'MOT', desc: `Inicio del día productivo → ${Motor.fmtHHMM(h)} (todas las máquinas)`}}
    );
  }

  /** Minutos → horas como texto corto: 1440 → "24", 450 → "7,5". */
  static REG(mins) {
    const h = mins / 60;
    return Number.isInteger(h) ? String(h) : h.toFixed(1).replace('.', ',');
  }

  /**
   * Régimen de trabajo entre los días a y b (solo días del mes): "días trabajados × horas típicas", p. ej.
   * "6x24".
   *   días trabajados = días con capacidad > 0
   *   horas típicas   = los minutos de turno que MÁS se repiten entre esos días ÷ 60
   * @returns {{txt, dias, h}}  ("Parada" si no hay días trabajados)
   */
  static regimen(mid, a, b) {
    // días trabajados x horas típicas por día
    const ws = [];
    for (let d = a; d <= b; d++) if (Motor.inMonth(d)) ws.push(Motor.capDay(mid, d));
    const on = ws.filter(v => v > 0);
    if (!on.length) return {txt: 'Parada', dias: 0, h: 0};
    const bases = [];
    for (let d = a; d <= b; d++)
      if (Motor.inMonth(d) && Motor.capDay(mid, d) > 0) bases.push(Math.round(Motor.dayBase(mid, d)));
    const freq = {};
    bases.forEach(v => (freq[v] = (freq[v] || 0) + 1));
    // minutos de turno más frecuentes (la "moda")
    const typ = +Object.entries(freq).sort((x, y) => y[1] - x[1])[0][0];
    return {txt: `${on.length}x${Mot.REG(typ)}`, dias: on.length, h: typ / 60};
  }

  /**
   * Pestaña MOT: régimen típico, días productivos, horas disponibles y paros del mes; botones para aplicar un
   * régimen a todo el mes y calendario semana a semana (casilla = día activo, minutos del día y paros).
   */
  static renderMot(main) {
    const mid = (UI.mm = UI.mm && Motor.maqById(UI.mm) ? UI.mm : S.maquinas[0].id);
    const m = Motor.maqById(mid);
    const W = Cumplimiento.weeks();
    const totMin = Array.from({length: S.dias}, (_, d) => (Motor.inMonth(d) ? Motor.capDay(mid, d) : 0)).reduce(
      (a, b) => a + b,
      0
    );
    const allReg = Mot.regimen(mid, 0, S.dias - 1);
    let h = `<div class="page-title"><h2>MOT · tiempo disponible</h2><span class="sub">Minutos disponibles por día y paros de cada máquina (columna “MOT DISPONIBLE” de MOVIMIENTOS). Activar, desactivar o cambiar un día recalcula el programa.</span><div style="flex:1"></div>${CalendarioParos.calBotones()}</div>
      <div class="motini"><b>Inicio del día productivo</b> ${Mot.horaSel('data-motini="1" class="inp sm" style="width:auto"', Motor.fmtHHMM(Motor.startMinOfDay()))}
        <span class="muted">Todas las máquinas · turnos 06:00–14:00 (T1), 14:00–22:00 (T2) y 22:00–06:00 (T3). Cada día puede arrancar a otra hora en el calendario.</span></div>
      <div class="seg" style="margin-bottom:14px;flex-wrap:wrap">${S.maquinas
        .map(x => {
          return `<button data-mm="${x.id}" class="${x.id === mid ? 'on' : ''}"><span class="mdot" style="background:${x.color};margin-right:6px"></span>${Util.esc(x.nombre)} <span class="tag" style="margin-left:6px">${Util.esc(Mot.weekReg(x.id))}</span></button>`;
        })
        .join('')}</div>
      <div class="kpis">
        <div class="kpi"><div class="k">Régimen típico de ${Util.esc(m.nombre)}</div><div class="v">${Util.esc(Mot.weekReg(mid))}</div><div class="s">días por semana × horas por día</div></div>
        <div class="kpi"><div class="k">Días productivos del mes</div><div class="v">${allReg.dias}</div><div class="s">de ${W.reduce((a, w) => a + w.b - w.a + 1, 0)} días</div></div>
        <div class="kpi"><div class="k">MOT del mes</div><div class="v">${Util.n0(totMin / 60)} h</div><div class="s">${Util.n0(totMin)} min disponibles</div></div>
        <div class="kpi"><div class="k">Paros programados</div><div class="v">${Util.n0(Array.from({length: S.dias}, (_, d) => (Motor.inMonth(d) ? Motor.dayParos(mid, d) : 0)).reduce((a, b) => a + b, 0) / 60)} h</div><div class="s">${Object.values(S.calendario[mid] || {}).reduce((a, e) => a + ((e && e.paros) || []).length, 0)} paro(s)</div></div>
      </div>
      <section class="card"><div class="card-h"><h3>Aplicar un régimen a todo el mes</h3></div><div class="card-b" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        ${[
          ['5x24', 'L–V, 3 turnos'],
          ['6x24', 'L–S, 3 turnos'],
          ['7x24', 'todos los días, 3 turnos'],
          ['5x16', 'L–V, 2 turnos'],
          ['5x8', 'L–V, 1 turno'],
          ['7x8', 'todos los días, 1 turno']
        ]
          .map(([k, d]) => `<button class="btn sm" data-act="motReg" data-r="${k}" title="${d}">${k}</button>`)
          .join('')}
        <span class="muted">arranque</span>${Mot.horaSel('id="regA" class="inp sm" style="width:auto"', Motor.fmtHHMM(Motor.startMinOfDay()))}<span class="muted">o personalizado:</span><input class="inp sm num" id="regD" type="number" min="1" max="7" value="5" style="width:60px"><span>días ×</span><input class="inp sm num" id="regH" type="number" min="1" max="24" value="24" style="width:60px"><span>h</span><button class="btn sm" data-act="motReg" data-r="custom">Aplicar</button>
        <div class="hint" style="width:100%">Los días quedan activos de lunes en adelante (5 días = L–V, 6 = L–S, 7 = todos) y arrancan a la hora escogida (p. ej. 5x16 con arranque 06:00 = 06:00–22:00). Los paros programados se conservan.</div></div></section>
      <section class="card"><div class="card-h"><h3>${Util.esc(m.nombre)} · calendario del mes</h3><span class="muted">Casilla = día activo · minutos = MOT del día · desde = hora de arranque · paro = minutos que se restan</span></div><div class="card-b">
      <table class="motcal"><thead><tr><th>Semana</th>${['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map(x => `<th>${x}</th>`).join('')}<th>Régimen</th><th>Horas</th></tr></thead><tbody>
      ${(() => {
        // filas por semana de lunes a domingo
        const rows = [];
        let cur = null;
        for (let d = 0; d < S.dias; d++) {
          if (!Motor.inMonth(d)) continue;
          const ds = Motor.dayStart(d),
            wd = (ds.getDay() + 6) % 7;
          if (!cur || wd === 0) {
            cur = {cells: Array(7).fill(null), days: []};
            rows.push(cur);
          }
          cur.cells[wd] = d;
          cur.days.push(d);
        }
        return rows
          .map((r, i) => {
            const rg = Mot.regimen(mid, r.days[0], r.days[r.days.length - 1]);
            const hrs = r.days.reduce((a, d) => a + Motor.capDay(mid, d), 0) / 60; // horas disponibles de la semana
            return `<tr><th>S${i + 1}</th>${r.cells
              .map(d => {
                if (d == null) return '<td class="out"></td>';
                const e = Motor.dayCfg(mid, d) || {},
                  base = Motor.dayBase(mid, d),
                  pm = Motor.dayParos(mid, d),
                  on = base > 0,
                  cap = Motor.capDay(mid, d);
                return `<td class="${on ? '' : 'off'} ${pm ? 'paro' : ''}"><div class="mh"><label><input type="checkbox" data-motd="${d}" ${on ? 'checked' : ''}> <b>${Motor.dayStart(d).getDate()}</b></label><span class="muted">${Mot.REG(cap)} h</span></div>
              <input class="cell-in num" data-motb="${d}" value="${Math.round(base)}" title="Minutos del día (1440 = 24 h)" ${on ? '' : 'disabled'}>
              ${on ? `<div class="mar" title="Hora de arranque del día (formato 24 h)">desde ${Mot.horaSel(`data-mota="${d}" class="cell-in"`, Motor.dayArranque(mid, d))}<span class="muted"> a ${Motor.fmtHHMM(Motor.startMinOfDay() + Motor.dayOffset(mid, d) + cap)}</span></div>` : ''}
              ${(e.paros || []).map((p, k) => `<div class="mp"><input class="cell-in" data-motpm="${d}" data-k="${k}" value="${Util.esc(p.motivo)}" title="Motivo del paro: ${Util.esc(p.motivo || '')}" placeholder="Motivo"><input class="cell-in num" data-motpn="${d}" data-k="${k}" value="${p.min}" title="Minutos de paro" style="width:52px"><button class="iconbtn del" data-act="motPdel" data-d="${d}" data-k="${k}">✕</button></div>`).join('')}
              ${on ? `<button class="btn xs" data-act="motPadd" data-d="${d}">＋ paro</button>` : ''}</td>`;
              })
              .join('')}
            <td><span class="tag ${rg.dias ? 'info' : ''}">${Util.esc(rg.txt)}</span></td><td style="text-align:right">${Util.n0(hrs)}</td></tr>`;
          })
          .join('');
      })()}
      </tbody></table></div></section>`;
    main.innerHTML = h;
  }

  /**
   * Régimen más común entre las semanas COMPLETAS (lunes a domingo) del mes; si no hay semanas completas, el de
   * todo el mes.
   */
  static weekReg(mid) {
    // régimen de la semana completa más común del mes
    const c = {};
    let cur = [];
    const flush = () => {
      if (cur.length === 7) {
        const r = Mot.regimen(mid, cur[0], cur[6]).txt;
        c[r] = (c[r] || 0) + 1;
      }
      cur = [];
    };
    for (let d = 0; d < S.dias; d++) {
      if (!Motor.inMonth(d)) continue;
      if ((Motor.dayStart(d).getDay() + 6) % 7 === 0) flush();
      cur.push(d);
    }
    flush();
    const e = Object.entries(c).sort((a, b) => b[1] - a[1]);
    return e.length ? e[0][0] : Mot.regimen(mid, 0, S.dias - 1).txt;
  }

  /**
   * Cambia la configuración de un día del MOT (fn recibe el día {base, paros}) y registra la novedad. Si el día
   * queda sin cambios, se borra para volver a la plantilla.
   */
  static motSet(mid, d, fn, desc) {
    return Estado.mutate(
      () => {
        S.calendario[mid] = S.calendario[mid] || {};
        const e = (S.calendario[mid][d] = S.calendario[mid][d] || {});
        fn(e);
        if (e.base == null && !(e.paros && e.paros.length) && e.prevBase == null && !e.arranque)
          delete S.calendario[mid][d];
      },
      null,
      {
        log: {
          tipo: 'MOT',
          desc: `${Motor.maqById(mid).nombre} · ${DOW[Motor.dayStart(d).getDay()]} ${Util.fd(Motor.dayStart(d))}: ${desc}`,
          maq: mid
        }
      }
    );
  }

  /**
   * Aplica un régimen a todo el mes: los primeros "dias" de cada semana (desde el lunes) quedan con "horas" ×
   * 60 minutos y los demás en 0, arrancando a la hora "arranque" ("HH:MM", formato 24 h). Los paros se conservan.
   */
  static motRegimen(mid, dias, horas, arranque) {
    const min = Math.round(horas * 60);
    const normal = Motor.fmtHHMM(Motor.startMinOfDay());
    return Estado.mutate(
      () => {
        S.calendario[mid] = S.calendario[mid] || {};
        for (let d = 0; d < S.dias; d++) {
          const wd = (Motor.dayStart(d).getDay() + 6) % 7;
          const e = (S.calendario[mid][d] = S.calendario[mid][d] || {});
          e.base = wd < dias ? min : 0; // wd: 0 = lunes … 6 = domingo
          delete e.prevBase;
          if (arranque && arranque !== normal && wd < dias) e.arranque = arranque;
          else if (arranque) delete e.arranque;
        }
      },
      'Régimen aplicado',
      {
        log: {
          tipo: 'MOT',
          desc: `${Motor.maqById(mid).nombre}: régimen ${dias}x${Mot.REG(min)}${arranque ? ` desde las ${arranque}` : ''} aplicado a todo el mes`,
          maq: mid
        }
      }
    );
  }

  /* ══════════════════════════════════════════════════════════════════════════════════════════════════════
   * PAROS VISIBLES EN GANTT Y MOVIMIENTOS
   *    Los paros del MOT (calendario) y los paros de la secuencia (referencia 99999) se listan con su motivo,
   *    para que se vean sin tener que pasar el mouse por cada día.
   * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Paros de una máquina en el horizonte del programa:
   *   - del MOT: un registro por día y motivo (minutos);
   *   - de la secuencia: los paros programados (tipo "paro") con su nota y horas.
   * @returns [{d (día; null si es de la secuencia), motivo, min, fuente: 'mot' | 'sec'}]
   */
  static parosMaq(mid) {
    const out = [];
    for (let d = 0; d < S.dias; d++) {
      const e = Motor.dayCfg(mid, d);
      for (const p of (e && e.paros) || [])
        if (+p.min) out.push({d, motivo: p.motivo || 'Sin motivo', min: +p.min, fuente: 'mot'});
    }
    for (const o of S.ordenes)
      if (o.maq === mid && o.tipo === 'paro' && +o.horas) {
        const r = C && C.ord[o.id];
        const d = r && r.setupStart ? Motor.dayIndexOf(r.setupStart) : null;
        out.push({d, motivo: o.nota || 'Paro programado', min: +o.horas * 60, fuente: 'sec'});
      }
    return out.sort((a, b) => (a.d ?? -1) - (b.d ?? -1));
  }

  /** Motivos de paro del día d (texto corto para mostrar dentro de la celda). */
  static paroMotivoDia(mid, d) {
    return [
      ...new Set(((Motor.dayCfg(mid, d) || {}).paros || []).filter(p => +p.min).map(p => p.motivo || 'Paro'))
    ].join(' · ');
  }

  /** Franja "Paros" con un chip por paro (fecha · motivo · horas); clic en un chip abre la edición de ese día. */
  static paroChips(mid) {
    const L = Mot.parosMaq(mid);
    if (!L.length) return '';
    return `<div class="paro-chips"><span class="pc-t">🛑 Paros</span>${L.map(
      p =>
        `<span class="pchip ${p.fuente} ${p.min < 0 ? 'neg' : ''}" ${p.d != null && p.fuente === 'mot' ? `data-act="editDay" data-m="${mid}" data-d="${p.d}"` : ''} title="${p.fuente === 'mot' ? 'Paro del MOT (clic para editar)' : 'Paro programado en la secuencia (se edita en Movimientos)'}">${p.d != null ? `<b>${Util.fd(Motor.dayStart(p.d)).slice(0, 5)}</b> ` : ''}${Util.esc(p.motivo)} · ${Util.fH(p.min)}</span>`
    ).join('')}</div>`;
  }
}
