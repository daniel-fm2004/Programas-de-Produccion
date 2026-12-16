/**
 * @modulo vistas/movimientos-tapas-wipes.js
 *
 * Particularidades de Wipes en Movimientos: columnas de DATOS por orden (ciclo, mordaza, doblez, tela) y
 * control de tapas.
 *
 * Clase MovimientosTapasWipes — métodos: mvDxCols, mvDxLbl, tapaOn, tapaRef, tapaReq, tapaNew, tapaCalc,
 *         tpNum, parseTapa, renderTapaCard
 *
 * Define: MV_DX, MES_ABR
 * Usa:    nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';
class MovimientosTapasWipes {
  /** Columnas de DATOS visibles (las que existen en el mes; ninguna si el usuario las ocultó). */
  static mvDxCols() {
    return UI.mvDx === false ? [] : MV_DX.filter(l => (S.datosCols || []).includes(l));
  }

  /** Título corto de la columna ("Grupo de tela" → "Tipo tela", "Ciclo" → "Ciclos"). */
  static mvDxLbl(l) {
    return l === 'Grupo de tela' ? 'Tipo tela' : l === 'Ciclo' ? 'Ciclos' : l;
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 2. CONTROL DE TAPAS (Wipes)
   *    Algunas referencias de Wipes llevan tapa. El control compara lo que piden las órdenes contra el
   *    inventario:
   *       tapas requeridas por orden = cajas × tapas por caja × (1 + merma)          (por defecto 24 tapas/caja y 3
   *       % de merma)
   *       disponible en una fecha    = inventario inicial + llegadas con "disponible desde" ≤ esa fecha
   *    Las órdenes se recorren en orden de INICIO programado acumulando el requerido:
   *       cubierta              si acumulado ≤ disponible al INICIO de la orden
   *       depende de una llegada si acumulado ≤ disponible al FIN de la orden
   *       sin tapa suficiente   si no alcanza ni al final.
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** ¿El control de tapas está activo en el mes? */
  static tapaOn() {
    return !!S.tapa && S.tapa.on !== false;
  }

  /** ¿La referencia lleva tapa? */
  static tapaRef(ref) {
    return MovimientosTapasWipes.tapaOn() && (S.tapa.refs || []).includes(String(ref));
  }

  /**
   * Tapas requeridas por una orden = cajas × tapas por caja × (1 + merma). 0 si es un paro o la referencia no
   * lleva tapa.
   */
  static tapaReq(o) {
    return o.tipo !== 'paro' && MovimientosTapasWipes.tapaRef(o.ref)
      ? (+o.cajas || 0) * (S.tapa.porCaja ?? 24) * (1 + (S.tapa.merma ?? 0.03))
      : 0;
  }

  /**
   * Configuración de tapas vacía (o copiando parámetros y referencias de la anterior): 24 tapas/caja, 3 % de
   * merma, 80 unidades por tapa, sin inventario ni llegadas.
   */
  static tapaNew(prev) {
    return {
      refs: prev ? (prev.refs || []).slice() : [],
      porCaja: prev ? (prev.porCaja ?? 24) : 24,
      merma: prev ? (prev.merma ?? 0.03) : 0.03,
      undsTapa: prev ? (prev.undsTapa ?? 80) : 80,
      inicial: 0,
      llegadas: []
    };
  }

  /**
   * Balance de tapas orden por orden (ver explicación de la sección).
   * @returns {{ords, by, L, req, disp, dispTot, bal, falta, ult}}
   *   ords    órdenes con tapa ordenadas por inicio, cada una con acumulado, disponible y estado
   *   by      las mismas, por id de orden
   *   L       llegadas ordenadas por fecha (marca "tarde" si llegan después de la última orden)
   *   req     tapas requeridas en total
   *   disp    inicial + llegadas a tiempo;  dispTot = inicial + todas las llegadas
   *   bal     disp − req (negativo = faltan)
   *   falta   primera orden sin tapa suficiente
   */
  static tapaCalc() {
    const T = S.tapa;
    const ini = +T.inicial || 0;
    const L = (T.llegadas || [])
      .map((x, i) => ({...x, i, d: Util.parseLocal(x.desde || x.llega)}))
      .filter(x => x.d)
      .sort((a, b) => a.d - b.d);
    // disponible en la fecha t = inventario inicial + llegadas disponibles hasta esa fecha
    const dispA = t => ini + L.filter(l => l.d <= t).reduce((a, l) => a + (+l.cant || 0), 0);
    const ords = S.ordenes
      .filter(o => MovimientosTapasWipes.tapaReq(o) > 0)
      .map(o => ({o, r: C.ord[o.id], req: MovimientosTapasWipes.tapaReq(o)}))
      .filter(x => x.r && x.r.start)
      .sort((a, b) => a.r.start - b.r.start);
    let cum = 0;
    const by = {};
    let falta = null;
    for (const x of ords) {
      const prev = cum;
      cum += x.req;
      const dI = dispA(x.r.start),
        dF = dispA(x.r.end || x.r.start);
      x.cum = cum;
      x.dispIni = dI;
      // saldo al iniciar la orden = disponible − lo que ya consumieron las órdenes anteriores
      x.saldoIni = dI - prev;
      // estado: cubierta con lo disponible al inicio / al fin de la orden / sin tapa (0,5 de tolerancia por
      // redondeo)
      x.est = cum <= dI + 0.5 ? 'ok' : cum <= dF + 0.5 ? 'parcial' : 'falta';
      if (x.est === 'falta' && !falta) falta = x;
      by[x.o.id] = x;
    }
    const ult = ords.length ? ords[ords.length - 1].r.start : null;
    L.forEach(l => {
      l.tarde = ult ? l.d > ult : false;
    });
    const disp = ini + L.filter(l => !l.tarde).reduce((a, l) => a + (+l.cant || 0), 0),
      dispTot = ini + L.reduce((a, l) => a + (+l.cant || 0), 0);
    return {ords, by, L, req: cum, disp, dispTot, bal: disp - cum, falta, ult};
  }

  /* ════════════════════════════════════════════════════════════════════════════════════════════════════
   * 3. LECTURA DEL CUADRO DE TAPAS DEL EXCEL
   * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

  /** Lee un número del cuadro de tapas aceptando "12.500" (miles con punto) o "12,5". */
  static tpNum(v) {
    const t = String(v ?? '')
      .trim()
      .replace(/\s/g, '');
    return /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? Util.parseNum(t.replace(/\./g, '')) : Util.parseNum(t);
  }

  /**
   * Lee del MOVIMIENTOS del Excel la configuración de tapas:
   *   - referencias marcadas "SI" en la columna "Tapa Gp" (y en la hoja auxiliar H1);
   *   - tapas por caja = tapas ÷ cajas de la primera fila con datos;
   *   - merma = "Req tapa" ÷ tapas − 1;
   *   - inventario inicial de la celda "Iniciamos mes con";
   *   - unidades por tapa desde "Mio unds";
   *   - llegadas de las filas "llega 4 dic", con su nota "disponible desde el …" (si el día es menor, es del
   *     mes siguiente).
   * @returns configuración de tapas o null si el Excel no trae el cuadro
   */
  static parseTapa(MV, H1, refS, ini) {
    const nN = v => Util.normName(v == null ? '' : String(v));
    let found = false;
    const T = MovimientosTapasWipes.tapaNew();
    const refs = new Set();
    const xl = {lleg: []};
    let rat = null,
      mer = null;
    for (let i = 0; i < MV.length; i++) {
      const r = MV[i] || [];
      const cT = r.findIndex(x => nN(x) === 'TAPA GP');
      if (cT < 0) continue;
      found = true;
      const cRq = r.findIndex(x => nN(x) === 'REQ TAPA');
      const cRef = r.findIndex(x => nN(x) === 'REFERENCIA');
      for (let k = i + 1; k < Math.min(MV.length, i + 200); k++) {
        const rr = MV[k] || [];
        if (cRef >= 0 && rr.some(x => nN(x) === 'REFERENCIA')) break;
        if (nN(rr[cT]) !== 'SI') continue;
        const ref = cRef >= 0 ? refS(rr[cRef]) : '';
        if (ref) refs.add(ref);
        const cj = cRef >= 0 ? +rr[cRef + 1] : NaN,
          ae = +rr[cT + 1],
          af = cRq >= 0 ? +rr[cRq] : NaN;
        // tapas por caja = tapas ÷ cajas
        if (!rat && cj > 0 && ae > 0) rat = ae / cj;
        // merma = requerido con merma ÷ tapas sin merma − 1
        if (mer == null && ae > 0 && af > 0) mer = af / ae - 1;
      }
    }
    for (const r of H1 || []) {
      if (r && r[0] != null && nN(r[1]) === 'SI') {
        refs.add(refS(r[0]));
        found = true;
      }
    }
    const y = ini.getFullYear(),
      m0 = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + 15).getMonth();
    for (let i = 0; i < MV.length; i++) {
      const r = MV[i] || [];
      r.forEach((v, c) => {
        const k = nN(v);
        if (k.startsWith('INICIAMOS MES CON')) {
          T.inicial = +r[c + 1] || 0;
          xl.ini = [i, c + 1];
          xl.c = c;
          found = true;
        }
        if (k === 'MIO UNDS') {
          const tot = (MV[i + 1] || [])[c - 2];
          const u = +(MV[i + 1] || [])[c];
          if (+tot && u) T.undsTapa = Math.round(u / +tot);
        }
      });
    }
    if (xl.c != null)
      for (let i = 0; i < MV.length; i++) {
        const r = MV[i] || [];
        const v = r[xl.c];
        if (!/^LLEGA/.test(nN(v))) continue;
        const s = String(v);
        const md = s.match(/(\d{1,2})\s*(?:de\s*)?([a-zA-ZáéíóúÁÉÍÓÚ]{3})/);
        let mm = m0,
          dd = null;
        if (md) {
          dd = +md[1];
          const ix = MES_ABR.indexOf(nN(md[2]).slice(0, 3));
          if (ix >= 0) mm = ix;
        }
        const yy = mm < m0 - 6 ? y + 1 : y;
        const llega = dd ? Util.toLocalISO(new Date(yy, mm, dd)).slice(0, 10) : '';
        const nota = typeof r[xl.c + 2] === 'string' ? r[xl.c + 2].trim() : '';
        const dz = nota.match(/(?:desde|partir)\s*(?:de|del|el)?\s*(?:el\s*)?(\d{1,2})/i);
        let desde = llega;
        if (dz && dd) {
          const d2 = +dz[1];
          desde = Util.toLocalISO(new Date(yy, d2 < dd ? mm + 1 : mm, d2)).slice(0, 10);
        }
        T.llegadas.push({id: Util.uid(), llega, desde, cant: +r[xl.c + 1] || 0, nota});
        xl.lleg.push(i);
      }
    if (!found) return null;
    T.refs = [...refs].filter(Boolean);
    if (rat) T.porCaja = Math.round(rat * 1000) / 1000;
    if (mer != null && isFinite(mer)) T.merma = Math.round(mer * 1e4) / 1e4;
    T.xl = xl.ini ? xl : null;
    return T;
  }

  /**
   * Tarjeta "Control de tapas" de Movimientos: parámetros, llegadas, referencias con tapa y tabla por orden con
   * su estado.
   */
  static renderTapaCard() {
    const T = S.tapa,
      X = MovimientosTapasWipes.tapaCalc();
    const F = UI.tapaOpen !== false;
    const refsCat = [...new Set(S.catalogo.map(c => String(c.ref)))].filter(r => !(T.refs || []).includes(r));
    const est = {
      ok: '<span class="tag good">cubierta</span>',
      parcial: '<span class="tag warn">depende de una llegada</span>',
      falta: '<span class="tag bad">sin tapa suficiente</span>'
    };
    return `<section class="card tapacard"><details ${F ? 'open' : ''} data-tapaopen><summary class="card-h" style="cursor:pointer"><h3>Control de tapas</h3>
      <div class="stats"><span>Requerido <b>${Util.n0(X.req)}</b></span><span>Disponible <b>${Util.n0(X.disp)}</b></span><span>${X.bal < 0 ? 'Faltan' : 'Sobran'} <b class="${X.bal < 0 ? 'neg' : ''}">${Util.n0(Math.abs(X.bal))}</b>${X.bal < 0 ? ` <span class="muted">≈ ${Util.n1((-X.bal * (T.undsTapa || 0)) / 1e6)} M und</span>` : ''}</span>
      ${X.falta ? `<span class="tag bad">Primera falta: ${Util.fdt(X.falta.r.start)} · ${Util.esc(Motor.maqById(X.falta.o.maq).nombre)} ref ${Util.esc(X.falta.o.ref)}</span>` : X.ords.length ? '<span class="tag good">Programa cubierto</span>' : ''}</div></summary>
      <div class="tapagrid"><div>
        <h4>Parámetros</h4>
        <div class="tpar"><label>Iniciamos mes con<input class="cell-in num" data-tp="inicial" value="${Util.n0(T.inicial || 0)}"></label>
        <label>Tapas por caja<input class="cell-in num" data-tp="porCaja" value="${String(T.porCaja ?? 24).replace('.', ',')}"></label>
        <label>Merma %<input class="cell-in num" data-tp="merma" value="${String(Math.round((T.merma ?? 0.03) * 1e4) / 100).replace('.', ',')}"></label>
        <label title="Para expresar el faltante en unidades (en el Excel: Mio unds = faltante × 80)">Unidades por tapa<input class="cell-in num" data-tp="undsTapa" value="${String(T.undsTapa ?? 80).replace('.', ',')}"></label></div>
        <div class="muted" style="font-size:11px;margin:4px 0 10px">Req. tapa = cajas × ${String(T.porCaja ?? 24).replace('.', ',')} × (1 + ${String(Math.round((T.merma ?? 0.03) * 1e4) / 100).replace('.', ',')} %), igual que las columnas AE y AF del Excel.</div>
        <h4>Llegadas <button class="btn sm" data-act="tapaAddLl">＋ Llegada</button></h4>
        <div class="tscroll"><table class="t tapall"><thead><tr><th>Llega</th><th>Disponible desde</th><th style="text-align:right">Cantidad</th><th>Nota</th><th></th></tr></thead><tbody>
        ${
          (T.llegadas || [])
            .map((l, i) => {
              const x = X.L.find(y => y.i === i);
              return `<tr><td><input type="date" class="cell-in" data-tpl="${i}" data-k="llega" value="${Util.esc(l.llega || '')}"></td><td><input type="date" class="cell-in" data-tpl="${i}" data-k="desde" value="${Util.esc(l.desde || '')}"></td>
          <td><input class="cell-in num" style="width:80px" data-tpl="${i}" data-k="cant" value="${Util.n0(l.cant || 0)}"></td><td><input class="cell-in" style="width:150px" data-tpl="${i}" data-k="nota" value="${Util.esc(l.nota || '')}" placeholder="opcional"> ${x && x.tarde ? '<span class="tag info" title="Llega después de la última orden con tapa: no cuenta en el disponible del programa (queda para el mes siguiente)">próximo mes</span>' : ''}</td>
          <td><button class="iconbtn del" data-act="tapaDelLl" data-i="${i}" title="Eliminar">✕</button></td></tr>`;
            })
            .join('') || '<tr><td colspan="5" class="muted">Sin llegadas registradas.</td></tr>'
        }</tbody></table></div>
        <h4 style="margin-top:12px">Referencias que llevan tapa</h4>
        <div class="tapachips">${
          (T.refs || [])
            .map(r => {
              const c = S.catalogo.find(x => String(x.ref) === r);
              return `<span class="tag info" title="${Util.esc(c ? c.desc : '')}">${Util.esc(r)} <a data-act="tapaDelRef" data-r="${Util.esc(r)}" title="Quitar">×</a></span>`;
            })
            .join(' ') || '<span class="muted">Ninguna</span>'
        }
          <select class="cell-in" id="tapaAddRef" style="width:auto"><option value="">＋ agregar referencia…</option>${refsCat
            .map(r => {
              const c = S.catalogo.find(x => String(x.ref) === r);
              return `<option value="${Util.esc(r)}">${Util.esc(r)} · ${Util.esc(c ? c.desc : '')}</option>`;
            })
            .join('')}</select></div>
        <div style="margin-top:12px"><button class="btn sm" data-act="tapaOff">Quitar control de tapas</button></div>
      </div><div>
        <h4>Consumo orden por orden</h4>
        <div class="tscroll" style="max-height:340px"><table class="t"><thead><tr><th>Inicio</th><th>Máquina</th><th>Ref</th><th>OP</th><th style="text-align:right">Cajas</th><th style="text-align:right">Req. tapa</th><th style="text-align:right">Acumulado</th><th style="text-align:right" title="Inventario inicial + llegadas disponibles al inicio de la orden, menos lo que consumen las órdenes anteriores">Saldo al iniciar</th><th>Estado</th></tr></thead><tbody>
        ${X.ords.map(x => `<tr><td>${Util.fdt(x.r.start)}</td><td>${Util.esc(Motor.maqById(x.o.maq).nombre)}</td><td>${Util.esc(x.o.ref)}</td><td>${Util.esc(x.o.op || '')}</td><td style="text-align:right">${Util.n0(x.o.cajas)}</td><td style="text-align:right">${Util.n0(x.req)}</td><td style="text-align:right">${Util.n0(x.cum)}</td><td style="text-align:right" class="${x.saldoIni < x.req ? 'neg' : ''}">${Util.n0(x.saldoIni)}</td><td>${est[x.est]}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No hay órdenes programadas de referencias con tapa.</td></tr>'}</tbody>
        ${X.ords.length ? `<tfoot><tr><th colspan="5">Total</th><th style="text-align:right">${Util.n0(X.req)}</th><th></th><th style="text-align:right">${Util.n0(X.bal)}</th><th></th></tr></tfoot>` : ''}</table></div>
      </div></div></details></section>`;
  }
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. COLUMNAS DE DATOS POR ORDEN (Wipes)
 *    Columnas de la hoja DATOS que se muestran en Movimientos para cada orden: ciclo, mordaza, doblez y tipo
 *    de tela.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Columnas de DATOS que se pueden mostrar en Movimientos. */
const MV_DX = ['Ciclo', 'Mordaza', 'Doblez', 'Grupo de tela'];

/** Meses abreviados en mayúscula, para leer textos como "llega 4 dic". */
const MES_ABR = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
