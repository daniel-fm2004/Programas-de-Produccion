/**
 * @modulo datos-sap/zp11n-verificacion.js
 *
 * Verificación de la ZP11N antes de cargarla: calendario de días del archivo, cajas por máquina y filtro de
 * fechas.
 *
 * Clase Zp11nVerificacion — métodos: zpCalDraw, zpCheckHtml, zpFilterRange
 * Usa:    nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';
class Zp11nVerificacion {
  /**
   * Calendario de los días que trae el archivo: un clic elige un día, el segundo clic un rango; clic en el
   * mismo día vuelve a "todos".
   * calendario de días del archivo ZP11N en la ventana de carga
   */
  static zpCalDraw(ov, raw) {
    const el = Util.$('#zpCal', ov);
    if (!el || !raw || raw.error) {
      if (el) el.innerHTML = '';
      return;
    }
    const tot = {},
      nop = {};
    for (const x of Object.values(raw.agg))
      for (const [k, v] of Object.entries(x.days)) {
        tot[k] = (tot[k] || 0) + v;
        nop[k] = (nop[k] || 0) + 1;
      }
    const keys = Object.keys(tot).sort();
    if (!keys.length) {
      el.innerHTML = '<div class="muted">El archivo no trae producción.</div>';
      return;
    }
    const loaded = new Set();
    for (const x of Object.values(S.zp || {})) for (const k of Object.keys(x.days)) loaded.add(k);
    const A = Util.$('#zpDA', ov).value,
      B = Util.$('#zpDB', ov).value,
      today = Util.dkey(new Date());
    const months = [];
    for (
      let t = new Date(Util.parseLocal(keys[0]).getFullYear(), Util.parseLocal(keys[0]).getMonth(), 1),
        end = Util.parseLocal(keys[keys.length - 1]);
      t <= end;
      t.setMonth(t.getMonth() + 1)
    )
      months.push(new Date(t));
    const selKeys = keys.filter(k => !A || (k >= A && k <= B));
    const sc = selKeys.reduce((a, k) => a + tot[k], 0);
    el.innerHTML = `<div class="zcal-top"><div class="zcal-q"><button class="btn sm ${!A ? 'primary' : ''}" data-zcq="todo">Todos los días</button><button class="btn sm" data-zcq="ayer">Ayer</button><button class="btn sm" data-zcq="hoy">Hoy</button></div>
        <div class="zcal-sel">${A ? `Se cargará${A === B ? ` solo el <b>${DOW[Util.parseLocal(A).getDay()]} ${Util.fd(Util.parseLocal(A))}</b>` : `n del <b>${Util.fd(Util.parseLocal(A))}</b> al <b>${Util.fd(Util.parseLocal(B))}</b>`}` : `Se cargan <b>todos los días</b> del archivo (${Util.fd(Util.parseLocal(keys[0]))} – ${Util.fd(Util.parseLocal(keys[keys.length - 1]))})`} · ${Util.n0(sc)} cj</div></div>
      <div class="zcal-wrap">${months
        .map(m0 => {
          const y = m0.getFullYear(),
            mo = m0.getMonth(),
            nd = new Date(y, mo + 1, 0).getDate(),
            off = (new Date(y, mo, 1).getDay() + 6) % 7;
          let g = '';
          for (let i = 0; i < off; i++) g += '<div></div>';
          for (let d = 1; d <= nd; d++) {
            const k = `${y}-${Util.pad(mo + 1)}-${Util.pad(d)}`,
              has = tot[k] != null,
              sel = A && k >= A && k <= B;
            g += `<button type="button" class="zcd ${has ? 'has' : 'no'} ${sel ? 'sel' : ''} ${A && (k === A || k === B) ? 'edge' : ''} ${k === today ? 'today' : ''}" ${has || A ? `data-zcd="${k}"` : 'disabled'} title="${has ? `${Util.n0(tot[k])} cj · ${nop[k]} OP` : 'Sin producción en el archivo'}${loaded.has(k) ? ' · ya cargado en el programa' : ''}">
            <span class="n">${d}</span>${has ? `<span class="c">${tot[k] >= 1000 ? (tot[k] / 1000).toLocaleString('es-CO', {maximumFractionDigits: 1}) + 'k' : Util.n0(tot[k])}</span>` : ''}${loaded.has(k) ? '<i class="ld"></i>' : ''}</button>`;
          }
          return `<div class="zcal"><div class="zcal-m">${MESES_C[mo]} ${y}</div><div class="zcal-g">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<div class="zh">${x}</div>`).join('')}${g}</div></div>`;
        })
        .join('')}</div>
      <div class="hint">Clic en un día = cargar solo ese día · clic en otro día = rango · clic de nuevo en el mismo día = todos. <i class="ld" style="position:static;display:inline-block"></i> día que ya tiene ZP11N cargada (se reemplaza con lo nuevo).</div>`;
  }

  /**
   * Resumen de verificación antes de cargar: cajas y OP por máquina, OP fuera del programa y OP que se
   * asignarán.
   * verificación por máquina: cajas de la ZP11N vs cajas que quedarán contadas en el programa
   */
  static zpCheckHtml(res, opsProg, ov) {
    const addNew = Util.$('#zpNew', ov) && Util.$('#zpNew', ov).checked;
    const recOps = new Set();
    for (const c of Util.$$('[data-rec]', ov)) if (c.checked && c.dataset.sapop) recOps.add(c.dataset.sapop);
    const rows = Object.entries(res.porMaq)
      .filter(([id]) => id)
      .map(([id, x]) => {
        let ok = 0,
          lost = 0,
          lostOps = [];
        for (const op of x.ops) {
          const a = res.agg[op],
            cj = a ? a.total : 0;
          if (opsProg.has(op) || recOps.has(op) || addNew) ok += cj;
          else {
            lost += cj;
            lostOps.push(op);
          }
        }
        return {id, n: x.ops.size, cj: x.cj, ok, lost, lostOps};
      });
    if (!rows.length) return '';
    return `<table class="cfg" style="width:auto;margin-top:10px"><thead><tr><th>Máquina</th><th>OP en el archivo</th><th>Cajas ZP11N</th><th>Se cuentan en el programa</th><th>No se cuentan</th></tr></thead><tbody>
      ${rows
        .map(
          r => `<tr><td><span class="mdot" style="background:${Motor.maqById(r.id).color};margin-right:6px"></span>${Util.esc(Motor.maqById(r.id).nombre)}</td><td style="text-align:right">${r.n}</td><td style="text-align:right">${Util.n0(r.cj)}</td><td style="text-align:right"><b>${Util.n0(r.ok)}</b></td>
        <td>${r.lost > 0.5 ? `<span class="tag bad">${Util.n0(r.lost)} cj</span> <span class="muted">OP ${r.lostOps.slice(0, 6).map(Util.esc).join(', ')}${r.lostOps.length > 6 ? '…' : ''} no están en el programa</span>` : '<span class="tag good">✓ todo cuadra</span>'}</td></tr>`
        )
        .join('')}
      </tbody></table>${res.ignored ? `<div class="hint">Ignoradas (otras máquinas): ${res.ignored} filas.</div>` : ''}`;
  }

  /**
   * Deja solo los días entre a y b ("aaaa-mm-dd") en el agregado, recalculando totales y primera/última hora.
   * filtro de fechas para la carga de la ZP11N
   */
  static zpFilterRange(res, a, b) {
    if (!res || res.error || (!a && !b)) return res;
    const A = a || '0000',
      B = b || '9999',
      agg = {},
      porMaq = {};
    let mn = null,
      mx = null,
      valid = 0;
    for (const [op, x] of Object.entries(res.agg)) {
      const days = {};
      let tot = 0;
      for (const [k, v] of Object.entries(x.days))
        if (k >= A && k <= B) {
          days[k] = v;
          tot += v;
          if (!mn || k < mn) mn = k;
          if (!mx || k > mx) mx = k;
        }
      if (!Object.keys(days).length) continue;
      const fi = x.first && x.first.slice(0, 10) >= A && x.first.slice(0, 10) <= B ? x.first : null,
        la = x.last && x.last.slice(0, 10) >= A && x.last.slice(0, 10) <= B ? x.last : null;
      agg[op] = Object.assign({}, x, {days, total: tot, filas: Object.keys(days).length, first: fi, last: la});
      valid += Object.keys(days).length;
      const pm = (porMaq[x.maq || ''] = porMaq[x.maq || ''] || {ops: new Set(), cj: 0});
      pm.ops.add(op);
      pm.cj += tot;
    }
    return Object.assign({}, res, {
      agg,
      porMaq,
      valid,
      dateMin: mn ? Util.parseLocal(mn) : null,
      dateMax: mx ? Util.parseLocal(mx) : null,
      filtrado: (a ? Util.fd(Util.parseLocal(a)) : '…') + ' – ' + (b ? Util.fd(Util.parseLocal(b)) : '…')
    });
  }
}
