/**
 * js/excel/exportar-general.js
 *
 * Clase ExportarGeneral: Excel del programa general generado por la app (RESUMEN, DATOS, MOVIMIENTOS, SECUENCIA, GANTT y MOT).
 */
'use strict';

class ExportarGeneral {
  /**
   * Descarga el programa del mes como un Excel nuevo armado por la app:
   *   RESUMEN      línea, mes y totales por máquina;
   *   DATOS        referencias por máquina (velocidad nominal, %ME, velocidad real, conteo, cajas por hora…);
   *   MOVIMIENTOS  un bloque por máquina con la secuencia: referencia, OP, cajas, unidades, cambio, tiempos y
   *                fechas de inicio y fin calculadas por la app;
   *   SECUENCIA    un bloque por máquina con los minutos disponibles, los paros y las cajas planeadas de cada
   *                orden día por día (con sus totales como fórmulas) y el real;
   *   GANTT        las órdenes por día, pintadas con el color de la máquina;
   *   MOT          minutos disponibles y paros por máquina y día.
   * Los números salen del cálculo de la app (C = compute()); el Excel es el entregable, no la fuente.
   */
  static async exportarGeneral() {
    if (!S.maquinas.length) return Util.toast('Primero agregue máquinas en Línea de negocio');
    if (!window.ExcelJS) return Util.toast('No está la librería ExcelJS');
    Util.toast('Generando Excel…', 3000);
    C = Motor.compute();
    const N = S.dias;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Programa de producción · ' + LINE.nombre;
    wb.created = new Date();
    const argb = h =>
      'FF' +
      String(h || '#666666')
        .replace('#', '')
        .toUpperCase();
    const claro = h => argb(LineaNegocio.lnMezcla(h, 0.75));
    const F = {name: 'Arial', size: 10};
    const linea = (LINE.xl && LINE.xl[0]) || '#2563EB';
    const enc = (cell, color = linea) => {
      cell.font = {name: 'Arial', size: 10, bold: true, color: {argb: 'FFFFFFFF'}};
      cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: argb(color)}};
      cell.alignment = {vertical: 'middle', horizontal: 'center', wrapText: true};
      cell.border = {bottom: {style: 'thin', color: {argb: 'FFBFBFBF'}}};
    };
    const titulo = (ws, row, ncols, texto, color) => {
      ws.mergeCells(row, 1, row, ncols);
      const c = ws.getCell(row, 1);
      c.value = texto;
      c.font = {name: 'Arial', size: 12, bold: true, color: {argb: 'FFFFFFFF'}};
      c.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: argb(color)}};
      c.alignment = {vertical: 'middle'};
      ws.getRow(row).height = 22;
    };
    const fechaFmt = 'dd/mm/yyyy hh:mm';
    // Excel guarda fechas sin zona horaria: la hora local se escribe tal cual (01/12 06:00 sigue siendo 06:00)
    const xd = d =>
      d
        ? new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()))
        : null;
    const dias = Array.from({length: N}, (_, d) => Motor.dayStart(d));
    const diaTxt = d => `${Util.pad(d.getDate())}/${Util.pad(d.getMonth() + 1)} ${DOW[d.getDay()].slice(0, 3)}`;
    const ordenesDe = m => S.ordenes.filter(o => o.maq === m.id);
    const sum = a => (a || []).reduce((x, y) => x + (+y || 0), 0);
    const fijar = (ws, filas, cols) => (ws.views = [{state: 'frozen', xSplit: cols, ySplit: filas}]);

    // ── RESUMEN ──
    {
      const ws = wb.addWorksheet('RESUMEN', {properties: {tabColor: {argb: argb(linea)}}});
      ws.columns = [{width: 26}, {width: 12}, {width: 16}, {width: 16}, {width: 16}, {width: 20}, {width: 14}];
      titulo(
        ws,
        1,
        7,
        `PROGRAMA DE PRODUCCIÓN · ${LINE.nombre.toUpperCase()} · ${Estado.mesNombre(S.mes).toUpperCase()}`,
        linea
      );
      ws.getCell(2, 1).value = `Inicio ${Util.fdt(Motor.startDate())} · ${N} días · generado ${Util.fdt(new Date())}`;
      ws.getCell(2, 1).font = {name: 'Arial', size: 9, italic: true, color: {argb: 'FF666666'}};
      const h = [
        'MÁQUINA',
        'ÓRDENES',
        'CAJAS PROGRAMADAS',
        'UNIDADES PROGRAMADAS',
        'CAJAS REALES',
        'FIN DE LA ÚLTIMA ORDEN',
        'OCUPACIÓN'
      ];
      h.forEach(
        (t, i) => enc(ws.getCell(4, i + 1), t === 'MÁQUINA' ? linea : linea) || (ws.getCell(4, i + 1).value = t)
      );
      let r = 5;
      for (const m of S.maquinas) {
        const os = ordenesDe(m).filter(o => o.tipo !== 'paro');
        const rr = os.map(o => C.ord[o.id]).filter(Boolean);
        const fin = rr
          .map(x => x.end)
          .filter(Boolean)
          .sort((a, b) => b - a)[0];
        const M = C.maq[m.id] || {};
        const capT = sum(M.cap),
          usado = sum(M.used);
        const row = ws.getRow(r);
        row.values = [
          m.nombre,
          os.length,
          sum(os.map(o => +o.cajas || 0)),
          sum(rr.map(x => x.units)),
          sum(rr.map(x => sum(x.realC))),
          xd(fin),
          capT ? usado / capT : null
        ];
        row.getCell(1).fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: claro(m.color)}};
        row.getCell(3).numFmt = row.getCell(4).numFmt = row.getCell(5).numFmt = '#,##0';
        row.getCell(6).numFmt = fechaFmt;
        row.getCell(7).numFmt = '0.0%';
        row.font = F;
        r++;
      }
      const t = ws.getRow(r);
      t.getCell(1).value = 'TOTAL';
      for (const c of [2, 3, 4, 5]) {
        t.getCell(c).value = {formula: `SUM(${ExportarExcel.colName(c - 1)}5:${ExportarExcel.colName(c - 1)}${r - 1})`};
        t.getCell(c).numFmt = '#,##0';
      }
      t.font = {name: 'Arial', size: 10, bold: true};
    }

    // ── DATOS ──
    {
      const ws = wb.addWorksheet('DATOS');
      const extra = S.datosCols || [];
      const h = [
        'MÁQUINA',
        'CÓDIGO',
        'REFERENCIA',
        'DESCRIPCIÓN',
        'VEL. NOMINAL (und/min)',
        '%ME',
        'VEL. REAL (und/min)',
        'CONTEO (und/caja)',
        'CAJAS POR HORA',
        'FAMILIA',
        ...extra
      ];
      ws.columns = h.map((t, i) => ({width: i === 3 ? 42 : i === 0 ? 18 : Math.max(11, Math.min(22, t.length + 2))}));
      h.forEach((t, i) => enc(ws.getCell(1, i + 1)) || (ws.getCell(1, i + 1).value = t));
      ws.getRow(1).height = 30;
      let r = 2;
      for (const m of S.maquinas)
        for (const c of S.catalogo.filter(c => c.maq === m.id)) {
          const row = ws.getRow(r);
          row.values = [
            m.nombre,
            m.id,
            /^\d+$/.test(String(c.ref)) ? +c.ref : c.ref,
            c.desc || '',
            +c.velNom || 0,
            +c.me || 0,
            {formula: `E${r}*F${r}`},
            +c.conteo || 0,
            {formula: `IFERROR(G${r}*60/H${r},0)`},
            c.familia || '',
            ...extra.map(l => (c.x && c.x[l] != null ? c.x[l] : null))
          ];
          row.font = F;
          row.getCell(1).fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: claro(m.color)}};
          row.getCell(6).numFmt = '0.0%';
          row.getCell(7).numFmt = row.getCell(5).numFmt = '#,##0.0';
          row.getCell(9).numFmt = '#,##0.0';
          r++;
        }
      ws.autoFilter = {from: {row: 1, column: 1}, to: {row: Math.max(1, r - 1), column: h.length}};
      fijar(ws, 1, 3);
    }

    // ── MOVIMIENTOS ──
    {
      const ws = wb.addWorksheet('MOVIMIENTOS');
      const h = [
        '#',
        'REFERENCIA',
        'DESCRIPCIÓN',
        'OP',
        'TIPO',
        'CAJAS PROG',
        'UNIDADES PROG',
        'VEL. REAL (und/min)',
        'TIPO DE CAMBIO',
        'CAMBIO (min)',
        'PRODUCCIÓN (min)',
        'FECHA INICIO',
        'FECHA FIN',
        'CAJAS REALES'
      ];
      ws.columns = [6, 13, 40, 13, 11, 12, 14, 12, 15, 11, 13, 17, 17, 13].map(w => ({width: w}));
      let r = 1;
      for (const m of S.maquinas) {
        titulo(ws, r, h.length, 'BALANCEO DE LÍNEA · ' + m.nombre, m.color);
        r++;
        h.forEach(
          (t, i) => enc(ws.getCell(r, i + 1), LineaNegocio.lnMezcla(m.color, -0.2)) || (ws.getCell(r, i + 1).value = t)
        );
        ws.getRow(r).height = 30;
        const ini = ++r;
        ordenesDe(m).forEach((o, i) => {
          const x = C.ord[o.id] || {};
          const paro = o.tipo === 'paro';
          const row = ws.getRow(r);
          row.values = [
            i + 1,
            paro ? 'PARO' : /^\d+$/.test(String(o.ref)) ? +o.ref : o.ref,
            x.desc || '',
            o.op ? (/^\d+$/.test(String(o.op)) ? +o.op : o.op) : null,
            paro ? 'paro' : o.tipo || 'normal',
            paro ? null : +o.cajas || 0,
            paro ? null : x.units || 0,
            paro ? null : x.velReal || 0,
            x.tipoCambio || '',
            paro ? (+o.horas || 0) * 60 : x.setupMin || 0,
            paro ? null : x.prodMin || 0,
            xd(paro ? x.setupStart || x.start : x.start),
            xd(x.end),
            paro ? null : sum(x.realC)
          ];
          row.font = F;
          if (paro) row.eachCell(c => (c.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FFEDEDED'}}));
          row.getCell(6).numFmt = row.getCell(7).numFmt = row.getCell(14).numFmt = '#,##0';
          row.getCell(8).numFmt = row.getCell(10).numFmt = row.getCell(11).numFmt = '#,##0.0';
          row.getCell(12).numFmt = row.getCell(13).numFmt = fechaFmt;
          if (x.overflowMin) row.getCell(13).value = 'no alcanza en el mes';
          r++;
        });
        const t = ws.getRow(r);
        t.getCell(2).value = 'TOTAL';
        for (const c of [6, 7, 10, 11, 14]) {
          // sin órdenes el total es 0 (un SUM de la propia fila sería circular)
          t.getCell(c).value =
            r > ini
              ? {formula: `SUM(${ExportarExcel.colName(c - 1)}${ini}:${ExportarExcel.colName(c - 1)}${r - 1})`}
              : 0;
          t.getCell(c).numFmt = '#,##0';
        }
        t.font = {name: 'Arial', size: 10, bold: true};
        t.eachCell(c => (c.border = {top: {style: 'thin'}}));
        r += 3;
      }
    }

    // ── SECUENCIA ──
    {
      const ws = wb.addWorksheet('SECUENCIA');
      ws.columns = [{width: 34}, ...dias.map(() => ({width: 9}))];
      let r = 1;
      for (const m of S.maquinas) {
        const M = C.maq[m.id] || {};
        titulo(ws, r, N + 1, 'SECUENCIA · ' + m.nombre, m.color);
        r++;
        enc(ws.getCell(r, 1), LineaNegocio.lnMezcla(m.color, -0.2));
        ws.getCell(r, 1).value = 'DÍA';
        dias.forEach((d, i) => {
          const c = ws.getCell(r, i + 2);
          enc(c, d.getDay() === 0 ? '#6B7280' : LineaNegocio.lnMezcla(m.color, -0.2));
          c.value = diaTxt(d);
        });
        ws.getRow(r).height = 28;
        r++;
        const fila = (txt, vals, fmt = '#,##0', bold = false) => {
          const row = ws.getRow(r);
          row.getCell(1).value = txt;
          vals.forEach((v, i) => {
            if (v == null || v === 0) return;
            row.getCell(i + 2).value = v;
            row.getCell(i + 2).numFmt = fmt;
          });
          row.font = {name: 'Arial', size: 10, bold};
          return r++;
        };
        fila(
          'Minutos disponibles',
          dias.map((_, d) => Motor.capDay(m.id, d))
        );
        fila(
          'Paros (min)',
          dias.map((_, d) => Motor.dayParos(m.id, d))
        );
        const ini = r;
        ordenesDe(m).forEach((o, i) => {
          if (o.tipo === 'paro') return;
          const x = C.ord[o.id] || {};
          fila(
            `#${i + 1}  ${o.ref}${o.op ? '  (OP ' + o.op + ')' : ''}`,
            (x.planC || []).map(v => Math.round(v * 10) / 10),
            '#,##0.0'
          );
        });
        const fin = r - 1;
        const tr = ws.getRow(r);
        tr.getCell(1).value = 'TOTAL PLAN (cajas)';
        dias.forEach((_, i) => {
          const L = ExportarExcel.colName(i + 1);
          tr.getCell(i + 2).value = {formula: fin >= ini ? `SUM(${L}${ini}:${L}${fin})` : '0'};
          tr.getCell(i + 2).numFmt = '#,##0';
        });
        tr.font = {name: 'Arial', size: 10, bold: true};
        tr.eachCell(c => (c.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: claro(m.color)}}));
        r++;
        fila(
          'REAL (cajas)',
          dias.map((_, d) => sum(ordenesDe(m).map(o => ((C.ord[o.id] || {}).realC || [])[d]))),
          '#,##0',
          true
        );
        fila(
          'PLAN (unidades)',
          (M.planU || []).map(v => Math.round(v)),
          '#,##0'
        );
        r += 2;
      }
      fijar(ws, 0, 1);
    }

    // ── GANTT ──
    {
      const ws = wb.addWorksheet('GANTT');
      const fijas = ['#', 'REFERENCIA', 'OP', 'CAJAS', 'INICIO', 'FIN'];
      ws.columns = [5, 13, 13, 10, 16, 16].map(w => ({width: w})).concat(dias.map(() => ({width: 7})));
      let r = 1;
      for (const m of S.maquinas) {
        titulo(ws, r, fijas.length + N, 'GANTT · ' + m.nombre, m.color);
        r++;
        fijas.forEach(
          (t, i) => enc(ws.getCell(r, i + 1), LineaNegocio.lnMezcla(m.color, -0.2)) || (ws.getCell(r, i + 1).value = t)
        );
        dias.forEach((d, i) => {
          const c = ws.getCell(r, fijas.length + i + 1);
          enc(c, d.getDay() === 0 ? '#6B7280' : LineaNegocio.lnMezcla(m.color, -0.2));
          c.value = `${Util.pad(d.getDate())}/${Util.pad(d.getMonth() + 1)}`;
        });
        r++;
        ordenesDe(m).forEach((o, i) => {
          const x = C.ord[o.id] || {};
          const paro = o.tipo === 'paro';
          const row = ws.getRow(r);
          row.values = [
            i + 1,
            paro ? 'PARO' : o.ref,
            o.op || '',
            paro ? null : +o.cajas || 0,
            xd(paro ? x.setupStart || x.start : x.start),
            xd(x.end)
          ];
          row.font = F;
          row.getCell(5).numFmt = row.getCell(6).numFmt = 'dd/mm hh:mm';
          for (let d = 0; d < N; d++) {
            const v = paro ? (x.paroDay || [])[d] : (x.planC || [])[d];
            const s = paro ? 0 : (x.setup || [])[d];
            if (!(v > 0.05) && !(s > 0)) continue;
            const c = row.getCell(fijas.length + d + 1);
            if (!paro && v > 0.05) c.value = Math.round(v);
            c.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: {argb: paro ? 'FFBDBDBD' : v > 0.05 ? argb(m.color) : claro(m.color)}
            };
            c.font = {name: 'Arial', size: 8, color: {argb: 'FFFFFFFF'}};
            c.alignment = {horizontal: 'center'};
          }
          r++;
        });
        r += 2;
      }
      fijar(ws, 0, fijas.length);
    }

    // ── MOT ──
    {
      const ws = wb.addWorksheet('MOT');
      ws.columns = [{width: 30}, ...dias.map(() => ({width: 9}))];
      enc(ws.getCell(1, 1));
      ws.getCell(1, 1).value = 'MÁQUINA';
      dias.forEach((d, i) => {
        enc(ws.getCell(1, i + 2), d.getDay() === 0 ? '#6B7280' : linea);
        ws.getCell(1, i + 2).value = diaTxt(d);
      });
      ws.getRow(1).height = 28;
      let r = 2;
      for (const m of S.maquinas) {
        for (const [txt, f] of [
          [m.nombre + ' · disponibles (min)', d => Motor.capDay(m.id, d)],
          [m.nombre + ' · paros (min)', d => Motor.dayParos(m.id, d)]
        ]) {
          const row = ws.getRow(r);
          row.getCell(1).value = txt;
          row.getCell(1).fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: claro(m.color)}};
          dias.forEach((_, d) => {
            const v = f(d);
            if (v) row.getCell(d + 2).value = v;
          });
          row.font = F;
          r++;
        }
      }
      fijar(ws, 1, 1);
    }

    const buf = await wb.xlsx.writeBuffer();
    const n = new Date();
    const nombre =
      `PROGRAMA ${LINE.nombre} ${Estado.mesNombre(S.mes)} - ${Util.pad(n.getDate())}-${Util.pad(n.getMonth() + 1)} ${Util.pad(
        n.getHours()
      )}h${Util.pad(n.getMinutes())}.xlsx`.replace(/[\\/:*?"<>|]/g, '');
    Util.download(new Blob([buf], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), nombre);
    Estado.addLog('Descargas', 'Excel descargado: ' + nombre);
    Estado.persist();
    Util.toast('Excel descargado');
  }
}
