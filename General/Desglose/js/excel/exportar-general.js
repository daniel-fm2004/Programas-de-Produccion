/**
 * js/excel/exportar-general.js
 *
 * Clase ExportarGeneral: Excel del programa general con la MISMA estructura del programa estándar (formato de
 * Absorbentes), con un bloque por cada máquina de la línea de negocio:
 *   GANTT           por máquina: título, encabezados, dos filas por orden (plan y real) y TOTAL. Información
 *                   OP, desempeño previsto, desempeño real, indicadores y Gantt de producción por día.
 *   MOVIMIENTOS     por máquina, bloques de 70 órdenes (E:P) con referencia, cajas, descripción, unidades,
 *                   cambio, tiempo de producción, fechas, velocidades y MPV; a la derecha (R:U) el MOT: fecha,
 *                   minutos disponibles, día y motivo del paro. Cada bloque tiene su nombre (p. ej. SARA_7).
 *   DATOS           referencias por máquina (REFERENCIA, DESCRIPCIÓN, CONCATENAR, MÁQUINA, %ME, VELOCIDAD,
 *                   EMBALAJE…, MAQ, CNJ, VEL. NOM, VEL. REAL) con la fila de PARO PROGRAMADO de cada máquina.
 *   ZP11N           producción real por OP y día.
 *   MATRIZ CAMBIOS  un bloque por máquina (código que entra × código anterior, en días).
 *   OPS SAP         material, OP y presupuesto en cajas.
 *   variaciones     las registradas en la app.
 *   NOVEDADES APP   registro de cambios.
 * Las celdas que en el estándar son fórmulas sencillas (descripciones, unidades, velocidades, totales,
 * indicadores, enlaces GANTT → MOVIMIENTOS) se escriben como fórmulas con su valor ya calculado. Las fechas,
 * los tiempos y el plan por día son los que calcula la app (en el estándar salen de la hoja oculta SECUENCIA).
 * El archivo se puede volver a abrir en la app ("Traer máquinas desde un Excel").
 */
'use strict';

class ExportarGeneral {
  /** Descarga el programa del mes en el formato estándar. */
  static async exportarGeneral() {
    if (!S.maquinas.length) return Util.toast('Primero agregue máquinas en Línea de negocio');
    if (!window.ExcelJS) return Util.toast('No está la librería ExcelJS');
    Util.toast('Generando Excel…', 3000);
    C = Motor.compute();
    const N = S.dias;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Programa de producción · ' + LINE.nombre;
    wb.created = new Date();

    // ── utilidades ──
    const X = ExportarGeneral;
    const L = i => ExportarExcel.colName(i - 1); // 1 → A
    const argb = h =>
      'FF' +
      String(h || '#666666')
        .replace('#', '')
        .toUpperCase();
    const AZUL = 'FF002060'; // banda oscura del estándar (azul marino)
    const GRIS1 = 'FFD9D9D9',
      GRIS05 = 'FFF2F2F2',
      GRIS25 = 'FFBFBFBF',
      GRIS35 = 'FFA6A6A6',
      REAL = 'FF0070C0',
      REALC = 'FFFBE5D6',
      AMARILLO = 'FFFFFF00';
    const fill = c => ({type: 'pattern', pattern: 'solid', fgColor: {argb: c}});
    const font = (o = {}) => ({name: 'Calibri', size: 11, ...o});
    // bordes del estándar: delgados negros en las tablas; contorno medio en los bloques de MOVIMIENTOS
    const NEGRO = {argb: 'FF000000'};
    const thin = {style: 'thin', color: NEGRO},
      medium = {style: 'medium', color: NEGRO};
    const bordes = (ws, r1, c1, r2, c2, lados = {}) => {
      for (let r = r1; r <= r2; r++)
        for (let c = c1; c <= c2; c++) {
          const b = {top: thin, left: thin, bottom: thin, right: thin, ...(lados.celda ? lados.celda(r, c) : {})};
          if (lados.borde) {
            if (r === r1 && lados.borde.top) b.top = lados.borde.top;
            if (r === r2 && lados.borde.bottom) b.bottom = lados.borde.bottom;
            if (c === c1 && lados.borde.left) b.left = lados.borde.left;
            if (c === c2 && lados.borde.right) b.right = lados.borde.right;
          }
          for (const k of Object.keys(b)) if (!b[k]) delete b[k];
          ws.getCell(r, c).border = b;
        }
    };
    const ser = d => (d ? ExportarExcel.toSerial(d) : null); // fecha local → serial de Excel
    const dia0 = Motor.dayStart(0);
    const fechaDia = d => new Date(dia0.getFullYear(), dia0.getMonth(), dia0.getDate() + d);
    const num = v => (/^\d+$/.test(String(v ?? '')) ? +v : v ?? null);
    const f = (formula, result) => ({formula, result: result == null || Number.isNaN(result) ? undefined : result});
    const ordenesDe = m => S.ordenes.filter(o => o.maq === m.id);
    const sum = a => (a || []).reduce((x, y) => x + (+y || 0), 0);
    // nombre definido del bloque de MOVIMIENTOS: "SARA 7" → SARA_7
    const usados = new Set();
    const nombreBloque = m => {
      let b = Util.normName(m.nombre)
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      if (!b || /^\d/.test(b) || /^[A-Z]{1,3}\d+$/.test(b)) b = 'M_' + b; // no puede parecer una celda (A1, XFD9)
      let k = b,
        n = 2;
      while (usados.has(k)) k = b + '_' + n++;
      usados.add(k);
      return k;
    };
    const MQ = S.maquinas.map(m => {
      const os = ordenesDe(m);
      return {m, os, nombre: nombreBloque(m), filas: Math.max(70, os.length + 1)};
    });
    // filas de cada bloque en MOVIMIENTOS (estándar: 4, 79, 154… → 75 filas por bloque) y en GANTT (5, 149, 293…)
    let rMov = 4,
      rGan = 5;
    for (const B of MQ) {
      B.movH = rMov;
      rMov += B.filas + 5;
      B.ganT = rGan;
      rGan += 2 * B.filas + 4;
    }
    const catDe = (m, ref) => Motor.findCat(m.id, ref);
    const conteoDe = (m, o) => (o.tipo === 'paro' ? 1 : (catDe(m, o.ref) || {}).conteo || 1);

    // ════════════ GANTT ════════════
    const G = wb.addWorksheet('GANTT', {views: [{showGridLines: false, state: 'frozen', xSplit: 9, ySplit: 3, zoomScale: 70}]});
    {
      const widths = {1: 0, 2: 0, 3: 0, 4: 6, 5: 8.5, 6: 15.9, 7: 13.3, 8: 11.8, 9: 65, 10: 10.6, 11: 7.2, 12: 9.3, 13: 14.5, 14: 10, 15: 24.8, 16: 24.9, 17: 12.4, 18: 11.4, 19: 10.8, 20: 21.1, 21: 21.1, 22: 14.8, 23: 19.4, 24: 19.4, 25: 19.4, 26: 19.1};
      for (const [c, w] of Object.entries(widths)) G.getColumn(+c).width = w;
      for (const c of [1, 2, 3, 5, 7]) G.getColumn(c).hidden = true;
      for (let d = 0; d < N; d++) G.getColumn(27 + d).width = 7.4;
      const banda = (r, c1, c2, txt, bg, fg = 'FFFFFFFF', sz = 11) => {
        for (let c = c1; c <= c2; c++) {
          const cl = G.getCell(r, c);
          cl.fill = fill(bg);
          cl.font = font({bold: true, color: {argb: fg}, size: sz});
          cl.alignment = {horizontal: 'center', vertical: 'middle', wrapText: true};
        }
        G.getCell(r, c1).value = txt;
      };
      banda(2, 5, 11, 'INFORMACIÓN OP', AZUL);
      banda(2, 12, 16, 'DESEMPEÑO PREVISTO', GRIS1, 'FF000000');
      banda(2, 17, 21, 'DESEMPEÑO REAL', REAL);
      banda(2, 22, 26, 'INDICADORES', GRIS35);
      banda(2, 27, 26 + N, 'GANTT PRODUCCIÓN', AZUL, 'FFFFFFFF', 12);
      const h3 = {5: 'ORDEN DE PRODUCCIÓN', 8: 'REFERENCIA', 9: 'DESCRIPCIÓN', 10: 'SEM', 11: 'DIS', 12: 'CAJAS PROG', 13: 'Unidades', 14: 'DURACIÓN PRODUCCIÓN CALC (DÍAS)', 15: 'FECHA INICIO PRODUCCIÓN', 16: 'FECHA FINAL PRODUCCIÓN', 17: 'CAJAS PROD', 18: 'Unidades', 19: 'DURACIÓN PRODUCCIÓN REAL (DÍAS)', 20: 'FECHA INICIO PRODUCCIÓN REAL', 21: 'FECHA FINAL PRODUCCIÓN REAL', 22: 'DIFERENCIA PROD', 23: '% CUMPLIMIENTO PRODUCCIÓN', 24: '% CUMPLIMIENTO TIEMPO PROD', 26: 'RAZONES INCUMPLIMIENTO'};
      for (let c = 5; c <= 26; c++) {
        const cl = G.getCell(3, c);
        cl.value = h3[c] || null;
        const bg = c <= 11 ? AZUL : c <= 16 ? GRIS1 : c <= 21 ? REAL : GRIS35;
        cl.fill = fill(bg);
        cl.font = font({bold: true, color: {argb: c >= 12 && c <= 16 ? 'FF000000' : 'FFFFFFFF'}});
        cl.alignment = {horizontal: 'center', vertical: 'middle', wrapText: true};
      }
      for (let d = 0; d < N; d++) {
        const cl = G.getCell(3, 27 + d);
        cl.value =
          d === 0
            ? f('DATE(YEAR(MOVIMIENTOS!$C$4),MONTH(MOVIMIENTOS!$C$4),DAY(MOVIMIENTOS!$C$4))', ser(fechaDia(0)))
            : f(`+${L(26 + d)}3+1`, ser(fechaDia(d)));
        cl.numFmt = 'dd-mmm';
        cl.fill = fill(AZUL);
        cl.font = font({color: {argb: 'FFFFFFFF'}, size: 12});
        cl.alignment = {horizontal: 'center'};
      }
      G.getRow(3).height = 45;
      bordes(G, 2, 5, 3, 26 + N);
    }

    for (const B of MQ) {
      const {m, os} = B,
        T = B.ganT,
        H = T + 1,
        first = T + 2,
        last = T + 1 + 2 * B.filas,
        TOT = last + 1;
      // título y bandas del bloque
      for (let c = 4; c <= 11; c++) {
        const cl = G.getCell(T, c);
        cl.fill = fill(AZUL);
        cl.font = c === 4 ? font({bold: true, color: {argb: 'FFFFFFFF'}}) : font({size: 22, color: {argb: 'FFFFFFFF'}});
      }
      G.getCell(T, 4).value = 'Sec';
      G.getCell(T, 5).value = m.nombre;
      const sub = [
        [12, 16, 'DESEMPEÑO PREVISTO'],
        [17, 21, 'DESEMPEÑO REAL '],
        [22, 26, 'INDICADORES'],
        [27, 26 + N, 'GANTT PRODUCCIÓN']
      ];
      for (const [a, b, t] of sub) {
        for (let c = a; c <= b; c++) {
          G.getCell(T, c).fill = fill(GRIS05);
          G.getCell(T, c).font = font({bold: true, size: c >= 27 ? 12 : 11});
        }
        G.getCell(T, a).value = t;
      }
      G.getRow(T).height = 30;
      const hh = {5: 'OP', 6: 'ORDEN DE PRODUCCIÓN', 8: 'REFERENCIA', 9: 'DESCRIPCIÓN', 10: 'ME', 11: 'VEL', 12: 'CAJAS PROG', 13: 'Unidades', 14: 'DURACIÓN PRODUCCIÓN CALC (DÍAS)', 15: 'FECHA INICIO PRODUCCIÓN', 16: 'FECHA FINAL PRODUCCIÓN', 17: 'CAJAS PROD', 18: 'Unidades', 19: 'DURACIÓN PRODUCCIÓN REAL (DÍAS)', 20: 'FECHA INICIO PRODUCCIÓN REAL', 21: 'FECHA FINAL PRODUCCIÓN REAL', 22: 'DIFERENCIA PROD', 23: 'CUMPLIMIENTO PRODUCCIÓN', 24: 'CUMPLIMIENTO TIEMPO PROD', 25: 'SCHEDULE ADHERENCE', 26: 'RAZONES INCUMPLIMIENTO'};
      G.getCell(H, 4).fill = fill(AZUL);
      for (let c = 5; c <= 26; c++) {
        const cl = G.getCell(H, c);
        cl.value = hh[c] || null;
        cl.fill = fill(c === 20 || c === 21 ? AMARILLO : GRIS05);
        cl.font = font({bold: true});
        cl.alignment = {horizontal: 'center', vertical: 'middle', wrapText: true};
      }
      for (let d = 0; d < N; d++) {
        const cl = G.getCell(H, 27 + d);
        cl.value = f(`${L(27 + d)}$3`, ser(fechaDia(d)));
        cl.numFmt = 'dd-mmm';
        cl.fill = fill(GRIS05);
        cl.font = font({size: 12});
        cl.alignment = {horizontal: 'center'};
      }
      G.getRow(H).height = 45;
      const claro = argb(LineaNegocio.lnMezcla(m.color, 0.75));
      for (let k = 0; k < B.filas; k++) {
        const r = first + 2 * k,
          rr = r + 1,
          o = os[k],
          x = o ? C.ord[o.id] || {} : null,
          paro = o && o.tipo === 'paro',
          c = o && !paro ? catDe(m, o.ref) : null;
        const seq = k + 1;
        const vlk = col => `VLOOKUP($E${r},${B.nombre},MOVIMIENTOS!${col}$3,FALSE)`;
        const cajas = o ? (paro ? (+o.horas || 0) / 24 : +o.cajas || 0) : 0;
        const cont = o ? conteoDe(m, o) : 0;
        const ini = x ? (paro ? x.setupStart || x.start : x.start) : null,
          fin = x ? x.end : null;
        G.getCell(r, 1).value = f(`IFERROR(VLOOKUP(H${r},DATOS!B:J,8,FALSE),"")`);
        G.getCell(rr, 1).value = f(`A${r}`);
        G.getCell(r, 2).value = k === 0 ? 'EMBALAJE' : f(`+IFERROR(IF(H${r - 1}=99999,0,VLOOKUP(H${r - 1},DATOS!$B:$J,7,FALSE)),0)`);
        G.getCell(rr, 2).value = f(`+IFERROR(IF(H${r}=99999,0,VLOOKUP(H${r},DATOS!$B:$J,7,FALSE)),0)`, o ? (paro ? 0 : cont) : 0);
        G.getCell(r, 2).font = G.getCell(rr, 2).font = font({color: {argb: 'FFFF0000'}});
        if (k > 0) {
          G.getCell(r, 4).value = k === 1 ? 1 : f(`+D${r - 2}+1`, k);
          G.getCell(r, 4).fill = G.getCell(rr, 4).fill = fill(AZUL);
          G.getCell(r, 4).font = font({bold: true, color: {argb: 'FFFFFFFF'}});
        }
        G.getCell(r, 5).value = k === 0 ? 1 : f(`1+E${r - 2}`, seq);
        G.getCell(r, 6).value = o && o.op ? num(o.op) : null;
        G.getCell(r, 8).value = f(vlk('F'), o ? (paro ? 99999 : num(o.ref)) : 0);
        G.getCell(r, 9).value = f(vlk('H'), o ? (x.desc || '') : '');
        G.getCell(r, 10).value = f(`IFERROR(VLOOKUP(H${r},DATOS!B:G,5,0),"")`, paro ? 1 : c ? +c.me || 0 : undefined);
        G.getCell(r, 11).value = f(`IFERROR(VLOOKUP(H${r},DATOS!B:G,6,0),"")`, paro ? 1 / 1440 : c ? +c.velNom || 0 : undefined);
        G.getCell(r, 12).value = f(vlk('G'), cajas);
        G.getCell(r, 13).value = f(vlk('I'), o ? cajas * cont : 0);
        G.getCell(r, 14).value = f(`IFERROR(P${r}-O${r},0)`, ini && fin ? ser(fin) - ser(ini) : 0);
        G.getCell(r, 15).value = f(vlk('L'), ser(ini));
        G.getCell(r, 16).value = f(vlk('M'), ser(fin));
        const prodC = x && !paro ? sum(x.realC) : 0;
        G.getCell(r, 17).value = f(`IFERROR(SUMIF($AA${rr}:$${L(26 + N)}${rr},">0"),0)`, prodC);
        G.getCell(r, 18).value = f(`IFERROR(Q${r}*(VLOOKUP(H${r},DATOS!$B:$J,7,FALSE)),0)`, prodC * cont);
        G.getCell(r, 19).value = f(`IFERROR(U${r}-T${r},0)`, x && x.realStart && x.realEnd ? ser(x.realEnd) - ser(x.realStart) : 0);
        G.getCell(r, 20).value = x && x.realStart ? ser(x.realStart) : 0;
        G.getCell(r, 21).value = x && x.realEnd ? ser(x.realEnd) : 0;
        G.getCell(r, 22).value = f(`IFERROR(L${r}-Q${r},0)`, cajas - prodC);
        G.getCell(r, 23).value = f(`IFERROR(IF((ABS(V${r})/L${r})>0.1,0,1),0)`, cajas ? (Math.abs(cajas - prodC) / cajas > 0.1 ? 0 : 1) : 0);
        G.getCell(r, 24).value = f(`IFERROR(IF(((U${r}-P${r})<0.5),1,0),0)`);
        G.getCell(r, 25).value = f(`+IF((W${r}+X${r})=2,1,0)`);
        G.getCell(r, 26).value = o && o.razon ? o.razon : null;
        // plan (cajas por día) y real
        for (let d = 0; d < N; d++) {
          const p = x && !paro ? (x.planC || [])[d] || 0 : 0;
          if (p > 0.05) G.getCell(r, 27 + d).value = Math.round(p * 100) / 100;
          const rv = x && !paro ? (x.realC || [])[d] || 0 : 0;
          if (rv) G.getCell(rr, 27 + d).value = rv;
          if (paro && ((x.paroDay || [])[d] || 0) > 0) G.getCell(r, 27 + d).fill = fill(GRIS25);
          else if (p > 0.05) G.getCell(r, 27 + d).fill = fill(argb(m.color));
          G.getCell(r, 27 + d).numFmt = G.getCell(rr, 27 + d).numFmt = '#,##0';
          G.getCell(r, 27 + d).font = font({size: 12, color: {argb: p > 0.05 ? 'FFFFFFFF' : 'FF000000'}});
        }
        // formato de la orden
        for (const rw of [r, rr]) {
          for (let c2 = 8; c2 <= 16; c2++) if (o && !paro) G.getCell(rw, c2).fill = fill(claro);
          for (let c2 = 17; c2 <= 22; c2++) if (o && !paro) G.getCell(rw, c2).fill = fill(REALC);
        }
        for (let c2 = 5; c2 <= 16; c2++) G.getCell(r, c2).font = font({size: 14});
        G.getCell(r, 10).numFmt = '0%';
        G.getCell(r, 11).numFmt = '#,##0';
        for (const c2 of [12, 13, 17, 18]) G.getCell(r, c2).numFmt = '#,##0';
        for (const c2 of [14, 19]) G.getCell(r, c2).numFmt = '0.00';
        for (const c2 of [15, 16, 20, 21]) G.getCell(r, c2).numFmt = 'dd/mm/yyyy hh:mm';
        G.getCell(r, 22).numFmt = '#,##0';
        G.getCell(r, 23).numFmt = G.getCell(r, 24).numFmt = G.getCell(r, 25).numFmt = '0';
      }
      // TOTAL
      for (let c = 5; c <= 11; c++) {
        G.getCell(TOT, c).fill = fill(AZUL);
        G.getCell(TOT, c).font = font({bold: true, color: {argb: 'FFFFFFFF'}, size: 10});
      }
      G.getCell(TOT, 5).value = 'TOTAL';
      const rg = c => `${L(c)}${first}:${L(c)}${last}`;
      const tot = (c, fx, nf) => {
        G.getCell(TOT, c).value = f(fx);
        G.getCell(TOT, c).numFmt = nf;
        G.getCell(TOT, c).font = font({size: 10, bold: true});
      };
      tot(12, `SUM(${rg(12)})`, '#,##0');
      tot(13, `SUM(${rg(13)})`, '#,##0');
      tot(14, `SUM(${rg(14)})`, '0.00');
      tot(15, `MIN(${rg(15)})`, 'dd/mm/yyyy hh:mm');
      tot(16, `MAX(${rg(16)})`, 'dd/mm/yyyy hh:mm');
      tot(17, `SUM(${rg(17)})`, '#,##0');
      tot(18, `SUM(${rg(18)})`, '#,##0');
      tot(19, `SUM(${rg(19)})`, '0.00');
      tot(20, `MIN(${rg(20)})`, 'dd/mm/yyyy hh:mm');
      tot(21, `MAX(${rg(21)})`, 'dd/mm/yyyy hh:mm');
      tot(22, `SUM(${rg(22)})`, '#,##0');
      tot(23, `SUM(${rg(23)})`, '#,##0');
      tot(24, `SUM(${rg(24)})`, '#,##0');
      tot(25, `SUM(${rg(25)})`, '#,##0');
      tot(26, `IFERROR((Y${TOT})/COUNTIF(H${first}:H${last},">0"),0)`, '0%');
      for (let d = 0; d < N; d++)
        tot(27 + d, `SUMPRODUCT(${L(27 + d)}${first}:${L(27 + d)}${last},$B${first}:$B${last})`, '#,##0');
      G.getCell(TOT + 1, 18).value = f(`+R${TOT}-M${TOT}`);
      G.getCell(TOT + 1, 19).value = f(`IFERROR(+R${TOT + 1}/M${TOT},0)`);
      G.getCell(TOT + 1, 18).numFmt = '#,##0';
      // bordes: encabezados, columnas de información y TOTAL con todos los lados; en los días, la fila del plan
      // lleva borde arriba e izquierda (como el estándar) y la fila del real ninguno
      bordes(G, T, 4, H, 26 + N);
      bordes(G, first, 4, last, 26);
      bordes(G, first, 27, last, 26 + N, {celda: r => ((r - first) % 2 === 0 ? {right: null, bottom: null} : {top: null, left: null, right: null, bottom: null})});
      bordes(G, TOT, 5, TOT, 26 + N);
      G.getCell(TOT + 1, 19).numFmt = '0.0%';
    }

    // ════════════ MOVIMIENTOS ════════════
    const MV = wb.addWorksheet('MOVIMIENTOS', {views: [{zoomScale: 60}]});
    {
      const widths = [16.2, 28.3, 20.5, 11.5, 7.2, 15.2, 15.2, 59.8, 19.2, 20.2, 29.5, 16.5, 21.8, 23.5, 19.5, 20.2, 10.8, 12.5, 13.5, 11.5, 22];
      widths.forEach((w, i) => (MV.getColumn(i + 1).width = w));
      MV.getColumn(10).hidden = true;
      // fechas del mes (B:C)
      const B2 = MV.getCell('B2');
      B2.value = 'Fechas mes';
      MV.getCell('B2').fill = MV.getCell('C2').fill = fill(GRIS25);
      MV.getCell('B2').font = font({bold: true});
      MV.getCell('C4').value = ser(Motor.startDate());
      MV.getCell('C4').numFmt = 'dd/mm/yyyy hh:mm';
      let r = 4,
        s = 1,
        dd = 0;
      // inicio de cada semana (lunes) hasta el fin del mes
      const fm = new Date(dia0.getFullYear(), dia0.getMonth() + 1, 1);
      MV.getCell('B4').value = 'INICIO SEMANA ' + s;
      for (dd = 1; dd < N; dd++) {
        const d = fechaDia(dd);
        if (d >= fm) break;
        if (d.getDay() === 1) {
          r++;
          s++;
          MV.getCell(r, 2).value = 'INICIO SEMANA ' + s;
          MV.getCell(r, 3).value = ser(d);
          MV.getCell(r, 3).numFmt = 'dd/mm/yyyy';
        }
      }
      r++;
      MV.getCell(r, 2).value = 'FIN MES';
      MV.getCell(r, 3).value = ser(fm);
      MV.getCell(r, 3).numFmt = 'dd/mm/yyyy hh:mm';
      for (let k = 4; k <= r; k++) MV.getCell(k, 3).fill = fill(GRIS25);
      bordes(MV, 2, 2, 2, 3);
      bordes(MV, 4, 2, r, 3);
    }
    for (const B of MQ) {
      const {m, os} = B,
        H = B.movH;
      // título "BALANCEO DE LÍNEA …" y fila de índices de columna (los usa el GANTT para BUSCARV)
      for (let c = 5; c <= 16; c++) {
        const t = MV.getCell(H - 2, c);
        t.fill = fill(AZUL);
        t.font = font({size: 18, color: {argb: 'FFFFFFFF'}});
        const ix = MV.getCell(H - 1, c);
        ix.value = c - 4;
        ix.fill = fill(AZUL);
        ix.font = font({size: 8, color: {argb: 'FFFFFFFF'}});
      }
      MV.getCell(H - 2, 5).value = f(`+"BALANCEO DE LÍNEA "&E${H}`, 'BALANCEO DE LÍNEA ' + m.nombre);
      const hd = [m.nombre, 'REFERENCIA', 'CAJAS PROG', 'DESCRIPCIÓN', 'UNIDADES PROG', 'TIEMPO CAMBIO', 'TIEMPO PRODUCCIÓN (min)', 'FECHA INICIAL', 'FECHA FINAL', 'VELOCIDAD NOMINAL', 'VELOCIDAD REAL', 'MPV PONDERADO'];
      hd.forEach((t, i) => {
        const cl = MV.getCell(H, 5 + i);
        cl.value = t;
        cl.fill = fill(GRIS1);
        cl.font = i === 0 ? font({bold: true, size: 12}) : font();
        cl.alignment = {horizontal: 'center', vertical: 'middle', wrapText: true};
      });
      // MOT (R:U): fecha, minutos disponibles, día y motivo del paro
      for (const [c, t] of [
        [18, 'FECHA'],
        [19, 'MOT DISPONIBLE'],
        [20, 'DÍA'],
        [21, 'MOTIVO PARO']
      ]) {
        const cl = MV.getCell(H - 2, c);
        cl.value = t;
        cl.fill = fill(AZUL);
        cl.font = font({color: {argb: 'FFFFFFFF'}});
        MV.getCell(H - 1, c).fill = fill(AZUL);
      }
      for (let d = 0; d < N; d++) {
        const rr = H + d;
        MV.getCell(rr, 18).value =
          d === 0
            ? f(B === MQ[0] ? 'DATE(YEAR(MOVIMIENTOS!$C$4),MONTH(MOVIMIENTOS!$C$4),DAY(MOVIMIENTOS!$C$4))' : `+R${MQ[0].movH}`, ser(fechaDia(0)))
            : f(`+R${rr - 1}+1`, ser(fechaDia(d)));
        MV.getCell(rr, 18).numFmt = 'dd/mm/yyyy';
        MV.getCell(rr, 19).value = Math.round(Motor.capDay(m.id, d));
        MV.getCell(rr, 19).numFmt = '#,##0';
        MV.getCell(rr, 20).value = f(`+TEXT(R${rr},"ddd")`, DOW[fechaDia(d).getDay()].slice(0, 2).toLowerCase());
        const mot = Motor.dayParos(m.id, d) > 0 && Mot.paroMotivoDia ? Mot.paroMotivoDia(m.id, d) : '';
        if (mot) MV.getCell(rr, 21).value = mot;
      }
      // órdenes (E:P)
      for (let k = 0; k < B.filas; k++) {
        const r = H + 1 + k,
          o = os[k],
          paro = o && o.tipo === 'paro',
          x = o ? C.ord[o.id] || {} : null,
          c = o && !paro ? catDe(m, o.ref) : null;
        MV.getCell(r, 5).value = k + 1;
        if (o) {
          const cajas = paro ? (+o.horas || 0) / 24 : +o.cajas || 0;
          const cont = conteoDe(m, o);
          MV.getCell(r, 6).value = paro ? 99999 : num(o.ref);
          MV.getCell(r, 7).value = cajas;
          const vn = paro ? 1 / 1440 : c ? +c.velNom || 0 : 0,
            vr = paro ? 1 / 1440 : c ? (+c.velNom || 0) * (+c.me || 0) : 0;
          const minProd = paro ? (+o.horas || 0) * 60 : x.prodMin || 0;
          MV.getCell(r, 10).value = paro ? 0 : (x.setupMin || 0) / 1440;
          MV.getCell(r, 11).value = minProd;
          MV.getCell(r, 12).value = ser(paro ? x.setupStart || x.start : x.start);
          MV.getCell(r, 13).value = ser(x.end);
          MV.getCell(r, 8).value = f(`IFERROR(VLOOKUP(F${r},DATOS!$B:$J,2,FALSE),"")`, x.desc || '');
          MV.getCell(r, 9).value = f(`IFERROR(G${r}*VLOOKUP(F${r},DATOS!$B:$J,7,FALSE),"")`, cajas * cont);
          MV.getCell(r, 14).value = f(`IFERROR(IF(F${r}="","",VLOOKUP(E$${H}&F${r},DATOS!$L:$N,2,FALSE)),"FT")`, vn);
          MV.getCell(r, 15).value = f(`IFERROR(IF(F${r}="","",VLOOKUP(E$${H}&F${r},DATOS!$L:$N,3,FALSE)),0)`, vr);
          MV.getCell(r, 16).value = f(`IFERROR(IF(F${r}=99999,0,K${r}*N${r}),0)`, paro ? 0 : minProd * vn);
          if (x.overflowMin) MV.getCell(r, 13).note = 'No alcanza a terminar dentro del programa';
        }
        MV.getCell(r, 6).fill = MV.getCell(r, 7).fill = fill(GRIS05);
        MV.getCell(r, 7).numFmt = MV.getCell(r, 9).numFmt = '#,##0';
        MV.getCell(r, 10).numFmt = '0.000';
        MV.getCell(r, 11).numFmt = '#,##0.0';
        MV.getCell(r, 12).numFmt = MV.getCell(r, 13).numFmt = 'dd/mm/yyyy hh:mm';
        MV.getCell(r, 14).numFmt = MV.getCell(r, 15).numFmt = '#,##0.00';
        MV.getCell(r, 16).numFmt = '#,##0';
      }
      wb.definedNames.add(`MOVIMIENTOS!$E$${H}:$P$${H + B.filas}`, B.nombre);
      bordes(MV, H - 2, 5, H + B.filas, 16, {borde: {top: medium, left: medium, right: medium, bottom: medium}});
      bordes(MV, H - 2, 18, H + N - 1, 21, {borde: {top: medium, left: medium, right: medium, bottom: medium}});
    }

    // ════════════ DATOS ════════════
    const D = wb.addWorksheet('DATOS', {views: [{showGridLines: false, state: 'frozen', ySplit: 2, zoomScale: 70}]});
    {
      const extra = S.datosCols || [];
      const widths = [2.8, 13.8, 46.8, 19.8, 18.8, 10.8, 13.8, 13.8, 14.8, 13.8, 11.5, 17.8, 10.8, 10.8];
      widths.forEach((w, i) => (D.getColumn(i + 1).width = w));
      D.getColumn(9).hidden = D.getColumn(10).hidden = true;
      const hd = ['REFERENCIA', 'DESCRIPCIÓN', 'CONCATENAR', 'MÁQUINA', '%ME', 'VELOCIDAD', 'EMBALAJE', 'EMPACADORAS', 'COLORES', 'MAQ', 'CNJ', 'VEL. NOM', 'VEL. REAL', ...extra];
      hd.forEach((t, i) => {
        const cl = D.getCell(2, 2 + i);
        cl.value = t;
        cl.font = font({bold: true, size: 10, color: {argb: i >= 9 && i <= 12 ? 'FFFF0000' : 'FF000000'}});
        if (i >= 9 && i <= 12) cl.fill = fill(GRIS05);
        if (i > 12) D.getColumn(2 + i).width = Math.max(11, Math.min(24, String(t).length + 2));
      });
      let r = 3;
      const fila = (ref, desc, maq, me, vel, conteo, x = {}, rojo = false) => {
        D.getCell(r, 2).value = num(ref);
        D.getCell(r, 3).value = desc;
        D.getCell(r, 4).value = f(`+E${r}&B${r}`, maq + ref);
        D.getCell(r, 5).value = maq;
        D.getCell(r, 6).value = me;
        D.getCell(r, 7).value = ref === '99999' ? f('1/1440', 1 / 1440) : vel;
        D.getCell(r, 8).value = f(`I${r}*J${r}`, conteo);
        D.getCell(r, 9).value = conteo;
        D.getCell(r, 10).value = 1;
        D.getCell(r, 11).value = f(`E${r}`, maq);
        D.getCell(r, 12).value = f(`K${r}&B${r}`, maq + ref);
        D.getCell(r, 13).value = f(`G${r}`, ref === '99999' ? 1 / 1440 : vel);
        D.getCell(r, 14).value = f(`IFERROR(F${r}*G${r},"")`, (ref === '99999' ? 1 / 1440 : vel) * me);
        extra.forEach((l, i) => (D.getCell(r, 15 + i).value = x[l] ?? null));
        for (let c = 2; c <= 14; c++) {
          D.getCell(r, c).font = font({size: 10, color: {argb: rojo && c !== 8 ? 'FFFF0000' : 'FF000000'}});
          if (c >= 11) D.getCell(r, c).fill = fill(GRIS05);
        }
        D.getCell(r, 6).numFmt = '0.00';
        D.getCell(r, 7).numFmt = '#,##0';
        D.getCell(r, 14).numFmt = '#,##0.00';
        r++;
      };
      for (const {m} of MQ) fila('99999', 'PARO PROGRAMADO', m.nombre, 1, 1 / 1440, 1, {}, true);
      for (const {m} of MQ)
        for (const c of S.catalogo.filter(c => c.maq === m.id))
          fila(String(c.ref), c.desc || '', m.nombre, +c.me || 0, +c.velNom || 0, +c.conteo || 1, c.x || {});
      D.autoFilter = {from: {row: 2, column: 2}, to: {row: Math.max(2, r - 1), column: 1 + hd.length}};
      bordes(D, 2, 2, Math.max(2, r - 1), 1 + hd.length);
    }

    // ════════════ ZP11N (producción real por OP y día) ════════════
    const Z = wb.addWorksheet('ZP11N', {state: 'hidden'});
    {
      const hd = ['Recurso', 'Nombre Recurso', 'Nº sec.', 'Material', 'Descr. Material', 'Orden', 'Estado', 'Total ', 'Cantidad Total', 'Faltante'];
      const w = [9.4, 28.5, 5, 9, 42, 10, 8, 10.5, 12, 10.5];
      hd.forEach((t, i) => {
        Z.getCell(1, i + 1).value = t;
        Z.getColumn(i + 1).width = w[i];
        Z.getCell(1, i + 1).font = font({bold: true});
      });
      for (let d = 0; d < N; d++) {
        const cl = Z.getCell(1, 11 + d);
        cl.value = f(`+GANTT!${L(27 + d)}3`, ser(fechaDia(d)));
        cl.numFmt = 'dd/mm/yyyy';
        cl.font = font({bold: true});
        Z.getColumn(11 + d).width = 12;
      }
      Z.getCell(1, 11 + N).value = 'Piezas';
      let r = 2;
      for (const {m, os} of MQ)
        os.forEach((o, i) => {
          if (o.tipo === 'paro' || !o.op) return;
          const x = C.ord[o.id] || {},
            real = (x.realC || []).map(v => +v || 0),
            tot = sum(real);
          Z.getRow(r).values = [null, m.zpNombre || m.nombre, i + 1, num(o.ref), x.desc || '', num(o.op), '', tot, +o.cajas || 0, Math.max(0, (+o.cajas || 0) - tot), ...real];
          for (let c = 8; c <= 10 + N; c++) Z.getCell(r, c).numFmt = '#,##0';
          r++;
        });
      bordes(Z, 1, 1, Math.max(1, r - 1), 11 + N);
    }

    // ════════════ MATRIZ CAMBIOS (un bloque por máquina; en días) ════════════
    const MZ = wb.addWorksheet('MATRIZ CAMBIOS', {state: 'hidden', views: [{zoomScale: 55}]});
    {
      MZ.getColumn(1).width = 13.8;
      MZ.getColumn(2).width = 14.5;
      MZ.getColumn(3).width = 61.5;
      let r = 2;
      for (const B of MQ) {
        const {m} = B,
          refs = [...new Set(S.catalogo.filter(c => c.maq === m.id).map(c => String(c.ref)))];
        const mz = (S.matriz && S.matriz[m.id]) || {};
        ['Máquina', 'Código', 'Descripción'].forEach((t, i) => {
          MZ.getCell(r, i + 1).value = t;
          MZ.getCell(r, i + 1).font = font({bold: true, size: 12});
        });
        refs.forEach((rf, j) => {
          const cl = MZ.getCell(r, 4 + j);
          cl.value = num(rf);
          cl.fill = fill('FFF8CBAD');
          cl.font = font({size: 12});
          MZ.getColumn(4 + j).width = Math.max(MZ.getColumn(4 + j).width || 0, 12.5);
        });
        if (refs.length) wb.definedNames.add(`'MATRIZ CAMBIOS'!$C$${r}:$${L(3 + refs.length)}$${r}`, 'MC_' + B.nombre);
        const h = r;
        r++;
        for (const rf of refs) {
          MZ.getCell(r, 1).value = m.nombre;
          MZ.getCell(r, 2).value = num(rf);
          MZ.getCell(r, 3).value = (catDe(m, rf) || {}).desc || '';
          refs.forEach((pv, j) => {
            const v = mz[pv + '>' + rf];
            const cl = MZ.getCell(r, 4 + j);
            cl.value = pv === rf ? 0 : v != null ? +v / 1440 : 0;
            cl.numFmt = '[h]:mm';
            if (pv === rf) cl.fill = fill('FF00FFFF');
          });
          r++;
        }
        if (r === h + 1) r++;
        bordes(MZ, h, 1, r - 1, 3 + Math.max(1, refs.length));
        r += 2;
      }
    }

    // ════════════ OPS SAP ════════════
    const OP = wb.addWorksheet('OPS SAP');
    {
      ['Material', 'Descripcion Material', 'ORDEN ', 'Presupuesto', null, 'REF & CJ', 'OP'].forEach((t, i) => {
        OP.getCell(1, i + 1).value = t;
        OP.getCell(1, i + 1).font = font({bold: true});
      });
      [10.8, 41.5, 10, 11, 4, 14, 10.8].forEach((w, i) => (OP.getColumn(i + 1).width = w));
      OP.getCell(1, 6).fill = OP.getCell(1, 7).fill = fill(GRIS05);
      let r = 2;
      for (const {os} of MQ)
        for (const o of os) {
          if (o.tipo === 'paro' || !o.op) continue;
          const x = C.ord[o.id] || {};
          OP.getCell(r, 1).value = num(o.ref);
          OP.getCell(r, 2).value = x.desc || '';
          OP.getCell(r, 3).value = num(o.op);
          OP.getCell(r, 4).value = +o.cajas || 0;
          OP.getCell(r, 4).numFmt = '#,##0';
          OP.getCell(r, 6).value = f(`A${r}&D${r}`, String(o.ref) + String(+o.cajas || 0));
          OP.getCell(r, 7).value = f(`C${r}`, num(o.op));
          OP.getCell(r, 6).fill = OP.getCell(r, 7).fill = fill(GRIS05);
          r++;
        }
      bordes(OP, 1, 1, Math.max(1, r - 1), 4);
      bordes(OP, 1, 6, Math.max(1, r - 1), 7);
    }

    // ════════════ variaciones ════════════
    const VA = wb.addWorksheet('variaciones');
    {
      const hd = ['No.', 'fecha', 'maquina', 'ref', 'Categoria', 'descripcion', 'cant inicial cj', 'ajuste solicitado cj', 'ajuste recibido planta', 'cantidad final cj', 'mes solicita', 'mes impacto', 'op ajuste', 'solicita', 'causa', 'posible', null, 'Comentarios Planta', 'Comentarios Planner Buyer', 'conteo', 'variación total vol', 'var. Aceptada'];
      hd.forEach((t, i) => {
        VA.getCell(1, i + 1).value = t;
        VA.getCell(1, i + 1).font = font({bold: true, size: 12});
      });
      VA.getCell(2, 16).value = 'si';
      VA.getCell(2, 17).value = 'no';
      VA.getCell(2, 20).value = 'conteo';
      VA.getCell(2, 21).value = VA.getCell(2, 22).value = 'und';
      [5, 11, 10, 11, 12, 38, 12, 12, 12, 12, 11, 11, 12, 10, 18, 7, 7, 30, 30, 9, 14, 14].forEach((w, i) => (VA.getColumn(i + 1).width = w));
      let r = 3;
      S.variaciones.forEach((v, k) => {
        const mq = Motor.maqById(v.maq),
          c = Motor.findCat(v.maq, v.ref),
          est = Variaciones.varEstado(v),
          rec = v.real === '' || v.real == null ? null : +v.real;
        VA.getCell(r, 1).value = k + 1;
        VA.getCell(r, 2).value = v.fecha ? ser(Util.parseLocal(v.fecha)) : null;
        VA.getCell(r, 2).numFmt = 'dd/mm/yyyy';
        VA.getCell(r, 3).value = mq ? mq.nombre : v.maq;
        VA.getCell(r, 4).value = num(v.ref);
        VA.getCell(r, 6).value = f(`VLOOKUP(D${r},DATOS!B:C,2,0)`, c ? c.desc : v.desc || '');
        VA.getCell(r, 7).value = +v.ini || 0;
        VA.getCell(r, 8).value = +v.sol || 0;
        VA.getCell(r, 9).value = rec;
        VA.getCell(r, 10).value = f(`+I${r}+G${r}`, (+v.ini || 0) + (rec || 0));
        VA.getCell(r, 11).value = v.mesSol || null;
        VA.getCell(r, 12).value = v.mesImp || null;
        VA.getCell(r, 13).value =
          ((v.ejec && v.ejec.cambios) || [])
            .map(x => x.op)
            .filter(Boolean)
            .join(', ') || null;
        VA.getCell(r, 14).value = v.solicita || null;
        VA.getCell(r, 15).value = v.causa || null;
        if (['aceptada', 'ejecutada', 'historica'].includes(est)) VA.getCell(r, 16).value = 'x';
        else if (est === 'rechazada') VA.getCell(r, 17).value = 'x';
        VA.getCell(r, 18).value = v.comPlanta || null;
        VA.getCell(r, 19).value = v.comPlanner || null;
        VA.getCell(r, 20).value = f(`VLOOKUP(D${r},DATOS!B:H,7,0)`, c ? c.conteo : null);
        VA.getCell(r, 21).value = f(`+H${r}*T${r}`, (+v.sol || 0) * (c ? c.conteo : 0));
        VA.getCell(r, 22).value = f(`+I${r}*T${r}`, (rec || 0) * (c ? c.conteo : 0));
        for (const c2 of [7, 8, 9, 10, 21, 22]) VA.getCell(r, c2).numFmt = '#,##0';
        r++;
      });
      bordes(VA, 1, 1, Math.max(2, r - 1), 22);
    }

    // ════════════ NOVEDADES APP ════════════
    const NV = wb.addWorksheet('NOVEDADES APP');
    {
      ['Fecha', 'Hora', 'Tipo', 'Máquina', 'Detalle'].forEach((t, i) => {
        NV.getCell(1, i + 1).value = t;
        NV.getCell(1, i + 1).font = font({bold: true});
      });
      [12, 8, 16, 14, 110].forEach((w, i) => (NV.getColumn(i + 1).width = w));
      S.log.forEach((e, k) => {
        const d = new Date(e.t);
        const r = k + 2;
        NV.getCell(r, 1).value = ser(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
        NV.getCell(r, 1).numFmt = 'dd/mm/yyyy';
        NV.getCell(r, 2).value = `${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}`;
        NV.getCell(r, 3).value = e.tipo;
        NV.getCell(r, 4).value = e.maq ? (Motor.maqById(e.maq) || {nombre: e.maq}).nombre : '';
        NV.getCell(r, 5).value = e.desc;
      });
      bordes(NV, 1, 1, S.log.length + 1, 5);
    }

    // orden de hojas del estándar: GANTT, MOVIMIENTOS, variaciones, OPS SAP, DATOS, NOVEDADES APP (ZP11N y
    // MATRIZ CAMBIOS ocultas)
    const orden = ['GANTT', 'MOVIMIENTOS', 'variaciones', 'OPS SAP', 'DATOS', 'NOVEDADES APP', 'ZP11N', 'MATRIZ CAMBIOS'];
    wb.worksheets.forEach(ws => (ws.orderNo = orden.indexOf(ws.name)));
    wb.views = [{activeTab: 0}];

    const buf = await wb.xlsx.writeBuffer();
    const n = new Date();
    const nombre = `PROGRAMA DE ${LINE.nombre} ${Estado.mesNombre(S.mes)} - ${Util.pad(n.getDate())}-${Util.pad(n.getMonth() + 1)} ${Util.pad(n.getHours())}h${Util.pad(n.getMinutes())}.xlsx`
      .toUpperCase()
      .replace('.XLSX', '.xlsx')
      .replace(/[\\/:*?"<>|]/g, '');
    Util.download(new Blob([buf], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), nombre);
    Estado.addLog('Descargas', 'Excel descargado: ' + nombre);
    Estado.persist();
    Util.toast('Excel descargado con el formato del programa');
    return X;
  }
}
