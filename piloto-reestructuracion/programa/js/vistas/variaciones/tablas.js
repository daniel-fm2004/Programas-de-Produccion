/**
 * @modulo vistas/variaciones/tablas.js
 *
 * Tablas de variaciones: por ejecutar, histórico del mes y registro.
 *
 * Clase VariacionesTablas — métodos: repTxt, varComHtml, varRow, varCursoHtml, varHistHtml, varRegistroHtml,
 *         selMes, varDownload
 *
 * Define: varHead
 * Usa:    configuracion-linea.js, excel/xml-plantilla.js, nucleo/estado.js, nucleo/motor.js,
 *         nucleo/utilidades.js, vistas/gantt.js, vistas/movimientos.js, vistas/variaciones/reparto.js
 */
'use strict';
class VariacionesTablas {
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
    const e = VariacionesReparto.varEstado(v),
      [lbl, cls] = VAR_EST[e] || ['', ''];
    const m = Motor.maqById(v.maq);
    return `<tr class="${UI.varHL && UI.varHL.vid === v.id ? 'vhl' : ''}"><td class="l">${v.fecha ? Util.fd(Util.parseLocal(v.fecha)) : ''}</td><td class="l">${m ? `<span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}` : Util.esc(v.maq || '')}</td>
      <td class="l"><b>${Util.esc(v.ref)}</b>${v.bal ? ` <span class="tag info" title="Balanceo ${Util.esc(v.bal.maqs.join(' ⇄ '))}">⇄ balanceo</span>` : ''}<div class="muted" style="font-size:11px;max-width:220px;overflow:hidden;text-overflow:ellipsis">${Util.esc((Motor.findCat(v.maq, v.ref) || {}).desc || v.desc || '')}</div></td>
      <td><b>${(+v.sol > 0 ? '+' : '') + Util.n0(v.sol)}</b></td><td class="l" style="white-space:normal">${VariacionesTablas.repTxt(v)}${v.regla ? `<div class="muted" style="font-size:11px">${Util.esc(v.regla)}</div>` : ''}</td>
      <td class="l">${Util.esc(v.solicita || '')}</td><td class="l" style="white-space:normal;max-width:240px">${Util.esc(v.causa || '')}</td><td class="l">${VariacionesTablas.varComHtml(v)}</td><td class="l"><span class="tag ${cls}">${lbl}</span></td><td style="white-space:nowrap">${acts}</td></tr>`;
  }

  /** Tabla de variaciones por ejecutar (pendientes y aceptadas). */
  static varCursoHtml() {
    const L = S.variaciones.filter(v => ['pendiente', 'aceptada'].includes(VariacionesReparto.varEstado(v)));
    return `<section class="card"><div class="card-h"><h3>Variaciones por ejecutar</h3><span class="muted">Una variación aceptada se ejecuta con el botón ▶: cambia las cajas en Movimientos y el Gantt y queda marcada</span></div><div class="tscroll"><table class="t">${varHead}<tbody>
      ${
        L.map(v =>
          VariacionesTablas.varRow(
            v,
            (VariacionesReparto.varEstado(v) === 'pendiente'
              ? `<button class="btn sm" data-act="varAcc" data-id="${v.id}">✓ Aceptar</button> <button class="btn sm danger" data-act="varRej" data-id="${v.id}">Rechazar</button>`
              : `<button class="btn sm primary" data-act="varExec" data-id="${v.id}">▶ Ejecutar</button>${v.bal && S.variaciones.filter(x => x.bal && x.bal.id === v.bal.id && VariacionesReparto.varEstado(x) === 'aceptada').length > 1 ? ` <button class="btn sm" data-act="varExecBal" data-bid="${v.bal.id}" title="Ejecuta todas las variaciones aceptadas de este balanceo">▶▶ Todo el balanceo</button>` : ''}`) +
              ` <button class="btn sm" data-act="varRecalc" data-id="${v.id}" title="Volver a repartir con la regla según el estado actual de las OP">↻</button> <button class="iconbtn del" data-act="varDel" data-id="${v.id}" title="Eliminar">✕</button>`
          )
        ).join('') ||
        `<tr><td colspan="10" class="muted" style="padding:16px;text-align:center">No hay variaciones pendientes. Prográmelas en “Programar variación”.</td></tr>`
      }
      </tbody></table></div></section>`;
  }

  /** Tabla de variaciones del mes (ejecutadas, rechazadas y registro). */
  static varHistHtml() {
    const L = S.variaciones.filter(v => VariacionesReparto.varEstado(v) === 'ejecutada' && v.ejec);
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
            return `<tr><td class="l">${Util.pad(t.getHours())}:${Util.pad(t.getMinutes())}</td><td class="l">${m ? `<span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}` : Util.esc(v.maq)}</td><td class="l"><b>${Util.esc(v.ref)}</b></td><td><b>${(+v.sol > 0 ? '+' : '') + Util.n0(v.sol)}</b></td>
            <td class="l" style="white-space:normal">${(v.ejec.cambios || []).map(c => `${c.op ? 'OP ' + Util.esc(c.op) : 'sin OP'} (${Util.esc(Motor.maqById(c.maq) ? Motor.maqById(c.maq).nombre : c.maq)}): ${Util.n0(c.antes)} → <b>${Util.n0(c.despues)}</b> cj`).join('<br>')}</td>
            <td class="l">${Util.esc(v.solicita || '')}</td><td class="l" style="white-space:normal;max-width:240px">${Util.esc(v.causa || '')}</td><td class="l">${VariacionesTablas.varComHtml(v)}</td>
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
          const [lbl, cls] = VAR_EST[VariacionesReparto.varEstado(v)] || ['', ''];
          const f = (k, w, t = 'text') =>
            `<input class="cell-in ${t === 'number' ? 'num' : ''}" style="width:${w}px" data-var="${i}" data-k="${k}" value="${Util.esc(v[k] ?? '')}" ${t === 'date' ? 'type="date"' : ''}>`;
          return `<tr><td>${i + 1}</td><td><span class="tag ${cls}">${lbl}</span></td><td>${f('fecha', 135, 'date')}</td><td>${Util.esc(v.maq)}</td><td>${f('ref', 80)}</td><td style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${Util.esc(c ? c.desc : v.desc || '')}</td>
          <td>${f('ini', 80, 'number')}</td><td>${f('sol', 80, 'number')}</td><td>${f('real', 80, 'number')}</td><td style="text-align:right"><b>${Util.n0(cf)}</b></td>
          <td>${VariacionesTablas.selMes(i, 'mesSol', v.mesSol)}</td><td>${VariacionesTablas.selMes(i, 'mesImp', v.mesImp)}</td><td>${f('solicita', 60)}</td><td>${f('causa', 220)}</td><td>${f('comPlanta', 220)}</td><td>${f('comPlanner', 220)}</td>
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
        XmlPlantilla.numOrStr(v.ref),
        (cat || {}).desc || v.desc || '',
        v.ini === '' || v.ini == null ? null : +v.ini,
        v.sol === '' || v.sol == null ? null : +v.sol,
        real,
        (+v.ini || 0) + (real || 0),
        ops.join('\n'),
        v.solicita || '',
        v.causa || '',
        (VAR_EST[VariacionesReparto.varEstado(v)] || [''])[0],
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
}

/** Encabezado de las tablas de variaciones. */
const varHead = `<thead><tr><th class="l">Fecha</th><th class="l">Máquina</th><th class="l">Referencia</th><th>Cajas</th><th class="l">Reparto por OP</th><th class="l">Solicita</th><th class="l">Causa</th><th class="l">Comentarios</th><th class="l">Estado</th><th></th></tr></thead>`;
