/**
 * js/vistas/reporte-cdi.js
 *
 * Clase ReporteCdi: programado al CDI.
 */
'use strict';

class ReporteCdi {
  /**
   * Matriz del reporte CDI: kg programados por máquina → referencia → día (del plan diario simulado de cada
   * orden), con totales.
   */
  static cdiMP() {
    const mend = Interfaz.D(ST.month_end);
    const days = Gantt.ganttDays().filter(d => d < new Date(mend.getFullYear(), mend.getMonth(), mend.getDate()));
    const dk = days.map(Interfaz.dayKey);
    const maqs = ST.machines.map(m => {
      const refs = {};
      for (const o of m.active) {
        const k = String(o.ref);
        const g = (refs[k] = refs[k] || {ref: o.ref, desc: o.desc || '', ops: [], d: dk.map(() => 0)});
        if (o.op_sap && !g.ops.includes(o.op_sap)) g.ops.push(o.op_sap);
        dk.forEach((x, i) => {
          g.d[i] += +(o.daily && o.daily[x]) || 0;
        });
      }
      const list = Object.values(refs).filter(g => g.d.some(v => v > 0.5));
      const d = dk.map((_, i) => list.reduce((s, g) => s + g.d[i], 0));
      return {m, d, refs: list};
    });
    const tot = dk.map((_, i) => maqs.reduce((s, x) => s + x.d[i], 0));
    return {days, dk, maqs, tot};
  }

  /** Hoja Reporte CDI. */
  static renderCdi() {
    V.cdi = V.cdi || {det: true};
    const C = ReporteCdi.cdiMP(),
      det = V.cdi.det,
      sum = a => a.reduce((s, v) => s + v, 0),
      f = v => (Math.abs(v) < 0.5 ? '' : Interfaz.fmtN(v));
    Interfaz.$('#toolbar').innerHTML =
      `<label><input type="checkbox" id="cdiDet" ${det ? 'checked' : ''}> Detalle por referencia</label>
      <span class="grow"></span><span class="muted small">Kilos programados por día y máquina · se actualiza con cada cambio del programa</span>
      <button id="cdiXls" class="primary">⤓ Descargar reporte (Excel)</button>`;
    Interfaz.$('#cdiDet').onchange = e => {
      V.cdi.det = e.target.checked;
      Interfaz.render();
    };
    Interfaz.$('#cdiXls').onclick = () => ReporteCdi.cdiDownloadMP();
    const we = d => (d.getDay() === 0 ? 'we' : '');
    const head = `<thead><tr class="cols"><th class="sticky" style="left:0;min-width:240px;text-align:left">Máquina${det ? ' / referencia' : ''}</th>${C.days.map(d => `<th class="day ${we(d)}">${DIA[d.getDay()]}<br>${d.getDate()}-${MES[d.getMonth()]}</th>`).join('')}<th class="num">Total kg</th></tr></thead>`;
    let body = '';
    for (const x of C.maqs) {
      body += `<tr class="cdi-m"><td class="sticky" style="left:0"><b>${Interfaz.esc(x.m.name)}</b></td>${x.d.map((v, i) => `<td class="num ${we(C.days[i])}">${f(v)}</td>`).join('')}<td class="num"><b>${f(sum(x.d))}</b></td></tr>`;
      if (det)
        for (const g of x.refs)
          body += `<tr><td class="sticky" style="left:0;padding-left:22px" title="${Interfaz.esc(g.desc)}${g.ops.length ? ' · OP ' + g.ops.join(', ') : ''}"><b>${Interfaz.esc(g.ref)}</b> <span class="muted">${Interfaz.esc(g.desc.slice(0, 36))}</span></td>${g.d.map((v, i) => `<td class="num ${we(C.days[i])}">${f(v)}</td>`).join('')}<td class="num">${f(sum(g.d))}</td></tr>`;
    }
    body += `<tr class="cdi-t"><td class="sticky" style="left:0"><b>TOTAL</b></td>${C.tot.map(v => `<td class="num"><b>${f(v)}</b></td>`).join('')}<td class="num"><b>${f(sum(C.tot))}</b></td></tr>`;
    Interfaz.$('#sheet').innerHTML =
      `<div class="mach"><div class="scroller" data-id="cdi"><table class="xl cdi">${head}<tbody>${body}</tbody></table></div></div>`;
  }

  // libro .xlsx mínimo (sin librerías): filas = arrays de {v, s}; s: 0 normal, 1 encabezado, 2 número, 3 fila máquina, 4 total, 5 número fila máquina, 6 número total
  static async xlsxMini(sheetName, rows, widths, merges) {
    const xe = t =>
      String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const sd = rows
      .map(
        (r, i) =>
          `<row r="${i + 1}">${r
            .map((c, j) => {
              if (c == null || c.v == null || c.v === '')
                return c && c.s ? `<c r="${Util.colLetter(j + 1)}${i + 1}" s="${c.s}"/>` : '';
              const ref = `${Util.colLetter(j + 1)}${i + 1}`;
              return typeof c.v === 'number'
                ? `<c r="${ref}" s="${c.s || 0}"><v>${Math.round(c.v * 100) / 100}</v></c>`
                : `<c r="${ref}" s="${c.s || 0}" t="inlineStr"><is><t xml:space="preserve">${xe(c.v)}</t></is></c>`;
            })
            .join('')}</row>`
      )
      .join('');
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"><pane xSplit="${widths.frozenX || 0}" ySplit="${widths.frozenY || 0}" topLeftCell="${Util.colLetter((widths.frozenX || 0) + 1)}${(widths.frozenY || 0) + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>${widths.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sd}</sheetData>${merges && merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}</worksheet>`;
    const b =
      '<border><left style="thin"><color rgb="FFD5DAE1"/></left><right style="thin"><color rgb="FFD5DAE1"/></right><top style="thin"><color rgb="FFD5DAE1"/></top><bottom style="thin"><color rgb="FFD5DAE1"/></bottom></border>';
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>
  <fonts count="4"><font><sz val="9"/><name val="Calibri"/></font><font><b/><sz val="9"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="9"/><name val="Calibri"/></font><font><b/><sz val="13"/><color rgb="FF00005A"/><name val="Calibri"/></font></fonts>
  <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF00005A"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF0FA"/></patternFill></fill></fills>
  <borders count="2"><border/>${b}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="0" fontId="2" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="164" fontId="2" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="164" fontId="1" fillId="2" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const files = {
      '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
      '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xe(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      'xl/worksheets/sheet1.xml': sheet,
      'xl/styles.xml': styles
    };
    // zip "stored" (sin compresión)
    const parts = [],
      central = [];
    let off = 0;
    for (const [name, txt] of Object.entries(files)) {
      const nb = TE.encode(name),
        data = TE.encode(txt),
        crc = Util.crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(8, 0, true);
      h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true);
      h.setUint32(22, data.length, true);
      h.setUint16(26, nb.length, true);
      parts.push(new Uint8Array(h.buffer), nb, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true);
      c.setUint16(28, nb.length, true);
      c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), nb);
      off += 30 + nb.length + data.length;
    }
    const csz = central.reduce((s, u) => s + u.length, 0),
      n = Object.keys(files).length;
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, n, true);
    e.setUint16(10, n, true);
    e.setUint32(12, csz, true);
    e.setUint32(16, off, true);
    return [...parts, ...central, new Uint8Array(e.buffer)];
  }

  /** Descarga el reporte CDI en Excel (armado a mano, sin librerías). */
  static async cdiDownloadMP() {
    const C = ReporteCdi.cdiMP(),
      sum = a => a.reduce((s, v) => s + v, 0),
      N = C.days.length;
    const mes = MES[C.days[0].getMonth()] + ' ' + C.days[0].getFullYear();
    const rows = [
      [{v: `REPORTE PROGRAMADO AL CDI · MATERIAS PRIMAS · ${mes.toUpperCase()} (kg)`, s: 7}],
      [{v: `Generado el ${new Date().toLocaleString('es-CO')}`}],
      [
        {v: 'MÁQUINA', s: 1},
        {v: 'REFERENCIA', s: 1},
        {v: 'DESCRIPCIÓN', s: 1},
        ...C.days.map(d => ({v: `${DIA[d.getDay()]} ${d.getDate()}-${MES[d.getMonth()]}`, s: 1})),
        {v: 'TOTAL KG', s: 1}
      ]
    ];
    for (const x of C.maqs) {
      rows.push([{v: x.m.name, s: 3}, {v: '', s: 3}, {v: '', s: 3}, ...x.d.map(v => ({v, s: 5})), {v: sum(x.d), s: 5}]);
      for (const g of x.refs)
        rows.push([
          {v: x.m.name},
          {v: /^\d+$/.test(String(g.ref)) ? +g.ref : g.ref},
          {v: g.desc},
          ...g.d.map(v => ({v: v > 0.5 ? v : null, s: 2})),
          {v: sum(g.d), s: 2}
        ]);
    }
    rows.push([
      {v: 'TOTAL', s: 4},
      {v: '', s: 4},
      {v: '', s: 4},
      ...C.tot.map(v => ({v, s: 6})),
      {v: sum(C.tot), s: 6}
    ]);
    const parts = await ReporteCdi.xlsxMini(
      'Programado CDI',
      rows,
      {cols: [20, 12, 40, ...Array(N).fill(10), 13], frozenX: 3, frozenY: 3},
      []
    );
    const name = `Programado_CDI_MateriasPrimas_${MES[C.days[0].getMonth()]}${C.days[0].getFullYear()}.xlsx`;
    Interfaz.download(parts, name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    Interfaz.toast('Reporte descargado: ' + name);
  }
}
