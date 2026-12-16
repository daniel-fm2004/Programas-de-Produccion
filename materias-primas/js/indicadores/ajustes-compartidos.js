/**
 * @modulo indicadores/ajustes-compartidos.js
 *
 * Ajustes iguales a los otros programas: máquinas que afectan indicadores, familias, meta y cortes del S.A
 * (guardados en el navegador).
 *
 * Define: MPCFG, mpSave, mpKey, mpKpiOn, mpFam, mpFams, kpiBoxMP, bindKpiMP, pctS, DOWL, mpHora, dayIniMP,
 *         isoOf, fdt2
 * Usa:    interfaz/api-y-mensajes.js, interfaz/utilidades.js
 */
'use strict';

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * AJUSTES COMPARTIDOS CON LOS OTROS PROGRAMAS
 *    Se guardan en el navegador de cada equipo (localStorage "mpCfg"), no en el Excel.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Configuración local: máquinas fuera del indicador (kpiOff), familias, órdenes excluidas del S.A (saOff),
 * fotos semanales y diarias, meta (80 %), día (2 = martes) y hora (6) del corte.
 * configuración local (por equipo): máquinas fuera del indicador, familias, meta y corte del S.A, órdenes que
 * no cuentan y fotos semanales
 */
const MPCFG = (() => {
  let c = {};
  try {
    c = JSON.parse(localStorage.getItem('mpCfg') || '{}');
  } catch (e) {}
  c.kpiOff = c.kpiOff || {};
  c.fam = c.fam || {};
  c.saOff = c.saOff || {};
  c.fotos = c.fotos || {};
  c.dias = c.dias || {};
  c.saAj = c.saAj || {}; // ajustes manuales del S.A por archivo: {cortes:{W1:'AAAA-MM-DD'}, mover:{uid:'W2'}, extra:{W2:[uid]}}
  if (c.meta == null) c.meta = 0.8;
  if (c.dow == null) c.dow = 2;
  if (c.hora == null) c.hora = 6;
  return c;
})();

/** Guarda la configuración local. */
const mpSave = () => {
  try {
    localStorage.setItem('mpCfg', JSON.stringify(MPCFG));
  } catch (e) {}
};

/** Nombre de máquina normalizado (mayúsculas, espacios simples). */
const mpKey = n =>
  String(n || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

/** ¿La máquina afecta los indicadores? */
const mpKpiOn = name => !MPCFG.kpiOff[mpKey(name)];

/** Familia de la máquina: la elegida, o INYECCIÓN para la inyectora y MATERIAS PRIMAS para las demás. */
const mpFam = name => MPCFG.fam[mpKey(name)] || (/INYECTORA/i.test(name) ? 'INYECCIÓN' : 'MATERIAS PRIMAS');

/** Familias distintas de las máquinas. */
const mpFams = () => [...new Set((ST.machines || []).map(m => mpFam(m.name)))];

/** Casilla para marcar o desmarcar una máquina en los indicadores. */
const kpiBoxMP = name =>
  `<input type="checkbox" class="mpk" data-kpi="${esc(name)}" ${mpKpiOn(name) ? 'checked' : ''} title="${mpKpiOn(name) ? 'Afecta los indicadores (TOTAL, seguimiento, S.A). Desmarque para excluirla.' : 'No afecta los indicadores. Marque para incluirla.'}">`;

/** Conecta las casillas de indicadores: guarda el cambio y recalcula el cumplimiento. */
function bindKpiMP() {
  $$('input.mpk').forEach(
    c =>
      (c.onchange = () => {
        const k = mpKey(c.dataset.kpi);
        if (c.checked) delete MPCFG.kpiOff[k];
        else MPCFG.kpiOff[k] = 1;
        mpSave();
        toast(`${c.dataset.kpi} ${c.checked ? 'vuelve a afectar' : 'ya no afecta'} los indicadores`);
        run(api('/api/cutoff', {cutoff: ST.cumpl ? ST.cumpl.cutoff : null}));
      })
  );
}

/** Fracción como porcentaje ("–" si no es válida). */
const pctS = (v, d = 1) => (v == null || !isFinite(v) ? '–' : fmtN(v * 100, d) + '%');

/** Días de la semana completos. */
const DOWL = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/**
 * Hora de inicio del día de producción (la del origen del programa, normalmente 06:00).
 * día de producción: empieza a la hora del origen del programa (06:00)
 */
const mpHora = () => {
  const o = D(ST.origin);
  return o ? o.getHours() + o.getMinutes() / 60 : 6;
};

/** Inicio del día de producción de una fecha "aaaa-mm-dd" (esa fecha a la hora del origen). */
const dayIniMP = iso => {
  const [y, m, d] = iso.split('-').map(Number);
  const h = mpHora();
  return new Date(y, m - 1, d, Math.floor(h), Math.round((h % 1) * 60));
};

/** Fecha → "aaaa-mm-dd". */
const isoOf = dt => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;

/** Fecha → "lun 01/12 06:00". */
const fdt2 = d =>
  d
    ? `${DIA[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    : '–';
