/**
 * carpeta-sharepoint.js
 *
 * Clase CarpetaSP: guarda el Excel del programa directamente en una carpeta de SharePoint sincronizada con
 * OneDrive en el PC (botón "Sincronizar" de SharePoint). OneDrive sube los cambios a SharePoint en segundos.
 *
 *   Vincular carpeta  → se escoge la carpeta sincronizada (una sola vez; el navegador la recuerda y, al abrir la
 *                        herramienta de nuevo, pide confirmar el permiso con un clic).
 *   Crear copia       → escribe en la carpeta un archivo NUEVO con el nombre de la descarga (programa, fecha y
 *                        hora) y la herramienta queda conectada a esa copia.
 *   Cargar cambios    → sobrescribe la copia conectada con lo que hay ahora en la herramienta. Antes avisa si el
 *                        archivo cambió en la carpeta desde la última carga (alguien lo editó o llegó una versión
 *                        nueva) o si está abierto en Excel en este PC.
 *   Conectar a un archivo existente → escoger un .xlsm/.xlsx que ya está en la carpeta.
 *
 * Usa la API de acceso a archivos de Edge / Chrome (showDirectoryPicker). El Excel se genera con la misma función
 * de "Descargar Excel": mientras se guarda en la carpeta, la descarga se intercepta (CarpetaSP.captura).
 *
 * Configuración por programa: CarpetaSP.config({clave, exportar, toast, cont}).
 */
'use strict';

class CarpetaSP {
  static C = {clave: 'programa', exportar: null, toast: m => alert(m), cont: null};
  static captura = null; // (blob, nombre) => …  mientras se genera el Excel para la carpeta
  static dir = null; // FileSystemDirectoryHandle
  static info = {archivo: '', mod: 0, carga: ''}; // archivo conectado, lastModified tras la última carga, fecha

  static config(c) {
    Object.assign(CarpetaSP.C, c);
    CarpetaSP.cargarEstado().then(() => CarpetaSP.pintar());
  }

  static soportado() {
    return typeof window.showDirectoryPicker === 'function';
  }

  // ── IndexedDB: la carpeta (handle) y el archivo conectado, por programa ──
  static db() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('carpeta-sharepoint', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  static async kv(k, v) {
    const db = await CarpetaSP.db();
    return new Promise((res, rej) => {
      const tx = db.transaction('kv', v === undefined ? 'readonly' : 'readwrite');
      const st = tx.objectStore('kv');
      const r = v === undefined ? st.get(k) : v === null ? st.delete(k) : st.put(v, k);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  static async cargarEstado() {
    try {
      CarpetaSP.dir = (await CarpetaSP.kv(CarpetaSP.C.clave + ':dir')) || null;
      CarpetaSP.info = (await CarpetaSP.kv(CarpetaSP.C.clave + ':info')) || {archivo: '', mod: 0, carga: ''};
    } catch (e) {
      console.warn('CarpetaSP', e);
    }
  }
  static async guardarEstado() {
    await CarpetaSP.kv(CarpetaSP.C.clave + ':dir', CarpetaSP.dir || null);
    await CarpetaSP.kv(CarpetaSP.C.clave + ':info', CarpetaSP.info);
  }

  // ── permisos y carpeta ──
  static async permiso(pedir) {
    if (!CarpetaSP.dir) return false;
    const o = {mode: 'readwrite'};
    if ((await CarpetaSP.dir.queryPermission(o)) === 'granted') return true;
    return pedir ? (await CarpetaSP.dir.requestPermission(o)) === 'granted' : false;
  }
  static async vincular() {
    if (!CarpetaSP.soportado()) return CarpetaSP.C.toast('Este navegador no permite guardar en carpetas. Abra la herramienta en Microsoft Edge o Google Chrome.');
    try {
      const d = await window.showDirectoryPicker({id: 'sharepoint-' + CarpetaSP.C.clave, mode: 'readwrite'});
      CarpetaSP.dir = d;
      // si la carpeta cambió, la copia conectada deja de valer
      if (CarpetaSP.info.archivo && !(await CarpetaSP.existe(CarpetaSP.info.archivo))) CarpetaSP.info = {archivo: '', mod: 0, carga: ''};
      await CarpetaSP.guardarEstado();
      CarpetaSP.pintar();
      CarpetaSP.C.toast('Carpeta vinculada: ' + d.name);
    } catch (e) {
      if (e.name !== 'AbortError') CarpetaSP.C.toast('No se pudo vincular la carpeta: ' + e.message);
    }
  }
  static async asegurarCarpeta() {
    if (!CarpetaSP.dir) {
      await CarpetaSP.vincular();
      return !!CarpetaSP.dir;
    }
    if (await CarpetaSP.permiso(true)) return true;
    CarpetaSP.C.toast('Sin permiso para escribir en la carpeta ' + CarpetaSP.dir.name + '.');
    return false;
  }
  static async existe(nombre) {
    try {
      await CarpetaSP.dir.getFileHandle(nombre);
      return true;
    } catch (e) {
      return false;
    }
  }

  // ── generar el Excel con la misma función de "Descargar Excel", sin descargarlo ──
  static generar() {
    return new Promise((res, rej) => {
      let listo = false;
      CarpetaSP.captura = (blob, nombre) => {
        listo = true;
        CarpetaSP.captura = null;
        res({blob, nombre});
      };
      Promise.resolve()
        .then(() => CarpetaSP.C.exportar())
        .then(() => {
          if (!listo) {
            CarpetaSP.captura = null;
            rej(new Error('No se generó el Excel.'));
          }
        })
        .catch(e => {
          CarpetaSP.captura = null;
          rej(e);
        });
    });
  }
  static async escribir(nombre, blob) {
    const fh = await CarpetaSP.dir.getFileHandle(nombre, {create: true});
    const w = await fh.createWritable();
    await w.write(blob);
    await w.close();
    const f = await fh.getFile();
    CarpetaSP.info = {archivo: nombre, mod: f.lastModified, carga: new Date().toISOString()};
    await CarpetaSP.guardarEstado();
  }
  static nombreLibre(nombre) {
    return (async () => {
      if (!(await CarpetaSP.existe(nombre))) return nombre;
      const m = /^(.*?)(\.[^.]+)$/.exec(nombre) || [null, nombre, ''];
      for (let i = 2; i < 100; i++) if (!(await CarpetaSP.existe(`${m[1]} (${i})${m[2]}`))) return `${m[1]} (${i})${m[2]}`;
      return `${m[1]} ${Date.now()}${m[2]}`;
    })();
  }

  // ── acciones ──
  static async crearCopia() {
    if (!(await CarpetaSP.asegurarCarpeta())) return;
    try {
      CarpetaSP.ocupado('Creando la copia en ' + CarpetaSP.dir.name + '…');
      const {blob, nombre} = await CarpetaSP.generar();
      const nm = await CarpetaSP.nombreLibre(nombre);
      await CarpetaSP.escribir(nm, blob);
      CarpetaSP.C.toast(`Copia creada en ${CarpetaSP.dir.name}: ${nm}. OneDrive la sube a SharePoint en unos segundos.`);
    } catch (e) {
      CarpetaSP.C.toast('No se pudo crear la copia: ' + e.message);
    } finally {
      CarpetaSP.ocupado(null);
      CarpetaSP.pintar();
    }
  }
  static async cargarCambios() {
    if (!CarpetaSP.info.archivo) return CarpetaSP.C.toast('Primero cree una copia o conecte un archivo de la carpeta.');
    if (!(await CarpetaSP.asegurarCarpeta())) return;
    const nm = CarpetaSP.info.archivo;
    try {
      if (!(await CarpetaSP.existe(nm))) {
        if (!confirm(`El archivo «${nm}» ya no está en la carpeta ${CarpetaSP.dir.name} (lo movieron, renombraron o borraron).\n¿Crearlo de nuevo con lo que hay en la herramienta?`)) return;
      } else {
        const f = await (await CarpetaSP.dir.getFileHandle(nm)).getFile();
        if (CarpetaSP.info.mod && f.lastModified > CarpetaSP.info.mod + 2000) {
          const cuando = new Date(f.lastModified).toLocaleString('es-CO');
          if (!confirm(`«${nm}» cambió en la carpeta desde su última carga (modificado ${cuando}).\nAlguien pudo editarlo en SharePoint o en Excel.\n\n¿Sobrescribirlo con lo que hay en la herramienta? (SharePoint guarda la versión anterior en su historial)`)) return;
        }
        if (await CarpetaSP.existe('~$' + nm.slice(2)) || (await CarpetaSP.existe('~$' + nm))) {
          if (!confirm(`«${nm}» parece estar abierto en Excel en este PC.\nSi se sobrescribe mientras está abierto, OneDrive puede guardar una copia aparte con el conflicto.\n\n¿Cargar los cambios de todas formas?`)) return;
        }
      }
      CarpetaSP.ocupado('Cargando cambios en ' + nm + '…');
      const {blob} = await CarpetaSP.generar();
      await CarpetaSP.escribir(nm, blob);
      CarpetaSP.C.toast(`Cambios cargados en ${nm}. OneDrive lo sube a SharePoint en unos segundos.`);
    } catch (e) {
      CarpetaSP.C.toast('No se pudieron cargar los cambios: ' + e.message);
    } finally {
      CarpetaSP.ocupado(null);
      CarpetaSP.pintar();
    }
  }
  static async conectarExistente() {
    if (!(await CarpetaSP.asegurarCarpeta())) return;
    try {
      const [fh] = await window.showOpenFilePicker({
        startIn: CarpetaSP.dir,
        multiple: false,
        types: [{description: 'Excel', accept: {'application/vnd.ms-excel.sheet.macroEnabled.12': ['.xlsm'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx']}}]
      });
      const ruta = await CarpetaSP.dir.resolve(fh);
      if (!ruta || ruta.length !== 1)
        return CarpetaSP.C.toast(`Escoja un archivo que esté directamente dentro de la carpeta ${CarpetaSP.dir.name}.`);
      const f = await fh.getFile();
      CarpetaSP.info = {archivo: f.name, mod: f.lastModified, carga: ''};
      await CarpetaSP.guardarEstado();
      CarpetaSP.C.toast('Conectado a ' + f.name + '. «Cargar cambios» lo sobrescribe con lo que hay en la herramienta.');
    } catch (e) {
      if (e.name !== 'AbortError') CarpetaSP.C.toast('No se pudo conectar el archivo: ' + e.message);
    } finally {
      CarpetaSP.pintar();
    }
  }
  static async desvincular() {
    if (!confirm('¿Quitar la carpeta vinculada? Los archivos que ya están en SharePoint no se tocan.')) return;
    CarpetaSP.dir = null;
    CarpetaSP.info = {archivo: '', mod: 0, carga: ''};
    await CarpetaSP.guardarEstado();
    CarpetaSP.pintar();
  }

  // ── interfaz: bloque con los botones dentro de C.cont ──
  static ocupado(msg) {
    const b = document.getElementById('spBusy');
    if (b) b.textContent = msg || '';
    document.querySelectorAll('[data-sp]').forEach(x => (x.disabled = !!msg));
  }
  static pintar() {
    const cont = typeof CarpetaSP.C.cont === 'string' ? document.querySelector(CarpetaSP.C.cont) : CarpetaSP.C.cont;
    if (!cont) return;
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
    const I = CarpetaSP.info,
      d = CarpetaSP.dir;
    const fecha = I.carga ? new Date(I.carga).toLocaleString('es-CO', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) : '';
    cont.innerHTML = !CarpetaSP.soportado()
      ? `<div class="sp-box"><div class="sp-t">SharePoint</div><div class="sp-m">Abra la herramienta en Edge o Chrome para guardar en la carpeta.</div></div>`
      : `<div class="sp-box">
        <div class="sp-t">SharePoint <span class="sp-m">· carpeta sincronizada</span></div>
        ${
          d
            ? `<div class="sp-m" title="Carpeta sincronizada con OneDrive">📁 <b>${esc(d.name)}</b></div>
               <div class="sp-m" title="${esc(I.archivo)}">${I.archivo ? `Conectado a: <b>${esc(I.archivo)}</b>${fecha ? `<br>última carga ${fecha}` : ''}` : 'Sin archivo conectado'}</div>
               <div class="sp-btns"><button data-sp="copia" title="Crea un archivo nuevo en la carpeta y queda conectado a él">Crear copia</button><button data-sp="cargar" class="sp-pri" ${I.archivo ? '' : 'disabled'} title="Sobrescribe el archivo conectado con lo que hay en la herramienta">Cargar cambios</button></div>
               <div class="sp-links"><a href="#" data-sp="existente">Conectar a un archivo de la carpeta</a> · <a href="#" data-sp="carpeta">Cambiar carpeta</a> · <a href="#" data-sp="quitar">Quitar</a></div>`
            : `<div class="sp-m">Sincronice la carpeta de SharePoint con OneDrive y vincúlela aquí.</div>
               <div class="sp-btns"><button data-sp="carpeta" class="sp-pri">Vincular carpeta</button></div>`
        }
        <div class="sp-m" id="spBusy"></div></div>`;
    const acc = {copia: CarpetaSP.crearCopia, cargar: CarpetaSP.cargarCambios, existente: CarpetaSP.conectarExistente, carpeta: CarpetaSP.vincular, quitar: CarpetaSP.desvincular};
    cont.querySelectorAll('[data-sp]').forEach(
      b =>
        (b.onclick = e => {
          e.preventDefault();
          acc[b.dataset.sp]();
        })
    );
  }
}
