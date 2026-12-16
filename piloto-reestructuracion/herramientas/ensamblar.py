"""Ensambla una aplicación modular en un único archivo HTML.

Lee <carpeta>/index.html y reemplaza:
    <link rel="stylesheet" href="estilos/x.css">  →  <style data-hoja="estilos/x.css"> …contenido… </style>
    <script src="js/x.js"></script>               →  <script data-modulo="js/x.js"> …contenido… </script>
    <script src="../node_modules/…/lib.js">       →  <script data-libreria="lib.js"> …contenido… </script>

Así el HTML final conserva la misma separación que el código fuente: cada hoja de estilos y
cada módulo queda en su propio bloque, etiquetado con la ruta de su archivo.

Uso:  python3 ensamblar.py <carpeta> <salida.html>
"""
import os
import re
import sys

LINK = re.compile(r'^([ \t]*)<link rel="stylesheet" href="([^"]+)">[ \t]*$', re.M)
SCRIPT = re.compile(r'^([ \t]*)<script src="([^"]+)"></script>[ \t]*$', re.M)
LIBS = os.environ.get('LIBS')  # carpeta node_modules (por defecto: la del proyecto)


def _ruta_libreria(carpeta, src):
    if LIBS and src.startswith('../node_modules/'):
        return os.path.join(LIBS, src[len('../node_modules/'):])
    return os.path.normpath(os.path.join(carpeta, src))


def _leer(ruta):
    with open(ruta, encoding='utf-8') as f:
        return f.read().rstrip('\n')


def ensamblar(carpeta: str, librerias: bool = True) -> str:
    """Devuelve el HTML de una sola pieza.

    librerias=False deja las librerías como marcas <script data-libreria="…">/*__LIB__*/</script>,
    para insertarlas después con poner_librerias() (construir_programas.py cambia el tono de
    color de la plantilla antes de insertar las librerías, para no alterarlas).
    """
    indice = _leer(os.path.join(carpeta, 'index.html'))

    def hoja(m):
        sangria, ruta = m.groups()
        return f'{sangria}<style data-hoja="{ruta}">\n{_leer(os.path.join(carpeta, ruta))}\n</style>'

    def modulo(m):
        sangria, src = m.groups()
        if '/node_modules/' in src:
            nombre = os.path.basename(src)
            cuerpo = _leer(_ruta_libreria(carpeta, src)) if librerias else f'/*__LIB:{src}__*/'
            return f'{sangria}<script data-libreria="{nombre}">{cuerpo}</script>'
        cuerpo = _leer(os.path.join(carpeta, src))
        if '</script' in cuerpo.lower():
            raise SystemExit(f'{src}: contiene "</script", rompería el HTML')
        return f'{sangria}<script data-modulo="{src}">\n{cuerpo}\n</script>'

    html = SCRIPT.sub(modulo, LINK.sub(hoja, indice))
    sueltos = re.findall(r'<(?:link rel="stylesheet"|script src=)[^>]*>', html)
    if sueltos:
        raise SystemExit(f'Referencias sin resolver: {sueltos[:3]}')
    return html + '\n'


def poner_librerias(html: str, carpeta: str) -> str:
    """Inserta el contenido de las librerías marcadas por ensamblar(librerias=False)."""
    return re.sub(r'/\*__LIB:([^*]+)__\*/', lambda m: _leer(_ruta_libreria(carpeta, m.group(1))), html)


if __name__ == '__main__':
    carpeta, salida = sys.argv[1], sys.argv[2]
    html = ensamblar(carpeta)
    with open(salida, 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'{salida}: {len(html):,} caracteres')
