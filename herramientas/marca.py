"""
marca.py — genera las hojas de estilo del logo de Essity a partir de las máscaras de recursos/marca/.

El logo se dibuja con dos máscaras PNG (parte oscura y parte clara de las "e" y el nombre) pintadas con los
colores de cada programa, así se adapta solo al tono de la línea (rosado Tampones, morado Absorbentes, verde
Wipes, naranja Materias primas). Se usa en el encabezado (a la derecha) y como marca de agua difuminada.

    python3 herramientas/marca.py
"""
import base64, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
M = R / 'recursos' / 'marca'
uri = lambda n: 'data:image/png;base64,' + base64.b64encode((M / n).read_bytes()).decode()

PLANTILLA = '''/* ═══════════════════════════════════════════════════════════════════════════════════════════════
 * LOGO DE ESSITY (generado por herramientas/marca.py; no editar a mano)
 *    Dos máscaras: .mk-o (parte oscura) y .mk-c (parte clara), pintadas con los colores del programa.
 *    .marca-essity: logo completo a la derecha del encabezado.
 *    .marca-agua:   las "e" en grande, difuminadas, al fondo del área de trabajo.
 * ═══════════════════════════════════════════════════════════════════════════════════════════════ */
.marca-essity {
  position: relative;
  flex: 0 0 auto;
  width: 96px;
  height: 26px;
  margin-left: 14px;
  padding-left: 14px;
  box-sizing: content-box;
  border-left: 1px solid rgba(0, 0, 0, 0.12);
  opacity: 0.92;
  transition: opacity 0.2s, filter 0.2s;
}
.marca-essity:hover {
  opacity: 1;
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.18));
}
.marca-essity i,
.marca-agua i {
  position: absolute;
  inset: 0;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-size: contain;
  mask-size: contain;
  -webkit-mask-position: left center;
  mask-position: left center;
}
.marca-essity i {
  left: 14px;
}
.marca-essity .mk-o {
  background: %(oscuro)s;
  -webkit-mask-image: url(%(o)s);
  mask-image: url(%(o)s);
}
.marca-essity .mk-c {
  background: %(claro)s;
  -webkit-mask-image: url(%(c)s);
  mask-image: url(%(c)s);
}
.marca-agua {
  position: fixed;
  right: 28px;
  bottom: 22px;
  width: 190px;
  height: 206px;
  pointer-events: none;
  z-index: 0;
  opacity: 0.07;
  filter: blur(1.5px);
}
.marca-agua .mk-o {
  background: %(oscuro)s;
  -webkit-mask-image: url(%(io)s);
  mask-image: url(%(io)s);
}
.marca-agua .mk-c {
  background: %(claro)s;
  -webkit-mask-image: url(%(ic)s);
  mask-image: url(%(ic)s);
}
@media print {
  .marca-agua {
    display: none;
  }
}
'''
base = dict(o=uri('oscuro.png'), c=uri('claro.png'), io=uri('icono_oscuro.png'), ic=uri('icono_claro.png'))
# programa común: el tono se rota al construir (rosado → morado / verde), por eso se usan sus variables
(R / 'programa/estilos/23-marca-essity.css').write_text(PLANTILLA % dict(base, oscuro='var(--brand)', claro='var(--brand-2)'), encoding='utf-8')
(R / 'materias-primas/estilos/24-marca-essity.css').write_text(PLANTILLA % dict(base, oscuro='#9a3412', claro='var(--brand)'), encoding='utf-8')
print('marca: 2 hojas generadas')
