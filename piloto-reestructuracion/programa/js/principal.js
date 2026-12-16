/**
 * @modulo principal.js
 *
 * Arranque: carga el espacio de trabajo guardado (o el SEED), migra versiones anteriores y dibuja la
 * aplicación.
 * Usa:    configuracion-linea.js, interfaz/render.js, nucleo/estado.js, nucleo/utilidades.js
 */
'use strict';

/**
 * ARRANQUE DE LA APLICACIÓN (se ejecuta una vez al abrir el archivo)
 *   1. Carga el espacio de trabajo guardado en el navegador (IndexedDB; si no, localStorage).
 *   2. Si no hay nada guardado, arranca con el programa inicial que trae el archivo (SEED).
 *   3. Normaliza todos los meses y aplica migraciones de versiones anteriores.
 *   4. Completa el mes del SEED con datos que traiga el archivo (velocidades, BD, SR/FC, plan del Excel).
 *   5. Dibuja la pantalla y guarda.
 */
(async function init() {
  let ws = null;
  try {
    const raw = await IDB.get('ws');
    if (raw) ws = JSON.parse(raw);
  } catch (e) {}
  if (!ws) {
    try {
      const raw = localStorage.getItem(LS_KEY + '.ws');
      if (raw) ws = JSON.parse(raw);
    } catch (e) {}
  }
  if (!ws) {
    // migración desde la versión anterior (un solo mes)
    let st = null;
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) st = JSON.parse(raw);
    } catch (e) {}
    const n = Estado.normalize(st && st.maquinas ? st : Util.clone(SEED));
    ws = {version: 2, activo: n.mes, meses: {[n.mes]: n}};
  }
  WS = ws;
  for (const k of Object.keys(WS.meses)) WS.meses[k] = Estado.normalize(WS.meses[k]);
  // versión anterior de Absorbentes/Wipes (programa estimado desde la ZP11N): se reemplaza por el programa del Excel
  if (SEED && SEED.ordenes && LINE.tipo === 'TAMPONES') {
    const k = Estado.mesKeyOf(SEED),
      cur = WS.meses[k];
    if (cur && !cur._realXmig) {
      const so = {};
      for (const o of SEED.ordenes) so[o.id] = o;
      for (const o of cur.ordenes) {
        const s0 = so[o.id] || SEED.ordenes.find(x => x.op && x.op === o.op && x.ref === o.ref);
        const sr = s0 && (s0.real || s0.realX);
        if (!sr || !o.real) continue;
        for (const d of Object.keys(o.real))
          if (sr[d] != null && Math.abs((+sr[d] || 0) - (+o.real[d] || 0)) < 1e-6) {
            o.realX = o.realX || {};
            o.realX[d] = o.real[d];
            delete o.real[d];
          }
      }
      cur._realXmig = true;
    }
  }
  for (const st of Object.values(WS.meses))
    if (!st._brutoMig) {
      st.cvpNeto = false;
      st._brutoMig = true;
    }
  // velocidades (primera fila de DATOS, como BUSCARV) y duración de paros tomadas de MOVIMIENTOS, igual que la hoja SECUENCIA
  if (SEED && SEED.catalogo && LINE.tipo !== 'TAMPONES') {
    const cur = WS.meses[Estado.mesKeyOf(SEED)];
    if (cur && !cur._secMig) {
      const sc = {};
      for (const c of SEED.catalogo) sc[c.maq + '|' + c.ref] = c;
      for (const c of cur.catalogo || []) {
        const n = sc[c.maq + '|' + c.ref];
        if (n) {
          c.velNom = n.velNom;
          c.me = n.me;
          c.conteo = n.conteo;
        }
      }
      for (const m of cur.maquinas) {
        const sp = SEED.ordenes.filter(o => o.maq === m.id && o.tipo === 'paro'),
          cp = cur.ordenes.filter(o => o.maq === m.id && o.tipo === 'paro');
        cp.forEach((o, i) => {
          const n = sp.find(x => x.id === o.id) || sp[i];
          if (n && n.horas != null) o.horas = n.horas;
        });
      }
      cur._secMig = true;
    }
  }
  if (SEED && SEED.bd && SEED.bd.rows && SEED.bd.rows.length) {
    const cur = WS.meses[Estado.mesKeyOf(SEED)];
    if (cur && !cur.bd) cur.bd = Util.clone(SEED.bd);
  }
  if (SEED && SEED.volMaq) {
    const cur = WS.meses[Estado.mesKeyOf(SEED)];
    if (cur && (!cur.volMaq || !Object.keys(cur.volMaq).length)) cur.volMaq = Util.clone(SEED.volMaq);
  }
  if (LINE.tipo !== 'TAMPONES' && SEED && SEED.planX) {
    const k = Estado.mesKeyOf(SEED),
      cur = WS.meses[k];
    if (cur && cur.planX)
      for (const [mid, px] of Object.entries(SEED.planX)) {
        if (cur.planX[mid] && !cur.planX[mid].base && px.base) {
          cur.planX[mid].base = Util.clone(px.base);
          cur.planX[mid].cal = Util.clone(px.cal || {});
        }
      }
    if (cur && !cur.planX) {
      const n = Estado.normalize(Util.clone(SEED));
      n.log = (cur.log || []).concat([
        {
          t: new Date().toISOString(),
          tipo: 'Programa',
          desc: 'Programa reemplazado por el del Excel (secuencia, plan diario, velocidades y ZP11N)',
          maq: ''
        }
      ]);
      WS.meses[k] = n;
    }
  }
  S = WS.meses[WS.activo] || WS.meses[Object.keys(WS.meses).sort().pop()];
  WS.activo = S.mes;
  Render.render();
  Estado.setDirty(false);
  Estado.persist();
})();
