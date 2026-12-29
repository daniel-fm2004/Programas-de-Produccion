/**
 * js/interfaz/eventos.js
 *
 * Todos los manejadores de clic, cambio y teclado. Cada botón tiene un data-act; aquí se decide qué método llama.
 */
'use strict';

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 1. ESCRITURA EN FILTROS Y FORMULARIOS (evento "input")
 *    Se guardan en UI y se redibuja conservando la posición del cursor.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */
// filtro de la pestaña DATOS
document.addEventListener('input', e => {
  if (e.target.id === 'dFilter') {
    UI.dFilter = e.target.value;
    const p = e.target.selectionStart;
    Interfaz.render();
    const n = Util.$('#dFilter');
    if (n) {
      n.focus();
      n.setSelectionRange(p, p);
    }
  }
});
// formulario de variaciones y balanceo (solo actualiza UI.vf; la vista previa se redibuja aparte)
document.addEventListener('input', e => {
  if (UI.tab !== 'var' || !UI.vf) return;
  const t = e.target;
  if (t.dataset.vfmes) {
    const k = t.dataset.vfmes;
    UI.vf.meses = (UI.vf.meses || []).filter(x => x !== k).concat(t.checked ? [k] : []).sort();
    return Interfaz.render();
  }
  if (t.dataset.vbq) {
    const v = Util.parseNum(t.value);
    UI.vf.balQ[t.dataset.vbq] = isNaN(v) ? 0 : v;
    clearTimeout(window._vbq);
    const id = t.dataset.vbq;
    window._vbq = setTimeout(() => Variaciones.vbRefresh(id), 450);
    return;
  }
  if (t.dataset.vf === 'mesImp') {
    // el mes de impacto define el programa donde se carga la variación
    const ym = Variaciones.ymDeNombre(t.value);
    if (ym) UI.vf.meses = [ym];
    UI.vf.mesImp = t.value;
    return Interfaz.render();
  }
  if (t.dataset.vf) {
    UI.vf[t.dataset.vf] = t.value;
    if (['maq', 'ref', 'ops', 'cajas'].includes(t.dataset.vf)) UI.vf.manual = {};
    if (!UI.vf.bal) Variaciones.varFormPreview();
  }
  if (t.dataset.vfm) {
    UI.vf.manual[t.dataset.vfm] = Util.parseNum(t.value) || 0;
    clearTimeout(window._vfm);
    window._vfm = setTimeout(() => {
      const id = t.dataset.vfm,
        pos = t.selectionStart;
      Variaciones.varFormPreview();
      const n = Util.$(`[data-vfm="${id}"]`);
      if (n) {
        n.focus();
        try {
          n.setSelectionRange(pos, pos);
        } catch (_) {}
      }
    }, 600);
  }
});
// recuerda si la tarjeta de tapas está abierta o cerrada
document.addEventListener(
  'toggle',
  e => {
    if (e.target.matches && e.target.matches('details[data-tapaopen]')) UI.tapaOpen = e.target.open;
  },
  true
);
// variaciones: al cambiar la máquina del formulario se redibuja
document.addEventListener('change', e => {
  if (UI.tab === 'var' && UI.vf && e.target.dataset.vf === 'maq') Interfaz.render();
});
// balanceo: activar/desactivar y elegir las máquinas de cada panel
document.addEventListener('change', e => {
  const t = e.target;
  if (UI.tab !== 'var' || !UI.vf) return;
  if (t.dataset.vbon !== undefined) {
    UI.vf.bal = t.checked;
    Interfaz.render();
  } else if (t.dataset.vbm) {
    UI.vf.balM[+t.dataset.vbm] = t.value;
    Variaciones.vbRefresh();
  } else if (t.dataset.vbforce !== undefined) {
    UI.vf.balForce = t.checked;
  } else if (t.dataset.vbq) {
    clearTimeout(window._vbq);
    Variaciones.vbRefresh();
  }
});
// filtros del histórico general de variaciones (listas)
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.vhf && t.tagName === 'SELECT') {
    UI.vhF[t.dataset.vhf] = t.value;
    Interfaz.render();
  }
});
// búsqueda en Ruedas y ciclos (espera a que el usuario termine de escribir)
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.rcf === 'q') {
    UI.rcF.q = t.value;
    clearTimeout(window._rcq);
    window._rcq = setTimeout(() => {
      const p = t.selectionStart;
      Interfaz.render();
      const n = Util.$('[data-rcf="q"]');
      if (n) {
        n.focus();
        try {
          n.setSelectionRange(p, p);
        } catch (_) {}
      }
    }, 300);
  }
});
// búsqueda en el histórico general de variaciones
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.vhf === 'q') {
    UI.vhF.q = t.value;
    clearTimeout(window._vhq);
    window._vhq = setTimeout(() => {
      const p = t.selectionStart;
      Interfaz.render();
      const n = Util.$('[data-vhf="q"]');
      if (n) {
        n.focus();
        try {
          n.setSelectionRange(p, p);
        } catch (_) {}
      }
    }, 350);
  }
});

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 2. CLICS (un solo manejador para toda la aplicación)
 *    Los elementos clicables llevan atributos data-*: data-tab (pestaña), data-act (acción), data-m
 *    (máquina)… Primero se atienden los atributos de navegación (pestaña, filtros, sub-pestañas) y luego, con
 *    un switch, cada acción data-act. Agrupación de acciones:
 *       órdenes          addOrder, addParo, editDay, mvUp, mvDn, split, dup, del, restorePX
 *       indicadores      saXlsx, saVista, saCerrar, saRecalc, segGo, segExp, cdiXlsx
 *       ruedas y ciclos  openRC, rcImp, rcXlsx, rcAdd, rcAddFalt, rcDel, rcRAdd, rcRDel
 *       datos y MOT      meAll, addCatM, motReg, motPadd, motPdel
 *       variaciones      vfClear, vfAuto, vfSave, varExecBal, varAcc, varRej, varExec, varRev,
 *                        varRecalc, varDel, varSee, varHLoff, addVar, delVar, vh…
 *       configuración    addCat, delCat, addMaq, delMaq, mvDxTog
 *       tapas            tapaTog, tapaInit, tapaOff, tapaAddLl, tapaDelLl, tapaDelRef
 *       menú y archivo   saveas, new, meses, goMes, delMes, zpfiles, exportres, logExport,
 *                        logClear, actualizar, deshacerAct, importx, print, reset
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */
/** Descripción corta de una orden para las novedades: "ref 202325 (OP 1234)" o "paro \"Mantenimiento\"". */
const oDesc = o =>
  o.tipo === 'paro' ? `paro "${o.nota || 'Paro programado'}"` : `ref ${o.ref}${o.op ? ' (OP ' + o.op + ')' : ''}`;
/** Posición (1, 2, 3…) de la orden dentro de la secuencia de su máquina. */
const posOf = o => S.ordenes.filter(x => x.maq === o.maq).indexOf(o) + 1;
document.addEventListener('click', e => {
  const t = e.target.closest(
    '[data-act],[data-tab],[data-m].chip,[data-grp],[data-view],[data-alr],[data-vtab],[data-ald],[data-dm],[data-mm],[data-saw],[data-cdiu],[data-cdid],[data-segsev]'
  );
  if (!Util.$('#moreMenu').contains(e.target)) Util.$('#moreMenu').classList.remove('open');
  if (!Util.$('#mesMenu').contains(e.target)) Util.$('#mesMenu').classList.remove('open');
  if (!t) return;
  if (t.dataset.tab) {
    UI.tab = t.dataset.tab;
    Interfaz.render();
    window.scrollTo(0, 0);
    return;
  }
  if (t.classList.contains('chip')) {
    UI.maq = t.dataset.m;
    Interfaz.render();
    return;
  }
  if (t.dataset.grp) {
    UI.groups[t.dataset.grp] = !UI.groups[t.dataset.grp];
    try {
      localStorage.setItem(LKEY + '.cols', JSON.stringify(UI.groups));
    } catch (e) {}
    Interfaz.render();
    return;
  }
  if (t.dataset.view) {
    UI.cview = t.dataset.view;
    Interfaz.render();
    return;
  }
  if (t.dataset.vtab) {
    UI.vtab = t.dataset.vtab;
    Interfaz.render();
    return;
  }
  if (t.dataset.segsev) {
    UI.segSev = t.dataset.segsev;
    Interfaz.render();
    return;
  }
  if (t.dataset.cdiu) {
    UI.cdiU = t.dataset.cdiu;
    Interfaz.render();
    return;
  }
  if (t.dataset.cdid) {
    UI.cdiDet = t.dataset.cdid === '1';
    Interfaz.render();
    return;
  }
  if (t.dataset.saw) {
    UI.saW = t.dataset.saw;
    Interfaz.render();
    return;
  }
  if (t.dataset.dm) {
    UI.dm = t.dataset.dm;
    Interfaz.render();
    return;
  }
  if (t.dataset.mm) {
    UI.mm = t.dataset.mm;
    Interfaz.render();
    return;
  }
  if (t.dataset.ald) {
    const d = +t.dataset.ald,
      A = UI.ali;
    if (A.a === A.b && A.a !== d) {
      const x = A.a;
      A.a = Math.min(x, d);
      A.b = Math.max(x, d);
    } else {
      A.a = A.b = d;
    }
    Interfaz.render();
    return;
  }
  if (t.dataset.alr) {
    const [x, y] = t.dataset.alr.split(',').map(Number);
    UI.ali.a = x;
    UI.ali.b = y;
    Interfaz.render();
    return;
  }
  // ── acciones data-act ──
  const a = t.dataset.act,
    id = t.dataset.id;
  Util.$('#moreMenu').classList.remove('open');
  Util.$('#mesMenu').classList.remove('open');
  switch (a) {
    case 'addOrder':
      return Interfaz.addOrderModal(t.dataset.m);
    case 'cambioModo': {
      const v = t.dataset.v;
      return Estado.mutate(
        () => {
          S.cambioModo = v;
        },
        null,
        {
          log: {
            tipo: 'Configuración',
            desc:
              v === 'excel'
                ? 'Tiempo de cambio: solo corre la fecha de inicio (como el Excel)'
                : 'Tiempo de cambio: consume tiempo de máquina'
          }
        }
      );
    }
    case 'planFuente': {
      const v = t.dataset.v;
      return Estado.mutate(
        () => {
          S.planFuente = v;
        },
        null,
        {
          log: {
            tipo: 'Configuración',
            desc: v === 'app' ? 'Fuente del plan: cálculo de la app' : 'Fuente del plan: Excel mientras no cambie'
          }
        }
      );
    }
    case 'saCandPasar':
      return ScheduleAdherence.saCandPasar(t.dataset.w, t.dataset.modo);
    case 'saOpPasar':
      return ScheduleAdherence.saPasarOp(t.dataset.w);
    case 'saExtraAdd': {
      const sel = Util.$('#saExtraSel'),
        w = t.dataset.w,
        o = sel && S.ordenes.find(x => x.id === sel.value);
      if (!o) return;
      return Estado.mutate(
        () => {
          const c = ScheduleAdherence.saCfg();
          (c.extra[w] = c.extra[w] || []).push(o.id);
        },
        null,
        {
          log: {
            tipo: 'Schedule Adherence',
            desc: `${o.op ? 'OP ' + o.op + ' ' : ''}ref ${o.ref}: agregada como extra a ${w}`
          }
        }
      );
    }
    case 'saExtraDel': {
      const w = t.dataset.w,
        o = S.ordenes.find(x => x.id === id);
      return Estado.mutate(
        () => {
          const c = ScheduleAdherence.saCfg();
          c.extra[w] = (c.extra[w] || []).filter(x => x !== id);
          if (!c.extra[w].length) delete c.extra[w];
        },
        null,
        {log: {tipo: 'Schedule Adherence', desc: `${o ? 'ref ' + o.ref : id}: se quita como extra de ${w}`}}
      );
    }
    case 'saCorteReset': {
      const w = t.dataset.w;
      return Estado.mutate(
        () => {
          delete ScheduleAdherence.saCfg().cortes[w];
        },
        null,
        {log: {tipo: 'Schedule Adherence', desc: `${w}: vuelve al corte automático`}}
      );
    }
    case 'addParo':
      return Interfaz.addParoModal(t.dataset.m);
    case 'restorePX':
      return ImportarExcel.restorePX(t.dataset.m);
    case 'editDay':
      return Interfaz.editDayModal(t.dataset.m, +t.dataset.d);
    case 'mvUp':
      return Movimientos.moveStep(id, -1);
    case 'mvDn':
      return Movimientos.moveStep(id, 1);
    case 'split':
      return Interfaz.splitModal(id);
    case 'dup': {
      const o = S.ordenes.find(x => x.id === id);
      return Estado.mutate(
        () => {
          S.ordenes.splice(
            S.ordenes.indexOf(o) + 1,
            0,
            Object.assign(Util.clone(o), {id: Util.uid(), op: '', real: {}, razon: '', vars: undefined})
          );
        },
        'Orden duplicada',
        {
          log: {
            tipo: 'Secuencia',
            desc: `Orden duplicada: ${oDesc(o)}, ${Util.n0(o.cajas)} cj (posición ${posOf(o) + 1})`,
            maq: o.maq
          }
        }
      );
    }
    case 'del': {
      const o = S.ordenes.find(x => x.id === id);
      return Interfaz.modal({
        title: 'Eliminar orden',
        ok: 'Eliminar',
        body: `¿Eliminar ${o.tipo === 'paro' ? 'el paro' : 'la referencia <b>' + Util.esc(o.ref) + '</b>' + (o.op ? ' (OP ' + Util.esc(o.op) + ')' : '')} de ${Util.esc(Motor.maqById(o.maq).nombre)}? Puede deshacer con Ctrl+Z.`,
        onOk: () => {
          const ds = `Orden eliminada: ${oDesc(o)}, ${Util.n0(o.cajas)} cj (estaba en la posición ${posOf(o)})`;
          Estado.mutate(() => S.ordenes.splice(S.ordenes.indexOf(o), 1), 'Orden eliminada', {
            log: {tipo: 'Secuencia', desc: ds, maq: o.maq}
          });
        }
      });
    }
    case 'saXlsx':
      return ScheduleAdherence.saDownload();
    case 'cdiXlsx':
      return ReporteCdi.cdiDownload();
    case 'calParos':
      return CalendarioParos.calCargar(false);
    case 'calParosOtro':
      return CalendarioParos.calCargar(true);
    case 'varXlsx':
      return Variaciones.varDownload();
    case 'segGo': {
      UI.tab = t.dataset.tab;
      if (t.dataset.maq) UI.maq = t.dataset.maq;
      if (t.dataset.vtab) UI.vtab = t.dataset.vtab;
      window.scrollTo(0, 0);
      return Interfaz.render();
    }
    case 'segExp':
      return Seguimiento.segExplica(t.dataset.m);
    case 'openRC':
      UI.tab = 'rc';
      return Interfaz.render();
    case 'arbol':
      if (UI.tab !== 'arbol') UI.arbPrev = UI.tab;
      UI.tab = 'arbol';
      window.scrollTo(0, 0);
      return Interfaz.render();
    case 'planeCargar':
      return ArbolPerdidas.planeModal();
    case 'rcImp': {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.xlsx,.xls,.xlsm,.csv';
      inp.onchange = () => inp.files[0] && RuedasCiclos.rcImport(inp.files[0]);
      inp.click();
      return;
    }
    case 'rcXlsx':
      return RuedasCiclos.rcDownload();
    case 'rcAdd':
      RuedasCiclos.rcRows().unshift({ref: '', tipo: '', desc: '', frec: '', ciclo: '', rueda: ''});
      RuedasCiclos.rcTouch();
      UI.rcF = {q: '', rueda: '', prog: false};
      return Interfaz.render();
    case 'rcAddFalt': {
      const ya = new Set(RuedasCiclos.rcRows().map(r => RuedasCiclos.rcKey(r.ref)));
      let n = 0;
      for (const o of S.ordenes) {
        if (o.tipo === 'paro') continue;
        const k = RuedasCiclos.rcKey(o.ref);
        if (!k || ya.has(k)) continue;
        ya.add(k);
        const c = Motor.findCat(o.maq, o.ref);
        RuedasCiclos.rcRows().push({ref: k, tipo: '', desc: c ? c.desc : '', frec: '', ciclo: '', rueda: ''});
        n++;
      }
      RuedasCiclos.rcTouch();
      UI.rcF = {q: '', rueda: '', prog: true};
      Util.toast(`${n} referencias agregadas: complete su ciclo${RuedasCiclos.rcHasRueda() ? ' y rueda' : ''}`);
      return Interfaz.render();
    }
    case 'rcDel': {
      const r = RuedasCiclos.rcRows()[+t.dataset.i];
      RuedasCiclos.rcRows().splice(+t.dataset.i, 1);
      RuedasCiclos.rcTouch();
      Estado.addLog('Ciclos', `SKU ${r.ref} eliminado de ${RuedasCiclos.RC_NOM()}`);
      return Interfaz.render();
    }
    case 'rcRAdd': {
      const m = S.maquinas.find(x => x.nombre === t.dataset.m);
      RuedasCiclos.rcReglas(m).push({tipo: 'aumento', rueda: '', nota: ''});
      Estado.persist();
      Estado.setDirty(true);
      return Interfaz.render();
    }
    case 'rcRDel': {
      const m = S.maquinas.find(x => x.nombre === t.dataset.m);
      RuedasCiclos.rcReglas(m).splice(+t.dataset.j, 1);
      Estado.persist();
      Estado.setDirty(true);
      Estado.addLog('Ciclos', `Regla quitada en ${m.nombre}`, m.id);
      return Interfaz.render();
    }
    case 'saVista':
      UI.saVista = t.dataset.v;
      return Interfaz.render();
    case 'saCerrar': {
      const {w} = ScheduleAdherence.saSel();
      return w && ScheduleAdherence.saCerrar(w);
    }
    case 'saRecalc': {
      const {w} = ScheduleAdherence.saSel();
      return w && ScheduleAdherence.saCerrar(w);
    }
    case 'meAll': {
      const v = Util.parseNum(Util.$('#meAll').value);
      if (isNaN(v) || v <= 0) return Util.toast('Indique el %ME');
      const me = v > 1.5 ? v / 100 : v,
        mid = UI.dm;
      return Estado.mutate(() => S.catalogo.filter(c => c.maq === mid).forEach(c => (c.me = me)), '%ME aplicado', {
        log: {
          tipo: 'Datos',
          desc: `${Motor.maqById(mid).nombre}: %ME ${Util.pct(me)} aplicado a todas las referencias`,
          maq: mid
        }
      });
    }
    case 'addCatM':
      return Estado.mutate(
        () => S.catalogo.unshift({ref: '', desc: '', maq: t.dataset.m, velNom: 0, me: 1, conteo: 1, familia: ''}),
        'Referencia agregada'
      );
    case 'motReg': {
      const mid = UI.mm;
      if (t.dataset.r === 'custom') {
        const dd = +Util.$('#regD').value,
          hh = +Util.$('#regH').value;
        if (!(dd >= 1 && dd <= 7 && hh > 0 && hh <= 24)) return Util.toast('Revise días y horas');
        return Mot.motRegimen(mid, dd, hh);
      }
      const [dd, hh] = t.dataset.r.split('x').map(Number);
      return Mot.motRegimen(mid, dd, hh);
    }
    case 'motPadd': {
      const d = +t.dataset.d;
      return Mot.motSet(
        UI.mm,
        d,
        e => {
          e.paros = (e.paros || []).concat([{motivo: 'Paro programado', min: 60}]);
        },
        'paro agregado (60 min)'
      );
    }
    case 'motPdel': {
      const d = +t.dataset.d,
        k = +t.dataset.k;
      return Mot.motSet(
        UI.mm,
        d,
        e => {
          e.paros.splice(k, 1);
          if (!e.paros.length) delete e.paros;
        },
        'paro eliminado'
      );
    }
    case 'vfClear':
      UI.vf = null;
      return Interfaz.render();
    case 'vfAuto':
      UI.vf.manual = {};
      return Variaciones.varFormPreview();
    case 'vfSave':
      return UI.vf && UI.vf.bal ? Variaciones.balSave(t.dataset.est) : Variaciones.varSave(t.dataset.est);
    case 'varExecBal':
      return Variaciones.varExecBal(t.dataset.bid);
    case 'varAcc': {
      const v = S.variaciones.find(x => x.id === id);
      Variaciones.vhEvent(v, 'aceptada', '');
      return Estado.mutate(
        () => {
          v.estado = 'aceptada';
          v.aceptada = 'Sí';
          Variaciones.vhUpsert(v);
        },
        'Variación aceptada',
        {
          log: {
            tipo: 'Variaciones',
            desc: `Variación aceptada: ref ${v.ref} ${(+v.sol > 0 ? '+' : '') + Util.n0(v.sol)} cj`,
            maq: v.maq
          }
        }
      );
    }
    case 'varRej': {
      const v = S.variaciones.find(x => x.id === id);
      Variaciones.vhEvent(v, 'rechazada', '');
      return Estado.mutate(
        () => {
          v.estado = 'rechazada';
          v.aceptada = 'No';
          Variaciones.vhUpsert(v);
        },
        'Variación rechazada',
        {
          log: {
            tipo: 'Variaciones',
            desc: `Variación rechazada: ref ${v.ref} ${(+v.sol > 0 ? '+' : '') + Util.n0(v.sol)} cj`,
            maq: v.maq
          }
        }
      );
    }
    case 'vhTraer':
      return Variaciones.vhTraer(id);
    case 'vhNov':
      return Variaciones.vhNovedad(id);
    case 'vhMeses':
      return Variaciones.vhMeses(id);
    case 'vhOpen':
      UI.vhOpen = UI.vhOpen === id ? null : id;
      return Interfaz.render();
    case 'vhXlsx':
      return Variaciones.vhDownload();
    case 'vhNoAplica': {
      const e = Variaciones.vhAll().find(x => x.id === id);
      if (!e) return;
      e.descartada = e.descartada || {};
      e.descartada[S.mes] = true;
      e.eventos.push({
        t: new Date().toISOString(),
        mes: S.mes,
        tipo: 'novedad',
        detalle: 'Marcada como “no aplica” en el programa de ' + Variaciones.ymName(S.mes),
        delta: 0
      });
      Estado.persist();
      Estado.setDirty(true);
      return Interfaz.render();
    }
    case 'varExec':
      return Variaciones.varExec(id);
    case 'varRev':
      return Variaciones.varRevert(id);
    case 'varRecalc': {
      const v = S.variaciones.find(x => x.id === id);
      const {list} = Variaciones.varCandidates(v.maq, v.ref, v.opsTxt);
      const rp = Variaciones.varReparto(list, +v.sol);
      Variaciones.vhEvent(
        v,
        'repartida',
        rp.regla +
          ' · ' +
          rp.items
            .map(it => {
              const o = S.ordenes.find(x => x.id === it.id);
              return (o.op ? 'OP ' + o.op : 'sin OP') + ' ' + (it.cajas > 0 ? '+' : '') + Util.n0(it.cajas);
            })
            .join(', ')
      );
      return Estado.mutate(
        () => {
          v.reparto = rp.items.map(it => {
            const o = S.ordenes.find(x => x.id === it.id);
            return {id: it.id, op: o.op, maq: o.maq, cajas: it.cajas};
          });
          v.regla = rp.regla;
        },
        'Reparto actualizado',
        {log: {tipo: 'Variaciones', desc: `Reparto recalculado ref ${v.ref}: ${rp.regla}`, maq: v.maq}}
      );
    }
    case 'varDel': {
      const v = id ? S.variaciones.find(x => x.id === id) : S.variaciones[+t.dataset.i];
      if (!v) return;
      if (Variaciones.varEstado(v) === 'ejecutada') return Util.toast('Primero revierta la variación ejecutada');
      Variaciones.vhEvent(
        v,
        'eliminada',
        'Eliminada del programa de ' + Variaciones.ymName(S.mes) + ' (queda en el histórico)'
      );
      return Estado.mutate(() => S.variaciones.splice(S.variaciones.indexOf(v), 1), 'Variación eliminada', {
        log: {tipo: 'Variaciones', desc: `Variación eliminada: ${v.maq} ref ${v.ref} (${v.sol} cj)`, maq: v.maq}
      });
    }
    case 'varSee': {
      if (t.dataset.to === 'var') {
        UI.tab = 'var';
        UI.vtab = 'hist';
        return Interfaz.render();
      }
      UI.varHL = t.dataset.vid ? {vid: t.dataset.vid} : {dia: t.dataset.dia};
      UI.tab = t.dataset.to;
      UI.maq = 'ALL';
      Interfaz.render();
      setTimeout(() => {
        const el = document.querySelector('tr.varhl, tr.gvhl');
        if (el) el.scrollIntoView({block: 'center', behavior: 'smooth'});
      }, 80);
      return;
    }
    case 'varHLoff':
      UI.varHL = null;
      return Interfaz.render();
    case 'addVar':
      return Estado.mutate(
        () =>
          S.variaciones.push({
            id: Util.uid('v'),
            fecha: Util.dkey(new Date()),
            maq: UI.maq !== 'ALL' ? UI.maq : S.maquinas[0].id,
            ref: '',
            desc: '',
            ini: 0,
            sol: 0,
            real: '',
            mesSol: MESES_C[new Date().getMonth()],
            mesImp: MESES_C[Estado.mesRef().getMonth()],
            solicita: 'SNP',
            causa: '',
            aceptada: ''
          }),
        'Variación agregada',
        {log: {tipo: 'Variaciones', desc: 'Nueva variación registrada'}}
      );
    case 'delVar': {
      const v = S.variaciones[+t.dataset.i];
      return Estado.mutate(() => S.variaciones.splice(+t.dataset.i, 1), 'Variación eliminada', {
        log: {
          tipo: 'Variaciones',
          desc: `Variación eliminada: ${v.maq} ref ${v.ref} (solicitado ${v.sol} cj)`,
          maq: v.maq
        }
      });
    }
    case 'addCat':
      return Estado.mutate(
        () => {
          S.catalogo.unshift({
            ref: '',
            desc: '',
            maq: UI.maq !== 'ALL' ? UI.maq : S.maquinas[0].id,
            me: 0.6,
            velNom: 120,
            conteo: 1300,
            familia: ''
          });
          UI.catFilter = '';
        },
        'Fila agregada al catálogo',
        {log: {tipo: 'Configuración', desc: 'Nueva fila en el catálogo de referencias'}}
      );
    case 'delCat': {
      const c = S.catalogo[+t.dataset.i];
      if (S.ordenes.some(o => o.ref === c.ref && o.maq === c.maq))
        return Util.toast('La referencia está en uso en el programa');
      return Estado.mutate(() => S.catalogo.splice(+t.dataset.i, 1), 'Referencia eliminada', {
        log: {tipo: 'Configuración', desc: `Referencia ${c.ref} eliminada del catálogo de ${c.maq}`, maq: c.maq}
      });
    }
    case 'addMaq':
      if (LineaNegocio.esGeneral()) return LineaNegocio.lnAddMaq();
      return Estado.mutate(
        () => {
          const n = S.maquinas.length + 1;
          const id = 'K' + n;
          S.maquinas.push({
            id,
            nombre: 'KOALA ' + n,
            color: ['#4b27db', '#0d9488', '#7c3aed', '#c2410c', '#0369a1'][(n - 1) % 5],
            mismaRef: 0,
            cambioDef: 480,
            zpNombre: ''
          });
          S.calendario[id] = {};
          S.matriz[id] = {};
        },
        'Máquina agregada',
        {log: {tipo: 'Configuración', desc: 'Máquina agregada'}}
      );
    case 'delMaq': {
      const m = S.maquinas[+t.dataset.i];
      if (S.ordenes.some(o => o.maq === m.id)) return Util.toast('La máquina tiene órdenes programadas');
      return Estado.mutate(() => S.maquinas.splice(+t.dataset.i, 1), 'Máquina eliminada', {
        log: {tipo: 'Configuración', desc: 'Máquina eliminada: ' + m.nombre}
      });
    }
    case 'saveas':
      return Archivo.saveFile(true);
    case 'new':
      return Estado.newMonthModal();
    case 'meses':
      return Estado.monthsModal();
    case 'fidInfo':
      return Movimientos.fidInfo(t.dataset.m, t.dataset.fid);
    case 'mvDxTog':
      UI.mvDx = UI.mvDx === false ? true : false;
      return Interfaz.render();
    case 'tapaTog': {
      const on = !Movimientos.tapaOn();
      return Estado.mutate(
        () => {
          S.tapa.on = on;
        },
        on ? 'Control de tapas visible' : 'Control de tapas oculto (sin alertas)',
        {log: {tipo: 'Tapas', desc: on ? 'Control de tapas activado' : 'Control de tapas desactivado'}}
      );
    }
    case 'tapaInit':
      return Estado.mutate(
        () => {
          S.tapa = Movimientos.tapaNew();
        },
        'Control de tapas activado',
        {log: {tipo: 'Tapas', desc: 'Control de tapas activado'}}
      );
    case 'tapaOff':
      return Interfaz.modal({
        title: 'Quitar control de tapas',
        ok: 'Quitar',
        body: 'Se borran el inventario inicial, las llegadas y la lista de referencias con tapa de este mes.',
        onOk: () =>
          Estado.mutate(
            () => {
              delete S.tapa;
            },
            'Control de tapas retirado',
            {log: {tipo: 'Tapas', desc: 'Control de tapas retirado'}}
          )
      });
    case 'tapaAddLl':
      return Estado.mutate(
        () => {
          const d = Motor.dayStart(Math.max(0, Math.min(S.dias - 1, Cumplimiento.corteIdx() + 2)));
          const iso = Util.toLocalISO(d).slice(0, 10);
          S.tapa.llegadas.push({id: Util.uid(), llega: iso, desde: iso, cant: 0, nota: ''});
        },
        null,
        {log: {tipo: 'Tapas', desc: 'Nueva llegada de tapas'}}
      );
    case 'tapaDelLl': {
      const l = S.tapa.llegadas[+t.dataset.i];
      return Estado.mutate(
        () => {
          S.tapa.llegadas.splice(+t.dataset.i, 1);
        },
        'Llegada eliminada',
        {log: {tipo: 'Tapas', desc: `Llegada eliminada: ${l.llega || '—'} · ${Util.n0(l.cant)}`}}
      );
    }
    case 'tapaDelRef': {
      const r = t.dataset.r;
      return Estado.mutate(
        () => {
          S.tapa.refs = S.tapa.refs.filter(x => x !== r);
        },
        null,
        {log: {tipo: 'Tapas', desc: `Ref ${r} ya no lleva tapa`}}
      );
    }
    case 'goMes':
      return Estado.switchMonth(t.dataset.k);
    case 'delMes':
      return Estado.deleteMonth(t.dataset.k);
    case 'zpfiles':
      return DatosSap.zpFilesModal();
    case 'exportres':
      return ExportarExcel.exportExcel().catch(err => {
        console.error(err);
        Util.toast('Error al exportar: ' + err.message, 5000);
      });
    case 'logExport':
      return Novedades.exportLog();
    case 'logClear':
      return Interfaz.modal({
        title: 'Limpiar historial',
        ok: 'Limpiar',
        body: `Se borrarán las ${S.log.length} novedades de ${Util.esc(Estado.mesNombre(S.mes))}. Le recomiendo exportarlas antes.`,
        onOk: () => {
          S.log = [];
          Estado.addLog('General', 'Historial de novedades limpiado');
          Estado.persist();
          Estado.setDirty(true);
          Interfaz.render();
        }
      });
    case 'actualizar':
      return ImportarExcel.actualizarDesdeExcel();
    case 'deshacerAct':
      return ImportarExcel.deshacerActualizacion();
    case 'importx':
    case 'lnImp':
      Util.$('#fileX').value = '';
      return Util.$('#fileX').click();
    case 'print':
      return window.print();
    case 'reset':
      return Interfaz.modal({
        title: 'Restablecer noviembre',
        ok: 'Restablecer',
        body:
          'Se reemplazará <b>Noviembre 2026</b> por los datos iniciales (' +
          (LINE.xlsm ? 'archivo original del programa' : 'ZP11N del 20/11') +
          '). Los demás meses no se tocan.',
        onOk: () => {
          Estado.addMonth(Util.clone(SEED));
          Estado.addLog('Programa', 'Noviembre restablecido con el archivo original');
          Estado.persist();
          Util.toast('Noviembre restablecido');
        }
      });
  }
});

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 3. CAMBIOS EN CAMPOS EDITABLES (evento "change")
 *    Cada campo editable lleva un atributo que dice qué dato cambia; el cambio se aplica con mutate()
 *    (Deshacer + novedad + guardado). Campos principales:
 *       data-op / data-rz          OP y razón de una orden
 *       data-san1 / data-san2      nivel 1 y 2 del árbol de pérdidas del S.A (SA_ARBOL)
 *       data-rc + data-d           real digitado de una orden en un día (acepta fórmulas en Tampones)
 *       data-kpi / data-fam        máquina en indicadores / familia
 *       data-tp, data-tpl          parámetros y llegadas de tapas
 *       data-f + data-id           campos de una orden en Movimientos (ref, cajas, cambio, tipo…)
 *       data-var, data-vol, data-iop   variaciones, volumen (SR/FC) e IOP
 *       data-mot…                  días, minutos y paros del MOT
 *       data-cat, data-mx, data-mqf    catálogo, matriz de cambios y parámetros de máquina
 *       ids de la pestaña S.A y Cumplimiento: meta, regla, día y hora de corte, fuente de fechas, corte, alcance
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */
document.addEventListener('change', e => {
  const t = e.target;
  if (LineaNegocio.esGeneral() && LineaNegocio.lnCambio(t)) return; // identidad y máquinas de la línea de negocio
  if (t.id === 'logTipo' || t.id === 'logMaq') {
    UI.logF[t.id === 'logTipo' ? 'tipo' : 'maq'] = t.value;
    return Interfaz.render();
  }
  if (t.dataset.op !== undefined) {
    const o = S.ordenes.find(x => x.id === t.dataset.op);
    const v = t.value.trim(),
      old = o.op;
    if (v && S.ordenes.some(x => x.op === v && x.id !== o.id))
      Util.toast('⚠ La OP ' + v + ' ya está asignada a otra orden', 3500);
    return Estado.mutate(() => (o.op = v), v ? 'OP ' + v + ' asignada' : 'OP retirada', {
      log: {tipo: 'OP', desc: `#${posOf(o)} ref ${o.ref}: OP ${old || '(sin OP)'} → ${v || '(sin OP)'}`, maq: o.maq}
    });
  }
  if (t.dataset.san1 !== undefined || t.dataset.san2 !== undefined) {
    const id = t.dataset.san1 ?? t.dataset.san2,
      o = S.ordenes.find(x => x.id === id),
      n1 = t.dataset.san1 !== undefined;
    return Estado.mutate(
      () => {
        if (n1) {
          // al cambiar el nivel 1 se limpia el nivel 2 si ya no pertenece a ese nivel 1
          const L = (SA_ARBOL.find(x => x[0] === t.value) || [null, []])[1];
          if (o.n2 && !L.some(x => x[0] === o.n2)) o.n2 = '';
          o.n1 = t.value;
        } else o.n2 = t.value;
      },
      null,
      {log: {tipo: 'Razones', desc: `${oDesc(o)}: S.A nivel ${n1 ? 1 : 2} "${t.value || '—'}"`, maq: o.maq}}
    );
  }
  if (t.dataset.rz !== undefined) {
    const o = S.ordenes.find(x => x.id === t.dataset.rz);
    return Estado.mutate(() => (o.razon = t.value), null, {
      noRender: UI.tab === 'gantt',
      log: {tipo: 'Razones', desc: `${oDesc(o)}: razón de incumplimiento "${t.value || '—'}"`, maq: o.maq}
    });
  }
  // real digitado: número o fórmula; vacío = volver a la fuente automática (ZP11N / Excel)
  if (t.dataset.rc !== undefined) {
    const o = S.ordenes.find(x => x.id === t.dataset.rc),
      d = +t.dataset.d;
    const v = t.value.trim();
    const old = C.ord[o.id].realC[d];
    const fx = v !== '' && Util.isFormula(v),
      nv = v === '' ? null : fx ? Util.evalFormula(v) : Util.parseNum(v);
    if (v !== '' && isNaN(nv)) {
      Util.toast(fx ? 'No se pudo calcular la fórmula: ' + v : 'Valor no válido');
      Interfaz.render();
      return;
    }
    return Estado.mutate(
      () => {
        if (v === '') {
          delete o.real[d];
          if (o.realF) delete o.realF[d];
        } else {
          o.real[d] = Math.round(nv * 1000) / 1000;
          if (fx) {
            o.realF = o.realF || {};
            o.realF[d] = v.replace(/^=/, '');
          } else if (o.realF) delete o.realF[d];
        }
      },
      null,
      {
        log: {
          tipo: 'Producción real',
          desc: `${oDesc(o)} · ${Util.fd(Motor.dayStart(d))}: ${Util.n1(old) || '0'} → ${v === '' ? '(vacío, toma ZP11N)' : fx ? v.replace(/^=/, '') + ' = ' + Util.n1(nv) : v} cj`,
          maq: o.maq
        }
      }
    );
  }
  if (t.dataset.fam) {
    const m = Motor.maqById(t.dataset.fam),
      v = t.value.trim().toUpperCase(),
      old = Interfaz.famOf(m);
    if (!v || v === old) return Interfaz.render();
    return Estado.mutate(
      () => {
        m.familia = v;
      },
      null,
      {log: {tipo: 'Indicadores', desc: `${m.nombre}: familia ${old} → ${v}`}}
    );
  }
  if (t.dataset.balm) {
    const n = t.dataset.balm;
    WS.balMaqs = RuedasCiclos.balNames()
      .filter(x => Util.normName(x) !== Util.normName(n))
      .concat(t.checked ? [n] : []);
    Estado.persist();
    Estado.setDirty(true);
    Estado.addLog('Ciclos', `${n} ${t.checked ? 'se puede' : 'ya no se puede'} balancear`);
    return Interfaz.render();
  }
  if (t.dataset.rcr) {
    const [mn, j] = t.dataset.rcr.split('|');
    const m = S.maquinas.find(x => x.nombre === mn);
    const x = RuedasCiclos.rcReglas(m)[+j];
    const old = x[t.dataset.k];
    x[t.dataset.k] = t.value.trim();
    Estado.persist();
    Estado.setDirty(true);
    Estado.addLog('Ciclos', `Regla de ${mn}: ${t.dataset.k} ${old || '—'} → ${t.value.trim() || '—'}`, m.id);
    return Interfaz.render();
  }
  if (t.dataset.rce) {
    const r = RuedasCiclos.rcRows()[+t.dataset.rce],
      k = t.dataset.k,
      old = r[k];
    r[k] = k === 'ref' ? RuedasCiclos.rcKey(t.value) : t.value.trim();
    RuedasCiclos.rcTouch();
    Estado.addLog('Ciclos', `SKU ${r.ref}: ${k} ${old || '—'} → ${r[k] || '—'}`);
    return;
  }
  if (t.dataset.rcf && t.dataset.rcf !== 'q') {
    UI.rcF[t.dataset.rcf] = t.type === 'checkbox' ? t.checked : t.value;
    return Interfaz.render();
  }
  if (t.dataset.kpi) {
    const m = Motor.maqById(t.dataset.kpi),
      on = t.checked;
    return Estado.mutate(
      () => {
        m.kpi = on;
      },
      `${m.nombre} ${on ? 'afecta' : 'ya no afecta'} los indicadores`,
      {
        log: {
          tipo: 'Indicadores',
          desc: `${m.nombre}: ${on ? 'incluida en' : 'excluida de'} CVP, Schedule Adherence y seguimiento`
        }
      }
    );
  }
  if (t.dataset.tapa !== undefined) {
    const r = t.dataset.tapa,
      on = t.checked;
    return Estado.mutate(
      () => {
        const L = (S.tapa.refs = S.tapa.refs || []);
        if (on && !L.includes(r)) L.push(r);
        if (!on) S.tapa.refs = L.filter(x => x !== r);
      },
      null,
      {log: {tipo: 'Tapas', desc: `Ref ${r} ${on ? 'lleva' : 'no lleva'} tapa`}}
    );
  }
  if (t.id === 'tapaAddRef') {
    const r = t.value;
    if (!r) return;
    return Estado.mutate(
      () => {
        if (!S.tapa.refs.includes(r)) S.tapa.refs.push(r);
      },
      null,
      {log: {tipo: 'Tapas', desc: `Ref ${r} lleva tapa`}}
    );
  }
  if (t.dataset.tp) {
    const k = t.dataset.tp,
      n = Movimientos.tpNum(t.value);
    if (isNaN(n)) return Interfaz.render();
    const v = k === 'merma' ? n / 100 : n,
      old = S.tapa[k];
    return Estado.mutate(
      () => {
        S.tapa[k] = v;
      },
      null,
      {
        log: {
          tipo: 'Tapas',
          desc: `${{inicial: 'Inventario inicial', porCaja: 'Tapas por caja', merma: 'Merma', undsTapa: 'Unidades por tapa'}[k]}: ${old ?? '—'} → ${t.value}`
        }
      }
    );
  }
  if (t.dataset.tpl !== undefined) {
    const l = S.tapa.llegadas[+t.dataset.tpl],
      k = t.dataset.k;
    let v = t.value.trim();
    if (k === 'cant') {
      v = Movimientos.tpNum(v);
      if (isNaN(v)) return Interfaz.render();
    }
    const old = l[k];
    return Estado.mutate(
      () => {
        l[k] = v;
        if (k === 'llega' && (!l.desde || l.desde < v)) l.desde = v;
      },
      null,
      {log: {tipo: 'Tapas', desc: `Llegada ${l.llega || ''}: ${k} ${old || '—'} → ${v || '—'}`}}
    );
  }
  if (t.dataset.f && t.dataset.id) {
    const o = S.ordenes.find(x => x.id === t.dataset.id),
      f = t.dataset.f;
    let v = t.value;
    const lbl =
      {
        cajas: 'cajas',
        horas: 'horas de paro',
        cambio: 'cambio (min)',
        tipo: 'tipo',
        ref: 'referencia',
        op: 'OP',
        nota: 'nota'
      }[f] || f;
    const old = f === 'tipo' ? (TIPOS.find(x => x[0] === o.tipo) || [])[1] : (o[f] ?? '');
    const nv = f === 'tipo' ? (TIPOS.find(x => x[0] === v) || [])[1] : v;
    const tipo =
      f === 'cajas' || f === 'horas' ? 'Cantidad' : f === 'op' ? 'OP' : f === 'ref' ? 'Secuencia' : 'Secuencia';
    return Estado.mutate(
      () => {
        if (f === 'cajas' || f === 'horas') {
          const n = Util.parseNum(v);
          if (!isNaN(n)) o[f] = n;
        } else if (f === 'cambio') {
          if (v.trim() === '') delete o.cambio;
          else {
            const n = Util.parseNum(v);
            if (!isNaN(n)) o.cambio = n;
          }
        } else if (f === 'tipo') {
          if (v === 'paro') {
            o.horas = o.horas || 8;
            o.nota = o.nota || 'Paro programado';
          } else if (o.tipo === 'paro') {
            o.ref = S.catalogo.find(c => c.maq === o.maq)?.ref || '';
            o.cajas = o.cajas || 0;
          }
          o.tipo = v;
        } else o[f] = typeof v === 'string' ? v.trim() : v;
      },
      null,
      {
        log: {
          tipo,
          desc: `#${posOf(o)} ${o.tipo === 'paro' ? 'paro' : 'ref ' + (f === 'ref' ? old : o.ref)}${o.op ? ' (OP ' + o.op + ')' : ''}: ${lbl} ${old === '' ? '(vacío)' : old} → ${nv === '' ? '(automático)' : nv}`,
          maq: o.maq
        }
      }
    );
  }
  if (t.dataset.var !== undefined) {
    const v = S.variaciones[+t.dataset.var],
      k = t.dataset.k,
      old = v[k];
    return Estado.mutate(
      () => {
        v[k] = ['ini', 'sol', 'real'].includes(k) ? (t.value.trim() === '' ? '' : Util.parseNum(t.value)) : t.value;
      },
      null,
      {
        log: {
          tipo: 'Variaciones',
          desc: `Variación ${+t.dataset.var + 1} (${v.maq} ref ${v.ref || '—'}): ${k} ${old === '' || old == null ? '(vacío)' : old} → ${t.value || '(vacío)'}`,
          maq: S.maquinas.some(m => m.id === v.maq) ? v.maq : ''
        }
      }
    );
  }
  if (t.dataset.vol) {
    const mid = t.dataset.vol,
      k = t.dataset.k;
    return Estado.mutate(
      () => {
        S.volMaq = S.volMaq || {};
        const V = (S.volMaq[mid] = S.volMaq[mid] || {});
        if (k === 'lbl') V.lbl = t.value.trim();
        else {
          const x = Util.parseNum(t.value);
          V[k] = isNaN(x) || t.value.trim() === '' ? null : Math.round(x * 1e6);
        }
      },
      null,
      {
        log: {
          tipo: 'Configuración',
          desc: `${k === 'lbl' ? 'Referencia del SR' : k.toUpperCase()} de ${Motor.maqById(mid).nombre} → ${t.value}${k === 'lbl' ? '' : ' MM und'}`,
          maq: mid
        }
      }
    );
  }
  if (t.dataset.iop) {
    return Estado.mutate(
      () => {
        S.iop[t.dataset.iop][t.dataset.k] = Util.parseNum(t.value);
      },
      null,
      {log: {tipo: 'Configuración', desc: `${t.dataset.k.toUpperCase()} de ${t.dataset.iop} → ${t.value}`}}
    );
  }
  if (t.dataset.g) {
    const k = t.dataset.g;
    return Estado.mutate(
      () => {
        if (k === 'dias') S.dias = Math.max(7, Math.min(62, +t.value || 32));
        else if (k === 'inicio') {
          if (Util.parseLocal(t.value)) S.inicio = t.value;
        } else S[k] = t.value;
      },
      null,
      {log: {tipo: 'Configuración', desc: `General: ${k} → ${t.value}`}}
    );
  }
  if (t.dataset.pl)
    return Estado.mutate(() => (S.plantilla[+t.dataset.pl] = Math.max(0, Math.min(1440, +t.value || 0))), null, {
      log: {tipo: 'Disponibilidad', desc: `Plantilla ${DOW[+t.dataset.pl]}: ${t.value} min`}
    });
  if (t.dataset.mq) {
    const m = S.maquinas[+t.dataset.mq],
      k = t.dataset.k,
      old = m[k];
    return Estado.mutate(
      () => {
        if (k === 'id') {
          const old = m.id,
            nw = t.value.trim().toUpperCase();
          if (!nw || S.maquinas.some(x => x.id === nw)) return;
          S.ordenes.forEach(o => {
            if (o.maq === old) o.maq = nw;
          });
          S.catalogo.forEach(c => {
            if (c.maq === old) c.maq = nw;
          });
          S.calendario[nw] = S.calendario[old];
          delete S.calendario[old];
          S.matriz[nw] = S.matriz[old];
          delete S.matriz[old];
          Object.values(S.iop).forEach(x => (x.maqs = (x.maqs || []).map(y => (y === old ? nw : y))));
          m.id = nw;
        } else if (['cambioFam', 'cambioRef'].includes(k)) m[k] = t.value === '' ? null : Math.max(0, +t.value || 0);
        else m[k] = ['mismaRef', 'cambioDef'].includes(k) ? +t.value || 0 : t.value;
      },
      null,
      {log: {tipo: 'Configuración', desc: `Máquina ${m.nombre}: ${k} ${old} → ${t.value}`, maq: m.id}}
    );
  }
  if (t.dataset.motd !== undefined) {
    const d = +t.dataset.motd,
      mid = UI.mm,
      on = t.checked;
    return Mot.motSet(
      mid,
      d,
      e => {
        if (on) {
          e.base = e.prevBase != null ? e.prevBase : S.plantilla[Motor.dayStart(d).getDay()] || 1440;
          delete e.prevBase;
          if (e.base === S.plantilla[Motor.dayStart(d).getDay()]) delete e.base;
        } else {
          e.prevBase = Motor.dayBase(mid, d) || 1440;
          e.base = 0;
        }
      },
      on ? 'día activado' : 'día desactivado (0 min)'
    );
  }
  if (t.dataset.motb !== undefined) {
    const d = +t.dataset.motb,
      v = Math.max(0, Math.min(1440, Math.round(Util.parseNum(t.value) || 0)));
    return Mot.motSet(
      UI.mm,
      d,
      e => {
        e.base = v;
      },
      `MOT ${v} min`
    );
  }
  // hora de inicio del día productivo (pestaña MOT y Configuración, formato 24 h)
  if (t.dataset.motini !== undefined) return Mot.setInicioHora(t.value);
  if (t.dataset.ginid !== undefined) return Mot.setInicioFecha(t.value);
  if (t.dataset.motpm !== undefined) {
    const d = +t.dataset.motpm,
      k = +t.dataset.k;
    return Mot.motSet(
      UI.mm,
      d,
      e => {
        e.paros[k].motivo = t.value.trim();
      },
      `motivo de paro: ${t.value.trim()}`
    );
  }
  if (t.dataset.motpn !== undefined) {
    const d = +t.dataset.motpn,
      k = +t.dataset.k,
      v = Math.round(Util.parseNum(t.value) || 0);
    return Mot.motSet(
      UI.mm,
      d,
      e => {
        e.paros[k].min = v;
      },
      `paro de ${v} min`
    );
  }
  if (t.id === 'campoFamilia') {
    const v = t.value.trim() || 'FID';
    return Estado.mutate(
      () => {
        S.campoFamilia = v;
      },
      null,
      {log: {tipo: 'Configuración', desc: `Columna de familia para los cambios: ${v}`}}
    );
  }
  if (t.dataset.mqf) {
    const m = Motor.maqById(UI.dm),
      k = t.dataset.mqf,
      v = ['cambioDef', 'mismaRef'].includes(k) ? Math.max(0, +t.value || 0) : t.value.trim();
    return Estado.mutate(
      () => {
        m[k] = v;
      },
      null,
      {log: {tipo: 'Datos', desc: `${m.nombre}: ${k} → ${v}`, maq: m.id}}
    );
  }
  if (t.dataset.catx !== undefined) {
    const c = S.catalogo[+t.dataset.catx],
      k = t.dataset.xk,
      old = c.x ? c.x[k] : null;
    const raw = t.value.trim();
    const n = Util.parseNum(raw);
    const v = raw === '' ? null : /^-?[\d.,]+$/.test(raw) && !isNaN(n) ? n : raw;
    return Estado.mutate(
      () => {
        c.x = c.x || {};
        if (v == null) delete c.x[k];
        else c.x[k] = v;
      },
      null,
      {
        log: {
          tipo: 'Datos',
          desc: `${c.ref} (${Motor.maqById(c.maq) ? Motor.maqById(c.maq).nombre : c.maq}): ${k} ${old ?? '—'} → ${v ?? '—'}`,
          maq: c.maq
        }
      }
    );
  }
  // %ME o velocidad real: ME = %ME ÷ 100, o ME = velocidad real ÷ velocidad nominal
  if (t.dataset.cat && ['mePct', 'velReal'].includes(t.dataset.k)) {
    const c = S.catalogo[+t.dataset.cat],
      k = t.dataset.k,
      v = Util.parseNum(t.value);
    if (isNaN(v)) return Interfaz.render();
    return Estado.mutate(
      () => {
        if (k === 'mePct') c.me = v / 100;
        else c.me = c.velNom ? v / c.velNom : 1;
      },
      null,
      {
        log: {
          tipo: 'Datos',
          desc: `${Motor.maqById(c.maq).nombre} ref ${c.ref}: ${k === 'mePct' ? '%ME ' + t.value + ' %' : 'vel. real ' + t.value} → vel. real ${Util.n1(c.velNom * c.me)}`,
          maq: c.maq
        }
      }
    );
  }
  if (t.dataset.cat) {
    const c = S.catalogo[+t.dataset.cat],
      k = t.dataset.k,
      old = c[k];
    return Estado.mutate(
      () => {
        c[k] = ['me', 'velNom', 'conteo'].includes(k) ? Util.parseNum(t.value) || 0 : t.value.trim();
        if (k === 'me' && c.me > 1.5) c.me = c.me / 100;
      },
      null,
      {
        log: {
          tipo: 'Configuración',
          desc: `Catálogo ${c.maq} ref ${c.ref || '(nueva)'}: ${k} ${old} → ${t.value}`,
          maq: c.maq
        }
      }
    );
  }
  if (t.dataset.mx) {
    const [fa, fb] = t.dataset.k.split('>');
    return Estado.mutate(
      () => {
        const mm = (S.matriz[t.dataset.mx] = S.matriz[t.dataset.mx] || {});
        if (t.value.trim() === '') delete mm[t.dataset.k];
        else {
          const n = Util.parseNum(t.value);
          if (!isNaN(n)) mm[t.dataset.k] = Math.round(n * 60);
        }
      },
      null,
      {
        log: {
          tipo: 'Configuración',
          desc: `Matriz de cambios ${t.dataset.mx}: ${fa} → ${fb} = ${t.value || 'por defecto'} h`,
          maq: t.dataset.mx
        }
      }
    );
  }
  if (t.id === 'aliA' || t.id === 'aliB') {
    const d = Util.parseLocal(t.value);
    if (d) {
      const i = Math.max(0, Math.min(S.dias - 1, ExportarExcel.dayIdxOfDate(d)));
      if (t.id === 'aliA') {
        UI.ali.a = i;
        if (UI.ali.b < i) UI.ali.b = i;
      } else {
        UI.ali.b = i;
        if (UI.ali.a > i) UI.ali.a = i;
      }
    }
    return Interfaz.render();
  }
  if (t.dataset.aliadd !== undefined) {
    if (t.value) {
      (UI.ali.extra[t.dataset.aliadd] = UI.ali.extra[t.dataset.aliadd] || []).push(t.value);
    }
    return Interfaz.render();
  }
  if (t.id === 'saMeta') {
    const v = Util.parseNum(t.value);
    if (isNaN(v) || v <= 0 || v > 100) return Interfaz.render();
    const c = ScheduleAdherence.saCfg(),
      old = ScheduleAdherence.saMeta();
    return Estado.mutate(
      () => {
        c.meta = v / 100;
      },
      null,
      {log: {tipo: 'Configuración', desc: `Meta S.A: ${Util.pct(old)} → ${Util.pct(v / 100)}`}}
    );
  }
  if (t.dataset.samv) {
    const o = S.ordenes.find(x => x.id === t.dataset.samv),
      v = t.value;
    return Estado.mutate(
      () => {
        const c = ScheduleAdherence.saCfg();
        if (v) c.mover[o.id] = v;
        else delete c.mover[o.id];
        for (const k in c.extra) c.extra[k] = c.extra[k].filter(x => x !== o.id); // una orden movida deja de ser extra
      },
      null,
      {
        log: {
          tipo: 'Schedule Adherence',
          desc: `${o.op ? 'OP ' + o.op + ' ' : ''}ref ${o.ref}: ${v ? 'cuenta solo en ' + v : 'semana automática'}`
        }
      }
    );
  }
  if (t.id === 'saCorteW') {
    const w = t.dataset.w,
      v = t.value;
    return Estado.mutate(
      () => {
        if (v) ScheduleAdherence.saCfg().cortes[w] = v;
        else delete ScheduleAdherence.saCfg().cortes[w];
      },
      null,
      {log: {tipo: 'Schedule Adherence', desc: `${w}: producción incluida hasta ${v || 'corte automático'}`}}
    );
  }
  if (t.dataset.saoff) {
    const o = S.ordenes.find(x => x.id === t.dataset.saoff),
      on = t.checked;
    return Estado.mutate(
      () => {
        if (on) delete o.saOff;
        else o.saOff = true;
      },
      null,
      {
        log: {
          tipo: 'Schedule Adherence',
          desc: `${o.op ? 'OP ' + o.op : ''} ref ${o.ref}: ${on ? 'vuelve a contar' : 'no cuenta'} en el S.A`
        }
      }
    );
  }
  if (t.id === 'saCandTodas') {
    Util.$$('[data-sacand]').forEach(x => (x.checked = t.checked));
    return;
  }
  if (t.id === 'saRegla' || t.id === 'saDow' || t.id === 'saHora' || t.id === 'saPrev') {
    const c = ScheduleAdherence.saCfg();
    const k = {saRegla: 'regla', saDow: 'dow', saHora: 'hora', saPrev: 'previsto'}[t.id];
    return Estado.mutate(
      () => {
        c[k] = k === 'regla' || k === 'previsto' ? t.value : +t.value;
      },
      null,
      {
        log: {
          tipo: 'Configuración',
          desc:
            'Schedule Adherence: ' +
            (k === 'regla' || k === 'previsto'
              ? (k === 'previsto' ? 'fechas previstas: ' : 'criterio ') + t.selectedOptions[0].text
              : 'corte ' + SA_DOW[c.dow] + ' ' + Util.pad(c.hora) + ':00')
        }
      }
    );
  }
  if (t.id === 'fuenteFechas')
    return Estado.mutate(
      () => {
        S.fuenteFechas = t.value;
      },
      null,
      {log: {tipo: 'Configuración', desc: 'Fechas reales: ' + t.selectedOptions[0].text}}
    );
  if (t.id === 'cvpNeto')
    return Estado.mutate(
      () => {
        S.cvpNeto = t.checked;
      },
      null,
      {
        log: {
          tipo: 'Configuración',
          desc: 'CVP: ' + (t.checked ? 'restar' : 'no restar') + ' reversiones (negativos) de la ZP11N'
        }
      }
    );
  if (t.id === 'corte') {
    UI.corte = t.value;
    return Interfaz.render();
  }
  if (t.id === 'alcance') {
    UI.alcance = t.value;
    return Interfaz.render();
  }
});

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 4. OTROS EVENTOS: búsqueda en el catálogo, calendarios abiertos, fórmulas y teclado
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */
document.addEventListener('input', e => {
  if (e.target.id === 'catFilter') {
    UI.catFilter = e.target.value;
    clearTimeout(window._cf);
    window._cf = setTimeout(() => {
      Interfaz.render();
      const f = Util.$('#catFilter');
      f.focus();
      f.setSelectionRange(f.value.length, f.value.length);
    }, 250);
  }
  if (e.target.id === 'logQ') {
    UI.logF.q = e.target.value;
    clearTimeout(window._lq);
    window._lq = setTimeout(() => {
      Interfaz.render();
      const f = Util.$('#logQ');
      f.focus();
      f.setSelectionRange(f.value.length, f.value.length);
    }, 250);
  }
});
// recuerda qué calendarios de capacidad están abiertos en Movimientos
document.addEventListener(
  'toggle',
  e => {
    if (e.target.dataset && e.target.dataset.cal) {
      UI.calOpen = UI.calOpen || {};
      UI.calOpen[e.target.dataset.cal] = e.target.open;
    }
  },
  true
);
// celda con fórmula (Tampones): al entrar muestra la fórmula; al salir sin cambiarla, vuelve a mostrar el resultado
document.addEventListener('focusin', e => {
  const t = e.target;
  if (t.dataset && t.dataset.fx) {
    t.value = t.dataset.fx;
    t.select();
  }
});
document.addEventListener('focusout', e => {
  const t = e.target;
  if (t.dataset && t.dataset.fx && t.value === t.dataset.fx) {
    const o = S.ordenes.find(x => x.id === t.dataset.rc);
    if (o && o.real) t.value = Util.n1(o.real[t.dataset.d]);
  }
});
// atajos de teclado: Ctrl+S guardar, Ctrl+Z deshacer, Ctrl+Y o Ctrl+Mayús+Z rehacer (fuera de campos de texto);
// en la fila Real, flechas / Enter / Tab pasan a la celda vecina
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'saOpIn') return ScheduleAdherence.saPasarOp(e.target.dataset.w);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    Archivo.saveFile();
  } else if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 'z' &&
    !e.shiftKey &&
    !/INPUT|TEXTAREA/.test(document.activeElement.tagName)
  ) {
    e.preventDefault();
    Estado.undo();
  } else if (
    (e.ctrlKey || e.metaKey) &&
    (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) &&
    !/INPUT|TEXTAREA/.test(document.activeElement.tagName)
  ) {
    e.preventDefault();
    Estado.redo();
  }
  const t = e.target;
  if (t.dataset && t.dataset.rc !== undefined && ['ArrowLeft', 'ArrowRight', 'Enter', 'Tab'].includes(e.key)) {
    if (e.key === 'ArrowLeft' && t.selectionStart > 0) return;
    if (e.key === 'ArrowRight' && t.selectionStart < t.value.length) return;
    const dir = e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1;
    const d = +t.dataset.d + dir;
    const nx = document.querySelector(`[data-rc="${t.dataset.rc}"][data-d="${d}"]`);
    if (nx) {
      e.preventDefault();
      const id = t.dataset.rc;
      t.blur();
      setTimeout(() => {
        const n2 = document.querySelector(`[data-rc="${id}"][data-d="${d}"]`);
        if (n2) {
          n2.focus();
          n2.select();
        }
      }, 0);
    }
  }
});

/* ════════════════════════════════════════════════════════════════════════════════════════════════════
 * 5. BOTONES FIJOS DEL ENCABEZADO Y DE LA BARRA LATERAL
 *    Nombre del programa, deshacer, rehacer, guardar, abrir, descargar Excel, ZP11N, BD, menús y selectores
 *    de archivo.
 * ════════════════════════════════════════════════════════════════════════════════════════════════════ */
Util.$('#projName').addEventListener('blur', e => {
  const v = e.target.textContent.trim();
  if (v && v !== S.nombre) {
    const old = S.nombre;
    Estado.mutate(() => (S.nombre = v), 'Nombre actualizado', {
      log: {tipo: 'Configuración', desc: `Nombre del programa: ${old} → ${v}`}
    });
  }
});
Util.$('#projName').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    e.target.blur();
  }
});
Util.$('#bUndo').onclick = Estado.undo;
Util.$('#bRedo').onclick = Estado.redo;
Util.$('#bSave').onclick = () => Archivo.saveFile();
Util.$('#bOpen').onclick = Archivo.openFile;
Util.$('#bExport').onclick = () =>
  (LineaNegocio.esGeneral() ? ExportarGeneral.exportarGeneral() : ExportarExcel.exportOriginal()).catch(err => {
    console.error(err);
    Util.toast('Error al generar el Excel: ' + err.message, 6000);
  });
// Guardar en carpeta de SharePoint sincronizada (Crear copia / Cargar cambios)
CarpetaSP.config({
  clave: 'programa-' + LINE.nombre,
  exportar: () => (LineaNegocio.esGeneral() ? ExportarGeneral.exportarGeneral() : ExportarExcel.exportOriginal()),
  toast: m => Util.toast(m, 6000),
  cont: '#spCont'
});
Util.$('#bZP').onclick = DatosSap.zpModal;
Util.$('#bBD').onclick = DatosSap.bdModal;
Util.$('#bMore').onclick = e => {
  e.stopPropagation();
  Util.$('#mesMenu').classList.remove('open');
  Util.$('#moreMenu').classList.toggle('open');
};
Util.$('#bMes').onclick = e => {
  e.stopPropagation();
  Util.$('#moreMenu').classList.remove('open');
  Util.$('#mesMenu').classList.toggle('open');
};
Util.$('#fileOpen').onchange = async e => {
  const f = e.target.files[0];
  if (f) {
    await Archivo.loadJSON(await f.text(), f.name);
    UI.fileHandle = null;
    Estado.setDirty(false);
  }
};
{
  const mi = Util.$('#miRC');
  if (mi) mi.textContent = '⚙ ' + RuedasCiclos.RC_NOM();
}
Util.$('#fileZP').onchange = e => {
  const f = e.target.files[0];
  if (f) DatosSap.handleZPFile(f);
};
Util.$('#fileX').onchange = e => {
  const f = e.target.files[0];
  if (f) LineaNegocio.esGeneral() ? LineaNegocio.lnImportar(f) : ImportarExcel.handleImportX(f);
};
['dragover', 'drop'].forEach(ev =>
  window.addEventListener(ev, e => {
    if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files')) {
      e.preventDefault();
      if (ev === 'drop') {
        const f = e.dataTransfer.files[0];
        if (!f) return;
        if (/\.json$/i.test(f.name)) f.text().then(t => Archivo.loadJSON(t, f.name));
        else if (/\.xlsm$/i.test(f.name))
          LineaNegocio.esGeneral() ? LineaNegocio.lnImportar(f) : ImportarExcel.handleImportX(f);
        else DatosSap.handleZPFile(f);
      }
    }
  })
);

/* ══════════════════════════════════════════════════════════════════════════════════════════════════════
 * SEÑALIZACIÓN EN MOVIMIENTOS
 *    Con tantas columnas es fácil perderse: al pasar el mouse se resaltan la fila y la columna, y un clic en
 *    una zona sin campos editables deja la fila fijada (otro clic la suelta). Las fijadas sobreviven al
 *    redibujo porque se guardan en UI.movFijas.
 * ══════════════════════════════════════════════════════════════════════════════════════════════════════ */
let movColHL = null; // [tabla, índice de columna] resaltados
document.addEventListener('mouseover', e => {
  const td = e.target.closest && e.target.closest('table.mv td, table.mv th');
  const tb = td && td.closest('table.mv');
  const k = td ? td.cellIndex : -1;
  if (movColHL && (movColHL[0] !== tb || movColHL[1] !== k)) {
    movColHL[0].querySelectorAll('.colhl').forEach(x => x.classList.remove('colhl'));
    movColHL = null;
  }
  if (!td || movColHL || td.colSpan > 1) return;
  for (const tr of tb.rows) {
    const c = tr.cells[k];
    if (c && c.colSpan === 1 && tr.cells.length === td.parentElement.cells.length) c.classList.add('colhl');
  }
  movColHL = [tb, k];
});
document.addEventListener('click', e => {
  const tr = e.target.closest && e.target.closest('table.mv tbody tr[data-oid]');
  if (!tr || e.target.closest('input, select, button, textarea, a, .handle, [data-act]')) return;
  const id = tr.dataset.oid,
    L = (UI.movFijas = UI.movFijas || []),
    i = L.indexOf(id);
  if (i >= 0) L.splice(i, 1);
  else L.push(id);
  tr.classList.toggle('fijada', i < 0);
});
