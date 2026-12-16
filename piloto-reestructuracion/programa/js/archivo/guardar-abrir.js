/**
 * @modulo archivo/guardar-abrir.js
 *
 * Guardar y abrir el archivo .json con todos los meses del espacio de trabajo.
 *
 * Clase Archivo — métodos: fileName, abToB64, b64ToAb, buildSaveData, saveFile, openFile, loadJSON
 * Usa:    configuracion-linea.js, interfaz/modal.js, interfaz/render.js, nucleo/estado.js,
 *         nucleo/utilidades.js, vistas/ruedas-y-ciclos.js, vistas/variaciones/historico.js
 */
'use strict';
class Archivo {
  /** Nombre de archivo a partir del nombre del programa (sin caracteres no permitidos). */
  static fileName() {
    return (S.nombre || 'Programa_' + LINE.nombre).replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_');
  }

  /** ArrayBuffer → base64 (por bloques de 32 KB para no desbordar la pila). */
  static abToB64(buf) {
    const u = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /** base64 → ArrayBuffer. */
  static b64ToAb(b64) {
    const s = atob(b64);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  }

  /**
   * Arma el archivo .json del espacio de trabajo: todos los meses, histórico de variaciones, ruedas y ciclos y
   * los Excel base (en base64).
   */
  static async buildSaveData() {
    Estado.persist();
    const plantillas = {};
    for (const st of Object.values(WS.meses)) {
      const id = st.excelBase && st.excelBase.id;
      if (id && id !== 'seed' && !plantillas[id]) {
        const t = await IDB.get('tpl:' + id);
        if (t) plantillas[id] = {nombre: t.nombre, b64: Archivo.abToB64(t.buf)};
      }
    }
    return JSON.stringify({
      version: 2,
      tipo: LINE.tipo + '-WS',
      guardado: new Date().toISOString(),
      activo: S.mes,
      meses: WS.meses,
      plantillas,
      varHist: WS.varHist || [],
      rc: WS.rc || null,
      rcReglas: WS.rcReglas || null,
      balMaqs: WS.balMaqs || null
    });
  }

  /**
   * Guarda el espacio de trabajo en un .json: en el mismo archivo si ya se abrió uno (navegadores que lo
   * permiten) o como descarga.
   */
  static async saveFile(asNew = false) {
    const data = await Archivo.buildSaveData();
    const nm =
      'Programa_' +
      LINE.nombre +
      '_' +
      Object.keys(WS.meses)
        .sort()
        .map(k => Estado.mesNombre(k).replace(' ', ''))
        .join('_') +
      '.json';
    try {
      if (window.showSaveFilePicker) {
        if (!UI.fileHandle || asNew)
          UI.fileHandle = await window.showSaveFilePicker({
            suggestedName: nm,
            types: [{description: 'Programa de ' + LINE.nombre.toLowerCase(), accept: {'application/json': ['.json']}}]
          });
        const w = await UI.fileHandle.createWritable();
        await w.write(data);
        await w.close();
        Estado.setDirty(false);
        Util.toast('Guardado en ' + UI.fileHandle.name + ' (' + Object.keys(WS.meses).length + ' meses)');
        return;
      }
    } catch (e) {
      if (e.name === 'AbortError') return;
      console.warn(e);
    }
    Util.download(new Blob([data], {type: 'application/json'}), nm);
    Estado.setDirty(false);
    Util.toast('Archivo descargado: ' + nm);
  }

  /** Abre un .json del espacio de trabajo. */
  static async openFile() {
    try {
      if (window.showOpenFilePicker) {
        const [h] = await window.showOpenFilePicker({
          types: [{description: 'Programa de ' + LINE.nombre.toLowerCase(), accept: {'application/json': ['.json']}}]
        });
        const txt = await (await h.getFile()).text();
        await Archivo.loadJSON(txt, h.name);
        UI.fileHandle = h;
        Estado.setDirty(false);
        return;
      }
    } catch (e) {
      if (e.name === 'AbortError') return;
      console.warn(e);
    }
    Util.$('#fileOpen').click();
  }

  /**
   * Carga un .json: espacio de trabajo completo (reemplaza o agrega meses) o un mes suelto de versiones
   * anteriores; recupera los Excel base guardados.
   */
  static async loadJSON(txt, name) {
    let st;
    try {
      st = JSON.parse(txt);
    } catch (e) {
      return Util.toast('El archivo no es un programa válido');
    }
    if (st.tipo === LINE.tipo + '-WS' && st.meses) {
      for (const [id, t] of Object.entries(st.plantillas || {}))
        await IDB.set('tpl:' + id, {nombre: t.nombre, buf: Archivo.b64ToAb(t.b64)});
      const ks = Object.keys(st.meses);
      const apply = merge => {
        if (st.rc && (st.rc.rows || []).length && (!merge || !RuedasCiclos.rcRows().length)) WS.rc = st.rc;
        if (st.rcReglas && (!merge || !WS.rcReglas)) WS.rcReglas = st.rcReglas;
        if (st.balMaqs && (!merge || !WS.balMaqs)) WS.balMaqs = st.balMaqs;
        if (!merge) WS.meses = {};
        for (const k of ks) WS.meses[k] = Estado.normalize(st.meses[k]);
        if (st.varHist) {
          if (!merge) WS.varHist = st.varHist;
          else {
            const have = new Set(VariacionesHistorico.vhAll().map(e => e.id));
            for (const e of st.varHist) if (!have.has(e.id)) VariacionesHistorico.vhAll().push(e);
          }
        }
        S = WS.meses[st.activo] || WS.meses[ks[0]];
        WS.activo = S.mes;
        undoStack = [];
        redoStack = [];
        Estado.persist();
        Render.render();
        Util.toast(`Abierto ${name}: ${ks.length} mes(es)`);
      };
      const extra = Object.keys(WS.meses).filter(k => !ks.includes(k));
      if (!extra.length) return apply(false);
      return Modal.modal({
        title: 'Abrir archivo',
        ok: 'Combinar',
        cancel: 'Cancelar',
        body: `El archivo trae ${ks.map(Estado.mesNombre).join(', ')}. En este navegador también hay ${extra.map(Estado.mesNombre).join(', ')}.<br><br><b>Combinar</b> conserva esos meses y reemplaza los que vienen en el archivo. <b>Solo el archivo</b> deja únicamente los meses del archivo.`,
        extra: `<button class="btn" data-only>Solo el archivo</button>`,
        onOk: () => apply(true),
        onOpen: ov =>
          (Util.$('[data-only]', ov).onclick = () => {
            ov.remove();
            apply(false);
          })
      });
    }
    if (!st.maquinas || !st.ordenes || (st.tipo && st.tipo !== LINE.tipo))
      return Util.toast('El archivo no contiene un programa de ' + LINE.nombre.toLowerCase());
    const n = Estado.normalize(st);
    const k = n.mes;
    const go = () => {
      Estado.addMonth(n);
      Estado.addLog('Programa', 'Mes abierto desde el archivo ' + name);
      Estado.persist();
      Util.toast('Programa abierto: ' + Estado.mesNombre(k));
    };
    if (WS.meses[k])
      return Modal.modal({
        title: 'Abrir programa',
        ok: 'Reemplazar',
        body: `${Util.esc(Estado.mesNombre(k))} ya está guardado. ¿Reemplazarlo con el contenido de ${Util.esc(name)}?`,
        onOk: go
      });
    go();
  }
}
