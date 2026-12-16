/**
 * @modulo vistas/ruedas-y-ciclos.js
 *
 * Ruedas y ciclos (Absorbentes) / Ciclos (Wipes, Tampones): base por SKU, reglas de rueda por máquina,
 * máquinas balanceables y estado de la OP en SAP (CTEC).
 *
 * Define: RC_NOM, rcHasRueda, rcRows, rcKey, rcOf, rcTouch, rcRuedas, BAL_DEF, balNames, balOn, RC_TIPOS,
 *         rcReglas, rcPermite, opEstado, isCTEC, ordEstadoTxt, rcImport, rcDownload, renderRC
 * Usa:    configuracion-linea.js, excel/xml-plantilla.js, interfaz/modal.js, interfaz/render.js,
 *         nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. BASE DE RUEDAS Y CICLOS POR SKU
 *    Vive en el espacio de trabajo (WS.rc), no en un mes. Por referencia guarda tipo de producto,
 *    descripción, frecuencia, CICLO y RUEDA. Se busca por la referencia sin sufijo: 202325.1 (variante de
 *    INCO 2) → 202325.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Nombre del apartado: "Ruedas y ciclos" en Absorbentes, "Ciclos" en Wipes y Tampones. */
const RC_NOM = () => (LINE.tipo === 'ABSORBENTES' ? 'Ruedas y ciclos' : 'Ciclos');

/** ¿Se usan ruedas? (siempre en Absorbentes, o si alguna referencia de la base tiene rueda) */
const rcHasRueda = () => LINE.tipo === 'ABSORBENTES' || rcRows().some(r => r.rueda);

/** Filas de la base de ruedas y ciclos (la crea si no existe). */
const rcRows = () => (WS.rc = WS.rc || {rows: []}).rows;

/**
 * Referencia normalizada para buscar en la base: sin sufijo ".n" ni ceros a la izquierda. Ej.: "202325.1" →
 * "202325".
 */
const rcKey = ref =>
  String(ref ?? '')
    .trim()
    .replace(/\.\d+$/, '')
    .replace(/^0+(?=\d)/, ''); // 202325.1 (INCO 2) → 202325

/**
 * Datos de ruedas y ciclos de una referencia. Usa un índice en memoria que se reconstruye solo si la base
 * cambió.
 */
function rcOf(ref) {
  const k = rcKey(ref);
  if (!k) return null;
  if (!rcOf._m || rcOf._v !== WS.rc) {
    rcOf._m = {};
    rcOf._v = WS.rc;
  }
  const M = rcOf._m;
  if (M._n !== rcRows().length || M._t !== WS.rc.at) {
    for (const x in M) delete M[x];
    for (const r of rcRows()) M[rcKey(r.ref)] = r;
    M._n = rcRows().length;
    M._t = WS.rc.at;
  }
  return M[k] || null;
}

/** Marca la base como modificada (fecha), la guarda y avisa que hay cambios sin guardar en archivo. */
const rcTouch = () => {
  WS.rc.at = new Date().toISOString();
  persist();
  setDirty(true);
};

/** Lista de ruedas distintas de la base, en orden natural (R2 antes que R10). */
const rcRuedas = () =>
  [
    ...new Set(
      rcRows()
        .map(r => r.rueda)
        .filter(Boolean)
    )
  ].sort((a, b) => a.localeCompare(b, 'es', {numeric: true}));

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 2. MÁQUINAS BALANCEABLES Y REGLAS DE RUEDA
 *    Por defecto se balancean INCO 1 ⇄ INCO 2 (Absorbentes) y FLATPACK 3 ⇄ FLATPACK 4 (Wipes).
 *    Cada máquina puede tener reglas que limitan qué ruedas se pueden mover:
 *       "Solo aumentos de X"       → a la máquina solo se le puede SUMAR volumen de la rueda X
 *       "Solo disminuciones de X"  → solo se le puede RESTAR volumen de la rueda X
 *       "Solo balancear con X"     → sumar o restar solo de la rueda X
 *       "Nota"                     → texto informativo
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Máquinas balanceables por defecto según la línea.
 * máquinas que se pueden balancear entre sí (por nombre, para que sirva todos los meses)
 */
const BAL_DEF = {ABSORBENTES: ['INCO 1', 'INCO 2'], WIPES: ['FLATPACK 3', 'FLATPACK 4'], TAMPONES: []};

/** Nombres de las máquinas balanceables (guardados en el espacio de trabajo). */
const balNames = () => (WS.balMaqs = WS.balMaqs || (BAL_DEF[LINE.tipo] || []).slice());

/** ¿La máquina es balanceable? */
const balOn = m => balNames().some(n => normName(n) === normName(m.nombre));

/**
 * Tipos de regla de rueda y su texto.
 * reglas de rueda por máquina: {rueda, tipo: aumento | disminucion | balanceo | nota, nota}
 */
const RC_TIPOS = {
  aumento: 'Solo aumentos de',
  disminucion: 'Solo disminuciones de',
  balanceo: 'Solo balancear con',
  nota: 'Nota'
};

/** Reglas de rueda de una máquina (por su nombre normalizado). */
const rcReglas = m => {
  const R = (WS.rcReglas = WS.rcReglas || {});
  return (R[normName(m.nombre)] = R[normName(m.nombre)] || []);
};

/**
 * ¿La máquina admite mover delta cajas de esa referencia? Revisa las reglas que aplican al sentido del cambio
 * (aumento o disminución) y las de "solo balancear con". Si la rueda de la referencia no es la de ninguna
 * regla aplicable, devuelve el texto de la regla violada.
 * @returns "" si se permite; si no, el motivo
 */
function rcPermite(m, ref, delta) {
  if (!delta) return '';
  const R = rcReglas(m).filter(x => x.rueda && x.tipo !== 'nota');
  if (!R.length) return '';
  const rd = (rcOf(ref) || {}).rueda || '';
  const eq = x => normName(x.rueda) === normName(rd);
  const sig = delta > 0 ? 'aumento' : 'disminucion'; // sentido del cambio
  const rel = R.filter(x => x.tipo === sig || x.tipo === 'balanceo'); // reglas que aplican a este cambio
  if (!rel.length) return '';
  return rel.some(eq)
    ? ''
    : `${m.nombre}: ${rel.map(x => `${RC_TIPOS[x.tipo].toLowerCase()} ${x.rueda}`).join(' / ')}${rd ? ` (esta referencia es ${rd})` : ' (esta referencia no tiene rueda)'}`;
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 3. ESTADO DE LA OP EN SAP
 *    El estado sale de la ZP11N (columna de estado del sistema): CTEC = cierre técnico, la OP ya no se puede
 *    tocar.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Estado de la OP en SAP según la ZP11N más reciente que lo traiga: primero la columna de estado; si no, se
 * busca en el encabezado de la OP un código como CTEC, ABIE, LIB., NOTP, NOTI, ENTP, ENTR, CERR, PREC o PTBO.
 */
function opEstado(op) {
  const k = opKey(op);
  if (!k) return '';
  for (const cg of (S.zpCargas || []).slice().reverse()) {
    if (cg.activa === false) continue;
    if (cg.est && cg.est[k]) return String(cg.est[k]).toUpperCase();
    const h = cg.heads && cg.heads[k];
    if (h) {
      const v = h.find(
        x => typeof x === 'string' && /^(CTEC|ABIE|LIB\.?|NOTP|NOTI|ENTP|ENTR|CERR|PREC|PTBO)\b/i.test(x.trim())
      );
      if (v) return v.trim().toUpperCase();
    }
  }
  return '';
}

/** ¿La OP de la orden está en cierre técnico (CTEC)? */
const isCTEC = o => /^CTEC/.test(opEstado(o.op));

/**
 * Estado de la orden para mostrar: cierre técnico, terminada (producido ≥ programado), en producción o por
 * producir, con el estado de SAP.
 * @returns [texto, color]
 */
function ordEstadoTxt(o) {
  const r = C.ord[o.id] || {};
  const e = opEstado(o.op);
  if (/^CTEC/.test(e)) return ['Cierre técnico (CTEC)', 'bad'];
  if ((r.prodC || 0) >= (+o.cajas || 0) - 0.01 && (+o.cajas || 0) > 0 && r.prodC > 0)
    return ['Terminada' + (e ? ' · ' + e : ''), 'good'];
  if (r.prodC > 0) return ['En producción' + (e ? ' · ' + e : ''), 'info'];
  return ['Por producir' + (e ? ' · ' + e : ''), ''];
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 4. IMPORTAR, DESCARGAR Y PANTALLA
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Importa la base de ruedas y ciclos desde un Excel: busca en cada hoja (primeras 30 filas) un encabezado con
 * Código/Material/Referencia/SKU y Ciclo, y lee tipo, descripción, frecuencia, ciclo y rueda. Agrega las
 * referencias nuevas y actualiza las existentes.
 */
async function rcImport(file) {
  let mats;
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, {type: 'array'});
    mats = wb.SheetNames.map(sn => XLSX.utils.sheet_to_json(wb.Sheets[sn], {header: 1, raw: true, defval: null}));
  } catch (e) {
    return toast('No se pudo leer el archivo: ' + e.message, 5000);
  }
  let out = null;
  for (const rows of mats) {
    let hi = -1,
      H = null;
    for (let i = 0; i < Math.min(30, rows.length); i++) {
      const h = (rows[i] || []).map(v => normName(v == null ? '' : String(v)));
      if (h.some(x => /^(CODIGO|MATERIAL|REFERENCIA|SKU)$/.test(x)) && h.some(x => /^CICLO/.test(x))) {
        hi = i;
        H = h;
        break;
      }
    }
    if (hi < 0) continue;
    const c = re => H.findIndex(x => re.test(x));
    const iR = c(/^(CODIGO|MATERIAL|REFERENCIA|SKU)$/),
      iT = c(/^TIPO/),
      iD = c(/^DESCRIP/),
      iF = c(/^FREC/),
      iC = c(/^CICLO/),
      iW = c(/^RUEDA/);
    out = rows
      .slice(hi + 1)
      .filter(r => r && r[iR] != null && String(r[iR]).trim())
      .map(r => ({
        ref: rcKey(r[iR]),
        tipo: iT >= 0 ? String(r[iT] ?? '').trim() : '',
        desc: iD >= 0 ? String(r[iD] ?? '').trim() : '',
        frec: iF >= 0 ? String(r[iF] ?? '').trim() : '',
        ciclo: iC >= 0 ? String(r[iC] ?? '').trim() : '',
        rueda: iW >= 0 ? String(r[iW] ?? '').trim() : ''
      }));
    break;
  }
  if (!out || !out.length) return toast('No se encontraron las columnas Código y Ciclo en el archivo.', 6000);
  const old = rcRows().length,
    ya = new Set(rcRows().map(r => rcKey(r.ref))),
    nuevos = out.filter(r => !ya.has(r.ref)).length;
  modal({
    title: `Importar ${RC_NOM().toLowerCase()}`,
    ok: 'Importar',
    body: `<p><b>${esc(file.name)}</b>: ${out.length} SKU · ${[...new Set(out.map(r => r.rueda).filter(Boolean))].length} ruedas · ${[...new Set(out.map(r => r.ciclo).filter(Boolean))].length} ciclos.</p>
    ${old ? `<div class="fld"><label>Cómo combinar con los ${old} SKU que ya hay</label><select class="inp" id="rcModo"><option value="merge">Actualizar los que vengan y agregar ${nuevos} nuevos (recomendado)</option><option value="replace">Reemplazar toda la base</option></select></div>` : ''}`,
    onOk: ov => {
      const modo = old ? $('#rcModo', ov).value : 'replace';
      if (modo === 'replace') WS.rc.rows = out;
      else {
        const M = Object.fromEntries(rcRows().map(r => [rcKey(r.ref), r]));
        for (const r of out) M[r.ref] = Object.assign(M[r.ref] || {}, r);
        WS.rc.rows = Object.values(M);
      }
      WS.rc.archivo = file.name;
      rcTouch();
      addLog(
        'Ciclos',
        `${RC_NOM()} importado: ${file.name} · ${out.length} SKU (${modo === 'replace' ? 'reemplaza' : 'actualiza'})`
      );
      render();
      toast(`${RC_NOM()}: ${rcRows().length} SKU`);
    }
  });
}

/** Descarga la base de ruedas y ciclos en Excel. */
function rcDownload() {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      rcRows().map(r => ({
        'Tipo producto': r.tipo,
        Código: numOrStr(r.ref),
        Descripción: r.desc,
        Frec: r.frec,
        Ciclo: r.ciclo,
        ...(rcHasRueda() ? {Rueda: r.rueda} : {})
      }))
    ),
    RC_NOM().slice(0, 30)
  );
  const reg = [];
  for (const m of S.maquinas)
    for (const x of rcReglas(m))
      reg.push({
        Máquina: m.nombre,
        Regla: RC_TIPOS[x.tipo],
        Rueda: x.rueda,
        Nota: x.nota,
        'Se balancea': balOn(m) ? 'Sí' : 'No'
      });
  if (reg.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(reg), 'Reglas por máquina');
  XLSX.writeFile(wb, `${RC_NOM().replace(/ /g, '_')}_${LINE.nombre}.xlsx`);
}

/**
 * Ventana Ruedas y ciclos: base por SKU con filtros (texto, rueda, solo en el programa), máquinas
 * balanceables y reglas de rueda por máquina.
 */
function renderRC(main) {
  const F = (UI.rcF = UI.rcF || {q: '', rueda: '', prog: false});
  const enProg = {};
  for (const o of S.ordenes)
    if (o.tipo !== 'paro') {
      const k = rcKey(o.ref);
      (enProg[k] = enProg[k] || new Set()).add(o.maq);
    }
  const rows = rcRows(),
    hasR = rcHasRueda();
  const L = rows
    .map((r, i) => ({r, i}))
    .filter(
      ({r}) =>
        (!F.rueda || r.rueda === F.rueda) &&
        (!F.prog || enProg[rcKey(r.ref)]) &&
        (!F.q ||
          (r.ref + ' ' + r.desc + ' ' + r.ciclo + ' ' + r.rueda + ' ' + r.tipo)
            .toLowerCase()
            .includes(F.q.toLowerCase()))
    );
  const sinRC = [...new Set(S.ordenes.filter(o => o.tipo !== 'paro' && !rcOf(o.ref)).map(o => rcKey(o.ref)))];
  main.innerHTML = `<div class="page-title"><h2>${RC_NOM()}</h2><span class="sub">Base de ${hasR ? 'ruedas y ciclos' : 'ciclos'} por SKU (se ve en Movimientos) y reglas de cada máquina para las variaciones y balanceos · se guarda para todos los meses</span></div>
  <section class="card"><div class="card-h"><h3>Máquinas</h3><span class="muted">Marque las que se pueden balancear entre sí y deje las reglas de la Programmer (p. ej. “solo aumentos de Ultra S”). Las variaciones las respetan.</span></div>
    <div class="rc-maqs">${S.maquinas
      .map(m => {
        const R = rcReglas(m);
        return `<div class="rc-maq"><div class="rc-mh"><span class="mdot" style="background:${m.color}"></span><b>${esc(m.nombre)}</b><label class="muted" style="margin-left:auto;display:flex;gap:5px;align-items:center"><input type="checkbox" data-balm="${esc(m.nombre)}" ${balOn(m) ? 'checked' : ''}> se balancea</label></div>
        ${R.map(
          (
            x,
            j
          ) => `<div class="rc-rule"><select class="inp sm" data-rcr="${esc(m.nombre)}|${j}" data-k="tipo">${Object.entries(
            RC_TIPOS
          )
            .map(([k, l]) => `<option value="${k}" ${x.tipo === k ? 'selected' : ''}>${l}</option>`)
            .join('')}</select>
          ${x.tipo === 'nota' ? '' : `<input class="inp sm" list="rcRuedaList" data-rcr="${esc(m.nombre)}|${j}" data-k="rueda" value="${esc(x.rueda || '')}" placeholder="${hasR ? 'Rueda (p. ej. Ultra S)' : 'Ciclo'}" style="width:130px">`}
          <input class="inp sm" data-rcr="${esc(m.nombre)}|${j}" data-k="nota" value="${esc(x.nota || '')}" placeholder="Nota (opcional)" style="flex:1;min-width:120px"><button class="iconbtn del" data-act="rcRDel" data-m="${esc(m.nombre)}" data-j="${j}" title="Quitar">✕</button></div>`
        ).join('')}
        <button class="btn sm" data-act="rcRAdd" data-m="${esc(m.nombre)}">＋ Regla</button></div>`;
      })
      .join('')}</div>
    <datalist id="rcRuedaList">${(hasR ? rcRuedas() : [...new Set(rows.map(r => r.ciclo).filter(Boolean))]).map(x => `<option value="${esc(x)}">`).join('')}</datalist></section>
  <section class="card"><div class="card-h"><h3>SKU · ${rows.length}</h3><span class="muted">${WS.rc.archivo ? 'Base: ' + esc(WS.rc.archivo) + ' · ' : ''}editable: los cambios se ven de una en Movimientos</span><div style="flex:1"></div>
      <button class="btn sm" data-act="rcImp">📥 Importar Excel</button><button class="btn sm" data-act="rcAdd">＋ SKU</button>${rows.length ? '<button class="btn sm" data-act="rcXlsx">⤓ Descargar</button>' : ''}</div>
    ${sinRC.length && rows.length ? `<div class="note warn" style="margin:0 14px 10px">${sinRC.length} referencia${sinRC.length > 1 ? 's' : ''} del programa no ${sinRC.length > 1 ? 'están' : 'está'} en la base: ${sinRC.slice(0, 12).map(esc).join(', ')}${sinRC.length > 12 ? '…' : ''}. <button class="btn sm" data-act="rcAddFalt">Agregarlas</button></div>` : ''}
    <div class="card-b" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;padding-top:0">
      <div class="fld" style="flex:1;min-width:220px"><label>Buscar</label><input class="inp sm" data-rcf="q" value="${esc(F.q)}" placeholder="Código, descripción, ciclo${hasR ? ', rueda' : ''}…"></div>
      ${
        hasR
          ? `<div class="fld"><label>Rueda</label><select class="inp sm" data-rcf="rueda" style="width:auto"><option value="">Todas</option>${rcRuedas()
              .map(x => `<option ${F.rueda === x ? 'selected' : ''}>${esc(x)}</option>`)
              .join('')}</select></div>`
          : ''
      }
      <label class="muted" style="display:flex;gap:6px;align-items:center;padding-bottom:6px"><input type="checkbox" data-rcf="prog" ${F.prog ? 'checked' : ''}> solo las del programa</label><span class="muted" style="padding-bottom:6px">${L.length} SKU</span></div>
    ${
      rows.length
        ? `<div class="tscroll" style="max-height:560px"><table class="t rc-t"><thead><tr><th class="l">Tipo</th><th class="l">Código</th><th class="l">Descripción</th><th class="l">Frecuencia</th><th class="l">Ciclo</th>${hasR ? '<th class="l">Rueda</th>' : ''}<th class="l">En el programa</th><th></th></tr></thead><tbody>
      ${L.slice(0, 600)
        .map(
          ({
            r,
            i
          }) => `<tr><td class="l"><input class="inp sm" data-rce="${i}" data-k="tipo" value="${esc(r.tipo || '')}" style="width:95px"></td><td class="l"><input class="inp sm" data-rce="${i}" data-k="ref" value="${esc(r.ref)}" style="width:80px"></td>
        <td class="l"><input class="inp sm" data-rce="${i}" data-k="desc" value="${esc(r.desc || '')}" style="width:300px"></td><td class="l"><input class="inp sm" data-rce="${i}" data-k="frec" value="${esc(r.frec || '')}" style="width:100px"></td>
        <td class="l"><input class="inp sm" data-rce="${i}" data-k="ciclo" value="${esc(r.ciclo || '')}" style="width:90px"></td>${hasR ? `<td class="l"><input class="inp sm" list="rcRuedaList" data-rce="${i}" data-k="rueda" value="${esc(r.rueda || '')}" style="width:150px"></td>` : ''}
        <td class="l">${[...(enProg[rcKey(r.ref)] || [])]
          .map(id => maqById(id))
          .filter(Boolean)
          .map(
            m => `<span class="tag"><span class="mdot" style="background:${m.color}"></span> ${esc(m.nombre)}</span>`
          )
          .join(
            ' '
          )}</td><td><button class="iconbtn del" data-act="rcDel" data-i="${i}" title="Eliminar">✕</button></td></tr>`
        )
        .join('')}
      </tbody></table></div>`
        : `<div class="card-b muted" style="text-align:center;padding:28px">Aún no hay base de ${RC_NOM().toLowerCase()}. Impórtela con <b>📥 Importar Excel</b> (columnas: Tipo producto, Código, Descripción, Frec, Ciclo${LINE.tipo === 'ABSORBENTES' ? ', Rueda' : ''}) o agregue SKU a mano.</div>`
    }
  </section>`;
}
