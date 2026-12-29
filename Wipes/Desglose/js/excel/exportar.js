/**
 * js/excel/exportar.js
 *
 * Clase ExportarExcel: devolver el Excel original con los cambios (escritura directa en su XML, fórmulas del
 * paro negativo) y el Excel resumen cuando no hay Excel base.
 */
'use strict';

class ExportarExcel {
  /**
   * Descarga un Excel RESUMEN con formato, armado desde cero con ExcelJS (se usa cuando no hay Excel base del
   * mes). Hojas: GANTT, MOVIMIENTOS, CUMPLIMIENTO, DETALLE OP, Variaciones, DATOS, MATRIZ DE CAMBIOS y ZP11N
   * (cargada).
   */
  static async exportExcel() {
    if (!window.ExcelJS) return Util.toast('Librería de Excel no disponible');
    Util.toast('Generando Excel…', 1500);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Programa de ' + LINE.nombre;
    wb.created = new Date();
    const N = S.dias;
    const hexA = h => 'FF' + h.replace('#', '').toUpperCase();
    const fill = h => ({type: 'pattern', pattern: 'solid', fgColor: {argb: hexA(h)}});
    const thin = {style: 'thin', color: {argb: 'FFD5DAE1'}};
    const border = {top: thin, left: thin, bottom: thin, right: thin};
    const hdrStyle = (cell, bg = LINE.xl[0]) => {
      cell.fill = fill(bg);
      cell.font = {bold: true, color: {argb: 'FFFFFFFF'}, size: 9};
      cell.alignment = {vertical: 'middle', horizontal: 'center', wrapText: true};
      cell.border = border;
    };
    const tc = {mant: '#8A94A3', ensayo: '#E3B400', prio: '#D6453D'};
    const dt = d =>
      d
        ? new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()))
        : null; // evita desfase de zona horaria
    // ── GANTT ──
    const g = wb.addWorksheet('GANTT', {
      views: [{state: 'frozen', xSplit: 4, ySplit: 4}],
      properties: {defaultRowHeight: 15}
    });
    const cols = [6, 12, 10, 38, 9, 11, 9, 14, 14, 9, 11, 9, 14, 14, 9, 9, 9, 24, 6];
    cols.forEach((w, i) => (g.getColumn(i + 1).width = w));
    for (let d = 0; d < N; d++) g.getColumn(20 + d).width = 6.2;
    g.getCell('A1').value = S.nombre;
    g.getCell('A1').font = {bold: true, size: 14, color: {argb: 'FF9D174D'}};
    g.getCell('A2').value = `Inicio ${Util.fdt(Motor.startDate())} · Exportado ${Util.fdt(new Date())}`;
    g.getCell('A2').font = {italic: true, size: 9, color: {argb: 'FF7B8594'}};
    const leg = [
      ['Prioridad fabricación', tc.prio],
      ['Ensayo / 1ra producción', tc.ensayo],
      ['Mantenimiento', tc.mant]
    ];
    leg.forEach(([t, c], i) => {
      const cl = g.getCell(1, 6 + i * 3);
      cl.value = t;
      cl.fill = fill(c);
      cl.font = {size: 9, bold: true, color: {argb: 'FFFFFFFF'}};
      g.mergeCells(1, 6 + i * 3, 1, 8 + i * 3);
    });
    let row = 4;
    const headers = [
      'OP',
      'ORDEN DE PRODUCCIÓN',
      'REFERENCIA',
      'DESCRIPCIÓN',
      'CAJAS PROG',
      'UNIDADES',
      'DURACIÓN CALC (DÍAS)',
      'FECHA INICIO',
      'FECHA FINAL',
      'CAJAS PROD',
      'UNIDADES',
      'DURACIÓN REAL (DÍAS)',
      'INICIO REAL',
      'FIN REAL',
      'DIFERENCIA PROD',
      '% CUMPL. PROD',
      '% CUMPL. TIEMPO',
      'RAZONES INCUMPLIMIENTO',
      ''
    ];
    for (const m of S.maquinas) {
      const M = C.maq[m.id];
      const t = g.getCell(row, 1);
      t.value = m.nombre;
      g.mergeCells(row, 1, row, 4);
      hdrStyle(t, m.color);
      t.alignment = {horizontal: 'left', vertical: 'middle'};
      t.font = {bold: true, size: 11, color: {argb: 'FFFFFFFF'}};
      [
        ['DESEMPEÑO PREVISTO', 5, 9, LINE.xl[1]],
        ['DESEMPEÑO REAL', 10, 14, '#2F7A5A'],
        ['INDICADORES', 15, 18, '#8A5A14'],
        ['GANTT PRODUCCIÓN (CAJAS)', 20, 19 + N, LINE.xl[0]]
      ].forEach(([tx, a, b, c]) => {
        const cl = g.getCell(row, a);
        cl.value = tx;
        g.mergeCells(row, a, row, b);
        hdrStyle(cl, c);
      });
      row++;
      headers.forEach((h, i) => hdrStyle(g.getCell(row, i + 1), LINE.xl[2]) || (g.getCell(row, i + 1).value = h));
      for (let d = 0; d < N; d++) {
        const c = g.getCell(row, 20 + d);
        c.value = dt(
          new Date(Motor.dayStart(d).getFullYear(), Motor.dayStart(d).getMonth(), Motor.dayStart(d).getDate())
        );
        c.numFmt = 'dd-mmm';
        hdrStyle(c, LINE.xl[2]);
      }
      g.getRow(row).height = 30;
      row++;
      // disponibilidad
      g.getCell(row, 4).value = 'Horas disponibles';
      g.getCell(row, 4).font = {italic: true, size: 9, color: {argb: 'FF7B8594'}};
      for (let d = 0; d < N; d++) {
        const c = g.getCell(row, 20 + d);
        c.value = Math.round(M.cap[d] / 6) / 10;
        c.font = {size: 8, color: {argb: Motor.dayParos(m.id, d) ? 'FFC4312F' : 'FF7B8594'}};
        c.alignment = {horizontal: 'center'};
        if (Motor.dayParos(m.id, d)) {
          c.fill = fill('#FDECEB');
          c.note = (Motor.dayCfg(m.id, d).paros || []).map(p => p.motivo + ': ' + p.min + ' min').join('\n');
        }
      }
      row++;
      for (const o of S.ordenes.filter(x => x.maq === m.id)) {
        const r = C.ord[o.id],
          paro = o.tipo === 'paro',
          col = tc[o.tipo] || m.color;
        const vals = [
          r.seq,
          o.op || '',
          paro ? 'PARO' : refXl(o.ref),
          r.desc,
          paro ? null : +o.cajas,
          paro ? null : Math.round(r.units),
          r.durDias != null ? +r.durDias.toFixed(3) : null,
          dt(r.start),
          dt(r.end),
          +r.prodC.toFixed(2),
          Math.round(r.prodU),
          r.durReal != null ? +r.durReal.toFixed(3) : null,
          dt(r.realStart),
          dt(r.realEnd),
          paro ? null : +r.dif.toFixed(2),
          paro ? null : r.cumpProd,
          paro ? null : r.cumpTiempo,
          o.razon || '',
          'Prog'
        ];
        vals.forEach((v, i) => {
          const c = g.getCell(row, i + 1);
          c.value = v;
          c.border = border;
          c.font = {size: 9};
          c.alignment = {vertical: 'middle'};
          if ([7, 8, 12, 13].includes(i)) c.numFmt = 'dd/mm/yy hh:mm';
          if ([4, 5, 9, 10].includes(i)) c.numFmt = '#,##0';
          if ([6, 11, 14].includes(i)) c.numFmt = '0.00';
          if (i < 18) g.mergeCells(row, i + 1, row + 1, i + 1);
        });
        g.getCell(row, 1).fill = fill(col);
        g.getCell(row, 1).font = {bold: true, color: {argb: 'FFFFFFFF'}, size: 9};
        g.getCell(row, 1).alignment = {horizontal: 'center', vertical: 'middle'};
        g.getCell(row + 1, 19).value = 'Real';
        [19].forEach(i => {
          g.getCell(row, i).font = g.getCell(row + 1, i).font = {size: 8, bold: true, color: {argb: 'FF7B8594'}};
        });
        for (let d = 0; d < N; d++) {
          const c = g.getCell(row, 20 + d),
            cr = g.getCell(row + 1, 20 + d);
          c.border = cr.border = border;
          c.alignment = cr.alignment = {horizontal: 'center'};
          c.font = {size: 8, bold: true, color: {argb: 'FFFFFFFF'}};
          cr.font = {size: 8, color: {argb: r.realSrc[d] === 'zp' ? 'FF1D4ED8' : 'FF8A4B00'}};
          if (r.paroDay[d] > 0) {
            c.value = 'PARO';
            c.fill = fill('#B6BCC6');
            c.font = {size: 8, bold: true};
          } else if (r.planC[d] > 0.0001 || r.setup[d] > 0) {
            c.value = r.planC[d] > 0.0001 ? +r.planC[d].toFixed(1) : null;
            c.fill = fill(col);
            if (r.setup[d]) c.note = 'Cambio: ' + (r.setup[d] / 60).toFixed(1) + ' h';
          }
          if (r.realC[d] > 0) {
            cr.value = +r.realC[d].toFixed(1);
            cr.numFmt = '0.0';
          }
          c.numFmt = '0.0';
        }
        row += 2;
      }
      const tl = (label, arr, bg) => {
        const c = g.getCell(row, 4);
        c.value = label;
        c.font = {bold: true, size: 9};
        for (let i = 1; i <= 19 + N; i++) {
          g.getCell(row, i).fill = fill(bg);
          g.getCell(row, i).border = border;
        }
        arr.forEach((v, d) => {
          const cc = g.getCell(row, 20 + d);
          cc.value = v ? Math.round(v) : null;
          cc.numFmt = '#,##0';
          cc.font = {size: 7.5, bold: true};
        });
        row++;
      };
      g.getCell(row, 2).value = 'TOTAL';
      g.getCell(row, 2).font = {bold: true};
      g.getCell(row, 5).value = M.cajas;
      g.getCell(row, 6).value = Math.round(M.planU.reduce((a, b) => a + b, 0));
      g.getCell(row, 10).value = +M.prodC.toFixed(1);
      g.getCell(row, 11).value = Math.round(M.realU.reduce((a, b) => a + b, 0));
      [5, 6, 10, 11].forEach(i => (g.getCell(row, i).numFmt = '#,##0'));
      tl('Unidades programadas', M.planU, '#EAFBF8');
      tl('Unidades reales', M.realU, '#EAFBF8');
      const c = g.getCell(row, 4);
      c.value = 'Cumplimiento diario';
      c.font = {bold: true, size: 9};
      for (let d = 0; d < N; d++) {
        const p = M.planU[d],
          rr = M.realU[d];
        if (p && rr) {
          const cc = g.getCell(row, 20 + d);
          cc.value = rr / p;
          cc.numFmt = '0%';
          cc.font = {size: 7.5, bold: true, color: {argb: Math.abs(rr / p - 1) <= 0.1 ? 'FF1A7F37' : 'FFC4312F'}};
        }
      }
      row += 3;
    }
    // ── MOVIMIENTOS ──
    const mv = wb.addWorksheet('MOVIMIENTOS', {views: [{state: 'frozen', ySplit: 0}]});
    [6, 12, 12, 10, 42, 11, 13, 12, 12, 14, 18, 18, 11, 11, 3, 13, 13, 22, 10].forEach(
      (w, i) => (mv.getColumn(i + 1).width = w)
    );
    let r2 = 1;
    for (const m of S.maquinas) {
      const t = mv.getCell(r2, 1);
      t.value = 'BALANCEO DE LÍNEA ' + m.nombre;
      mv.mergeCells(r2, 1, r2, 14);
      hdrStyle(t, m.color);
      t.alignment = {horizontal: 'left'};
      t.font = {bold: true, color: {argb: 'FFFFFFFF'}, size: 11};
      const t2 = mv.getCell(r2, 16);
      t2.value = 'DISPONIBILIDAD';
      mv.mergeCells(r2, 16, r2, 19);
      hdrStyle(t2, LINE.xl[2]);
      r2++;
      [
        '#',
        'TIPO',
        'OP',
        'REFERENCIA',
        'DESCRIPCIÓN',
        'CAJAS PROG',
        'UNIDADES PROG',
        'CAMBIO (MIN)',
        'T. PROD (MIN)',
        'T. PROD (H)',
        'FECHA INICIAL',
        'FECHA FINAL',
        'VEL. NOMINAL',
        'VEL. REAL'
      ].forEach((h, i) => {
        const c = mv.getCell(r2, i + 1);
        c.value = h;
        hdrStyle(c, LINE.xl[2]);
      });
      ['FECHA', 'MOT DISPONIBLE (MIN)', 'MOTIVO PARO', 'MIN PARO'].forEach((h, i) => {
        const c = mv.getCell(r2, 16 + i);
        c.value = h;
        hdrStyle(c, LINE.xl[2]);
      });
      const r0 = ++r2;
      const list = S.ordenes.filter(x => x.maq === m.id);
      list.forEach((o, k) => {
        const r = C.ord[o.id];
        [
          k + 1,
          (TIPOS.find(t => t[0] === o.tipo) || [])[1],
          o.op || '',
          o.tipo === 'paro' ? 'PARO' : refXl(o.ref),
          r.desc,
          o.tipo === 'paro' ? null : +o.cajas,
          Math.round(r.units),
          Math.round(r.setupMin),
          Math.round(r.prodMin),
          +(r.prodMin / 60).toFixed(2),
          dt(r.start),
          dt(r.end),
          r.velNom,
          +r.velReal.toFixed(2)
        ].forEach((v, i) => {
          const c = mv.getCell(r0 + k, i + 1);
          c.value = v;
          c.border = border;
          c.font = {size: 9};
          if (i === 10 || i === 11) c.numFmt = 'dd/mm/yy hh:mm';
          if (i === 5 || i === 6) c.numFmt = '#,##0';
        });
      });
      for (let d = 0; d < N; d++) {
        const e = Motor.dayCfg(m.id, d);
        const vals = [
          dt(new Date(Motor.dayStart(d).getFullYear(), Motor.dayStart(d).getMonth(), Motor.dayStart(d).getDate())),
          Motor.capDay(m.id, d),
          e && e.paros ? e.paros.map(p => p.motivo).join(', ') : '',
          Motor.dayParos(m.id, d) || null
        ];
        vals.forEach((v, i) => {
          const c = mv.getCell(r0 + d, 16 + i);
          c.value = v;
          c.border = border;
          c.font = {size: 9, color: {argb: vals[3] ? 'FFC4312F' : 'FF16202C'}};
          if (i === 0) c.numFmt = 'ddd dd/mm';
        });
      }
      const end = r0 + Math.max(list.length, N);
      const tt = mv.getCell(r0 + list.length, 1);
      tt.value = 'TOTAL';
      tt.font = {bold: true};
      mv.getCell(r0 + list.length, 6).value = C.maq[m.id].cajas;
      mv.getCell(r0 + list.length, 6).font = {bold: true};
      mv.getCell(r0 + list.length, 7).value = Math.round(C.maq[m.id].planU.reduce((a, b) => a + b, 0));
      mv.getCell(r0 + list.length, 7).numFmt = '#,##0';
      r2 = end + 2;
    }
    // ── CUMPLIMIENTO ──
    const cu = wb.addWorksheet('CUMPLIMIENTO');
    cu.getColumn(1).width = 14;
    for (let i = 2; i <= 22; i++) cu.getColumn(i).width = 13;
    const ci = Cumplimiento.corteIdx();
    cu.getCell('A1').value = 'Cumplimiento · ' + Gantt.mesLabel();
    cu.getCell('A1').font = {bold: true, size: 13, color: {argb: 'FF9D174D'}};
    cu.getCell('A2').value = 'Fecha de corte: ' + (ci >= 0 ? Util.fd(Motor.dayStart(ci)) : '—');
    cu.getCell('A2').font = {italic: true, size: 9};
    let r3 = 4;
    const put = (r, c, v, fmt, bold) => {
      const cl = cu.getCell(r, c);
      cl.value = v;
      cl.border = border;
      cl.font = {size: 9, bold: !!bold};
      if (fmt) cl.numFmt = fmt;
      return cl;
    };
    ['Línea', 'Prog. mes TD', 'Real mes TD', 'Diferencia', '%CVP', 'Prog. día N-1', 'Real día N-1', '%CVP día'].forEach(
      (h, i) => hdrStyle(cu.getCell(r3, i + 1)) || (cu.getCell(r3, i + 1).value = h)
    );
    r3++;
    for (const m of S.maquinas) {
      const M = C.maq[m.id];
      const p = Cumplimiento.sumRange(M.planU, 0, ci),
        rr = Cumplimiento.sumRange(M.realU, 0, ci),
        pd = ci >= 0 ? M.planU[ci] : 0,
        rd = ci >= 0 ? M.realU[ci] : 0;
      put(r3, 1, m.nombre, null, true);
      put(r3, 2, Math.round(p), '#,##0');
      put(r3, 3, Math.round(rr), '#,##0');
      put(r3, 4, Math.round(rr - p), '#,##0');
      put(r3, 5, p ? rr / p : null, '0.0%');
      put(r3, 6, Math.round(pd), '#,##0');
      put(r3, 7, Math.round(rd), '#,##0');
      put(r3, 8, pd ? rd / pd : null, '0.0%');
      r3++;
    }
    r3 += 1;
    [
      'Recurso',
      '# Órdenes',
      'Cantidad In',
      'Cantidad Out',
      'Cantidad %',
      'Tiempo In',
      'Tiempo Out',
      'Tiempo %'
    ].forEach((h, i) => hdrStyle(cu.getCell(r3, i + 1)) || (cu.getCell(r3, i + 1).value = h));
    r3++;
    for (const m of S.maquinas) {
      const list = S.ordenes
        .filter(o => o.maq === m.id && o.tipo !== 'paro')
        .filter(o => UI.alcance === 'todas' || (C.ord[o.id].end && Motor.dayIndexOf(C.ord[o.id].end) <= ci));
      const ev = list.map(o => Cumplimiento.cumpAlCorte(o, C.ord[o.id], ci));
      const q = ev.reduce((a, x) => a + x.cq, 0),
        t = ev.reduce((a, x) => a + x.ct, 0); // N-1
      put(r3, 1, m.nombre, null, true);
      put(r3, 2, list.length);
      put(r3, 3, q);
      put(r3, 4, list.length - q);
      put(r3, 5, list.length ? q / list.length : null, '0.0%');
      put(r3, 6, t);
      put(r3, 7, list.length - t);
      put(r3, 8, list.length ? t / list.length : null, '0.0%');
      r3++;
    }
    r3 += 1;
    hdrStyle(cu.getCell(r3, 1));
    cu.getCell(r3, 1).value = 'Fecha';
    S.maquinas.forEach((m, k) =>
      ['Prog ' + m.id, 'Real ' + m.id, 'Cumple ' + m.id].forEach((h, i) => {
        const c = cu.getCell(r3, 2 + k * 3 + i);
        c.value = h;
        hdrStyle(c, m.color);
      })
    );
    r3++;
    for (let d = 0; d < N; d++) {
      put(
        r3,
        1,
        dt(new Date(Motor.dayStart(d).getFullYear(), Motor.dayStart(d).getMonth(), Motor.dayStart(d).getDate())),
        'ddd dd/mm'
      );
      S.maquinas.forEach((m, k) => {
        const p = C.maq[m.id].planU[d],
          rr = C.maq[m.id].realU[d];
        put(r3, 2 + k * 3, Math.round(p), '#,##0');
        put(r3, 3 + k * 3, Math.round(rr), '#,##0');
        put(r3, 4 + k * 3, p && rr ? (Math.abs(rr / p - 1) <= 0.1 ? 1 : 0) : null);
      });
      r3++;
    }
    // ── Detalle OP ──
    const dp = wb.addWorksheet('DETALLE OP');
    const dh = [
      'Máquina',
      '#',
      'OP',
      'Referencia',
      'Descripción',
      'Cajas prog',
      'Cajas prod',
      'Diferencia',
      'Inicio prog',
      'Fin prog',
      'Inicio real',
      'Fin real',
      'Cumpl. prod',
      'Cumpl. tiempo',
      'Estado',
      'Razón incumplimiento',
      'Tipo',
      'Nota'
    ];
    dh.forEach((h, i) => {
      const c = dp.getCell(1, i + 1);
      c.value = h;
      hdrStyle(c);
      dp.getColumn(i + 1).width = [10, 5, 12, 11, 40, 10, 10, 10, 15, 15, 15, 15, 10, 10, 12, 28, 18, 20][i];
    });
    let r4 = 2;
    for (const m of S.maquinas)
      for (const o of S.ordenes.filter(x => x.maq === m.id)) {
        const r = C.ord[o.id];
        [
          m.nombre,
          r.seq,
          o.op || '',
          o.ref,
          r.desc,
          +o.cajas || null,
          +r.prodC.toFixed(1),
          +r.dif.toFixed(1),
          dt(r.start),
          dt(r.end),
          dt(r.realStart),
          dt(r.realEnd),
          r.cumpProd,
          r.cumpTiempo,
          {prog: 'Programada', proc: 'En proceso', comp: 'Completada', paro: 'Paro'}[r.estado],
          o.razon,
          (TIPOS.find(t => t[0] === o.tipo) || [])[1],
          o.nota
        ].forEach((v, i) => {
          const c = dp.getCell(r4, i + 1);
          c.value = v;
          c.border = border;
          c.font = {size: 9};
          if (i >= 8 && i <= 11) c.numFmt = 'dd/mm/yy hh:mm';
        });
        r4++;
      }
    dp.autoFilter = {from: 'A1', to: {row: 1, column: dh.length}};
    // ── Variaciones ──
    const va = wb.addWorksheet('Variaciones');
    const vh = [
      'No.',
      'Fecha',
      'Máquina',
      'Referencia',
      'Descripción',
      'Cant inicial CJ',
      'Ajuste solicitado SNP',
      'Ajuste realizado planta',
      'Cantidad final CJ',
      'Mes solicita',
      'Mes impacto',
      'Solicita',
      'Causa',
      'Aceptada',
      'Variación total (und)',
      'Variación aceptada (und)'
    ];
    vh.forEach((h, i) => {
      const c = va.getCell(1, i + 1);
      c.value = h;
      hdrStyle(c);
      va.getColumn(i + 1).width = [5, 11, 9, 11, 38, 11, 12, 12, 12, 11, 11, 9, 40, 9, 14, 14][i];
    });
    S.variaciones.forEach((v, k) => {
      const c = Motor.findCat(v.maq, v.ref);
      const fin = (+v.ini || 0) + (v.real === '' || v.real == null ? 0 : +v.real);
      [
        k + 1,
        v.fecha ? dt(Util.parseLocal(v.fecha)) : null,
        v.maq,
        v.ref,
        c ? c.desc : v.desc,
        +v.ini || 0,
        +v.sol || 0,
        v.real === '' ? null : +v.real,
        fin,
        v.mesSol,
        v.mesImp,
        v.solicita,
        v.causa,
        v.aceptada,
        c ? Math.abs(+v.sol || 0) * c.conteo : null,
        c && v.real !== '' ? Math.abs(+v.real || 0) * c.conteo : null
      ].forEach((x, i) => {
        const cl = va.getCell(k + 2, i + 1);
        cl.value = x;
        cl.border = border;
        cl.font = {size: 9};
        if (i === 1) cl.numFmt = 'dd/mm/yyyy';
        if (i >= 14) cl.numFmt = '#,##0';
      });
    });
    // ── DATOS ──
    const da = wb.addWorksheet('DATOS');
    [
      'MÁQUINA',
      'REFERENCIA',
      'DESCRIPCIÓN',
      '%ME',
      'VELOCIDAD NOMINAL',
      'VEL. REAL',
      'CONTEO POR CAJA',
      'FAMILIA'
    ].forEach((h, i) => {
      const c = da.getCell(1, i + 1);
      c.value = h;
      hdrStyle(c);
      da.getColumn(i + 1).width = [10, 12, 44, 8, 12, 10, 12, 16][i];
    });
    const DXA = S.datosCols || [];
    DXA.forEach((h, j) => {
      const c = da.getCell(1, 9 + j);
      c.value = h.toUpperCase();
      hdrStyle(c);
      da.getColumn(9 + j).width = Math.min(40, Math.max(10, h.length + 4));
    });
    S.catalogo.forEach((c, k) =>
      [c.maq, refXl(c.ref), c.desc, c.me, c.velNom, +(c.velNom * c.me).toFixed(2), c.conteo, c.familia || '']
        .concat(DXA.map(l => (c.x && c.x[l] != null ? c.x[l] : null)))
        .forEach((v, i) => {
          const cl = da.getCell(k + 2, i + 1);
          cl.value = v;
          cl.border = border;
          cl.font = {size: 9};
          if (i === 3) cl.numFmt = '0.0%';
        })
    );
    // ── MATRIZ ──
    const mx = wb.addWorksheet('MATRIZ DE CAMBIOS');
    let r5 = 1;
    for (const m of S.maquinas) {
      const refs = [...new Set(S.catalogo.filter(c => c.maq === m.id).map(c => c.ref))];
      if (!refs.length) continue;
      const t = mx.getCell(r5, 1);
      t.value = m.nombre + ' (horas)';
      hdrStyle(t, m.color);
      refs.forEach((rf, j) => {
        const c = mx.getCell(r5, 2 + j);
        c.value = rf;
        hdrStyle(c, LINE.xl[2]);
        mx.getColumn(2 + j).width = 10;
      });
      refs.forEach((a, i) => {
        const c = mx.getCell(r5 + 1 + i, 1);
        c.value = a;
        hdrStyle(c, LINE.xl[2]);
        refs.forEach((b, j) => {
          const cl = mx.getCell(r5 + 1 + i, 2 + j);
          cl.border = border;
          cl.value = a === b ? m.mismaRef / 60 : ((S.matriz[m.id] || {})[a + '>' + b] ?? m.cambioDef) / 60;
          cl.numFmt = '0.00';
          if (a === b) cl.fill = fill('#F1F3F6');
        });
      });
      r5 += refs.length + 3;
    }
    mx.getColumn(1).width = 18;
    // ── ZP11N ──
    if (Object.keys(S.zp).length) {
      const z = wb.addWorksheet('ZP11N (cargada)');
      ['OP', 'Material', 'Fecha día productivo', 'Cajas'].forEach((h, i) => {
        const c = z.getCell(1, i + 1);
        c.value = h;
        hdrStyle(c);
        z.getColumn(i + 1).width = 18;
      });
      let rz = 2;
      for (const [op, x] of Object.entries(S.zp))
        for (const [k, v] of Object.entries(x.days).sort()) {
          [op, x.ref, dt(Util.parseLocal(k)), +v.toFixed(2)].forEach((val, i) => {
            const c = z.getCell(rz, i + 1);
            c.value = val;
            c.border = border;
            if (i === 2) c.numFmt = 'dd/mm/yyyy';
          });
          rz++;
        }
    }
    const buf = await wb.xlsx.writeBuffer();
    Util.download(
      new Blob([buf], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),
      Archivo.fileName() + '.xlsx'
    );
    Util.toast('Excel exportado: ' + Archivo.fileName() + '.xlsx');
  }

  /**
   * Excel base del mes (ArrayBuffer): el incluido en el programa ("seed") o el que se importó y quedó guardado
   * en el navegador.
   */
  /**
   * FÓRMULAS DE FECHA INICIAL Y FINAL DE MOVIMIENTOS ligadas a SECUENCIA (las mismas de
   * herramientas/fechas_movimientos.py, que dan las mismas fechas que la app):
   *   - FINAL = INICIAL + minutos de producción de la fila resumen de SECUENCIA (+5), contados sobre el MOT de cada
   *     día (SECUENCIA B = fechas, D = MOTD), con días de 06:00 a 06:00;
   *   - INICIAL = FINAL anterior + cambio (familia / referencia, celdas $C$ de MOVIMIENTOS) en minutos de MOT;
   *   - la primera orden de la máquina arranca el primer día del mes a las 00:00 (primera fecha de SECUENCIA).
   */
  static fxFechas({cNum, cRef, cTipo, cIni, cFin, S, rf, rm, cc, d0}) {
    const L = n => '_xlpm.' + n;
    const [f_, m_, d_, e_, s_, p_, t_, x_, cb_, k_] = ['f', 'm', 'd', 'e', 's', 'p', 't', 'x', 'cb', 'k'].map(L);
    const acum = fe =>
      `SUMIFS(${m_},${f_},"<"&${d_})+IFERROR(MIN((${fe}-${d_}-0.25)*1440,INDEX(${m_},MATCH(${d_},${f_},0))),` +
      `IF(INDEX(${m_},1)>1,(${fe}-${d_}-0.25)*1440-1440,0))`;
    const aFecha = (v, inicio) =>
      `${cb_},SUMIFS(${m_},${f_},"<="&${f_}),${k_},_xlfn.XMATCH(${v}${inicio ? '+0.000001' : '-0.000001'},${cb_},1),` +
      `IF(${v}<${inicio ? '0' : '=0'},INDEX(${f_},1)+0.25+${v}/1440,` +
      `INDEX(${f_},${k_})+0.25+(${v}-(INDEX(${cb_},${k_})-INDEX(${m_},${k_})))/1440)`;
    return {
      fin: r =>
        `IF($${cRef}${r}="","",_xlfn.LET(${s_},${cIni}${r},${p_},INDEX(SECUENCIA!$${S}:$${S},1,MATCH(MOVIMIENTOS!$${cNum}${r},SECUENCIA!$${S}:$${S},0)+5),` +
        `${f_},${rf},${m_},${rm},${d_},INT(${s_}-0.25),${t_},${acum(s_)}+${p_},${aFecha(t_, false)}))`,
      ini: r =>
        `IF($${cRef}${r}="","",_xlfn.LET(${e_},${cFin}${r - 1},${f_},${rf},${m_},${rm},${d_},INT(${e_}-0.25),` +
        `${x_},${acum(e_)}+IF(${cTipo}${r}="FAMILIA",${cc[0]},IF(${cTipo}${r}="REFERENCIA",${cc[1]},0)),${aFecha(x_, true)}))`,
      primera: r => `IF($${cRef}${r}="","",SECUENCIA!$B$${d0})`
    };
  }

  static async getTemplate() {
    const b = S.excelBase || {id: 'seed'};
    if (b.id === 'seed') return SEED_XLSM.length > 1000 ? Archivo.b64ToAb(SEED_XLSM) : null;
    const t = await IDB.get('tpl:' + b.id);
    return t ? t.buf : null;
  }

  /** Número de columna (desde 0) → letras de Excel: 0 → "A", 26 → "AA". */
  static colName(n) {
    let s = '';
    n++;
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  /** Letras de Excel → número de columna (desde 0): "A" → 0, "AA" → 26. */
  static colIdx(s) {
    let n = 0;
    for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
  }

  /** Escapa texto para escribirlo dentro del XML del Excel. */
  static xmlEsc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Fecha local → número de serie de Excel (días desde el 30/12/1899, con la hora como fracción). */
  static toSerial(d) {
    return (
      (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) -
        Date.UTC(1899, 11, 30)) /
      864e5
    );
  }

  /**
   * Valor para escribir en Excel: solo los números ENTEROS van como número; todo lo demás como texto. Así
   * "204699.1" no se convierte en 204699,1 y "0012" conserva su forma.
   */
  static numOrStr(v) {
    const t = String(v ?? '').trim();
    return /^\d+$/.test(t) ? +t : t;
  }

  // mismo criterio para las referencias (204699.1 se conserva como texto)

  /**
   * XML de una celda: vacía, número (15 cifras significativas), fórmula ({f: "SUMA(...)"}) o texto en línea.
   */
  static cellXml(ref, s, v) {
    const sa = s ? ` s="${s}"` : '';
    if (v == null || v === '') return `<c r="${ref}"${sa}/>`;
    if (typeof v === 'number')
      return isFinite(v) ? `<c r="${ref}"${sa}><v>${+v.toPrecision(15)}</v></c>` : `<c r="${ref}"${sa}/>`;
    if (typeof v === 'object' && v.f) {
      // fórmula con su valor guardado (así la app y las vistas previas lo leen sin recalcular el libro). arr: fórmula
      // matricial de una celda, para que Excel evalúe los rangos completos (sin la intersección implícita "@", que
      // en las fórmulas LET de fechas daba #N/D)
      const fo = v.arr ? `<f t="array" ref="${ref}">` : '<f>';
      if (typeof v.v === 'number' && isFinite(v.v))
        return `<c r="${ref}"${sa}>${fo}${ExportarExcel.xmlEsc(v.f)}</f><v>${+v.v.toPrecision(15)}</v></c>`;
      if (typeof v.v === 'string' && v.v !== '')
        return `<c r="${ref}"${sa} t="str">${fo}${ExportarExcel.xmlEsc(v.f)}</f><v>${ExportarExcel.xmlEsc(v.v)}</v></c>`;
      return `<c r="${ref}"${sa}>${fo}${ExportarExcel.xmlEsc(v.f)}</f></c>`;
    }
    if (typeof v === 'object') return `<c r="${ref}"${sa}/>`;
    return `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${ExportarExcel.xmlEsc(v)}</t></is></c>`;
  }

  /**
   * Escribe celdas directamente en el XML de una hoja, sin abrir el libro con una librería (así se conservan
   * formatos, fórmulas, macros y tablas dinámicas):
   *   - agrupa los cambios por fila;
   *   - recorre solo hasta la última fila con cambios (hojas como BD pueden tener un millón de filas);
   *   - reemplaza o inserta cada celda en su posición de columna, conservando su estilo;
   *   - quita el atributo "spans" de las filas tocadas.
   * @param patches Map "A1" → valor
   */
  static patchSheetXml(xml, patches) {
    if (!patches.size) return xml;
    const byRow = new Map();
    for (const [ref, v] of patches) {
      const m = /^([A-Z]+)(\d+)$/.exec(ref);
      const r = +m[2];
      if (!byRow.has(r)) byRow.set(r, []);
      byRow.get(r).push({ref, ci: ExportarExcel.colIdx(m[1]), v});
    }
    const removedSi = new Set();
    let sdStart = xml.indexOf('<sheetData');
    const openEnd = xml.indexOf('>', sdStart) + 1;
    if (xml[openEnd - 2] === '/') xml = xml.slice(0, openEnd - 2) + '></sheetData>' + xml.slice(openEnd);
    const bStart = xml.indexOf('>', sdStart) + 1,
      sdEnd = xml.indexOf('</sheetData>');
    // solo se procesa hasta la última fila con cambios (hojas como BD pueden tener un millón de filas)
    const maxRow = Math.max(...byRow.keys());
    let cut = -1;
    for (let k = maxRow + 1; k < maxRow + 60 && cut < 0; k++) {
      const i = xml.indexOf(`<row r="${k}"`, bStart);
      if (i >= 0 && i < sdEnd) cut = i;
    }
    const bodyEnd = cut >= 0 ? cut : sdEnd;
    const body = xml.slice(bStart, bodyEnd);
    const patchRow = (rowXml, list) => {
      let open, inner;
      if (/\/>$/.test(rowXml) && !/<\/row>$/.test(rowXml)) {
        open = rowXml.slice(0, -2) + '>';
        inner = '';
      } else {
        const i = rowXml.indexOf('>') + 1;
        open = rowXml.slice(0, i);
        inner = rowXml.slice(i, -6);
      }
      open = open.replace(/\sspans="[^"]*"/, '');
      const cells = [];
      const cre = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
      let m;
      while ((m = cre.exec(inner))) {
        const rr = /\br="([A-Z]+)\d+"/.exec(m[0]);
        cells.push({ci: ExportarExcel.colIdx(rr[1]), xml: m[0]});
      }
      for (const p of list) {
        const ex = cells.find(c => c.ci === p.ci);
        let st = '';
        if (ex) {
          const sm = /^<c\b[^>]*\bs="(\d+)"/.exec(ex.xml);
          st = sm ? sm[1] : '';
          const fm = /<f\b([^>]*)>/.exec(ex.xml) || /<f\b([^>]*)\/>/.exec(ex.xml);
          if (fm && /t="shared"/.test(fm[1]) && /\bref="/.test(fm[1])) {
            if (p.v && typeof p.v === 'object' && p.v.soloSiNoComparte) continue; // no se rompe una fórmula compartida
            const si = /\bsi="(\d+)"/.exec(fm[1]);
            if (si) removedSi.add(si[1]);
          }
          ex.xml = ExportarExcel.cellXml(p.ref, st, p.v);
        } else cells.push({ci: p.ci, xml: ExportarExcel.cellXml(p.ref, '', p.v)});
      }
      cells.sort((a, b) => a.ci - b.ci);
      return open + cells.map(c => c.xml).join('') + '</row>';
    };
    const rowRe = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
    const pending = [...byRow.keys()].sort((a, b) => a - b);
    let pi = 0;
    const out = [];
    let last = 0,
      m;
    while ((m = rowRe.exec(body))) {
      const rnum = +/\br="(\d+)"/.exec(m[0])[1];
      while (pi < pending.length && pending[pi] < rnum) {
        out.push(body.slice(last, m.index));
        last = m.index;
        out.push(patchRow(`<row r="${pending[pi]}"/>`, byRow.get(pending[pi])));
        pi++;
      }
      if (pi < pending.length && pending[pi] === rnum) {
        out.push(body.slice(last, m.index));
        out.push(patchRow(m[0], byRow.get(rnum)));
        last = m.index + m[0].length;
        pi++;
      }
    }
    out.push(body.slice(last));
    for (; pi < pending.length; pi++) out.push(patchRow(`<row r="${pending[pi]}"/>`, byRow.get(pending[pi])));
    let res = xml.slice(0, bStart) + out.join('') + xml.slice(bodyEnd);
    for (const si of removedSi)
      res = res
        .replace(new RegExp(`<f\\b[^>]*\\bt="shared"[^>]*\\bsi="${si}"[^>]*/>`, 'g'), '')
        .replace(new RegExp(`<f\\b[^>]*\\bsi="${si}"[^>]*\\bt="shared"[^>]*/>`, 'g'), '');
    return res;
  }

  /**
   * Estilos del libro (xl/styles.xml) para crear variantes de un estilo de celda. sinRelleno(s) devuelve el
   * índice de un estilo igual a s pero sin color de fondo (lo crea una sola vez); xml() da el styles.xml final.
   */
  static estilosXml(xml) {
    const m = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
    if (!m) return {sinRelleno: s => s, xml: () => xml};
    const xfs = m[1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || [];
    const nuevos = [],
      cache = {};
    return {
      sinRelleno(s) {
        const i = +s;
        if (!xfs[i] || !/\bfillId="(?!0")\d+"/.test(xfs[i])) return s; // ya no tiene relleno
        if (cache[i] == null) {
          nuevos.push(xfs[i].replace(/\bfillId="\d+"/, 'fillId="0"').replace(/\sapplyFill="[^"]*"/, ''));
          cache[i] = xfs.length + nuevos.length - 1;
        }
        return String(cache[i]);
      },
      xml() {
        if (!nuevos.length) return xml;
        const tot = xfs.length + nuevos.length;
        return xml.replace(
          /(<cellXfs\b[^>]*>)([\s\S]*?)(<\/cellXfs>)/,
          (a, o, body, c) => o.replace(/\scount="\d+"/, ` count="${tot}"`) + body + nuevos.join('') + c
        );
      }
    };
  }

  /**
   * Ajusta filas completas en el XML de una hoja (después de patchSheetXml):
   *   - ocultar: Map fila → true/false (atributo hidden de la fila);
   *   - copiar:  [{src, dst, sinRelleno}] copia el estilo de cada celda de la fila src a la fila dst (crea las que
   *              falten); con sinRelleno usa la variante del estilo sin color de fondo (estilos = estilosXml);
   *   - vaciar:  [{row, cols}] deja vacías esas celdas conservando su estilo (si una celda es la principal de una
   *              fórmula compartida, se deja igual para no romper las demás).
   * Las filas se numeran como en Excel (base 1); las columnas, desde 0.
   */
  static ajustarFilasXml(xml, {ocultar = new Map(), copiar = [], vaciar = []}, estilos = null) {
    const rowRe = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
    const filas = new Map(); // número → {i, xml}
    const quiero = new Set([...ocultar.keys(), ...copiar.flatMap(x => [x.src, x.dst]), ...vaciar.map(x => x.row)]);
    if (!quiero.size) return xml;
    let m;
    while ((m = rowRe.exec(xml))) {
      const n = +/\br="(\d+)"/.exec(m[0])[1];
      if (quiero.has(n)) filas.set(n, {i: m.index, len: m[0].length, xml: m[0]});
    }
    const celdas = rx => {
      const out = [];
      const cre = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
      let c;
      while ((c = cre.exec(rx))) out.push({ci: ExportarExcel.colIdx(/\br="([A-Z]+)\d+"/.exec(c[0])[1]), xml: c[0]});
      return out;
    };
    const estilo = cx => (/^<c\b[^>]*\bs="(\d+)"/.exec(cx) || [])[1] || '';
    const conEstilo = (cx, s) =>
      /^<c\b[^>]*\bs="\d+"/.test(cx)
        ? cx.replace(/^(<c\b[^>]*?)\bs="\d+"/, `$1s="${s}"`)
        : cx.replace(/^<c\b/, `<c s="${s}"`);
    const armar = (rx, cells) => {
      const open =
        rx.endsWith('/>') && !rx.endsWith('</row>') ? rx.slice(0, -2) + '>' : rx.slice(0, rx.indexOf('>') + 1);
      cells.sort((a, b) => a.ci - b.ci);
      return open.replace(/\sspans="[^"]*"/, '') + cells.map(c => c.xml).join('') + '</row>';
    };
    const nuevo = new Map([...filas].map(([n, f]) => [n, f.xml]));
    const fuente = new Map(copiar.map(x => [x.src, filas.get(x.src) ? celdas(filas.get(x.src).xml) : []]));
    for (const {src, dst, sinRelleno} of copiar) {
      if (!nuevo.has(dst)) continue;
      const cells = celdas(nuevo.get(dst));
      for (const s of fuente.get(src) || []) {
        let st = estilo(s.xml);
        if (st && sinRelleno && estilos) st = estilos.sinRelleno(st);
        if (!st) continue;
        const ex = cells.find(c => c.ci === s.ci);
        if (ex) ex.xml = conEstilo(ex.xml, st);
        else cells.push({ci: s.ci, xml: `<c r="${ExportarExcel.colName(s.ci)}${dst}" s="${st}"/>`});
      }
      nuevo.set(dst, armar(nuevo.get(dst), cells));
    }
    for (const {row, cols} of vaciar) {
      if (!nuevo.has(row)) continue;
      const cells = celdas(nuevo.get(row));
      for (const c of cells)
        if (
          cols.includes(c.ci) &&
          !/<f\b[^>]*t="shared"[^>]*\bref="/.test(c.xml) &&
          !/<f\b[^>]*\bref="[^"]*"[^>]*t="shared"/.test(c.xml)
        ) {
          const st = estilo(c.xml);
          c.xml = `<c r="${ExportarExcel.colName(c.ci)}${row}"${st ? ` s="${st}"` : ''}/>`;
        }
      nuevo.set(row, armar(nuevo.get(row), cells));
    }
    for (const [n, h] of ocultar) {
      if (!nuevo.has(n)) continue;
      nuevo.set(
        n,
        nuevo
          .get(n)
          .replace(/^<row\b[^>]*?(?=\/?>)/, op => op.replace(/\shidden="[^"]*"/, '') + (h ? ' hidden="1"' : ''))
      );
    }
    // se reescriben de atrás hacia adelante para no mover las posiciones
    for (const [n, f] of [...filas].sort((a, b) => b[1].i - a[1].i))
      xml = xml.slice(0, f.i) + nuevo.get(n) + xml.slice(f.i + f.len);
    return xml;
  }

  /**
   * Ubica en el Excel base dónde está cada bloque (filas de cada máquina en MOVIMIENTOS y GANTT, columnas de
   * fechas, tabla de OP…) para saber en qué celdas escribir.
   */
  static tplLayout(wb) {
    const sh = n => {
      const k = wb.SheetNames.find(x => x.trim().toUpperCase() === n.toUpperCase());
      return k ? wb.Sheets[k] : null;
    };
    const val = (ws, r, c) => {
      const x = ws[XLSX.utils.encode_cell({r, c})];
      return x ? x.v : null;
    };
    const str = v => (v == null ? '' : String(v).trim());
    const mId = nm => {
      nm = str(nm).toUpperCase();
      const m = /KOALA\s*(\d+)/.exec(nm);
      return m ? 'K' + m[1] : nm;
    };
    const L = {mov: {}, gantt: {}, sem: [], fin: null};
    const MV = sh('MOVIMIENTOS'),
      G = sh('GANTT'),
      P = sh('Presupuesto O.P'),
      V = sh('Variaciones'),
      D = sh('DATOS');
    if (!MV || !G) throw new Error('el Excel base no tiene las hojas MOVIMIENTOS y GANTT');
    const RM = XLSX.utils.decode_range(MV['!ref']);
    for (let r = 0; r <= RM.e.r; r++) {
      const e = str(val(MV, r, 4)).toUpperCase(),
        f = str(val(MV, r, 5)).toUpperCase();
      const lb = str(val(MV, r, 1)).toUpperCase();
      if (L.fin == null) {
        if (/^INICIO SEMANA \d/.test(lb)) L.sem.push(r);
        else if (lb === 'FIN MES') L.fin = r;
      }
      if (f !== 'REFERENCIA' || !e || L.mov[e]) continue;
      const rows = [];
      let rr = r + 1;
      for (; rr <= RM.e.r && str(val(MV, rr, 4)).toUpperCase() !== 'TOTAL'; rr++) rows.push(rr);
      const cal = [];
      for (let k = r; k <= rr; k++) {
        const dv = val(MV, k, 18);
        if (typeof dv === 'number' && dv > 40000) cal.push({row: k, date: Util.serialToDate(dv)});
      }
      L.mov[e] = {rows, cal};
    }
    const RG = XLSX.utils.decode_range(G['!ref']);
    for (let r = 0; r <= RG.e.r; r++) {
      const id = mId(val(G, r, 1));
      if (!/^K\d+$/.test(id) || L.gantt[id] || str(val(G, r + 1, 1)).toUpperCase() !== 'OP') continue;
      let dayCol = -1,
        nd = 0;
      for (let c = 0; c <= RG.e.c; c++) {
        const v = val(G, r + 1, c);
        if (typeof v === 'number' && v > 40000) {
          if (dayCol < 0) dayCol = c;
          nd++;
        }
      }
      let tot = r + 2;
      while (tot <= RG.e.r && str(val(G, tot, 1)).toUpperCase() !== 'TOTAL') tot++;
      L.gantt[id] = {
        first: r + 2,
        n: Math.floor((tot - (r + 2)) / 2),
        dayCol,
        day0: dayCol >= 0 ? Util.serialToDate(val(G, r + 1, dayCol)) : null,
        nd
      };
    }
    if (P) {
      const R = XLSX.utils.decode_range(P['!ref']);
      let used = 0,
        fr = 0;
      for (let r = 1; r <= R.e.r; r++) {
        if (val(P, r, 0) != null && val(P, r, 0) !== '') used = r;
        if (P[XLSX.utils.encode_cell({r, c: 5})]) fr = r;
      }
      L.pres = {used, fr};
    }
    if (V) {
      const R = XLSX.utils.decode_range(V['!ref']);
      let used = 0;
      for (let r = 1; r <= R.e.r; r++) if (val(V, r, 3) != null && val(V, r, 3) !== '') used = r;
      // columnas de comentarios de planta y planner (si no existen, van después de la última columna con título)
      const tit = c => Util.normName(str(val(V, 0, c))).replace(/[^A-Z]/g, '');
      let cPlanta = -1,
        cPlanner = -1,
        ult = 0;
      for (let c = 0; c <= R.e.c; c++) {
        if (tit(c)) ult = c;
        if (tit(c).startsWith('COMENTARIOSPLANTA')) cPlanta = c;
        if (tit(c).startsWith('COMENTARIOSPLANNER')) cPlanner = c;
      }
      const hayCom = cPlanta >= 0 && cPlanner >= 0;
      if (!hayCom) {
        cPlanta = ult + 1;
        cPlanner = ult + 2;
      }
      L.var = {used, cPlanta, cPlanner, hayCom};
    }
    if (D) {
      const R = XLSX.utils.decode_range(D['!ref']);
      let hr = -1,
        hc = -1;
      for (let r = 0; r <= Math.min(R.e.r, 10) && hr < 0; r++)
        for (let c = 0; c <= R.e.c; c++)
          if (str(val(D, r, c)).toUpperCase() === 'REFERENCIA') {
            hr = r;
            hc = c;
            break;
          }
      const rows = {};
      let last = hr;
      if (hr >= 0)
        for (let r = hr + 1; r <= R.e.r; r++) {
          const ref = str(val(D, r, hc));
          if (!ref) continue;
          last = r;
          rows[mId(val(D, r, hc + 2)) + '|' + ref] = {
            r,
            me: val(D, r, hc + 3),
            vel: val(D, r, hc + 4),
            cnt: val(D, r, hc + 5)
          };
        }
      const xc = {};
      if (hr >= 0)
        for (let c = hc + 6; c <= R.e.c; c++) {
          const h = Util.normName(str(val(D, hr, c)));
          const lbl = (S.datosCols || []).find(l => Util.normName(l) === h);
          if (lbl && !(lbl in xc)) xc[lbl] = c;
        }
      L.datos = {hc, rows, last, xc};
    }
    return L;
  }

  /** Índice de día del programa para una fecha (por día calendario, sin hora). */
  static dayIdxOfDate(date) {
    const b = Motor.startDate();
    return Math.round(
      (new Date(date.getFullYear(), date.getMonth(), date.getDate()) -
        new Date(b.getFullYear(), b.getMonth(), b.getDate())) /
        864e5
    );
  }

  /** Pide al usuario el Excel original del mes (si no está guardado en el navegador). */
  static async pickTemplate() {
    return new Promise(res => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.xlsm,.xlsx';
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return res(null);
        const buf = await f.arrayBuffer();
        const id = Util.uid('t');
        await IDB.set('tpl:' + id, {nombre: f.name, buf});
        S.excelBase = {id, nombre: f.name};
        Estado.persist();
        Estado.addLog('Descargas', `Excel base para la descarga: ${f.name}`);
        res(buf);
      };
      inp.click();
    });
  }

  /** Ventana que avisa que falta el Excel original y permite elegirlo o descargar el resumen. */
  static noTemplateModal() {
    Interfaz.modal({
      title: 'Falta el Excel original',
      ok: 'Seleccionar el Excel original…',
      body: `Para descargar ${Util.esc(Estado.mesNombre(S.mes))} con el formato, las fórmulas y la hoja SECUENCIA del programa se necesita el archivo Excel original (.xlsm) del mes. Se selecciona una sola vez y queda guardado en este navegador.<br><br><span class="muted">El programa de la app no cambia: el archivo solo se usa como base para la descarga.</span>`,
      extra: `<button class="btn" data-x id="bResumen">Descargar resumen</button>`,
      onOpen: ov => {
        Util.$('#bResumen', ov).onclick = () => ExportarExcel.exportExcel();
      },
      onOk: () => {
        ExportarExcel.pickTemplate().then(b => {
          if (b) ExportarExcel.exportOriginal();
        });
      }
    });
  }

  /**
   * Descarga el Excel ORIGINAL de Absorbentes o Wipes con los cambios de la app. Prepara las celdas a escribir
   * por hoja:
   *   MOVIMIENTOS  secuencia (referencia y cajas) y MOT por día;
   *   tapas        inventario inicial, llegadas y referencias con tapa;
   *   GANTT        OP y razones de incumplimiento;
   *   ZP11N        producción real por OP y día (cargas + lo digitado);
   *   DATOS        %ME, velocidad, conteo y referencias nuevas;
   *   Variaciones  las registradas en la app;  BD (MB51).
   * Luego llama a exportFinish para escribirlas.
   */
  static async exportOriginalGen(buf) {
    Util.toast('Generando Excel… (puede tardar unos segundos)', 4000);
    C = Motor.compute();
    const rd = XLSX.read(buf, {
      type: 'array',
      sheets: [
        'MOVIMIENTOS',
        'GANTT',
        'DATOS',
        'ZP11N',
        'variaciones',
        'Variaciones',
        'OPS SAP',
        'Presupuesto de O.P',
        'BD',
        'BD MB51',
        'Hoja1',
        'SECUENCIA'
      ],
      sheetRows: 60000,
      cellFormula: true,
      cellHTML: false,
      cellText: false
    });
    const sh = n => {
      const k = rd.SheetNames.find(x => x.trim().toUpperCase() === n.toUpperCase());
      return k ? rd.Sheets[k] : null;
    };
    const shName = (...l) => {
      for (const n of l) {
        const k = rd.SheetNames.find(x => x.trim().toUpperCase() === n.toUpperCase());
        if (k) return k;
      }
      return null;
    };
    const cv = (ws, r, c) => {
      const x = ws && ws[XLSX.utils.encode_cell({r, c})];
      return x ? x.v : null;
    };
    const cf = (ws, r, c) => {
      const x = ws && ws[XLSX.utils.encode_cell({r, c})];
      return x && x.f ? x.f : null;
    };
    const rng = ws => XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
    const nn = v => Util.normName(v == null ? '' : String(v)).replace(/[^A-Z0-9]/g, '');
    const idOf = v => {
      const k = nn(v);
      if (!k) return null;
      for (const m of S.maquinas) {
        if (nn(m.id) === k || nn(m.nombre) === k) return m.id;
        const L = (LINE.machines || []).find(x => x.id === m.id);
        if (L && (L.alias || []).some(a => nn(a) === k)) return m.id;
      }
      return null;
    };
    const P = {};
    const put = (sheet, c, r, v) => {
      if (!sheet || c == null || c < 0 || r == null || r < 0) return;
      (P[sheet] = P[sheet] || new Map()).set(ExportarExcel.colName(c) + (r + 1), v);
    };
    const warns = [];
    const secBloques = []; // bloques de SECUENCIA para el paro negativo
    // bloques de SECUENCIA por máquina: fila resumen S (B = "=B<rótulo>") y filas de días d0..d1 (base 1)
    const SECn = sh('SECUENCIA'),
      secDe = {};
    if (SECn) {
      const RS = rng(SECn);
      for (let r = 1; r <= RS.e.r; r++) {
        if (nn(cv(SECn, r, 1)) !== 'DIAMES') continue;
        const mid = idOf(cv(SECn, r - 1, 1));
        if (!mid) continue; // si una máquina tiene dos bloques (uno recién creado al final), vale el último
        for (let k = r + 1; k <= Math.min(RS.e.r, r + 140); k++)
          if (String(cf(SECn, k, 1) || '').replace(/^[=+]+/, '').toUpperCase() === 'B' + r) {
            secDe[mid] = {S: k + 1, d0: r + 2, d1: k - 1};
            break;
          }
      }
    }
    // ── MOVIMIENTOS: secuencia (ref y cajas) y MOT por día ──
    const MVn = shName('MOVIMIENTOS'),
      MV = sh('MOVIMIENTOS');
    const RM = rng(MV);
    const done = {},
      skipOf = {};
    for (let r = 0; r <= RM.e.r; r++) {
      let cRef = -1;
      for (let c = 0; c <= Math.min(RM.e.c, 30); c++)
        if (nn(cv(MV, r, c)) === 'REFERENCIA') {
          cRef = c;
          break;
        }
      if (cRef < 1) continue;
      const mid = idOf(cv(MV, r, cRef - 1));
      if (!mid || done[mid]) continue;
      done[mid] = 1;
      let cCj = -1;
      for (let c = cRef; c <= cRef + 4; c++)
        if (/^CAJASPROG/.test(nn(cv(MV, r, c)))) {
          cCj = c;
          break;
        }
      if (cCj < 0) cCj = cRef + 1;
      const rows = [];
      for (let k = r + 1; k <= RM.e.r && k < r + 400; k++) {
        const s0 = cv(MV, k, cRef - 1);
        if (typeof s0 === 'number') rows.push(k);
        else if (/BALANCEO/.test(nn(s0)) || nn(s0) === 'TOTAL' || (typeof s0 === 'string' && idOf(s0))) break;
      }
      const list = S.ordenes.filter(o => o.maq === mid);
      // el Excel arranca cada máquina con un paro de arranque (99999 con ~0 cajas) que la app no muestra: se conserva tal cual
      let skip = 0;
      while (
        skip < rows.length &&
        String(cv(MV, rows[skip], cRef)) === '99999' &&
        (+cv(MV, rows[skip], cCj) || 0) < 0.01 &&
        !(list[skip] && list[skip].tipo === 'paro')
      )
        skip++;
      if (list.length + skip > rows.length)
        warns.push(
          `${Motor.maqById(mid).nombre}: ${list.length} órdenes y el Excel tiene ${rows.length - skip} filas en MOVIMIENTOS`
        );
      skipOf[mid] = skip;
      // fila resumen del bloque en SECUENCIA (de la fórmula de FECHA INICIAL), para el paro negativo (paroNegSecuencia)
      let filaSec = null;
      for (let c = cRef; c <= Math.min(RM.e.c, cRef + 20) && filaSec == null; c++)
        if (/^FECHAINI/.test(nn(cv(MV, r, c)))) {
          const fm = /SECUENCIA!\$?(\d+):/i.exec(cf(MV, rows[0], c) || '');
          if (fm) filaSec = +fm[1] - 1;
        }
      if (filaSec != null)
        secBloques.push({
          fila: filaSec,
          ordenes: rows.map((rr, k) => ({
            sec: cv(MV, rr, cRef - 1),
            o: k < skip ? {tipo: 'arranque'} : list[k - skip]
          }))
        });
      // Wipes calcula la FECHA FINAL con su propia fórmula (LET) desde el inicio y no desde SECUENCIA: en el paro
      // negativo se escribe fin = inicio + |paro|
      let cIniM = -1,
        cFinM = -1;
      for (let c = cRef; c <= Math.min(RM.e.c, cRef + 20); c++) {
        const h = nn(cv(MV, r, c));
        if (cIniM < 0 && /^FECHAINI/.test(h)) cIniM = c;
        if (cFinM < 0 && /^FECHAFIN/.test(h)) cFinM = c;
      }
      let cTpoM = -1;
      for (let c = cRef; c <= Math.min(RM.e.c, cRef + 20); c++) if (cTpoM < 0 && /^TIEMPOPRODUC/.test(nn(cv(MV, r, c)))) cTpoM = c;
      let cTipoM = -1;
      for (let c = cRef; c <= Math.min(RM.e.c, cRef + 20); c++) if (cTipoM < 0 && /^TIPOCAMBIO/.test(nn(cv(MV, r, c)))) cTipoM = c;
      // FECHA INICIAL y FINAL quedan con las fórmulas ligadas a SECUENCIA (MOT del día y minutos de producción de
      // la fila resumen), con el valor calculado por la app guardado: así el Excel se recalcula como la herramienta
      // bloque de SECUENCIA de la máquina: el que ya usan las fórmulas de su bloque en MOVIMIENTOS (fila resumen
      // INDEX(SECUENCIA!$S:$S…)); si no hay, el que tiene su rótulo
      let SB = null;
      for (const rr of rows.slice(0, 6))
        for (const c of [cIniM, cFinM, cTpoM])
          if (!SB && c >= 0) {
            const m = /SECUENCIA!\$?(\d+):\$?\d+/i.exec(cf(MV, rr, c) || '');
            if (m && SECn) {
              const S1 = +m[1];
              for (let k = S1 - 2; k > Math.max(0, S1 - 160); k--)
                if (nn(cv(SECn, k, 1)) === 'DIAMES') {
                  SB = {S: S1, d0: k + 2, d1: S1 - 2};
                  break;
                }
            }
          }
      if (!SB) SB = secDe[mid];
      const fx =
        SB && cIniM >= 0 && cFinM >= 0 && cTipoM >= 0 && rows.length && /SECUENCIA!/i.test(cf(MV, rows[0], cFinM) || '')
          ? ExportarExcel.fxFechas({
              cNum: ExportarExcel.colName(cRef - 1),
              cRef: ExportarExcel.colName(cRef),
              cTipo: ExportarExcel.colName(cTipoM),
              cIni: ExportarExcel.colName(cIniM),
              cFin: ExportarExcel.colName(cFinM),
              S: SB.S,
              rf: `SECUENCIA!$B$${SB.d0}:$B$${SB.d1}`,
              rm: `SECUENCIA!$D$${SB.d0}:$D$${SB.d1}`,
              cc: ((cf(MV, rows[1] != null ? rows[1] : rows[0], cIniM) || '').match(/\$C\$\d+/g) || []).length >= 2
                ? (cf(MV, rows[1] != null ? rows[1] : rows[0], cIniM) || '').match(/\$C\$\d+/g).slice(0, 2)
                : ['$C$6', '$C$8'],
              d0: SB.d0
            })
          : null;
      if (fx)
        rows.forEach((rr, k) => {
          const o = k < skip ? null : list[k - skip];
          const x = o ? C.ord[o.id] : null;
          const vIni = x && x.start ? ExportarExcel.toSerial(x.start) : undefined,
            vFin = x && x.end ? ExportarExcel.toSerial(x.end) : undefined;
          put(MVn, cIniM, rr, {f: k === 0 ? fx.primera(rr + 1) : fx.ini(rr + 1), v: vIni, arr: k > 0});
          put(MVn, cFinM, rr, {f: fx.fin(rr + 1), v: vFin, arr: true});
          const ft = cf(MV, rr, cTipoM);
          if (ft && /IF\(([A-Z]+\d+)=([A-Z]+\d+),"REFERENCIA","FAMILIA"\)/.test(ft))
            put(MVn, cTipoM, rr, {
              f: ft.replace(/IF\(([A-Z]+\d+)=([A-Z]+\d+),"REFERENCIA","FAMILIA"\)/, 'IF(TRIM($1)=TRIM($2),"REFERENCIA","FAMILIA")'),
              v: cv(MV, rr, cTipoM) == null ? undefined : String(cv(MV, rr, cTipoM))
            });
        });
      rows.slice(skip).forEach((rr, i) => {
        const o = list[i];
        const x = o ? C.ord[o.id] : null;
        if (o && x && !(o.tipo === 'paro' && (+o.horas || 0) < 0)) {
          if (cTpoM >= 0) put(MVn, cTpoM, rr, Math.round((o.tipo === 'paro' ? x.setupMin : x.prodMin) * 1000) / 1000);
          // sin bloque en SECUENCIA: fechas de la app como valores
          if (!fx && cIniM >= 0 && x.start) put(MVn, cIniM, rr, ExportarExcel.toSerial(x.start));
          if (!fx && cFinM >= 0) put(MVn, cFinM, rr, x.end ? ExportarExcel.toSerial(x.end) : null);
        }
        if (o && o.tipo === 'paro' && (+o.horas || 0) < 0 && cIniM >= 0 && cFinM >= 0)
          if (fx || /LET\(/i.test(cf(MV, rr, cFinM) || ''))
            put(MVn, cFinM, rr, {
              f: `${ExportarExcel.colName(cIniM)}${rr + 1}+${Math.round((-o.horas / 24) * 1e6) / 1e6}`,
              v: x && x.end ? ExportarExcel.toSerial(x.end) : undefined,
              soloSiNoComparte: !fx
            });
        put(MVn, cRef, rr, o ? (o.tipo === 'paro' ? 99999 : ExportarExcel.numOrStr(o.ref)) : null);
        put(
          MVn,
          cCj,
          rr,
          o
            ? o.tipo === 'paro'
              ? (+o.horas || 0) < 0
                ? 0.003 // paro negativo: mínimo en la secuencia; las fechas se corrigen en SECUENCIA (paroNegSecuencia)
                : Math.round((((+o.horas || 0) * 60) / 1440) * 1e6) / 1e6 // días
              : +o.cajas
            : null
        );
      });
      // calendario (FECHA / MOT DISPONIBLE / día / motivo)
      let dc = -1,
        r0cal = -1;
      for (let k = cRef + 1; k <= RM.e.c; k++)
        if (typeof cv(MV, r, k) === 'number' && cv(MV, r, k) > 40000 && typeof cv(MV, r + 1, k) === 'number') {
          dc = k;
          break;
        }
      // bloque recién creado (máquina nueva): las fechas son fórmulas sin valor guardado (el lector no las ve); se
      // ubica por el encabezado FECHA de la tabla y cada fila es un día, desde la del encabezado de la secuencia
      if (dc < 0)
        for (let rh = Math.max(0, r - 3); rh <= r && dc < 0; rh++)
          for (let k = cRef + 1; k <= Math.min(RM.e.c, cRef + 30); k++)
            if (nn(cv(MV, rh, k)) === 'FECHA' && /^(PARO|MOT)/.test(nn(cv(MV, rh, k + 1)))) {
              dc = k;
              r0cal = r;
              break;
            }
      if (dc >= 0) {
        // patrón semanal de la máquina (domingo, sábado y entre semana), como la fórmula del Excel
        const porDia = {0: {}, 6: {}, 1: {}};
        for (let d = 0; d < S.dias; d++) {
          const wd = Motor.dayStart(d).getDay();
          const g = wd === 0 || wd === 6 ? wd : 1;
          const b = Math.round(Motor.dayBase(mid, d));
          porDia[g][b] = (porDia[g][b] || 0) + 1;
        }
        const moda = o => +(Object.entries(o).sort((a, b) => b[1] - a[1])[0] || [1440])[0];
        const pat = {dom: moda(porDia[0]), sab: moda(porDia[6]), otro: moda(porDia[1])};
        const cD = ExportarExcel.colName(dc);
        for (let k = r; k < Math.min(RM.e.r + 1, r + 75); k++) {
          const dv = cv(MV, k, dc);
          let d;
          if (typeof dv === 'number' && dv >= 40000) d = ExportarExcel.dayIdxOfDate(Util.serialToDate(dv));
          else if (r0cal >= 0) d = k - r0cal;
          else continue;
          if (d < 0 || d >= S.dias) continue;
          const e = Motor.dayCfg(mid, d);
          const cap = Math.round(Motor.capDay(mid, d));
          const wd = Motor.dayStart(d).getDay();
          const p = wd === 0 ? pat.dom : wd === 6 ? pat.sab : pat.otro;
          const fPat = `IF(TEXT(${cD}${k + 1},"ddd")="dom",${pat.dom},IF(TEXT(${cD}${k + 1},"ddd")="sáb",${pat.sab},${pat.otro}))`;
          put(MVn, dc + 1, k, cap === p ? {f: fPat, v: cap} : cap < p ? {f: `${p}-(${p - cap})`, v: cap} : cap);
          const mot =
            e && e.paros && e.paros.length
              ? e.paros.map(p => p.motivo).join(' / ')
              : Motor.dayBase(mid, d) <= 0
                ? 'Sin producción'
                : null;
          put(MVn, dc + 3, k, mot);
        }
      }
    }
    // ── control de tapas: inventario inicial, llegadas (cuadro de MOVIMIENTOS) y referencias con tapa (Hoja1) ──
    if (S.tapa && MV) {
      const T = S.tapa;
      let ini = null,
        cL = -1;
      const slots = [];
      for (let r = 0; r <= RM.e.r; r++)
        for (let c = 0; c <= RM.e.c; c++) {
          const v = nn(cv(MV, r, c));
          if (v.startsWith('INICIAMOSMESCON')) {
            ini = [r, c + 1];
            cL = c;
          }
        }
      if (cL >= 0) {
        for (let r = 0; r <= RM.e.r; r++) if (/^LLEGA/.test(nn(cv(MV, r, cL)))) slots.push(r);
        put(MVn, ini[1], ini[0], +T.inicial || 0);
        const L = (T.llegadas || []).slice().sort((a, b) => String(a.llega).localeCompare(String(b.llega)));
        if (L.length > slots.length)
          warns.push(
            `Tapas: hay ${L.length} llegadas y el cuadro de MOVIMIENTOS tiene ${slots.length} filas “llega …”; se escribieron las primeras ${slots.length}.`
          );
        const lbl = iso => {
          const d = Util.parseLocal(iso);
          return d ? `llega ${d.getDate()} ${MES_ABR[d.getMonth()].toLowerCase()}` : 'llega';
        };
        slots.forEach((r, i) => {
          const l = L[i];
          if (!l) {
            if (cf(MV, r, cL + 1) == null) {
              put(MVn, cL, r, null);
              put(MVn, cL + 1, r, null);
            }
            return;
          }
          put(MVn, cL, r, lbl(l.llega));
          if (cf(MV, r, cL + 1) == null) put(MVn, cL + 1, r, +l.cant || 0);
          const dd = Util.parseLocal(l.desde),
            dl = Util.parseLocal(l.llega);
          const nota = l.nota || (dd && dl && dd > dl ? `disponibilidad desde el ${dd.getDate()}` : null);
          if (cf(MV, r, cL + 2) == null) put(MVn, cL + 2, r, nota);
        });
      }
      const Hn = shName('Hoja1'),
        H1 = sh('Hoja1');
      if (Hn && H1) {
        const R1 = rng(H1);
        let used = 0;
        for (let r = 0; r <= R1.e.r; r++) if (cv(H1, r, 0) != null && cv(H1, r, 0) !== '') used = r + 1;
        const refs = T.refs || [];
        for (let i = 0; i < Math.max(refs.length, used); i++) {
          put(Hn, 0, i, refs[i] != null ? ExportarExcel.numOrStr(refs[i]) : null);
          put(Hn, 1, i, refs[i] != null ? 'Si' : null);
        }
        if (refs.length > 9)
          warns.push(
            `Tapas: ${refs.length} referencias con tapa; la columna “Tapa Gp” de MOVIMIENTOS busca solo en Hoja1!A1:B9 (amplíe el rango en el Excel).`
          );
      } else if ((T.refs || []).length)
        warns.push('Tapas: el Excel base no tiene la hoja Hoja1; las referencias con tapa no se escribieron.');
    }
    // ── tabla de OP (la OP del GANTT se busca por referencia & cajas) ──
    const opsN = shName('OPS SAP', 'Presupuesto de O.P');
    if (opsN) {
      const W = sh(opsN),
        R = rng(W);
      const H = Array.from({length: 8}, (_, c) => nn(cv(W, 0, c)));
      const cOrd = H.findIndex(h => /^ORDEN/.test(h)),
        cMat = H.findIndex(h => /^MATERIAL|^NUMEROMATER/.test(h)),
        cDes = H.findIndex(h => /^DESCRIP|^TEXTOBREVE/.test(h)),
        cCant = H.findIndex(h => /^PRESUPUESTO|^CANTIDAD/.test(h));
      const ops = S.ordenes.filter(o => o.op && o.tipo !== 'paro');
      let used = 0;
      for (let r = 1; r <= R.e.r; r++) if (cv(W, r, cOrd) != null && cv(W, r, cOrd) !== '') used = r;
      const L = (c, r) => ExportarExcel.colName(c) + (r + 1);
      for (let i = 0; i < Math.max(ops.length, used); i++) {
        const r = i + 1,
          o = ops[i];
        const c = o ? Motor.findCat(o.maq, o.ref) : null;
        put(opsN, cOrd, r, o ? ExportarExcel.numOrStr(Motor.opKey(o.op)) : null);
        put(opsN, cMat, r, o ? ExportarExcel.numOrStr(o.ref) : null);
        put(opsN, cDes, r, o ? (c ? c.desc : '') : null);
        put(opsN, cCant, r, o ? +o.cajas : null);
        put(opsN, 5, r, o ? {f: `${L(cMat, r)}&${L(cCant, r)}`} : null);
        put(opsN, 6, r, o ? {f: L(cOrd, r)} : null);
      }
    }
    // ── GANTT: razones de incumplimiento, filas visibles y formato de los paros ──
    //    Cada orden ocupa dos filas del bloque (la numerada y la siguiente). Las filas sin orden del Excel base
    //    están ocultas: si la app agrega órdenes hay que mostrarlas, y si quita, ocultarlas. Una fila que la app
    //    usa para un paro toma el formato de las filas de orden del bloque sin color de fondo (sin OP, ME ni
    //    velocidad) y su fecha final se calcula como inicio + duración (las "cajas" de un paro son días), igual que
    //    la app. Una orden que cae donde el Excel tenía un paro toma el formato de la orden anterior.
    const Gn = shName('GANTT'),
      G = sh('GANTT');
    const RG = rng(G);
    const FX = {ocultar: new Map(), copiar: [], vaciar: []}; // ajustes de filas para el XML del GANTT
    for (let r = 0; r < RG.e.r; r++)
      for (let c = 0; c < 8; c++) {
        const mid = typeof cv(G, r, c) === 'string' ? idOf(cv(G, r, c)) : null;
        if (!mid || nn(cv(G, r + 1, c)) !== 'OP') continue;
        let cRz = -1;
        for (let k = 0; k <= Math.min(RG.e.c, 40); k++)
          if (/^RAZONES/.test(nn(cv(G, r + 1, k)))) {
            cRz = k;
            break;
          }
        if (cRz < 0) continue;
        const hcol = re => {
          for (let k = c; k <= Math.min(RG.e.c, 40); k++) if (re.test(nn(cv(G, r + 1, k)))) return k;
          return -1;
        };
        const cOP = hcol(/^ORDENDEPRODUC/),
          cRefG = hcol(/^REFERENCIA/),
          cME = hcol(/^ME$/),
          cVel = hcol(/^VEL/),
          cCj = hcol(/^CAJASPROG/),
          cIni = hcol(/^FECHAINICIO/),
          cFin = hcol(/^FECHAFINAL/);
        const list = S.ordenes.filter(o => o.maq === mid);
        // filas de orden del Excel base (numeradas y con referencia distinta de 99999): de ellas toma el formato
        // una fila que pasa a ser paro (sin color de fondo, como los paros del Excel: misma letra que las
        // órdenes, p. ej. Arial 14 en Absorbentes) o una orden que cae donde el Excel tenía un paro
        const esParoBase = k => String(cv(G, k, cRefG)) === '99999';
        const ordenBase = [];
        for (let k = r + 2; k <= RG.e.r && nn(cv(G, k, c)) !== 'TOTAL'; k++)
          if (typeof cv(G, k, c) === 'number' && !esParoBase(k) && +cv(G, k, cRefG) > 0) ordenBase.push(k);
        const modeloDe = k => {
          let m = -1;
          for (const x of ordenBase) if (x < k || m < 0) m = x;
          return m;
        };
        // columnas de día del bloque (fila de encabezado con fechas) → día del programa de la app
        const diasG = [];
        for (let k2 = c; k2 <= RG.e.c; k2++) {
          const v = cv(G, r + 1, k2);
          if (typeof v === 'number' && v > 40000) {
            const d = ExportarExcel.dayIdxOfDate(Util.serialToDate(v));
            if (d >= 0 && d < S.dias) diasG.push({k: k2, d});
          }
        }
        let k = r + 2,
          i = -(skipOf[mid] || 0);
        while (k <= RG.e.r && nn(cv(G, k, c)) !== 'TOTAL' && i < 200) {
          if (typeof cv(G, k, c) === 'number') {
            const o = i >= 0 ? list[i] : null;
            i++;
            // plan diario de la orden calculado por la app (cajas por día productivo), en lugar de SECUENCIA
            if (o && o.tipo !== 'paro' && C.ord[o.id])
              for (const {k: kc, d} of diasG) {
                const v = C.ord[o.id].planC[d] || 0;
                put(Gn, kc, k, v > 1e-6 ? Math.round(v * 100) / 100 : null);
              }
            const notaNeg =
              o && o.tipo === 'paro' && (+o.horas || 0) < 0
                ? `Paro negativo −${Util.fH(-o.horas * 60)}: inicio = fin de la OP anterior − ${Util.fH(-o.horas * 60)}`
                : null;
            if (!cf(G, k, cRz)) put(Gn, cRz, k, o && o.razon ? o.razon : notaNeg);
            if (i > 0) {
              // filas de Excel (base 1): k + 1 y k + 2
              FX.ocultar.set(k + 1, !o);
              FX.ocultar.set(k + 2, !o);
            }
            const mod = i > 0 && o ? modeloDe(k) : -1;
            if (o && o.tipo !== 'paro' && mod >= 0 && esParoBase(k))
              FX.copiar.push({src: mod + 1, dst: k + 1}, {src: mod + 2, dst: k + 2});
            if (o && o.tipo === 'paro') {
              if (mod >= 0)
                FX.copiar.push(
                  {src: mod + 1, dst: k + 1, sinRelleno: true},
                  {src: mod + 2, dst: k + 2, sinRelleno: true}
                );
              FX.vaciar.push({row: k + 1, cols: [cOP, cME, cVel].filter(x => x >= 0)});
              // paro negativo: la fecha final viene de MOVIMIENTOS (inicio + |paro|, ver paroNegFx)
              if (cIni >= 0 && cFin >= 0 && cCj >= 0 && (+o.horas || 0) >= 0)
                put(Gn, cFin, k, {
                  f: `${ExportarExcel.colName(cIni)}${k + 1}+${ExportarExcel.colName(cCj)}${k + 1}`,
                  soloSiNoComparte: true
                });
            }
          }
          k++;
        }
      }
    // ── ZP11N: producción real por OP y día (ZP11N cargadas + lo digitado en la app) ──
    const Zn = shName('ZP11N'),
      Z = sh('ZP11N');
    if (Z) {
      const RZ = rng(Z);
      const dcol = {};
      let c0 = -1;
      for (let c = 0; c <= RZ.e.c; c++) {
        const v = cv(Z, 0, c);
        if (typeof v === 'number' && v > 40000) {
          dcol[Util.dkey(Util.serialToDate(v))] = c;
          if (c0 < 0) c0 = c;
        }
      }
      let used = 0;
      for (let r = 1; r <= RZ.e.r; r++) if (cv(Z, r, 5) != null && cv(Z, r, 5) !== '') used = r;
      const heads = {};
      for (const cg of (S.zpCargas || []).filter(x => x.activa)) Object.assign(heads, cg.heads || {});
      const byOp = {}; // op → {days, o}
      for (const [op, x] of Object.entries(S.zp || {})) byOp[op] = {days: Object.assign({}, x.days), x};
      for (const o of S.ordenes) {
        if (!o.op || o.tipo === 'paro') continue;
        const k = Motor.opKey(o.op);
        const r = C.ord[o.id];
        if (!r) continue;
        const b = (byOp[k] = byOp[k] || {days: {}});
        b.o = b.o || o;
        for (let d = 0; d < S.dias; d++) {
          const v = r.realSrc[d] ? (r.realSrc[d] === 'neg' ? r.realN[d] : r.realC[d]) : 0;
          if (r.realSrc[d] && r.realSrc[d] !== 'zp' && r.realSrc[d] !== 'neg') b.days[Util.dkey(Motor.dayStart(d))] = v;
        }
      }
      const ops = Object.keys(byOp);
      let row = 0;
      for (const op of ops) {
        const b = byOp[op];
        row++;
        const h = heads[op];
        const o = b.o || S.ordenes.find(x => Motor.opKey(x.op) === op);
        const m = o ? Motor.maqById(o.maq) : null;
        const c = o ? Motor.findCat(o.maq, o.ref) : null;
        const tot = Object.values(b.days).reduce((a, v) => a + (+v || 0), 0);
        const base =
          h && h.length >= 10
            ? h.slice(0, 10)
            : [
                m ? m.zpNombre || m.nombre : '',
                m ? m.zpNombre || m.nombre : '',
                o ? posOf(o) : 0,
                o ? ExportarExcel.numOrStr(o.ref) : ExportarExcel.numOrStr((b.x && b.x.ref) || ''),
                c ? c.desc : '',
                +op,
                '',
                tot,
                o ? +o.cajas : tot,
                o ? Math.max(0, +o.cajas - tot) : 0
              ];
        base.forEach((v, i) => put(Zn, i, row, v === '' ? null : v));
        if (!h) put(Zn, 5, row, +op);
        for (const [k, c] of Object.entries(dcol)) put(Zn, c, row, Math.round((+b.days[k] || 0) * 1000) / 1000);
      }
      for (let r = row + 1; r <= used; r++) {
        for (let c = 0; c < 10; c++) put(Zn, c, r, null);
        for (const c of Object.values(dcol)) put(Zn, c, r, null);
      }
      if (row > 398) warns.push(`ZP11N: ${row} OP; las fórmulas del GANTT leen hasta la fila 400`);
    }
    // ── DATOS: %ME, velocidad, conteo y referencias nuevas ──
    const Dn = shName('DATOS'),
      D = sh('DATOS');
    if (D) {
      const RD = rng(D);
      let hr = -1;
      for (let r = 0; r < 10 && hr < 0; r++)
        for (let c = 0; c < 30; c++)
          if (nn(cv(D, r, c)) === 'REFERENCIA') {
            hr = r;
            break;
          }
      const H = Array.from({length: RD.e.c + 1}, (_, c) => nn(cv(D, hr, c)));
      const col = (...l) => H.findIndex(h => l.some(x => h === x || h.startsWith(x)));
      const cR = col('REFERENCIA'),
        cDs = col('DESCRIPCION'),
        cM = col('MAQUINA'),
        cME = col('ME'),
        cV = col('VELOCIDAD'),
        cC = col('EMBALAJE', 'CONTEOPORCAJA');
      const XC = {};
      for (const lbl of S.datosCols || []) {
        const k = H.indexOf(nn(lbl));
        if (k >= 0 && ![cR, cDs, cM, cME, cV, cC].includes(k)) XC[lbl] = k;
      } // columnas particulares (FID, mordaza, doblez…)
      const seen = {};
      let last = hr;
      for (let r = hr + 1; r <= RD.e.r; r++) {
        const ref = cv(D, r, cR);
        if (ref == null || ref === '') continue;
        last = r;
        const mid = idOf(cv(D, r, cM));
        const key = mid + '|' + String(ref).trim();
        if (mid && !(key in seen)) seen[key] = r;
      }
      const setIf = (c, r, v) => {
        if (c < 0 || v == null || !isFinite(v)) return;
        const old = cv(D, r, c);
        if (typeof old === 'number' && Math.abs(old - v) < 1e-9) return;
        put(Dn, c, r, v);
      };
      const fRow = hr + 1,
        fmls = [];
      for (let c = 0; c <= RD.e.c; c++) {
        const f = cf(D, fRow, c);
        if (f) fmls.push([c, f]);
      }
      for (const c of S.catalogo) {
        if (!c.ref) continue;
        const r = seen[c.maq + '|' + c.ref];
        if (r != null) {
          setIf(cME, r, c.me);
          setIf(cV, r, c.velNom);
          if (!cf(D, r, cC)) setIf(cC, r, c.conteo);
          for (const [lbl, k] of Object.entries(XC)) {
            const v = c.x ? c.x[lbl] : null;
            if (v == null || cf(D, r, k)) continue;
            const old = cv(D, r, k);
            if (
              String(old ?? '').trim() === String(v).trim() ||
              (typeof old === 'number' && typeof v === 'number' && Math.abs(old - v) < 1e-9)
            )
              continue;
            put(Dn, k, r, v);
          }
        } else {
          const m = Motor.maqById(c.maq);
          if (!m) continue;
          const nr = ++last;
          put(Dn, cR, nr, ExportarExcel.numOrStr(c.ref));
          put(Dn, cDs, nr, c.desc);
          put(Dn, cM, nr, (m.zpNombre || m.nombre).toUpperCase());
          put(Dn, cME, nr, c.me);
          put(Dn, cV, nr, c.velNom);
          put(Dn, cC, nr, c.conteo);
          for (const [cc, f] of fmls)
            if (![cR, cDs, cM, cME, cV, cC].includes(cc))
              put(Dn, cc, nr, {
                f: f.replace(/(\$?[A-Z]{1,3})(\$?)(\d+)\b/g, (m0, a, d, n) =>
                  d === '$' ? m0 : +n === fRow + 1 ? a + (nr + 1) : m0
                )
              });
        }
      }
    }
    // ── variaciones: se agregan las hechas en la app ──
    const Vn = shName('variaciones', 'Variaciones'),
      V = sh('variaciones') || sh('Variaciones');
    if (V) {
      const RV = rng(V);
      const H = Array.from({length: RV.e.c + 1}, (_, c) => nn(cv(V, 0, c)));
      const col = (...l) => H.findIndex(h => l.some(x => h.startsWith(x)));
      let used = 0;
      for (let r = 1; r <= RV.e.r; r++) if (cv(V, r, col('REF')) != null && cv(V, r, col('REF')) !== '') used = r;
      const vs = S.variaciones.filter(v => !v._xl);
      let r = used;
      for (const v of vs) {
        r++;
        const c = Motor.findCat(v.maq, v.ref),
          m = Motor.maqById(v.maq),
          fin = (+v.ini || 0) + (v.real === '' || v.real == null ? 0 : +v.real);
        const set = (k, val) => {
          const cc = col(k);
          if (cc >= 0) put(Vn, cc, r, val);
        };
        set('NO', r);
        set('FECHA', v.fecha ? ExportarExcel.toSerial(Util.parseLocal(v.fecha)) : null);
        set('MAQUINA', m ? m.nombre : v.maq);
        set('REF', ExportarExcel.numOrStr(v.ref));
        set('DESCRIPCION', c ? c.desc : v.desc || '');
        set('CANTINICIAL', +v.ini || 0);
        set('AJUSTESOLICIT', +v.sol || 0);
        set('AJUSTERECIBID', v.real === '' || v.real == null ? null : +v.real);
        set('CANTIDADFINAL', fin);
        set('MESSOLICITA', v.mesSol || null);
        set('MESIMPACTO', v.mesImp || null);
        set(
          'OPAJUSTE',
          ((v.ejec && v.ejec.cambios) || [])
            .map(x => x.op)
            .filter(Boolean)
            .join(', ') || null
        );
        set('SOLICITA', v.solicita || null);
        set('CAUSA', v.causa || null);
        set('COMENTARIOSPLANTA', v.comPlanta || null);
        set('COMENTARIOSPLANNER', v.comPlanner || null);
        const cp = col('POSIBLE');
        if (cp >= 0)
          put(
            Vn,
            Variaciones.varEstado(v) === 'rechazada' ? cp + 1 : cp,
            r,
            ['aceptada', 'ejecutada', 'historica'].includes(Variaciones.varEstado(v))
              ? 'x'
              : Variaciones.varEstado(v) === 'rechazada'
                ? 'x'
                : null
          );
      }
    }
    // ── BD (MB51) ──
    const Bn = shName('BD', 'BD MB51'),
      B = sh('BD') || sh('BD MB51');
    if (B && S.bd) {
      const RB = rng(B);
      let used = 0;
      for (let r = 1; r <= RB.e.r; r++) if (cv(B, r, 0) != null && cv(B, r, 0) !== '') used = r;
      const fN = !!cf(B, 1, 13);
      const rows = S.bd.rows;
      for (let i = 0; i < Math.max(rows.length, used); i++) {
        const r = i + 1,
          x = rows[i];
        for (let c = 0; c < 13; c++) put(Bn, c, r, x ? (x[c] === '' ? null : x[c]) : null);
        if (fN) {
          if (!cf(B, r, 13)) put(Bn, 13, r, x ? {f: `A${r + 1}+B${r + 1}`} : null);
        } else put(Bn, 13, r, x ? x[13] : null);
      }
    }
    const SQ = ExportarExcel.paroNegSecuencia(buf, secBloques, 0.003);
    if (SQ) P[SQ.hoja] = new Map([...(P[SQ.hoja] || []), ...SQ.celdas]);
    return {P, warns, filas: Gn ? {[Gn]: FX} : {}};
  }

  /**
   * PARO NEGATIVO EN LA HOJA SECUENCIA (la hoja madre). Cada máquina tiene en SECUENCIA una fila resumen con, por
   * orden, el número de orden (AVERAGEIF), su fecha de inicio (MIN) y su fecha de fin (MAX); de ahí las toman
   * MOVIMIENTOS (FECHA INICIAL / FINAL) y, por BUSCARV, el GANTT. La simulación diaria no admite tiempo negativo, así
   * que el paro queda con el valor mínimo y en esa fila resumen se escriben las fórmulas de planeación (paroNegFx):
   *    paro:                 inicio = fin de la orden anterior − |paro|      fin = inicio + |paro|
   *    órdenes siguientes:   inicio y fin de la simulación − (|paro| + mínimo)
   * MOVIMIENTOS suma luego el tiempo de cambio al inicio, así la orden siguiente queda en
   * fin de la OP anterior − |paro| + tiempo de cambio.
   * Las celdas de la fila resumen que se tocan se escriben con fórmula propia (la fila entera del bloque, para no
   * romper fórmulas compartidas). Devuelve {hoja, celdas} o null si no hay paros negativos.
   *    bloques  [{fila (base 0) de la fila resumen, ordenes: [{sec número de orden, o orden de la app}]}]
   *    minimo   días que quedaron en la secuencia por cada paro negativo
   */
  static paroNegSecuencia(buf, bloques, minimo) {
    const hayNeg = b => b.ordenes.some(x => x.o && x.o.tipo === 'paro' && (+x.o.horas || 0) < 0);
    if (!bloques.some(hayNeg)) return null;
    const wb = XLSX.read(buf, {type: 'array', sheets: ['SECUENCIA'], cellFormula: true});
    const hoja = wb.SheetNames.find(x => x.trim().toUpperCase() === 'SECUENCIA');
    const SQ = hoja && wb.Sheets[hoja];
    if (!SQ) return null;
    const R = XLSX.utils.decode_range(SQ['!ref'] || 'A1:A1');
    const cel = (r, c) => SQ[XLSX.utils.encode_cell({r, c})];
    const celdas = new Map();
    for (const b of bloques.filter(hayNeg)) {
      // columnas del número de orden de cada grupo, en orden (orden 1, 2, 3…)
      const cOP = [];
      for (let c = 0; c <= R.e.c; c++) {
        const x = cel(b.fila, c);
        if (x && x.f && /^IFERROR\(AVERAGEIF\(|^AVERAGEIF\(/i.test(x.f)) cOP.push(c);
      }
      const nuevas = new Map();
      const B = {desf: 0, prevFin: null};
      for (const {sec, o} of b.ordenes) {
        if (!o) break;
        const c0 = cOP[(+sec || 0) - 1];
        if (c0 == null) break;
        const ci = c0 + 1,
          cf = c0 + 2;
        const fx = ExportarExcel.paroNegFx(B, o, {
          fIni: (cel(b.fila, ci) || {}).f,
          fFin: (cel(b.fila, cf) || {}).f,
          cIni: ExportarExcel.colName(ci),
          cFin: ExportarExcel.colName(cf),
          fila: b.fila + 1,
          minimo
        });
        if (fx && fx.ini) nuevas.set(ci, fx.ini);
        if (fx && fx.fin) nuevas.set(cf, fx.fin);
      }
      if (!nuevas.size) continue;
      for (let c = 0; c <= R.e.c; c++) {
        const x = cel(b.fila, c);
        const f = nuevas.has(c) ? nuevas.get(c) : x && x.f;
        if (f) celdas.set(ExportarExcel.colName(c) + (b.fila + 1), {f});
      }
    }
    return celdas.size ? {hoja, celdas} : null;
  }

  /**
   * FÓRMULAS DEL PARO NEGATIVO (las usa paroNegSecuencia). Fórmulas de planeación:
   *    paro:            FECHA INICIO = fin de la OP anterior − |paro|      FECHA FIN = inicio del paro + |paro|
   *    orden siguiente: FECHA INICIO = fin de la OP anterior − |paro| + tiempo de cambio
   * La orden siguiente y todas las que vienen después se corren hacia atrás lo mismo: su fecha del Excel menos
   * (|paro| + el valor mínimo que quedó en la secuencia), así conservan su cambio y su duración.
   * Recibe el estado del bloque {desf, prevFin} y devuelve las fórmulas {ini, fin} de la fila (o null).
   *    o          orden de la fila           fIni/fFin  fórmula original de inicio/fin (sin "=") o su valor
   *    cIni/cFin  letras de las columnas     fila       número de fila en Excel (base 1)
   *    minimo     días que quedaron en la secuencia por el paro negativo
   */
  static paroNegFx(B, o, {fIni, fFin, cIni, cFin, fila, minimo}) {
    const r6 = v => Math.round(v * 1e6) / 1e6;
    let out = null;
    if (o && o.tipo === 'paro' && (+o.horas || 0) < 0 && B.prevFin) {
      const abs = r6(-o.horas / 24);
      out = {ini: `${B.prevFin}-${abs}`, fin: `${cIni}${fila}+${abs}`};
      B.desf = r6(B.desf + abs + minimo);
    } else if (o && B.desf > 0 && fIni && fFin)
      out = {ini: `(${fIni})-${B.desf}`, fin: o.tipo === 'paro' ? null : `(${fFin})-${B.desf}`};
    if (o) B.prevFin = `${cFin}${fila}`;
    return out;
  }

  /**
   * Descarga el Excel ORIGINAL de Tampones con los cambios de la app (secuencia, OP, real, razones, presupuesto
   * de OP, variaciones y DATOS); si es otra línea, usa exportOriginalGen.
   */
  static async exportOriginal() {
    if (!window.JSZip) return Util.toast('Componente de Excel no disponible');
    let buf = await ExportarExcel.getTemplate();
    if (!buf) return ExportarExcel.noTemplateModal();
    // máquinas de la app que el Excel no tiene: se construyen sus bloques antes de llenarlo
    let cm = {buf, avisos: [], creadas: []};
    try {
      cm = await CrearMaquina.crearMaquinasExcel(buf);
    } catch (e) {
      console.error(e);
      cm.avisos.push('No se pudieron crear las máquinas nuevas en el Excel: ' + e.message);
    }
    buf = cm.buf;
    if (cm.creadas.length) {
      Util.toast(`Creando en el Excel: ${cm.creadas.join(', ')}…`, 4000);
      Estado.addLog('Descargas', `Máquinas creadas en el Excel: ${cm.creadas.join(', ')}`);
    }
    if (LINE.tipo !== 'TAMPONES') {
      const R = await ExportarExcel.exportOriginalGen(buf);
      R.warns.unshift(...cm.avisos);
      return ExportarExcel.exportFinish(buf, R);
    }
    Util.toast('Generando Excel…', 3000);
    C = Motor.compute();
    const wbL = XLSX.read(buf, {
      type: 'array',
      sheets: ['MOVIMIENTOS', 'GANTT', 'Presupuesto O.P', 'Variaciones', 'DATOS'],
      cellFormula: false,
      cellHTML: false,
      cellText: false
    });
    const L = ExportarExcel.tplLayout(wbL);
    const P = {MOV: new Map(), GANTT: new Map(), PRES: new Map(), VAR: new Map(), DATOS: new Map()};
    const warns = [...cm.avisos];
    const ref = (c, r) => ExportarExcel.colName(c) + (r + 1);
    // fórmulas de MOVIMIENTOS: la fila resumen de SECUENCIA de cada bloque (paro negativo, paroNegSecuencia)
    const wbM = XLSX.read(buf, {type: 'array', sheets: ['MOVIMIENTOS'], cellFormula: true});
    const MF = wbM.Sheets[wbM.SheetNames.find(x => x.trim().toUpperCase() === 'MOVIMIENTOS')];
    const mcel = (r, c) => MF && MF[XLSX.utils.encode_cell({r, c})];
    const secBloques = [];
    // ── MOVIMIENTOS: secuencia, cajas y disponibilidad ──
    for (const m of S.maquinas) {
      const B = L.mov[m.id];
      if (!B) {
        warns.push(`${m.nombre} no tiene bloque en MOVIMIENTOS`);
        continue;
      }
      const list = S.ordenes.filter(o => o.maq === m.id);
      if (list.length > B.rows.length)
        warns.push(
          `${m.nombre}: ${list.length} órdenes y el Excel solo tiene ${B.rows.length} filas; las últimas no se exportan`
        );
      const fm = /SECUENCIA!\$?(\d+):/i.exec((mcel(B.rows[0], 12) || {}).f || '');
      if (fm)
        secBloques.push({
          fila: +fm[1] - 1,
          ordenes: B.rows.map((r, i) => ({sec: (mcel(r, 4) || {}).v, o: list[i]}))
        });
      B.rows.forEach((r, i) => {
        const o = list[i];
        // tiempo (L), fecha inicial (M) y final (N) calculados por la app, como valores (el GANTT los lee por BUSCARV)
        const x = o ? C.ord[o.id] : null;
        if (o && x && !(o.tipo === 'paro' && (+o.horas || 0) < 0)) {
          P.MOV.set(ref(11, r), Math.round((o.tipo === 'paro' ? x.setupMin : x.prodMin) * 1000) / 1000);
          if (x.start) P.MOV.set(ref(12, r), ExportarExcel.toSerial(x.start));
          P.MOV.set(ref(13, r), x.end ? ExportarExcel.toSerial(x.end) : null);
        }
        P.MOV.set(ref(5, r), o ? (o.tipo === 'paro' ? 99999 : ExportarExcel.numOrStr(o.ref)) : null);
        P.MOV.set(
          ref(6, r),
          o
            ? o.tipo === 'paro'
              ? (+o.horas || 0) < 0
                ? 1 // paro negativo: mínimo en la secuencia; las fechas se corrigen en SECUENCIA (paroNegSecuencia)
                : Math.round((+o.horas || 0) * 60) // minutos
              : +o.cajas
            : null
        );
      });
      B.cal.forEach((c, d) => {
        if (d >= S.dias) return; // la columna de fechas del Excel arranca en el día 1 del mes (MOVIMIENTOS!C13)
        const e = Motor.dayCfg(m.id, d);
        const pm = Motor.dayParos(m.id, d);
        P.MOV.set(ref(19, c.row), Motor.capDay(m.id, d));
        P.MOV.set(ref(20, c.row), e && e.paros && e.paros.length ? e.paros.map(p => p.motivo).join(' / ') : null);
        P.MOV.set(ref(21, c.row), pm || null);
      });
    }
    if (L.sem.length) {
      const b = Motor.startDate();
      const ws = [b];
      for (let d = 1; d < 31 && ws.length < L.sem.length; d++) {
        const x = new Date(b.getFullYear(), b.getMonth(), b.getDate() + d, b.getHours(), b.getMinutes());
        if (x.getMonth() !== b.getMonth()) break;
        if (x.getDay() === 1) ws.push(x);
      }
      L.sem.forEach((r, i) => {
        if (ws[i]) P.MOV.set(ref(2, r), ExportarExcel.toSerial(ws[i]));
      });
      if (L.fin != null)
        P.MOV.set(
          ref(2, L.fin),
          ExportarExcel.toSerial(new Date(b.getFullYear(), b.getMonth() + 1, 1, b.getHours(), b.getMinutes()))
        );
    }
    // ── GANTT: OP, razones y producción real ──
    //    Las filas sin orden del Excel base están ocultas: se muestran las que la app usa y se ocultan las demás
    //    (cada orden ocupa dos filas).
    const FXt = {ocultar: new Map(), copiar: [], vaciar: []};

    for (const m of S.maquinas) {
      const B = L.gantt[m.id];
      if (!B) {
        warns.push(`${m.nombre} no tiene bloque en GANTT`);
        continue;
      }
      const list = S.ordenes.filter(o => o.maq === m.id);
      for (let k = 0; k < B.n; k++) {
        const r = B.first + 2 * k,
          o = list[k],
          R = o ? C.ord[o.id] : null;
        FXt.ocultar.set(r + 1, !o);
        FXt.ocultar.set(r + 2, !o);
        if (o) {
          P.GANTT.set(ref(2, r), o.op ? ExportarExcel.numOrStr(o.op) : null);
          P.GANTT.set(
            ref(19, r),
            o.razon ||
              (o.tipo === 'paro' && (+o.horas || 0) < 0
                ? `Paro negativo −${Util.fH(-o.horas * 60)}: inicio = fin de la OP anterior − ${Util.fH(-o.horas * 60)}`
                : null)
          );
        } else P.GANTT.set(ref(19, r), null);
        if (B.dayCol >= 0)
          for (let j = 0; j < B.nd; j++) {
            const d = j; // las columnas del Gantt arrancan en el día 1 del mes
            const v = R && o.tipo !== 'paro' && d >= 0 && d < S.dias ? R.realC[d] : 0;
            P.GANTT.set(ref(B.dayCol + j, r + 1), v > 0 ? Math.round(v * 1000) / 1000 : null);
            // plan diario de la app (en lugar de SECUENCIA)
            if (R && o.tipo !== 'paro' && d < S.dias) P.GANTT.set(ref(B.dayCol + j, r), R.planC[d] > 1e-6 ? Math.round(R.planC[d] * 100) / 100 : null);
          }
      }
    }
    // ── Presupuesto O.P ──
    if (L.pres) {
      const ops = S.ordenes.filter(o => o.op && o.tipo !== 'paro');
      const n = Math.max(ops.length, L.pres.used);
      for (let i = 0; i < n; i++) {
        const r = i + 1,
          o = ops[i],
          c = o ? Motor.findCat(o.maq, o.ref) : null;
        P.PRES.set(ref(0, r), o ? ExportarExcel.numOrStr(o.op) : null);
        P.PRES.set(ref(1, r), o ? ExportarExcel.numOrStr(o.ref) : null);
        P.PRES.set(ref(2, r), o ? (c ? c.desc : '') : null);
        P.PRES.set(ref(3, r), o ? +o.cajas : null);
        if (o && r > L.pres.fr) {
          P.PRES.set(ref(5, r), {f: `+B${r + 1}&D${r + 1}`});
          P.PRES.set(ref(6, r), {f: `+A${r + 1}`});
        }
      }
    }
    // ── Variaciones ──
    if (L.var) {
      const n = Math.max(S.variaciones.length, L.var.used);
      for (let i = 0; i < n; i++) {
        const r = i + 1,
          v = S.variaciones[i];
        const c = v ? Motor.findCat(v.maq, v.ref) : null;
        const vals = v
          ? [
              i + 1,
              v.fecha ? ExportarExcel.toSerial(Util.parseLocal(v.fecha)) : null,
              v.maq,
              ExportarExcel.numOrStr(v.ref),
              c ? c.desc : v.desc || '',
              +v.ini || 0,
              +v.sol || 0,
              v.real === '' || v.real == null ? null : +v.real,
              (+v.ini || 0) + (v.real === '' || v.real == null ? 0 : +v.real),
              v.mesSol || null,
              v.mesImp || null,
              v.solicita || null,
              v.causa || null,
              v.aceptada === 'Sí' ? 'x' : null
            ]
          : Array(14).fill(null);
        vals.forEach((x, c2) => P.VAR.set(ref(c2, r), x));
        // comentarios de planta y planner (retroalimentación al programa)
        P.VAR.set(ref(L.var.cPlanta, r), v ? v.comPlanta || null : null);
        P.VAR.set(ref(L.var.cPlanner, r), v ? v.comPlanner || null : null);
      }
      // si la hoja no traía las columnas de comentarios, se les pone el título
      if (!L.var.hayCom) {
        P.VAR.set(ref(L.var.cPlanta, 0), 'Comentarios Planta');
        P.VAR.set(ref(L.var.cPlanner, 0), 'Comentarios Planner');
      }
    }
    // ── DATOS: velocidades, %ME, conteo y referencias nuevas ──
    if (L.datos && L.datos.hc >= 0) {
      const hc = L.datos.hc;
      let nr = L.datos.last;
      for (const c of S.catalogo) {
        if (!c.ref) continue;
        const ex = L.datos.rows[c.maq + '|' + c.ref];
        const mq = Motor.maqById(c.maq);
        if (ex) {
          if (+ex.me !== c.me) P.DATOS.set(ref(hc + 3, ex.r), c.me);
          if (+ex.vel !== c.velNom) P.DATOS.set(ref(hc + 4, ex.r), c.velNom);
          if (+ex.cnt !== c.conteo) P.DATOS.set(ref(hc + 5, ex.r), c.conteo);
          for (const [lbl, k] of Object.entries(L.datos.xc || {})) {
            const v = c.x ? c.x[lbl] : null;
            if (v != null) P.DATOS.set(ref(k, ex.r), v);
          }
        } else if (mq) {
          nr++;
          const nm = mq.nombre.toUpperCase();
          [
            [hc - 1, nm + c.ref],
            [hc, ExportarExcel.numOrStr(c.ref)],
            [hc + 1, c.desc],
            [hc + 2, nm],
            [hc + 3, c.me],
            [hc + 4, c.velNom],
            [hc + 5, c.conteo],
            [hc + 6, 50],
            [hc + 7, 1],
            [hc + 8, 1],
            [hc + 13, c.maq],
            [hc + 14, c.maq + c.ref],
            [hc + 15, c.velNom],
            [hc + 16, c.velNom * c.me]
          ].forEach(([cc, v]) => {
            if (cc >= 0) P.DATOS.set(ref(cc, nr), v);
          });
        }
      }
    }
    // ── escribir hojas ──
    const named = {};
    const map0 = {MOV: 'MOVIMIENTOS', GANTT: 'GANTT', PRES: 'Presupuesto O.P', VAR: 'Variaciones', DATOS: 'DATOS'};
    for (const [k, nm] of Object.entries(map0)) if (P[k].size) named[nm] = P[k];
    // BD MB51 (fechas reales por OP)
    const rdB = XLSX.read(buf, {type: 'array', sheets: ['BD MB51', 'BD'], sheetRows: 60000, cellFormula: true});
    const bk = rdB.SheetNames.find(x => /^BD( MB51)?$/i.test(x.trim()));
    if (bk && S.bd) {
      const B = rdB.Sheets[bk],
        RB = XLSX.utils.decode_range(B['!ref'] || 'A1:A1');
      const cv = (r, c) => {
        const x = B[XLSX.utils.encode_cell({r, c})];
        return x ? x.v : null;
      };
      let used = 0;
      for (let r = 1; r <= RB.e.r; r++) if (cv(r, 0) != null && cv(r, 0) !== '') used = r;
      const M = (named[bk] = new Map());
      for (let i = 0; i < Math.max(S.bd.rows.length, used); i++) {
        const x = S.bd.rows[i];
        for (let c = 0; c < 14; c++) M.set(ExportarExcel.colName(c) + (i + 2), x ? (x[c] === '' ? null : x[c]) : null);
      }
    }
    const SQ = ExportarExcel.paroNegSecuencia(buf, secBloques, 1 / 1440);
    if (SQ) named[SQ.hoja] = new Map([...(named[SQ.hoja] || []), ...SQ.celdas]);
    return ExportarExcel.exportFinish(buf, {P: named, warns, filas: {GANTT: FXt}});
  }

  /**
   * Escribe los cambios en el Excel y lo descarga:
   *   1. abre el .xlsm como ZIP y ubica el XML de cada hoja;
   *   2. aplica los cambios con patchSheetXml;
   *   3. escribe la hoja BD MB51 y marca las tablas dinámicas para actualizarse al abrir;
   *   4. agrega la hoja NOVEDADES APP con el registro de cambios;
   *   5. borra la cadena de cálculo (calcChain) y activa "recalcular al abrir", para que Excel recalcule todas
   *   las fórmulas.
   */
  static async exportFinish(buf, {P, warns, filas = {}}) {
    const zip = await JSZip.loadAsync(buf);
    let wbXml = await zip.file('xl/workbook.xml').async('string');
    let rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    let ct = await zip.file('[Content_Types].xml').async('string');
    const sheetTags = [...wbXml.matchAll(/<sheet\b[^>]*\/>/g)].map(m => m[0]);
    const relTarget = id => {
      const m = new RegExp(`<Relationship\\b[^>]*\\bId="${id}"[^>]*>`).exec(rels);
      const t = m && /Target="([^"]+)"/.exec(m[0])[1];
      return t ? (t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '')) : null;
    };
    const sheetPath = name => {
      const tag = sheetTags.find(t => {
        const n = /\bname="([^"]*)"/.exec(t);
        return n && n[1].replace(/&amp;/g, '&').trim().toUpperCase() === name.toUpperCase();
      });
      if (!tag) return null;
      return relTarget(/\br:id="([^"]+)"/.exec(tag)[1]);
    };
    // estilos del libro: los paros toman el formato de la fila de una orden sin color de fondo (ver GANTT)
    const stF = zip.file('xl/styles.xml');
    const estilos = stF ? ExportarExcel.estilosXml(await stF.async('string')) : null;
    for (const nm of new Set([...Object.keys(P), ...Object.keys(filas)])) {
      const pth = sheetPath(nm),
        M = P[nm] || new Map();
      if (!pth || !zip.file(pth)) continue;
      let x = await zip.file(pth).async('string');
      if (M.size) x = ExportarExcel.patchSheetXml(x, M);
      if (filas[nm]) x = ExportarExcel.ajustarFilasXml(x, filas[nm], estilos);
      zip.file(pth, x);
    }
    if (estilos) zip.file('xl/styles.xml', estilos.xml());
    // tablas dinámicas (BD → fechas reales): se actualizan al abrir el archivo
    for (const f of Object.keys(zip.files).filter(f => /pivotCacheDefinition\d*\.xml$/.test(f))) {
      let x = await zip.file(f).async('string');
      x = x.replace(
        /<pivotCacheDefinition\b([^>]*)>/,
        (m0, a) => `<pivotCacheDefinition${a.replace(/\srefreshOnLoad="[^"]*"/, '')} refreshOnLoad="1">`
      );
      zip.file(f, x);
    }
    // ── hoja NOVEDADES APP ──
    const logRows = [['Fecha', 'Hora', 'Tipo', 'Máquina', 'Detalle']].concat(
      S.log.map(e => {
        const d = new Date(e.t);
        return [
          ExportarExcel.toSerial(new Date(d.getFullYear(), d.getMonth(), d.getDate())),
          `${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}`,
          e.tipo,
          e.maq ? (Motor.maqById(e.maq) || {nombre: e.maq}).nombre : '',
          e.desc
        ];
      })
    );
    const nxml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="12" customWidth="1"/><col min="2" max="2" width="8" customWidth="1"/><col min="3" max="3" width="16" customWidth="1"/><col min="4" max="4" width="12" customWidth="1"/><col min="5" max="5" width="110" customWidth="1"/></cols><sheetData>` +
      logRows
        .map(
          (r, i) =>
            `<row r="${i + 1}">` +
            r.map((v, c) => ExportarExcel.cellXml(ExportarExcel.colName(c) + (i + 1), '', v)).join('') +
            '</row>'
        )
        .join('') +
      `</sheetData></worksheet>`;
    let npth = sheetPath('NOVEDADES APP');
    if (!npth) {
      let n = 1;
      while (zip.file(`xl/worksheets/sheet${n}.xml`)) n++;
      npth = `xl/worksheets/sheet${n}.xml`;
      const ids = [...rels.matchAll(/\bId="rId(\d+)"/g)].map(m => +m[1]);
      const rid = 'rId' + (Math.max(0, ...ids) + 1);
      const sids = [...wbXml.matchAll(/<sheet\b[^>]*\bsheetId="(\d+)"/g)].map(m => +m[1]);
      rels = rels.replace(
        '</Relationships>',
        `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/></Relationships>`
      );
      wbXml = wbXml.replace(
        '</sheets>',
        `<sheet name="NOVEDADES APP" sheetId="${Math.max(0, ...sids) + 1}" r:id="${rid}"/></sheets>`
      );
      ct = ct.replace(
        '</Types>',
        `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`
      );
    }
    zip.file(npth, nxml);
    // ── recalcular al abrir y quitar la cadena de cálculo ──
    if (/<calcPr\b/.test(wbXml))
      wbXml = wbXml.replace(
        /<calcPr\b([^>]*?)\/?>/,
        (m0, a) => `<calcPr${a.replace(/\s*fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`
      );
    else wbXml = wbXml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
    if (zip.file('xl/calcChain.xml')) {
      zip.remove('xl/calcChain.xml');
      rels = rels.replace(/<Relationship\b[^>]*calcChain[^>]*\/>/g, '');
      ct = ct.replace(/<Override\b[^>]*calcChain[^>]*\/>/g, '');
    }
    zip.file('xl/workbook.xml', wbXml);
    zip.file('xl/_rels/workbook.xml.rels', rels);
    zip.file('[Content_Types].xml', ct);
    const macro = /vbaProject/.test(ct);
    const out = await zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: {level: 6},
      mimeType: macro
        ? 'application/vnd.ms-excel.sheet.macroEnabled.12'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const now = new Date();
    const nm = `PROGRAMA DE ${LINE.nombre.toUpperCase()} ${Estado.mesNombre(S.mes)} - ${Util.pad(now.getDate())}-${Util.pad(now.getMonth() + 1)} ${Util.pad(now.getHours())}h${Util.pad(now.getMinutes())}.${macro ? 'xlsm' : 'xlsx'}`;
    Util.download(out, nm);
    Estado.addLog('Descargas', `Excel descargado: ${nm}${warns.length ? ' · avisos: ' + warns.join('; ') : ''}`);
    Estado.persist();
    if (UI.tab === 'nov') Interfaz.render();
    Util.toast(warns.length ? '⚠ ' + warns.join(' · ') : 'Excel descargado: ' + nm, warns.length ? 7000 : 3000);
  }
}

/** Excel base de Tampones en base64 (lo inserta la construcción; vacío en las otras líneas). */
const SEED_XLSM = typeof PLANTILLA_XLSM === 'string' ? PLANTILLA_XLSM : ''; // configuracion/plantilla-excel.js

/** Referencias para Excel: mismo criterio que numOrStr (204699.1 se conserva como texto). */
const refXl = ExportarExcel.numOrStr;
