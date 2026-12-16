/**
 * @modulo excel/calendario-paros.js
 *
 * Lectura del calendario de paros (CALENDARIO V5.xlsm de SharePoint): paros por día y excepciones de MOT de
 * las máquinas de la línea, aplicados al MOT del mes; el archivo se elige una vez y se actualiza con un clic.
 *
 * Clase CalendarioParos — métodos: calDb, calCargar, calElegirSinPermiso, calAplicar, calDetalleHtml,
 *         calBotones
 *
 * Define: CAL_DB, calNombre
 * Usa:    configuracion-linea.js, excel/actualizar.js, interfaz/modal.js, interfaz/render.js,
 *         nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js, vistas/variaciones/historico.js
 */
'use strict';
class CalendarioParos {
  /** Guarda / lee el archivo elegido (FileSystemFileHandle) en IndexedDB, por línea. */
  static calDb(modo, valor) {
    return new Promise(res => {
      try {
        const rq = indexedDB.open(CAL_DB, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('archivos');
        rq.onerror = () => res(null);
        rq.onsuccess = () => {
          const tx = rq.result.transaction('archivos', modo === 'leer' ? 'readonly' : 'readwrite');
          const st = tx.objectStore('archivos');
          const op = modo === 'leer' ? st.get(LKEY) : st.put(valor, LKEY);
          op.onsuccess = () => res(modo === 'leer' ? op.result || null : true);
          op.onerror = () => res(null);
        };
      } catch (e) {
        res(null);
      }
    });
  }

  /**
   * Elige el archivo del calendario (o lo vuelve a leer si ya se eligió) y lo aplica al MOT.
   * @param {boolean} elegir  true = pedir el archivo aunque ya haya uno guardado
   */
  static async calCargar(elegir) {
    let h = elegir ? null : await CalendarioParos.calDb('leer');
    if (!h && window.showOpenFilePicker) {
      try {
        [h] = await window.showOpenFilePicker({
          types: [{description: 'Calendario de paros', accept: {'application/vnd.ms-excel': ['.xlsm', '.xlsx']}}]
        });
      } catch (e) {
        return; // el usuario cerró la ventana
      }
      await CalendarioParos.calDb('guardar', h);
      calNombre = h.name;
    }
    if (!h) return CalendarioParos.calElegirSinPermiso();
    try {
      if (
        (await h.queryPermission({mode: 'read'})) !== 'granted' &&
        (await h.requestPermission({mode: 'read'})) !== 'granted'
      )
        return Util.toast('Sin permiso para leer el calendario');
      CalendarioParos.calAplicar(await (await h.getFile()).arrayBuffer(), h.name);
    } catch (e) {
      Util.toast('No se pudo leer el calendario: ' + e.message);
    }
  }

  /** Navegador sin acceso a archivos guardados: se elige el archivo cada vez. */
  static calElegirSinPermiso() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.xlsm,.xlsx';
    inp.onchange = async () =>
      inp.files[0] && CalendarioParos.calAplicar(await inp.files[0].arrayBuffer(), inp.files[0].name);
    inp.click();
  }

  /** Lee CALENDARIO_GENERAL y EXCEPCIONES_MOT y los aplica al MOT del mes; muestra el resumen. */
  static calAplicar(buf, nombre) {
    const wb = XLSX.read(buf, {type: 'array', sheets: ['CALENDARIO_GENERAL', 'EXCEPCIONES_MOT']});
    const hoja = n => wb.Sheets[wb.SheetNames.find(x => x.trim().toUpperCase() === n)];
    const G = hoja('CALENDARIO_GENERAL'),
      X = hoja('EXCEPCIONES_MOT');
    if (!G) return Util.toast('El archivo no tiene la hoja CALENDARIO_GENERAL');
    const filas = (ws, fila0) => XLSX.utils.sheet_to_json(ws, {header: 1, raw: true, defval: null}).slice(fila0);
    const n = s => Util.normName(s).replace(/\s+/g, '');
    // fecha de Excel → día del mes del programa
    const diaDe = new Map();
    for (let d = 0; d < S.dias; d++) diaDe.set(Util.dkey(Motor.dayStart(d)), d);
    const dia = v => {
      if (typeof v !== 'number') return null;
      const p = XLSX.SSF.parse_date_code(v);
      const k = `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
      return diaDe.has(k) ? diaDe.get(k) : null;
    };
    // máquina del calendario → máquina del programa (por nombre o nombre en SR)
    const maqDe = (a, b) => S.maquinas.find(m => [n(a), n(b)].includes(n(m.nombre)));
    // CALENDARIO_GENERAL: encabezado en la fila 1
    const enc = (XLSX.utils.sheet_to_json(G, {header: 1, range: 0})[0] || []).map(n);
    const col = t => enc.indexOf(n(t));
    const c = {
      id: col('ID línea'),
      fecha: col('Fecha'),
      maq: col('Máquina'),
      sr: col('Máquina SR'),
      tipo: col('Tipo de paro'),
      mot: col('Motivo'),
      h: col('Horas paro'),
      obs: col('Observación'),
      resp: col('Responsable')
    };
    if (c.fecha < 0 || c.maq < 0 || c.h < 0)
      return Util.toast('CALENDARIO_GENERAL no tiene las columnas Fecha, Máquina y Horas paro');
    const paros = {},
      otrasMaq = new Set();
    let fueraMes = 0;
    for (const r of filas(G, 1)) {
      if (r[c.fecha] == null || !r[c.maq]) continue;
      const d = dia(r[c.fecha]);
      const m = maqDe(r[c.maq], r[c.sr]);
      if (!m) {
        otrasMaq.add(String(r[c.maq]));
        continue;
      }
      if (d == null) {
        fueraMes++;
        continue;
      }
      const min = Math.round((+r[c.h] || 0) * 60);
      if (!min) continue;
      const motivo = [r[c.mot], r[c.tipo] && `(${r[c.tipo]})`].filter(Boolean).join(' ');
      (paros[m.id] = paros[m.id] || []).push({
        d,
        min,
        motivo: motivo || 'Paro programado',
        cal: String(r[c.id] ?? ''),
        resp: r[c.resp] || '',
        obs: r[c.obs] || ''
      });
    }
    // EXCEPCIONES_MOT: encabezado en la fila 3
    const exc = {};
    if (X)
      for (const r of filas(X, 3)) {
        const d = dia(r[0]),
          m = r[1] && maqDe(r[1], r[1]);
        if (d == null || !m || r[2] == null || r[2] === '') continue;
        (exc[m.id] = exc[m.id] || {})[d] = {
          base: Math.max(0, Math.min(1440, Math.round(+r[2] || 0))),
          nota: r[4] || ''
        };
      }
    const resumen = [],
      detalle = [];
    const fecha = d => `${DOW[Motor.dayStart(+d).getDay()]} ${Util.fd(Motor.dayStart(+d))}`;
    Estado.mutate(
      () => {
        for (const m of S.maquinas) {
          const cal = (S.calendario[m.id] = S.calendario[m.id] || {});
          // quitar lo que vino del calendario la vez anterior (guardándolo para comparar)
          const antes = new Map(),
            excAntes = new Map();
          for (const [d, e] of Object.entries(cal)) {
            for (const p of (e.paros || []).filter(p => p.cal)) antes.set(p.cal, {...p, d: +d});
            if (e.baseCal) excAntes.set(+d, e.base);
            if (e.paros) e.paros = e.paros.filter(p => !p.cal);
            if (e.baseCal) {
              if (e.basePrevCal === undefined) delete e.base;
              else e.base = e.basePrevCal;
              delete e.baseCal;
              delete e.basePrevCal;
            }
            if (e.base == null && !(e.paros && e.paros.length) && e.prevBase == null) delete cal[d];
          }
          for (const [d, x] of Object.entries(exc[m.id] || {})) {
            const e = (cal[d] = cal[d] || {});
            e.basePrevCal = e.base;
            e.base = x.base;
            e.baseCal = x.nota || 'Excepción del calendario';
          }
          for (const p of paros[m.id] || []) {
            const e = (cal[p.d] = cal[p.d] || {});
            (e.paros = e.paros || []).push({min: p.min, motivo: p.motivo, cal: p.cal, resp: p.resp, obs: p.obs});
          }
          // novedades frente a la carga anterior: nuevos, modificados, sin cambio y eliminados
          for (const p of paros[m.id] || []) {
            const a = antes.get(p.cal);
            const est = !a ? 'nuevo' : a.d !== p.d || a.min !== p.min || a.motivo !== p.motivo ? 'modificado' : 'igual';
            detalle.push({
              maq: m.nombre,
              d: p.d,
              txt: p.motivo,
              min: p.min,
              est,
              antes: est === 'modificado' ? `antes ${fecha(a.d)} · ${Util.fH(a.min)}` : ''
            });
            antes.delete(p.cal);
          }
          for (const a of antes.values())
            detalle.push({maq: m.nombre, d: a.d, txt: a.motivo, min: a.min, est: 'eliminado'});
          for (const [d, x] of Object.entries(exc[m.id] || {})) {
            const prev = excAntes.get(+d);
            detalle.push({
              maq: m.nombre,
              d: +d,
              txt: 'MOT del día: ' + Util.fH(x.base) + (x.nota ? ' · ' + x.nota : ''),
              min: null,
              est: prev == null ? 'nuevo' : prev !== x.base ? 'modificado' : 'igual'
            });
            excAntes.delete(+d);
          }
          for (const d of excAntes.keys())
            detalle.push({
              maq: m.nombre,
              d,
              txt: 'Excepción de MOT (vuelve al MOT normal)',
              min: null,
              est: 'eliminado'
            });
          const np = (paros[m.id] || []).length,
            ne = Object.keys(exc[m.id] || {}).length;
          if (np || ne)
            resumen.push(
              `<tr><td>${Util.esc(m.nombre)}</td><td class="num">${np}</td><td class="num">${Util.fH((paros[m.id] || []).reduce((a, p) => a + p.min, 0))}</td><td class="num">${ne}</td></tr>`
            );
        }
        S.calendarioParos = {archivo: nombre, leido: new Date().toISOString()};
      },
      'Calendario de paros aplicado',
      {
        log: {
          tipo: 'MOT',
          desc: `Calendario de paros (${nombre}): ${Object.values(paros).flat().length} paros y ${Object.values(exc).reduce((a, x) => a + Object.keys(x).length, 0)} excepciones de MOT en ${VariacionesHistorico.ymName(S.mes)}`
        }
      }
    );
    Modal.modal({
      title: 'Calendario de paros aplicado',
      wide: true,
      body: `<p class="muted">${Util.esc(nombre)} · ${Util.esc(VariacionesHistorico.ymName(S.mes))}. Los paros digitados a mano en el MOT se conservan; los del calendario se reemplazan cada vez que se actualiza.</p>
        ${resumen.length ? `<table class="tbl"><thead><tr><th class="l">Máquina</th><th>Paros</th><th>Horas</th><th>Excepciones de MOT</th></tr></thead><tbody>${resumen.join('')}</tbody></table>` : '<p>No hay paros de las máquinas de esta línea en el mes del programa.</p>'}
        ${CalendarioParos.calDetalleHtml(detalle, fecha)}
        ${fueraMes ? `<p class="muted">${fueraMes} días de paro de estas máquinas son de otros meses y no se aplicaron.</p>` : ''}
        ${otrasMaq.size ? `<p class="muted">Máquinas de otras líneas (no aplican aquí): ${[...otrasMaq].map(Util.esc).join(', ')}</p>` : ''}`,
      cancel: null
    });
  }

  /** Tabla de los paros aplicados con la fecha en que impactan y la novedad frente a la carga anterior. */
  static calDetalleHtml(detalle, fecha) {
    if (!detalle.length) return '';
    const EST = {
      nuevo: ['Nuevo', 'good'],
      modificado: ['Modificado', 'warn'],
      eliminado: ['Eliminado', 'bad'],
      igual: ['Sin cambio', '']
    };
    const cuenta = k => detalle.filter(x => x.est === k).length;
    const orden = {eliminado: 0, nuevo: 1, modificado: 2, igual: 3};
    const filas = detalle
      .slice()
      .sort((a, b) => orden[a.est] - orden[b.est] || a.maq.localeCompare(b.maq) || a.d - b.d)
      .map(
        x =>
          `<tr${x.est === 'eliminado' ? ' style="text-decoration:line-through;opacity:.75"' : ''}><td class="l">${Util.esc(x.maq)}</td><td class="l" style="white-space:nowrap">${Util.esc(fecha(x.d))}</td><td class="l">${Util.esc(x.txt)}${x.antes ? ` <span class="muted">(${Util.esc(x.antes)})</span>` : ''}</td><td class="num">${x.min == null ? '' : Util.fH(x.min)}</td><td class="l"><span class="tag ${EST[x.est][1]}">${EST[x.est][0]}</span></td></tr>`
      )
      .join('');
    return `<h4 style="margin:14px 0 6px">Fechas donde impacta · ${cuenta('nuevo')} nuevos, ${cuenta('modificado')} modificados, ${cuenta('eliminado')} eliminados, ${cuenta('igual')} sin cambio</h4>
      <div style="max-height:46vh;overflow:auto"><table class="tbl"><thead><tr><th class="l">Máquina</th><th class="l">Fecha</th><th class="l">Paro</th><th>Horas</th><th class="l">Novedad</th></tr></thead><tbody>${filas}</tbody></table></div>
      ${cuenta('eliminado') ? '<p class="muted">Los eliminados ya se borraron del calendario en SharePoint y se quitaron del MOT del programa.</p>' : ''}`;
  }

  /** Botones de la pestaña MOT para cargar / actualizar el calendario de paros. */
  static calBotones() {
    const info = S.calendarioParos
      ? `<span class="muted" title="Última lectura">Calendario: ${Util.esc(S.calendarioParos.archivo)} · ${Util.fdt(new Date(S.calendarioParos.leido))}</span>`
      : '';
    return `${info}<button class="btn" data-act="calParos" title="${calNombre ? 'Vuelve a leer ' + Util.esc(calNombre) : 'Elegir el archivo CALENDARIO V5 de la carpeta de SharePoint sincronizada'}">📅 ${calNombre ? 'Actualizar paros del calendario' : 'Cargar calendario de paros'}</button>${calNombre ? '<button class="btn sm" data-act="calParosOtro" title="Elegir otro archivo">Cambiar archivo</button>' : ''}`;
  }
}

/*
 * CALENDARIO DE PAROS (CALENDARIO V5.xlsm, carpeta de SharePoint sincronizada en el PC)
 *   Hojas que se leen:
 *     CALENDARIO_GENERAL  una fila por día de paro: ID línea, Fecha, Máquina, Máquina SR, Tipo de paro, Motivo,
 *                         Horas paro, Observación, Responsable
 *     EXCEPCIONES_MOT     MOT de un día puntual: Fecha, Máquina, MOT ese día (min), Motivo / nota
 *   Se toman solo los días del mes del programa y las máquinas de la línea (por el nombre de la máquina o el
 *   nombre en SR). Cada paro entra al MOT del día como un paro más, marcado con su ID del calendario; al volver a
 *   cargar, los paros que vinieron del calendario se reemplazan por los de ahora y los paros digitados a mano en
 *   el MOT no se tocan. Las excepciones fijan el MOT base del día (y se devuelven al valor anterior si se borran
 *   del calendario).
 *   El archivo se elige una vez; el navegador (Edge o Chrome) lo recuerda y "Actualizar" lo vuelve a leer.
 */

const CAL_DB = 'calendarioParos';

/** Nombre del archivo del calendario recordado (para el botón de la pestaña MOT). */
let calNombre = null;
CalendarioParos.calDb('leer').then(h => {
  calNombre = h ? h.name : null;
  if (h && UI.tab === 'mot') Render.render();
});
