/**
 * @modulo datos-sap/mb51.js
 *
 * BD (MB51) de SAP: movimientos de producción → fechas reales de inicio y fin por OP. Lee Excel y .MHTML
 * (página web de SAP), filtrando por almacén.
 *
 * Clase Mb51 — métodos: fechaTip, bdIndex, bdParse, mhtmlSheets, bdFromWorkbook, bdModal
 *
 * Define: _bdIdx
 * Usa:    configuracion-linea.js, excel/actualizar.js, excel/xml-plantilla.js, interfaz/modal.js,
 *         nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/gantt.js, vistas/movimientos.js
 */
'use strict';
class Mb51 {
  /**
   * Texto de ayuda con la fuente de las fechas reales de una orden (BD, estimada o ZP11N) y las fechas de cada
   * fuente.
   */
  static fechaTip(r) {
    const f = d => (d ? Util.fdt(d) : '–');
    return `${r.realSrc2 === 'bd' ? 'Fecha usada: BD (MB51)' : r.realEst ? 'Fecha usada: estimada por la app a partir de la producción diaria' : 'Fecha usada: ZP11N'}&#10;Estimado app: ${f(r.estStart)} → ${f(r.estEnd)}&#10;BD (MB51): ${r.bdStart ? f(r.bdStart) + ' → ' + f(r.bdEnd) : 'sin movimientos'}`;
  }

  /**
   * Índice de la BD por OP: {min: primer movimiento, max: último movimiento (serial con hora), q: cantidad
   * total, n: número de movimientos}. Se reconstruye solo cuando la BD cambia.
   */
  static bdIndex() {
    // por OP: primera y última fecha+hora, suma de cantidad
    const B = S.bd;
    const k = B ? B.rows.length + '|' + (B.v || 0) : '';
    if (k === _bdKey) return _bdIdx;
    _bdKey = k;
    _bdIdx = {};
    if (!B) return _bdIdx;
    for (const r of B.rows) {
      const op = Motor.opKey(r[3]);
      if (!op) continue;
      const t = r[13];
      if (typeof t !== 'number') continue;
      const x = (_bdIdx[op] = _bdIdx[op] || {min: t, max: t, q: 0, n: 0});
      if (t < x.min) x.min = t;
      if (t > x.max) x.max = t;
      x.q += +r[5] || 0;
      x.n++;
    }
    return _bdIdx;
  }

  /**
   * Lee una MB51 exportada de SAP: busca la fila de encabezado (con "Orden" y una columna de fecha), ubica cada
   * columna por su nombre (acepta las variantes de nombre de SAP) y convierte cada fila con OP numérica al
   * arreglo de 14 posiciones.
   * Fecha + hora = columna "Fecha/hora" si existe; si no, fecha + fracción de la hora.
   * @returns {{rows, mn, mx}} (primera y última fecha) o {{error}}
   */
  static bdParse(rows) {
    const nn = v => Util.normName(v == null ? '' : String(v)).replace(/[^A-Z0-9]/g, '');
    const hi = rows.findIndex(r => r && r.some(x => nn(x) === 'ORDEN') && r.some(x => /^FECHA/.test(nn(x))));
    if (hi < 0)
      return {error: 'No se encontró el encabezado del MB51 (columnas “Fecha doc.”, “Orden”, “Ctd.en UME”…).'};
    const H = rows[hi].map(nn);
    const c = (...l) => H.findIndex(h => l.some(x => h === x || h.startsWith(x)));
    const iF = c('FECHADOC', 'FECHADECONTABILIZACION', 'FECHACONTAB', 'FECHA'),
      iH = c('HORA', 'HORADEENTRADA', 'HORAENTRADA'),
      iMat = c('MATERIAL'),
      iO = c('ORDEN'),
      iT = c('TEXTOBREVEDEMATERIAL', 'TEXTOBREVE', 'DESCRIPCION'),
      iQ = c('CTDENUME', 'CANTIDAD', 'CTD'),
      iR = c('REFERENCIA'),
      iCM = c('CMV', 'CLASEDEMOVIMIENTO'),
      iA = c('ALM', 'ALMACEN'),
      iD = c('DOCMAT', 'DOCUMENTODEMATERIAL', 'DOCUMENTOMATERIAL'),
      iU = c('USUARIO', 'NOMBREDELUSUARIO'),
      iRs = H.findIndex(h => h.includes('RESERVA')),
      iCC = c('CECOSTE', 'CENTRODECOSTE'),
      iFH = c('FECHAHORA');
    if (iO < 0 || iF < 0) return {error: 'Faltan las columnas “Orden” o “Fecha doc.”'};
    const toSer = v => {
      if (typeof v === 'number') return v;
      if (v instanceof Date) return XmlPlantilla.toSerial(v);
      const d = Util.parseDateAny(v);
      return d ? XmlPlantilla.toSerial(d) : null;
    };
    const hFrac = v => {
      if (typeof v === 'number') return v % 1;
      if (v instanceof Date) return (v.getHours() * 3600 + v.getMinutes() * 60 + v.getSeconds()) / 86400;
      const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(v || ''));
      return m ? (+m[1] * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400 : 0;
    };
    const out = [];
    let mn = null,
      mx = null;
    for (const r of rows.slice(hi + 1)) {
      if (!r) continue;
      const op = Motor.opKey(r[iO]);
      if (!op || !/^\d+$/.test(op)) continue;
      const f = toSer(r[iF]);
      if (f == null) continue;
      const fd0 = Math.floor(f),
        h = iH >= 0 ? hFrac(r[iH]) : 0;
      // fecha + hora: la columna "Fecha/hora" si es válida (serial > 40000 ≈ año 2009); si no, fecha + hora
      const fh = iFH >= 0 && typeof toSer(r[iFH]) === 'number' && toSer(r[iFH]) > 40000 ? toSer(r[iFH]) : fd0 + h;
      const g = i => (i >= 0 ? (r[i] == null ? '' : r[i]) : '');
      out.push([
        fd0,
        h,
        XmlPlantilla.numOrStr(g(iMat)),
        +op,
        String(g(iT)).trim(),
        Util.parseNum(g(iQ)) || 0,
        g(iR),
        String(g(iCM)).trim(),
        g(iA),
        g(iD),
        g(iU),
        g(iRs),
        g(iCC),
        fh
      ]);
      if (mn == null || fd0 < mn) mn = fd0;
      if (mx == null || fd0 > mx) mx = fd0;
    }
    if (!out.length) return {error: 'El archivo no trae movimientos con orden y fecha.'};
    return {rows: out, mn, mx};
  }

  /**
   * SAP exporta la MB51 y la ZP11N como "Página web de un solo archivo" (.MHTML). Esta función:
   *   1. separa las partes del archivo MIME (por el "boundary");
   *   2. decodifica las partes HTML (quoted-printable o base64) con su juego de caracteres;
   *   3. convierte cada <table> en filas, respetando las celdas combinadas (colspan).
   * @returns lista de tablas (filas × celdas), o null si el archivo no es HTML/MHTML
   */
  static mhtmlSheets(buf) {
    const u8 = new Uint8Array(buf);
    const head = new TextDecoder('latin1').decode(u8.slice(0, 2000));
    const isM = /MIME-Version|multipart\/related/i.test(head),
      isH = /<html|<table/i.test(head);
    if (!isM && !isH) return null;
    const txt = new TextDecoder('latin1').decode(u8);
    let parts = [];
    if (isM) {
      const bm = /boundary="?([^"\r\n;]+)"?/i.exec(txt);
      const B = bm ? '--' + bm[1] : null;
      const raw = B ? txt.split(B) : [txt];
      for (const p of raw) {
        const k = p.search(/\r?\n\r?\n/);
        if (k < 0) continue;
        const hdr = p.slice(0, k),
          body = p.slice(k).replace(/^\s+/, '');
        if (!/text\/html/i.test(hdr)) continue;
        let html = body;
        if (/quoted-printable/i.test(hdr)) {
          const bytes = [];
          const b2 = body.replace(/=\r?\n/g, '');
          for (let i = 0; i < b2.length; i++) {
            const ch = b2[i];
            if (ch === '=' && /^[0-9A-F]{2}$/i.test(b2.substr(i + 1, 2))) {
              bytes.push(parseInt(b2.substr(i + 1, 2), 16));
              i += 2;
            } else bytes.push(b2.charCodeAt(i) & 255);
          }
          const cs = (/charset="?([\w-]+)/i.exec(hdr) || [])[1] || 'windows-1252';
          let dec;
          try {
            dec = new TextDecoder(/ascii/i.test(cs) ? 'windows-1252' : cs);
          } catch (e) {
            dec = new TextDecoder('windows-1252');
          }
          html = dec.decode(new Uint8Array(bytes));
        } else if (/base64/i.test(hdr)) {
          try {
            html = new TextDecoder('utf-8').decode(
              Uint8Array.from(atob(body.replace(/\s/g, '')), c => c.charCodeAt(0))
            );
          } catch (e) {
            continue;
          }
        }
        if (/<table/i.test(html)) parts.push(html);
      }
    } else parts = [txt];
    const sheets = [];
    for (const html of parts) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      for (const t of doc.querySelectorAll('table')) {
        const rows = [...t.rows].map(tr =>
          [...tr.cells].flatMap(td => {
            const v = td.textContent.replace(/\s+/g, ' ').trim();
            const n = Math.max(1, +td.colSpan || 1);
            return [v === '' ? null : v, ...Array(n - 1).fill(null)];
          })
        );
        if (rows.some(r => r.filter(x => x != null).length > 2)) sheets.push(rows);
      }
    }
    return sheets.length ? sheets : null;
  }

  /**
   * Toma la hoja "BD" o "BD MB51" del Excel importado, solo con los movimientos del horizonte del programa (una
   * semana antes y una después).
   */
  static bdFromWorkbook(wb, st) {
    // hoja BD / BD MB51 del Excel importado (solo movimientos del horizonte del programa)
    const k = wb.SheetNames.find(x => /^BD( MB51)?$/i.test(x.trim()));
    if (!k) return {rows: [], cargas: []};
    const res = Mb51.bdParse(XLSX.utils.sheet_to_json(wb.Sheets[k], {header: 1, raw: true, defval: null}));
    if (res.error) return {rows: [], cargas: []};
    // rango: desde una semana antes del inicio hasta una semana después del fin del programa
    const a = XmlPlantilla.toSerial(Util.parseLocal(st.inicio)) - 7,
      b = a + 7 + st.dias + 7;
    const rows = res.rows.filter(r => r[0] >= a && r[0] <= b);
    return {
      rows,
      cargas: rows.length
        ? [{archivo: 'Hoja ' + k + ' del Excel', fecha: Util.fdt(new Date()), n: rows.length, rango: '', modo: 'todo'}]
        : [],
      v: 1
    };
  }

  /**
   * Ventana "Actualizar BD (MB51)": lee un Excel o .MHTML, filtra por almacén (propone el de la línea) y
   * reemplaza toda la BD o solo el rango de fechas del archivo.
   */
  static async bdModal() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.xlsx,.xls,.xlsm,.csv,.txt,.mhtml,.mht,.htm,.html';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      try {
        Util.toast('Leyendo ' + file.name + '…', 2000);
        const buf = await file.arrayBuffer();
        const MH = Mb51.mhtmlSheets(buf);
        const mats =
          MH ||
          (() => {
            const wb = XLSX.read(buf, {type: 'array', cellDates: true});
            return wb.SheetNames.map(sn =>
              XLSX.utils.sheet_to_json(wb.Sheets[sn], {header: 1, raw: true, defval: null})
            );
          })();
        let res = null;
        for (const rr of mats) {
          const x = Mb51.bdParse(rr);
          if (!x.error) {
            res = x;
            break;
          }
          res = res || x;
        }
        if (res.error)
          return Modal.modal({
            title: 'Actualizar BD (MB51)',
            ok: null,
            cancel: 'Cerrar',
            body: `<div class="note warn">${Util.esc(res.error)}</div>`
          });
        // almacén de la línea (Absorbentes 255, Wipes 282; Tampones por confirmar): se puede filtrar el MB51 por almacén
        const ALM = {ABSORBENTES: '255', WIPES: '282'};
        const almC = {};
        for (const r of res.rows) {
          const a = String(r[8] ?? '').trim() || '(vacío)';
          almC[a] = (almC[a] || 0) + 1;
        }
        const almDef = S.bdAlm != null ? S.bdAlm : ALM[LINE.tipo] && almC[ALM[LINE.tipo]] ? ALM[LINE.tipo] : '';
        const almOtros = ALM[LINE.tipo] && !almC[ALM[LINE.tipo]];
        const B = S.bd || {rows: [], cargas: []};
        const inRange = r => r[0] >= res.mn && r[0] <= res.mx;
        const ops = new Set(res.rows.map(r => Motor.opKey(r[3])));
        const prog = new Set(S.ordenes.filter(o => o.op).map(o => Motor.opKey(o.op)));
        const nProg = [...ops].filter(o => prog.has(o)).length;
        Modal.modal({
          title: 'Actualizar BD (MB51) · ' + Util.esc(Estado.mesNombre(S.mes)),
          ok: 'Actualizar BD',
          wide: true,
          body: `
          <div class="kpis"><div class="kpi"><div class="k">Movimientos</div><div class="v">${Util.n0(res.rows.length)}</div><div class="s">${Util.fd(Util.serialToLocal(res.mn))} – ${Util.fd(Util.serialToLocal(res.mx))}</div></div>
            <div class="kpi"><div class="k">Órdenes en el archivo</div><div class="v">${ops.size}</div><div class="s">${nProg} están en el programa</div></div>
            <div class="kpi"><div class="k">BD actual</div><div class="v">${Util.n0(B.rows.length)}</div><div class="s">${B.rows.filter(inRange).length} en esas fechas</div></div></div>
          <div class="fld" style="margin-top:12px"><label>Almacén</label><select class="inp" id="bdAlm" style="width:auto"><option value="">Todos (${Util.n0(res.rows.length)} movimientos)</option>${Object.entries(
            almC
          )
            .sort((a, b) => b[1] - a[1])
            .map(
              ([a, n]) =>
                `<option value="${Util.esc(a)}" ${almDef === a ? 'selected' : ''}>${Util.esc(a)}${ALM[LINE.tipo] === a ? ' · ' + Util.esc(LINE.nombre) : ''} (${Util.n0(n)})</option>`
            )
            .join('')}</select>
            <div class="hint">${almOtros ? `<b>Ojo:</b> este archivo no trae movimientos del almacén ${ALM[LINE.tipo]} (${Util.esc(LINE.nombre)}); trae ${Object.keys(almC).map(Util.esc).join(', ')}. ` : ''}La app solo usa los movimientos de las OP del programa, así que el filtro es opcional.</div></div>
          <div class="fld" style="margin-top:12px"><label>Cómo combinar</label><select class="inp" id="bdModo"><option value="fechas" selected>Actualizar solo las fechas que trae el archivo (recomendado)</option><option value="todo">Reemplazar toda la BD</option></select>
            <div class="hint">La BD da la fecha y hora real de inicio (primer movimiento) y fin (último movimiento) de cada OP, igual que la tabla dinámica del Excel. Con eso se calcula el Schedule adherence por tiempo y las fechas reales del Gantt; al descargar el Excel se escribe en la hoja ${LINE.tipo === 'ABSORBENTES' ? '“BD”' : '“BD MB51”'}.</div></div>`,
          onOk: ov => {
            const modo = Util.$('#bdModo', ov).value,
              alm = Util.$('#bdAlm', ov).value;
            if (alm) {
              res.rows = res.rows.filter(r => (String(r[8] ?? '').trim() || '(vacío)') === alm);
              if (!res.rows.length) return Util.toast('No hay movimientos de ese almacén');
            }
            S.bdAlm = alm;
            Estado.mutate(
              () => {
                // modo "rango": se conservan los movimientos fuera de las fechas del archivo nuevo
                const keep = modo === 'todo' ? [] : B.rows.filter(r => !inRange(r));
                S.bd = {
                  rows: keep.concat(res.rows).sort((a, b) => a[13] - b[13]),
                  cargas: (B.cargas || []).concat([
                    {
                      archivo: file.name,
                      fecha: Util.fdt(new Date()),
                      n: res.rows.length,
                      rango: Util.fd(Util.serialToLocal(res.mn)) + ' – ' + Util.fd(Util.serialToLocal(res.mx)),
                      modo
                    }
                  ]),
                  v: (B.v || 0) + 1
                };
              },
              'BD actualizada',
              {
                log: {
                  tipo: 'BD MB51',
                  desc: `BD actualizada con ${file.name}: ${Util.n0(res.rows.length)} movimientos (${Util.fd(Util.serialToLocal(res.mn))} – ${Util.fd(Util.serialToLocal(res.mx))}), ${ops.size} OP · ${modo === 'todo' ? 'reemplazó toda la BD' : 'actualizó esas fechas'}`
                }
              }
            );
          }
        });
      } catch (e) {
        console.error(e);
        Util.toast('No se pudo leer el archivo: ' + e.message, 5000);
      }
    };
    inp.click();
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * BD (MB51): FECHAS REALES DE INICIO Y FIN POR OP
 *    La MB51 de SAP lista los movimientos de material. Cada notificación de producción de una OP es una fila
 *    con fecha y hora. Para cada OP:
 *       inicio real = primer movimiento        fin real = último movimiento        cantidad = suma
 *    Cada movimiento se guarda como arreglo de 14 posiciones:
 *       [0] fecha (serial de Excel, entero)   [1] hora (fracción de día)
 *                                             [2] material   [3] OP   [4] texto   [5] cantidad
 *       [6] referencia   [7] clase de movimiento   [8] almacén   [9] doc. material   [10] usuario   [11] reserva
 *       [12] centro de coste   [13] fecha + hora (serial con decimales)
 *    Se filtra por el almacén de la línea: Absorbentes 255, Wipes 282 (Tampones por confirmar).
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Índice de la BD por OP (en memoria) y la clave con la que se armó (para no rehacerlo si no cambió). */
let _bdIdx = {},
  _bdKey = '';
