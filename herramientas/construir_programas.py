"""Construye los programas de producción listos para usar (un solo .html cada uno).

    python3 herramientas/construir_programas.py              → Tampones, Absorbentes y Wipes + Materias primas
    python3 herramientas/construir_programas.py tampones     → solo una línea

Pasos para cada línea (Tampones / Absorbentes / Wipes):
  1. Ensambla la plantilla modular de programa/ en un solo HTML (ensamblar.py).
  2. Cambia el tono de color de la plantilla (rosado) al de la línea.
  3. Inyecta el ícono, la semilla del mes (SEED), la configuración de la línea (LINE) y, en
     Tampones, el Excel base en base64.
  4. Inserta las librerías (SheetJS, JSZip, ExcelJS) en sus bloques <script data-libreria>.
Materias primas no usa librerías ni semilla: solo se ensambla.

Las librerías se instalan una vez con `npm install` en la carpeta del proyecto
(o se indica otra carpeta node_modules con la variable LIBS).
Salida: carpeta dist/.
"""
import base64, colorsys, json, os, re, sys, urllib.parse

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RAIZ, 'herramientas'))
from ensamblar import ensamblar, poner_librerias  # noqa: E402

DIST = os.environ.get('DIST', os.path.join(RAIZ, 'dist'))
LINEAS = {'tampones': 'Tampones', 'absorbentes': 'Absorbentes', 'wipes': 'Wipes'}


def leer(*ruta, modo='r'):
    with open(os.path.join(*ruta), modo, **({} if 'b' in modo else {'encoding': 'utf-8'})) as f:
        return f.read()


def rotar_tono(texto: str, tono: float) -> str:
    """Pasa los colores rosados de la plantilla (tono 300°–352°) al tono de la línea."""
    def convertir(r, g, b):
        h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        if s > 0.08 and 300 / 360 <= h <= 352 / 360:
            r2, g2, b2 = colorsys.hls_to_rgb(tono / 360, l, s)
            return round(r2 * 255), round(g2 * 255), round(b2 * 255)
        return r, g, b

    def hexa(m):
        v = m.group(1)
        r, g, b = convertir(int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16))
        out = '%02x%02x%02x' % (r, g, b)
        return '#' + (out.upper() if v.isupper() else out)

    def rgba(m):
        r, g, b = convertir(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        return 'rgba(%d,%d,%d,' % (r, g, b)

    texto = re.sub(r'#([0-9a-fA-F]{6})\b', hexa, texto)
    return re.sub(r'rgba\((\d+),\s*(\d+),\s*(\d+),', rgba, texto)


def construir_linea(clave: str, plantilla: str) -> str:
    nombre = LINEAS[clave]
    cfg = json.loads(leer(RAIZ, 'recursos', 'semillas', clave + '.config.json'))
    semilla = json.loads(leer(RAIZ, 'recursos', 'semillas', clave + '.json'))
    t = plantilla if not cfg['tono'] else rotar_tono(plantilla, cfg['tono'])
    icono = 'data:image/svg+xml,' + urllib.parse.quote(leer(RAIZ, 'recursos', 'iconos', nombre + '.svg'))
    t = t.replace('__FAVICON__', icono, 1)
    t = t.replace('/*__SEED__*/null', json.dumps(semilla, ensure_ascii=False).replace('</', '<\\/'), 1)
    t = re.sub(r"/\*__LINE__\*/\{.*?\};", lambda m: json.dumps(cfg['linea'], ensure_ascii=False) + ';', t, count=1, flags=re.S)
    b64 = base64.b64encode(leer(RAIZ, 'recursos', 'plantillas', clave + '.xlsm', modo='rb')).decode() if cfg['plantillaXlsm'] else ''
    t = t.replace("'/*__XLSM__*/'", "'" + b64 + "'", 1)
    t = poner_librerias(t, os.path.join(RAIZ, 'programa'))      # después del cambio de tono: las librerías no se tocan
    for marca in ('__FAVICON__', '/*__LIB:', '/*__SEED__*/', '/*__LINE__*/', '/*__XLSM__*/'):
        if marca in t:
            raise SystemExit(f'{nombre}: quedó sin reemplazar {marca}')
    return t


def main(args):
    os.makedirs(DIST, exist_ok=True)
    pedidas = [a.lower() for a in args] or list(LINEAS) + ['materias-primas']
    plantilla = ensamblar(os.path.join(RAIZ, 'programa'), librerias=False) if any(p in LINEAS for p in pedidas) else None
    for p in pedidas:
        if p in LINEAS:
            html, salida = construir_linea(p, plantilla), f'Programa_{LINEAS[p]}.html'
        elif p == 'materias-primas':
            html, salida = ensamblar(os.path.join(RAIZ, 'materias-primas')), 'ProgramadorMP.html'
        else:
            raise SystemExit(f'Línea desconocida: {p}')
        with open(os.path.join(DIST, salida), 'w', encoding='utf-8') as f:
            f.write(html)
        print(f'{salida:28s} {len(html.encode()):>12,} bytes')


if __name__ == '__main__':
    main(sys.argv[1:])
