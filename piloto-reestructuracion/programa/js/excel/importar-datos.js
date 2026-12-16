/**
 * @modulo excel/importar-datos.js
 *
 * Lectura de la hoja DATOS y sus columnas particulares (FID, mordaza, doblez, telas, lote mínimo…), hojas
 * auxiliares de Wipes y diferencias de conteo.
 *
 * Clase ImportarDatos — métodos: dxVal, dxCols, dxAux, dxCambios, dxLote, cxDif
 *
 * Define: DX_SKIP, DX_CAMBIO
 * Usa:    nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';
class ImportarDatos {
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
            'Código tela': ImportarDatos.dxVal(r[cM]),
            Tela: ImportarDatos.dxVal(r[cD]),
            'Grupo de tela': ImportarDatos.dxVal(r[cG])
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
          if (!freq[k]) freq[k] = {Frecuencia: ImportarDatos.dxVal(r[cF]), Ciclo: ImportarDatos.dxVal(r[cY])};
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
}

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
