/**
 * @modulo motor/guardado-automatico.js
 *
 * Guardado automático en IndexedDB del navegador.
 *
 * Define: DBNAME, IDB, localDay, bookIdOf
 * Usa:    interfaz/utilidades.js, motor/fechas-y-utilidades.js, motor/sesion.js
 */
'use strict';

// Todo queda en el equipo: el programa base, el estado de trabajo, el historial completo y un corte por día.
const DBNAME = 'ProgramadorMP',
  DBVER = 1;

/**
 * Almacenamiento en IndexedDB del navegador: libros (Excel), sesiones (estado de trabajo) y cortes diarios.
 */
const IDB = {
  _db: null,
  available() {
    return typeof indexedDB !== 'undefined';
  },
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const rq = indexedDB.open(DBNAME, DBVER);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', {keyPath: 'id'});
        if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', {keyPath: 'id'});
        if (!db.objectStoreNames.contains('days')) {
          const s = db.createObjectStore('days', {keyPath: 'key'});
          s.createIndex('book', 'book');
        }
      };
      rq.onsuccess = () => {
        this._db = rq.result;
        res(this._db);
      };
      rq.onerror = () => rej(rq.error || new Error('No se pudo abrir el almacenamiento del navegador'));
    });
  },
  async tx(store, mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode),
        s = t.objectStore(store);
      let out;
      const r = fn(s);
      if (r && 'onsuccess' in r) r.onsuccess = () => (out = r.result);
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Almacenamiento lleno o bloqueado'));
    });
  },
  put(store, v) {
    return this.tx(store, 'readwrite', s => s.put(v));
  },
  get(store, k) {
    return this.tx(store, 'readonly', s => s.get(k));
  },
  all(store) {
    return this.tx(store, 'readonly', s => s.getAll());
  },
  del(store, k) {
    return this.tx(store, 'readwrite', s => s.delete(k));
  },
  async byBook(id) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const rq = db.transaction('days').objectStore('days').index('book').getAll(id);
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
  },
  async delBook(id) {
    for (const d of await this.byBook(id)) await this.del('days', d.key);
    await this.del('sessions', id);
    await this.del('books', id);
  }
};

/** Fecha local "aaaa-mm-dd". */
const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Identificador de un libro: nombre + tamaño + CRC-32. Así se reconoce el mismo archivo al volver a abrirlo.
 */
function bookIdOf(buf, name) {
  return `${String(name).replace(/\.[^.]+$/, '')}·${buf.byteLength}·${crc32(new Uint8Array(buf)).toString(16)}`;
}
