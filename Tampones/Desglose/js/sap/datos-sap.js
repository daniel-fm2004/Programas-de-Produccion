/**
 * js/sap/datos-sap.js
 *
 * Clase DatosSap: datos de SAP. MB51 (fechas reales por OP) y ZP11N (producción real): carga, verificación
 * y lista de archivos cargados.
 */
'use strict';

class DatosSap {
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
      if (v instanceof Date) return ExportarExcel.toSerial(v);
      const d = Util.parseDateAny(v);
      return d ? ExportarExcel.toSerial(d) : null;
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
        ExportarExcel.numOrStr(g(iMat)),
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
    const res = DatosSap.bdParse(XLSX.utils.sheet_to_json(wb.Sheets[k], {header: 1, raw: true, defval: null}));
    if (res.error) return {rows: [], cargas: []};
    // rango: desde una semana antes del inicio hasta una semana después del fin del programa
    const a = ExportarExcel.toSerial(Util.parseLocal(st.inicio)) - 7,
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
        const MH = DatosSap.mhtmlSheets(buf);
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
          const x = DatosSap.bdParse(rr);
          if (!x.error) {
            res = x;
            break;
          }
          res = res || x;
        }
        if (res.error)
          return Interfaz.modal({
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
        Interfaz.modal({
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

  /** Valores distintos de la columna de máquina/recurso del archivo, con cuántas filas tiene cada uno. */
  static zpMachineValues(hdr, data, map) {
    const i = map.maquina ? hdr.indexOf(map.maquina) : -1;
    if (i < 0) return [];
    const seen = new Map();
    for (const r of data) {
      const v = r[i];
      if (v == null || String(v).trim() === '') continue;
      const k = Util.normName(v);
      if (!seen.has(k)) seen.set(k, {name: String(v).trim(), n: 0});
      seen.get(k).n++;
    }
    return [...seen.entries()].map(([k, x]) => ({key: k, name: x.name, n: x.n}));
  }

  /** Igual que zpMachineValues, para la ZP11N "por días" (a partir de la información de cada OP). */
  static zpMachineValuesInfo(info) {
    const seen = new Map();
    for (const x of info) {
      if (!x.maqKey) continue;
      if (!seen.has(x.maqKey)) seen.set(x.maqKey, {name: x.maq, n: 0});
      seen.get(x.maqKey).n++;
    }
    return [...seen.entries()].map(([k, x]) => ({key: k, name: x.name, n: x.n}));
  }

  /**
   * Propone a qué máquina corresponde cada recurso de SAP, en este orden:
   *   1. la elección anterior del usuario;
   *   2. el nombre en la ZP11N configurado en la máquina;
   *   3. en Tampones, por orden de aparición: el primer recurso "TAMPONES" = KOALA 1, el siguiente = KOALA 2…
   */
  static zpDefaultMachineMap(vals, prev) {
    const mm = {},
      used = new Set();
    for (const v of vals) {
      // 1) elección previa, 2) nombre configurado en la máquina
      let id =
        prev && prev[v.key] !== undefined ? prev[v.key] : S.zpMaqMap[v.key] !== undefined ? S.zpMaqMap[v.key] : null;
      if (id == null) {
        const m = S.maquinas.find(m => m.zpNombre && Util.normName(m.zpNombre) === v.key);
        if (m) id = m.id;
      }
      if (id != null) {
        mm[v.key] = id;
        if (id) used.add(id);
      }
    }
    for (const v of vals) {
      // 3) por orden de aparición: la primera "tampones" = KOALA 1, la siguiente = KOALA 2…
      if (mm[v.key] !== undefined) continue;
      if (LINE.tipo === 'TAMPONES' && /TAMPON/.test(v.key)) {
        const m = S.maquinas.find(m => !used.has(m.id));
        mm[v.key] = m ? m.id : '';
        if (m) used.add(m.id);
      } else mm[v.key] = '';
    }
    return mm;
  }

  /** Primera hoja de un libro como matriz de filas. */
  static readSheetMatrix(wb) {
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, {header: 1, raw: true, defval: null, blankrows: false});
  }

  /** Fila de encabezado: la que más columnas reconocidas (ZP_FIELDS) tiene entre las primeras 25. */
  static detectHeader(rows) {
    let best = 0,
      bi = 0;
    for (let i = 0; i < Math.min(25, rows.length); i++) {
      const r = rows[i] || [];
      let sc = 0;
      for (const [, , re] of ZP_FIELDS) if (r.some(c => typeof c === 'string' && re.test(c.trim()))) sc++;
      if (sc > best) {
        best = sc;
        bi = i;
      }
    }
    return bi;
  }

  /**
   * Propone qué columna del archivo corresponde a cada campo (usa la elección anterior si la columna sigue
   * existiendo).
   */
  static guessMap(hdr, prev) {
    const map = {};
    for (const [k, , re] of ZP_FIELDS) {
      if (prev && prev[k] && hdr.includes(prev[k])) {
        map[k] = prev[k];
        continue;
      }
      let cands = hdr.filter(h => h && re.test(String(h).trim()));
      if (k === 'fecha' && cands.length > 1)
        cands.sort((a, b) => (/contab|notif|doc|fin/i.test(b) ? 1 : 0) - (/contab|notif|doc|fin/i.test(a) ? 1 : 0));
      if (k === 'cantidad' && cands.length > 1)
        cands.sort(
          (a, b) =>
            (/buena|notif|ctd\.?\s*en|cantidad$/i.test(b) ? 1 : 0) -
            (/buena|notif|ctd\.?\s*en|cantidad$/i.test(a) ? 1 : 0)
        );
      if (k === 'fecha') cands = cands.filter(h => !/hora/i.test(h) || /\+/.test(h));
      map[k] = cands[0] || '';
    }
    return map;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 2. CARGA DEL ARCHIVO
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Abre el selector de archivo de la ZP11N. */
  static zpModal() {
    Util.$('#fileZP').value = '';
    Util.$('#fileZP').click();
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 3. FORMATO "POR DÍAS" Y CONCILIACIÓN CON EL PROGRAMA
   *    La ZP11N de planta suele venir "a lo ancho": una fila por OP con una columna por día (dd.mm.aaaa) y
   *    datos de la OP (material, recurso, secuencia, cantidad total, total producido, estado). Se convierte "a
   *    lo largo": una fila por OP y día. Con la SECUENCIA de SAP se concilia el programa: OP faltantes, OP
   *    nuevas, OP que ya no están y orden distinto.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Convierte la ZP11N "por días" (una columna por fecha) en filas [OP, material, máquina, fecha, cantidad] y
   * arma la información de cada OP (secuencia, totales, estado, encabezado).
   * @returns {{hdr, data, info}} o null si el archivo no tiene ese formato (menos de 5 columnas de fecha)
   */
  static zpWideToLong(rows) {
    const isDateHdr = v => typeof v === 'string' && /^\s*\d{1,2}[./-]\d{1,2}[./-]\d{4}/.test(v);
    let hi = -1;
    for (let i = 0; i < Math.min(25, rows.length); i++)
      if ((rows[i] || []).filter(isDateHdr).length >= 5) {
        hi = i;
        break;
      }
    if (hi < 0) return null;
    const H = rows[hi].map(c => (c == null ? '' : String(c).trim()));
    const find = re => H.findIndex(h => re.test(h));
    const iO = find(/^orden/i),
      iM = find(/^material$/i),
      iD = find(/descrip/i),
      iN = find(/nombre\s*recurso/i),
      iR = find(/^recurso$/i),
      iS = find(/secuencia/i),
      iT = find(/cantidad\s*total/i),
      iP = find(/total\s*producido/i),
      iE = find(/^estado/i),
      iMP = find(/millones/i);
    if (iO < 0) return null;
    const dcols = H.map((h, i) =>
      isDateHdr(h) ? {i, d: Util.parseDateAny(h.replace(/\(.*\)/, '').trim())} : null
    ).filter(Boolean);
    const hdr = ['Orden', 'Material', 'Máquina', 'Fecha', 'Cantidad'];
    const data = [],
      info = [];
    const clean = v => (v == null ? '' : String(v).trim().replace(/\.0+$/, ''));
    for (const r of rows.slice(hi + 1)) {
      const op = Motor.opKey(clean(r[iO]));
      if (!op || !/^\d+$/.test(op)) continue; // las filas de subtotal no tienen OP
      const maq = clean(iN >= 0 && r[iN] ? r[iN] : iR >= 0 ? r[iR] : '');
      const ref = clean(iM >= 0 ? r[iM] : '');
      let nd = 0;
      for (const c of dcols) {
        const v = Util.parseNum(r[c.i]);
        if (v && !isNaN(v) && c.d) {
          data.push([op, ref, maq, c.d, v]);
          if (v > 0) nd++;
        }
      }
      info.push({
        head: r
          .slice(0, dcols.length ? dcols[0].i : 10)
          .map(v =>
            v == null
              ? ''
              : typeof v === 'number'
                ? v
                : /^\d+(\.0+)?$/.test(String(v).trim())
                  ? +String(v).trim()
                  : String(v).trim()
          ),
        op,
        ref,
        desc: iD >= 0 ? clean(r[iD]) : '',
        maq,
        maqKey: Util.normName(maq),
        seq: iS >= 0 ? +r[iS] || 0 : 0,
        total: iT >= 0 ? +r[iT] || 0 : null,
        prod: iP >= 0 ? +r[iP] || 0 : null,
        estado: iE >= 0 ? clean(r[iE]) : '',
        mp: iMP >= 0 ? Util.parseNum(r[iMP]) || 0 : 0,
        nd
      });
    }
    return {
      hdr,
      data,
      info,
      dias: dcols.length,
      d0: dcols[0] && dcols[0].d,
      d1: dcols.length && dcols[dcols.length - 1].d
    };
  }

  /**
   * Compara la secuencia de SAP con el programa, máquina por máquina:
   *   ok      OP que ya están en el programa
   *   props   órdenes del programa SIN OP que coinciden en referencia → se propone asignarles la OP de SAP
   *   qty     OP cuya cantidad total en SAP difiere de las cajas programadas (solo informativo)
   *   nuevas  OP de SAP que no están en el programa → se pueden agregar
   *   quitar  órdenes del programa con OP que ya no aparecen en SAP
   *   orden   máquinas donde el orden de las OP no coincide con la secuencia de SAP
   */
  static zpReconcile(info, mmap) {
    const props = [],
      qty = [],
      nuevas = [],
      quitar = [],
      orden = [],
      ok = [];
    if (!info) return {props, qty, nuevas, quitar, orden, ok, maqs: []};
    const zpOps = new Set(info.map(x => x.op));
    const maqs = [];
    for (const m of S.maquinas) {
      const zl = info
        .filter(x => mmap[x.maqKey] === m.id && x.seq >= 0 && x.seq < 999)
        .sort((a, b) => (a.seq || 998) - (b.seq || 998));
      if (!zl.length) continue;
      maqs.push(m.id);
      const pl = S.ordenes.filter(o => o.maq === m.id && o.tipo !== 'paro');
      const used = new Set(),
        match = [];
      for (const z of zl) {
        const has = pl.find(o => Motor.opKey(o.op) === z.op);
        if (has) {
          used.add(has.id);
          match.push({o: has, z});
          ok.push({o: has, z});
          if (z.total != null && Math.abs(z.total - (+has.cajas || 0)) > 0.5) qty.push({o: has, z});
          continue;
        }
        const free = o => !used.has(o.id) && String(o.ref) === z.ref && (!o.op || !zpOps.has(Motor.opKey(o.op)));
        const o = z.seq > 0 && pl[z.seq - 1] && free(pl[z.seq - 1]) ? pl[z.seq - 1] : pl.find(free);
        if (!o) {
          if (!S.ordenes.some(x => Motor.opKey(x.op) === z.op)) nuevas.push(z);
          continue;
        }
        used.add(o.id);
        match.push({o, z});
        props.push({o, z});
        if (z.total != null && Math.abs(z.total - (+o.cajas || 0)) > 0.5) qty.push({o, z});
      }
      // órdenes del programa con OP que ya no aparecen en la secuencia de SAP
      for (const o of pl)
        if (!used.has(o.id) && o.op && !zpOps.has(Motor.opKey(o.op)))
          quitar.push({o, prod: (C.ord[o.id] || {}).prodC || 0});
      // ¿el orden de las OP coincide con la secuencia de SAP?
      const progOrder = match
        .slice()
        .sort((a, b) => S.ordenes.indexOf(a.o) - S.ordenes.indexOf(b.o))
        .map(x => x.o.id);
      const sapOrder = match
        .slice()
        .sort((a, b) => (a.z.seq || 998) - (b.z.seq || 998))
        .map(x => x.o.id);
      if (progOrder.join() !== sapOrder.join())
        orden.push({maq: m.id, match, n: progOrder.filter((id, i) => id !== sapOrder[i]).length});
    }
    return {props, qty, nuevas, quitar, orden, ok, maqs};
  }

  /**
   * Estima conteo y velocidad para una referencia nueva que llega de SAP y no está en el catálogo:
   *   conteo    = millones de unidades × 10⁶ ÷ cajas producidas  (o, si no hay, el "6X10" de la descripción = 60)
   *   velocidad = cajas × conteo ÷ (días con producción × 1.440 min)  (o el promedio de la máquina)
   */
  static zpEstimate(z, maq) {
    let conteo = z.mp > 0 && z.prod > 0 ? Math.round((z.mp * 1e6) / z.prod) : 0; // unidades por caja
    if (!conteo) {
      const m = /(\d+)\s*[Xx]\s*(\d+)/.exec(z.desc || '');
      conteo = m ? +m[1] * +m[2] : 1;
    }
    let vel = z.prod > 0 && z.nd > 0 ? (z.prod * conteo) / (z.nd * 1440) : 0; // unidades por minuto
    if (!vel) {
      const cs = S.catalogo.filter(c => c.maq === maq && c.velNom > 0);
      vel = cs.length ? cs.reduce((a, c) => a + c.velNom * c.me, 0) / cs.length : conteo;
    }
    return {conteo, vel: Math.round(vel * 100) / 100};
  }

  /**
   * Agrega al programa las OP nuevas de SAP, en la posición que indica su secuencia (después de la OP anterior
   * según SAP), creando la referencia en el catálogo si no existe (marcada como estimada).
   */
  static addZPOrders(list, info) {
    const seqOf = {};
    for (const z of info) seqOf[z.op] = z.seq;
    const added = [];
    for (const z of list.slice().sort((a, b) => (a.seq || 998) - (b.seq || 998))) {
      const maq = z._maq;
      if (!maq) continue;
      if (!Motor.findCat(maq, z.ref, true)) {
        const e = DatosSap.zpEstimate(z, maq);
        S.catalogo.push({
          ref: z.ref,
          desc: z.desc || 'REFERENCIA ' + z.ref,
          maq,
          me: 1,
          velNom: e.vel,
          conteo: e.conteo,
          familia: '',
          estimada: true
        });
      }
      const o = {
        id: Util.uid(),
        maq,
        op: z.op,
        ref: z.ref,
        cajas: z.total || 0,
        tipo: 'normal',
        nota: '',
        razon: '',
        real: {},
        fuente: 'zp'
      };
      const ml = S.ordenes.filter(x => x.maq === maq);
      const prev =
        z.seq > 0
          ? ml.filter(x => (seqOf[Motor.opKey(x.op)] || 0) > 0 && seqOf[Motor.opKey(x.op)] < z.seq).pop()
          : ml[ml.length - 1];
      if (prev) S.ordenes.splice(S.ordenes.indexOf(prev) + 1, 0, o);
      else if (ml.length) S.ordenes.splice(S.ordenes.indexOf(ml[0]), 0, o);
      else S.ordenes.push(o);
      added.push({o, z});
    }
    return added;
  }

  /**
   * Lee el archivo de la ZP11N (Excel o .MHTML), detecta su formato y abre la ventana de carga: mapeo de
   * columnas y máquinas, calendario para elegir el rango de días, conciliación con el programa y resumen por
   * máquina antes de cargar.
   */
  static async handleZPFile(file) {
    let rows;
    try {
      const buf = await file.arrayBuffer();
      const MH = DatosSap.mhtmlSheets(buf);
      if (MH) rows = MH.sort((a, b) => b.length - a.length)[0];
      else {
        const wb = XLSX.read(buf, {type: 'array', cellDates: false, raw: false, codepage: 65001});
        rows = DatosSap.readSheetMatrix(wb);
      }
    } catch (e) {
      return Util.toast('No se pudo leer el archivo: ' + e.message, 5000);
    }
    if (!rows || !rows.length) return Util.toast('El archivo está vacío');
    const W = DatosSap.zpWideToLong(rows);
    let hi, hdr, data;
    if (W) {
      hi = 0;
      hdr = W.hdr;
      data = W.data;
    } else {
      hi = DatosSap.detectHeader(rows);
      hdr = (rows[hi] || []).map(c => (c == null ? '' : String(c).trim()));
      data = rows.slice(hi + 1).filter(r => r && r.some(c => c != null && c !== ''));
    }
    let map = W
      ? {
          orden: 'Orden',
          material: 'Material',
          maquina: 'Máquina',
          fecha: 'Fecha',
          cantidad: 'Cantidad',
          hora: '',
          unidad: '',
          cmv: ''
        }
      : DatosSap.guessMap(hdr, S.zpMap);
    let mmap = null;
    let REC = {props: [], qty: []};
    const opsProg = new Set(S.ordenes.filter(o => o.op).map(o => Motor.opKey(o.op)));
    const selF = k =>
      `<select class="inp sm" data-mapk="${k}"><option value="">— no usar —</option>${hdr.map(h => (h ? `<option ${map[k] === h ? 'selected' : ''}>${Util.esc(h)}</option>` : '')).join('')}</select>`;
    Interfaz.modal({
      title: 'Cargar producción real · ZP11N · ' + Util.esc(Estado.mesNombre(S.mes)),
      wide: true,
      ok: 'Aplicar y cargar producción',
      body: `
      ${W ? '<div id="zpRec" style="margin-bottom:16px"></div><h4 class="zstep">Paso 2 · Producción de los días</h4>' : ''}
      ${
        W
          ? `<div class="note" style="margin-bottom:12px">Archivo <b>${Util.esc(file.name)}</b> · formato ZP11N por días: <b>${W.info.length} OP</b> de toda la planta y ${W.dias} columnas de fecha (${Util.fd(W.d0)} – ${Util.fd(W.d1)}). Las cantidades diarias se toman en <b>cajas</b> y cada columna es el día productivo.</div>`
          : `<div class="note" style="margin-bottom:12px">Archivo <b>${Util.esc(file.name)}</b> · ${data.length} filas · encabezados detectados en la fila ${hi + 1}. Verifique qué columna corresponde a cada dato; la configuración se recuerda para la próxima carga.</div>`
      }
      <div class="map-grid" ${W ? 'style="display:none"' : ''}>${ZP_FIELDS.map(([k, l]) => `<div class="fld"><label>${l}</label>${selF(k)}</div>`).join('')}
        <div class="fld"><label>La cantidad viene en</label><select class="inp sm" id="zpU"><option value="auto">Automático (según unidad)</option><option value="cj">Cajas</option><option value="un">Unidades (se divide por conteo/caja)</option></select></div></div>
      <div class="frm" style="margin-top:12px">
        <div class="fld"><label>Cómo combinar con lo ya cargado</label><select class="inp" id="zpModo"><option value="fechas" selected>Actualizar solo las fechas que trae el archivo (recomendado)</option><option value="todo">Reemplazar todo lo cargado antes</option><option value="sumar">Sumar al ZP11N anterior (archivos sin fechas repetidas)</option></select>
          <div class="hint">Con “Actualizar solo las fechas”, el archivo nuevo reemplaza los días que trae y se conservan los demás días ya cargados. Puede bajar de SAP solo los días nuevos o el mes completo: no se duplica nada.</div></div>
        <div class="fld full"><label>Días a cargar del archivo</label><input type="hidden" id="zpDA"><input type="hidden" id="zpDB"><div id="zpCal"></div></div>
        <div class="fld"><label><input type="checkbox" id="zpAsg" checked> Asignar OP automáticamente a órdenes sin OP</label><div class="hint">Si una OP de la ZP11N no está en el programa y su material coincide con una orden sin OP, se le asigna.</div></div>
        <div class="fld" ${W ? 'style="display:none"' : ''}><label><input type="checkbox" id="zpDay" checked> Día productivo inicia a las ${Util.pad(Motor.startDate().getHours())}:${Util.pad(Motor.startDate().getMinutes())}</label><div class="hint">Producción antes de esa hora cuenta para el día anterior (solo si hay hora).</div></div>
        <div class="fld"><label><input type="checkbox" id="zpMan" checked> Donde SAP ya reporta producción, la ZP11N reemplaza lo digitado a mano</label><div class="hint">Lo digitado (p. ej. sábado, domingo y lunes en Alimentación) se usa mientras SAP no reporte ese día; cuando la ZP11N trae producción para esa OP y ese día, manda SAP. Los días sin dato en SAP conservan lo digitado.</div></div>
      </div>
      <div id="zpMaq" style="margin-top:12px"></div>
      <div id="zpPrev" style="margin-top:12px"></div>
      <details style="margin-top:10px"><summary class="muted" style="cursor:pointer">Ver primeras filas del archivo</summary><div class="tscroll" style="margin-top:6px"><table class="prev-tbl"><tr>${hdr.map(h => `<th>${Util.esc(h)}</th>`).join('')}</tr>
        ${data
          .slice(0, 8)
          .map(r => `<tr>${hdr.map((_, i) => `<td>${Util.esc(r[i] ?? '')}</td>`).join('')}</tr>`)
          .join('')}</table></div></details>`,
      onOpen: ov => {
        const drawMaq = () => {
          const vals = W ? DatosSap.zpMachineValuesInfo(W.info) : DatosSap.zpMachineValues(hdr, data, map);
          mmap = DatosSap.zpDefaultMachineMap(vals, mmap);
          Util.$('#zpMaq', ov).innerHTML = !vals.length
            ? map.maquina
              ? ''
              : `<div class="note">No se seleccionó columna de máquina: se cargan todas las filas y se cruzan solo por OP.</div>`
            : `<div class="fld"><label>Máquinas encontradas en la ZP11N → máquina del programa</label><table class="cfg" style="width:auto"><thead><tr><th>Nombre en ZP11N</th><th>Filas</th><th>Corresponde a</th></tr></thead><tbody>
            ${vals.map(v => `<tr><td><b>${Util.esc(v.name)}</b></td><td style="text-align:right">${v.n}</td><td><select class="inp sm" data-zpm="${Util.esc(v.key)}" style="width:auto"><option value="">— Ignorar (no es de ${Util.esc(LINE.nombre.toLowerCase())}) —</option>${S.maquinas.map(m => `<option value="${m.id}" ${mmap[v.key] === m.id ? 'selected' : ''}>${Util.esc(m.nombre)}</option>`).join('')}</select></td></tr>`).join('')}
            </tbody></table><div class="hint">Se asigna por el nombre guardado en Configuración → Máquinas (columna “Nombre en ZP11N”). La elección se recuerda.</div></div>`;
        };
        const drawRec = () => {
          if (!W) return;
          const keep = {};
          Util.$$('[data-rec]', ov).forEach(c => (keep[c.dataset.rec] = c.checked));
          REC = DatosSap.zpReconcile(W.info, mmap);
          for (const z of REC.nuevas) z._maq = mmap[z.maqKey];
          const keepN = Util.$('#zpNew', ov)
            ? Util.$('#zpNew', ov).checked
            : !!LINE.syncNew || REC.nuevas.some(z => (z.prod || 0) > 0);
          const mn = id => Util.esc(Motor.maqById(id).nombre);
          const keepD = {};
          Util.$$('[data-zdel]', ov).forEach(c => (keepD[c.dataset.zdel] = c.checked));
          const keepO = {};
          Util.$$('[data-zord]', ov).forEach(c => (keepO[c.dataset.zord] = c.checked));
          const chk = (k, def) => (k != null ? (k ? 'checked' : '') : def ? 'checked' : '');
          const nCh = REC.props.length + REC.quitar.length + REC.orden.length + REC.nuevas.length;
          let h = `<h4 class="zstep">Paso 1 · Revisión de la secuencia (SAP vs. programa)</h4>
            <div class="zsum"><span class="tag good">✓ ${REC.ok.length} OP coinciden</span>${REC.props.length ? `<span class="tag warn">${REC.props.length} OP distintas</span>` : ''}${REC.quitar.length ? `<span class="tag bad">${REC.quitar.length} ya no están en la secuencia</span>` : ''}${REC.nuevas.length ? `<span class="tag info">${REC.nuevas.length} nuevas en SAP</span>` : ''}${REC.orden.length ? `<span class="tag warn">orden distinto en ${REC.orden.length} máquina(s)</span>` : ''}
            ${nCh ? `<div style="flex:1"></div><button class="btn sm" type="button" id="zpAllOn">Aplicar todos los cambios</button><button class="btn sm" type="button" id="zpAllOff">Ninguno</button>` : ''}</div>`;
          if (!nCh)
            h += `<div class="note">✓ La secuencia del programa coincide con la de SAP en ${REC.maqs.map(mn).join(', ')}. Solo se carga la producción.</div>`;
          if (REC.props.length)
            h += `<div class="fld"><label>OP distintas: SAP tiene otra OP para la misma referencia y máquina</label>
            <table class="cfg" style="width:auto"><thead><tr><th></th><th>Máquina</th><th># prog.</th><th>Sec. SAP</th><th>Referencia</th><th>OP en el programa</th><th>OP en SAP</th><th>Cajas prog.</th><th>Cajas SAP</th><th>Estado SAP</th></tr></thead><tbody>
            ${REC.props.map(({o, z}) => `<tr><td><input type="checkbox" data-rec="${o.id}" data-sapop="${Util.esc(z.op)}" ${chk(keep[o.id], !o.op)}></td><td>${mn(o.maq)}</td><td>${posOf(o)}</td><td>${z.seq || ''}</td><td>${Util.esc(o.ref)}</td><td>${o.op ? Util.esc(o.op) : '<span class="muted">sin OP</span>'}</td><td><b>${Util.esc(z.op)}</b></td><td style="text-align:right">${Util.n0(o.cajas)}</td><td style="text-align:right">${z.total != null ? Util.n0(z.total) : ''}</td><td>${Util.esc(z.estado || '')}</td></tr>`).join('')}
            </tbody></table><div class="hint">Marque para cambiar la OP del programa por la de SAP. Las órdenes sin OP vienen marcadas; las que ya tienen OP solo se cambian si usted lo marca.</div></div>`;
          if (REC.quitar.length)
            h += `<div class="fld" style="margin-top:10px"><label>OP del programa que ya no están en la secuencia de SAP (posiblemente eliminadas)</label>
            <table class="cfg" style="width:auto"><thead><tr><th>Quitar</th><th>Máquina</th><th>#</th><th>OP</th><th>Referencia</th><th>Cajas</th><th>Producido</th></tr></thead><tbody>
            ${REC.quitar.map(({o, prod}) => `<tr><td><input type="checkbox" data-zdel="${o.id}" ${chk(keepD[o.id], false)}></td><td>${mn(o.maq)}</td><td>${posOf(o)}</td><td>${Util.esc(o.op)}</td><td>${Util.esc(o.ref)}</td><td style="text-align:right">${Util.n0(o.cajas)}</td><td style="text-align:right">${prod ? Util.n1(prod) : '–'}</td></tr>`).join('')}
            </tbody></table><div class="hint">Las marcadas se quitan del programa (queda en Novedades y se puede deshacer). Si la OP fue reemplazada por otra, aparece arriba en “OP distintas”.</div></div>`;
          if (REC.orden.length)
            h += `<div class="fld" style="margin-top:10px"><label>El orden de las OP no coincide con la secuencia de SAP</label>
            ${REC.orden
              .map(
                x => `<div><label style="font-weight:400"><input type="checkbox" data-zord="${x.maq}" ${chk(keepO[x.maq], false)}> Reordenar <b>${mn(x.maq)}</b> según el “Nº de secuencia” de SAP <span class="muted">(${x.n} OP cambian de posición)</span></label>
              <div class="hint">SAP: ${x.match
                .slice()
                .sort((a, b) => (a.z.seq || 998) - (b.z.seq || 998))
                .map(({o, z}) => `${z.seq}·${Util.esc(z.op)}`)
                .join(' → ')}</div></div>`
              )
              .join('')}</div>`;
          // (se quitó la opción de cambiar las cajas programadas según la ZP11N: lo programado sale del Excel, no de SAP)
          if (REC.nuevas.length)
            h += `<div class="fld" style="margin-top:10px"><label><input type="checkbox" id="zpNew" ${keepN ? 'checked' : ''}> Agregar al programa ${REC.nuevas.length} OP nuevas de SAP (en su secuencia)</label>
            <div class="hint">${REC.nuevas.map(z => `${mn(z._maq)} sec. ${z.seq} OP ${Util.esc(z.op)} · ${Util.esc(z.ref)} · ${Util.n0(z.total)} cj${z.prod ? ` · <b style="color:var(--bad)">ya producidas ${Util.n0(z.prod)} cj</b>` : ''}`).join(' · ')}</div>
            ${REC.nuevas.some(z => z.prod > 0) ? '<div class="note warn" style="margin-top:4px">Hay OP nuevas que ya tienen producción: si no se agregan, esa producción <b>no se cuenta</b> en el real del programa.</div>' : ''}</div>`;
          Util.$('#zpRec', ov).innerHTML = h;
          const setAll = v => {
            Util.$$('[data-rec],[data-zdel],[data-zord],#zpNew', ov).forEach(c => (c.checked = v));
          };
          if (Util.$('#zpAllOn', ov)) {
            Util.$('#zpAllOn', ov).onclick = () => setAll(true);
            Util.$('#zpAllOff', ov).onclick = () => setAll(false);
          }
        };
        const prev = () => {
          DatosSap.zpCalDraw(
            ov,
            DatosSap.zpAggregate(hdr, data, map, Util.$('#zpU', ov).value, Util.$('#zpDay', ov).checked, mmap)
          );
          readMap(ov);
          if (ov._lastMaqCol !== map.maquina) {
            ov._lastMaqCol = map.maquina;
            drawMaq();
          }
          Util.$$('[data-zpm]', ov).forEach(s => (mmap[s.dataset.zpm] = s.value));
          const res = DatosSap.zpFilterRange(
            DatosSap.zpAggregate(hdr, data, map, Util.$('#zpU', ov).value, Util.$('#zpDay', ov).checked, mmap),
            Util.$('#zpDA', ov).value,
            Util.$('#zpDB', ov).value
          );
          drawRec();
          if (res.error) {
            Util.$('#zpPrev', ov).innerHTML = `<div class="note warn">${res.error}</div>`;
            return;
          }
          const ops = Object.keys(res.agg),
            match = ops.filter(o => opsProg.has(o));
          const unm = ops.filter(o => !opsProg.has(o) && !REC.props.some(p => p.z.op === o));
          Util.$('#zpPrev', ov).innerHTML =
            `<div class="kpis" style="margin:0"><div class="kpi"><div class="k">Filas válidas</div><div class="v">${res.valid}</div><div class="s">${res.skipped} omitidas</div></div>
            <div class="kpi"><div class="k">OP encontradas</div><div class="v">${ops.length}</div><div class="s">${match.length} coinciden con el programa</div></div>
            <div class="kpi"><div class="k">Cajas cargadas</div><div class="v">${Util.n0(Object.values(res.agg).reduce((a, x) => a + x.total, 0))}</div><div class="s">${res.dateMin ? Util.fd(res.dateMin) + ' – ' + Util.fd(res.dateMax) : res.filtrado ? 'sin producción en ' + res.filtrado : ''}${res.filtrado ? ' · <b>filtrado</b>' : ''}</div></div></div>
            ${res.dateMin && [res.dateMin, res.dateMax].some(d => `${d.getFullYear()}-${Util.pad(d.getMonth() + 1)}` !== S.mes) ? `<div class="note warn" style="margin-top:8px">El archivo tiene producción fuera de ${Util.esc(Estado.mesNombre(S.mes))} (${Util.fd(res.dateMin)} – ${Util.fd(res.dateMax)}). Se cargará en ${Util.esc(Estado.mesNombre(S.mes))}; los días fuera del horizonte no aparecerán en el Gantt. Si corresponde a otro mes, cámbiese de mes antes de cargar.</div>` : ''}
            ${DatosSap.zpCheckHtml(res, opsProg, ov)}
            ${
              unm.length
                ? `<div class="note warn" style="margin-top:8px">OP que no están en el programa: ${unm
                    .slice(0, 25)
                    .map(
                      o =>
                        Util.esc(o) +
                        ' (' +
                        [res.agg[o].maq ? Motor.maqById(res.agg[o].maq).nombre : '', res.agg[o].ref]
                          .filter(Boolean)
                          .map(Util.esc)
                          .join(' · ') +
                        ')'
                    )
                    .join(', ')}${unm.length > 25 ? '…' : ''}</div>`
                : ''
            }`;
        };
        ov.addEventListener('change', prev);
        prev();
        ov.addEventListener('click', e => {
          const c = e.target.closest('[data-zcd],[data-zcq]');
          if (!c) return;
          e.preventDefault();
          const A = Util.$('#zpDA', ov),
            B = Util.$('#zpDB', ov);
          if (c.dataset.zcq) {
            const q = c.dataset.zcq,
              t = new Date();
            if (q === 'todo') A.value = B.value = '';
            else {
              if (q === 'ayer') t.setDate(t.getDate() - 1);
              A.value = B.value = Util.dkey(t);
            }
            return prev();
          }
          const k = c.dataset.zcd;
          if (A.value && A.value === B.value && A.value !== k) {
            const x = [A.value, k].sort();
            A.value = x[0];
            B.value = x[1];
          } // segundo clic: rango
          else if (A.value === k && B.value === k) {
            A.value = B.value = '';
          } // clic en el mismo día: todas
          else {
            A.value = B.value = k;
          } // un día
          prev();
        });
      },
      onOk: ov => {
        readMap(ov);
        Util.$$('[data-zpm]', ov).forEach(s => (mmap[s.dataset.zpm] = s.value));
        const res = DatosSap.zpFilterRange(
          DatosSap.zpAggregate(hdr, data, map, Util.$('#zpU', ov).value, Util.$('#zpDay', ov).checked, mmap),
          Util.$('#zpDA', ov).value,
          Util.$('#zpDB', ov).value
        );
        if (res.error) {
          Util.toast(res.error, 4000);
          return false;
        }
        const modo = Util.$('#zpModo', ov).value,
          rep = modo === 'todo',
          asg = Util.$('#zpAsg', ov).checked,
          man = Util.$('#zpMan', ov).checked;
        let assigned = 0;
        const asgList = [],
          manRep = [];
        const recSel = REC.props.filter(({o}) => {
          const c = Util.$(`[data-rec="${o.id}"]`, ov);
          return c && c.checked;
        });
        const qtySel = []; // la ZP11N nunca cambia las cajas programadas
        const newSel = Util.$('#zpNew', ov) && Util.$('#zpNew', ov).checked ? REC.nuevas : [];
        let addedNew = [];
        const delSel = REC.quitar
          .filter(({o}) => {
            const c = Util.$(`[data-zdel="${o.id}"]`, ov);
            return c && c.checked;
          })
          .map(x => x.o);
        const ordSel = REC.orden.filter(x => {
          const c = Util.$(`[data-zord="${x.maq}"]`, ov);
          return c && c.checked;
        });
        const recLog = recSel.map(({o, z}) => ({
          maq: o.maq,
          desc: `#${posOf(o)} ref ${o.ref}: OP ${o.op || '(sin OP)'} → ${z.op} (según ZP11N)`
        }));
        const qtyLog = qtySel.map(({o, z}) => ({
          maq: o.maq,
          desc: `OP ${z.op} ref ${o.ref}: cajas ${Util.n0(o.cajas)} → ${Util.n0(z.total)} (Cantidad Total ZP11N)`
        }));
        Estado.mutate(
          () => {
            for (const {o, z} of recSel) {
              const x = S.ordenes.find(y => y.id === o.id);
              if (x) x.op = z.op;
            }
            for (const {o, z} of qtySel) {
              const x = S.ordenes.find(y => y.id === o.id);
              if (x) x.cajas = z.total;
            }
            if (newSel.length) addedNew = DatosSap.addZPOrders(newSel, W.info);
            for (const x of ordSel) {
              const mt = x.match.filter(({o}) => S.ordenes.includes(o));
              const slots = mt.map(({o}) => S.ordenes.indexOf(o)).sort((a, b) => a - b);
              const sorted = mt
                .slice()
                .sort((a, b) => (a.z.seq || 998) - (b.z.seq || 998))
                .map(y => y.o);
              slots.forEach((p, i) => (S.ordenes[p] = sorted[i]));
            }
            for (const o of delSel) {
              const i = S.ordenes.indexOf(o);
              if (i >= 0) S.ordenes.splice(i, 1);
            }
            S.zpMap = map;
            const vals = W ? DatosSap.zpMachineValuesInfo(W.info) : DatosSap.zpMachineValues(hdr, data, map);
            for (const v of vals) {
              S.zpMaqMap[v.key] = mmap[v.key] || '';
              const m = Motor.maqById(mmap[v.key]);
              if (m) m.zpNombre = v.name;
            }
            if (rep) S.zpCargas.forEach(c => (c.activa = false));
            for (const x of Object.values(res.agg)) {
              x.first = x.first || null;
              x.last = x.last || null;
            }
            const fA = Util.$('#zpDA', ov).value,
              fB = Util.$('#zpDB', ov).value;
            const d0 = fA ? Util.parseLocal(fA) : res.dateMin,
              d1 = fB ? Util.parseLocal(fB) : res.dateMax;
            const dias = [];
            if (d0 && d1)
              for (let t = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()); t <= d1; t.setDate(t.getDate() + 1))
                dias.push(Util.dkey(t));
            S.zpCargas.push({
              id: Util.uid('z'),
              archivo: file.name + (res.filtrado ? ' (solo ' + res.filtrado + ')' : ''),
              fecha: Util.fdt(new Date()),
              filas: res.valid,
              activa: true,
              heads: W ? Object.fromEntries(W.info.filter(x => res.agg[x.op]).map(x => [x.op, x.head])) : null,
              est: W ? Object.fromEntries(W.info.filter(x => x.estado).map(x => [x.op, x.estado])) : null,
              agg: res.agg,
              modo,
              dias,
              rango: res.dateMin ? Util.fd(res.dateMin) + ' – ' + Util.fd(res.dateMax) : ''
            });
            Estado.rebuildZP();
            if (asg)
              for (const [op, x] of Object.entries(S.zp)) {
                if (S.ordenes.some(o => Motor.opKey(o.op) === op) || !x.ref) continue;
                const o = S.ordenes.find(
                  o => !o.op && o.tipo !== 'paro' && String(o.ref) === String(x.ref) && (!x.maq || o.maq === x.maq)
                );
                if (o) {
                  o.op = op;
                  assigned++;
                  asgList.push(`OP ${op} → ${Motor.maqById(o.maq).nombre} ref ${o.ref}`);
                }
              }
            if (man) {
              const ds = new Set(dias);
              for (const o of S.ordenes) {
                const z = o.op && o.real ? S.zp[Motor.opKey(o.op)] : null;
                if (!z) continue;
                for (const d of Object.keys(o.real)) {
                  const k = Util.dkey(Motor.dayStart(+d));
                  if (ds.has(k) && z.days[k] != null && z.days[k] !== 0) {
                    manRep.push(
                      `${Motor.maqById(o.maq).nombre} OP ${o.op} ${Util.fd(Motor.dayStart(+d))}: ${o.real[d]} → ${Util.n1(z.days[k])} cj`
                    );
                    delete o.real[d];
                  }
                }
              }
            }
          },
          `ZP11N cargada: ${Object.keys(res.agg).length} OP${assigned ? ' · ' + assigned + ' OP asignadas' : ''}`,
          {log: false}
        );
        Estado.addLog(
          'ZP11N',
          `Archivo cargado: ${file.name} · ${res.valid} filas · ${Object.keys(res.agg).length} OP · ${Util.n0(Object.values(res.agg).reduce((a, x) => a + x.total, 0))} cajas${res.dateMin ? ' · producción ' + Util.fd(res.dateMin) + ' – ' + Util.fd(res.dateMax) : ''}${rep ? ' (reemplaza cargas anteriores)' : ' (se suma a las cargas anteriores)'}`
        );
        for (const l of recLog) Estado.addLog('OP', l.desc, l.maq);
        if (manRep.length)
          Estado.addLog(
            'Alimentación',
            `La ZP11N reemplazó ${manRep.length} valores digitados a mano: ${manRep.slice(0, 30).join(' · ')}${manRep.length > 30 ? '…' : ''}`,
            ''
          );
        for (const o of delSel)
          Estado.addLog(
            'Secuencia',
            `Quitada del programa OP ${o.op} ref ${o.ref} (${Util.n0(o.cajas)} cj): ya no está en la secuencia de SAP (ZP11N)`,
            o.maq
          );
        for (const x of ordSel)
          Estado.addLog(
            'Secuencia',
            `${Motor.maqById(x.maq).nombre} reordenada según la secuencia de SAP (${x.n} OP cambiaron de posición)`,
            x.maq
          );
        for (const l of qtyLog) Estado.addLog('Cantidad', l.desc, l.maq);
        for (const {o, z} of addedNew)
          Estado.addLog(
            'Secuencia',
            `OP ${z.op} agregada desde ZP11N: ref ${z.ref} · ${Util.n0(z.total)} cj (secuencia SAP #${z.seq})`,
            o.maq
          );
        for (const t of asgList)
          Estado.addLog(
            'OP',
            'Asignada automáticamente desde ZP11N: ' + t,
            S.ordenes.find(o => 'OP ' + o.op === t.split(' →')[0])?.maq || ''
          );
        Estado.persist();
        if (UI.tab === 'nov') Interfaz.render();
      }
    });
    function readMap(ov) {
      Util.$$('[data-mapk]', ov).forEach(s => (map[s.dataset.mapk] = s.value));
    }
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 4. AGREGADO: CAJAS POR OP Y POR DÍA PRODUCTIVO
   *    Para cada fila válida (OP, fecha y cantidad):
   *       - clases de movimiento 102, 122, 262, 532 y 962 son REVERSIONES: la cantidad se vuelve negativa;
   *       - si la unidad es de piezas (UN, UND, ST, PZ, EA…) se pasa a cajas: cantidad ÷ conteo de la referencia;
   *       - si trae hora, se resta la hora de inicio del día productivo (p. ej. 6 h) para asignarla a su día
   *         productivo:
   *           02/12 a las 05:00 → día productivo del 01/12;
   *       - se acumula por OP y día:  days["aaaa-mm-dd"] += cajas;  first / last =
   *                                   primera y última hora con producción.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /**
   * Agrega la ZP11N por OP y por día productivo (ver sección 4).
   * @param unitMode  "auto" | "un" | "cj": cómo interpretar la cantidad
   * @param shiftDay  restar la hora de inicio del día productivo
   * @param mmap      recurso de SAP → id de máquina ("" = ignorar ese recurso)
   * @returns {{agg, valid, skipped, ignored, porMaq, dateMin, dateMax}}
   */
  static zpAggregate(hdr, data, map, unitMode, shiftDay, mmap) {
    const ix = k => (map[k] ? hdr.indexOf(map[k]) : -1);
    const io = ix('orden'),
      ifd = ix('fecha'),
      ih = ix('hora'),
      iq = ix('cantidad'),
      iu = ix('unidad'),
      im = ix('material'),
      ic = ix('cmv'),
      imq = ix('maquina');
    if (io < 0 || ifd < 0 || iq < 0) return {error: 'Seleccione al menos las columnas de Orden, Fecha y Cantidad.'};
    const agg = {},
      porMaq = {};
    let valid = 0,
      skipped = 0,
      ignored = 0,
      dateMin = null,
      dateMax = null;
    const b = Motor.startDate(),
      shift = shiftDay ? b.getHours() * 60 + b.getMinutes() : 0;
    for (const r of data) {
      const op = Motor.opKey(r[io]);
      let dt = Util.parseDateAny(r[ifd]);
      let q = Util.parseNum(r[iq]);
      if (!op || !dt || isNaN(q)) {
        skipped++;
        continue;
      }
      let maq = '';
      if (imq >= 0 && mmap) {
        const k = Util.normName(r[imq]);
        if (k) {
          maq = mmap[k] || '';
          if (!maq) {
            ignored++;
            continue;
          }
        }
      }
      if (!maq) {
        const po = S.ordenes.find(x => Motor.opKey(x.op) === op);
        if (po) maq = po.maq;
      }
      let hasTime = dt.getHours() + dt.getMinutes() + dt.getSeconds() > 0;
      if (ih >= 0) {
        const t = Util.parseTimeAny(r[ih]);
        if (t != null) {
          dt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 0, t);
          hasTime = true;
        }
      }
      // clases de movimiento de reversión → cantidad negativa
      if (ic >= 0 && /^(102|122|262|532|962)$/.test(String(r[ic] ?? '').trim())) q = -Math.abs(q);
      const u =
        iu >= 0
          ? String(r[iu] ?? '')
              .trim()
              .toUpperCase()
          : '';
      const isUnits = unitMode === 'un' || (unitMode === 'auto' && /^(UN|UND|ST|PZ|PZA|EA|PC|PCS|U)$/.test(u)); // ¿la cantidad viene en piezas?
      const pd = hasTime && shift ? new Date(dt.getTime() - shift * 60000) : dt; // se corre por la hora de inicio del día productivo
      const key = Util.dkey(pd);
      const ref =
        im >= 0 && r[im] != null
          ? String(r[im])
              .trim()
              .replace(/\.0+$/, '')
              .replace(/^0+(?=\d)/, '')
          : '';
      if (isUnits) {
        const o = S.ordenes.find(x => Motor.opKey(x.op) === op);
        const c = o ? Motor.findCat(o.maq, o.ref) : maq ? Motor.findCat(maq, ref) : S.catalogo.find(x => x.ref === ref);
        q = q / (c ? c.conteo : 1); // piezas → cajas
      }
      const a = (agg[op] = agg[op] || {ref, maq, days: {}, first: null, last: null, total: 0, filas: 0});
      const pm = (porMaq[maq] = porMaq[maq] || {ops: new Set(), cj: 0});
      pm.ops.add(op);
      pm.cj += q;
      a.days[key] = (a.days[key] || 0) + q;
      a.total += q;
      a.filas++;
      const iso = Util.toLocalISO(dt);
      if (q > 0 && hasTime) {
        if (!a.first || iso < a.first) a.first = iso;
        if (!a.last || iso > a.last) a.last = iso;
      }
      if (!dateMin || dt < dateMin) dateMin = dt;
      if (!dateMax || dt > dateMax) dateMax = dt;
      valid++;
    }
    return {agg, valid, skipped, ignored, porMaq, dateMin, dateMax};
  }

  /**
   * Calendario de los días que trae el archivo: un clic elige un día, el segundo clic un rango; clic en el
   * mismo día vuelve a "todos".
   * calendario de días del archivo ZP11N en la ventana de carga
   */
  static zpCalDraw(ov, raw) {
    const el = Util.$('#zpCal', ov);
    if (!el || !raw || raw.error) {
      if (el) el.innerHTML = '';
      return;
    }
    const tot = {},
      nop = {};
    for (const x of Object.values(raw.agg))
      for (const [k, v] of Object.entries(x.days)) {
        tot[k] = (tot[k] || 0) + v;
        nop[k] = (nop[k] || 0) + 1;
      }
    const keys = Object.keys(tot).sort();
    if (!keys.length) {
      el.innerHTML = '<div class="muted">El archivo no trae producción.</div>';
      return;
    }
    const loaded = new Set();
    for (const x of Object.values(S.zp || {})) for (const k of Object.keys(x.days)) loaded.add(k);
    const A = Util.$('#zpDA', ov).value,
      B = Util.$('#zpDB', ov).value,
      today = Util.dkey(new Date());
    const months = [];
    for (
      let t = new Date(Util.parseLocal(keys[0]).getFullYear(), Util.parseLocal(keys[0]).getMonth(), 1),
        end = Util.parseLocal(keys[keys.length - 1]);
      t <= end;
      t.setMonth(t.getMonth() + 1)
    )
      months.push(new Date(t));
    const selKeys = keys.filter(k => !A || (k >= A && k <= B));
    const sc = selKeys.reduce((a, k) => a + tot[k], 0);
    el.innerHTML = `<div class="zcal-top"><div class="zcal-q"><button class="btn sm ${!A ? 'primary' : ''}" data-zcq="todo">Todos los días</button><button class="btn sm" data-zcq="ayer">Ayer</button><button class="btn sm" data-zcq="hoy">Hoy</button></div>
        <div class="zcal-sel">${A ? `Se cargará${A === B ? ` solo el <b>${DOW[Util.parseLocal(A).getDay()]} ${Util.fd(Util.parseLocal(A))}</b>` : `n del <b>${Util.fd(Util.parseLocal(A))}</b> al <b>${Util.fd(Util.parseLocal(B))}</b>`}` : `Se cargan <b>todos los días</b> del archivo (${Util.fd(Util.parseLocal(keys[0]))} – ${Util.fd(Util.parseLocal(keys[keys.length - 1]))})`} · ${Util.n0(sc)} cj</div></div>
      <div class="zcal-wrap">${months
        .map(m0 => {
          const y = m0.getFullYear(),
            mo = m0.getMonth(),
            nd = new Date(y, mo + 1, 0).getDate(),
            off = (new Date(y, mo, 1).getDay() + 6) % 7;
          let g = '';
          for (let i = 0; i < off; i++) g += '<div></div>';
          for (let d = 1; d <= nd; d++) {
            const k = `${y}-${Util.pad(mo + 1)}-${Util.pad(d)}`,
              has = tot[k] != null,
              sel = A && k >= A && k <= B;
            g += `<button type="button" class="zcd ${has ? 'has' : 'no'} ${sel ? 'sel' : ''} ${A && (k === A || k === B) ? 'edge' : ''} ${k === today ? 'today' : ''}" ${has || A ? `data-zcd="${k}"` : 'disabled'} title="${has ? `${Util.n0(tot[k])} cj · ${nop[k]} OP` : 'Sin producción en el archivo'}${loaded.has(k) ? ' · ya cargado en el programa' : ''}">
            <span class="n">${d}</span>${has ? `<span class="c">${tot[k] >= 1000 ? (tot[k] / 1000).toLocaleString('es-CO', {maximumFractionDigits: 1}) + 'k' : Util.n0(tot[k])}</span>` : ''}${loaded.has(k) ? '<i class="ld"></i>' : ''}</button>`;
          }
          return `<div class="zcal"><div class="zcal-m">${MESES_C[mo]} ${y}</div><div class="zcal-g">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<div class="zh">${x}</div>`).join('')}${g}</div></div>`;
        })
        .join('')}</div>
      <div class="hint">Clic en un día = cargar solo ese día · clic en otro día = rango · clic de nuevo en el mismo día = todos. <i class="ld" style="position:static;display:inline-block"></i> día que ya tiene ZP11N cargada (se reemplaza con lo nuevo).</div>`;
  }

  /**
   * Resumen de verificación antes de cargar: cajas y OP por máquina, OP fuera del programa y OP que se
   * asignarán.
   * verificación por máquina: cajas de la ZP11N vs cajas que quedarán contadas en el programa
   */
  static zpCheckHtml(res, opsProg, ov) {
    const addNew = Util.$('#zpNew', ov) && Util.$('#zpNew', ov).checked;
    const recOps = new Set();
    for (const c of Util.$$('[data-rec]', ov)) if (c.checked && c.dataset.sapop) recOps.add(c.dataset.sapop);
    const rows = Object.entries(res.porMaq)
      .filter(([id]) => id)
      .map(([id, x]) => {
        let ok = 0,
          lost = 0,
          lostOps = [];
        for (const op of x.ops) {
          const a = res.agg[op],
            cj = a ? a.total : 0;
          if (opsProg.has(op) || recOps.has(op) || addNew) ok += cj;
          else {
            lost += cj;
            lostOps.push(op);
          }
        }
        return {id, n: x.ops.size, cj: x.cj, ok, lost, lostOps};
      });
    if (!rows.length) return '';
    return `<table class="cfg" style="width:auto;margin-top:10px"><thead><tr><th>Máquina</th><th>OP en el archivo</th><th>Cajas ZP11N</th><th>Se cuentan en el programa</th><th>No se cuentan</th></tr></thead><tbody>
      ${rows
        .map(
          r => `<tr><td><span class="mdot" style="background:${Motor.maqById(r.id).color};margin-right:6px"></span>${Util.esc(Motor.maqById(r.id).nombre)}</td><td style="text-align:right">${r.n}</td><td style="text-align:right">${Util.n0(r.cj)}</td><td style="text-align:right"><b>${Util.n0(r.ok)}</b></td>
        <td>${r.lost > 0.5 ? `<span class="tag bad">${Util.n0(r.lost)} cj</span> <span class="muted">OP ${r.lostOps.slice(0, 6).map(Util.esc).join(', ')}${r.lostOps.length > 6 ? '…' : ''} no están en el programa</span>` : '<span class="tag good">✓ todo cuadra</span>'}</td></tr>`
        )
        .join('')}
      </tbody></table>${res.ignored ? `<div class="hint">Ignoradas (otras máquinas): ${res.ignored} filas.</div>` : ''}`;
  }

  /**
   * Deja solo los días entre a y b ("aaaa-mm-dd") en el agregado, recalculando totales y primera/última hora.
   * filtro de fechas para la carga de la ZP11N
   */
  static zpFilterRange(res, a, b) {
    if (!res || res.error || (!a && !b)) return res;
    const A = a || '0000',
      B = b || '9999',
      agg = {},
      porMaq = {};
    let mn = null,
      mx = null,
      valid = 0;
    for (const [op, x] of Object.entries(res.agg)) {
      const days = {};
      let tot = 0;
      for (const [k, v] of Object.entries(x.days))
        if (k >= A && k <= B) {
          days[k] = v;
          tot += v;
          if (!mn || k < mn) mn = k;
          if (!mx || k > mx) mx = k;
        }
      if (!Object.keys(days).length) continue;
      const fi = x.first && x.first.slice(0, 10) >= A && x.first.slice(0, 10) <= B ? x.first : null,
        la = x.last && x.last.slice(0, 10) >= A && x.last.slice(0, 10) <= B ? x.last : null;
      agg[op] = Object.assign({}, x, {days, total: tot, filas: Object.keys(days).length, first: fi, last: la});
      valid += Object.keys(days).length;
      const pm = (porMaq[x.maq || ''] = porMaq[x.maq || ''] || {ops: new Set(), cj: 0});
      pm.ops.add(op);
      pm.cj += tot;
    }
    return Object.assign({}, res, {
      agg,
      porMaq,
      valid,
      dateMin: mn ? Util.parseLocal(mn) : null,
      dateMax: mx ? Util.parseLocal(mx) : null,
      filtrado: (a ? Util.fd(Util.parseLocal(a)) : '…') + ' – ' + (b ? Util.fd(Util.parseLocal(b)) : '…')
    });
  }

  /**
   * Ventana "Archivos ZP11N cargados": activar, desactivar o eliminar cada carga; el real se recalcula con las
   * cargas activas.
   */
  static zpFilesModal() {
    const C0 = S.zpCargas;
    const tot = c => Object.values(c.agg).reduce((a, x) => a + x.total, 0);
    const ov = Interfaz.modal({
      title: 'Archivos ZP11N cargados · ' + Util.esc(Estado.mesNombre(S.mes)),
      ok: null,
      cancel: 'Cerrar',
      wide: true,
      body: `
      <div class="note" style="margin-bottom:12px">La producción real del mes se arma con los archivos <b>activos</b>, del más antiguo al más reciente: un archivo cargado con “Actualizar solo las fechas” manda en los días que trae y los demás días se toman de los archivos anteriores.</div>
      ${
        C0.length
          ? C0.slice()
              .reverse()
              .map(
                c => `<div class="zpc ${c.activa ? '' : 'off'}"><div><b>📄 ${Util.esc(c.archivo)}</b> ${c.activa ? '<span class="tag good">activo</span>' : '<span class="tag">inactivo</span>'}
        <div class="muted" style="font-size:12px">Cargado ${Util.esc(c.fecha)} · ${c.filas} filas · ${Object.keys(c.agg).length} OP · ${Util.n0(tot(c))} cajas${c.rango ? ' · producción ' + Util.esc(c.rango) : ''}${c.modo === 'fechas' ? ' · <b>actualiza esas fechas</b>' : c.modo === 'sumar' ? ' · suma' : ''}</div></div>
        <div style="white-space:nowrap"><button class="btn sm" data-zpt="${c.id}">${c.activa ? 'Desactivar' : 'Activar'}</button> <button class="btn sm danger" data-zpd="${c.id}">Eliminar</button></div></div>`
              )
              .join('')
          : '<div class="muted" style="padding:14px;text-align:center">No hay archivos ZP11N cargados en este mes.</div>'
      }`,
      extra: `<button class="btn primary" data-zpn>＋ Cargar otro archivo</button>`
    });
    ov.addEventListener('click', e => {
      const t = e.target.closest('[data-zpt],[data-zpd],[data-zpn]');
      if (!t) return;
      if (t.dataset.zpn !== undefined) {
        ov.remove();
        return DatosSap.zpModal();
      }
      const id = t.dataset.zpt || t.dataset.zpd;
      const c = S.zpCargas.find(x => x.id === id);
      ov.remove();
      if (t.dataset.zpt)
        Estado.mutate(
          () => {
            c.activa = !c.activa;
            Estado.rebuildZP();
          },
          null,
          {log: {tipo: 'ZP11N', desc: `Archivo ${c.archivo} ${c.activa ? 'desactivado' : 'activado'}`}}
        );
      else
        Estado.mutate(
          () => {
            S.zpCargas.splice(S.zpCargas.indexOf(c), 1);
            Estado.rebuildZP();
          },
          'Archivo eliminado',
          {log: {tipo: 'ZP11N', desc: `Archivo ZP11N eliminado: ${c.archivo} (${Object.keys(c.agg).length} OP)`}}
        );
      setTimeout(DatosSap.zpFilesModal, 50);
    });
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

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. COLUMNAS Y MÁQUINAS DE LA ZP11N
 *    La ZP11N es el reporte de SAP con la producción notificada por OP. La app reconoce las columnas por su
 *    nombre (acepta variantes en español, inglés y los nombres técnicos de SAP) y asocia el "recurso" de SAP
 *    a cada máquina.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Campos que se buscan en la ZP11N: [clave, nombre para el usuario, expresión para reconocer el encabezado].
 * Los marcados con * son obligatorios.
 */
const ZP_FIELDS = [
  ['orden', 'Orden (OP) *', /^(orden|order|op|n[º°o.]?\s*orden|orden\s*(de)?\s*prod|aufnr|no\.?\s*orden)/i],
  ['fecha', 'Fecha *', /(fecha|date|fe\.|budat|d[ií]a)/i],
  ['hora', 'Hora', /^(hora|time|hr)/i],
  ['cantidad', 'Cantidad *', /(cantidad|ctd|cant\.?|qty|quantity|menge|buena|notif)/i],
  ['unidad', 'Unidad de medida', /^(u\.?\s?m\.?|um[eb]?|unidad|uom|meins|un\.?\s*med)/i],
  ['material', 'Material / referencia', /(material|matnr|referencia|c[oó]digo)/i],
  ['cmv', 'Clase de movimiento', /(cmv|clase\s*mov|bwart|^mov)/i],
  ['maquina', 'Máquina / recurso', /(m[aá]quina|recurso|puesto\s*de\s*trabajo|l[ií]nea|work\s*center|arbpl)/i]
];
