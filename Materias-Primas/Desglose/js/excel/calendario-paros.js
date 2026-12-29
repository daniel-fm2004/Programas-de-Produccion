/**
 * js/excel/calendario-paros.js
 *
 * Clase CalendarioParos: lee el CALENDARIO V5 (carpeta de SharePoint sincronizada) y aplica los paros al MOT
 * de materias primas, igual que en los otros programas.
 *   Hojas que se leen:
 *     CALENDARIO_GENERAL  una fila por día de paro: ID línea, Fecha, Máquina, Máquina SR, Tipo de paro, Motivo,
 *                         Horas paro, Observación, Responsable (encabezado en la fila 1)
 *     EXCEPCIONES_MOT     MOT de un día puntual: Fecha, Máquina, MOT ese día (min), Equivale (h), Motivo / nota
 *                         (encabezado en la fila 3)
 *   Máquinas: CAST LINE 1, CAST LINE 2, PROMEA (= PERFORADORA) e INYECTORA (= INYECTORA 2).
 *   Cada paro entra al día como un paro más, marcado con su ID del calendario. Al volver a cargar, los paros que
 *   vinieron del calendario se reemplazan por los de ahora; los paros digitados a mano en el MOT no se tocan.
 *   El archivo se elige una vez; el navegador (Edge o Chrome) lo recuerda y "Actualizar" lo vuelve a leer.
 */
'use strict';

class CalendarioParos {
  /** Guarda / lee el archivo elegido (FileSystemFileHandle) en IndexedDB. */
  static calDb(modo, valor) {
    return new Promise(res => {
      try {
        const rq = indexedDB.open('calendarioParos', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('archivos');
        rq.onerror = () => res(null);
        rq.onsuccess = () => {
          const tx = rq.result.transaction('archivos', modo === 'leer' ? 'readonly' : 'readwrite');
          const st = tx.objectStore('archivos');
          const op = modo === 'leer' ? st.get('materias-primas') : st.put(valor, 'materias-primas');
          op.onsuccess = () => res(modo === 'leer' ? op.result || null : true);
          op.onerror = () => res(null);
        };
      } catch (e) {
        res(null);
      }
    });
  }

  /** Elige el archivo del calendario (o vuelve a leer el ya elegido) y lo aplica al MOT. */
  static async calCargar(elegir) {
    let h = elegir ? null : await CalendarioParos.calDb('leer');
    if (!h && window.showOpenFilePicker) {
      try {
        [h] = await window.showOpenFilePicker({
          types: [{description: 'Calendario de paros', accept: {'application/vnd.ms-excel': ['.xlsm', '.xlsx']}}]
        });
      } catch (e) {
        return; // se cerró la ventana
      }
      await CalendarioParos.calDb('guardar', h);
      calNombreMP = h.name;
    }
    if (!h) return CalendarioParos.calElegirSinPermiso();
    try {
      if (
        (await h.queryPermission({mode: 'read'})) !== 'granted' &&
        (await h.requestPermission({mode: 'read'})) !== 'granted'
      )
        return Interfaz.toast('Sin permiso para leer el calendario', true);
      await CalendarioParos.calAplicar(await (await h.getFile()).arrayBuffer(), h.name);
    } catch (e) {
      Interfaz.toast('No se pudo leer el calendario: ' + e.message, true);
    }
  }

  /** Navegador sin acceso a archivos guardados: se elige el archivo cada vez. */
  static calElegirSinPermiso() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.xlsm,.xlsx';
    inp.onchange = async () => {
      if (!inp.files[0]) return;
      calNombreMP = inp.files[0].name;
      await CalendarioParos.calAplicar(await inp.files[0].arrayBuffer(), inp.files[0].name);
    };
    inp.click();
  }

  /** Nombre normalizado de una máquina del calendario → clave de la máquina del programa. */
  static maquina(a, b, maquinas) {
    const n = s =>
      String(s ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/\s+/g, '');
    const ALIAS = {PROMEA: 'PERFORADORA', INYECTORA: 'INYECTORA2'};
    for (const x of [a, b]) {
      const k = ALIAS[n(x)] || n(x);
      const m = (maquinas || ST.machines).find(mm => n(mm.name) === k);
      if (m) return m;
    }
    return null;
  }

  /** Lee CALENDARIO_GENERAL y EXCEPCIONES_MOT del libro y los aplica al MOT del mes. */
  /**
   * Lee los paros (CALENDARIO_GENERAL) y las excepciones de MOT (EXCEPCIONES_MOT) de un mes.
   * @returns {paros: {clave: {aaaa-mm-dd: [{min, motivo…}]}}, exc: {clave: {aaaa-mm-dd: {base, nota}}}, otras, fueraMes} o {error}
   */
  static async leerParos(buf, ini, fin, maquinas) {
    Interfaz.busy('Leyendo el calendario de paros…');
    let G, X;
    try {
      const z = new Zip(buf),
        paths = await ExcelXml.sheetPaths(z),
        sst = await ExcelXml.sharedStrings(z);
      const hoja = async t => {
        const k = Object.keys(paths).find(x => x !== '__visible' && x.trim().toUpperCase() === t);
        if (!k) return null;
        const cols = new Set();
        for (let i = 1; i <= 20; i++) cols.add(Util.colLetter(i));
        const cells = ExcelXml.readCells(await z.text(paths[k]), cols, sst);
        let max = 0;
        for (const kk of cells.keys()) max = Math.max(max, +kk.split(':')[1]);
        return {cells, max};
      };
      G = await hoja('CALENDARIO_GENERAL');
      X = await hoja('EXCEPCIONES_MOT');
    } finally {
      Interfaz.busy(null);
    }
    if (!G) return {error: 'El archivo no tiene la hoja CALENDARIO_GENERAL'};
    const cv = (h, c, r) => ExcelXml.cv(h.cells, c, r);
    const norm = s =>
      String(s ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/\s+/g, '');
    const dia = v => {
      if (typeof v === 'number') return Util.isoDate(Util.fromSerial(v));
      const d = v ? new Date(v) : null;
      return d && !isNaN(d) ? Util.isoDate(d) : null;
    };
    // columnas de CALENDARIO_GENERAL por su título (fila 1)
    const col = {};
    for (let i = 1; i <= 20; i++) {
      const L = Util.colLetter(i);
      col[norm(cv(G, L, 1))] = L;
    }
    const c = {
      id: col[norm('ID línea')],
      fecha: col[norm('Fecha')],
      maq: col[norm('Máquina')],
      sr: col[norm('Máquina SR')],
      tipo: col[norm('Tipo de paro')],
      mot: col[norm('Motivo')],
      h: col[norm('Horas paro')],
      obs: col[norm('Observación')],
      resp: col[norm('Responsable')]
    };
    if (!c.fecha || !c.maq || !c.h) return {error: 'CALENDARIO_GENERAL no tiene las columnas Fecha, Máquina y Horas paro'};
    const enMes = k => k && k >= ini && k < fin;
    const paros = {},
      exc = {},
      otras = new Set();
    let fueraMes = 0;
    for (let r = 2; r <= G.max; r++) {
      const f = cv(G, c.fecha, r),
        mq = cv(G, c.maq, r);
      if (f == null || !mq) continue;
      const m = CalendarioParos.maquina(mq, c.sr && cv(G, c.sr, r), maquinas);
      if (!m) {
        otras.add(String(mq));
        continue;
      }
      const k = dia(f);
      if (!enMes(k)) {
        fueraMes++;
        continue;
      }
      const min = Math.round((+cv(G, c.h, r) || 0) * 60);
      if (!min) continue;
      const motivo = [c.mot && cv(G, c.mot, r), c.tipo && cv(G, c.tipo, r) && `(${cv(G, c.tipo, r)})`].filter(Boolean).join(' ');
      ((paros[m.key] = paros[m.key] || {})[k] = (paros[m.key] || {})[k] || []).push({
        min,
        motivo: motivo || 'Paro programado',
        cal: String((c.id && cv(G, c.id, r)) ?? ''),
        resp: (c.resp && cv(G, c.resp, r)) || '',
        obs: (c.obs && cv(G, c.obs, r)) || ''
      });
    }
    // EXCEPCIONES_MOT: datos desde la fila 4 (A = fecha, B = máquina, C = MOT del día, E = nota)
    if (X)
      for (let r = 4; r <= X.max; r++) {
        const k = dia(cv(X, 'A', r)),
          m = cv(X, 'B', r) && CalendarioParos.maquina(cv(X, 'B', r), null, maquinas);
        const v = cv(X, 'C', r);
        if (!enMes(k) || !m || v == null || v === '') continue;
        (exc[m.key] = exc[m.key] || {})[k] = {base: Math.max(0, Math.min(1440, Math.round(+v || 0))), nota: cv(X, 'E', r) || ''};
      }
    return {paros, exc, otras, fueraMes};
  }

  static async calAplicar(buf, nombre) {
    const L = await CalendarioParos.leerParos(buf, Interfaz.isoDay(ST.origin), Interfaz.isoDay(ST.month_end), ST.machines);
    if (L.error) return Interfaz.toast(L.error, true);
    const {paros, exc, otras, fueraMes} = L;
    // novedades frente a la carga anterior
    const detalle = [];
    for (const m of ST.machines) {
      const antes = new Map();
      for (const d of m.calendar) for (const p of (d.mot && d.mot.paros) || []) if (p.cal) antes.set(p.cal, {...p, k: Interfaz.isoDay(d.date)});
      for (const [k, ps] of Object.entries(paros[m.key] || {}))
        for (const p of ps) {
          const a = antes.get(p.cal);
          const est = !a ? 'nuevo' : a.k !== k || a.min !== p.min || a.motivo !== p.motivo ? 'modificado' : 'igual';
          detalle.push({maq: m.name, k, txt: p.motivo, min: p.min, est});
          antes.delete(p.cal);
        }
      for (const a of antes.values()) detalle.push({maq: m.name, k: a.k, txt: a.motivo, min: a.min, est: 'eliminado'});
      for (const [k, x] of Object.entries(exc[m.key] || {}))
        detalle.push({maq: m.name, k, txt: `MOT del día: ${Mot.H(x.base)} h${x.nota ? ' · ' + x.nota : ''}`, min: null, est: 'nuevo'});
    }
    const nP = Object.values(paros).reduce((a, x) => a + Object.values(x).flat().length, 0),
      nE = Object.values(exc).reduce((a, x) => a + Object.keys(x).length, 0);
    const st = await Interfaz.op({
      op: 'mot_calendario',
      archivo: nombre,
      paros,
      exc,
      desc: `Calendario de paros (${nombre}): ${nP} paros y ${nE} excepciones de MOT`
    });
    if (!st) return;
    const EST = {nuevo: ['Nuevo', 'ok'], modificado: ['Modificado', 'warn'], eliminado: ['Eliminado', 'late'], igual: ['Sin cambio', '']};
    const orden = {eliminado: 0, nuevo: 1, modificado: 2, igual: 3};
    const filas = detalle
      .sort((a, b) => orden[a.est] - orden[b.est] || a.maq.localeCompare(b.maq) || a.k.localeCompare(b.k))
      .map(
        x =>
          `<tr${x.est === 'eliminado' ? ' style="text-decoration:line-through;opacity:.75"' : ''}><td>${Interfaz.esc(x.maq)}</td><td>${Interfaz.fmtD(x.k, false)}</td><td>${Interfaz.esc(x.txt)}</td><td class="num">${x.min == null ? '' : Mot.H(x.min) + ' h'}</td><td><span class="tag ${EST[x.est][1]}">${EST[x.est][0]}</span></td></tr>`
      )
      .join('');
    Interfaz.modal(`<div class="dbwin"><div class="dbhead"><div><h3>Calendario de paros aplicado</h3>
      <div class="small muted">${Interfaz.esc(nombre)} · ${nP} paros y ${nE} excepciones de MOT en el mes. Los paros digitados a mano se conservan; los del calendario se reemplazan cada vez que se actualiza.</div></div>
      <button class="icon" data-close title="Cerrar">✕</button></div>
      ${filas ? `<div class="dbscroll"><table class="xl"><thead><tr class="only"><th>Máquina</th><th>Fecha</th><th>Paro</th><th class="num">Horas</th><th>Novedad</th></tr></thead><tbody>${filas}</tbody></table></div>` : '<p>No hay paros de las máquinas de materias primas en el mes del programa.</p>'}
      ${fueraMes ? `<p class="muted small">${fueraMes} días de paro de estas máquinas son de otros meses y no se aplicaron.</p>` : ''}
      ${otras.size ? `<p class="muted small">Máquinas de otras líneas (no aplican aquí): ${[...otras].map(Interfaz.esc).join(', ')}</p>` : ''}</div>`);
  }
}

/** Nombre del archivo del calendario recordado (para el botón de la pestaña MOT). */
let calNombreMP = null;
CalendarioParos.calDb('leer').then(h => {
  calNombreMP = h ? h.name : null;
  if (h && typeof V !== 'undefined' && V.tab === 'mot' && ST && ST.loaded) Interfaz.render();
});
