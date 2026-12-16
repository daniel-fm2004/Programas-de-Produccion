/**
 * @modulo excel/exportar-resumen.js
 *
 * Descarga de un Excel resumen con formato (ExcelJS), cuando no hay Excel base.
 *
 * Clase ExportarResumen — métodos: exportExcel
 * Usa:    archivo/guardar-abrir.js, configuracion-linea.js, excel/xml-plantilla.js, interfaz/render.js,
 *         nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/cumplimiento.js, vistas/gantt.js
 */
'use strict';
class ExportarResumen {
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
      tl('Unidades programadas', M.planU, '#FBEAF2');
      tl('Unidades reales', M.realU, '#FBEAF2');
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
}
