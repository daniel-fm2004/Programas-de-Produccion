/**
 * @modulo vistas/reporte-cdi.js
 *
 * Reporte del programado al CDI: matriz máquina × día en cajas o unidades, descargable.
 *
 * Clase ReporteCdi — métodos: cdiData, cdiDay, cdiFmt, renderCdi, cdiDownload
 * Usa:    configuracion-linea.js, excel/xml-plantilla.js, nucleo/estado.js, nucleo/motor.js,
 *         nucleo/utilidades.js
 */
'use strict';
class ReporteCdi {
  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * REPORTE PROGRAMADO AL CDI
   *    Lo que se programó producir cada día, por máquina y referencia, para el centro de distribución (CDI).
   *    Sale del plan diario calculado (C.ord[id].planC, en cajas):
   *       cajas de una referencia en el día   = Σ plan del día de sus órdenes en la máquina
   *       en unidades                          = cajas × conteo
   *       total de la máquina / de la planta   = suma de sus referencias / de sus máquinas
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Arma la matriz del reporte: por máquina, sus referencias con el plan de cada día (en cajas o unidades según
   * UI.cdiU), ordenadas por el primer día en que aparecen.
   * @returns {{N, und, maqs: [{m, d (total diario), refs: [{ref, desc, conteo, ops, d}]}], tot (total diario de
   *   la planta)}}
   */
  static cdiData() {
    const N = S.dias,
      und = UI.cdiU === 'und';
    const maqs = S.maquinas.map(m => {
      const refs = {};
      for (const o of S.ordenes.filter(o => o.maq === m.id && o.tipo !== 'paro')) {
        const r = C.ord[o.id];
        if (!r || !r.planC) continue;
        const k = String(o.ref);
        const g = (refs[k] = refs[k] || {
          ref: o.ref,
          desc: r.desc,
          conteo: r.conteo || 0,
          ops: [],
          d: Array(N).fill(0)
        });
        if (o.op && !g.ops.includes(o.op)) g.ops.push(o.op);
        for (let i = 0; i < N; i++) g.d[i] += (r.planC[i] || 0) * (und ? r.conteo || 0 : 1); // cajas del día (× conteo si se pide en unidades)
      }
      const list = Object.values(refs)
        .filter(g => g.d.some(v => Math.abs(v) > 1e-6))
        .sort((a, b) => a.d.findIndex(v => v > 0) - b.d.findIndex(v => v > 0));
      const d = Array(N).fill(0);
      for (const g of list) for (let i = 0; i < N; i++) d[i] += g.d[i];
      return {m, d, refs: list};
    });
    const tot = Array(N).fill(0);
    for (const x of maqs) for (let i = 0; i < N; i++) tot[i] += x.d[i];
    return {N, und, maqs, tot};
  }

  /** Datos de un día para el encabezado: número, mes, día de la semana y fecha. */
  static cdiDay(i) {
    const d = Motor.dayStart(i);
    return {n: d.getDate(), mes: MESES_C[d.getMonth()].toLowerCase(), dow: DOW[d.getDay()], d};
  }

  /** Formato de una celda: vacía si es ~0; unidades sin decimales; cajas con 1 decimal si es menos de 10. */
  static cdiFmt(v, und) {
    return Math.abs(v || 0) < 0.05 ? '' : und ? Util.n0(v) : Math.abs(v) < 10 ? Util.n1(v) : Util.n0(v);
  }

  /** Pestaña Reporte CDI: matriz máquina (y referencia) × día con totales, en cajas o unidades. */
  static renderCdi(main) {
    const D = ReporteCdi.cdiData(),
      det = UI.cdiDet !== false,
      sum = a => a.reduce((s, v) => s + v, 0);
    const days = Array.from({length: D.N}, (_, i) => ReporteCdi.cdiDay(i));
    const cell = (v, cls = '') => `<td class="${cls}">${ReporteCdi.cdiFmt(v, D.und)}</td>`;
    main.innerHTML = `<div class="page-title"><h2>Reporte programado al CDI</h2><span class="sub">Lo programado día a día por máquina${det ? ' y referencia' : ''}, en ${D.und ? 'unidades' : 'cajas'}. Se actualiza solo con cada cambio del programa.</span></div>
    <section class="card"><div class="card-b" style="display:flex;gap:14px;align-items:end;flex-wrap:wrap">
      <div class="fld"><label>Cantidad en</label><div class="seg"><button class="${D.und ? '' : 'on'}" data-cdiu="cj">Cajas</button><button class="${D.und ? 'on' : ''}" data-cdiu="und">Unidades</button></div></div>
      <div class="fld"><label>Detalle</label><div class="seg"><button class="${det ? '' : 'on'}" data-cdid="0">Solo máquinas</button><button class="${det ? 'on' : ''}" data-cdid="1">Máquina y referencia</button></div></div>
      <div style="flex:1"></div>
      <button class="btn primary" data-act="cdiXlsx">⤓ Descargar reporte (Excel)</button>
    </div></section>
    <section class="card"><div class="tscroll cdi-wrap"><table class="t cdi-t"><thead>
      <tr><th class="l stk" rowspan="2">Máquina${det ? ' / referencia' : ''}</th>${days.map(x => `<th class="${x.d.getDay() === 0 ? 'dom' : ''}">${x.n}</th>`).join('')}<th rowspan="2">Total</th></tr>
      <tr>${days.map(x => `<th class="dw ${x.d.getDay() === 0 ? 'dom' : ''}">${x.dow}</th>`).join('')}</tr></thead><tbody>
      ${D.maqs
        .map(
          x => `<tr class="cdi-m"><td class="l stk"><span class="mdot" style="background:${x.m.color};margin-right:6px"></span><b>${Util.esc(x.m.nombre)}</b></td>${x.d.map((v, i) => cell(v, days[i].d.getDay() === 0 ? 'dom' : '')).join('')}<td><b>${ReporteCdi.cdiFmt(sum(x.d), D.und)}</b></td></tr>
        ${det ? x.refs.map(g => `<tr class="cdi-r"><td class="l stk" title="${Util.esc(g.desc)}${g.ops.length ? ' · OP ' + g.ops.join(', ') : ''}"><span class="cdi-ref">${Util.esc(g.ref)}</span> <span class="muted">${Util.esc((g.desc || '').slice(0, 34))}</span></td>${g.d.map((v, i) => cell(v, days[i].d.getDay() === 0 ? 'dom' : '')).join('')}<td>${ReporteCdi.cdiFmt(sum(g.d), D.und)}</td></tr>`).join('') : ''}`
        )
        .join('')}
      <tr class="total"><td class="l stk">TOTAL ${Util.esc(LINE.nombre.toUpperCase())}</td>${D.tot.map(v => cell(v)).join('')}<td>${ReporteCdi.cdiFmt(sum(D.tot), D.und)}</td></tr>
    </tbody></table></div></section>`;
  }

  /**
   * Descarga el reporte en Excel con formato (ExcelJS):
   *   hoja "Programado CDI" = máquina → referencias × días; las filas de máquina y la columna TOTAL son
   *   fórmulas SUMA;
   *   hoja "Por máquina"    = total diario por máquina.
   */
  static async cdiDownload() {
    const D = ReporteCdi.cdiData(),
      N = D.N,
      und = D.und;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Programa de ' + LINE.nombre;
    wb.created = new Date();
    const hexA = h => 'FF' + h.replace('#', '').toUpperCase(),
      fill = h => ({type: 'pattern', pattern: 'solid', fgColor: {argb: hexA(h)}});
    const thin = {style: 'thin', color: {argb: 'FFD5DAE1'}},
      border = {top: thin, left: thin, bottom: thin, right: thin};
    const hdr = (c, bg = LINE.xl[0]) => {
      c.fill = fill(bg);
      c.font = {bold: true, color: {argb: 'FFFFFFFF'}, size: 9};
      c.alignment = {vertical: 'middle', horizontal: 'center', wrapText: true};
      c.border = border;
    };
    const nf = und ? '#,##0' : '#,##0.0';
    const mes = MESES_C[Estado.mesRef().getMonth()] + ' ' + Estado.mesRef().getFullYear();
    // hoja 1: matriz por máquina y referencia
    const ws = wb.addWorksheet('Programado CDI', {views: [{state: 'frozen', xSplit: 3, ySplit: 4}]});
    ws.getCell(1, 1).value = `REPORTE PROGRAMADO AL CDI · ${LINE.nombre.toUpperCase()} · ${mes.toUpperCase()}`;
    ws.getCell(1, 1).font = {bold: true, size: 13, color: {argb: hexA(LINE.xl[0])}};
    ws.getCell(2, 1).value =
      `Cantidad programada en ${und ? 'unidades' : 'cajas'} · generado el ${Util.fdt(new Date())}`;
    ws.getCell(2, 1).font = {size: 9, italic: true, color: {argb: 'FF6B7280'}};
    ['MÁQUINA', 'REFERENCIA', 'DESCRIPCIÓN'].forEach((h, i) => {
      const c = ws.getCell(3, i + 1);
      c.value = h;
      hdr(c);
      ws.mergeCells(3, i + 1, 4, i + 1);
    });
    for (let i = 0; i < N; i++) {
      const x = ReporteCdi.cdiDay(i);
      const a = ws.getCell(3, 4 + i),
        b = ws.getCell(4, 4 + i);
      a.value = new Date(Date.UTC(x.d.getFullYear(), x.d.getMonth(), x.d.getDate()));
      a.numFmt = 'd-mmm';
      b.value = x.dow;
      hdr(a);
      hdr(b, x.d.getDay() === 0 ? '#6B7280' : LINE.xl[1] || LINE.xl[0]);
      ws.getColumn(4 + i).width = und ? 11 : 8;
    }
    const cT = 4 + N;
    hdr(ws.getCell(3, cT));
    ws.getCell(3, cT).value = 'TOTAL';
    ws.mergeCells(3, cT, 4, cT);
    ws.getColumn(cT).width = 13;
    ws.getColumn(1).width = 18;
    ws.getColumn(2).width = 12;
    ws.getColumn(3).width = 40;
    const L = c => ws.getColumn(c).letter;
    let r = 5;
    const mRows = [];
    for (const x of D.maqs) {
      const r0 = r;
      mRows.push(r0);
      ws.getCell(r, 1).value = x.m.nombre;
      ws.mergeCells(r, 1, r, 3);
      const rs = r + 1,
        re = r + x.refs.length;
      for (let i = 0; i < N; i++) {
        const c = ws.getCell(r, 4 + i);
        c.value = x.refs.length ? {formula: `SUM(${L(4 + i)}${rs}:${L(4 + i)}${re})`, result: +x.d[i].toFixed(2)} : 0;
      }
      ws.getCell(r, cT).value = {formula: `SUM(${L(4)}${r}:${L(cT - 1)}${r})`, result: x.d.reduce((a, v) => a + v, 0)};
      for (let c = 1; c <= cT; c++) {
        const k = ws.getCell(r, c);
        k.fill = fill('#EEF0FA');
        k.font = {bold: true, size: 9};
        k.border = border;
        if (c >= 4) k.numFmt = nf;
      }
      r++;
      for (const g of x.refs) {
        ws.getCell(r, 1).value = x.m.nombre;
        ws.getCell(r, 2).value = XmlPlantilla.numOrStr(g.ref);
        ws.getCell(r, 3).value = g.desc;
        for (let i = 0; i < N; i++)
          ws.getCell(r, 4 + i).value = Math.abs(g.d[i]) > 1e-6 ? +g.d[i].toFixed(und ? 0 : 2) : null;
        ws.getCell(r, cT).value = {
          formula: `SUM(${L(4)}${r}:${L(cT - 1)}${r})`,
          result: g.d.reduce((a, v) => a + v, 0)
        };
        for (let c = 1; c <= cT; c++) {
          const k = ws.getCell(r, c);
          k.font = {size: 9, color: c === 1 ? {argb: 'FF9CA3AF'} : undefined};
          k.border = border;
          if (c >= 4) k.numFmt = nf;
        }
        ws.getRow(r).outlineLevel = 1;
        r++;
      }
    }
    ws.getCell(r, 1).value = 'TOTAL ' + LINE.nombre.toUpperCase();
    ws.mergeCells(r, 1, r, 3);
    for (let c = 4; c <= cT; c++)
      ws.getCell(r, c).value = {
        formula: mRows.map(x => L(c) + x).join('+') || '0',
        result: c < cT ? D.tot[c - 4] : D.tot.reduce((a, v) => a + v, 0)
      };
    for (let c = 1; c <= cT; c++) {
      const k = ws.getCell(r, c);
      hdr(k);
      if (c >= 4) k.numFmt = nf;
    }
    // hoja 2: solo máquinas
    const w2 = wb.addWorksheet('Por máquina', {views: [{state: 'frozen', xSplit: 1, ySplit: 2}]});
    hdr(w2.getCell(1, 1));
    w2.getCell(1, 1).value = 'MÁQUINA';
    w2.mergeCells(1, 1, 2, 1);
    w2.getColumn(1).width = 20;
    for (let i = 0; i < N; i++) {
      const x = ReporteCdi.cdiDay(i);
      const a = w2.getCell(1, 2 + i),
        b = w2.getCell(2, 2 + i);
      a.value = new Date(Date.UTC(x.d.getFullYear(), x.d.getMonth(), x.d.getDate()));
      a.numFmt = 'd-mmm';
      b.value = x.dow;
      hdr(a);
      hdr(b, x.d.getDay() === 0 ? '#6B7280' : LINE.xl[1] || LINE.xl[0]);
      w2.getColumn(2 + i).width = und ? 11 : 8;
    }
    hdr(w2.getCell(1, 2 + N));
    w2.getCell(1, 2 + N).value = 'TOTAL';
    w2.mergeCells(1, 2 + N, 2, 2 + N);
    w2.getColumn(2 + N).width = 13;
    D.maqs.forEach((x, k) => {
      const rr = 3 + k;
      w2.getCell(rr, 1).value = x.m.nombre;
      x.d.forEach((v, i) => {
        w2.getCell(rr, 2 + i).value = +v.toFixed(und ? 0 : 2);
      });
      w2.getCell(rr, 2 + N).value = {
        formula: `SUM(B${rr}:${w2.getColumn(1 + N).letter}${rr})`,
        result: x.d.reduce((a, v) => a + v, 0)
      };
      for (let c = 1; c <= 2 + N; c++) {
        const q = w2.getCell(rr, c);
        q.border = border;
        q.font = {size: 9, bold: c === 1};
        if (c > 1) q.numFmt = nf;
      }
    });
    const rt = 3 + D.maqs.length;
    w2.getCell(rt, 1).value = 'TOTAL';
    for (let c = 2; c <= 2 + N; c++) {
      const Lc = w2.getColumn(c).letter;
      w2.getCell(rt, c).value = {
        formula: `SUM(${Lc}3:${Lc}${rt - 1})`,
        result: c < 2 + N ? D.tot[c - 2] : D.tot.reduce((a, v) => a + v, 0)
      };
    }
    for (let c = 1; c <= 2 + N; c++) {
      const q = w2.getCell(rt, c);
      hdr(q);
      if (c > 1) q.numFmt = nf;
    }
    const name = `Programado_CDI_${LINE.nombre}_${MESES_C[Estado.mesRef().getMonth()]}${Estado.mesRef().getFullYear()}_${und ? 'unidades' : 'cajas'}.xlsx`;
    const buf = await wb.xlsx.writeBuffer();
    Util.download(new Blob([buf], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), name);
    Util.toast('Reporte descargado: ' + name);
  }
}
