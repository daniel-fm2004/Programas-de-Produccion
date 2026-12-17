# Programas de producción · Essity — Planta Cauca

Una carpeta por programa. Al abrir cada una, lo primero es la página del programa (`Programa_….html`, se abre con
doble clic, sin internet). Es una página corta: carga los estilos, la configuración y el código desde la carpeta
`Desglose/` que está a su lado, donde el programa está separado en archivos y orientado a objetos. Un cambio en
`Desglose/` se ve al volver a abrir la página. Las dos cosas deben ir siempre juntas.

Para compartir un programa por correo o en el Drive como un solo archivo, se usa la versión empaquetada (todo dentro
de un `.html`), que es la que está en el Drive.

```
Tampones/          Programa_Tampones.html          Desglose/
Absorbentes/       Programa_Absorbentes.html       Desglose/
Wipes/             Programa_Wipes.html             Desglose/
Materias-Primas/   Programa_Materias_Primas.html   Desglose/
```

Cada `Desglose/` tiene su `README.md` con la estructura y una tabla **“Dónde cambio…”** (agregar una máquina,
variaciones, cálculo, descarga del Excel…). 
Separado así, el programa da exactamente los mismos resultados que la versión empaquetada: se compararon 219 pantallas y
ventanas con los Excel de diciembre, más 1.116 clics al azar sin errores.

La rama `version-estable` guarda una copia completa anterior.
