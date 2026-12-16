/**
 * Piloto de reestructuración orientada a objetos.
 *
 * Convierte cada módulo de programa/js en una clase con métodos estáticos: las funciones de primer nivel de
 * un archivo pasan a ser métodos de su clase (Gantt.renderGantt, Motor.recalc…) y cada llamada a ellas, en
 * cualquier archivo, se reescribe con el nombre de la clase. Las referencias se resuelven con un analizador
 * de ámbitos (eslint-scope), no con buscar y reemplazar: una variable local con el mismo nombre no se toca.
 * Las constantes y variables de primer nivel (S, UI, LINE…) se quedan igual.
 *
 * Uso: node herramientas/transformar_a_clases.js programa/js   (LIB = carpeta node_modules con espree y eslint-scope)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const LIB = process.env.LIB || '/home/claude/lint/node_modules';
const espree = require(LIB + '/espree');
const eslintScope = require(LIB + '/eslint-scope');

const BASE = process.argv[2];
// archivo → nombre de la clase
const CLASES = {
  'nucleo/utilidades.js': 'Util',
  'nucleo/estado.js': 'Estado',
  'nucleo/meses.js': 'Meses',
  'nucleo/motor.js': 'Motor',
  'interfaz/render.js': 'Render',
  'interfaz/modal.js': 'Modal',
  'interfaz/modales-ordenes.js': 'ModalesOrdenes',
  'interfaz/eventos.js': 'Eventos',
  'vistas/gantt.js': 'Gantt',
  'vistas/alimentacion.js': 'Alimentacion',
  'vistas/movimientos.js': 'Movimientos',
  'vistas/movimientos-tapas-wipes.js': 'MovimientosTapasWipes',
  'vistas/cumplimiento.js': 'Cumplimiento',
  'vistas/variaciones/volumen.js': 'VariacionesVolumen',
  'vistas/variaciones/reparto.js': 'VariacionesReparto',
  'vistas/variaciones/historico.js': 'VariacionesHistorico',
  'vistas/variaciones/pagina.js': 'VariacionesPagina',
  'vistas/variaciones/formulario.js': 'VariacionesFormulario',
  'vistas/variaciones/balanceo.js': 'VariacionesBalanceo',
  'vistas/variaciones/tablas.js': 'VariacionesTablas',
  'vistas/variaciones/ejecucion.js': 'VariacionesEjecucion',
  'vistas/variaciones/resaltado.js': 'VariacionesResaltado',
  'vistas/novedades.js': 'Novedades',
  'vistas/datos.js': 'VistaDatos',
  'vistas/mot.js': 'Mot',
  'vistas/schedule-adherence.js': 'ScheduleAdherence',
  'vistas/ruedas-y-ciclos.js': 'RuedasCiclos',
  'vistas/reporte-cdi.js': 'ReporteCdi',
  'vistas/seguimiento.js': 'Seguimiento',
  'vistas/arbol-perdidas.js': 'ArbolPerdidas',
  'vistas/configuracion.js': 'VistaConfiguracion',
  'datos-sap/mb51.js': 'Mb51',
  'datos-sap/zp11n-carga.js': 'Zp11nCarga',
  'datos-sap/zp11n-verificacion.js': 'Zp11nVerificacion',
  'datos-sap/zp11n-archivos.js': 'Zp11nArchivos',
  'excel/importar.js': 'Importar',
  'excel/actualizar.js': 'Actualizar',
  'excel/importar-datos.js': 'ImportarDatos',
  'excel/importar-absorbentes-wipes.js': 'ImportarAbsWipes',
  'excel/importar-tampones.js': 'ImportarTampones',
  'excel/calendario-paros.js': 'CalendarioParos',
  'excel/exportar-resumen.js': 'ExportarResumen',
  'excel/xml-plantilla.js': 'XmlPlantilla',
  'excel/exportar-original.js': 'ExportarOriginal',
  'archivo/guardar-abrir.js': 'Archivo',
  'principal.js': 'Principal'
};
/** const nombre = (…) => … / function (…) {…} de primer nivel (una sola declaración) */
const esConstFn = st =>
  st.type === 'VariableDeclaration' &&
  st.kind === 'const' &&
  st.declarations.length === 1 &&
  st.declarations[0].id.type === 'Identifier' &&
  st.declarations[0].init &&
  ['ArrowFunctionExpression', 'FunctionExpression'].includes(st.declarations[0].init.type);
const fnNodo = st => (st.type === 'FunctionDeclaration' ? st : st.declarations[0].init);
const nombreDe = st => (st.type === 'FunctionDeclaration' ? st.id.name : st.declarations[0].id.name);
const OPC = {ecmaVersion: 2022, sourceType: 'script', range: true, comment: true, loc: true};
const archivos = Object.keys(CLASES).filter(f => fs.existsSync(path.join(BASE, f)));
const sinClase = [];
const src = {},
  ast = {};
for (const f of archivos) {
  src[f] = fs.readFileSync(path.join(BASE, f), 'utf8');
  ast[f] = espree.parse(src[f], OPC);
}
// funciones de primer nivel → clase
const dueno = new Map();
const globales = new Set();
for (const f of archivos)
  for (const st of ast[f].body) {
    if (st.type === 'FunctionDeclaration') {
      if (dueno.has(st.id.name)) throw new Error(`función repetida ${st.id.name} en ${f} y ${dueno.get(st.id.name).f}`);
      if (['prototype', 'name', 'length', 'caller', 'arguments'].includes(st.id.name))
        throw new Error(`nombre de método no permitido ${st.id.name} (${f})`);
      dueno.set(st.id.name, {f, clase: CLASES[f]});
    } else if (esConstFn(st)) {
      const n = st.declarations[0].id.name;
      if (dueno.has(n)) throw new Error(`función repetida ${n} en ${f} y ${dueno.get(n).f}`);
      dueno.set(n, {f, clase: CLASES[f]});
    } else if (st.type === 'VariableDeclaration')
      for (const d of st.declarations) if (d.id.type === 'Identifier') globales.add(d.id.name);
  }
for (const c of Object.values(CLASES))
  if (dueno.has(c) || globales.has(c)) throw new Error(`el nombre de clase ${c} ya existe en el código`);

const informe = [];
for (const f of archivos) {
  const t = src[f],
    A = ast[f];
  const clase = CLASES[f];
  const fns = A.body.filter(s => s.type === 'FunctionDeclaration' || esConstFn(s));
  if (!fns.length) {
    sinClase.push(f);
  }
  // 1) referencias a funciones de primer nivel (de cualquier archivo) → Clase.nombre
  const sm = eslintScope.analyze(A, {ecmaVersion: 2022, sourceType: 'script'});
  const ediciones = [];
  const vistos = new Set();
  for (const sc of sm.scopes)
    for (const ref of sc.references) {
      const id = ref.identifier,
        n = id.name;
      if (!dueno.has(n) || vistos.has(id.range[0])) continue;
      const r = ref.resolved;
      const esGlobal = !r || r.scope.type === 'global';
      if (!esGlobal) continue;
      if (ref.init) continue; // la propia declaración const
      if (ref.isWrite()) throw new Error(`${f}: se reasigna la función ${n}`);
      vistos.add(id.range[0]);
      ediciones.push({a: id.range[0], b: id.range[1], txt: `${dueno.get(n).clase}.${n}`, id});
    }
  // propiedades abreviadas {render} → {render: Render.render}
  const padres = new Map();
  (function walk(nodo, padre) {
    if (!nodo || typeof nodo.type !== 'string') return;
    padres.set(nodo, padre);
    for (const k of Object.keys(nodo)) {
      if (k === 'parent') continue;
      const v = nodo[k];
      if (Array.isArray(v)) v.forEach(x => x && typeof x.type === 'string' && walk(x, nodo));
      else if (v && typeof v.type === 'string') walk(v, nodo);
    }
  })(A, null);
  for (const e of ediciones) {
    const p = padres.get(e.id);
    if (p && p.type === 'Property' && p.shorthand && p.value === e.id) e.txt = `${e.id.name}: ${e.txt}`;
    // uso de this directamente dentro de una función de primer nivel: no se puede volver método estático sin revisar
  }
  for (const fn of fns) {
    let usaThis = false;
    (function walk(n, dentroFn) {
      if (!n || typeof n.type !== 'string') return;
      if (n !== fn && n !== fnNodo(fn) && (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression')) return;
      if (n.type === 'ThisExpression') usaThis = true;
      for (const k of Object.keys(n)) {
        const v = n[k];
        if (Array.isArray(v)) v.forEach(x => walk(x));
        else if (v && typeof v.type === 'string') walk(v);
      }
    })(fn);
    if (usaThis) throw new Error(`${f}: ${nombreDe(fn)} usa this`);
  }
  ediciones.sort((x, y) => x.a - y.a);
  const aplicar = (a, b) => {
    let out = '',
      p = a;
    for (const e of ediciones)
      if (e.a >= a && e.b <= b) {
        out += t.slice(p, e.a) + e.txt;
        p = e.b;
      }
    return out + t.slice(p, b);
  };
  if (!fns.length) {
    fs.writeFileSync(path.join(BASE, f), aplicar(0, t.length));
    informe.push(`${f}: sin funciones (solo referencias)`);
    continue;
  }
  // 2) cada función con su comentario de encima → método estático
  const coms = A.comments;
  const encabezado = coms.length && /^\s*$/.test(t.slice(0, coms[0].range[0])) && t.slice(coms[0].range[0], coms[0].range[0] + 3) === '/**' ? coms[0] : null;
  const tramos = fns.map(fn => {
    let ini = fn.range[0];
    // comentarios pegados encima (solo espacios entre ellos)
    for (let i = coms.length - 1; i >= 0; i--) {
      const c = coms[i];
      if (c.range[1] > ini) continue;
      if (c === encabezado) break;
      if (!/^\s*$/.test(t.slice(c.range[1], ini))) break;
      ini = c.range[0];
    }
    // empezar al inicio de la línea
    while (ini > 0 && t[ini - 1] !== '\n' && /\s/.test(t[ini - 1])) ini--;
    return {fn, ini, fin: fn.range[1]};
  });
  const metodos = tramos.map(({fn, ini, fin}) => {
    let txt;
    if (fn.type === 'FunctionDeclaration') {
      txt = aplicar(ini, fin);
      const off = fn.range[0] - ini;
      const cab = txt.slice(off);
      const m = /^(async\s+)?function(\s*\*)?\s+/.exec(cab);
      txt = txt.slice(0, off) + 'static ' + (m[1] ? 'async ' : '') + (m[2] ? '*' : '') + cab.slice(m[0].length);
    } else {
      // const nombre = (params) => cuerpo  →  static nombre(params) { … }
      const g = fnNodo(fn),
        n = nombreDe(fn);
      const ps = g.params.length ? aplicar(g.params[0].range[0], g.params[g.params.length - 1].range[1]) : '';
      const cuerpo =
        g.body.type === 'BlockStatement'
          ? aplicar(g.body.range[0], g.body.range[1])
          : `{\n  return ${aplicar(g.body.range[0], g.body.range[1])};\n}`;
      txt =
        aplicar(ini, fn.range[0]) +
        `static ${g.async ? 'async ' : ''}${g.generator ? '*' : ''}${n}(${ps}) ${cuerpo}`;
    }
    return txt
      .split('\n')
      .map(l => (l ? '  ' + l : l))
      .join('\n');
  });
  // 3) reconstruir el archivo: encabezado + 'use strict' + clase + el resto (constantes, código de arranque)
  let resto = '',
    p = 0;
  for (const tr of tramos) {
    resto += aplicar(p, tr.ini);
    p = tr.fin;
    // quitar el salto de línea que deja la función
    if (t[p] === '\n') p++;
  }
  resto += aplicar(p, t.length);
  let cabeza = '';
  if (encabezado) {
    cabeza = t.slice(0, encabezado.range[1]) + '\n';
    resto = resto.slice(encabezado.range[1]);
  }
  let directiva = '';
  resto = resto.replace(/^\s*'use strict';\n/, m => ((directiva = "'use strict';\n"), ''));
  const claseTxt = `class ${clase} {\n${metodos.join('\n\n')}\n}\n`;
  const nuevo = `${cabeza}${directiva}${claseTxt}\n${resto.replace(/^\s+/, '')}`;
  fs.writeFileSync(path.join(BASE, f), nuevo);
  informe.push(`${f}: clase ${clase} con ${fns.length} métodos, ${ediciones.length} referencias reescritas`);
}
fs.writeFileSync(
  path.join(BASE, '..', 'clases.json'),
  JSON.stringify(
    Object.fromEntries(
      Object.entries(CLASES)
        .filter(([f]) => archivos.includes(f))
        .map(([f, c]) => [c, {archivo: f, metodos: [...dueno].filter(([, d]) => d.f === f).map(([n]) => n)}])
    ),
    null,
    2
  )
);
console.log(informe.join('\n'));
console.log('total funciones:', dueno.size);
