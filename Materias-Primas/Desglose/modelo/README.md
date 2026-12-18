# Modelo de secuenciación · Materias primas

Propone, cada semana, **una secuencia por máquina** (CAST LINE 1, CAST LINE 2, PERFORADORA) con los pedidos
pendientes al corte. Es lo único que corre por fuera del programa HTML; todo lo demás sigue en el HTML.

| Archivo | Qué es |
|---|---|
| `modelo_mp.py` | El modelo: red neuronal + lógica difusa + algoritmo genético (comentado bloque por bloque). |
| `GuardarPedidosOutlook.bas` | Macro de Outlook que guarda en una carpeta los Excel de pedidos que llegan por correo. |

## Cómo se usa (cada semana)

1. En el programa HTML, hoja **Propuesta de secuencia** → elegir el corte → **Exportar estado al corte**.
   Descarga `estado_al_corte_AAAA-MM-DD.json`: lo producido por pedido hasta el corte, todos los pedidos
   (también los importados del correo; los cancelados van marcados) y los minutos disponibles de cada máquina
   en la semana, ya sin los paros programados.
2. Correr el modelo:

   ```
   python modelo_mp.py --programa "06.Programa de producción MP.xlsm" ^
                       --historial "pedidos para planta Materias Primas.xlsx" ^
                       --estado estado_al_corte_2026-12-14.json
   ```

   Tarda alrededor de medio minuto y deja `propuesta_mp.json` y `propuesta_mp.xlsx`.
3. En la misma hoja, **Cargar propuesta del modelo…** → `propuesta_mp.json`. Se ve la secuencia de cada máquina
   con inicio, fin, cambio, atraso, prioridad y la razón de cada posición; aparte, lo que queda para la semana
   siguiente y la demanda esperada por cliente.

Requisitos: Python 3.9 o más reciente, con `numpy` y `openpyxl` (`pip install numpy openpyxl`).

## Qué hace por dentro

- **Red neuronal** (perceptrón multicapa, solo numpy): aprende la velocidad real de cada semielaborado en cada
  máquina, la demanda de la próxima semana por cliente y el riesgo de atraso de cada pedido.
- **Lógica difusa** (Mamdani): con la holgura de entrega, el riesgo y el tamaño del pedido da una prioridad de 0 a 1.
- **Algoritmo genético con búsqueda local**: ordena los pedidos y elige máquina solo entre las permitidas por el
  código madre (por ejemplo, los PCR solo van a la CAST LINE 1); minimiza el atraso ponderado por la prioridad y
  los cambios de semielaborado y de gramaje, sin pasar la capacidad de la semana.

Todo lo ajustable (tiempos de cambio, reserva para demanda, centros → cliente, tamaño de la red, del genético…)
está en la sección **PARÁMETROS** al inicio de `modelo_mp.py`. Centros: CO12 y CO50 = Rionegro, CO60 y
CO61 = Cauca, EC10 = Ecuador.
