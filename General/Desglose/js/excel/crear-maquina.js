/**
 * js/excel/crear-maquina.js
 *
 * Clase CrearMaquina: si el Excel del mes no tiene una máquina de linea.js, construye sus bloques (SECUENCIA, MOVIMIENTOS, GANTT, DATOS, RESUMEN INDICADORES) copiando los de una máquina modelo, antes de la descarga.
 */
'use strict';

class CrearMaquina {
  static cmDesc(s) {
    return String(s)
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  static cmNn(v) {
    return Util.normName(v == null ? '' : String(v)).replace(/[^A-Z0-9]/g, '');
  }

  /** Punto de una referencia: {ca: '$'|'', c: col (desde 0) | null, ra: '$'|'', r: fila (desde 1) | null}. */
  static cmPunto(p) {
    const m = /^(\$?)([A-Z]{1,3})?(\$?)(\d+)?$/.exec(p);
    if (!m) return null;
    return {ca: m[1], c: m[2] ? ExportarExcel.colIdx(m[2]) : null, ra: m[3], r: m[4] ? +m[4] : null};
  }

  static cmTexto(q) {
    return (
      (q.c != null ? q.ca + ExportarExcel.colName(q.c) : '') +
      (q.r != null ? (q.c != null ? q.ra : q.ca || q.ra) + q.r : '')
    );
  }

  /**
   * ¿La mudanza u abarca el punto q? Una mudanza es {hoja, r0, r1, c0, c1, dr, dc}: las celdas de esas filas y
   * columnas (null = todas) se movieron dr filas y dc columnas.
   */
  static cmDentro(u, q) {
    const fil = u.r0 == null || (q.r != null && q.r >= u.r0 && q.r <= u.r1);
    const col = u.c0 == null || (q.c != null && q.c >= u.c0 && q.c <= u.c1);
    if (q.r == null) return u.r0 == null && col; // columnas enteras (C:F)
    if (q.c == null) return u.c0 == null && fil; // filas enteras (5:9)
    return fil && col;
  }

  /** Hoja de una referencia ('RESUMEN INDICADORES'! → RESUMEN INDICADORES). */
  static cmHojaDe(pre) {
    return pre ? pre.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'").trim().toUpperCase() : null;
  }

  /**
   * Corre las referencias de una fórmula según las mudanzas (cada punto de un rango por separado, así un rango
   * que cruza una inserción se agranda, como en Excel). `nombres` (opcional) cambia textos entre comillas:
   * {viejos: Set de nombres normalizados, nuevo: 'SOFIA 1'}.
   */
  static cmMover(f, hojaAct, muds, nombres) {
    const act = (hojaAct || '').trim().toUpperCase();
    return f
      .split(/("(?:[^"]|"")*")/)
      .map((seg, i) => {
        if (i % 2) {
          if (nombres && nombres.viejos.has(CrearMaquina.cmNn(seg.slice(1, -1).replace(/""/g, '"'))))
            return '"' + nombres.nuevo.replace(/"/g, '""') + '"';
          return seg;
        }
        return seg.replace(CM_REF, (m0, pre, ref) => {
          const h = CrearMaquina.cmHojaDe(pre) || act;
          const M = muds.filter(u => u.hoja === h);
          if (!M.length) return m0;
          let cambio = false;
          const out = ref.split(':').map(p => {
            const q = CrearMaquina.cmPunto(p);
            if (!q) return p;
            const u = M.find(x => CrearMaquina.cmDentro(x, q));
            if (!u) return p;
            cambio = true;
            if (q.r != null) q.r += u.dr || 0;
            if (q.c != null) q.c += u.dc || 0;
            return q.r != null && q.r < 1 ? '#REF!' : CrearMaquina.cmTexto(q);
          });
          return cambio ? (pre || '') + out.join(':') : m0;
        });
      })
      .join('');
  }

  /** Corre solo las partes relativas (sin $) de todas las referencias: fórmula compartida → la de otra celda. */
  static cmRelativo(f, dr, dc) {
    return f
      .split(/("(?:[^"]|"")*")/)
      .map((seg, i) =>
        i % 2
          ? seg
          : seg.replace(CM_REF, (m0, pre, ref) => {
              const out = ref.split(':').map(p => {
                const q = CrearMaquina.cmPunto(p);
                if (!q) return p;
                if (q.r != null && !q.ra) q.r += dr;
                if (q.c != null && !q.ca) q.c += dc;
                return CrearMaquina.cmTexto(q);
              });
              return (pre || '') + out.join(':');
            })
      )
      .join('');
  }

  /** Corre un rango de posición (atributo ref, sqref) que está en la hoja misma de la mudanza. */
  static cmMoverRango(rg, muds) {
    return rg
      .split(' ')
      .map(x => {
        if (!x) return x;
        const pts = x.split(':').map(p => {
          const q = CrearMaquina.cmPunto(p.replace(/\$/g, ''));
          if (!q) return p;
          const u = muds.find(v => CrearMaquina.cmDentro(v, q));
          if (u) {
            if (q.r != null) q.r += u.dr || 0;
            if (q.c != null) q.c += u.dc || 0;
          }
          return CrearMaquina.cmTexto(q);
        });
        return pts.join(':');
      })
      .join(' ');
  }

  // ─────────────────────────── XML de hojas ───────────────────────────

  /** Filas de una hoja: [{r, i, j}] (posiciones en el texto) y los límites del sheetData. */
  static cmFilas(xml) {
    const a = xml.indexOf('<sheetData');
    const b = xml.indexOf('>', a) + 1;
    if (xml[b - 2] === '/') return {vacia: true, a, b, e: b, filas: []};
    const e = xml.indexOf('</sheetData>', b);
    const filas = [];
    const re = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
    re.lastIndex = b;
    let m;
    while ((m = re.exec(xml)) && m.index < e) {
      const r = +/\br="(\d+)"/.exec(m[0])[1];
      filas.push({r, i: m.index, j: m.index + m[0].length});
    }
    return {a, b, e, filas};
  }

  /** Celdas de una fila: [{c, r, xml}]. */
  static cmCeldas(rowXml) {
    const out = [];
    const re = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
    let m;
    while ((m = re.exec(rowXml))) {
      const rr = /\br="([A-Z]+)(\d+)"/.exec(m[0]);
      out.push({c: ExportarExcel.colIdx(rr[1]), r: +rr[2], xml: m[0]});
    }
    return out;
  }

  /** Valor de una celda (texto, número, booleano) o null. */
  static cmValor(cx, ss) {
    const open = cx.slice(0, cx.indexOf('>') + 1);
    const t = (/\bt="([^"]+)"/.exec(open) || [])[1];
    if (t === 'inlineStr')
      return CrearMaquina.cmDesc([...cx.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(x => x[1]).join(''));
    const v = /<v>([^<]*)<\/v>/.exec(cx);
    if (!v) return null;
    if (t === 's') return ss[+v[1]] ?? null;
    if (t === 'str' || t === 'e') return CrearMaquina.cmDesc(v[1]);
    if (t === 'b') return v[1] === '1';
    return +v[1];
  }

  /** Fórmula de una celda: {attrs, texto} (texto ya sin escapar; null si es hija de una compartida). */
  static cmFormula(cx) {
    const m = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(cx);
    return m ? {attrs: m[1], texto: m[2] == null ? null : CrearMaquina.cmDesc(m[2]), xml: m[0]} : null;
  }

  /** Lector de una hoja: valor de una celda por fila (desde 1) y columna (desde 0). */
  static cmLector(xml, ss) {
    const F = CrearMaquina.cmFilas(xml);
    const pos = new Map(F.filas.map(f => [f.r, f]));
    const cache = new Map();
    const fila = r => {
      if (cache.has(r)) return cache.get(r);
      const f = pos.get(r);
      const m = new Map();
      if (f) for (const c of CrearMaquina.cmCeldas(xml.slice(f.i, f.j))) m.set(c.c, c.xml);
      cache.set(r, m);
      return m;
    };
    const val = (r, c) => {
      const x = fila(r).get(c);
      return x ? CrearMaquina.cmValor(x, ss) : null;
    };
    const tieneDatos = f => /<v>|<f\b|<is>/.test(xml.slice(f.i, f.j));
    let ultima = 0;
    for (let k = F.filas.length - 1; k >= 0; k--)
      if (tieneDatos(F.filas[k])) {
        ultima = F.filas[k].r;
        break;
      }
    return {F, fila, val, ultima, maxFila: F.filas.length ? F.filas[F.filas.length - 1].r : 0};
  }

  /** Fórmulas compartidas maestras de una hoja: si → {texto, r, c}. */
  static cmMaestras(xml) {
    const out = {};
    const re = /<f\b([^>]*\bt="shared"[^>]*)>([^<]*)<\/f>/g;
    let m;
    while ((m = re.exec(xml))) {
      if (!/\bref="/.test(m[1])) continue;
      const si = /\bsi="(\d+)"/.exec(m[1])[1];
      const ci = xml.lastIndexOf('<c ', m.index);
      const rr = /\br="([A-Z]+)(\d+)"/.exec(xml.slice(ci, m.index));
      out[si] = {texto: CrearMaquina.cmDesc(m[2]), r: +rr[2], c: ExportarExcel.colIdx(rr[1])};
    }
    return out;
  }

  /** Celda de texto en línea con el estilo de la original. */
  static cmCeldaTexto(ref, estilo, texto) {
    return `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''} t="inlineStr"><is><t xml:space="preserve">${ExportarExcel.xmlEsc(
      texto
    )}</t></is></c>`;
  }

  /**
   * Copia una celda a otra posición: corre su referencia, sus fórmulas (mudanzas + nombres) y cambia los títulos
   * con el nombre de la máquina modelo por el de la nueva.
   * o: {dr, dc, hoja, muds, ss, nombres, siMap, siNuevo, maestras, rotulo}
   */
  static cmCopiarCelda(cx, o) {
    const out = CrearMaquina.cmCopiarCelda0(cx, o);
    if (!o.pintor) return out;
    // el color de la máquina modelo pasa a ser el de la nueva
    return out.replace(/^(<c\b[^>]*?\bs=")(\d+)"/, (m0, a, st) => a + o.pintor.estilo(+st) + '"');
  }

  /** cmCopiarCelda sin el cambio de color. */
  static cmCopiarCelda0(cx, o) {
    const rr = /\br="([A-Z]+)(\d+)"/.exec(cx);
    const c0 = ExportarExcel.colIdx(rr[1]),
      r0 = +rr[2];
    const ref = ExportarExcel.colName(c0 + o.dc) + (r0 + o.dr);
    const estilo = (/^<c\b[^>]*\bs="(\d+)"/.exec(cx) || [])[1] || '';
    const f = CrearMaquina.cmFormula(cx);
    if (!f) {
      const v = CrearMaquina.cmValor(cx, o.ss);
      if (typeof v === 'string' && o.nombres.viejos.has(CrearMaquina.cmNn(v)))
        return CrearMaquina.cmCeldaTexto(ref, estilo, o.rotulo);
      // números fijos de la máquina modelo (p. ej. "# Order" en RESUMEN INDICADORES): la nueva no los hereda
      if (o.limpiarNumeros && typeof v === 'number') return `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''}/>`;
      return cx.replace(/\br="[A-Z]+\d+"/, `r="${ref}"`);
    }
    let attrs = f.attrs,
      texto = f.texto;
    // fórmula que es solo un número (=1653526/2): dato de la máquina modelo, la nueva no lo hereda
    if (o.limpiarNumeros && texto != null && !/[A-Za-z]/.test(texto.replace(/"(?:[^"]|"")*"/g, '')))
      return `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''}/>`;
    const si = (/\bsi="(\d+)"/.exec(attrs) || [])[1];
    const comp = /\bt="shared"/.test(attrs);
    if (comp && texto == null) {
      // hija de una compartida: si su maestra no viene en la copia, se escribe la fórmula completa
      if (o.siMap.has(si)) attrs = attrs.replace(/\bsi="\d+"/, `si="${o.siMap.get(si)}"`);
      else {
        const M = o.maestras[si];
        if (!M) return `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''}/>`;
        texto = CrearMaquina.cmRelativo(M.texto, r0 - M.r, c0 - M.c);
        attrs = '';
      }
    } else if (comp) {
      const n = o.siNuevo();
      o.siMap.set(si, String(n));
      attrs = attrs.replace(/\bsi="\d+"/, `si="${n}"`);
    }
    if (/\bref="/.test(attrs))
      attrs = attrs.replace(
        /\bref="([^"]+)"/,
        (m0, g) => `ref="${CrearMaquina.cmMoverRango(g, [{r0: null, c0: null, dr: o.dr, dc: o.dc}])}"`
      );
    const fx =
      texto == null
        ? `<f${attrs}/>`
        : `<f${attrs}>${ExportarExcel.xmlEsc(CrearMaquina.cmMover(texto, o.hoja, o.muds, o.nombres))}</f>`;
    let out = cx.replace(f.xml, fx).replace(/\br="[A-Z]+\d+"/, `r="${ref}"`);
    out = out.replace(/<v>[^<]*<\/v>/, ''); // el valor guardado se recalcula al abrir
    return out;
  }

  /** Siguiente número libre para fórmulas compartidas (si) de una hoja. */
  static cmSiLibre(xml) {
    let mx = -1;
    for (const m of xml.matchAll(/\bsi="(\d+)"/g)) mx = Math.max(mx, +m[1]);
    return () => ++mx;
  }

  /** Inserta filas nuevas (Map r → xml) en una hoja, quitando las vacías que ya ocupaban esas posiciones. */
  static cmPonerFilas(xml, nuevas) {
    const F = CrearMaquina.cmFilas(xml);
    const rs = [...nuevas.keys()].sort((a, b) => a - b);
    const r0 = rs[0],
      r1 = rs[rs.length - 1];
    if (F.vacia) {
      const body = rs.map(r => nuevas.get(r)).join('');
      return xml.slice(0, F.a) + '<sheetData>' + body + '</sheetData>' + xml.slice(F.b);
    }
    const dentro = F.filas.filter(f => f.r >= r0 && f.r <= r1);
    const ins = (dentro[0] || F.filas.find(f => f.r > r1) || {i: F.e}).i;
    let fin = ins;
    if (dentro.length) fin = dentro[dentro.length - 1].j;
    // filas ya existentes dentro del rango que no se reemplazan (no deberían tener datos)
    const quedan = dentro.filter(f => !nuevas.has(f.r)).map(f => [f.r, xml.slice(f.i, f.j)]);
    const todas = [...rs.map(r => [r, nuevas.get(r)]), ...quedan].sort((a, b) => a[0] - b[0]);
    // lo que hay entre las filas reemplazadas que no sea fila (no debería haber nada)
    return xml.slice(0, ins) + todas.map(x => x[1]).join('') + xml.slice(fin);
  }

  /** Copia los formatos condicionales, validaciones y celdas combinadas de un bloque de filas a su copia. */
  static cmCopiarExtras(xml, a, b, dr, c0 = null, c1 = null, dc = 0, pintor = null) {
    const mud = [{r0: a, r1: b, c0, c1, dr, dc}];
    const corta = rg => {
      // parte de cada rango del sqref que cae en el bloque, ya corrida
      const out = [];
      for (const x of rg.split(' ')) {
        if (!x) continue;
        const [p, q] = x.split(':');
        const A = CrearMaquina.cmPunto(p.replace(/\$/g, '')),
          B = q ? CrearMaquina.cmPunto(q.replace(/\$/g, '')) : A;
        if (!A || !B || A.r == null || B.r == null || A.c == null || B.c == null) continue;
        const ra = Math.max(A.r, a),
          rb = Math.min(B.r, b);
        let ca = A.c,
          cb = B.c;
        if (c0 != null) {
          ca = Math.max(A.c, c0);
          cb = Math.min(B.c, c1);
        }
        if (ra > rb || ca > cb) continue;
        const P = {ca: '', c: ca + dc, ra: '', r: ra + dr},
          Q = {ca: '', c: cb + dc, ra: '', r: rb + dr};
        out.push(CrearMaquina.cmTexto(P) + (ra === rb && ca === cb ? '' : ':' + CrearMaquina.cmTexto(Q)));
      }
      return out;
    };
    // formatos condicionales: la copia se suma al rango del formato; si el formato usa el color de la máquina
    // modelo (barras del Gantt), el bloque nuevo recibe su propio formato con el color nuevo
    let prio = 0;
    for (const m of xml.matchAll(/\bpriority="(\d+)"/g)) prio = Math.max(prio, +m[1]);
    xml = xml.replace(
      /<conditionalFormatting\b([^>]*?)\bsqref="([^"]*)"([^>]*)>([\s\S]*?)<\/conditionalFormatting>/g,
      (m0, a1, sq, a2, cuerpo) => {
        const add = corta(sq);
        if (!add.length) return m0;
        const dx = pintor ? [...cuerpo.matchAll(/\bdxfId="(\d+)"/g)].map(x => +x[1]) : [];
        const nuevos = new Map(dx.map(d => [d, pintor.dxf(d)]).filter(x => x[1] != null));
        if (!nuevos.size)
          return `<conditionalFormatting${a1}sqref="${sq} ${add.join(' ')}"${a2}>${cuerpo}</conditionalFormatting>`;
        // fórmulas del formato: relativas a la primera celda del rango; se corren a la primera del bloque nuevo
        const P0 = CrearMaquina.cmPunto(sq.split(' ')[0].split(':')[0].replace(/\$/g, '')),
          P1 = CrearMaquina.cmPunto(add[0].split(':')[0]);
        const ddr = P1.r - P0.r,
          ddc = P1.c - P0.c;
        const c2 = cuerpo
          .replace(/\bdxfId="(\d+)"/g, (x, d) => `dxfId="${nuevos.has(+d) ? nuevos.get(+d) : d}"`)
          .replace(/\bpriority="\d+"/g, () => `priority="${++prio}"`)
          .replace(
            /(<formula>)([^<]*)(<\/formula>)/g,
            (x, p, t, q) => p + ExportarExcel.xmlEsc(CrearMaquina.cmRelativo(CrearMaquina.cmDesc(t), ddr, ddc)) + q
          );
        return m0 + `<conditionalFormatting${a1}sqref="${add.join(' ')}"${a2}>${c2}</conditionalFormatting>`;
      }
    );
    xml = xml.replace(/(<xm:sqref>)([^<]*)(<\/xm:sqref>)/g, (m0, p, s, q) => {
      const add = corta(s);
      return add.length ? p + s + ' ' + add.join(' ') + q : m0;
    });
    xml = xml.replace(/(<dataValidation\b[^>]*\bsqref=")([^"]*)(")/g, (m0, p, s, q) => {
      const add = corta(s);
      return add.length ? p + s + ' ' + add.join(' ') + q : m0;
    });
    // celdas combinadas que están completas dentro del bloque
    const mc = /<mergeCells\b[^>]*>([\s\S]*?)<\/mergeCells>/.exec(xml);
    if (mc) {
      const nuevas = [];
      for (const m of mc[1].matchAll(/<mergeCell ref="([^"]+)"\s*\/>/g)) {
        const [p, q] = m[1].split(':');
        const A = CrearMaquina.cmPunto(p),
          B = CrearMaquina.cmPunto(q || p);
        if (A.r < a || B.r > b) continue;
        if (c0 != null && (A.c < c0 || B.c > c1)) continue;
        nuevas.push(`<mergeCell ref="${CrearMaquina.cmMoverRango(m[1], mud)}"/>`);
      }
      if (nuevas.length) {
        const total = (mc[1].match(/<mergeCell /g) || []).length + nuevas.length;
        xml = xml.replace(mc[0], `<mergeCells count="${total}">` + mc[1] + nuevas.join('') + '</mergeCells>');
      }
    }
    return xml;
  }

  /** Ajusta el atributo dimension para que abarque hasta la fila indicada. */
  static cmDimension(xml, filaMax) {
    return xml.replace(/<dimension ref="([A-Z]+\d+)(?::([A-Z]+)(\d+))?"\s*\/>/, (m0, a, cl, r) =>
      cl && +r < filaMax ? `<dimension ref="${a}:${cl}${filaMax}"/>` : m0
    );
  }

  // ─────────────────────────── el libro ───────────────────────────

  /** Abre el libro: hojas (nombre → ruta), textos compartidos y XML en memoria. */
  static async cmLibro(buf) {
    const zip = await JSZip.loadAsync(buf);
    const wb = await zip.file('xl/workbook.xml').async('string');
    const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    const hojas = {};
    for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
      const n = CrearMaquina.cmDesc(/\bname="([^"]*)"/.exec(m[0])[1]);
      const id = /\br:id="([^"]+)"/.exec(m[0])[1];
      const rel = new RegExp(`<Relationship\\b[^>]*\\bId="${id}"[^>]*>`).exec(rels);
      const t = rel && /Target="([^"]+)"/.exec(rel[0])[1];
      if (t)
        hojas[n.trim().toUpperCase()] = {
          nombre: n,
          ruta: t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '')
        };
    }
    let ss = [];
    const sf = zip.file('xl/sharedStrings.xml');
    if (sf) {
      const x = await sf.async('string');
      ss = [...x.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m =>
        CrearMaquina.cmDesc([...(m[1] || '').matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(t => t[1]).join(''))
      );
    }
    const xmls = {};
    const stf = zip.file('xl/styles.xml');
    const L = {
      zip,
      hojas,
      ss,
      wb,
      estilos: stf ? await stf.async('string') : null,
      tema: await CrearMaquina.cmTema(zip),
      async xml(h) {
        const H = hojas[h.toUpperCase()];
        if (!H) return null;
        if (!(H.ruta in xmls)) xmls[H.ruta] = await zip.file(H.ruta).async('string');
        return xmls[H.ruta];
      },
      poner(h, x) {
        xmls[hojas[h.toUpperCase()].ruta] = x;
      },
      async guardar() {
        for (const [r, x] of Object.entries(xmls)) zip.file(r, x);
        zip.file('xl/workbook.xml', L.wb);
        if (L.estilos) zip.file('xl/styles.xml', L.estilos);
        return zip.generateAsync({type: 'arraybuffer', compression: 'DEFLATE', compressionOptions: {level: 1}});
      }
    };
    return L;
  }

  /**
   * Inserta filas o columnas en una hoja y corre todas las referencias del libro que apuntan a ella (fórmulas
   * de todas las hojas, nombres definidos, gráficos, combinadas, formatos condicionales y validaciones).
   * mud: {r0: fila desde donde se inserta, dr: cuántas} o {c0, dc}.
   */
  static async cmInsertar(L, hoja, mud) {
    const H = hoja.trim().toUpperCase();
    const u = Object.assign({hoja: H, r0: null, r1: null, c0: null, c1: null, dr: 0, dc: 0}, mud);
    if (u.r0 != null) u.r1 = Infinity;
    if (u.c0 != null && u.c1 == null) u.c1 = Infinity;
    const parcial = u.r0 != null && u.c0 != null; // insertar celdas solo en unas columnas (desplazar hacia abajo)
    const muds = [u];
    let x = CrearMaquina.cmDesCompartir(await L.xml(H));
    const moverFx = cx =>
      cx.replace(
        /(<f\b[^>]*>)([^<]+)(<\/f>)/,
        (m0, a, t, b) => a + ExportarExcel.xmlEsc(CrearMaquina.cmMover(CrearMaquina.cmDesc(t), H, muds)) + b
      );
    if (parcial) {
      // solo se mueven las celdas de esas columnas: las demás tablas de las mismas filas no se tocan
      const M = CrearMaquina.cmModelo(x);
      const todas = [];
      for (const [r, F] of M.filas) for (const [c, cx] of F.celdas) todas.push({r, c, cx});
      for (const F of M.filas.values()) F.celdas = new Map();
      for (const t of todas) {
        const q = {ca: '', c: t.c, ra: '', r: t.r};
        if (CrearMaquina.cmDentro(u, q)) q.r += u.dr;
        M.poner(q.r, q.c, moverFx(t.cx.replace(/\br="[A-Z]+\d+"/, `r="${CrearMaquina.cmTexto(q)}"`)));
      }
      x = M.xml();
    } else {
      // filas y celdas de la hoja
      const F = CrearMaquina.cmFilas(x);
      let body = '';
      for (const f of F.filas) {
        let row = x.slice(f.i, f.j);
        const r = f.r + (u.r0 != null && f.r >= u.r0 ? u.dr : 0);
        row = row.replace(/^<row\b[^>]*>/, t => t.replace(/\br="\d+"/, `r="${r}"`).replace(/\sspans="[^"]*"/, ''));
        row = row.replace(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, cx => {
          const rr = /\br="([A-Z]+)(\d+)"/.exec(cx);
          const q = {ca: '', c: ExportarExcel.colIdx(rr[1]), ra: '', r: +rr[2]};
          if (CrearMaquina.cmDentro(u, q)) {
            q.r += u.dr;
            q.c += u.dc;
          }
          return moverFx(cx.replace(/\br="[A-Z]+\d+"/, `r="${CrearMaquina.cmTexto(q)}"`));
        });
        body += row;
      }
      if (!F.vacia) x = x.slice(0, F.b) + body + x.slice(F.e);
    }
    const rng = s => CrearMaquina.cmMoverRango(s, muds);
    x = x.replace(/(<mergeCell ref=")([^"]+)(")/g, (m0, a, s, b) => a + rng(s) + b);
    x = x.replace(/(<conditionalFormatting\b[^>]*\bsqref=")([^"]*)(")/g, (m0, a, s, b) => a + rng(s) + b);
    x = x.replace(/(<xm:sqref>)([^<]*)(<\/xm:sqref>)/g, (m0, a, s, b) => a + rng(s) + b);
    x = x.replace(/(<dataValidation\b[^>]*\bsqref=")([^"]*)(")/g, (m0, a, s, b) => a + rng(s) + b);
    x = x.replace(/(<dimension ref=")([^"]+)(")/, (m0, a, s, b) => a + rng(s) + b);
    // fórmulas de los formatos condicionales y validaciones de esta hoja
    x = x.replace(
      /(<formula\d?>|<xm:f>)([^<]+)(<\/formula\d?>|<\/xm:f>)/g,
      (m0, a, t, b) => a + ExportarExcel.xmlEsc(CrearMaquina.cmMover(CrearMaquina.cmDesc(t), H, muds)) + b
    );
    if (u.c0 != null && !parcial)
      x = x.replace(/<col\b([^>]*)\/>/g, (m0, a) => {
        const mn = +/\bmin="(\d+)"/.exec(a)[1],
          mx = +/\bmax="(\d+)"/.exec(a)[1];
        const nmn = mn - 1 >= u.c0 ? mn + u.dc : mn,
          nmx = mx - 1 >= u.c0 ? Math.min(16384, mx + u.dc) : mx;
        return `<col${a.replace(/\bmin="\d+"/, `min="${nmn}"`).replace(/\bmax="\d+"/, `max="${nmx}"`)}/>`;
      });
    L.poner(H, x);
    // fórmulas de las otras hojas que nombran esta hoja
    const nombre = L.hojas[H].nombre;
    for (const k of Object.keys(L.hojas)) {
      if (k === H) continue;
      const y = await L.xml(k);
      if (!y.includes(ExportarExcel.xmlEsc(nombre)) && !y.includes(nombre)) continue;
      L.poner(
        k,
        y.replace(/(<f\b[^>]*>)([^<]+)(<\/f>)/g, (m0, a, t, b) =>
          t.toUpperCase().includes(H)
            ? a + ExportarExcel.xmlEsc(CrearMaquina.cmMover(CrearMaquina.cmDesc(t), k, muds)) + b
            : m0
        )
      );
    }
    // nombres definidos y gráficos
    L.wb = L.wb.replace(/(<definedName\b[^>]*>)([^<]+)(<\/definedName>)/g, (m0, a, t, b) =>
      t.toUpperCase().includes(H)
        ? a + ExportarExcel.xmlEsc(CrearMaquina.cmMover(CrearMaquina.cmDesc(t), null, muds)) + b
        : m0
    );
    for (const f of Object.keys(L.zip.files).filter(f => /xl\/charts\/chart\d*\.xml$/.test(f))) {
      const y = await L.zip.file(f).async('string');
      if (!y.toUpperCase().includes(H)) continue;
      L.zip.file(
        f,
        y.replace(
          /(<c:f>)([^<]+)(<\/c:f>)/g,
          (m0, a, t, b) => a + ExportarExcel.xmlEsc(CrearMaquina.cmMover(CrearMaquina.cmDesc(t), null, muds)) + b
        )
      );
    }
  }

  /** Convierte las fórmulas compartidas de una hoja (pequeña) en fórmulas normales. */
  static cmDesCompartir(xml) {
    const M = CrearMaquina.cmMaestras(xml);
    return xml.replace(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, cx => {
      const f = CrearMaquina.cmFormula(cx);
      if (!f || !/\bt="shared"/.test(f.attrs)) return cx;
      const si = /\bsi="(\d+)"/.exec(f.attrs)[1];
      const m = M[si];
      if (!m) return cx;
      const rr = /\br="([A-Z]+)(\d+)"/.exec(cx);
      const t =
        f.texto != null ? f.texto : CrearMaquina.cmRelativo(m.texto, +rr[2] - m.r, ExportarExcel.colIdx(rr[1]) - m.c);
      return cx.replace(f.xml, `<f>${ExportarExcel.xmlEsc(t)}</f>`);
    });
  }

  /** Modelo editable de una hoja pequeña: filas → celdas por columna. */
  static cmModelo(xml) {
    const F = CrearMaquina.cmFilas(xml);
    const filas = new Map();
    for (const f of F.filas) {
      const row = xml.slice(f.i, f.j);
      const open = /^<row\b[^>]*?\/?>/.exec(row)[0];
      const celdas = new Map(CrearMaquina.cmCeldas(row).map(c => [c.c, c.xml]));
      filas.set(f.r, {open: open.replace(/\/>$/, '>').replace(/\sspans="[^"]*"/, ''), celdas});
    }
    return {
      filas,
      poner(r, c, cx) {
        if (!filas.has(r)) filas.set(r, {open: `<row r="${r}">`, celdas: new Map()});
        filas.get(r).celdas.set(c, cx);
      },
      celda: (r, c) => (filas.get(r) ? filas.get(r).celdas.get(c) : null),
      xml() {
        const body = [...filas.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(
            ([, f]) =>
              f.open +
              [...f.celdas.entries()]
                .sort((a, b) => a[0] - b[0])
                .map(x => x[1])
                .join('') +
              '</row>'
          )
          .join('');
        return F.vacia
          ? xml.slice(0, F.a) + '<sheetData>' + body + '</sheetData>' + xml.slice(F.b)
          : xml.slice(0, F.b) + body + xml.slice(F.e);
      }
    };
  }

  /** Elementos de una lista de styles.xml (fills, cellXfs, dxfs): {arr, agregar(xml) → índice}. */
  static cmLista(L, cont, item) {
    const re = new RegExp(`<${cont}\\b[^>]*?(?:/>|>([\\s\\S]*?)</${cont}>)`);
    const m = re.exec(L.estilos);
    const arr =
      m && m[1]
        ? [...m[1].matchAll(new RegExp(`<${item}\\b[^>]*?(?:/>|>[\\s\\S]*?</${item}>)`, 'g'))].map(x => x[0])
        : [];
    return {
      arr,
      agregar(xml) {
        arr.push(xml);
        const cuerpo = arr.join('');
        const nuevo = `<${cont} count="${arr.length}">${cuerpo}</${cont}>`;
        const mm = re.exec(L.estilos);
        if (mm) L.estilos = L.estilos.replace(mm[0], nuevo);
        else L.estilos = L.estilos.replace('</styleSheet>', nuevo + '</styleSheet>');
        return arr.length - 1;
      }
    };
  }

  /**
   * Colores del tema del libro (xl/theme/theme1.xml) por número de tema de Excel: 0 fondo 1, 1 texto 1, 2 fondo 2,
   * 3 texto 2, 4…9 énfasis 1…6. Sirven para saber qué colores usan los rótulos con color de tema.
   */
  static async cmTema(zip) {
    const f = zip.file('xl/theme/theme1.xml');
    if (!f) return [];
    const x = await f.async('string');
    const hex = n => {
      const m = new RegExp(`<a:${n}>[\\s\\S]*?(?:srgbClr val="([0-9A-Fa-f]{6})"|lastClr="([0-9A-Fa-f]{6})")`).exec(x);
      return m ? 'FF' + (m[1] || m[2]).toUpperCase() : null;
    };
    return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map(hex);
  }

  /** Color de relleno (atributos de fgColor) del estilo de una celda, o null. */
  static cmColorDeEstilo(L, s) {
    if (!L.estilos || s == null || s === '') return null;
    const xfs = CrearMaquina.cmLista(L, 'cellXfs', 'xf').arr,
      fills = CrearMaquina.cmLista(L, 'fills', 'fill').arr;
    const xf = xfs[+s];
    const fid = xf && /\bfillId="(\d+)"/.exec(xf);
    const fill = fid ? fills[+fid[1]] : null;
    if (!fill || !/patternType="solid"/.test(fill)) return null;
    const fg = /<fgColor\b([^>]*?)\/>/.exec(fill);
    return fg ? fg[1].trim().replace(/\s+/g, ' ') : null;
  }

  /**
   * Pintor: clona estilos de celda (estilo(s)) y formatos condicionales (dxf(d)) cambiando los colores de la
   * máquina modelo (viejos: atributos de color, p. ej. 'theme="3"' o 'rgb="FF00B050"') por el nuevo (ARGB).
   */
  static cmPintor(L, viejos, nuevo) {
    if (!L.estilos || !viejos.size) return null;
    const cambia = xml =>
      xml.replace(/<(fgColor|bgColor|color)\b([^>]*?)\/>/g, (m0, t, a) =>
        viejos.has(a.trim().replace(/\s+/g, ' ')) ? `<${t} rgb="${nuevo}"/>` : m0
      );
    const memo = new Map(),
      memoF = new Map(),
      memoD = new Map();
    return {
      nuevo,
      estilo(s) {
        if (memo.has(s)) return memo.get(s);
        let r = s;
        const xfs = CrearMaquina.cmLista(L, 'cellXfs', 'xf');
        const xf = xfs.arr[s];
        const fid = xf && /\bfillId="(\d+)"/.exec(xf);
        if (fid) {
          const fills = CrearMaquina.cmLista(L, 'fills', 'fill');
          const f = fills.arr[+fid[1]];
          const f2 = f ? cambia(f) : f;
          if (f && f2 !== f) {
            let nf = memoF.get(+fid[1]);
            if (nf == null) memoF.set(+fid[1], (nf = fills.agregar(f2)));
            r = CrearMaquina.cmLista(L, 'cellXfs', 'xf').agregar(xf.replace(/\bfillId="\d+"/, `fillId="${nf}"`));
          }
        }
        memo.set(s, r);
        return r;
      },
      dxf(d) {
        if (memoD.has(d)) return memoD.get(d);
        const dx = CrearMaquina.cmLista(L, 'dxfs', 'dxf');
        const x = dx.arr[d];
        const x2 = x ? cambia(x) : x;
        const r = x && x2 !== x ? dx.agregar(x2) : null;
        memoD.set(d, r);
        return r;
      }
    };
  }

  /** Color nuevo para la máquina: el de la app si no lo usa otra máquina del Excel; si no, uno de la paleta. */
  static cmColorNuevo(m, usados) {
    const rgb = x => [1, 3, 5].map(k => parseInt(x.slice(2).substr(k - 1, 2), 16));
    // parecido: distancia entre colores (RGB ponderado); por debajo de 160 se confunden en el Gantt
    const lejos = x =>
      [...usados].every(u => {
        const [a, b, c] = rgb(x),
          [d, e, f] = rgb(u);
        return Math.sqrt(2 * (a - d) ** 2 + 4 * (b - e) ** 2 + 3 * (c - f) ** 2) >= 160;
      });
    const app = /^#?([0-9a-f]{6})$/i.exec(String(m.color || ''));
    const cand = app ? ['FF' + app[1].toUpperCase(), ...CM_PALETA] : CM_PALETA;
    const c = cand.find(x => !usados.has(x) && lejos(x)) || cand.find(x => !usados.has(x)) || CM_PALETA[0];
    usados.add(c);
    return c;
  }

  // ─────────────────────────── bloques de cada máquina ───────────────────────────

  /** id de máquina de un rótulo del Excel (nombre, id o alias de linea.js). */
  static cmIdDe(v) {
    const k = CrearMaquina.cmNn(v);
    if (!k) return null;
    for (const m of S.maquinas) {
      if (CrearMaquina.cmNn(m.id) === k || CrearMaquina.cmNn(m.nombre) === k) return m.id;
      const L = (LINE.machines || []).find(x => x.id === m.id);
      if (L && (L.alias || []).some(a => CrearMaquina.cmNn(a) === k)) return m.id;
    }
    return null;
  }

  /** Bloques por máquina en MOVIMIENTOS: {id: {a, b, rotulo}} (del título BALANCEO al TOTAL). */
  static cmBloquesMov(R) {
    const out = {};
    for (const f of R.F.filas) {
      const fila = R.fila(f.r);
      for (const [c] of fila) {
        if (c < 1 || c > 30 || CrearMaquina.cmNn(R.val(f.r, c)) !== 'REFERENCIA') continue;
        const rot = R.val(f.r, c - 1);
        const id = typeof rot === 'string' ? CrearMaquina.cmIdDe(rot) : null;
        if (!id || out[id]) break;
        let b = f.r;
        for (let k = f.r + 1; k <= R.maxFila && k < f.r + 500; k++) {
          const v = R.val(k, c - 1);
          if (CrearMaquina.cmNn(v) === 'TOTAL') {
            b = k;
            break;
          }
          if (typeof v === 'string' && CrearMaquina.cmIdDe(v) && CrearMaquina.cmNn(R.val(k, c)) === 'REFERENCIA') {
            b = k - 3;
            break;
          }
        }
        out[id] = {a: Math.max(1, f.r - 2), b, rotulo: rot};
        break;
      }
    }
    return out;
  }

  /** Bloques por máquina en GANTT: del rótulo (con OP debajo) al TOTAL. */
  static cmBloquesGantt(R) {
    const out = {};
    for (const f of R.F.filas) {
      for (let c = 0; c < 8; c++) {
        const v = R.val(f.r, c);
        const id = typeof v === 'string' ? CrearMaquina.cmIdDe(v) : null;
        if (!id || out[id] || CrearMaquina.cmNn(R.val(f.r + 1, c)) !== 'OP') continue;
        let b = f.r + 1;
        for (let k = f.r + 2; k <= R.maxFila && k < f.r + 600; k++)
          if (CrearMaquina.cmNn(R.val(k, c)) === 'TOTAL') {
            b = k;
            break;
          }
        out[id] = {a: f.r, b, rotulo: v, c};
      }
    }
    return out;
  }

  /** Bloques por máquina en SECUENCIA: del rótulo (con DIA MES debajo) hasta antes del siguiente. */
  static cmBloquesSec(R) {
    const inicios = [];
    for (const f of R.F.filas) {
      const v = R.val(f.r, 1);
      if (typeof v !== 'string' || CrearMaquina.cmNn(R.val(f.r + 1, 1)) !== 'DIAMES') continue;
      inicios.push({r: f.r, id: CrearMaquina.cmIdDe(v), rotulo: v});
    }
    const out = {};
    inicios.forEach((x, i) => {
      if (!x.id || out[x.id]) return;
      out[x.id] = {a: x.r, b: i + 1 < inicios.length ? inicios[i + 1].r - 1 : R.ultima, rotulo: x.rotulo};
    });
    return out;
  }

  /** Copia las filas a..b de una hoja a partir de la fila destino. */
  static cmCopiarBloque(xml, hoja, a, b, destino, muds, ss, nombres, rotulo, pintor = null) {
    const F = CrearMaquina.cmFilas(xml);
    const dr = destino - a;
    const siNuevo = CrearMaquina.cmSiLibre(xml);
    const maestras = CrearMaquina.cmMaestras(xml);
    const siMap = new Map();
    const o = {dr, dc: 0, hoja, muds, ss, nombres, siMap, siNuevo, maestras, rotulo, pintor};
    const nuevas = new Map();
    for (const f of F.filas) {
      if (f.r < a || f.r > b) continue;
      const row = xml.slice(f.i, f.j);
      const open = /^<row\b[^>]*?\/?>/.exec(row)[0];
      const op2 = open.replace(/\br="\d+"/, `r="${f.r + dr}"`).replace(/\sspans="[^"]*"/, '');
      if (/\/>$/.test(open)) {
        nuevas.set(f.r + dr, op2);
        continue;
      }
      const cel = CrearMaquina.cmCeldas(row)
        .map(c => CrearMaquina.cmCopiarCelda(c.xml, o))
        .join('');
      nuevas.set(f.r + dr, op2 + cel + '</row>');
    }
    let x = CrearMaquina.cmPonerFilas(xml, nuevas);
    x = CrearMaquina.cmCopiarExtras(x, a, b, dr, null, null, 0, pintor);
    return CrearMaquina.cmDimension(x, b + dr);
  }

  /**
   * Construye las máquinas que faltan, igual que se hace a mano al crear una máquina:
   *   1. SECUENCIA, MOVIMIENTOS y GANTT: copia el bloque de una máquina modelo al final de la hoja y corre sus
   *      referencias al bloque nuevo, también las fijas (MOVIMIENTOS!$G$230:$S$331 → $G$488:$S$587);
   *   2. cambia el nombre de la máquina modelo por el de la nueva en los títulos y dentro de las fórmulas
   *      ("CROSSFOLDING 2"&D442 → "SOFIA 1"&D935);
   *   3. DATOS: copia la fila de paro (99999) de la modelo y agrega la máquina a la columna que la traduce a su
   *      código (la que usa MOVIMIENTOS para buscar velocidad y %ME), con el mismo nombre del bloque;
   *   4. RESUMEN INDICADORES: inserta su fila en la tabla de Schedule Adherence y su grupo de columnas en las
   *      tablas por máquina (cmResumen).
   * La máquina modelo es la de `copiarDe` en linea.js; si no hay, la anterior que tenga bloques. Los bloques
   * nuevos llevan los datos de la modelo hasta que la descarga los llena con las órdenes de la máquina nueva.
   * Devuelve {buf, avisos, creadas}; si no falta ninguna, el mismo buf. Tampones no aplica (otra estructura).
   */
  static async crearMaquinasExcel(buf) {
    const avisos = [],
      creadas = [];
    if (!window.JSZip) return {buf, avisos, creadas};
    const L = await CrearMaquina.cmLibro(buf);
    if (!L.hojas.MOVIMIENTOS || !L.hojas.GANTT || !L.hojas.SECUENCIA) return {buf, avisos, creadas};
    const lee = async h => CrearMaquina.cmLector(await L.xml(h), L.ss);
    let RM = await lee('MOVIMIENTOS');
    const BM = CrearMaquina.cmBloquesMov(RM);
    const faltan = S.maquinas.filter(m => !BM[m.id]);
    if (!faltan.length) return {buf, avisos, creadas};
    let RG = await lee('GANTT'),
      RS = await lee('SECUENCIA');
    const BG = CrearMaquina.cmBloquesGantt(RG),
      BS = CrearMaquina.cmBloquesSec(RS);
    const conBloques = id => BM[id] && BG[id] && BS[id];
    const usadosColor = new Set(); // colores ya dados a máquinas nuevas en esta descarga
    for (const m of faltan) {
      const cfg = (LINE.machines || []).find(x => x.id === m.id) || {};
      let tpl = cfg.copiarDe ? CrearMaquina.cmIdDe(cfg.copiarDe) : null;
      if (!tpl || !conBloques(tpl)) {
        const i = S.maquinas.indexOf(m);
        const prev = S.maquinas
          .slice(0, i)
          .reverse()
          .find(x => conBloques(x.id));
        tpl = (prev || S.maquinas.find(x => conBloques(x.id)) || {}).id;
      }
      if (!tpl) {
        avisos.push(`${m.nombre}: no hay una máquina con bloques completos para copiar`);
        continue;
      }
      const T = Motor.maqById(tpl);
      const Tcfg = (LINE.machines || []).find(x => x.id === tpl) || {};
      const nombre = m.nombre;
      const nombreDatos = (m.zpNombre || m.nombre).toUpperCase();
      const viejos = new Set(
        [T.nombre, T.id, T.zpNombre, Tcfg.zp, ...(Tcfg.alias || []), BM[tpl].rotulo, BG[tpl].rotulo, BS[tpl].rotulo]
          .filter(Boolean)
          .map(CrearMaquina.cmNn)
      );
      const nombres = {viejos, nuevo: nombreDatos};
      // color: el del rótulo de la máquina modelo (GANTT y SECUENCIA) pasa a ser uno nuevo, sin repetir
      const estiloEn = (R, r, c) => {
        const x = R.fila(r).get(c);
        return x ? (/^<c\b[^>]*\bs="(\d+)"/.exec(x) || [])[1] : null;
      };
      const neutro = a => !a || /theme="[01]"|indexed=|rgb="FF(FFFFFF|000000)"/.test(a);
      const usados = new Set();
      // colores de los rótulos de TODOS los bloques (también máquinas que la app no tiene, p. ej. POTES)
      const rotulos = [];
      for (const f of RG.F.filas)
        for (let c = 0; c < 8; c++)
          if (typeof RG.val(f.r, c) === 'string' && CrearMaquina.cmNn(RG.val(f.r + 1, c)) === 'OP')
            rotulos.push(estiloEn(RG, f.r, c));
      for (const f of RS.F.filas)
        if (typeof RS.val(f.r, 1) === 'string' && CrearMaquina.cmNn(RS.val(f.r + 1, 1)) === 'DIAMES')
          rotulos.push(estiloEn(RS, f.r, 1));
      for (const st of rotulos) {
        const a = CrearMaquina.cmColorDeEstilo(L, st);
        const rgb = a && /rgb="([0-9A-F]{8})"/i.exec(a);
        const th = a && !/tint=/.test(a) && /theme="(\d+)"/.exec(a);
        if (rgb) usados.add(rgb[1].toUpperCase());
        else if (th && L.tema[+th[1]]) usados.add(L.tema[+th[1]]);
      }
      const viejosColor = new Set(
        [
          CrearMaquina.cmColorDeEstilo(L, estiloEn(RG, BG[tpl].a, BG[tpl].c)),
          CrearMaquina.cmColorDeEstilo(L, estiloEn(RS, BS[tpl].a, 1))
        ].filter(a => !neutro(a))
      );
      for (const u of usados) usadosColor.add(u);
      const pintor = CrearMaquina.cmPintor(L, viejosColor, CrearMaquina.cmColorNuevo(m, usadosColor));
      // rótulo de cada bloque: si el de la modelo es su código (K1, CF2), el de la nueva es su código; si es el
      // nombre, el nombre. Tampones reconoce las máquinas por el código de MOVIMIENTOS, que debe ser su id.
      const codigo = (cfg.alias || []).find(a => a !== m.nombre && a.length <= 5) || m.id;
      const rotuloDe = B => {
        const k = CrearMaquina.cmNn(B.rotulo);
        if (k === CrearMaquina.cmNn(T.nombre)) return nombre;
        const esCodigo =
          k === CrearMaquina.cmNn(T.id) || (Tcfg.alias || []).some(a => a.length <= 5 && CrearMaquina.cmNn(a) === k);
        return esCodigo ? (LINE.tipo === 'TAMPONES' ? m.id : codigo) : nombre;
      };
      // destinos: al final de cada hoja, con la misma separación que usan los bloques
      const plan = {
        SECUENCIA: {B: BS[tpl], dest: RS.ultima + 2},
        MOVIMIENTOS: {B: BM[tpl], dest: RM.ultima + 4},
        GANTT: {B: BG[tpl], dest: RG.ultima + 3}
      };
      const muds = Object.entries(plan).map(([h, p]) => ({
        hoja: h,
        r0: p.B.a,
        r1: p.B.b,
        c0: null,
        c1: null,
        dr: p.dest - p.B.a,
        dc: 0
      }));
      for (const [h, p] of Object.entries(plan)) {
        const x = await L.xml(h);
        L.poner(h, CrearMaquina.cmCopiarBloque(x, h, p.B.a, p.B.b, p.dest, muds, L.ss, nombres, rotuloDe(p.B), pintor));
      }
      // ── DATOS: fila de paro de la máquina y su código ──
      const xd = await L.xml('DATOS');
      if (xd) {
        const RD = CrearMaquina.cmLector(xd, L.ss);
        let hr = -1,
          cR = -1,
          cM = -1;
        for (let r = 1; r <= 10 && hr < 0; r++)
          for (const [c] of RD.fila(r))
            if (CrearMaquina.cmNn(RD.val(r, c)) === 'REFERENCIA') {
              hr = r;
              cR = c;
              for (const [k] of RD.fila(r)) if (/^MAQUINA/.test(CrearMaquina.cmNn(RD.val(r, k)))) cM = k;
              break;
            }
        if (hr > 0 && cM >= 0) {
          let tplParo = -1,
            ultima = hr;
          for (const f of RD.F.filas) {
            if (f.r <= hr) continue;
            const ref = RD.val(f.r, cR);
            if (ref == null || ref === '') continue;
            ultima = f.r;
            if (tplParo < 0 && String(ref) === '99999' && CrearMaquina.cmIdDe(RD.val(f.r, cM)) === tpl) tplParo = f.r;
          }
          let x = xd;
          if (tplParo > 0) {
            const nueva = ultima + 1;
            const mud = [{hoja: 'DATOS', r0: tplParo, r1: tplParo, c0: null, c1: null, dr: nueva - tplParo, dc: 0}];
            x = CrearMaquina.cmCopiarBloque(x, 'DATOS', tplParo, tplParo, nueva, mud, L.ss, nombres, nombreDatos);
          }
          // columna que traduce máquina → código (IF(D3="FLATPACK 4","FP4",IF(...)))
          const letra = ExportarExcel.colName(cM);
          const reCod = new RegExp(`^\\+?IF\\(\\$?${letra}\\$?(\\d+)="`);
          x = x.replace(/(<f\b[^>]*>)([^<]+)(<\/f>)/g, (m0, a, t, b) => {
            const tx = CrearMaquina.cmDesc(t);
            const mm = reCod.exec(tx);
            if (!mm) return m0;
            const cuerpo = tx.replace(/^\+/, '');
            const pre = `IF(${letra}${mm[1]}="${nombreDatos.replace(/"/g, '""')}","${rotuloDe(BM[tpl]).replace(/"/g, '""')}",`;
            return a + ExportarExcel.xmlEsc(pre + cuerpo + ')') + b;
          });
          L.poner('DATOS', x);
        }
      }
      // ── RESUMEN INDICADORES ──
      if (L.hojas['RESUMEN INDICADORES'])
        await CrearMaquina.cmResumen(L, tpl, nombre, muds, nombres, avisos, pintor, m);
      creadas.push(nombre);
      // los bloques nuevos cuentan para la siguiente máquina
      RM = await lee('MOVIMIENTOS');
      RG = await lee('GANTT');
      RS = await lee('SECUENCIA');
      Object.assign(BM, CrearMaquina.cmBloquesMov(RM));
      Object.assign(BG, CrearMaquina.cmBloquesGantt(RG));
      Object.assign(BS, CrearMaquina.cmBloquesSec(RS));
    }
    if (!creadas.length) return {buf, avisos, creadas};
    return {buf: await L.guardar(), avisos, creadas};
  }

  /**
   * RESUMEN INDICADORES: fila de la máquina en la tabla de Schedule Adherence (se inserta junto a la de la máquina
   * modelo, dentro de la lista, así los totales la incluyen) y su grupo de columnas en las tablas por máquina (después del último grupo).
   */
  static async cmResumen(L, tpl, nombre, muds, nombres, avisos, pintor = null, maq = null) {
    const H = 'RESUMEN INDICADORES';
    let R = CrearMaquina.cmLector(await L.xml(H), L.ss);
    // 1) tabla de Schedule Adherence: columna "Resource"
    let filaT = -1,
      filaI = -1,
      filaF = -1,
      colA = -1,
      colB = -1; // columnas de la tabla de Schedule Adherence (de "Resource" al último título seguido)
    for (const f of R.F.filas) {
      for (const [c] of R.fila(f.r)) {
        if (CrearMaquina.cmNn(R.val(f.r, c)) !== 'RESOURCE') continue;
        filaI = f.r + 1;
        colA = colB = c;
        while (R.val(f.r, colB + 1) != null && String(R.val(f.r, colB + 1)).trim() !== '') colB++;
        for (let k = f.r + 1; k < f.r + 40; k++) {
          const v = R.val(k, c);
          if (CrearMaquina.cmNn(v) === 'TOTAL') {
            filaF = k - 1;
            break;
          }
          if (typeof v === 'string' && CrearMaquina.cmIdDe(v) === tpl) filaT = k;
        }
        break;
      }
      if (filaI > 0) break;
    }
    if (filaT > 0) {
      // la fila nueva va DENTRO de la lista (ni antes de la primera ni después de la última), así los totales
      // (SUMA(C4:C8)) la incluyen solos, como cuando se inserta a mano en medio de la tabla
      const pos = filaT < filaF || filaF < 0 ? filaT + 1 : filaT;
      const src = pos === filaT + 1 ? filaT : filaT + 1;
      await CrearMaquina.cmInsertar(L, H, {r0: pos, dr: 1});
      const M = CrearMaquina.cmModelo(await L.xml(H));
      const mud = [{hoja: H, r0: src, r1: src, c0: null, c1: null, dr: pos - src, dc: 0}, ...muds];
      const o = {
        dr: pos - src,
        dc: 0,
        hoja: H,
        muds: mud,
        ss: L.ss,
        nombres,
        siMap: new Map(),
        siNuevo: () => 0,
        maestras: {},
        rotulo: nombre,
        limpiarNumeros: true,
        pintor
      };
      const fs = M.filas.get(src);
      if (fs) {
        M.filas.set(pos, {open: fs.open.replace(/\br="\d+"/, `r="${pos}"`), celdas: new Map()});
        // solo las celdas de la tabla (en las mismas filas puede haber otras tablas, p. ej. "Proyección cierre mes")
        for (const [c, cx] of fs.celdas) if (c >= colA && c <= colB) M.poner(pos, c, CrearMaquina.cmCopiarCelda(cx, o));
      }
      L.poner(H, M.xml());
    } else
      avisos.push(
        `RESUMEN INDICADORES: no encontré la fila de ${Motor.maqById(tpl).nombre} en la tabla de Schedule Adherence`
      );
    // 2) grupos de columnas por máquina: filas con varios rótulos de máquina a distancia fija
    R = CrearMaquina.cmLector(await L.xml(H), L.ss);
    const grupos = new Map(); // "modelo|fin" → {g: columna del grupo modelo, fin: columna tras el último grupo, ancho, filas}
    for (const f of R.F.filas) {
      const rot = [];
      for (const [c] of R.fila(f.r)) {
        const v = R.val(f.r, c);
        const id = typeof v === 'string' ? CrearMaquina.cmIdDe(v) : null;
        if (id) rot.push({c, id});
        else if (typeof v === 'string' && v.trim() && !/^(QUANTITY|TIME|TOTAL)/.test(CrearMaquina.cmNn(v)))
          rot.push({c, id: 'otro:' + c});
      }
      rot.sort((a, b) => a.c - b.c);
      // corridas con el mismo paso y máquinas distintas
      let i = 0;
      while (i < rot.length) {
        let j = i + 1;
        const paso = j < rot.length ? rot[j].c - rot[i].c : 0;
        while (j < rot.length && rot[j].c - rot[j - 1].c === paso) j++;
        const run = rot.slice(i, j);
        const reales = run.filter(x => !String(x.id).startsWith('otro:'));
        if (reales.length >= 2 && paso >= 2 && paso <= 6 && new Set(run.map(x => x.id)).size === run.length) {
          const t = run.find(x => x.id === tpl);
          if (t) {
            // la tabla sigue mientras haya títulos al mismo paso (aunque sean máquinas que la app no tiene)
            let fin = run[run.length - 1].c + paso;
            while (typeof R.val(f.r, fin) === 'string' && R.val(f.r, fin).trim()) fin += paso;
            const k = t.c + '|' + fin;
            const G = grupos.get(k) || {g: t.c, fin, ancho: paso, filas: []};
            G.filas.push(f.r);
            grupos.set(k, G);
          }
        }
        i = Math.max(j, i + 1);
      }
    }
    const hechos = []; // grupos copiados: {g, w, dc}
    // el grupo nuevo va después del último (así no se corre ninguna columna de las tablas: las búsquedas con
    // número de columna, como BUSCARV(…;$U$16:$AM$47;14), siguen leyendo lo mismo)
    for (const G of [...grupos.values()].sort((a, b) => b.fin - a.fin)) {
      const {g, fin} = G,
        w = G.ancho,
        dc = fin - g;
      await CrearMaquina.cmInsertar(L, H, {c0: fin, dc: w});
      const M = CrearMaquina.cmModelo(await L.xml(H));
      const mud = [{hoja: H, r0: null, r1: null, c0: g, c1: g + w - 1, dr: 0, dc}, ...muds];
      const o = {
        dr: 0,
        dc,
        hoja: H,
        muds: mud,
        ss: L.ss,
        nombres,
        siMap: new Map(),
        siNuevo: () => 0,
        maestras: {},
        rotulo: nombre,
        limpiarNumeros: true,
        pintor
      };
      for (const r0 of G.filas) {
        for (let r = r0; r < r0 + 200; r++) {
          const F = M.filas.get(r);
          const cel = F ? [...F.celdas.entries()].filter(([c]) => c >= g && c < g + w) : [];
          const conDato = cel.filter(([, cx]) => /<v>|<f\b|<is>/.test(cx));
          if (r > r0 + 1 && !conDato.length) break;
          for (const [c, cx] of cel) M.poner(r, c + dc, CrearMaquina.cmCopiarCelda(cx, o));
        }
      }
      let x = M.xml();
      // combinadas, formatos condicionales y validaciones del grupo modelo
      x = CrearMaquina.cmCopiarExtras(x, 1, 1e6, 0, g, g + w - 1, dc, pintor);
      L.poner(H, x);
      hechos.push({g, w, dc});
    }
    await CrearMaquina.cmCuadroCodigos(L, H, tpl, maq, muds, nombres, hechos, pintor);
  }

  /**
   * Cuadro por código de máquina (FP4, FP3… y TOTAL; p. ej. C13:S20 de Wipes): fila de la máquina nueva antes
   * del TOTAL. Esas filas comparten renglones con la tabla diaria de la derecha, así que se insertan celdas solo
   * en las columnas del cuadro. El TOTAL se agranda hasta la fila nueva y los BUSCARV con número de columna se
   * ajustan al grupo de columnas de la máquina nueva.
   */
  static async cmCuadroCodigos(L, H, tpl, maq, muds, nombres, hechos, pintor) {
    const R = CrearMaquina.cmLector(await L.xml(H), L.ss);
    let colRes = -1;
    for (const f of R.F.filas) {
      for (const [c] of R.fila(f.r)) if (CrearMaquina.cmNn(R.val(f.r, c)) === 'RESOURCE') colRes = c;
      if (colRes >= 0) break;
    }
    const listas = [];
    for (const f of R.F.filas)
      for (const [c] of R.fila(f.r)) {
        if (c === colRes) continue;
        const v = R.val(f.r, c);
        if (typeof v !== 'string' || CrearMaquina.cmIdDe(v) !== tpl) continue;
        let k = f.r + 1,
          ok = true,
          ultima = f.r;
        for (; k < f.r + 20; k++) {
          const w = R.val(k, c);
          if (CrearMaquina.cmNn(w) === 'TOTAL') break;
          if (typeof w === 'string' && w.trim()) ultima = k;
          else if (w != null && w !== '') {
            ok = false;
            break;
          }
        }
        if (ok && CrearMaquina.cmNn(R.val(k, c)) === 'TOTAL') listas.push({c, filaT: f.r, filaTot: k, ultima});
      }
    if (!listas.length) return;
    const {filaT, filaTot, ultima} = listas[0];
    const mismas = listas.filter(x => x.filaT === filaT && x.filaTot === filaTot);
    const c0 = Math.min(...mismas.map(x => x.c));
    const cols = [...R.fila(filaT).keys()].filter(c => c >= c0 && (colRes < c0 || c < colRes));
    const c1 = Math.max(...cols);
    // va después de la última máquina con nombre (puede haber filas vacías antes del TOTAL)
    const pos = ultima + 1;
    await CrearMaquina.cmInsertar(L, H, {r0: pos, dr: 1, c0, c1});
    const M = CrearMaquina.cmModelo(await L.xml(H));
    // TOTAL (ahora en pos + 1): los rangos que terminaban en la última máquina llegan hasta la nueva
    const tot = pos === filaTot ? M.filas.get(pos + 1) : null;
    if (tot)
      for (const [c, cx] of tot.celdas) {
        if (c < c0 || c > c1) continue;
        tot.celdas.set(
          c,
          cx.replace(/(<f\b[^>]*>)([^<]+)(<\/f>)/, (m0, a, t, b) => {
            const t2 = CrearMaquina.cmDesc(t).replace(
              /(\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?)(\d+)(?!\d)/g,
              (x, p, n) => (+n === pos - 1 ? p + pos : x)
            );
            return a + ExportarExcel.xmlEsc(t2) + b;
          })
        );
      }
    // fila nueva: copia de la de la máquina modelo
    const cfg = (LINE.machines || []).find(x => maq && x.id === maq.id) || {};
    const codigo0 = (cfg.alias || []).find(a => a !== (maq || {}).nombre && a.length <= 5) || (maq || {}).id;
    // el cuadro usa códigos (SCH3, SF1) o nombres (KOALA 1): la fila nueva sigue lo que use la modelo
    const T = Motor.maqById(tpl) || {};
    const codigo = CrearMaquina.cmNn(R.val(filaT, c0)) === CrearMaquina.cmNn(T.nombre) ? (maq || {}).nombre : codigo0;
    const mud = [
      {hoja: H, r0: filaT, r1: filaT, c0, c1, dr: pos - filaT, dc: 0},
      ...hechos.map(G => ({hoja: H, r0: null, r1: null, c0: G.g, c1: G.g + G.w - 1, dr: 0, dc: G.dc})),
      ...muds
    ];
    const o = {
      dr: pos - filaT,
      dc: 0,
      hoja: H,
      muds: mud,
      ss: L.ss,
      nombres,
      siMap: new Map(),
      siNuevo: () => 0,
      maestras: {},
      rotulo: codigo,
      limpiarNumeros: true,
      pintor
    };
    // BUSCARV(x; $U$16:$AM$47; 14; …): si la columna leída es del grupo de la modelo, pasa a la del grupo nuevo
    const indice = t =>
      t.replace(
        /(VLOOKUP\(\s*[^,]+,\s*)(\$?)([A-Z]{1,3})(\$?\d+):(\$?)([A-Z]{1,3})(\$?\d+)(\s*,\s*)(\d+)/g,
        (x, pre, d1, ca, ra, d2, cb, rb, sep, n) => {
          const s0 = ExportarExcel.colIdx(ca),
            col = s0 + +n - 1;
          const G = hechos.find(G => col >= G.g && col < G.g + G.w);
          if (!G) return x;
          const nueva = col + G.dc;
          const fin = Math.max(ExportarExcel.colIdx(cb), nueva);
          return `${pre}${d1}${ca}${ra}:${d2}${ExportarExcel.colName(fin)}${rb}${sep}${nueva - s0 + 1}`;
        }
      );
    const src = M.filas.get(filaT);
    if (src)
      for (const [c, cx] of src.celdas) {
        if (c < c0 || c > c1) continue;
        // la fórmula original (antes de correr el grupo) dice qué columna leía
        const f = CrearMaquina.cmFormula(cx);
        let out = CrearMaquina.cmCopiarCelda(cx, o);
        if (f && f.texto && /VLOOKUP\(/.test(f.texto)) {
          const t1 = indice(f.texto);
          if (t1 !== f.texto)
            out = out.replace(
              /(<f\b[^>]*>)([^<]+)(<\/f>)/,
              (m0, a, t, b) => a + ExportarExcel.xmlEsc(CrearMaquina.cmMover(t1, H, mud, nombres)) + b
            );
        }
        M.poner(pos, c, out);
      }
    L.poner(H, M.xml());
  }
}

// ─────────────────────────── referencias en fórmulas ───────────────────────────

/**
 * Referencia de Excel dentro de una fórmula: hoja opcional y celda, rango, filas (5:9) o columnas (C:F). No
 * toma nombres de funciones (LOG10() ni partes de palabras.
 */
const CM_REF =
  /(?<![\w.$'\u00C0-\u024F])((?:'(?:[^']|'')+'|[A-Za-z_\u00C0-\u024F][\w.\u00C0-\u024F]*)!)?(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|\$?\d+:\$?\d+|\$?[A-Z]{1,3}:\$?[A-Z]{1,3})(?![\w(!.])/g;

// ─────────────────────────── color de la máquina ───────────────────────────

/** Colores para máquinas nuevas (distintos de los que suelen tener los bloques). */
const CM_PALETA = [
  'FFE67E22',
  'FF00A3A3',
  'FFC0392B',
  'FFD4AC0D',
  'FF8E44AD',
  'FF2E86C1',
  'FFE91E63',
  'FF16A085',
  'FF6D4C41'
];
