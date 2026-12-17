/**
 * js/general/linea-negocio.js
 *
 * Clase LineaNegocio: programa general. Nombre, siglas y color de la línea de negocio, sus máquinas y traerlas de uno o varios Excel.
 */
'use strict';

class LineaNegocio {
  /** ¿Es el programa general? (Tampones, Absorbentes y Wipes no usan nada de este archivo). */
  static esGeneral() {
    return LINE.tipo === 'GENERAL';
  }

  /** Datos de la línea de negocio guardados en el espacio de trabajo: nombre, logo y color. */
  static lnDatos() {
    WS.linea = WS.linea || {nombre: 'Nueva línea de negocio', logo: 'LN', color: '#2563eb'};
    return WS.linea;
  }

  /** "#2563eb" → [r, g, b]. */
  static lnRgb(h) {
    return [1, 3, 5].map(i => parseInt(String(h).slice(i, i + 2), 16) || 0);
  }

  /** Mezcla un color con blanco (t = 0 nada, 1 blanco) o con negro (t negativo). */
  static lnMezcla(h, t) {
    const c = LineaNegocio.lnRgb(h).map(v => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t)));
    return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Aplica la línea de negocio a la pantalla: nombre y logo del encabezado, título de la pestaña, colores de la
   * app (variables CSS) y LINE.machines a partir de las máquinas del mes (las usa el importador del Excel).
   */
  static lnAplicar() {
    if (!LineaNegocio.esGeneral() || !WS) return;
    const L = LineaNegocio.lnDatos();
    LINE.nombre = L.nombre;
    LINE.logo = L.logo;
    document.title = 'Programa de Producción · ' + L.nombre;
    const c = L.color,
      st = document.documentElement.style;
    const vars = {
      '--brand': LineaNegocio.lnMezcla(c, -0.1),
      '--brand-2': c,
      '--accent': LineaNegocio.lnMezcla(c, 0.45),
      '--bg': LineaNegocio.lnMezcla(c, 0.97),
      '--surface-2': LineaNegocio.lnMezcla(c, 0.975),
      '--line': LineaNegocio.lnMezcla(c, 0.9),
      '--line-2': LineaNegocio.lnMezcla(c, 0.8),
      '--s1': LineaNegocio.lnMezcla(c, 0.7),
      '--s2': LineaNegocio.lnMezcla(c, -0.1)
    };
    for (const [k, v] of Object.entries(vars)) st.setProperty(k, v);
    LINE.xl = [LineaNegocio.lnMezcla(c, -0.25), c, '#4A5568'];
    LINE.machines = (S ? S.maquinas : []).map(m => ({
      id: m.id,
      nombre: m.nombre,
      alias: [...new Set([m.nombre, m.id, ...(m.alias || [])])],
      zp: m.zpNombre || m.nombre
    }));
  }

  /** Color libre para una máquina nueva (no usado por otra máquina del mes). */
  static lnColorLibre(extra = []) {
    const usados = new Set(S.maquinas.map(m => m.color.toLowerCase()).concat(extra));
    return LN_COLORES.find(c => !usados.has(c)) || LN_COLORES[(S.maquinas.length + extra.length) % LN_COLORES.length];
  }

  /** Código libre para una máquina: el propuesto si no existe; si no, con un número. */
  static lnIdLibre(base, extra = []) {
    const usados = new Set(S.maquinas.map(m => m.id).concat(extra));
    let b = Util.normName(base || 'M')
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 5);
    if (!b) b = 'M';
    if (!usados.has(b)) return b;
    for (let n = 2; ; n++) if (!usados.has(b + n)) return b + n;
  }

  /** Botón ＋ Máquina del programa general: máquina vacía con color y código propios. */
  static lnAddMaq() {
    return Estado.mutate(
      () => {
        const n = S.maquinas.length + 1;
        const id = LineaNegocio.lnIdLibre('M' + n);
        S.maquinas.push({
          id,
          nombre: 'MÁQUINA ' + n,
          alias: [],
          color: LineaNegocio.lnColorLibre(),
          mismaRef: 0,
          cambioDef: 0,
          zpNombre: ''
        });
        S.calendario[id] = {};
        S.matriz[id] = {};
      },
      'Máquina agregada',
      {log: {tipo: 'Configuración', desc: 'Máquina agregada a la línea de negocio'}}
    );
  }

  /**
   * Pestaña "Línea de negocio": nombre, logo y color de la línea; sus máquinas (crear, renombrar, nombres con
   * que aparecen en los Excel, quitar) y traer máquinas de uno o varios Excel.
   */
  static renderLinea(main) {
    const L = LineaNegocio.lnDatos();
    const cuenta = id => S.ordenes.filter(o => o.maq === id && o.tipo !== 'paro').length;
    const refs = id => S.catalogo.filter(c => c.maq === id).length;
    main.innerHTML = `<div class="page-title"><h2>Línea de negocio</h2><span class="sub">El programa se arma aquí: la línea, sus máquinas y de dónde salen sus datos. El Excel se descarga al final como entregable.</span></div>
    ${
      S.maquinas.length
        ? ''
        : `<section class="card"><div class="card-b"><b>Para empezar:</b> 1) póngale nombre, siglas y color a la línea; 2) traiga sus máquinas desde uno o varios Excel de programa (por ejemplo las SARA de dos programas distintos) o créelas con ＋ Máquina; 3) revise referencias y velocidades en <b>Datos</b> y la disponibilidad en <b>MOT</b>. Después ya puede programar en Movimientos y descargar el Excel.</div></section>`
    }
    <div class="grid2">
    <section class="card"><div class="card-h"><h3>Identidad</h3></div><div class="card-b"><div class="frm">
      <div class="fld full"><label>Nombre de la línea de negocio</label><input class="inp" data-ln="nombre" value="${Util.esc(L.nombre)}"></div>
      <div class="fld"><label>Siglas del logo (2 o 3 letras)</label><input class="inp" maxlength="3" data-ln="logo" value="${Util.esc(L.logo)}"></div>
      <div class="fld"><label>Color de la línea</label><input type="color" data-ln="color" value="${Util.esc(L.color)}" style="width:60px;height:34px;border:0;background:none"></div>
    </div><div class="hint">El nombre, las siglas y el color salen en el encabezado, en la pestaña del navegador y en los encabezados del Excel que se descarga.</div></div></section>
    <section class="card"><div class="card-h"><h3>Traer máquinas desde Excel</h3></div><div class="card-b">
      <p>Lee un Excel de programa (estructura de Absorbentes o Wipes: MOVIMIENTOS, GANTT y DATOS) y deja elegir qué máquinas traer, con su secuencia, OP, referencias, velocidades, MOT y producción real. Se puede repetir con varios Excel para juntar máquinas de distintos programas en esta línea.</p>
      <button class="btn primary" data-act="lnImp">📥 Traer máquinas desde un Excel…</button>
      <div class="hint">Si una máquina con el mismo nombre ya está en la línea, se reemplazan sus datos por los del Excel.</div>
    </div></section></div>
    <section class="card"><div class="card-h"><h3>Máquinas de la línea (${S.maquinas.length})</h3><div style="flex:1"></div><button class="btn sm" data-act="addMaq">＋ Máquina</button></div>
    <div class="card-b" style="padding:0"><table class="cfg"><thead><tr><th>Color</th><th>Código</th><th>Nombre</th><th>Nombres en los Excel (separados por coma)</th><th>Nombre en la ZP11N</th><th>Órdenes</th><th>Referencias</th><th></th></tr></thead><tbody>
    ${
      S.maquinas
        .map(
          (
            m,
            i
          ) => `<tr><td><input type="color" data-mq="${i}" data-k="color" value="${m.color}" style="border:0;width:36px;height:26px;background:none;cursor:pointer"></td>
      <td><b>${Util.esc(m.id)}</b></td>
      <td><input class="cell-in" data-mq="${i}" data-k="nombre" value="${Util.esc(m.nombre)}"></td>
      <td><input class="cell-in" style="width:260px" data-lnm="${i}" value="${Util.esc((m.alias || []).join(', '))}" placeholder="p. ej. SARA 7, SA7"></td>
      <td><input class="cell-in" style="width:170px" data-mq="${i}" data-k="zpNombre" value="${Util.esc(m.zpNombre || '')}"></td>
      <td style="text-align:right">${cuenta(m.id)}</td><td style="text-align:right">${refs(m.id)}</td>
      <td><button class="iconbtn del" data-act="delMaq" data-i="${i}" title="Quitar máquina (solo si no tiene órdenes)">✕</button></td></tr>`
        )
        .join('') ||
      `<tr><td colspan="8" class="muted" style="padding:14px;text-align:center">Todavía no hay máquinas</td></tr>`
    }
    </tbody></table></div></section>`;
  }

  /** Cambio en un campo de la pestaña Línea de negocio (data-ln = identidad; data-lnm = nombres en los Excel). */
  static lnCambio(t) {
    if (t.dataset.ln) {
      const L = LineaNegocio.lnDatos();
      const v = t.value.trim();
      if (t.dataset.ln === 'logo') L.logo = (v || 'LN').toUpperCase().slice(0, 3);
      else if (t.dataset.ln === 'nombre') L.nombre = v || 'Línea de negocio';
      else L.color = v;
      Estado.persist();
      Estado.setDirty(true);
      Interfaz.render();
      return true;
    }
    if (t.dataset.lnm != null) {
      const m = S.maquinas[+t.dataset.lnm];
      const al = t.value
        .split(',')
        .map(x => x.trim())
        .filter(Boolean);
      Estado.mutate(() => (m.alias = al), '', {
        log: {tipo: 'Configuración', desc: `${m.nombre}: nombres en los Excel ${al.join(', ')}`}
      });
      return true;
    }
    return false;
  }

  /* ── Traer máquinas desde un Excel ── */

  /** Filas de una hoja como matriz (desde A1). */
  static lnFilas(wb, n) {
    const k = wb.SheetNames.find(x => Util.normName(x) === Util.normName(n));
    const ws = k ? wb.Sheets[k] : null;
    if (!ws || !ws['!ref']) return [];
    const R = XLSX.utils.decode_range(ws['!ref']);
    R.s.r = 0;
    R.s.c = 0;
    return XLSX.utils.sheet_to_json(ws, {header: 1, raw: true, defval: null, range: R, blankrows: true});
  }

  /**
   * Máquinas que trae un Excel de programa: los bloques de MOVIMIENTOS (rótulo a la izquierda de REFERENCIA) con
   * su bloque del GANTT y su nombre en DATOS. Los empareja por nombre y por el código que DATOS asigna a cada
   * máquina (columna que traduce el nombre al código del bloque, p. ej. "FLATPACK 4" → "FP4").
   * @returns {{maqs: [{mov, gantt, datos, nombre}], gantts: string[], datos: string[]}}
   */
  static lnDetectar(wb) {
    const nN = v => (v == null ? '' : Util.normName(String(v)));
    const k = v => nN(v).replace(/[^A-Z0-9]/g, '');
    const MV = LineaNegocio.lnFilas(wb, 'MOVIMIENTOS'),
      G = LineaNegocio.lnFilas(wb, 'GANTT');
    const mov = [];
    for (const r of MV) {
      if (!r) continue;
      // encabezado de un bloque de máquina: REFERENCIA seguida de CAJAS PROG (otras tablas también dicen REFERENCIA)
      const c = r.findIndex((x, j) => nN(x) === 'REFERENCIA' && nN(r[j + 1]).startsWith('CAJAS'));
      if (c < 1 || r[c - 1] == null || r[c - 1] === '') continue;
      const lbl = String(r[c - 1]).trim();
      if (!mov.some(x => k(x) === k(lbl))) mov.push(lbl);
    }
    const gantts = [];
    const D0 = LineaNegocio.lnFilas(wb, 'DATOS');
    const conocidos = new Set(mov.map(k).concat(D0.flatMap(r => (r || []).filter(x => typeof x === 'string').map(k))));
    for (let i = 0; i < G.length - 1; i++) {
      const r = G[i] || [],
        sig = (G[i + 1] || []).map(nN);
      if (!sig.includes('OP')) continue;
      // el rótulo del bloque: el texto que coincide con una máquina de MOVIMIENTOS o DATOS; si ninguno, el más largo
      const txt = r.slice(0, 8).filter(x => typeof x === 'string' && x.trim() && !['OP', 'SEC', '#'].includes(nN(x)));
      const parecido = x => {
        const kx = k(x);
        return kx.length >= 3 && [...conocidos].some(c => c.length >= 3 && (c.startsWith(kx) || kx.startsWith(c)));
      };
      const lbl =
        txt.find(x => conocidos.has(k(x))) || txt.find(parecido) || txt.sort((a, b) => b.length - a.length)[0];
      if (lbl && !gantts.some(x => k(x) === k(lbl))) gantts.push(lbl.trim());
    }
    const datos = [],
      codigo = {}; // nombre en DATOS → código del bloque de MOVIMIENTOS
    const D = D0;
    const hi = D.findIndex(r => r && r.some(x => nN(x) === 'REFERENCIA'));
    if (hi >= 0) {
      const H = D[hi].map(nN);
      const cM = H.findIndex(h => h.startsWith('MAQUINA'));
      for (const r of D.slice(hi + 1)) {
        if (!r || cM < 0 || r[cM] == null || r[cM] === '') continue;
        const nom = String(r[cM]).trim();
        if (!datos.some(x => k(x) === k(nom))) datos.push(nom);
        if (!codigo[k(nom)]) {
          const cod = r.find((x, j) => j !== cM && x != null && mov.some(m => k(m) === k(x)));
          if (cod != null) codigo[k(nom)] = k(cod);
        }
      }
    }
    const maqs = mov.map((lbl, i) => {
      const kl = k(lbl);
      const dat =
        datos.find(d => codigo[k(d)] === kl) ||
        datos.find(d => k(d) === kl) ||
        datos.find(d => k(d).startsWith(kl) || kl.startsWith(k(d))) ||
        '';
      const kd = k(dat);
      const gan =
        gantts.find(g => k(g) === kl || (kd && k(g) === kd)) ||
        gantts.find(g => kd && (kd.startsWith(k(g)) || k(g).startsWith(kd))) ||
        gantts.at(i) ||
        '';
      return {mov: lbl, gantt: gan, datos: dat, nombre: (dat || gan || lbl).toUpperCase()};
    });
    return {maqs, gantts, datos};
  }

  /** Lee un Excel y abre la ventana para elegir qué máquinas traer a la línea de negocio. */
  static async lnImportar(file) {
    Util.toast('Leyendo ' + file.name + '…', 6000);
    let wb;
    try {
      const buf = await file.arrayBuffer();
      wb = XLSX.read(buf, {type: 'array', cellDates: false, sheets: LN_HOJAS, sheetRows: 60000});
    } catch (e) {
      return Util.toast('No se pudo leer el Excel: ' + e.message, 5000);
    }
    const det = LineaNegocio.lnDetectar(wb);
    if (!det.maqs.length)
      return Util.toast('No encontré máquinas en la hoja MOVIMIENTOS (bloques con la columna REFERENCIA)', 6000);
    const opc = (lista, sel) =>
      `<option value="">(ninguno)</option>` +
      lista.map(x => `<option ${x === sel ? 'selected' : ''} value="${Util.esc(x)}">${Util.esc(x)}</option>`).join('');
    const existe = n => S.maquinas.some(m => Util.normName(m.nombre) === Util.normName(n));
    const ov = Interfaz.modal({
      title: 'Traer máquinas desde ' + file.name,
      wide: true,
      ok: 'Traer las máquinas marcadas',
      body: `<p>Marque las máquinas que quiere traer a <b>${Util.esc(LineaNegocio.lnDatos().nombre)}</b>. El programa empareja cada bloque de MOVIMIENTOS con su bloque del GANTT y su nombre en DATOS; corríjalo si no es el correcto.</p>
      <div class="tscroll"><table class="cfg"><thead><tr><th></th><th>Bloque en MOVIMIENTOS</th><th>Bloque en el GANTT</th><th>Nombre en DATOS</th><th>Nombre en esta línea</th><th></th></tr></thead><tbody>
      ${det.maqs
        .map(
          (x, i) => `<tr><td><input type="checkbox" data-lnsel="${i}" checked></td><td><b>${Util.esc(x.mov)}</b></td>
        <td><select class="cell-in" data-lng="${i}">${opc(det.gantts, x.gantt)}</select></td>
        <td><select class="cell-in" data-lnd="${i}">${opc(det.datos, x.datos)}</select></td>
        <td><input class="cell-in" data-lnn="${i}" value="${Util.esc(x.nombre)}"></td>
        <td>${existe(x.nombre) ? '<span class="tag warn">ya está: se reemplaza</span>' : ''}</td></tr>`
        )
        .join('')}
      </tbody></table></div>
      <div class="hint">Se traen la secuencia y las OP, las referencias con su velocidad, %ME y conteo (DATOS), los tiempos de cambio, la disponibilidad (MOT) y la producción real de la hoja ZP11N. La fecha de inicio del programa se toma del primer Excel; los siguientes se alinean a esa fecha.</div>`,
      onOk: () => {
        const sel = det.maqs
          .map((x, i) => ({
            on: Util.$(`[data-lnsel="${i}"]`, ov).checked,
            mov: x.mov,
            gantt: Util.$(`[data-lng="${i}"]`, ov).value,
            datos: Util.$(`[data-lnd="${i}"]`, ov).value,
            nombre: Util.$(`[data-lnn="${i}"]`, ov).value.trim().toUpperCase() || x.nombre
          }))
          .filter(x => x.on);
        if (!sel.length) return Util.toast('No marcó ninguna máquina');
        try {
          LineaNegocio.lnTraer(wb, file.name, sel);
        } catch (e) {
          console.error(e);
          Util.toast('No se pudieron traer las máquinas: ' + e.message, 7000);
        }
      }
    });
  }

  /** Corre las claves de día (0, 1, 2…) de un objeto: la clave d pasa a d + dd (se descartan las que salen). */
  static lnCorrerDias(obj, dd, N) {
    if (!obj || !dd) return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const d = +k + dd;
      if (/^\d+$/.test(k) && d >= 0 && d < N) out[d] = v;
      else if (!/^\d+$/.test(k)) out[k] = v;
    }
    return out;
  }

  /** Corre un arreglo por día dd posiciones, con largo N (lo que queda fuera se descarta). */
  static lnCorrerArr(a, dd, N) {
    return Array.from({length: N}, (_, d) => (a && a[d - dd] != null ? a[d - dd] : 0));
  }

  /**
   * Trae al mes activo las máquinas elegidas de un Excel: lee el libro con el importador de Absorbentes y Wipes
   * (con esas máquinas como LINE.machines) y junta lo leído con lo que ya tiene la línea. Si el mes está vacío,
   * toma del Excel el inicio y los días del programa; si no, alinea los datos por día con el inicio actual.
   */
  static lnTraer(wb, nombreArchivo, sel) {
    const ids = [];
    const nuevas = sel.map(x => {
      const ya = S.maquinas.find(m => Util.normName(m.nombre) === Util.normName(x.nombre));
      const id = ya ? ya.id : LineaNegocio.lnIdLibre(x.mov, ids);
      ids.push(id);
      return {
        id,
        nombre: x.nombre,
        alias: [...new Set([x.mov, x.gantt, x.datos, x.nombre].filter(Boolean))],
        zp: x.datos || x.nombre,
        ya
      };
    });
    const prevM = LINE.machines;
    let st;
    LINE.machines = nuevas.map(({id, nombre, alias, zp}) => ({id, nombre, alias, zp}));
    try {
      st = ImportarExcel.importGeneric(wb, nombreArchivo);
      st.bd = DatosSap.bdFromWorkbook(wb, st);
    } finally {
      LINE.machines = prevM;
    }
    const vacio = !S.maquinas.length;
    const dd = vacio ? 0 : Math.round((Util.parseLocal(st.inicio) - Util.parseLocal(S.inicio)) / 864e5); // día 0 del Excel = día dd del mes
    if (!vacio && Math.abs(dd) > 15)
      throw new Error(
        `el Excel es de otro mes (empieza el ${st.inicio.slice(0, 10)} y este programa el ${S.inicio.slice(0, 10)}). Abra o cree ese mes primero.`
      );
    const colores = [];
    Estado.mutate(
      () => {
        const mesViejo = S.mes;
        if (vacio) {
          Object.assign(S, {inicio: st.inicio, dias: st.dias, horaDia: st.horaDia || 0, planFuente: 'app'});
          S.mes = Estado.mesKeyOf(S);
          if (S.mes !== mesViejo) {
            delete WS.meses[mesViejo];
            WS.meses[S.mes] = S;
            WS.activo = S.mes;
          }
        }
        const N = S.dias;
        for (const n of nuevas) {
          // las que ya estaban se reemplazan
          if (n.ya) {
            S.ordenes = S.ordenes.filter(o => o.maq !== n.id);
            S.catalogo = S.catalogo.filter(c => c.maq !== n.id);
          }
          const mx = st.maquinas.find(m => m.id === n.id) || {};
          const m = Object.assign({}, mx, {
            id: n.id,
            nombre: n.nombre,
            alias: n.alias,
            zpNombre: mx.zpNombre || n.zp,
            color: n.ya ? n.ya.color : LineaNegocio.lnColorLibre(colores)
          });
          colores.push(m.color.toLowerCase());
          if (n.ya) S.maquinas[S.maquinas.indexOf(n.ya)] = m;
          else S.maquinas.push(m);
          for (const o of st.ordenes.filter(o => o.maq === n.id)) {
            for (const f of ['real', 'realX', 'realF']) if (o[f]) o[f] = LineaNegocio.lnCorrerDias(o[f], dd, N);
            S.ordenes.push(o);
          }
          S.catalogo.push(...st.catalogo.filter(c => c.maq === n.id));
          S.matriz[n.id] = (st.matriz || {})[n.id] || {};
          S.calendario[n.id] = LineaNegocio.lnCorrerDias((st.calendario || {})[n.id] || {}, dd, N);
          const px = (st.planX || {})[n.id];
          if (px) {
            for (const v of Object.values(px.ord || {})) if (v && v.c) v.c = LineaNegocio.lnCorrerArr(v.c, dd, N);
            if (px.cal) px.cal = LineaNegocio.lnCorrerDias(px.cal, dd, N);
            S.planX = S.planX || {};
            S.planX[n.id] = px;
          }
          if (st.volMaq && st.volMaq[n.id]) (S.volMaq = S.volMaq || {})[n.id] = st.volMaq[n.id];
        }
        S.datosCols = [...new Set((S.datosCols || []).concat(st.datosCols || []))];
        S.zpMaqMap = Object.assign({}, S.zpMaqMap || {}, st.zpMaqMap || {});
        S.zpCargas = (S.zpCargas || []).concat(st.zpCargas || []);
        if (!S.bd && st.bd) S.bd = st.bd;
        Estado.rebuildZP(S);
      },
      `${nuevas.length} máquina${nuevas.length > 1 ? 's' : ''} traída${nuevas.length > 1 ? 's' : ''} desde ${nombreArchivo}`,
      {
        log: {
          tipo: 'Configuración',
          desc: `Máquinas traídas desde ${nombreArchivo}: ${nuevas.map(n => n.nombre).join(', ')}`
        }
      }
    );
  }
}

/** Colores para máquinas nuevas: bien distintos entre sí. */
const LN_COLORES = [
  '#2563eb',
  '#0d9488',
  '#c2410c',
  '#7c3aed',
  '#18be9d',
  '#15803d',
  '#a16207',
  '#0e7490',
  '#b91c1c',
  '#4338ca'
];

/** Hojas del Excel que se leen para traer máquinas (las mismas del importador de Absorbentes y Wipes). */
const LN_HOJAS = [
  'GANTT',
  'MOVIMIENTOS',
  'DATOS',
  'RESUMEN INDICADORES',
  'ZP11N',
  'BD',
  'BD MB51',
  'Grupos de telas',
  'FRECUENCIAS -CICLOS',
  'Hoja1',
  'MATRIZ CAMBIOS'
];
