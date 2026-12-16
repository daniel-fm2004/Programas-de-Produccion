/**
 * @modulo vistas/arbol-perdidas.js
 *
 * Árbol de pérdidas (PLAIN): carga la consulta de paradas de PLAIN, amarra cada parada a la orden de
 * producción que corría (por corridas del artículo y bloques de OP de la misma referencia), da a cada orden
 * su nivel 3 para el Schedule Adherence y dibuja el tablero de la planta (menú ⋯): árbol nivel 3 → 4 → 5 por
 * SKU y por OP, Pareto, torta, barras apiladas, diagrama de araña y diagrama de red.
 *
 * Clase ArbolPerdidas — métodos: plState, plParse, plUnir, plMapaAuto, plMapa, plRef, plVentana, plAlinear,
 *         plCortes, plAmarre, plPareto, planeModal, planeMapaModal, plPorOrden, plResumenOP, plCorto,
 *         plArbolHTML, plCeldaSA, plColorN3, plCut, plSvgPareto, plSvgTorta, plSvgApiladas, plSvgArana,
 *         plSvgRed, plRedHTML, plSvgFrecDur, plSvgHoras, renderArbol, plIrAOrden
 *
 * Define: PL_MAQ_DEF, PL_NIV, _plAm, _plOP, PL_TONOS, PL_OTRAS, _plColV, PL_DIM
 * Usa:    interfaz/modal.js, interfaz/render.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js,
 *         vistas/schedule-adherence.js
 */
'use strict';
class ArbolPerdidas {
  /** Estado del tablero (semana, máquina, filtro MOT y causa del diagrama de red). */
  static plState() {
    return (UI.arb = UI.arb || {w: undefined, maq: 'ALL', mot: 'in', red: null});
  }

  /**
   * Lee la consulta de PLAIN (cualquier hoja con las columnas ARTNO, MACHNO, HARM_DESCRIPTION…). Las fechas
   * llegan como número de serie de Excel. Si el libro trae una hoja con MACHNO y nombre de máquina, se usa.
   * @returns {{rows, maqs, dic, mn, mx}} o {{error}}
   */
  static plParse(wb) {
    const nn = v => Util.normName(v == null ? '' : String(v)).replace(/[^A-Z0-9]/g, '');
    let res = null;
    const maqs = {...PL_MAQ_DEF};
    for (const sn of wb.SheetNames) {
      const A = XLSX.utils.sheet_to_json(wb.Sheets[sn], {header: 1, raw: true, defval: null});
      const hi = A.findIndex(r => r && r.some(x => nn(x) === 'MACHNO'));
      if (hi < 0) continue;
      const H = A[hi].map(nn);
      const c = (...l) => H.findIndex(h => l.some(x => h === x || h.startsWith(x)));
      const iArt = c('ARTNO'),
        iMot = c('MOTREVELANT', 'MOTRELEVANT', 'MOT'),
        iMq = c('MACHNO'),
        iMain = c('MAIN'),
        iPlace = c('PLACE'),
        iHarm = c('HARMDESCRIPTION', 'HARM'),
        iCat = c('CATEGORY'),
        iBeg = c('STOPBEGTIME', 'STOPBEG'),
        iEnd = c('STOPENDTIME', 'STOPEND'),
        iRem = c('REMARKTEXT', 'REMARK'),
        iMin = c('SUMOFTOTALTIMELOST', 'TOTALTIMELOST', 'TIMELOST');
      // hoja de equivalencias: MACHNO + nombre de la máquina
      if (iArt < 0 || iHarm < 0) {
        const iNom = H.findIndex((h, k) => k !== iMq && /^MAQUINA|^NOMBRE|^MACHINE/.test(h));
        if (iNom >= 0)
          for (const r of A.slice(hi + 1)) if (r && +r[iMq] > 0 && r[iNom]) maqs[+r[iMq]] = String(r[iNom]).trim();
        continue;
      }
      if ([iMq, iMain, iPlace, iBeg, iMin].some(x => x < 0)) {
        res = res || {
          error: 'La hoja ' + sn + ' no trae todas las columnas (MAIN, PLACE, STOPBEGTIME, Total Time Lost).'
        };
        continue;
      }
      const dic = {n3: [], n4: [], n5: [], cat: [], rem: []},
        idx = {n3: {}, n4: {}, n5: {}, cat: {}, rem: {}};
      const id = (k, v) => {
        const s = v == null ? '' : String(v).trim();
        if (!(s in idx[k])) {
          idx[k][s] = dic[k].length;
          dic[k].push(s);
        }
        return idx[k][s];
      };
      const minOf = v => {
        const d = typeof v === 'number' ? Util.serialToLocal(v) : v instanceof Date ? v : Util.parseDateAny(v);
        return d && !isNaN(d) ? Math.round(d.getTime() / 6e4) : null;
      };
      const rows = [];
      let mn = Infinity,
        mx = -Infinity;
      for (const r of A.slice(hi + 1)) {
        if (!r || !(+r[iMq] > 0)) continue;
        const beg = minOf(r[iBeg]);
        if (beg == null) continue;
        const end = minOf(r[iEnd]);
        const mot = String(r[iMot] ?? '');
        rows.push([
          String(r[iArt] ?? '').trim(),
          /outside/i.test(mot) ? 0 : 1,
          +r[iMq],
          id('n3', r[iHarm]),
          id('n4', r[iMain]),
          id('n5', r[iPlace]),
          id('cat', iCat >= 0 ? r[iCat] : ''),
          beg,
          end == null ? beg : end,
          Math.round((+r[iMin] || 0) * 100) / 100,
          id('rem', iRem >= 0 ? r[iRem] : '')
        ]);
        if (beg < mn) mn = beg;
        if (beg > mx) mx = beg;
      }
      if (!rows.length) {
        res = res || {error: 'La hoja ' + sn + ' no tiene paradas con fecha.'};
        continue;
      }
      res = {rows, dic, mn, mx};
    }
    if (!res)
      return {error: 'No se encontró la consulta de PLAIN (columnas ARTNO, MACHNO, HARM_DESCRIPTION, MAIN, PLACE…).'};
    if (res.error) return res;
    res.maqs = maqs;
    return res;
  }

  /**
   * Une dos cargas: las paradas nuevas reemplazan a las guardadas del mismo rango de fechas (o todas). Los
   * diccionarios se rehacen para que los índices de las filas viejas y nuevas sean los mismos.
   */
  static plUnir(prev, nuevo, modo) {
    const dic = {n3: [], n4: [], n5: [], cat: [], rem: []},
      idx = {n3: {}, n4: {}, n5: {}, cat: {}, rem: {}};
    const id = (k, s) => {
      if (!(s in idx[k])) {
        idx[k][s] = dic[k].length;
        dic[k].push(s);
      }
      return idx[k][s];
    };
    const recod = (r, D) => [
      r[0],
      r[1],
      r[2],
      id('n3', D.n3[r[3]]),
      id('n4', D.n4[r[4]]),
      id('n5', D.n5[r[5]]),
      id('cat', D.cat[r[6]]),
      r[7],
      r[8],
      r[9],
      id('rem', D.rem[r[10]])
    ];
    // se reemplazan las fechas del archivo nuevo solo en las máquinas que trae
    const maqN = new Set(nuevo.rows.map(r => r[2]));
    const keep =
      !prev || modo === 'todo'
        ? []
        : prev.rows.filter(r => !(maqN.has(r[2]) && r[7] >= nuevo.mn && r[7] <= nuevo.mx)).map(r => recod(r, prev.dic));
    const rows = keep.concat(nuevo.rows.map(r => recod(r, nuevo.dic))).sort((a, b) => a[7] - b[7]);
    return {rows, dic};
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 2. MÁQUINAS: equivalencia programa ↔ PLAIN
   *    Se proponen solas por nombre (igual, o uno empieza con el otro: CROSSFOLDING 2 ↔ CROSSFOLDING) y se
   *    pueden corregir en "Máquinas de PLAIN".
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Propone la máquina de PLAIN para cada máquina del programa (sin tocar las que ya están definidas). */
  static plMapaAuto(maqs) {
    const map = {...(S.planeMap || {})};
    for (const m of S.maquinas) {
      if (map[m.id] !== undefined) continue;
      const a = Util.normName(m.nombre);
      const hit =
        Object.entries(maqs).find(([, n]) => Util.normName(n) === a) ||
        Object.entries(maqs).find(([, n]) => {
          const b = Util.normName(n);
          return a.startsWith(b + ' ') || b.startsWith(a + ' ');
        });
      map[m.id] = hit ? +hit[0] : null;
    }
    return map;
  }

  /** Equivalencias vigentes {id del programa: MACHNO} y al revés {MACHNO: id}. */
  static plMapa() {
    const map = S.planeMap || {},
      inv = {};
    for (const [id, no] of Object.entries(map)) if (no && S.maquinas.some(m => m.id === id)) inv[no] = id;
    return {map, inv};
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 3. AMARRE PARADA → ORDEN DE PRODUCCIÓN
   *    PLAIN dice qué artículo corría en cada parada, así que la propia secuencia de paradas muestra cuándo
   *    corrió cada referencia. Por máquina:
   *       1. CORRIDAS (PLAIN): se ordenan las paradas por hora y se agrupan las seguidas del mismo artículo. Si
   *          entre dos grupos del mismo artículo corrió otro, son corridas distintas.
   *       2. BLOQUES (programa): órdenes seguidas de la misma referencia en la secuencia de la máquina (los paros
   *          programados no cortan el bloque). Un bloque corre en la máquina como una sola corrida.
   *       3. Cada corrida se amarra a un bloque de su referencia:
   *          a) si alguna orden del bloque tiene fechas REALES (BD MB51 o ZP11N) que se cruzan con la corrida →
   *             ese bloque ("fechas reales");
   *          b) si no, por SECUENCIA: corridas (en orden de tiempo) y bloques (en orden del programa) se alinean
   *             sin devolverse, buscando que cada corrida quede en el bloque cuyo inicio programado esté más
   *             cerca (programación dinámica; costo = |inicio de la corrida − inicio programado del bloque|).
   *       4. Dentro del bloque, cada parada va a la OP que corría a esa hora. El corte entre dos OP seguidas es:
   *          el fin real de la primera, o si no lo hay, el inicio real de la siguiente, o si tampoco, el fin
   *          programado de la primera corrido con el mismo desfase con que arrancó el bloque (inicio real o de la
   *          corrida − inicio programado). Así se separan las OP de una referencia que corre todo el mes.
   *       5. Si la máquina no tiene esa referencia en el programa, la corrida queda "sin OP".
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Referencia sin el sufijo ".1", ".2" que agregan los programas a las repetidas. */
  static plRef(v) {
    return String(v ?? '')
      .trim()
      .replace(/\.\d+$/, '');
  }

  /** Fechas de una orden en minutos desde 1970: reales {ra, rb} (null si no hay o si no ha terminado) y programadas {pa, pb}. */
  static plVentana(o) {
    const r = C.ord[o.id];
    if (!r) return null;
    const T = d => (d ? Math.round(d.getTime() / 6e4) : null);
    const pa = T(r.setupStart || r.start),
      pb = T(r.end);
    // el fin real solo cuenta si la orden ya terminó (≥ 90 %); en una orden en curso es solo el último día con producción
    return {
      ra: T(r.realStart),
      rb: r.estado === 'comp' ? T(r.realEnd) : null,
      pa,
      pb: pb != null && pa != null ? Math.max(pa, pb) : pb
    };
  }

  /**
   * Alinea corridas (en orden de tiempo) con bloques (en orden del programa) sin devolverse: cada corrida va a
   * un bloque y el índice de bloque nunca baja. Minimiza la suma de |inicio corrida − inicio programado|.
   * @returns índice de bloque para cada corrida
   */
  static plAlinear(cor, blq) {
    const n = cor.length,
      m = blq.length;
    if (!m) return cor.map(() => -1);
    if (!n) return [];
    const cost = (i, j) => (blq[j].pa == null ? 1e6 : Math.abs(cor[i].a - blq[j].pa));
    const dp = [],
      de = [];
    for (let i = 0; i < n; i++) {
      dp.push(new Array(m));
      de.push(new Array(m));
      let best = Infinity,
        bj = -1;
      for (let j = 0; j < m; j++) {
        if (i > 0 && dp[i - 1][j] < best) {
          best = dp[i - 1][j];
          bj = j;
        }
        dp[i][j] = cost(i, j) + (i > 0 ? best : 0);
        de[i][j] = bj;
      }
    }
    const out = new Array(n);
    let j = dp[n - 1].indexOf(Math.min(...dp[n - 1]));
    for (let i = n - 1; i >= 0; i--) {
      out[i] = j;
      j = de[i][j];
    }
    return out;
  }

  /** Corte entre las OP de un bloque (paso 4): minutos desde 1970 en que termina cada OP menos la última. */
  static plCortes(B, a0) {
    const f = B.ops[0];
    const off = (f.ra != null ? f.ra : a0) - (f.pa != null ? f.pa : a0);
    return B.ops.slice(0, -1).map((x, k) => {
      const sig = B.ops[k + 1];
      if (x.rb != null) return x.rb;
      if (sig.ra != null) return sig.ra;
      return x.pb != null ? x.pb + off : Infinity;
    });
  }

  /**
   * Amarra todas las paradas a su orden (sección 3). Se recalcula cuando cambian las paradas, el programa o
   * las equivalencias de máquinas.
   * @returns {{st: [{oid|null, tipo: 'real'|'secuencia'|'sin'|'fuera', cor}], cor: [{mid, art, a, b, idx, tipo}]}}
   */
  static plAmarre() {
    const P = S.plane;
    if (!P) return {st: [], cor: []};
    const key = P.v + '|' + JSON.stringify(S.planeMap || {});
    if (_plAm && _plAmKey === key && _plAmC === C) return _plAm; // C cambia con cada recálculo del programa
    const {inv} = ArbolPerdidas.plMapa();
    const st = P.rows.map(() => ({oid: null, tipo: 'fuera'}));
    const cors = [];
    const porMaq = {};
    P.rows.forEach((r, i) => {
      const mid = inv[r[2]];
      if (mid) (porMaq[mid] = porMaq[mid] || []).push(i); // P.rows ya viene ordenado por hora
    });
    for (const [mid, idx] of Object.entries(porMaq)) {
      // 1. corridas de PLAIN
      const cm = [];
      for (const i of idx) {
        const r = P.rows[i],
          art = ArbolPerdidas.plRef(r[0]);
        const u = cm[cm.length - 1];
        if (u && u.art === art) {
          u.idx.push(i);
          u.b = Math.max(u.b, r[8]);
        } else cm.push({mid, art, a: r[7], b: r[8], idx: [i], tipo: 'sin', blq: null});
      }
      // 2. bloques del programa
      const blq = {};
      let ult = null;
      for (const o of S.ordenes) {
        if (o.maq !== mid || o.tipo === 'paro') continue;
        const v = ArbolPerdidas.plVentana(o);
        if (!v) continue;
        const ref = ArbolPerdidas.plRef(o.ref);
        if (ult && ult.ref === ref) ult.ops.push({o, ...v});
        else {
          ult = {ref, ops: [{o, ...v}]};
          (blq[ref] = blq[ref] || []).push(ult);
        }
      }
      for (const L of Object.values(blq))
        for (const B of L) {
          B.pa = B.ops[0].pa;
          B.reales = B.ops.filter(x => x.ra != null);
        }
      // 3. corrida → bloque
      const porArt = {};
      for (const c of cm) (porArt[c.art] = porArt[c.art] || []).push(c);
      for (const [art, L] of Object.entries(porArt)) {
        const BL = blq[art] || [];
        if (!BL.length) continue;
        const libres = [];
        for (const c of L) {
          let best = null,
            bx = -1;
          for (const B of BL)
            for (const x of B.reales) {
              const fin = x.rb != null ? x.rb : Infinity; // en curso: sigue corriendo
              const sx = Math.min(c.b, fin) - Math.max(c.a, x.ra);
              if (sx >= 0 && sx > bx) {
                best = B;
                bx = sx;
              }
            }
          if (best) {
            c.blq = best;
            c.tipo = 'real';
          } else libres.push(c);
        }
        const al = ArbolPerdidas.plAlinear(libres, BL);
        libres.forEach((c, k) => {
          if (BL[al[k]]) {
            c.blq = BL[al[k]];
            c.tipo = 'secuencia';
          }
        });
      }
      // 4. parada → OP dentro del bloque
      for (const c of cm) {
        const k = cors.length;
        cors.push(c);
        if (!c.blq) {
          for (const i of c.idx) st[i] = {oid: null, tipo: c.tipo, cor: k};
          continue;
        }
        const ops = c.blq.ops;
        // el desfase se toma del inicio de la primera corrida del bloque
        if (c.blq.a0 == null) c.blq.a0 = c.a;
        const cortes = ops.length > 1 ? ArbolPerdidas.plCortes(c.blq, c.blq.a0) : [];
        c.ops = new Set();
        for (const i of c.idx) {
          const t = P.rows[i][7];
          let j = 0;
          while (j < cortes.length && t >= cortes[j]) j++;
          st[i] = {oid: ops[j].o.id, tipo: c.tipo, cor: k};
          c.ops.add(ops[j].o.id);
        }
      }
    }
    _plAm = {st, cor: cors};
    _plAmKey = key;
    _plAmC = C;
    return _plAm;
  }

  /** Pareto de una lista de paradas por un nivel: [{k, txt, min, n, p, acum, clase}] (A = primer 80 %). */
  static plPareto(rows, nivel) {
    const D = S.plane.dic[nivel.k];
    const g = {};
    for (const r of rows) {
      const x = (g[r[nivel.i]] = g[r[nivel.i]] || {k: r[nivel.i], txt: D[r[nivel.i]] || '(vacío)', min: 0, n: 0});
      x.min += r[9];
      x.n++;
    }
    const L = Object.values(g)
      .filter(x => x.min > 0)
      .sort((a, b) => b.min - a.min);
    const tot = L.reduce((s, x) => s + x.min, 0);
    let acum = 0;
    for (const x of L) {
      x.clase = acum < 0.8 ? 'A' : acum < 0.95 ? 'B' : 'C';
      x.p = tot ? x.min / tot : 0;
      acum += x.p;
      x.acum = acum;
    }
    return L;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 4. VENTANAS: cargar PLAIN y equivalencias de máquinas
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Ventana "Cargar PLAIN": lee la consulta, muestra qué trae y la combina con la guardada. */
  static planeModal() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.xlsx,.xls,.xlsm,.csv';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      try {
        Util.toast('Leyendo ' + file.name + '…', 2000);
        const wb = XLSX.read(await file.arrayBuffer(), {type: 'array'});
        const res = ArbolPerdidas.plParse(wb);
        if (res.error)
          return Modal.modal({
            title: 'Cargar PLAIN',
            ok: null,
            cancel: 'Cerrar',
            body: `<div class="note warn">${Util.esc(res.error)}</div>`
          });
        const map = ArbolPerdidas.plMapaAuto(res.maqs);
        const nM = {};
        for (const r of res.rows) nM[r[2]] = (nM[r[2]] || 0) + 1;
        const usadas = new Set(Object.values(map).filter(Boolean));
        const f = m => Util.fdt(new Date(m * 6e4));
        Modal.modal({
          title: 'Cargar PLAIN · ' + Util.esc(Estado.mesNombre(S.mes)),
          ok: 'Cargar paradas',
          wide: true,
          body: `
          <div class="kpis"><div class="kpi"><div class="k">Paradas</div><div class="v">${Util.n0(res.rows.length)}</div><div class="s">${f(res.mn)} – ${f(res.mx)}</div></div>
            <div class="kpi"><div class="k">Máquinas en el archivo</div><div class="v">${Object.keys(nM).length}</div><div class="s">${Object.keys(nM).filter(k => usadas.has(+k)).length} son de este programa</div></div>
            <div class="kpi"><div class="k">Guardadas</div><div class="v">${Util.n0(S.plane ? S.plane.rows.length : 0)}</div><div class="s">paradas de cargas anteriores</div></div></div>
          <table class="t" style="margin-top:12px"><thead><tr><th class="l">Máquina del programa</th><th class="l">Máquina en PLAIN</th><th>Paradas</th></tr></thead><tbody>
          ${S.maquinas
            .map(
              m =>
                `<tr><td class="l"><span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}</td><td class="l">${map[m.id] ? Util.esc(map[m.id] + ' · ' + (res.maqs[map[m.id]] || '')) : '<span class="muted">sin equivalencia</span>'}</td><td>${map[m.id] ? Util.n0(nM[map[m.id]] || 0) : ''}</td></tr>`
            )
            .join('')}</tbody></table>
          <div class="fld" style="margin-top:12px"><label>Cómo combinar</label><select class="inp" id="plModo"><option value="fechas" selected>Reemplazar solo las fechas y máquinas que trae el archivo (recomendado)</option><option value="todo">Reemplazar todas las paradas guardadas</option></select>
            <div class="hint">Las equivalencias se proponen por nombre; se corrigen en “Máquinas de PLAIN”. Las paradas de máquinas que no son de este programa se guardan igual pero no se muestran.</div></div>`,
          onOk: ov => {
            const modo = Util.$('#plModo', ov).value;
            Estado.mutate(
              () => {
                const prev = S.plane;
                const u = ArbolPerdidas.plUnir(prev, res, modo);
                S.plane = {
                  v: ((prev && prev.v) || 0) + 1,
                  maqs: {...((prev && prev.maqs) || {}), ...res.maqs},
                  dic: u.dic,
                  rows: u.rows,
                  cargas: ((prev && prev.cargas) || []).concat([
                    {
                      archivo: file.name,
                      fecha: Util.fdt(new Date()),
                      n: res.rows.length,
                      rango: f(res.mn) + ' – ' + f(res.mx),
                      modo
                    }
                  ])
                };
                S.planeMap = map;
              },
              'Paradas de PLAIN cargadas',
              {
                log: {
                  tipo: 'PLAIN',
                  desc: `PLAIN cargado con ${file.name}: ${Util.n0(res.rows.length)} paradas (${f(res.mn)} – ${f(res.mx)}) · ${modo === 'todo' ? 'reemplazó todas' : 'actualizó esas fechas'}`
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

  /** Ventana "Máquinas de PLAIN": elegir a qué máquina de PLAIN corresponde cada máquina del programa. */
  static planeMapaModal() {
    const maqs = (S.plane && S.plane.maqs) || PL_MAQ_DEF;
    const map = S.planeMap || ArbolPerdidas.plMapaAuto(maqs);
    Modal.modal({
      title: 'Máquinas de PLAIN',
      ok: 'Guardar',
      body: `<p class="muted">A qué máquina de PLAIN (MACHNO) corresponde cada máquina del programa. Las paradas se amarran a las órdenes con esta equivalencia.</p>
      <table class="t"><tbody>${S.maquinas
        .map(
          m =>
            `<tr><td class="l">${Util.esc(m.nombre)}</td><td class="l"><select class="inp" data-plmap="${Util.esc(m.id)}"><option value="">— sin equivalencia —</option>${Object.entries(
              maqs
            )
              .map(
                ([no, n]) =>
                  `<option value="${no}" ${+map[m.id] === +no ? 'selected' : ''}>${no} · ${Util.esc(n)}</option>`
              )
              .join('')}</select></td></tr>`
        )
        .join('')}</tbody></table>`,
      onOk: ov =>
        Estado.mutate(() => {
          const nm = {};
          Util.$$('[data-plmap]', ov).forEach(s => (nm[s.dataset.plmap] = s.value ? +s.value : null));
          S.planeMap = nm;
        }, 'Equivalencias de PLAIN guardadas')
    });
  }

  /** Paradas Inside MOT por orden: {id: filas[]} (se rehace con el amarre). */
  static plPorOrden() {
    const AM = ArbolPerdidas.plAmarre();
    if (_plOP && _plOPAm === AM) return _plOP;
    _plOP = {};
    if (S.plane)
      S.plane.rows.forEach((r, i) => {
        const s = AM.st[i];
        if (s && s.oid && r[1]) (_plOP[s.oid] = _plOP[s.oid] || []).push(r);
      });
    _plOPAm = AM;
    return _plOP;
  }

  /** Resumen de PLAIN de una orden: {filas, min, p3} o null si no tiene paradas. */
  static plResumenOP(id) {
    if (!S.plane) return null;
    const filas = ArbolPerdidas.plPorOrden()[id];
    if (!filas || !filas.length) return null;
    return {filas, min: filas.reduce((s, r) => s + r[9], 0), p3: ArbolPerdidas.plPareto(filas, PL_NIV[0])};
  }

  /** Texto corto de una causa de nivel 3 (sin el código "H004:"). */
  static plCorto(s) {
    return String(s || '').replace(/^H\d+:\s*/, '');
  }

  /**
   * Árbol de una lista de paradas: tres columnas (nivel 3 → 4 → 5) y la tabla de paradas de la causa abierta.
   * @param T  estado {n3, n4} de la causa abierta en cada nivel (null = la primera)
   * @param pre prefijo de los atributos de clic (data-<pre>n3 / data-<pre>n4)
   */
  static plArbolHTML(filas, T, pre) {
    const dic = S.plane.dic;
    const fm = m => Util.fdt(new Date(m * 6e4));
    const p3 = ArbolPerdidas.plPareto(filas, PL_NIV[0]);
    const n3 = p3.find(x => x.k === T.n3) || p3[0];
    const f3 = n3 ? filas.filter(r => r[3] === n3.k) : [];
    const p4 = ArbolPerdidas.plPareto(f3, PL_NIV[1]);
    const n4 = p4.find(x => x.k === T.n4) || p4[0];
    const f4 = n4 ? f3.filter(r => r[4] === n4.k) : [];
    const p5 = ArbolPerdidas.plPareto(f4, PL_NIV[2]);
    const mayor = (L, nv) => {
      const m = {};
      for (const r of L) m[r[nv.i]] = Math.max(m[r[nv.i]] || 0, r[9]);
      return m;
    };
    const columna = (L, nv, on, act, src) => {
      const M = mayor(src, nv);
      return L.length
        ? `<div class="arb-par">${L.map(
            x => `<div class="arb-it ${on && x.k === on.k ? 'on' : ''}" ${act ? `data-${pre}${act}="${x.k}"` : ''} title="${Util.esc(x.txt)}">
          <div class="arb-tx"><span class="arb-cl c${x.clase}">${x.clase}</span> ${Util.esc(x.txt)}</div>
          <div class="arb-bar"><i style="width:${(x.p * 100).toFixed(1)}%"></i></div>
          <div class="arb-nu"><b>${Util.n0(x.min)}</b> min · ${Util.pct(x.p)} · acum ${Util.pct(x.acum)} · ${x.n} par. · mayor ${Util.n0(M[x.k])} min</div></div>`
          ).join('')}</div>`
        : '<p class="muted" style="padding:8px">Sin paradas.</p>';
    };
    const paradas = (n4 ? f4 : f3)
      .slice()
      .sort((a, b) => b[9] - a[9])
      .slice(0, 60);
    return `<div class="arb-grid">
      <div><div class="arb-h">Nivel 3 · HARM_DESCRIPTION</div>${columna(p3, PL_NIV[0], n3, 'n3', filas)}</div>
      <div><div class="arb-h">Nivel 4 · MAIN${n3 ? ' <span class="muted">dentro de ' + Util.esc(ArbolPerdidas.plCorto(n3.txt)) + '</span>' : ''}</div>${columna(p4, PL_NIV[1], n4, 'n4', f3)}</div>
      <div><div class="arb-h">Nivel 5 · PLACE${n4 ? ' <span class="muted">dentro de ' + Util.esc(n4.txt) + '</span>' : ''}</div>${columna(p5, PL_NIV[2], null, '', f4)}</div>
    </div>
    <div class="tscroll" style="max-height:300px;margin-top:10px"><table class="t"><thead><tr><th>Inicio</th><th>Fin</th><th>Min.</th><th class="l">Nivel 5 · PLACE</th><th class="l">Categoría</th><th class="l">Comentario</th></tr></thead><tbody>
    ${paradas
      .map(
        r =>
          `<tr><td class="nw">${fm(r[7])}</td><td class="nw">${fm(r[8])}</td><td><b>${Util.n1(r[9])}</b></td><td class="l">${Util.esc(dic.n5[r[5]])}</td><td class="l">${Util.esc(dic.cat[r[6]])}</td><td class="l" style="max-width:380px;white-space:normal">${Util.esc(dic.rem[r[10]])}</td></tr>`
      )
      .join('')}</tbody></table></div>
    <div class="muted" style="font-size:11px;margin-top:6px">Paradas de ${Util.esc(n4 ? n4.txt : n3 ? n3.txt : '')}, de mayor a menor (máximo 60). “Mayor” = la parada más larga de esa causa.</div>`;
  }

  /** Celda "Nivel 3 (PLAIN)" del detalle del S.A: causa con más minutos; clic → la orden en el árbol. */
  static plCeldaSA(id) {
    const R = ArbolPerdidas.plResumenOP(id);
    if (!R) return '<span class="muted">–</span>';
    const A = R.p3.filter(x => x.clase === 'A');
    return `<span class="sa-n3" data-plarb="${Util.esc(id)}" title="Clase A: ${Util.esc(A.map(x => ArbolPerdidas.plCorto(x.txt)).join(', '))} · clic para ver la orden en el árbol de pérdidas (niveles 3, 4 y 5)"><b>${Util.esc(ArbolPerdidas.plCorto(R.p3[0].txt))}</b> <span class="muted">${Util.pct(R.p3[0].p)} · ${Util.n0(R.min)} min</span></span>`;
  }

  /** Tono fijo de cada causa de nivel 3 (las 8 de más minutos en todo PLAIN; el resto gris). */
  static plColorN3(k) {
    const P = S.plane;
    if (_plColV !== P.v) {
      const g = {};
      for (const r of P.rows) g[r[3]] = (g[r[3]] || 0) + r[9];
      _plCol = {};
      Object.entries(g)
        .sort((a, b) => b[1] - a[1])
        .slice(0, PL_TONOS.length)
        .forEach(([kk], i) => (_plCol[kk] = PL_TONOS[i]));
      _plColV = P.v;
    }
    return _plCol[k] || PL_OTRAS;
  }

  /** Recorta un texto para etiquetas de gráfico. */
  static plCut(s, n) {
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  /** Barras horizontales del Pareto nivel 3 con % y % acumulado; la clase A con fondo. */
  static plSvgPareto(p3) {
    const L = p3.slice(0, 12),
      W = 560,
      rh = 26,
      x0 = 190,
      H = L.length * rh + 26;
    const max = Math.max(...L.map(x => x.min), 1);
    const bw = W - x0 - 150;
    const nA = L.filter(x => x.clase === 'A').length;
    return `<svg viewBox="0 0 ${W} ${H}" class="arb-svg">
      ${nA ? `<rect x="0" y="4" width="${W}" height="${nA * rh}" fill="var(--surface-2)" stroke="var(--line-2)" rx="6"/><text x="${W - 6}" y="${nA * rh}" text-anchor="end" class="arb-ax">clase A · 80 %</text>` : ''}
      ${L.map((x, i) => {
        const y = 4 + i * rh,
          w = Math.max(2, (x.min / max) * bw);
        return `<g><title>${Util.esc(x.txt)}: ${Util.n0(x.min)} min (${Util.pct(x.p)}), acumulado ${Util.pct(x.acum)}, ${x.n} paradas</title>
          <text x="${x0 - 8}" y="${y + 16}" text-anchor="end" class="arb-lb">${Util.esc(ArbolPerdidas.plCut(x.txt, 30))}</text>
          <rect x="${x0}" y="${y + 5}" width="${w}" height="${rh - 10}" rx="3" fill="${ArbolPerdidas.plColorN3(x.k)}"/>
          <text x="${x0 + w + 6}" y="${y + 16}" class="arb-vl">${Util.n0(x.min)} · ${Util.pct(x.p)} <tspan class="arb-ax">acum ${Util.pct(x.acum)}</tspan></text></g>`;
      }).join('')}</svg>`;
  }

  /** Torta (dona) del nivel 3: 7 causas y "Otras". */
  static plSvgTorta(p3) {
    const top = p3.slice(0, 7);
    const resto = p3.slice(7).reduce((s, x) => s + x.min, 0);
    const L = top.map(x => ({txt: x.txt, min: x.min, col: ArbolPerdidas.plColorN3(x.k)}));
    if (resto > 0) L.push({txt: 'Otras', min: resto, col: PL_OTRAS});
    const tot = L.reduce((s, x) => s + x.min, 0) || 1;
    const cx = 110,
      cy = 110,
      R = 95,
      r0 = 58;
    let a = -Math.PI / 2;
    const arcs = L.map(x => {
      const da = (x.min / tot) * Math.PI * 2,
        a1 = a + da;
      const big = da > Math.PI ? 1 : 0;
      const P = (rr, aa) => `${(cx + rr * Math.cos(aa)).toFixed(2)} ${(cy + rr * Math.sin(aa)).toFixed(2)}`;
      const d =
        da >= Math.PI * 2 - 1e-6
          ? `M ${P(R, 0)} A ${R} ${R} 0 1 1 ${P(R, Math.PI)} A ${R} ${R} 0 1 1 ${P(R, 0)} M ${P(r0, 0)} A ${r0} ${r0} 0 1 0 ${P(r0, Math.PI)} A ${r0} ${r0} 0 1 0 ${P(r0, 0)} Z`
          : `M ${P(R, a)} A ${R} ${R} 0 ${big} 1 ${P(R, a1)} L ${P(r0, a1)} A ${r0} ${r0} 0 ${big} 0 ${P(r0, a)} Z`;
      a = a1;
      return `<path d="${d}" fill="${x.col}" stroke="var(--surface)" stroke-width="2"><title>${Util.esc(x.txt)}: ${Util.n0(x.min)} min (${Util.pct(x.min / tot)})</title></path>`;
    });
    return `<div class="arb-torta"><svg viewBox="0 0 220 220" style="width:200px;flex:0 0 auto">${arcs.join('')}
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" class="arb-big">${Util.n0(tot)}</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" class="arb-ax">minutos</text></svg>
      <div class="arb-ley">${L.map(x => `<div><i style="background:${x.col}"></i><span>${Util.esc(ArbolPerdidas.plCut(x.txt, 34))}</span><b>${Util.pct(x.min / tot)}</b></div>`).join('')}</div></div>`;
  }

  /**
   * Barras apiladas por causa de nivel 3. grupos = [{lbl, rows}]; horizontal (máquinas) o vertical (días).
   * Cada segmento lleva su texto emergente; la leyenda es la de la torta (mismos tonos).
   */
  static plSvgApiladas(grupos, vertical) {
    const segs = grupos.map(g => {
      const m = {};
      for (const r of g.rows) m[r[3]] = (m[r[3]] || 0) + r[9];
      const L = Object.entries(m)
        .map(([k, v]) => ({k: +k, v}))
        .sort((a, b) => b.v - a.v);
      return {lbl: g.lbl, tot: L.reduce((s, x) => s + x.v, 0), L};
    });
    const max = Math.max(1, ...segs.map(s => s.tot));
    const dic = S.plane.dic.n3;
    if (!vertical) {
      const W = 560,
        rh = 30,
        x0 = 110,
        bw = W - x0 - 70,
        H = segs.length * rh + 8;
      return `<svg viewBox="0 0 ${W} ${H}" class="arb-svg">${segs
        .map((s, i) => {
          let x = x0;
          const y = 4 + i * rh;
          return `<text x="${x0 - 8}" y="${y + 18}" text-anchor="end" class="arb-lb">${Util.esc(ArbolPerdidas.plCut(s.lbl, 16))}</text>${s.L.map(
            z => {
              const w = (z.v / max) * bw,
                r = `<rect x="${x.toFixed(1)}" y="${y + 5}" width="${Math.max(0, w - 1).toFixed(1)}" height="${rh - 10}" fill="${ArbolPerdidas.plColorN3(z.k)}"><title>${Util.esc(s.lbl)} · ${Util.esc(dic[z.k])}: ${Util.n0(z.v)} min (${Util.pct(z.v / s.tot)})</title></rect>`;
              x += w;
              return r;
            }
          ).join('')}<text x="${(x + 6).toFixed(1)}" y="${y + 18}" class="arb-vl">${Util.n0(s.tot)}</text>`;
        })
        .join('')}</svg>`;
    }
    const W = 560,
      H = 220,
      y0 = 190,
      bh = 165,
      cw = (W - 40) / Math.max(1, segs.length);
    return `<svg viewBox="0 0 ${W} ${H}" class="arb-svg"><line x1="30" x2="${W - 6}" y1="${y0}" y2="${y0}" stroke="var(--line-2)"/>${segs
      .map((s, i) => {
        let y = y0;
        const x = 34 + i * cw,
          w = Math.max(4, cw - 6);
        return `${s.L.map(z => {
          const h = (z.v / max) * bh;
          y -= h;
          return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0, h - 1).toFixed(1)}" fill="${ArbolPerdidas.plColorN3(z.k)}"><title>${Util.esc(s.lbl)} · ${Util.esc(dic[z.k])}: ${Util.n0(z.v)} min</title></rect>`;
        }).join(
          ''
        )}${s.tot ? `<text x="${(x + w / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" class="arb-ax">${Util.n0(s.tot)}</text>` : ''}
        <text x="${(x + w / 2).toFixed(1)}" y="${y0 + 14}" text-anchor="middle" class="arb-ax">${Util.esc(s.lbl)}</text>`;
      })
      .join('')}</svg>`;
  }

  /**
   * Diagrama de araña: un eje por causa de nivel 3 (las 8 de más minutos) y un polígono por máquina con el %
   * de sus minutos en cada causa. Muestra el "perfil" de pérdidas de cada máquina.
   */
  static plSvgArana(sel, p3, maqs) {
    const ejes = p3.slice(0, 8);
    if (ejes.length < 3 || !maqs.length) return '<p class="muted">Se necesitan al menos 3 causas para el diagrama.</p>';
    const W = 560,
      H = 420,
      cx = W / 2,
      cy = 205,
      R = 150,
      n = ejes.length;
    const ang = i => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (i, f) => [cx + R * f * Math.cos(ang(i)), cy + R * f * Math.sin(ang(i))];
    const series = maqs.map(m => {
      const rows = sel.filter(x => x.mid === m.id).map(x => x.r);
      const tot = rows.reduce((s, r) => s + r[9], 0) || 1;
      const v = ejes.map(e => rows.filter(r => r[3] === e.k).reduce((s, r) => s + r[9], 0) / tot);
      return {m, v, tot};
    });
    const max = Math.max(0.05, ...series.flatMap(s => s.v));
    const esc5 = Math.ceil(max * 10) / 10; // escala redondeada a 10 %
    const anillos = [0.25, 0.5, 0.75, 1]
      .map(
        f =>
          `<polygon points="${ejes
            .map((_, i) =>
              pt(i, f)
                .map(z => z.toFixed(1))
                .join(',')
            )
            .join(
              ' '
            )}" fill="none" stroke="var(--line-2)"/><text x="${cx + 3}" y="${(cy - R * f + 11).toFixed(1)}" class="arb-ax">${Math.round(esc5 * f * 100)} %</text>`
      )
      .join('');
    const radios = ejes
      .map((e, i) => {
        const [x, y] = pt(i, 1),
          [lx, ly] = pt(i, 1.12);
        const anchor = Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end';
        return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--line-2)"/><text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" class="arb-lb">${Util.esc(ArbolPerdidas.plCut(ArbolPerdidas.plCorto(e.txt), 22))}</text>`;
      })
      .join('');
    const polis = series
      .map(
        s => `<g><title>${Util.esc(s.m.nombre)}: ${ejes.map((e, i) => ArbolPerdidas.plCorto(e.txt) + ' ' + Util.pct(s.v[i])).join(' · ')}</title>
        <polygon points="${s.v
          .map((v, i) =>
            pt(i, v / esc5)
              .map(z => z.toFixed(1))
              .join(',')
          )
          .join(' ')}" fill="${s.m.color}" fill-opacity="0.12" stroke="${s.m.color}" stroke-width="2"/>
        ${s.v.map((v, i) => `<circle cx="${pt(i, v / esc5)[0].toFixed(1)}" cy="${pt(i, v / esc5)[1].toFixed(1)}" r="3" fill="${s.m.color}"/>`).join('')}</g>`
      )
      .join('');
    const ley = `<div class="arb-ley arb-ley-h">${series.map(s => `<div><i style="background:${s.m.color}"></i><span>${Util.esc(s.m.nombre)}</span><b>${Util.n0(s.tot)} min</b></div>`).join('')}</div>`;
    return `<svg viewBox="0 0 ${W} ${H}" class="arb-svg">${anillos}${radios}${polis}</svg>${ley}`;
  }

  /**
   * Diagrama de red radial y explorable. Al centro va lo elegido (causa de nivel 3, MAIN o PLACE); el primer
   * anillo agrupa las paradas por la dimensión d1 (hasta 8) y el anillo exterior, por d2 dentro de cada nodo
   * (hasta 2). Tamaño del nodo y grosor de la línea = minutos. Cada nodo lleva data-arbrn="dimensión:clave"
   * (y la clave del padre) para abrir el siguiente nivel con un clic.
   */
  static plSvgRed(filas, centroTxt, d1, d2) {
    const dic = S.plane.dic;
    const D1 = PL_DIM[d1],
      D2 = d2 ? PL_DIM[d2] : null;
    const tot = filas.reduce((s, r) => s + r[9], 0) || 1;
    const g = {};
    for (const r of filas) {
      const a = (g[r[D1.i]] = g[r[D1.i]] || {k: r[D1.i], v: 0, n: 0, h: {}});
      a.v += r[9];
      a.n++;
      if (D2) a.h[r[D2.i]] = (a.h[r[D2.i]] || 0) + r[9];
    }
    const L = Object.values(g)
      .sort((a, b) => b.v - a.v)
      .slice(0, 8);
    const W = 1000,
      H = D2 ? 540 : 440,
      cx = W / 2,
      cy = H / 2,
      R1 = D2 ? 130 : 150,
      R2 = 225;
    const rad = v => 6 + 22 * Math.sqrt(v / tot);
    const nodos = [],
      lineas = [];
    const paso = (2 * Math.PI) / Math.max(1, L.length);
    const txt = (D, k) => dic[D.dic][k] || '(vacío)';
    L.forEach((a, i) => {
      const t0 = -Math.PI / 2 + i * paso;
      const x = cx + R1 * Math.cos(t0),
        y = cy + R1 * Math.sin(t0);
      lineas.push(
        `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--brand-2)" stroke-opacity="0.55" stroke-width="${(1 + 9 * (a.v / tot)).toFixed(1)}"/>`
      );
      if (D2) {
        const hijos = Object.entries(a.h)
          .sort((p, q) => q[1] - p[1])
          .slice(0, 2);
        hijos.forEach(([k2, v2], j) => {
          const t1 = t0 + (j - (hijos.length - 1) / 2) * (paso / 2.6);
          const x2 = cx + R2 * Math.cos(t1),
            y2 = cy + R2 * Math.sin(t1);
          lineas.push(
            `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--line-2)" stroke-width="${(1 + 6 * (v2 / tot)).toFixed(1)}"/>`
          );
          const izq = Math.cos(t1) < -0.05,
            tx = (x2 + (izq ? -1 : 1) * (rad(v2) + 5)).toFixed(1);
          nodos.push(`<g class="arb-nodo" data-arbrn="${d2}:${k2}" data-arbrp="${d1}:${a.k}"><title>${Util.esc(txt(D2, k2))}: ${Util.n0(v2)} min (${Util.pct(v2 / tot)}) · clic para abrir</title>
            <circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="${rad(v2).toFixed(1)}" fill="color-mix(in srgb, var(--brand) 35%, #ffffff)" stroke="var(--surface)" stroke-width="2"/>
            <text x="${tx}" y="${(y2 - 1).toFixed(1)}" text-anchor="${izq ? 'end' : 'start'}" class="arb-lb">${Util.esc(ArbolPerdidas.plCut(txt(D2, k2), 24))}<tspan x="${tx}" dy="12" class="arb-ax">${Util.n0(v2)} min · ${Util.pct(v2 / tot)}</tspan></text></g>`);
        });
      }
      const izq1 = !D2 && Math.cos(t0) < -0.05;
      const tx1 = D2 ? x.toFixed(1) : (x + (izq1 ? -1 : 1) * (rad(a.v) + 6)).toFixed(1);
      nodos.push(`<g class="arb-nodo" data-arbrn="${d1}:${a.k}"><title>${Util.esc(txt(D1, a.k))}: ${Util.n0(a.v)} min (${Util.pct(a.v / tot)}) · ${a.n} paradas · clic para abrir</title>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad(a.v).toFixed(1)}" fill="color-mix(in srgb, var(--brand) 70%, #ffffff)" stroke="var(--surface)" stroke-width="2"/>
        <text x="${tx1}" y="${(D2 ? y + rad(a.v) + 13 : y - 1).toFixed(1)}" text-anchor="${D2 ? 'middle' : izq1 ? 'end' : 'start'}" class="arb-lb arb-n4">${Util.esc(ArbolPerdidas.plCut(txt(D1, a.k), D2 ? 22 : 30))}<tspan x="${tx1}" dy="12" class="arb-ax">${Util.n0(a.v)} min · ${Util.pct(a.v / tot)} · ${a.n} par.</tspan></text></g>`);
    });
    const centro = `<g><title>${Util.esc(centroTxt)}: ${Util.n0(tot)} min</title><circle cx="${cx}" cy="${cy}" r="42" fill="var(--brand)"/>
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" class="arb-cen">${Util.esc(ArbolPerdidas.plCut(centroTxt, 18))}</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" class="arb-cen2">${Util.n0(tot)} min</text></g>`;
    return `<svg viewBox="0 0 ${W} ${H}" class="arb-svg arb-red">${lineas.join('')}${nodos.join('')}${centro}</svg>`;
  }

  /**
   * Sección del diagrama de red con exploración: causa de nivel 3 → MAIN → PLACE → categoría → paradas.
   *    nivel 0: centro = causa · anillos MAIN y PLACE
   *    nivel 1: centro = MAIN  · anillos PLACE y categoría
   *    nivel 2: centro = PLACE · anillo de categorías (Presentación, Familia, Lote, Ajuste operativo…)
   * Un clic en un nodo baja un nivel; un clic en una categoría muestra sus paradas. La ruta se ve arriba y
   * cada paso de la ruta permite volver.
   */
  static plRedHTML(filas, p3, U) {
    const dic = S.plane.dic;
    const red = p3.find(x => x.k === U.red) || p3.find(x => /^H004/.test(x.txt)) || p3[0];
    if (!red) return '';
    const R = U.redRuta || {};
    let f = filas.filter(r => r[3] === red.k);
    if (R.n4 != null) f = f.filter(r => r[4] === R.n4);
    if (R.n5 != null) f = f.filter(r => r[5] === R.n5);
    const nivel = R.n5 != null ? 2 : R.n4 != null ? 1 : 0;
    const centro = nivel === 2 ? dic.n5[R.n5] : nivel === 1 ? dic.n4[R.n4] : ArbolPerdidas.plCorto(red.txt);
    const [d1, d2] = nivel === 2 ? ['cat', null] : nivel === 1 ? ['n5', 'cat'] : ['n4', 'n5'];
    const ruta = [
      `<button class="arb-ruta ${nivel === 0 && R.cat == null ? 'on' : ''}" data-arbruta="0">${Util.esc(ArbolPerdidas.plCorto(red.txt))}</button>`
    ];
    if (R.n4 != null)
      ruta.push(
        `<button class="arb-ruta ${nivel === 1 && R.cat == null ? 'on' : ''}" data-arbruta="1">${Util.esc(dic.n4[R.n4])}</button>`
      );
    if (R.n5 != null)
      ruta.push(
        `<button class="arb-ruta ${nivel === 2 && R.cat == null ? 'on' : ''}" data-arbruta="2">${Util.esc(dic.n5[R.n5])}</button>`
      );
    if (R.cat != null)
      ruta.push(`<button class="arb-ruta on" data-arbruta="3">${Util.esc(dic.cat[R.cat] || '(vacío)')}</button>`);
    // paradas: las de la categoría elegida o, en el último nivel, todas
    const fp = R.cat != null ? f.filter(r => r[6] === R.cat) : nivel === 2 ? f : [];
    const {inv} = ArbolPerdidas.plMapa();
    const AM = ArbolPerdidas.plAmarre();
    const idx = new Map(S.plane.rows.map((r, i) => [r, i]));
    const fm = m => Util.fdt(new Date(m * 6e4));
    const paradas = fp
      .slice()
      .sort((a, b) => b[9] - a[9])
      .slice(0, 50)
      .map(r => {
        const st = AM.st[idx.get(r)] || {};
        const o = st.oid ? S.ordenes.find(z => z.id === st.oid) : null;
        const m = S.maquinas.find(x => x.id === inv[r[2]]);
        return `<tr><td class="nw">${fm(r[7])}</td><td><b>${Util.n1(r[9])}</b></td><td class="l">${Util.esc(m ? m.nombre : r[2])}</td><td>${o ? Util.esc(o.op || '—') : '<span class="muted">–</span>'}</td><td>${Util.esc(r[0])}</td><td class="l">${Util.esc(dic.n5[r[5]])}</td><td class="l">${Util.esc(dic.cat[r[6]])}</td><td class="l" style="max-width:420px;white-space:normal">${Util.esc(dic.rem[r[10]])}</td></tr>`;
      })
      .join('');
    return `<div class="seg" style="flex-wrap:wrap;margin-bottom:8px">${p3
      .slice(0, 8)
      .map(
        x =>
          `<button class="${x.k === red.k ? 'on' : ''}" data-arbred="${x.k}">${Util.esc(ArbolPerdidas.plCorto(x.txt))}</button>`
      )
      .join('')}</div>
      <div class="arb-rutas">Ruta: ${ruta.join('<span class="muted">›</span>')}</div>
      ${f.length ? ArbolPerdidas.plSvgRed(f, centro, d1, d2) : '<p class="muted">Sin paradas.</p>'}
      <div class="muted" style="font-size:11px">Centro: ${Util.esc(centro)} · primer anillo: ${PL_DIM[d1].nom}${d2 ? ' · anillo exterior: ' + PL_DIM[d2].nom : ''} · tamaño = minutos · clic en un nodo para abrirlo${nivel === 2 ? '; clic en una categoría para ver sus paradas' : ''}.</div>
      ${paradas ? `<div class="tscroll" style="max-height:340px;margin-top:10px"><table class="t"><thead><tr><th>Inicio</th><th>Min.</th><th class="l">Máquina</th><th>OP</th><th>Artículo</th><th class="l">PLACE</th><th class="l">Categoría</th><th class="l">Comentario</th></tr></thead><tbody>${paradas}</tbody></table></div><div class="muted" style="font-size:11px;margin-top:4px">${fp.length} paradas, de mayor a menor (máximo 50).</div>` : ''}`;
  }

  /**
   * Frecuencia vs. duración: cada causa (nivel 3, o nivel 4 dentro de la causa del diagrama de red) es un punto:
   * eje X = número de paradas, eje Y = duración promedio (min), tamaño = minutos totales. Arriba a la izquierda
   * quedan las pérdidas de pocos eventos largos (averías); abajo a la derecha, las de muchas paradas cortas
   * (microparadas, ajustes). Las líneas punteadas son las medianas.
   */
  static plSvgFrecDur(filas, nivel) {
    const D = nivel === 'n3' ? {i: 3, dic: 'n3'} : PL_DIM[nivel];
    const g = {};
    for (const r of filas) {
      const a = (g[r[D.i]] = g[r[D.i]] || {k: r[D.i], n: 0, v: 0});
      a.n++;
      a.v += r[9];
    }
    const L = Object.values(g)
      .filter(x => x.v > 0)
      .sort((a, b) => b.v - a.v)
      .slice(0, 14);
    if (!L.length) return '<p class="muted">Sin paradas.</p>';
    const W = 560,
      H = 330,
      x0 = 48,
      y0 = 290,
      xw = W - x0 - 120,
      yh = 260;
    const lx = v => Math.log10(Math.max(1, v));
    const maxX = Math.max(1, ...L.map(x => lx(x.n))) * 1.08,
      maxY = Math.max(1, ...L.map(x => x.v / x.n)) * 1.12,
      tot = L.reduce((s, x) => s + x.v, 0) || 1;
    const X = n => x0 + (lx(n) / maxX) * xw,
      Y = d => y0 - (d / maxY) * yh;
    const med = a => {
      const s = a.slice().sort((p, q) => p - q);
      return s[Math.floor(s.length / 2)];
    };
    const mx = med(L.map(x => x.n)),
      my = med(L.map(x => x.v / x.n));
    const ticks = [1, 10, 100, 1000].filter(t => lx(t) <= maxX);
    const dicT = S.plane.dic[D.dic];
    return `<svg viewBox="0 0 ${W} ${H + 10}" class="arb-svg">
      <line x1="${x0}" y1="${y0}" x2="${W - 10}" y2="${y0}" stroke="var(--line-2)"/><line x1="${x0}" y1="${y0}" x2="${x0}" y2="18" stroke="var(--line-2)"/>
      ${ticks.map(t => `<text x="${X(t).toFixed(1)}" y="${y0 + 14}" text-anchor="middle" class="arb-ax">${t}</text>`).join('')}
      <text x="${W - 10}" y="${y0 + 28}" text-anchor="end" class="arb-ax">número de paradas (escala log) →</text>
      <text x="${x0 + 4}" y="14" class="arb-ax">↑ duración promedio (min)</text>
      ${[0.5, 1].map(f => `<text x="${x0 - 6}" y="${(Y(maxY * f) + 4).toFixed(1)}" text-anchor="end" class="arb-ax">${Util.n0(maxY * f)}</text>`).join('')}
      <line x1="${X(mx).toFixed(1)}" y1="18" x2="${X(mx).toFixed(1)}" y2="${y0}" stroke="var(--line-2)" stroke-dasharray="4 4"/>
      <line x1="${x0}" y1="${Y(my).toFixed(1)}" x2="${W - 10}" y2="${Y(my).toFixed(1)}" stroke="var(--line-2)" stroke-dasharray="4 4"/>
      <text x="${x0 + 6}" y="30" class="arb-ax">pocas y largas</text><text x="${W - 14}" y="${y0 - 6}" text-anchor="end" class="arb-ax">muchas y cortas</text>
      ${L.map(x => {
        const r = 4 + 18 * Math.sqrt(x.v / tot),
          px = X(x.n),
          py = Y(x.v / x.n);
        const t = nivel === 'n3' ? ArbolPerdidas.plCorto(dicT[x.k]) : dicT[x.k];
        return `<g><title>${Util.esc(dicT[x.k])}: ${x.n} paradas · ${Util.n1(x.v / x.n)} min promedio · ${Util.n0(x.v)} min en total</title>
          <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r.toFixed(1)}" fill="${nivel === 'n3' ? ArbolPerdidas.plColorN3(x.k) : 'color-mix(in srgb, var(--brand) 55%, #ffffff)'}" fill-opacity="0.85" stroke="var(--surface)"/>
          <text x="${(px + r + 4).toFixed(1)}" y="${(py + 4).toFixed(1)}" class="arb-lb">${Util.esc(ArbolPerdidas.plCut(t, 22))}</text></g>`;
      }).join('')}</svg>`;
  }

  /**
   * Mapa de calor hora del día × causa de nivel 3: minutos perdidos en cada hora (0–23) para las 8 causas de
   * más minutos. Muestra si una pérdida se concentra en un turno o en los cambios de turno.
   */
  static plSvgHoras(filas, p3) {
    const top = p3.slice(0, 8);
    if (!top.length) return '';
    const M = top.map(() => Array(24).fill(0));
    for (const r of filas) {
      const i = top.findIndex(x => x.k === r[3]);
      if (i < 0) continue;
      M[i][new Date(r[7] * 6e4).getHours()] += r[9];
    }
    const max = Math.max(1, ...M.flat());
    const W = 1000,
      x0 = 190,
      cw = (W - x0 - 10) / 24,
      rh = 26,
      H = top.length * rh + 34;
    return `<svg viewBox="0 0 ${W} ${H}" class="arb-svg">
      ${Array.from({length: 24}, (_, h) => `<text x="${(x0 + h * cw + cw / 2).toFixed(1)}" y="12" text-anchor="middle" class="arb-ax">${h}</text>`).join('')}
      ${[6, 14, 22].map(h => `<line x1="${(x0 + h * cw).toFixed(1)}" y1="16" x2="${(x0 + h * cw).toFixed(1)}" y2="${H - 14}" stroke="var(--ink-3)" stroke-dasharray="3 3"/>`).join('')}
      ${top
        .map(
          (x, i) =>
            `<text x="${x0 - 8}" y="${16 + i * rh + 17}" text-anchor="end" class="arb-lb">${Util.esc(ArbolPerdidas.plCut(ArbolPerdidas.plCorto(x.txt), 26))}</text>` +
            M[i]
              .map(
                (v, h) =>
                  `<rect x="${(x0 + h * cw + 1).toFixed(1)}" y="${16 + i * rh + 2}" width="${(cw - 2).toFixed(1)}" height="${rh - 4}" rx="3" fill="${v ? `color-mix(in srgb, var(--brand) ${Math.round(12 + 88 * (v / max))}%, #ffffff)` : 'var(--surface-2)'}"><title>${Util.esc(x.txt)} · ${h}:00–${h}:59 · ${Util.n0(v)} min</title></rect>`
              )
              .join('')
        )
        .join('')}
      <text x="${x0}" y="${H - 2}" class="arb-ax">hora del día · líneas punteadas: 6:00, 14:00 y 22:00 (cambios de turno)</text></svg>`;
  }

  /** Tablero del árbol de pérdidas (ver sección 6). Se abre desde el menú ⋯. */
  static renderArbol(main) {
    const U = ArbolPerdidas.plState();
    const P = S.plane;
    const volver = `<button class="btn" data-arbact="volver">← Volver</button>`;
    const head = `<div class="page-title"><h2>Árbol de pérdidas · tablero de la planta</h2><span class="sub">Paradas de PLAIN · nivel 3 = HARM_DESCRIPTION, nivel 4 = MAIN, nivel 5 = PLACE · clase A = causas del primer 80 % de los minutos.</span></div>`;
    if (!P || !P.rows.length) {
      main.innerHTML = `${head}<section class="card"><div class="card-b"><p>Todavía no hay paradas de PLAIN en este mes.</p>
        <p class="muted">Cargue la consulta de PLAIN (Excel con ARTNO, MOT_REVELANT, MACHNO, MAIN, PLACE, HARM_DESCRIPTION, STOPBEGTIME, STOPENDTIME y Total Time Lost). Cada parada se amarra a la OP que corría en la máquina con ese artículo.</p>
        <div style="display:flex;gap:8px">${volver}<button class="btn primary" data-arbact="cargar">Cargar PLAIN</button></div></div></section>`;
      return;
    }
    const {ws, w: wAct} = ScheduleAdherence.saSel();
    if (U.w === undefined) {
      const a = wAct && wAct.a.getTime() / 6e4,
        b = wAct && wAct.b.getTime() / 6e4;
      U.w = wAct && P.rows.some(r => r[7] >= a && r[7] < b) ? wAct.w : null;
    }
    const w = ws.find(x => x.w === U.w) || null;
    const {map, inv} = ArbolPerdidas.plMapa();
    const AM = ArbolPerdidas.plAmarre();
    const A = w ? Math.round(w.a.getTime() / 6e4) : -Infinity,
      B = w ? Math.round(w.b.getTime() / 6e4) : Infinity;
    const sel = [];
    P.rows.forEach((r, i) => {
      const mid = inv[r[2]];
      if (!mid || (U.maq !== 'ALL' && mid !== U.maq)) return;
      if (U.mot === 'in' && !r[1]) return;
      if (r[7] < A || r[7] >= B) return;
      sel.push({r, a: AM.st[i], mid});
    });
    const filas = sel.map(x => x.r);
    const tot = filas.reduce((s, r) => s + r[9], 0);
    const amar = sel.filter(x => x.a.oid).reduce((s, x) => s + x.r[9], 0);
    const p3 = ArbolPerdidas.plPareto(filas, PL_NIV[0]);
    const maqsSel = S.maquinas.filter(m => map[m.id] && (U.maq === 'ALL' || U.maq === m.id));
    const porMaq = maqsSel.map(m => ({lbl: m.nombre, rows: sel.filter(x => x.mid === m.id).map(x => x.r)}));
    const dias = {};
    for (const r of filas) {
      const d = new Date(r[7] * 6e4);
      const k = Util.dkey(d);
      (dias[k] = dias[k] || {lbl: Util.pad(d.getDate()) + '/' + Util.pad(d.getMonth() + 1), rows: []}).rows.push(r);
    }
    const porDia = Object.keys(dias)
      .sort()
      .map(k => dias[k]);
    // árbol por SKU y OP: referencias con paradas amarradas en la selección y sus OP
    const porOrden = {};
    for (const x of sel) if (x.a.oid) (porOrden[x.a.oid] = porOrden[x.a.oid] || []).push(x.r);
    const ordenes = Object.keys(porOrden)
      .map(id => S.ordenes.find(o => o.id === id))
      .filter(Boolean);
    const skus = [...new Set(ordenes.map(o => String(o.ref)))].sort();
    if (U.sku && !skus.includes(U.sku)) U.sku = '';
    const opsSku = ordenes.filter(o => !U.sku || String(o.ref) === U.sku);
    if (U.op && !opsSku.some(o => o.id === U.op)) U.op = '';
    const fArbol = U.op ? porOrden[U.op] : U.sku ? opsSku.flatMap(o => porOrden[o.id]) : filas;
    const mName = id => (S.maquinas.find(m => m.id === id) || {}).nombre || id;
    const top = p3[0];
    const T = (U.arbT = U.arbT || {n3: null, n4: null});

    main.innerHTML = `${head}
    <section class="card"><div class="card-b" style="display:flex;gap:14px;align-items:end;flex-wrap:wrap">
      ${volver}
      <div class="fld"><label>Semana</label><div class="seg"><button class="${w ? '' : 'on'}" data-arbw="">Mes</button>${ws
        .map(
          x =>
            `<button class="${w && w.w === x.w ? 'on' : ''}" data-arbw="${x.w}" title="${Util.fdt(x.a)} → ${Util.fdt(x.b)}">${x.w}</button>`
        )
        .join('')}</div></div>
      <div class="fld"><label>Máquina</label><select class="inp" data-arbmaq style="width:auto"><option value="ALL">Todas</option>${S.maquinas
        .filter(m => map[m.id])
        .map(
          m => `<option value="${Util.esc(m.id)}" ${U.maq === m.id ? 'selected' : ''}>${Util.esc(m.nombre)}</option>`
        )
        .join('')}</select></div>
      <div class="fld"><label>Paradas</label><div class="seg"><button class="${U.mot === 'in' ? 'on' : ''}" data-arbmot="in">Inside MOT</button><button class="${U.mot === 'all' ? 'on' : ''}" data-arbmot="all">Todas</button></div></div>
      <div style="flex:1"></div>
      <button class="btn" data-arbact="mapa">Máquinas de PLAIN</button>
      <button class="btn primary" data-arbact="cargar">Cargar PLAIN</button>
    </div><div class="card-b muted" style="padding-top:0;font-size:11.5px">PLAIN cargado: ${Util.n0(P.rows.length)} paradas · última carga ${Util.esc((P.cargas || []).slice(-1)[0]?.archivo || '')} (${Util.esc((P.cargas || []).slice(-1)[0]?.rango || '')})${w ? ` · semana ${w.w}: ${Util.fdt(w.a)} → ${Util.fdt(w.b)}` : ''}</div></section>

    <div class="kpis">
      <div class="kpi"><div class="k">Minutos perdidos${U.mot === 'in' ? ' (Inside MOT)' : ''}</div><div class="v">${Util.n0(tot)}</div><div class="s">${Util.n1(tot / 60)} h en ${Util.n0(filas.length)} paradas</div></div>
      <div class="kpi"><div class="k">Causa raíz principal (nivel 3)</div><div class="v" style="font-size:17px">${top ? Util.esc(top.txt) : '–'}</div><div class="s">${top ? Util.pct(top.p) + ' de los minutos' : ''}</div></div>
      <div class="kpi"><div class="k">Causas clase A</div><div class="v">${p3.filter(x => x.clase === 'A').length} <span style="font-size:13px;color:var(--ink-3)">de ${p3.length}</span></div><div class="s">suman el 80 % de los minutos</div></div>
      <div class="kpi"><div class="k">Amarrado a una OP</div><div class="v">${tot ? Util.pct(amar / tot) : '–'}</div><div class="s">${ordenes.length} órdenes con paradas</div></div>
    </div>

    ${
      !filas.length
        ? '<section class="card"><div class="card-b muted">Sin paradas en la selección.</div></section>'
        : `<section class="card" id="arbSku"><div class="card-h"><h3>Árbol por SKU y OP</h3><span class="muted">nivel 3 → nivel 4 → nivel 5 · clic en una causa para abrirla</span></div>
      <div class="card-b" style="display:flex;gap:14px;align-items:end;flex-wrap:wrap;padding-bottom:0">
        <div class="fld"><label>SKU (referencia)</label><select class="inp" data-arbsku style="width:auto"><option value="">Todas (${skus.length})</option>${skus
          .map(
            s =>
              `<option value="${Util.esc(s)}" ${U.sku === s ? 'selected' : ''}>${Util.esc(s)} · ${Util.esc((Motor.findCat(opsSku.concat(ordenes).find(o => String(o.ref) === s).maq, s) || {}).desc || '')}</option>`
          )
          .join('')}</select></div>
        <div class="fld"><label>OP</label><select class="inp" data-arbop style="width:auto"><option value="">Todas (${opsSku.length})</option>${opsSku
          .map(
            o =>
              `<option value="${Util.esc(o.id)}" ${U.op === o.id ? 'selected' : ''}>${Util.esc(o.op || 'sin OP')} · ${Util.esc(mName(o.maq))} · ref ${Util.esc(o.ref)} · ${Util.n0(porOrden[o.id].reduce((s, r) => s + r[9], 0))} min</option>`
          )
          .join('')}</select></div>
      </div>
      <div style="padding:0 0 12px">${ArbolPerdidas.plArbolHTML(fArbol, T, 'arbt')}</div></section>
    <div class="arb-dash">
      <section class="card"><div class="card-h"><h3>Pareto nivel 3</h3><span class="muted">minutos por causa · % acumulado</span></div><div class="card-b">${ArbolPerdidas.plSvgPareto(p3)}</div></section>
      <section class="card"><div class="card-h"><h3>Distribución de las causas</h3></div><div class="card-b">${ArbolPerdidas.plSvgTorta(p3)}</div></section>
      <section class="card"><div class="card-h"><h3>Minutos perdidos por máquina</h3><span class="muted">apilado por causa de nivel 3</span></div><div class="card-b">${ArbolPerdidas.plSvgApiladas(porMaq, false)}</div></section>
      <section class="card"><div class="card-h"><h3>Minutos perdidos por día</h3><span class="muted">apilado por causa de nivel 3</span></div><div class="card-b">${ArbolPerdidas.plSvgApiladas(porDia, true)}</div></section>
    </div>
    <div class="arb-dash">
      <section class="card"><div class="card-h"><h3>Diagrama de araña</h3><span class="muted">% de los minutos de cada máquina en cada causa de nivel 3</span></div><div class="card-b">${ArbolPerdidas.plSvgArana(sel, p3, maqsSel)}</div></section>
      <section class="card"><div class="card-h"><h3>Frecuencia vs. duración</h3><span class="muted">cada punto es una causa de nivel 3 · tamaño = minutos totales</span></div><div class="card-b">${ArbolPerdidas.plSvgFrecDur(filas, 'n3')}</div></section>
    </div>
    <section class="card"><div class="card-h"><h3>Diagrama de red · ¿dónde se concentra la pérdida?</h3><span class="muted">causa → MAIN → PLACE → categoría → paradas</span></div>
      <div class="card-b">${ArbolPerdidas.plRedHTML(filas, p3, U)}</div></section>
    <section class="card"><div class="card-h"><h3>Pérdidas por hora del día</h3><span class="muted">minutos por causa de nivel 3 en cada hora</span></div><div class="card-b">${ArbolPerdidas.plSvgHoras(filas, p3)}</div></section>
    </div>`
    }`;
  }

  /** Abre el tablero en el árbol de una orden (clic en el nivel 3 del Schedule Adherence). */
  static plIrAOrden(id) {
    const o = S.ordenes.find(x => x.id === id);
    if (!o) return;
    const U = ArbolPerdidas.plState();
    if (UI.tab !== 'arbol') UI.arbPrev = UI.tab;
    UI.tab = 'arbol';
    U.w = null;
    U.maq = o.maq;
    U.sku = String(o.ref);
    U.op = o.id;
    U.arbT = {n3: null, n4: null};
    Render.render();
    const s = Util.$('#arbSku');
    if (s) s.scrollIntoView({block: 'start'});
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. DATOS DE PLAIN
 *    La consulta de PLAIN trae una fila por parada: artículo (ARTNO), si entra o no al MOT (Inside / Outside
 *    MOT), máquina (MACHNO), MAIN, PLACE, HARM_DESCRIPTION, CATEGORY, inicio y fin de la parada, comentario y
 *    minutos perdidos. Niveles del árbol:
 *       nivel 3 = HARM_DESCRIPTION (dónde nace la causa raíz)   nivel 4 = MAIN   nivel 5 = PLACE
 *    Para no guardar textos repetidos, cada fila se guarda como arreglo y los textos van en diccionarios:
 *       [0] artículo  [1] 1 = Inside MOT, 0 = Outside  [2] MACHNO  [3] n3  [4] n4  [5] n5  [6] categoría
 *       [7] inicio (minutos desde 1970)  [8] fin (minutos desde 1970)  [9] minutos perdidos  [10] comentario
 *    S.plane = {v, cargas[], maqs {MACHNO: nombre}, dic {n3, n4, n5, cat, rem}, rows[]}
 *    S.planeMap = {id de máquina del programa: MACHNO de PLAIN}
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Máquinas de PLAIN conocidas (hoja de equivalencias de la consulta); se usan si el archivo no la trae. */
const PL_MAQ_DEF = {
  107: 'SARA 7',
  207: 'SILVIA 7',
  301: 'INCO 1',
  302: 'INCO 2',
  402: 'FLATPACK 2',
  403: 'FLATPACK 3',
  404: 'FLATPACK 4',
  405: 'CROSSFOLDING',
  501: 'KOALA 1',
  502: 'KOALA 2',
  503: 'KOALA 3',
  504: 'BONINO',
  601: 'CAST 1',
  602: 'CAST 2',
  603: 'PROMEA'
};

/** Niveles del árbol: posición en la fila y nombre de la columna de PLAIN. */
const PL_NIV = [
  {k: 'n3', i: 3, nom: 'Nivel 3', col: 'HARM_DESCRIPTION'},
  {k: 'n4', i: 4, nom: 'Nivel 4', col: 'MAIN'},
  {k: 'n5', i: 5, nom: 'Nivel 5', col: 'PLACE'}
];

let _plAm = null,
  _plAmKey = '',
  _plAmC = null;

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 5. RESUMEN POR ORDEN Y ÁRBOL NIVEL 3 → 4 → 5
 *    plResumenOP(id) = paradas Inside MOT amarradas a la orden, su Pareto nivel 3 y el mayor evento.
 *    plArbolHTML(filas, T) = árbol nivel 3 → 4 → 5 con las paradas de la causa abierta. Cada causa muestra
 *    minutos, %, % acumulado, paradas y el MAYOR EVENTO: así se ve si una causa pesa por muchas paradas
 *    pequeñas o por un solo evento largo.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

let _plOP = null,
  _plOPAm = null;

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 6. TABLERO DEL ÁRBOL DE PÉRDIDAS (menú ⋯ → Árbol de pérdidas)
 *    Gráficos de la planta para la selección (semana, máquina, Inside MOT / todas):
 *       · Pareto nivel 3 (barras con % acumulado; clase A resaltada)   · torta de nivel 3
 *       · minutos por máquina y por día (barras apiladas por causa)
 *       · diagrama de araña: peso de cada causa de nivel 3 en cada máquina (un polígono por máquina)
 *       · diagrama de red de la causa elegida (por defecto Breakdown): la causa al centro, sus MAIN
 *         (nivel 4) alrededor y los PLACE (nivel 5) en el anillo de afuera; tamaño del nodo = minutos
 *       · árbol por SKU y por OP: nivel 3 → 4 → 5 con las paradas
 *    Colores: tonos del color del programa; cada causa de nivel 3 conserva su tono (por su peso en todas
 *    las paradas cargadas) aunque cambien los filtros. Las máquinas usan su color de siempre.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Tonos del color del programa, de oscuro a claro, y gris para "Otras". */
const PL_TONOS = [100, 82, 66, 52, 40, 30, 22, 15].map(p =>
  p === 100 ? 'var(--brand)' : `color-mix(in srgb, var(--brand) ${p}%, #ffffff)`
);
const PL_OTRAS = '#c9ccd3';

let _plColV = null,
  _plCol = {};

/** Dimensiones que puede mostrar el diagrama de red: posición en la fila de PLAIN, diccionario y nombre. */
const PL_DIM = {
  n4: {i: 4, dic: 'n4', nom: 'MAIN (nivel 4)'},
  n5: {i: 5, dic: 'n5', nom: 'PLACE (nivel 5)'},
  cat: {i: 6, dic: 'cat', nom: 'Categoría'}
};

/* Clics y cambios del tablero (atributos data-arb…) y nivel 3 del S.A (data-plarb) */
document.addEventListener('click', e => {
  const z = e.target.closest('[data-plarb]');
  if (z) return ArbolPerdidas.plIrAOrden(z.dataset.plarb);
  const t = e.target.closest(
    '[data-arbw],[data-arbmot],[data-arbred],[data-arbact],[data-arbtn3],[data-arbtn4],[data-arbrn],[data-arbruta]'
  );
  if (!t || !Util.$('#main').contains(t)) return;
  const U = ArbolPerdidas.plState(),
    d = t.dataset;
  if (d.arbact === 'cargar') return ArbolPerdidas.planeModal();
  if (d.arbact === 'mapa') return ArbolPerdidas.planeMapaModal();
  if (d.arbact === 'volver') {
    UI.tab = UI.arbPrev && UI.arbPrev !== 'arbol' ? UI.arbPrev : 'sa';
    window.scrollTo(0, 0);
  } else if (d.arbw !== undefined) {
    U.w = d.arbw || null;
    U.redRuta = {};
  } else if (d.arbmot) {
    U.mot = d.arbmot;
    U.redRuta = {};
  } else if (d.arbred !== undefined) {
    U.red = +d.arbred;
    U.redRuta = {};
  } else if (d.arbrn !== undefined) {
    // clic en un nodo del diagrama de red: baja al nodo (o muestra las paradas de una categoría)
    const [dim, k] = d.arbrn.split(':'),
      R = (U.redRuta = U.redRuta || {});
    if (d.arbrp) {
      const [pd, pk] = d.arbrp.split(':');
      R[pd] = +pk;
    }
    if (dim === 'cat') R.cat = +k;
    else {
      R[dim] = +k;
      delete R.cat;
    }
  } else if (d.arbruta !== undefined) {
    const R = U.redRuta || {},
      n = +d.arbruta;
    if (n < 3) delete R.cat;
    if (n < 2) delete R.n5;
    if (n < 1) delete R.n4;
  } else if (d.arbtn3 !== undefined) U.arbT = {n3: +d.arbtn3, n4: null};
  else if (d.arbtn4 !== undefined) U.arbT = {...(U.arbT || {}), n4: +d.arbtn4};
  const y = window.scrollY;
  Render.render();
  if (d.arbtn3 !== undefined || d.arbtn4 !== undefined || d.arbred !== undefined || d.arbrn || d.arbruta)
    window.scrollTo(0, y);
});
document.addEventListener('change', e => {
  const t = e.target.closest && e.target.closest('[data-arbmaq],[data-arbsku],[data-arbop]');
  if (!t) return;
  const U = ArbolPerdidas.plState();
  if (t.dataset.arbmaq !== undefined) U.maq = t.value;
  else if (t.dataset.arbsku !== undefined) {
    U.sku = t.value;
    U.op = '';
  } else U.op = t.value;
  U.arbT = {n3: null, n4: null};
  if (t.dataset.arbmaq !== undefined) U.redRuta = {};
  const y = window.scrollY;
  Render.render();
  window.scrollTo(0, y);
});
