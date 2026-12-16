/**
 * @modulo interfaz/modales-ordenes.js
 *
 * Modales para programar una referencia, agregar un paro, editar un día y dividir una orden.
 *
 * Define: addOrderModal, addParoModal, editDayModal, splitModal
 * Usa:    configuracion-linea.js, interfaz/eventos.js, interfaz/modal.js, interfaz/render.js,
 *         nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';

/**
 * Ventana "Programar referencia": elige máquina, posición en la secuencia, referencia, cajas, OP y tipo, y
 * agrega la orden.
 */
function addOrderModal(maq) {
  maq = maq || (UI.maq !== 'ALL' ? UI.maq : S.maquinas[0].id);
  const posOpts = m =>
    `<option value="end">Al final de la secuencia</option>` +
    S.ordenes
      .filter(o => o.maq === m)
      .map(
        (o, k) =>
          `<option value="${o.id}">Después de #${k + 1} · ${o.tipo === 'paro' ? 'PARO' : esc(o.ref)}${o.op ? ' (OP ' + esc(o.op) + ')' : ''}</option>`
      )
      .join('');
  modal({
    title: 'Programar referencia',
    ok: 'Agregar al programa',
    body: `<div class="frm">
    <div class="fld"><label>Máquina</label><select class="inp" id="aoM">${S.maquinas.map(m => `<option value="${m.id}" ${m.id === maq ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('')}</select></div>
    <div class="fld"><label>Posición</label><select class="inp" id="aoP">${posOpts(maq)}</select></div>
    <div class="fld full"><label>Referencia *</label><input class="inp" id="aoR" list="aoRL" placeholder="Código o descripción"><datalist id="aoRL"></datalist><div class="hint" id="aoRD"></div></div>
    <div class="fld"><label>Cajas programadas *</label><input class="inp num" id="aoC" type="number" min="0" step="any"></div>
    <div class="fld"><label>Orden de producción (OP) <span class="muted">— opcional</span></label><input class="inp" id="aoO" placeholder="Se puede asignar después en el Gantt"></div>
    <div class="fld"><label>Tipo</label><select class="inp" id="aoT">${TIPOS.filter(t => t[0] !== 'paro')
      .map(([k, l]) => `<option value="${k}">${l}</option>`)
      .join('')}</select></div>
    <div class="fld"><label>Nota</label><input class="inp" id="aoN"></div>
    <div class="full note">Las referencias de ${esc(LINE.nombre.toLowerCase())} son lineales: no hay madres ni hijas. La orden se identifica por su <b>referencia</b> y, cuando exista, por su <b>OP</b>; con la OP, la ZP11N alimenta la producción real automáticamente.</div>
  </div>`,
    onOpen: ov => {
      const fill = () => {
        const m = $('#aoM', ov).value;
        $('#aoRL', ov).innerHTML = S.catalogo
          .filter(c => c.maq === m)
          .concat(S.catalogo.filter(c => c.maq !== m))
          .map(c => `<option value="${esc(c.ref)}">${esc(c.desc)} · ${c.maq}</option>`)
          .join('');
        $('#aoP', ov).innerHTML = posOpts(m);
        upd();
      };
      const upd = () => {
        const m = $('#aoM', ov).value,
          r = $('#aoR', ov).value.trim();
        const c = findCat(m, r);
        $('#aoRD', ov).innerHTML = !r
          ? ''
          : c
            ? `${esc(c.desc)} · conteo ${c.conteo}/caja · vel. real ${n1(c.velNom * c.me)} und/min${findCat(m, r, true) ? '' : ' · <b style="color:var(--warn)">configurada en ' + c.maq + '</b>'}`
            : '<span style="color:var(--bad)">No existe en el catálogo: se creará al agregar (complete sus datos en Configuración).</span>';
        const cj = +$('#aoC', ov).value;
        if (c && cj)
          $('#aoRD', ov).innerHTML += ` · ${n0(cj * c.conteo)} und ≈ ${fH((cj * c.conteo) / (c.velNom * c.me || 1))}`;
      };
      $('#aoM', ov).onchange = fill;
      $('#aoR', ov).oninput = upd;
      $('#aoC', ov).oninput = upd;
      fill();
    },
    onOk: ov => {
      const m = $('#aoM', ov).value,
        ref = $('#aoR', ov).value.trim(),
        cj = parseNum($('#aoC', ov).value);
      if (!ref) {
        toast('Indique la referencia');
        return false;
      }
      if (!(cj > 0)) {
        toast('Indique las cajas programadas');
        return false;
      }
      mutate(
        () => {
          if (!S.catalogo.some(c => c.ref === ref))
            S.catalogo.push({ref, desc: 'REFERENCIA ' + ref, maq: m, me: 0.6, velNom: 120, conteo: 1300, familia: ''});
          const o = {
            id: uid(),
            maq: m,
            op: $('#aoO', ov).value.trim(),
            ref,
            cajas: cj,
            tipo: $('#aoT', ov).value,
            nota: $('#aoN', ov).value,
            razon: '',
            real: {}
          };
          const pos = $('#aoP', ov).value;
          if (pos === 'end') {
            const last = [...S.ordenes].reverse().find(x => x.maq === m);
            const j = last ? S.ordenes.indexOf(last) + 1 : S.ordenes.length;
            S.ordenes.splice(j, 0, o);
          } else S.ordenes.splice(S.ordenes.findIndex(x => x.id === pos) + 1, 0, o);
        },
        'Referencia ' + ref + ' programada',
        {
          log: {
            tipo: 'Secuencia',
            desc: `Referencia ${ref} programada: ${n0(cj)} cj${$('#aoO', ov).value.trim() ? ', OP ' + $('#aoO', ov).value.trim() : ', sin OP'} (${$('#aoP', ov).value === 'end' ? 'al final' : $('#aoP', ov).selectedOptions[0].textContent.toLowerCase()})`,
            maq: m
          }
        }
      );
    }
  });
}

/**
 * Ventana "Paro programado en la secuencia": agrega un paro con duración en horas (negativa = devuelve tiempo
 * y adelanta la secuencia).
 */
function addParoModal(maq) {
  maq = maq || (UI.maq !== 'ALL' ? UI.maq : S.maquinas[0].id);
  modal({
    title: 'Paro programado en la secuencia',
    ok: 'Agregar',
    body: `<div class="frm">
    <div class="fld"><label>Máquina</label><select class="inp" id="apM">${S.maquinas.map(m => `<option value="${m.id}" ${m.id === maq ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('')}</select></div>
    <div class="fld"><label>Duración (horas)</label><input class="inp num" id="apH" type="number" step="any" value="8"><div class="hint">Negativo (p. ej. −4) adelanta las órdenes siguientes ese tiempo: úselo para recuperar tiempo o corregir un paro que no ocurrió.</div></div>
    <div class="fld full"><label>Motivo</label><input class="inp" id="apN" placeholder="Mantenimiento, ensayo, limpieza…"></div>
    <div class="full note">El paro ocupa su posición en la secuencia y desplaza las órdenes siguientes. Para un paro en una fecha fija (plenaria, mantenimiento calendario), use mejor el calendario de disponibilidad.</div></div>`,
    onOk: ov => {
      const m = $('#apM', ov).value,
        hrs = parseNum($('#apH', ov).value);
      if (!hrs) {
        toast('Indique las horas (positivas = paro, negativas = adelanto)');
        return false;
      }
      mutate(
        () => {
          const last = [...S.ordenes].reverse().find(x => x.maq === m);
          const j = last ? S.ordenes.indexOf(last) + 1 : S.ordenes.length;
          S.ordenes.splice(j, 0, {
            id: uid(),
            maq: m,
            op: '',
            ref: '99999',
            cajas: 0,
            horas: hrs,
            tipo: 'paro',
            nota: $('#apN', ov).value || 'Paro programado',
            razon: '',
            real: {}
          });
        },
        'Paro agregado',
        {
          log: {
            tipo: 'Secuencia',
            desc: `Paro en la secuencia: ${$('#apN', ov).value || 'Paro programado'} · ${hrs} h`,
            maq: m
          }
        }
      );
    }
  });
}

/** Ventana para editar un día de una máquina: minutos de turno y paros del día (motivo y minutos). */
function editDayModal(mid, d) {
  const m = maqById(mid),
    e = clone(dayCfg(mid, d) || {}),
    ds = dayStart(d);
  const paros = e.paros || [];
  const base = e.base != null ? e.base : S.plantilla[ds.getDay()];
  const row = (p = {motivo: '', min: ''}) =>
    `<div class="pr"><input class="inp sm" list="paroL" placeholder="Motivo" value="${esc(p.motivo)}"><input class="inp sm num" type="number" placeholder="minutos" value="${p.min}"><button class="iconbtn del" data-rm>✕</button></div>`;
  modal({
    title: `${esc(m.nombre)} · ${DOW[ds.getDay()]} ${fd(ds)}`,
    ok: 'Guardar día',
    body: `
    <div class="frm"><div class="fld"><label>Minutos base del día</label><input class="inp num" type="number" id="edB" value="${base}"><div class="hint">Plantilla para ${DOW[ds.getDay()]}: ${S.plantilla[ds.getDay()]} min</div></div>
    <div class="fld"><label>Disponible resultante</label><div class="inp" id="edR" style="background:var(--surface-2)"></div></div>
    <div class="fld full"><label>Paros del día</label><div class="parolist" id="edP">${paros.map(row).join('')}</div><button class="btn sm" id="edAdd">＋ Agregar paro</button>
      <datalist id="paroL"><option>Mantenimiento</option><option>Plenaria interna</option><option>Plenaria gerencial</option><option>Entrenamiento</option><option>Falta de material</option><option>Festivo</option><option>Limpieza profunda</option></datalist></div>
    <div class="fld full"><label><input type="checkbox" id="edAll"> Aplicar este día a todas las máquinas</label></div></div>`,
    onOpen: ov => {
      const calc = () => {
        const b = +$('#edB', ov).value || 0;
        const p = $$('.pr', ov).reduce((a, r) => a + (+$$('input', r)[1].value || 0), 0);
        $('#edR', ov).textContent = `${fH(Math.max(0, b - p))} (${Math.max(0, b - p)} min) · paros ${fH(p)}`;
      };
      $('#edAdd', ov).onclick = () => {
        $('#edP', ov).insertAdjacentHTML('beforeend', row());
        calc();
      };
      ov.addEventListener('input', calc);
      ov.addEventListener('click', e => {
        if (e.target.closest('[data-rm]')) {
          e.target.closest('.pr').remove();
          calc();
        }
      });
      calc();
    },
    onOk: ov => {
      const b = +$('#edB', ov).value;
      const ps = $$('.pr', ov)
        .map(r => {
          const [a, c] = $$('input', r);
          return {motivo: a.value.trim() || 'Paro', min: +c.value || 0};
        })
        .filter(p => p.min !== 0);
      const targets = $('#edAll', ov).checked ? S.maquinas.map(x => x.id) : [mid];
      mutate(
        () => {
          for (const t of targets) {
            const ne = {};
            if (b !== S.plantilla[ds.getDay()]) ne.base = b;
            if (ps.length) ne.paros = ps;
            if (Object.keys(ne).length) S.calendario[t][d] = ne;
            else delete S.calendario[t][d];
          }
        },
        'Disponibilidad actualizada',
        {
          log: {
            tipo: 'Disponibilidad',
            desc: `${targets.length > 1 ? 'Todas las máquinas' : m.nombre} · ${DOW[ds.getDay()]} ${fd(ds)}: base ${b} min${ps.length ? ', paros ' + ps.map(p => p.motivo + ' ' + p.min + ' min').join(', ') : ', sin paros'} → disponible ${fH(Math.max(0, b - ps.reduce((a, p) => a + p.min, 0)))}`,
            maq: targets.length > 1 ? '' : mid
          }
        }
      );
    }
  });
}

/**
 * Ventana "Dividir orden": parte una orden en dos.
 *   orden original = A cajas;  orden nueva = total − A cajas (justo después, con la OP que se indique y sin
 *   real).
 */
function splitModal(id) {
  const o = S.ordenes.find(x => x.id === id);
  modal({
    title: `Dividir orden ${o.op ? 'OP ' + esc(o.op) : esc(o.ref)}`,
    ok: 'Dividir',
    body: `<div class="frm"><div class="fld"><label>Cajas que quedan en esta orden</label><input class="inp num" id="spA" type="number" value="${Math.round(o.cajas / 2)}"></div>
    <div class="fld"><label>Cajas de la nueva orden</label><input class="inp num" id="spB" type="number" value="${o.cajas - Math.round(o.cajas / 2)}" disabled></div>
    <div class="fld full"><label>OP de la nueva orden (opcional)</label><input class="inp" id="spO"></div></div>`,
    onOpen: ov => {
      $('#spA', ov).oninput = () => ($('#spB', ov).value = n1(o.cajas - (+$('#spA', ov).value || 0)));
    },
    onOk: ov => {
      const a = +$('#spA', ov).value;
      if (!(a > 0 && a < o.cajas)) {
        toast('Cantidad no válida');
        return false;
      }
      mutate(
        () => {
          const b = o.cajas - a;
          o.cajas = a;
          const n = Object.assign(clone(o), {
            id: uid(),
            cajas: b,
            op: $('#spO', ov).value.trim(),
            real: {},
            razon: '',
            vars: undefined
          });
          S.ordenes.splice(S.ordenes.indexOf(o) + 1, 0, n);
        },
        'Orden dividida',
        {
          log: {
            tipo: 'Cantidad',
            desc: `Orden dividida: ${oDesc(o)} ${n0(o.cajas)} cj → ${n0(a)} + ${n0(o.cajas - a)} cj`,
            maq: o.maq
          }
        }
      );
    }
  });
}
