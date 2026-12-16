/**
 * @modulo datos-sap/zp11n-carga.js
 *
 * Carga de la ZP11N: detección de columnas, mapeo de máquinas, formato "por días", conciliación de la
 * secuencia SAP vs programa y agregado de la producción.
 *
 * Clase Zp11nCarga — métodos: zpMachineValues, zpMachineValuesInfo, zpDefaultMachineMap, readSheetMatrix,
 *         detectHeader, guessMap, zpModal, zpWideToLong, zpReconcile, zpEstimate, addZPOrders, handleZPFile,
 *         zpAggregate
 *
 * Define: ZP_FIELDS
 * Usa:    archivo/guardar-abrir.js, configuracion-linea.js, datos-sap/mb51.js,
 *         datos-sap/zp11n-verificacion.js, excel/actualizar.js, interfaz/eventos.js, interfaz/modal.js,
 *         interfaz/render.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/gantt.js,
 *         vistas/novedades.js
 */
'use strict';
class Zp11nCarga {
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
        const e = Zp11nCarga.zpEstimate(z, maq);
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
      const MH = Mb51.mhtmlSheets(buf);
      if (MH) rows = MH.sort((a, b) => b.length - a.length)[0];
      else {
        const wb = XLSX.read(buf, {type: 'array', cellDates: false, raw: false, codepage: 65001});
        rows = Zp11nCarga.readSheetMatrix(wb);
      }
    } catch (e) {
      return Util.toast('No se pudo leer el archivo: ' + e.message, 5000);
    }
    if (!rows || !rows.length) return Util.toast('El archivo está vacío');
    const W = Zp11nCarga.zpWideToLong(rows);
    let hi, hdr, data;
    if (W) {
      hi = 0;
      hdr = W.hdr;
      data = W.data;
    } else {
      hi = Zp11nCarga.detectHeader(rows);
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
      : Zp11nCarga.guessMap(hdr, S.zpMap);
    let mmap = null;
    let REC = {props: [], qty: []};
    const opsProg = new Set(S.ordenes.filter(o => o.op).map(o => Motor.opKey(o.op)));
    const selF = k =>
      `<select class="inp sm" data-mapk="${k}"><option value="">— no usar —</option>${hdr.map(h => (h ? `<option ${map[k] === h ? 'selected' : ''}>${Util.esc(h)}</option>` : '')).join('')}</select>`;
    Modal.modal({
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
          const vals = W ? Zp11nCarga.zpMachineValuesInfo(W.info) : Zp11nCarga.zpMachineValues(hdr, data, map);
          mmap = Zp11nCarga.zpDefaultMachineMap(vals, mmap);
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
          REC = Zp11nCarga.zpReconcile(W.info, mmap);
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
            ${REC.props.map(({o, z}) => `<tr><td><input type="checkbox" data-rec="${o.id}" data-sapop="${Util.esc(z.op)}" ${chk(keep[o.id], !o.op)}></td><td>${mn(o.maq)}</td><td>${Eventos.posOf(o)}</td><td>${z.seq || ''}</td><td>${Util.esc(o.ref)}</td><td>${o.op ? Util.esc(o.op) : '<span class="muted">sin OP</span>'}</td><td><b>${Util.esc(z.op)}</b></td><td style="text-align:right">${Util.n0(o.cajas)}</td><td style="text-align:right">${z.total != null ? Util.n0(z.total) : ''}</td><td>${Util.esc(z.estado || '')}</td></tr>`).join('')}
            </tbody></table><div class="hint">Marque para cambiar la OP del programa por la de SAP. Las órdenes sin OP vienen marcadas; las que ya tienen OP solo se cambian si usted lo marca.</div></div>`;
          if (REC.quitar.length)
            h += `<div class="fld" style="margin-top:10px"><label>OP del programa que ya no están en la secuencia de SAP (posiblemente eliminadas)</label>
            <table class="cfg" style="width:auto"><thead><tr><th>Quitar</th><th>Máquina</th><th>#</th><th>OP</th><th>Referencia</th><th>Cajas</th><th>Producido</th></tr></thead><tbody>
            ${REC.quitar.map(({o, prod}) => `<tr><td><input type="checkbox" data-zdel="${o.id}" ${chk(keepD[o.id], false)}></td><td>${mn(o.maq)}</td><td>${Eventos.posOf(o)}</td><td>${Util.esc(o.op)}</td><td>${Util.esc(o.ref)}</td><td style="text-align:right">${Util.n0(o.cajas)}</td><td style="text-align:right">${prod ? Util.n1(prod) : '–'}</td></tr>`).join('')}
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
          Zp11nVerificacion.zpCalDraw(
            ov,
            Zp11nCarga.zpAggregate(hdr, data, map, Util.$('#zpU', ov).value, Util.$('#zpDay', ov).checked, mmap)
          );
          readMap(ov);
          if (ov._lastMaqCol !== map.maquina) {
            ov._lastMaqCol = map.maquina;
            drawMaq();
          }
          Util.$$('[data-zpm]', ov).forEach(s => (mmap[s.dataset.zpm] = s.value));
          const res = Zp11nVerificacion.zpFilterRange(
            Zp11nCarga.zpAggregate(hdr, data, map, Util.$('#zpU', ov).value, Util.$('#zpDay', ov).checked, mmap),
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
            ${Zp11nVerificacion.zpCheckHtml(res, opsProg, ov)}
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
        const res = Zp11nVerificacion.zpFilterRange(
          Zp11nCarga.zpAggregate(hdr, data, map, Util.$('#zpU', ov).value, Util.$('#zpDay', ov).checked, mmap),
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
          desc: `#${Eventos.posOf(o)} ref ${o.ref}: OP ${o.op || '(sin OP)'} → ${z.op} (según ZP11N)`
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
            if (newSel.length) addedNew = Zp11nCarga.addZPOrders(newSel, W.info);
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
            const vals = W ? Zp11nCarga.zpMachineValuesInfo(W.info) : Zp11nCarga.zpMachineValues(hdr, data, map);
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
        if (UI.tab === 'nov') Render.render();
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
}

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
