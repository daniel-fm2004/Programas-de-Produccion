# Modelo de secuenciación · Materias primas

Propone **una secuencia por máquina** (CAST LINE 1, CAST LINE 2, PERFORADORA, INYECTORA 2) desde un corte,
respetando lo planeado y llenando la capacidad que sobra con los pedidos más prioritarios.

| Archivo | Qué es |
|---|---|
| `modelo_rl_mp.py` | **Modelo actual (híbrido):** capa de memoria GRU + agente de aprendizaje por refuerzo (PPO) + máscara de acciones, entrenado sobre un simulador de eventos discretos de la planta. Solo numpy. |
| `modelo_mp.py` | Modelo anterior: redes neuronales + lógica difusa + algoritmo genético (sigue disponible). |
| `GuardarPedidosOutlook.bas` | Macro de Outlook que guarda en una carpeta los Excel de pedidos que llegan por correo. |

## Modelo híbrido: las tres capas

1. **Memoria (GRU).** Lee los últimos 14 días de cada máquina (minutos del MOT, kg planeados, kg reales,
   cumplimiento del día y atraso acumulado) y los resume en un vector de contexto. Se entrena prediciendo el
   cumplimiento del día siguiente; esa predicción también fija el ritmo de cada máquina en el simulador.
2. **Decisión (PPO).** Cada vez que una máquina queda libre, el agente puntúa las órdenes candidatas (planeada
   o nueva, holgura, prioridad difusa, riesgo, kg, cambio que genera, atraso si se hace ya, contexto de la
   máquina) y escoge la siguiente. Arranca imitando la regla base y luego mejora con PPO.
3. **Robustez (máscara).** Antes del softmax, las órdenes inválidas reciben −∞: cerradas o ya hechas, máquina
   no permitida en DATOS, sin capacidad en el horizonte (mantenimiento o fin de mes), falta de materia prima,
   pedidos nuevos que le quitarían capacidad a lo planeado, reordenamientos que dejarían por fuera otra orden
   planeada que sí cabía, órdenes que pasarían por encima de un paro de la secuencia, y cualquier otra mientras
   haya una orden en curso. En la app, cada propuesta del agente se compara con la regla base en el mismo
   simulador y se entrega la de menor costo.

La recompensa es menos el costo del modelo anterior: atraso ponderado por la prioridad difusa, minutos de
cambio (60 si cambia el semielaborado, 90 si también el gramaje), castigo por dejar pedidos por fuera y por
alejarse del plan. El simulador de Python (`Sim`) y el de la app (`js/nucleo/modelo-rl.js`) son el mismo:
con la misma política dan exactamente la misma secuencia.

## Cómo se usa

1. **Exportar estados.** En la app, *Propuesta de secuencia → Modelo avanzado → Exportar estado para entrenar*,
   en varios cortes (una semana distinta cada vez, y un inicio de mes). Cada uno descarga
   `estado_rl_AAAA-MM-DD.json`.
2. **Entrenar** (en el PC, unos 10 minutos):

   ```
   python modelo_rl_mp.py entrenar --estados estado_rl_*.json --salida politica_mp.json
   ```

   Muestra el costo de la regla base y el de la política; guarda la mejor en `politica_mp.json`.
3. **Usar.** En la app, *Cargar política entrenada…* → `politica_mp.json` (queda guardada en el navegador).
   En la barra, *Modelo: Red + RL* y *Generar propuesta*. Cada fila dice por qué quedó ahí, incluida la
   probabilidad con la que la política la escogió.

Con más cortes, la política aprende mejor; conviene reentrenar cada mes con los estados nuevos.

Requisitos: Python 3.9 o más reciente con `numpy` (`pip install numpy`). El modelo anterior además usa
`openpyxl`.

## Modelo anterior (lógica difusa + genético)

```
python modelo_mp.py --programa "06.Programa de producción MP.xlsm" ^
                    --historial "pedidos para planta Materias Primas.xlsx" ^
                    --estado estado_al_corte_2026-12-14.json
```

Deja `propuesta_mp.json` para *Cargar propuesta del modelo…*. Centros: CO12 y CO50 = Rionegro, CO60 y
CO61 = Cauca, EC10 = Ecuador.
