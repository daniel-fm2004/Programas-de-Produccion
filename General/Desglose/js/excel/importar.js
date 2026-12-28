/**
 * js/excel/importar.js
 *
 * Clase ImportarExcel: leer el Excel del programa (Absorbentes, Wipes y Tampones), la hoja DATOS y actualizar
 * sin perder lo trabajado.
 */
'use strict';

class ImportarExcel {
  /**
   * Importa el programa del mes desde el Excel original (.xlsm):
   *   1. lee solo las hojas necesarias (en Absorbentes y Wipes: GANTT, MOVIMIENTOS, DATOS, RESUMEN INDICADORES,
   *   ZP11N, BD, telas y frecuencias);
   *   2. usa el importador de la línea (importWorkbook para Tampones, importGeneric para Absorbentes y Wipes);
   *   3. guarda el archivo en el navegador como "Excel base" del mes (para Actualizar y para descargar el Excel
   *   original);
   *   4. muestra un resumen y crea o reemplaza el mes.
   */
  static async handleImportX(file) {
    Util.toast('Leyendo ' + file.name + '…', 6000);
    const sheets =
      LINE.tipo === 'TAMPONES'
        ? undefined
        : [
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
    let buf, wb;
    try {
      buf = await file.arrayBuffer();
      wb = XLSX.read(buf, {type: 'array', cellDates: false, sheets, sheetRows: 60000});
    } catch (e) {
      return Util.toast('No se pudo leer el Excel: ' + e.message, 5000);
    }
    try {
      const st =
        LINE.tipo === 'TAMPONES'
          ? ImportarExcel.importWorkbook(wb, file.name)
          : ImportarExcel.importGeneric(wb, file.name);
      st.bd = DatosSap.bdFromWorkbook(wb, st);
      const k = Estado.mesKeyOf(st),
        n = st.ordenes.length,
        existe = !!WS.meses[k];
      Interfaz.modal({
        title: 'Importar programa desde Excel',
        ok: existe ? `Reemplazar ${Estado.mesNombre(k)}` : `Crear ${Estado.mesNombre(k)}`,
        body: `<div class="note">Se encontraron <b>${n}</b> órdenes en ${st.maquinas.length} máquinas (${st.maquinas.map(m => m.nombre + ': ' + st.ordenes.filter(o => o.maq === m.id).length).join(' · ')}), ${st.catalogo.length} referencias y ${st.variaciones.length} variaciones.${(() => {
          const L = ImportarExcel.cxDif(st);
          return L.length
            ? `<br><span class="tag warn">Conteo por caja</span> En el GANTT del Excel, ${L.length} fila${L.length > 1 ? 's' : ''} de real usa${L.length > 1 ? 'n' : ''} un conteo distinto al de DATOS: ${L.slice(
                0,
                8
              )
                .map(
                  x =>
                    `${Util.esc(x.maq)} ref ${Util.esc(x.ref)}${x.op ? ' (OP ' + Util.esc(x.op) + ')' : ''}: GANTT ${x.cx}, DATOS ${x.dat}`
                )
                .join(
                  ' · '
                )}${L.length > 8 ? ' …' : ''}. El real se calcula con el del GANTT, igual que el indicador del Excel; revise cuál es el correcto.`
            : '';
        })()}${st.tapa ? ` Control de tapas: ${st.tapa.refs.length} referencias con tapa, inventario inicial ${Util.n0(st.tapa.inicial)} y ${st.tapa.llegadas.length} llegadas.` : ''} Inicio: ${Util.esc(st.inicio.replace('T', ' '))}.</div>
        <p>El programa se guardará como <b>${Util.esc(Estado.mesNombre(k))}</b>${existe ? ' <span class="tag warn">ya existe: se reemplazará</span>' : ' (mes nuevo; los demás meses no se tocan)'}.</p>
        ${
          LINE.tipo === 'TAMPONES'
            ? `<p class="muted">Este Excel queda como <b>base para “Descargar Excel”</b> de ese mes: la descarga será el mismo archivo con los cambios hechos en la app. La producción real digitada en el Gantt del Excel se importa como valores manuales.</p>`
            : st._sinGantt && st._sinGantt.length
              ? `<p class="muted"><b>${st._sinGantt.map(id => Util.esc((Motor.maqById(id) || {nombre: id}).nombre || id)).join(', ')}</b> no ${st._sinGantt.length > 1 ? 'están' : 'está'} en un GANTT: su secuencia se toma de MOVIMIENTOS y el plan, las fechas y los cambios los calcula la app con DATOS y el MOT.</p>`
              : `<p class="muted">Se toman la secuencia y las OP del GANTT, el plan diario del Excel (hoja RESUMEN INDICADORES), velocidades y conteos de DATOS, disponibilidad de MOVIMIENTOS y la producción real de la hoja ZP11N (${st.zpCargas.length ? Object.keys(st.zp).length + ' OP' : 'sin datos'}).</p>`
        }`,
        onOk: async () => {
          const id = Util.uid('t');
          await IDB.set('tpl:' + id, {nombre: file.name, buf});
          const prev = S;
          for (const m of st.maquinas) {
            const pm = prev.maquinas.find(x => x.id === m.id);
            if (pm)
              Object.assign(m, {
                color: pm.color,
                mismaRef: pm.mismaRef,
                cambioDef: pm.cambioDef,
                zpNombre: pm.zpNombre || m.zpNombre
              });
          }
          Object.assign(st, {
            razones: st.razones.length ? st.razones : prev.razones,
            iop: prev.iop,
            plantilla: prev.plantilla,
            zpMaqMap: LINE.tipo === 'TAMPONES' ? prev.zpMaqMap : st.zpMaqMap,
            zpMap: prev.zpMap,
            excelBase: {id, nombre: file.name},
            mes: k,
            log: []
          });
          if (!st.tapa && prev.tapa) st.tapa = Movimientos.tapaNew(prev.tapa);
          st.maquinas.forEach(m => {
            const pm = (prev.maquinas || []).find(x => x.id === m.id);
            if (pm && pm.kpi != null) m.kpi = pm.kpi;
            if (pm && pm.familia) m.familia = pm.familia;
          }); // las máquinas excluidas de los indicadores siguen excluidas   // se conservan las referencias con tapa y los factores; inventario y llegadas arrancan en cero
          Estado.addMonth(st);
          Estado.addLog('Programa', `Programa importado desde ${file.name} (${n} órdenes)`);
          Estado.persist();
          Interfaz.render();
          UI.fileHandle = null;
          Estado.setDirty(true);
          Util.toast(`${Estado.mesNombre(k)} importado desde ${file.name}`);
        }
      });
    } catch (e) {
      console.error(e);
      Util.toast('El Excel no tiene la estructura esperada del programa: ' + e.message, 6000);
    }
  }

  /**
   * Actualizar: vuelve a leer el Excel base guardado en el navegador con la versión actual del programa.
   *   Se vuelven a leer: secuencia y OP del GANTT, plan diario, DATOS, MOVIMIENTOS y conteos.
   *   Se conservan: ZP11N y BD cargadas, variaciones, razones, fotos del S.A, configuración de máquinas (color,
   *   cambios, familia, indicadores) y, por orden (misma OP + referencia + máquina), la razón y la exclusión
   *   del S.A.
   * Guarda una copia del mes para poder deshacer la actualización.
   */
  static async actualizarDesdeExcel() {
    const b = S.excelBase || {};
    if (!b.id || b.id === 'none')
      return Util.toast(
        'Este mes no tiene un Excel base guardado: impórtelo una vez con “Importar programa desde Excel”.',
        6000
      );
    let buf = null;
    try {
      buf = b.id === 'seed' ? await ExportarExcel.getTemplate() : ((await IDB.get('tpl:' + b.id)) || {}).buf;
    } catch (e) {
      /* sin plantilla */
    }
    if (!buf) return Util.toast('No se encontró el Excel base en este navegador; vuelva a importarlo una vez.', 6000);
    const ed = (S.log || []).filter(
      e => !/^(Programa|Configuración|Indicadores|Schedule Adherence|Descargas)$/.test(e.tipo)
    ).length;
    Interfaz.modal({
      title: 'Actualizar desde el Excel',
      ok: '↻ Actualizar',
      body: `<p>Se vuelve a leer <b>${Util.esc(b.nombre || 'el Excel base')}</b> (guardado en este navegador) con esta versión del programa, sin tener que buscar el archivo otra vez.</p>
      <div class="note"><b>Se vuelven a leer del Excel:</b> secuencia y OP del GANTT, plan diario (RESUMEN INDICADORES), DATOS, MOVIMIENTOS y conteos.<br>
      <b>Se conservan:</b> las ZP11N y la BD (MB51) cargadas, variaciones y su histórico, razones del árbol de pérdidas, fotos del Schedule Adherence, meta y cortes, máquinas que afectan los indicadores, control de tapas y novedades.</div>
      ${ed ? `<div class="note warn" style="margin-top:10px">Hay <b>${ed}</b> cambios registrados en la app para este mes (secuencia, cajas, paros, alimentación…). Los que no estén en el Excel se reemplazan por lo que diga el Excel. Si después quiere volver atrás, use “Deshacer última actualización” en el menú ⋯.</div>` : ''}`,
      onOk: async () => {
        Util.toast('Actualizando desde ' + (b.nombre || 'el Excel') + '…', 6000);
        const sheets =
          LINE.tipo === 'TAMPONES'
            ? undefined
            : [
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
        let st;
        try {
          const wb = XLSX.read(buf, {type: 'array', cellDates: false, sheets, sheetRows: 60000});
          st =
            LINE.tipo === 'TAMPONES'
              ? ImportarExcel.importWorkbook(wb, b.nombre || '')
              : ImportarExcel.importGeneric(wb, b.nombre || '');
          st.bd = DatosSap.bdFromWorkbook(wb, st);
        } catch (e) {
          console.error(e);
          return Util.toast('No se pudo leer el Excel base: ' + e.message, 6000);
        }
        const prev = S,
          k = prev.mes;
        for (const m of st.maquinas) {
          const pm = prev.maquinas.find(x => x.id === m.id);
          if (pm)
            Object.assign(
              m,
              {color: pm.color, mismaRef: pm.mismaRef, cambioDef: pm.cambioDef, zpNombre: pm.zpNombre || m.zpNombre},
              pm.kpi != null ? {kpi: pm.kpi} : {},
              pm.familia ? {familia: pm.familia} : {}
            );
        }
        for (const key of ACT_KEEP)
          if (prev[key] !== undefined && !(Array.isArray(prev[key]) && !prev[key].length && st[key] && st[key].length))
            st[key] = Util.clone(prev[key]);
        if (LINE.tipo === 'TAMPONES') st.zpMaqMap = prev.zpMaqMap;
        if ((prev.zpCargas || []).length) {
          st.zpCargas = Util.clone(prev.zpCargas);
          Estado.rebuildZP(st);
        }
        if (prev.bd && Object.keys(prev.bd).length) st.bd = Util.clone(prev.bd);
        if (prev.plane) st.plane = prev.plane; // paradas de PLAIN (árbol de pérdidas)
        if (prev.planeMap) st.planeMap = Util.clone(prev.planeMap);
        // razón y "no cuenta en el S.A" por orden (misma OP y referencia)
        const okey = o => (o.op ? Motor.opKey(o.op) : '') + '|' + o.ref + '|' + o.maq; // misma orden = misma OP + referencia + máquina
        const pmap = {};
        for (const o of prev.ordenes) pmap[okey(o)] = o;
        let nr = 0;
        for (const o of st.ordenes) {
          const p = pmap[okey(o)];
          if (!p) continue;
          if (p.razon) {
            o.razon = p.razon;
            nr++;
          }
          if (p.n1) o.n1 = p.n1; // niveles 1 y 2 del S.A
          if (p.n2) o.n2 = p.n2;
          if (p.saOff) o.saOff = true;
        }
        const corte = UI.corte;
        st.excelBase = Util.clone(prev.excelBase);
        st.mes = k;
        st.log = Util.clone(prev.log || []);
        WS._deshacerAct = {k, st: Util.clone(prev), at: new Date().toISOString()};
        Estado.addMonth(st);
        UI.corte = corte;
        Estado.addLog(
          'Programa',
          `Actualizado desde el Excel base ${b.nombre || ''}: ${st.ordenes.length} órdenes${nr ? `, se conservaron ${nr} razones` : ''}${Estado.mesKeyOf(st) !== k ? ` (el Excel parece ser de ${Estado.mesNombre(Estado.mesKeyOf(st))})` : ''}`
        );
        Estado.persist();
        Interfaz.render();
        Estado.setDirty(true);
        Util.toast(`${Estado.mesNombre(k)} actualizado desde el Excel`);
      }
    });
  }

  /** Vuelve el mes a como estaba antes de la última actualización desde el Excel. */
  static deshacerActualizacion() {
    const d = WS._deshacerAct;
    if (!d || !d.st) return Util.toast('No hay una actualización para deshacer.');
    Interfaz.modal({
      title: 'Deshacer última actualización',
      ok: 'Deshacer',
      body: `Vuelve ${Util.esc(Estado.mesNombre(d.k))} a como estaba antes de actualizar desde el Excel (${Util.fdt(new Date(d.at))}).`,
      onOk: () => {
        const st = d.st;
        delete WS._deshacerAct;
        Estado.addMonth(st);
        Estado.addLog('Programa', 'Se deshizo la última actualización desde el Excel');
        Estado.persist();
        Interfaz.render();
        Util.toast('Actualización deshecha');
      }
    });
  }

  /** Valor de una celda de DATOS: número, texto sin espacios raros, o null si está vacía o es #N/A. */
  static dxVal(v) {
    if (v == null) return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    const t = String(v).replace(/ /g, ' ').trim();
    return t && t !== '#N/A' ? t : null;
  }

  /**
   * Columnas particulares de la hoja DATOS (FID, mordaza, doblez, telas, lote mínimo…): todas las que no están
   * en DX_SKIP, sin repetir.
   * @returns [{i: columna, lbl: título}]
   */
  static dxCols(H) {
    const out = [],
      seen = new Set();
    (H || []).forEach((h, i) => {
      const lbl = String(h ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      const k = Util.normName(lbl);
      if (!lbl || DX_SKIP.has(k) || seen.has(k)) return;
      seen.add(k);
      out.push({i, lbl: lbl.charAt(0).toUpperCase() + lbl.slice(1)});
    });
    return out;
  }

  /**
   * Datos de las hojas auxiliares de Wipes por referencia: "Grupos de telas" (código, tela y grupo de tela) y
   * "FRECUENCIAS -CICLOS" (frecuencia y ciclo).
   */
  static dxAux(rowsOfName, idOf) {
    const tela = {},
      freq = {},
      cols = [];
    const T = rowsOfName('Grupos de telas');
    if (T.length) {
      const hi = T.findIndex(r => r && r.some(x => Util.normName(x) === 'PT'));
      if (hi >= 0) {
        const H = T[hi].map(x => Util.normName(x));
        const cP = H.indexOf('PT'),
          cM = H.findIndex(h => h.startsWith('MATERIAL')),
          cD = H.findIndex(h => h.startsWith('DESC MT'));
        const cG = Math.max(cD, cM) + 1;
        for (const r of T.slice(hi + 1)) {
          if (!r || r[cP] == null) continue;
          const k = String(r[cP]).trim();
          if (tela[k]) continue;
          tela[k] = {
            'Código tela': ImportarExcel.dxVal(r[cM]),
            Tela: ImportarExcel.dxVal(r[cD]),
            'Grupo de tela': ImportarExcel.dxVal(r[cG])
          };
        }
        cols.push('Código tela', 'Tela', 'Grupo de tela');
      }
    }
    const F = rowsOfName('FRECUENCIAS -CICLOS');
    if (F.length) {
      const hi = F.findIndex(r => r && r.some(x => Util.normName(x) === 'FRECUENCIA'));
      if (hi >= 0) {
        const H = F[hi].map(x => Util.normName(x));
        const cC = H.findIndex(h => h.startsWith('CODIGO')),
          cF = H.indexOf('FRECUENCIA'),
          cY = H.indexOf('CICLO'),
          cW = H.findIndex(h => h.startsWith('PUESTO'));
        for (const r of F.slice(hi + 1)) {
          if (!r || r[cC] == null) continue;
          const mid = cW >= 0 ? idOf(r[cW]) : null;
          const k = (mid || '*') + '|' + String(r[cC]).trim();
          if (!freq[k]) freq[k] = {Frecuencia: ImportarExcel.dxVal(r[cF]), Ciclo: ImportarExcel.dxVal(r[cY])};
        }
        cols.push('Frecuencia', 'Ciclo');
      }
    }
    return {
      tela,
      freq,
      cols,
      apply(c) {
        const t = tela[c.ref];
        const f = freq[c.maq + '|' + c.ref] || freq['*|' + c.ref];
        if (t || f) {
          c.x = c.x || {};
          for (const [k, v] of Object.entries(Object.assign({}, t, f)))
            if (v != null && !['NA', 'N/A'].includes(String(v).toUpperCase())) c.x[k] = v;
        }
      }
    };
  }

  /**
   * Atributos (de DX_CAMBIO) que cambian entre la orden i y la orden anterior de la máquina (sin contar paros).
   */
  static dxCambios(m, list, i) {
    // cambios de atributos de la orden i frente a la orden anterior (sin paros)
    const o = list[i];
    if (o.tipo === 'paro') return [];
    let j = i - 1;
    while (j >= 0 && list[j].tipo === 'paro') j--;
    if (j < 0) return [];
    const a = Motor.findCat(m, list[j].ref),
      b = Motor.findCat(m, o.ref);
    if (!a || !b || a.ref === b.ref) return [];
    const out = [],
      nv = v => {
        const t = String(v ?? '')
          .trim()
          .toUpperCase();
        return ['', '0', '-', 'N/A', 'NA', '??'].includes(t) ? '' : t;
      };
    for (const lbl of S.datosCols || []) {
      const k = Util.normName(lbl);
      if (!DX_CAMBIO.test(k)) continue;
      if (k === 'CODIGO TELA' && (S.datosCols || []).includes('Grupo de tela')) continue;
      const va = nv(a.x && a.x[lbl]),
        vb = nv(b.x && b.x[lbl]);
      if (va && vb && va !== vb) out.push({lbl, de: String(a.x[lbl]).trim(), a: String(b.x[lbl]).trim()});
    }
    return out;
  }

  /** Lote mínimo de la referencia según la columna "LOTE MIN…" de DATOS, o null. */
  static dxLote(c) {
    if (!c || !c.x) return null;
    const k = Object.keys(c.x).find(l => /^LOTE MIN/.test(Util.normName(l)));
    const v = k ? +c.x[k] : NaN;
    return v > 0 ? v : null;
  }

  /**
   * Órdenes cuyo conteo por caja en el GANTT del Excel (o.cx) es distinto al de DATOS. El real se lleva a
   * unidades con el del GANTT (como el indicador del Excel), así que la diferencia se avisa en Seguimiento.
   */
  static cxDif(st) {
    st = st || S;
    return st.ordenes
      .filter(o => o.tipo !== 'paro' && o.cx > 0 && String(o.cxRef) === String(o.ref))
      .map(o => {
        const c = st.catalogo.find(x => x.maq === o.maq && String(x.ref) === String(o.ref));
        const m = st.maquinas.find(x => x.id === o.maq);
        return {o, maq: m ? m.nombre : o.maq, ref: o.ref, op: o.op, cx: o.cx, dat: c ? c.conteo : null};
      })
      .filter(x => x.dat != null && Math.abs(x.cx - x.dat) > 1e-9);
  }

  /* ── Importador para programas de Absorbentes / Wipes (estructura GANTT + MOVIMIENTOS + DATOS + RESUMEN + ZP11N) ── */
  static importGeneric(wb, name) {
    const sh = n => {
      const k = wb.SheetNames.find(x => Util.normName(x) === Util.normName(n));
      return k ? wb.Sheets[k] : null;
    };
    const rowsOf = ws => {
      if (!ws || !ws['!ref']) return [];
      const R = XLSX.utils.decode_range(ws['!ref']);
      R.s.r = 0;
      R.s.c = 0;
      return XLSX.utils.sheet_to_json(ws, {header: 1, raw: true, defval: null, range: R, blankrows: true});
    };
    const nN = v => (typeof v === 'string' ? Util.normName(v) : '');
    const isSer = v => typeof v === 'number' && v > 40000 && v < 60000;
    const refS = v => (v == null ? '' : typeof v === 'number' ? String(Number.isInteger(v) ? v : v) : String(v).trim());
    const MQ = LINE.machines || [];
    const idOf = label => {
      const k = Util.normName(label);
      const m = MQ.find(m => m.alias.some(a => Util.normName(a) === k));
      return m ? m.id : null;
    };
    const G = rowsOf(sh('GANTT')),
      MV = rowsOf(sh('MOVIMIENTOS')),
      D = rowsOf(sh('DATOS')),
      RS = rowsOf(sh('RESUMEN INDICADORES')),
      Z = rowsOf(sh('ZP11N'));
    if (!MV.length || !D.length) throw new Error('faltan las hojas MOVIMIENTOS o DATOS');
    // ── DATOS ──
    const hi = D.findIndex(r => r && r.some(x => nN(x) === 'REFERENCIA'));
    const H = D[hi].map(nN);
    const col = (...l) => H.findIndex(h => l.some(x => h.startsWith(x)));
    const cR = col('REFERENCIA'),
      cD = col('DESCRIPCION'),
      cM = col('MAQUINA'),
      cME = col('%ME'),
      cV = col('VELOCIDAD'),
      cC = col('EMBALAJE', 'CONTEO POR CAJA'),
      cVN = col('VEL. NOM'),
      cVR = col('VEL. REAL'),
      cMAQ = H.indexOf('MAQ');
    const cat = {},
      conteoRef = {};
    const DXC = ImportarExcel.dxCols(D[hi]).filter(c => ![cR, cD, cM, cME, cV, cC, cVN, cVR, cMAQ].includes(c.i));
    for (const r of D.slice(hi + 1)) {
      if (!r) continue;
      const ref = refS(r[cR]);
      if (!ref || ref === '0') continue;
      const mid = idOf(cMAQ >= 0 && r[cMAQ] ? r[cMAQ] : r[cM]);
      // conteo por caja: como el BUSCARV del Excel (DATOS!B:P, columna 6), el de la primera fila de la referencia,
      // sin importar la máquina; si esa fila lo trae vacío, el primero que lo tenga
      const cnt = +r[cC] || 0;
      if (cnt && !(ref in conteoRef)) conteoRef[ref] = cnt;
      if (!mid || ref === '99999') continue;
      const vn = +(cVN >= 0 ? r[cVN] : r[cV]) || 0,
        vr = cVR >= 0 ? +r[cVR] : NaN;
      if (cat[mid + '|' + ref]) continue; // igual que BUSCARV: manda la primera fila de DATOS
      const x = {};
      for (const {i, lbl} of DXC) {
        const v = ImportarExcel.dxVal(r[i]);
        if (v != null) x[lbl] = v;
      }
      cat[mid + '|' + ref] = {
        ref,
        desc: String(r[cD] || '').trim(),
        maq: mid,
        velNom: vn,
        me: vn && isFinite(vr) ? vr / vn : +r[cME] || 1, // ME = velocidad real ÷ velocidad nominal (o la columna %ME)
        conteo: cnt || 1,
        familia: '',
        x
      };
    }
    for (const c of Object.values(cat)) if (conteoRef[c.ref]) c.conteo = conteoRef[c.ref];
    const AUX = ImportarExcel.dxAux(n => rowsOf(sh(n)), idOf);
    for (const c of Object.values(cat)) AUX.apply(c);
    const datosCols = DXC.map(c => c.lbl).concat(
      AUX.cols.filter(l => !DXC.some(c => Util.normName(c.lbl) === Util.normName(l)))
    );
    // ── MOVIMIENTOS: secuencia por máquina (la misma que usa la hoja SECUENCIA): # → ref, cajas, unidades, velocidad real ──
    const movSeq = {},
      blkLbl = {}; // título del bloque de MOVIMIENTOS (FP4, CF2…) → máquina
    for (let i = 0; i < MV.length; i++) {
      const r = MV[i] || [];
      const cRef = r.findIndex(x => nN(x) === 'REFERENCIA');
      if (cRef < 1) continue;
      const mid = idOf(r[cRef - 1]);
      if (!mid || movSeq[mid]) continue;
      const Hm = r.map(nN);
      const cop = Hm.indexOf('OP'),
        cu = Hm.findIndex(h => h.startsWith('UNIDADES PROG')),
        cvr = Hm.findIndex(h => h.startsWith('VELOCIDAD REAL'));
      const L = {};
      for (let k = i + 1; k < MV.length; k++) {
        const rr = MV[k] || [];
        const n = rr[cRef - 1],
          rf = refS(rr[cRef]);
        if (typeof n !== 'number') {
          if (nN(rr[cRef - 1]) || k > i + 200) break;
          continue;
        }
        if (!rf) continue;
        L[n] = {
          ref: rf,
          cajas: +rr[cRef + 1] || 0,
          units: cu >= 0 ? +rr[cu] || 0 : 0,
          vel: cvr >= 0 ? +rr[cvr] || 0 : 0,
          op: cop >= 0 && rr[cop] != null && /^\d{5,}/.test(String(rr[cop]).trim()) ? String(rr[cop]).trim() : ''
        };
      }
      movSeq[mid] = L;
      blkLbl[nN(r[cRef - 1])] = mid;
    }
    // ── MOVIMIENTOS: tiempos de cambio (Wipes) ──
    //   "CAMBIO DE FAMILIA" 130 · "CAMBIO DE REFERENCIA" 60 aplican a todas las máquinas; con sufijo
    //   ("CAMBIO DE FAMILIA CF2" 110) solo a la máquina de ese bloque. La app decide el tipo con el FID de DATOS.
    const cambioPar = {}; // { '' | mid: {fam, ref} }
    for (const r of MV)
      (r || []).forEach((x, j) => {
        const k = nN(x),
          mm = /^CAMBIO DE (FAMILIA|REFERENCIA)\s*(.*)$/.exec(k);
        if (!mm) return;
        const v = r.slice(j + 1, j + 4).find(y => typeof y === 'number' && isFinite(y)) ?? null;
        if (v == null) return;
        const suf = mm[2].trim(),
          mid = suf ? blkLbl[suf] || idOf(suf) : '';
        if (suf && !mid) return;
        const P = (cambioPar[mid] = cambioPar[mid] || {});
        P[mm[1] === 'FAMILIA' ? 'fam' : 'ref'] = v;
      });
    // ── MATRIZ CAMBIOS (Absorbentes): fila = referencia que entra, columna = referencia anterior; en días ──
    const matriz = Object.fromEntries(MQ.map(m => [m.id, {}]));
    const MZ = rowsOf(sh('MATRIZ CAMBIOS'));
    if (MZ.length) {
      const hz = MZ.findIndex(r => r && r.some(x => nN(x) === 'CODIGO'));
      if (hz >= 0) {
        const Hz = MZ[hz],
          cMq = Hz.findIndex(x => nN(x).startsWith('MAQUINA')),
          cCo = Hz.findIndex(x => nN(x) === 'CODIGO');
        const vals = [];
        for (const r of MZ.slice(hz + 1))
          for (let j = cCo + 1; j < Hz.length; j++) if (typeof (r || [])[j] === 'number') vals.push(r[j]);
        const enDias = vals.length && Math.max(...vals) <= 1; // la matriz del Excel está en fracción de día
        for (const r of MZ.slice(hz + 1)) {
          if (!r) continue;
          const mid = idOf(r[cMq]),
            ref = refS(r[cCo]);
          if (!mid || !ref) continue;
          for (let j = cCo + 1; j < Hz.length; j++) {
            const prev = refS(Hz[j]),
              v = r[j];
            if (!prev || typeof v !== 'number' || !isFinite(v) || /[A-Z]/i.test(prev)) continue;
            matriz[mid][prev + '>' + ref] = Math.round((enDias ? v * 1440 : v) * 100) / 100; // minutos
          }
        }
      }
    }
    // ── GANTT ──
    let dates0 = null;
    const orders = [],
      planX = {};
    const GS = sh('GANTT');
    for (let i = 0; i < G.length - 1; i++) {
      const r = G[i] || [];
      let mid = null;
      for (let j = 0; j < 8; j++)
        if (typeof r[j] === 'string' && idOf(r[j])) {
          mid = idOf(r[j]);
          break;
        }
      if (!mid || planX[mid]) continue;
      const Hd = (G[i + 1] || []).map(nN);
      if (!Hd.includes('OP')) continue;
      const c = l => Hd.findIndex(h => h.startsWith(l));
      const cO = Hd.indexOf('OP'),
        cOP = c('ORDEN DE PRODUCCION'),
        cRf = c('REFERENCIA'),
        cCj = c('CAJAS PROG'),
        cI = c('FECHA INICIO PRODUCCION'),
        cF = c('FECHA FINAL PRODUCCION');
      const dcols = [];
      (G[i + 1] || []).forEach((v, k) => {
        if (isSer(v)) dcols.push({k, d: Util.serialToDate(v)});
      });
      if (!dates0 && dcols.length) dates0 = dcols[0].d;
      const px = {ord: {}, cols: dcols.length};
      // conteo por caja con el que el Excel convierte el real a unidades: la columna de la fila de real que usa el SUMPRODUCT del TOTAL del bloque
      // (en Absorbentes es la B y en INCO puede estar digitada a mano; en Wipes es la A)
      let cxCol = -1;
      for (let k = i + 2; k < G.length; k++) {
        const rr = G[k] || [];
        if (!rr.slice(0, 8).some(x => nN(x) === 'TOTAL')) continue;
        for (let c2 = 0; c2 < rr.length && cxCol < 0; c2++) {
          const cell = GS && GS[XLSX.utils.encode_cell({r: k, c: c2})];
          const mm =
            cell &&
            cell.f &&
            /SUMPRODUCT\(\s*\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+\s*,\s*\$?([A-Z]{1,3})\$?\d+/i.exec(cell.f);
          if (mm) cxCol = XLSX.utils.decode_col(mm[1].toUpperCase());
        }
        break;
      }
      for (let k = i + 2; k < G.length; k++) {
        const rr = G[k] || [];
        if (rr.slice(0, 8).some(x => nN(x) === 'TOTAL')) break;
        if (typeof rr[cO] !== 'number') continue;
        const ref = refS(rr[cRf]);
        if (!ref || ref === '0') continue;
        const cajas = +rr[cCj] || 0,
          paro = ref === '99999';
        if (paro && cajas >= 0 && cajas < 0.01) continue; // paro de arranque sin duración (los negativos sí se importan)
        const op =
          typeof rr[cOP] === 'number'
            ? rr[cOP] > 0
              ? String(rr[cOP])
              : ''
            : /^\d{5,}/.test(String(rr[cOP] || ''))
              ? String(rr[cOP]).trim()
              : '';
        const mv = (movSeq[mid] || {})[rr[cO]];
        const paroMin = paro && mv && mv.vel > 0 && String(mv.ref) === '99999' ? mv.units / mv.vel : null;
        const o = {
          id: Util.uid(),
          maq: mid,
          op,
          ref: paro ? '99999' : ref,
          cajas: paro ? 0 : cajas,
          horas: paro ? Math.round((paroMin != null && cajas > 0 ? paroMin / 60 : cajas * 24) * 100) / 100 : undefined,
          tipo: paro ? 'paro' : 'normal',
          nota: paro ? 'Paro programado' : '',
          razon: '',
          real: {}
        };
        if (!paro && cxCol >= 0) {
          const cx = +(G[k + 1] || [])[cxCol];
          if (cx > 0) {
            o.cx = cx;
            o.cxRef = o.ref;
          }
        }
        orders.push(o);
        px.ord[o.id] = {
          c: dcols.map(x => {
            const v = +rr[x.k];
            return paro || !isFinite(v) || v < 0 ? 0 : v;
          }),
          ini: typeof rr[cI] === 'number' ? Util.toLocalISO(Util.serialToDate(rr[cI])) : null,
          fin: typeof rr[cF] === 'number' ? Util.toLocalISO(Util.serialToDate(rr[cF])) : null
        };
        if (!paro && !cat[mid + '|' + ref])
          cat[mid + '|' + ref] = {
            ref,
            desc: 'REFERENCIA ' + ref,
            maq: mid,
            velNom: 0,
            me: 1,
            conteo: conteoRef[ref] || 1,
            familia: ''
          };
      }
      planX[mid] = px;
    }
    // ── Sin GANTT (o máquina que no está en el GANTT): la secuencia sale de MOVIMIENTOS y el plan lo calcula la app
    //    con el MOT, las velocidades de DATOS y los tiempos de cambio. Así basta con DATOS + MOVIMIENTOS.
    const sinGantt = [];
    for (const mid of Object.keys(movSeq)) {
      if (orders.some(o => o.maq === mid)) continue;
      const L = movSeq[mid],
        n0 = orders.length;
      for (const n of Object.keys(L)
        .map(Number)
        .sort((a, b) => a - b)) {
        const x = L[n],
          paro = x.ref === '99999';
        if (paro ? x.cajas >= 0 && x.cajas < 0.01 : !(x.cajas > 0)) continue;
        orders.push({
          id: Util.uid(),
          maq: mid,
          op: paro ? '' : x.op,
          ref: x.ref,
          cajas: paro ? 0 : x.cajas,
          horas: paro
            ? Math.round((x.vel > 0 && x.units > 0 ? x.units / x.vel / 60 : x.cajas * 24) * 100) / 100
            : undefined,
          tipo: paro ? 'paro' : 'normal',
          nota: paro ? 'Paro programado' : '',
          razon: '',
          real: {}
        });
        if (!paro && !cat[mid + '|' + x.ref])
          cat[mid + '|' + x.ref] = {
            ref: x.ref,
            desc: 'REFERENCIA ' + x.ref,
            maq: mid,
            velNom: 0,
            me: 1,
            conteo: conteoRef[x.ref] || 1,
            familia: ''
          };
      }
      if (orders.length > n0) sinGantt.push(mid);
    }
    // fecha de inicio sin GANTT: primera fecha de la columna FECHA de MOVIMIENTOS
    if (!dates0)
      for (let i = 0; i < MV.length && !dates0; i++)
        (MV[i] || []).forEach((x, c) => {
          if (dates0 || nN(x) !== 'FECHA') return;
          for (let k = i; k < i + 4 && !dates0; k++) if (isSer((MV[k] || [])[c])) dates0 = Util.serialToDate(MV[k][c]);
        });
    if (!dates0) throw new Error('no se encontraron las fechas del programa (GANTT o columna FECHA de MOVIMIENTOS)');
    // el GANTT puede arrancar el último día del mes anterior (programa de diciembre desde el 30 de noviembre): el programa arranca en su primera fecha
    const mref = new Date(dates0.getFullYear(), dates0.getMonth(), dates0.getDate() + 15); // mes de referencia: 15 días después de la primera fecha
    const ini0 =
      dates0.getDate() === 1
        ? new Date(dates0.getFullYear(), dates0.getMonth(), 1, 0, 0)
        : new Date(dates0.getFullYear(), dates0.getMonth(), dates0.getDate(), 0, 0);
    // hora de arranque del programa: la de la primera orden de cada máquina en el GANTT del Excel, si es del primer
    // día (Wipes y Absorbentes arrancan a las 00:00; Tampones a las 06:00). Sin dato: 00:00.
    const horaX = (() => {
      const hs = [];
      for (const px of Object.values(planX)) {
        const f = Object.values(px.ord || {})[0];
        if (!f || !f.ini) continue;
        const d = Util.parseLocal(f.ini);
        if (Util.dkey(d) === Util.dkey(ini0)) hs.push(d.getHours() * 60 + d.getMinutes());
      }
      return hs.length ? Math.min(...hs) : 0;
    })();
    // el día productivo empieza a las 06:00; si el Excel arranca antes (00:00), esos minutos son el arranque
    const ini = ini0,
      arranque = Math.max(0, Motor.HORA_TURNO1 * 60 - horaX);
    // días del programa = desde la primera fecha hasta fin de mes + 2 días de traslape
    const dias = Math.round((new Date(mref.getFullYear(), mref.getMonth() + 1, 1) - ini) / 864e5) + 2;
    // ── RESUMEN: plan diario oficial por máquina (columna "Producción plan") ──
    for (let i = 0; i < RS.length - 2; i++) {
      const r = RS[i] || [];
      r.forEach((v, c) => {
        const mid = typeof v === 'string' ? idOf(v) : null;
        if (!mid || !planX[mid] || planX[mid].dia) return;
        if (nN((RS[i + 1] || [])[c]) !== 'PRODUCCION PLAN') return;
        // columna de fechas: la más cercana a la izquierda cuya fecha cae cerca del GANTT (la producción real, p. ej. 55.080, también parece un serial de fecha)
        const nearD = v => isSer(v) && Math.abs(Util.serialToDate(v) - dates0) < 120 * 864e5;
        let dc = -1;
        for (let k = c - 1; k >= 0; k--)
          if (nearD((RS[i + 2] || [])[k])) {
            dc = k;
            break;
          }
        if (dc < 0) return;
        const dia = Array(dias).fill(0);
        for (let k = i + 2; k < RS.length; k++) {
          const rr = RS[k] || [];
          if (!nearD(rr[dc])) break;
          const d = Math.round((Util.serialToDate(rr[dc]) - ini) / 864e5);
          if (d >= 0 && d < dias) dia[d] = Math.max(0, +rr[c] || 0);
        }
        planX[mid].dia = dia;
      });
    }
    // ── MOVIMIENTOS: disponibilidad diaria ──
    const calendario = {};
    for (let i = 0; i < MV.length; i++) {
      const r = MV[i] || [];
      const cRef = r.findIndex(x => nN(x) === 'REFERENCIA');
      if (cRef < 1) continue;
      const mid = idOf(r[cRef - 1]);
      if (!mid || calendario[mid]) continue;
      let dc = -1;
      for (let k = cRef + 1; k < r.length; k++)
        if (isSer(r[k]) && isSer((MV[i + 1] || [])[k])) {
          dc = k;
          break;
        }
      if (dc < 0) continue;
      const cal = {};
      for (let k = i; k < Math.min(MV.length, i + 40); k++) {
        const rr = MV[k] || [];
        if (!isSer(rr[dc])) continue;
        const d = Math.round((Util.serialToDate(rr[dc]) - ini) / 864e5);
        if (d < 0 || d >= dias) continue;
        const av = Math.max(0, Math.round(+rr[dc + 1] || 0));
        const mot = typeof rr[dc + 3] === 'string' ? rr[dc + 3].trim() : '';
        if (av >= 1440) continue; // día completo: no hace falta guardarlo
        cal[d] = mot ? {paros: [{motivo: mot, min: 1440 - av}]} : {base: av}; // con motivo: paro de (1.440 − disponibles) min; sin motivo: turno reducido
      }
      calendario[mid] = cal;
    }
    // ── armar estado ──
    const maquinas = MQ.map((m, i) => {
      const pm = S.maquinas.find(x => x.id === m.id);
      return {
        id: m.id,
        nombre: m.nombre,
        color: pm ? pm.color : ['#2f6fd6', '#0d9488', '#7c3aed', '#ea580c', '#1855be'][i % 5],
        mismaRef: 0,
        cambioDef: pm ? pm.cambioDef : 0,
        zpNombre: m.zp,
        // regla de cambio por familia (FID) si MOVIMIENTOS trae los parámetros
        cambioFam: (cambioPar[m.id] || {}).fam ?? (cambioPar[''] || {}).fam ?? null,
        cambioRef: (cambioPar[m.id] || {}).ref ?? (cambioPar[''] || {}).ref ?? null
      };
    });
    const st = Estado.normalize({
      version: 1,
      tipo: LINE.tipo,
      nombre: (k => `Programa de ${LINE.nombre} ${MESES_C[+k.slice(5) - 1]} ${k.slice(0, 4)}`)(
        Estado.mesKeyOf({inicio: Util.toLocalISO(Motor.conHoraTurno(ini)), dias})
      ),
      inicio: Util.toLocalISO(Motor.conHoraTurno(ini)),
      arranque,
      dias,
      horaDia: 0,
      maquinas,
      catalogo: Object.values(cat),
      datosCols,
      matriz,
      calendario: Object.assign(Object.fromEntries(MQ.map(m => [m.id, {}])), calendario),
      ordenes: orders,
      variaciones: [],
      razones: S.razones,
      iop: S.iop,
      zp: {},
      zpCargas: [],
      zpMaqMap: Object.assign(
        {_v2: true},
        Object.fromEntries(MQ.flatMap(m => m.alias.concat([m.zp]).map(a => [Util.normName(a), m.id])))
      ),
      log: [],
      excelBase: {id: 'none', nombre: name},
      _cf: true,
      volMaq: Variaciones.parseVolMaq(MV, idOf)
    });
    for (const px of Object.values(planX)) {
      // los días del GANTT se alinean con el horizonte
      for (const v of Object.values(px.ord)) {
        v.c = v.c.slice(0, dias);
        while (v.c.length < dias) v.c.push(0);
      }
    }
    st.planX = planX;
    {
      const tp = Movimientos.parseTapa(MV, rowsOf(sh('Hoja1')), refS, ini);
      if (tp) st.tapa = tp;
    } // control de tapas (Wipes, desde diciembre)
    // ── producción real: hoja ZP11N del mismo libro ──
    if (Z.length) {
      const W = DatosSap.zpWideToLong(
        Z.map((r, i) =>
          i === 0 ? (r || []).map(v => (isSer(v) ? Util.fd(Util.serialToDate(v)).replace(/\//g, '.') : v)) : r || []
        )
      );
      if (W) {
        const mmap = st.zpMaqMap;
        const prevS = S;
        S = st;
        try {
          const res = DatosSap.zpAggregate(
            W.hdr,
            W.data,
            {orden: 'Orden', material: 'Material', maquina: 'Máquina', fecha: 'Fecha', cantidad: 'Cantidad'},
            'cj',
            false,
            mmap
          );
          if (!res.error)
            st.zpCargas.push({
              id: Util.uid('z'),
              archivo: 'Hoja ZP11N de ' + name,
              fecha: Util.fdt(new Date()),
              filas: res.valid,
              activa: true,
              heads: Object.fromEntries(W.info.map(x => [x.op, x.head])),
              est: Object.fromEntries(W.info.filter(x => x.estado).map(x => [x.op, x.estado])),
              agg: res.agg,
              rango: res.dateMin ? Util.fd(res.dateMin) + ' – ' + Util.fd(res.dateMax) : ''
            });
        } finally {
          S = prevS;
        }
        Estado.rebuildZP(st);
      }
    }
    for (const m of maquinas) {
      ImportarExcel.planSig(st, m.id, true);
      if (st.planX[m.id]) {
        st.planX[m.id].base = Util.clone(st.ordenes.filter(o => o.maq === m.id));
        st.planX[m.id].cal = Util.clone(st.calendario[m.id] || {});
      }
    }
    Object.defineProperty(st, '_sinGantt', {value: sinGantt, enumerable: false}); // solo para el aviso de importación
    return st;
  }

  /**
   * Vuelve a la secuencia y al plan del Excel de una máquina (deshace los cambios hechos en la app a esa
   * máquina).
   */
  static restorePX(mid) {
    const PX = S.planX && S.planX[mid];
    if (!PX || !PX.base) return Util.toast('No hay un plan del Excel guardado para esta máquina');
    const m = Motor.maqById(mid);
    Interfaz.modal({
      title: 'Restaurar plan del Excel · ' + Util.esc(m.nombre),
      ok: 'Restaurar',
      body: `Se vuelve a la secuencia, cantidades y disponibilidad del Excel importado para <b>${Util.esc(m.nombre)}</b> (${PX.base.length} órdenes). Se conservan las OP asignadas, la producción real digitada y las razones. Las OP agregadas desde la ZP11N quedan al final. Puede deshacer con Ctrl+Z.`,
      onOk: () =>
        Estado.mutate(
          () => {
            const cur = S.ordenes.filter(o => o.maq === mid),
              extra = cur.filter(o => o.fuente === 'zp' && !PX.base.some(b => b.id === o.id));
            const base = PX.base.map(b => {
              const c = S.ordenes.find(o => o.id === b.id);
              return Object.assign(Util.clone(b), c ? {op: c.op, real: c.real, razon: c.razon, nota: c.nota} : {});
            });
            const first = S.ordenes.findIndex(o => o.maq === mid);
            const pos = first < 0 ? S.ordenes.length : first;
            S.ordenes = S.ordenes.filter(o => o.maq !== mid && !base.some(b => b.id === o.id));
            S.ordenes.splice(Math.min(pos, S.ordenes.length), 0, ...base, ...extra);
            S.calendario[mid] = Util.clone(PX.cal || S.calendario[mid] || {});
          },
          'Plan del Excel restaurado',
          {log: {tipo: 'Secuencia', desc: `${m.nombre}: se restauró la secuencia y el plan del Excel`, maq: mid}}
        )
    });
  }

  /**
   * "Firma" de la secuencia de una máquina: inicio, días, órdenes (referencia, cajas, tipo, horas, cambio) y
   * calendario. Si la firma actual es distinta a la guardada al importar, el plan del Excel deja de aplicar y
   * la app recalcula.
   * @param set  si es true, guarda la firma actual como la del plan del Excel
   */
  static planSig(st, mid, set) {
    const sig = JSON.stringify([
      st.inicio,
      st.dias,
      st.ordenes
        .filter(o => o.maq === mid && o.fuente !== 'zp')
        .map(o => [o.id, o.ref, +o.cajas || 0, o.tipo, +o.horas || 0, o.cambio ?? '']),
      st.calendario[mid] || {}
    ]);
    if (set && st.planX && st.planX[mid]) st.planX[mid].sig = sig;
    return sig;
  }

  /**
   * Importa el programa de Tampones (.xlsm). Lee, en este orden:
   *   catálogo (hoja DATOS), fecha de inicio, bloques por máquina KOALA (secuencia, cajas y calendario
   *   disponible de las columnas S a V), OP y real del GANTT (con las fórmulas de Plain), matriz de cambios,
   *   variaciones y árbol de pérdidas; al final completa el catálogo con las referencias del programa.
   * @returns un mes listo para usar (ya normalizado)
   */
  static importWorkbook(wb, name) {
    const sh = n => {
      const k = wb.SheetNames.find(x => x.trim().toUpperCase() === n.toUpperCase());
      return k ? wb.Sheets[k] : null;
    };
    const val = (ws, r, c) => {
      const cell = ws[XLSX.utils.encode_cell({r, c})];
      return cell ? cell.v : null;
    };
    const rng = ws => XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
    const str = v => (v == null ? '' : String(v).trim());
    const mId = nm => {
      nm = str(nm).toUpperCase();
      const m = /KOALA\s*(\d+)/.exec(nm);
      return m ? 'K' + m[1] : nm;
    };
    const D = sh('DATOS'),
      MV = sh('MOVIMIENTOS'),
      G = sh('GANTT'),
      MX = sh('MATRIZ DE CAMBIOS'),
      V = sh('Variaciones'),
      A = sh('ARBOL DE PERDIDAS');
    if (!MV) throw new Error('no se encontró la hoja MOVIMIENTOS');
    // catálogo
    const catalogo = [];
    let datosColsT = [];
    if (D) {
      const R = rng(D);
      let hr = -1,
        hc = -1;
      for (let r = 0; r <= Math.min(R.e.r, 10) && hr < 0; r++)
        for (let c = 0; c <= R.e.c; c++)
          if (str(val(D, r, c)).toUpperCase() === 'REFERENCIA') {
            hr = r;
            hc = c;
            break;
          }
      const DXC =
        hr >= 0
          ? ImportarExcel.dxCols(Array.from({length: R.e.c + 1}, (_, c) => val(D, hr, c))).filter(c => c.i > hc + 5)
          : [];
      datosColsT = DXC.map(c => c.lbl);
      if (hr >= 0)
        for (let r = hr + 1; r <= R.e.r; r++) {
          const ref = str(val(D, r, hc));
          if (!ref || ref === '99999') continue;
          const me = Util.parseNum(val(D, r, hc + 3));
          const x = {};
          for (const {i, lbl} of DXC) {
            const v = ImportarExcel.dxVal(val(D, r, i));
            if (v != null) x[lbl] = v;
          }
          catalogo.push({
            ref,
            desc: str(val(D, r, hc + 1)),
            maq: mId(val(D, r, hc + 2)),
            me: isNaN(me) ? 0 : me,
            velNom: Util.parseNum(val(D, r, hc + 4)) || 0,
            conteo: Util.parseNum(val(D, r, hc + 5)) || 1,
            familia: '',
            x
          });
        }
    }
    // inicio
    let inicio = null;
    const RM = rng(MV);
    for (let r = 0; r <= RM.e.r && !inicio; r++)
      if (/INICIO SEMANA 1/i.test(str(val(MV, r, 1)))) {
        const v = val(MV, r, 2);
        if (typeof v === 'number') inicio = Util.serialToDate(v);
      }
    // bloques
    const maquinas = [],
      ordenes = [],
      calendario = {};
    let dias = 32;
    for (let r = 0; r <= RM.e.r; r++) {
      const e = str(val(MV, r, 4)),
        f = str(val(MV, r, 5)).toUpperCase();
      if (f !== 'REFERENCIA' || !e) continue;
      const id = e.toUpperCase();
      const blk = [];
      let rr = r + 1;
      for (; rr <= RM.e.r && str(val(MV, rr, 4)).toUpperCase() !== 'TOTAL'; rr++) {
        const ref = str(val(MV, rr, 5));
        if (ref) blk.push({ref, cajas: Util.parseNum(val(MV, rr, 6)) || 0});
      }
      // calendario columnas S..V a partir de la fila del encabezado
      const cal = {};
      const base0 = inicio || new Date();
      for (let k = r; k <= rr; k++) {
        const dv = val(MV, k, 18);
        if (typeof dv !== 'number') continue;
        const dd = Util.serialToDate(dv);
        const idx = Math.round(
          (new Date(dd.getFullYear(), dd.getMonth(), dd.getDate()) -
            new Date(base0.getFullYear(), base0.getMonth(), base0.getDate())) /
            864e5
        );
        if (idx < 0 || idx >= 62) continue;
        const av = Util.parseNum(val(MV, k, 19)),
          mot = str(val(MV, k, 20)),
          mn = Util.parseNum(val(MV, k, 21)) || 0;
        if (isNaN(av)) continue;
        const ent = {};
        const base = av + mn;
        if (Math.abs(base - 1440) > 0.01) ent.base = Math.max(0, Math.round(base));
        if (mot || mn) ent.paros = [{motivo: mot || 'Paro', min: mn}];
        if (Object.keys(ent).length) cal[idx] = ent;
        dias = Math.max(dias, idx + 1);
      }
      if (!blk.length && !S.maquinas.some(m => m.id === id)) continue;
      const pm = S.maquinas.find(m => m.id === id);
      maquinas.push({
        id,
        nombre: pm ? pm.nombre : 'KOALA ' + id.replace(/^K/, ''),
        color: pm ? pm.color : ['#2a78d6', '#1baf7a', '#6250d6', '#eb6834'][maquinas.length % 4],
        mismaRef: pm ? pm.mismaRef : 0,
        cambioDef: pm ? pm.cambioDef : 480
      });
      calendario[id] = cal;
      for (const b of blk)
        ordenes.push({
          id: Util.uid(),
          maq: id,
          op: '',
          ref: b.ref,
          cajas: Math.round(b.cajas * 1000) / 1000,
          tipo: b.ref === '99999' ? 'paro' : 'normal',
          horas: b.ref === '99999' ? 8 : undefined,
          nota: '',
          razon: '',
          real: {}
        });
    }
    // máquinas declaradas en linea.js ("machines") que el Excel todavía no tiene: entran sin órdenes y la
    // descarga construye sus bloques en el Excel (excel/crear-maquina.js)
    for (const q of LINE.machines || []) {
      if (!q || !q.id || maquinas.some(m => m.id === String(q.id).toUpperCase())) continue;
      const id = String(q.id).toUpperCase();
      const pm = S.maquinas.find(m => m.id === id);
      maquinas.push({
        id,
        nombre: q.nombre || (pm ? pm.nombre : id),
        color:
          q.color || (pm ? pm.color : ['#2a78d6', '#1baf7a', '#6250d6', '#eb6834', '#477ad1'][maquinas.length % 5]),
        mismaRef: pm ? pm.mismaRef : 0,
        cambioDef: pm ? pm.cambioDef : 480
      });
      calendario[id] = {};
    }

    // OP y real desde GANTT
    if (G) {
      const RG = rng(G);
      for (let r = 0; r <= RG.e.r; r++) {
        const id = mId(val(G, r, 1));
        if (!/^K\d+$/.test(id) || str(val(G, r + 1, 1)).toUpperCase() !== 'OP') continue;
        const list = ordenes.filter(o => o.maq === id);
        if (!list.length || list._done) continue;
        let dayCol = 20;
        for (let c = 0; c <= RG.e.c; c++)
          if (typeof val(G, r + 1, c) === 'number' && val(G, r + 1, c) > 40000) {
            dayCol = c;
            break;
          }
        list.forEach((o, k) => {
          const row = r + 2 + 2 * k;
          const op = val(G, row, 2);
          if (op != null && op !== '' && String(op) !== '0') o.op = String(op).replace(/\.0+$/, '');
          const rz = str(val(G, row, 19));
          if (rz) o.razon = rz;
          for (let d = 0; d < dias; d++) {
            const v = val(G, row + 1, dayCol + d);
            if (typeof v === 'number' && v > 0) {
              o.realX = o.realX || {};
              o.realX[d] = Math.round(v * 1000) / 1000;
            }
          }
        });
        list._done = true;
      }
    }
    // matriz
    const matriz = {};
    if (MX) {
      const RX = rng(MX);
      for (let r = 0; r <= RX.e.r; r++) {
        const id = mId(val(MX, r, 0));
        if (!/^K\d+$/.test(id)) continue;
        const refs = [];
        for (let c = 1; c <= RX.e.c; c++) {
          const v = str(val(MX, r, c));
          if (!v) break;
          refs.push(v);
        }
        matriz[id] = matriz[id] || {};
        for (let i = 0; i < refs.length; i++) {
          const fr = str(val(MX, r + 1 + i, 0));
          if (!fr) break;
          for (let j = 0; j < refs.length; j++) {
            const v = val(MX, r + 1 + i, 1 + j);
            if (typeof v === 'number' && fr !== refs[j]) matriz[id][fr + '>' + refs[j]] = Math.round(v * 1440);
          }
        }
      }
    }
    // variaciones
    const variaciones = [];
    if (V) {
      const RV = rng(V);
      // columnas de comentarios (si la hoja las tiene)
      const cCom = k => {
        for (let c = 0; c <= RV.e.c; c++)
          if (
            Util.normName(str(val(V, 0, c)))
              .replace(/[^A-Z]/g, '')
              .startsWith(k)
          )
            return c;
        return -1;
      };
      const cPlanta = cCom('COMENTARIOSPLANTA'),
        cPlanner = cCom('COMENTARIOSPLANNER');
      for (let r = 1; r <= RV.e.r; r++) {
        const ref = str(val(V, r, 3));
        if (!ref) continue;
        const fv = val(V, r, 1);
        variaciones.push({
          id: Util.uid('v'),
          fecha: typeof fv === 'number' ? Util.dkey(Util.serialToDate(fv)) : '',
          maq: mId(val(V, r, 2)),
          ref,
          desc: str(val(V, r, 4)),
          ini: Util.parseNum(val(V, r, 5)) || 0,
          sol: Util.parseNum(val(V, r, 6)) || 0,
          real: val(V, r, 7) ?? '',
          mesSol: str(val(V, r, 9)),
          mesImp: str(val(V, r, 10)),
          solicita: str(val(V, r, 11)),
          causa: str(val(V, r, 12)),
          aceptada: /x|si|sí/i.test(str(val(V, r, 13))) ? 'Sí' : '',
          comPlanta: cPlanta >= 0 ? str(val(V, r, cPlanta)) : '',
          comPlanner: cPlanner >= 0 ? str(val(V, r, cPlanner)) : ''
        });
      }
    }
    // árbol
    const razones = [];
    if (A) {
      const RA = rng(A);
      let cur = null;
      for (let r = 1; r <= RA.e.r; r++) {
        const a = str(val(A, r, 0)),
          b = str(val(A, r, 1)),
          c = str(val(A, r, 2));
        if (a) {
          cur = {expl: a, area: b, motivos: []};
          razones.push(cur);
        }
        if (c && cur) cur.motivos.push(c);
      }
    }
    // completar catálogo con refs del programa
    for (const o of ordenes)
      if (o.tipo !== 'paro' && !catalogo.some(c => c.ref === o.ref)) {
        const pc = S.catalogo.find(c => c.ref === o.ref);
        catalogo.push(
          pc
            ? Util.clone(pc)
            : {ref: o.ref, desc: 'REFERENCIA ' + o.ref, maq: o.maq, me: 0.6, velNom: 120, conteo: 1300, familia: ''}
        );
      }
    for (const pc of S.catalogo)
      if (!catalogo.some(c => c.ref === pc.ref && c.maq === pc.maq)) catalogo.push(Util.clone(pc));
    const ini = inicio || Motor.startDate();
    return {
      version: 1,
      tipo: LINE.tipo,
      nombre: (k => 'Programa de ' + LINE.nombre + ' ' + MESES_C[+k.slice(5) - 1] + ' ' + k.slice(0, 4))(
        Estado.mesKeyOf({inicio: Util.toLocalISO(Motor.conHoraTurno(ini)), dias})
      ),
      inicio: Util.toLocalISO(Motor.conHoraTurno(ini)),
      dias,
      maquinas,
      catalogo,
      datosCols: datosColsT,
      matriz: Object.assign(Object.fromEntries(maquinas.map(m => [m.id, S.matriz[m.id] || {}])), matriz),
      calendario,
      ordenes,
      variaciones,
      razones,
      zp: {},
      zpMeta: null,
      volMaq: Variaciones.parseVolMaq(
        XLSX.utils.sheet_to_json(MV, {header: 1, raw: true, defval: null, blankrows: true}),
        nm => {
          const k = Util.normName(nm),
            m = /^K\s*(\d)$/i.exec(nm.trim());
          if (m) return 'K' + m[1];
          const x = S.maquinas.find(x => Util.normName(x.id) === k || Util.normName(x.nombre) === k);
          return x ? x.id : null;
        }
      )
    };
  }
}

/* ── Actualizar: vuelve a leer el Excel base del mes con esta versión de la app, sin perder lo trabajado en la app ── */
const ACT_KEEP = [
  'razones',
  'iop',
  'plantilla',
  'zpMap',
  'saCfg',
  'saCierres',
  'saDia',
  'fuenteFechas',
  'cvpNeto',
  '_brutoMig',
  'tapa',
  'variaciones'
];

/* ── DATOS: todas las columnas particulares de cada programa (FID, mordaza, doblez, fuelle, troquel, telas, lote mínimo…) ── */
const DX_SKIP = new Set([
  'REFERENCIA',
  'DESCRIPCION',
  'MAQUINA',
  '%ME',
  'VELOCIDAD',
  'VELOCIDAD NOMINAL',
  'CONTEO POR CAJA',
  'EMBALAJE',
  'CONCATENAR',
  'MAQ',
  'CNJ',
  'VEL. NOM',
  'VEL. REAL',
  'VEL NOM',
  'VEL REAL'
]);

/**
 * Columnas de DATOS que, si cambian de una orden a la siguiente, implican un cambio de formato en la máquina.
 * atributos que, si cambian entre dos órdenes seguidas de la misma máquina, implican alistamiento
 */
const DX_CAMBIO =
  /^(FID|MORDAZA|DOBLEZ|FUELLE|TROQUEL|EUROHOLE|TIPO PLATOS|GRUPO DE TELA|CODIGO TELA|EMPACADORAS|COLORES)$/;
