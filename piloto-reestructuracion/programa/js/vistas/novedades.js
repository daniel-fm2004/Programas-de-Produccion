/**
 * @modulo vistas/novedades.js
 *
 * Pestaña Novedades: historial de cambios del mes, con filtros y descarga.
 *
 * Clase Novedades — métodos: renderNov, exportLog
 *
 * Define: LOG_TIPOS, LOG_COL
 * Usa:    configuracion-linea.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';
class Novedades {
  /**
   * Pestaña Novedades: historial de cambios del mes, del más reciente al más antiguo, con filtros por tipo,
   * máquina y texto.
   */
  static renderNov(main) {
    const F = UI.logF,
      q = F.q.toLowerCase();
    const all = S.log.slice().reverse();
    const L = all.filter(
      e =>
        (!F.tipo || e.tipo === F.tipo) &&
        (!F.maq || e.maq === F.maq) &&
        (!q || (e.desc + ' ' + e.tipo).toLowerCase().includes(q))
    );
    const cnt = {};
    for (const e of S.log) cnt[e.tipo] = (cnt[e.tipo] || 0) + 1;
    const hoy = Util.dkey(new Date());
    const nHoy = S.log.filter(e => e.t.slice(0, 10) === hoy).length;
    let lastDay = '';
    let h = `<div class="page-title"><h2>Novedades</h2><span class="sub">Historial de movimientos y cambios del programa de ${Util.esc(Estado.mesNombre(S.mes))}</span><div style="flex:1"></div>
      <div class="toolbar"><button class="btn" data-act="logExport">⬇ Exportar novedades</button><button class="btn danger" data-act="logClear">Limpiar historial</button></div></div>
      <div class="kpis"><div class="kpi"><div class="k">Novedades del mes</div><div class="v">${S.log.length}</div><div class="s">${nHoy} registradas hoy</div></div>
        ${Object.entries(cnt)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(
            ([k, v]) =>
              `<div class="kpi"><div class="k">${Util.esc(k)}</div><div class="v">${v}</div><div class="s">${Util.pct(v / S.log.length)} del total</div></div>`
          )
          .join('')}</div>
      <section class="card"><div class="card-h"><select class="inp sm" id="logTipo" style="width:auto"><option value="">Todos los tipos</option>${LOG_TIPOS.filter(
        t => cnt[t]
      )
        .map(t => `<option ${F.tipo === t ? 'selected' : ''}>${t}</option>`)
        .join('')}</select>
        <select class="inp sm" id="logMaq" style="width:auto"><option value="">Todas las máquinas</option>${S.maquinas.map(m => `<option value="${m.id}" ${F.maq === m.id ? 'selected' : ''}>${Util.esc(m.nombre)}</option>`).join('')}</select>
        <input class="inp sm" id="logQ" placeholder="Buscar OP, referencia, texto…" value="${Util.esc(F.q)}" style="width:260px"><span class="muted">${L.length} de ${S.log.length}</span></div>
      <div class="tscroll"><table class="t logt"><thead><tr><th class="l" style="width:120px">Hora</th><th class="l" style="width:150px">Tipo</th><th class="l" style="width:110px">Máquina</th><th class="l">Detalle</th></tr></thead><tbody>
      ${
        L.slice(0, 800)
          .map(e => {
            const d = new Date(e.t);
            const dk = Util.dkey(d);
            let sep = '';
            if (dk !== lastDay) {
              lastDay = dk;
              sep = `<tr><td colspan="4" class="l" style="background:#fdf3f8;font-weight:700;color:var(--brand)">${DOW[d.getDay()]} ${Util.fd(d)}</td></tr>`;
            }
            const m = e.maq ? Motor.maqById(e.maq) : null;
            return (
              sep +
              `<tr><td class="l">${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}:${Util.pad(d.getSeconds())}</td><td class="l"><span class="ltag" style="color:${LOG_COL[e.tipo] || '#64748b'};border-color:${LOG_COL[e.tipo] || '#64748b'}44">${Util.esc(e.tipo)}</span></td>
          <td class="l">${m ? `<span class="mdot" style="background:${m.color};margin-right:6px"></span>${Util.esc(m.nombre)}` : '<span class="muted">—</span>'}</td><td class="l" style="white-space:normal">${Util.esc(e.desc)}</td></tr>`
            );
          })
          .join('') ||
        `<tr><td colspan="4" class="muted" style="padding:18px;text-align:center">Sin novedades${S.log.length ? ' con este filtro' : ' registradas todavía. Cada cambio que haga en el programa quedará aquí'}.</td></tr>`
      }
      ${L.length > 800 ? `<tr><td colspan="4" class="muted l">Se muestran las 800 más recientes; use los filtros o exporte para ver todas.</td></tr>` : ''}
      </tbody></table></div></section>`;
    main.innerHTML = h;
  }

  /** Descarga las novedades del mes en Excel (fecha, hora, tipo, máquina, detalle). */
  static exportLog() {
    const rows = [['Fecha', 'Hora', 'Tipo', 'Máquina', 'Detalle']].concat(
      S.log.map(e => {
        const d = new Date(e.t);
        return [
          Util.fd(d),
          `${Util.pad(d.getHours())}:${Util.pad(d.getMinutes())}:${Util.pad(d.getSeconds())}`,
          e.tipo,
          e.maq ? (Motor.maqById(e.maq) || {nombre: e.maq}).nombre : '',
          e.desc
        ];
      })
    );
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{wch: 12}, {wch: 10}, {wch: 16}, {wch: 12}, {wch: 90}];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Novedades');
    XLSX.writeFile(wb, `Novedades_${LINE.nombre}_${Estado.mesNombre(S.mes).replace(' ', '_')}.xlsx`);
  }
}

/** Tipos de novedad (filtro de la pestaña). */
const LOG_TIPOS = [
  'Secuencia',
  'OP',
  'Cantidad',
  'Producción real',
  'ZP11N',
  'Disponibilidad',
  'Variaciones',
  'Razones',
  'Configuración',
  'Programa',
  'Descargas',
  'Deshacer',
  'General'
];

/** Color de cada tipo de novedad. */
const LOG_COL = {
  Secuencia: '#db2777',
  OP: '#7c3aed',
  Cantidad: '#0d9488',
  'Producción real': '#1d4ed8',
  ZP11N: '#0369a1',
  Disponibilidad: '#c2410c',
  Variaciones: '#a16207',
  Razones: '#b91c1c',
  Configuración: '#475569',
  Programa: '#831843',
  Descargas: '#15803d',
  Deshacer: '#64748b',
  General: '#64748b'
};
