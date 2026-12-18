#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MODELO DE SECUENCIACIÓN · PROGRAMA DE MATERIAS PRIMAS (Essity, planta Cauca)
=============================================================================

Metaheurística guiada por una red neuronal y por lógica difusa.

    1. RED NEURONAL (perceptrón multicapa escrito con numpy, sin otras librerías)
       Aprende del programa y del historial de pedidos tres cosas:
         a. Velocidad real (kg/min) de cada semielaborado en cada máquina, a partir de
            sus rasgos (gramaje, ancho, PCR, color, tipo, máquina). Sirve también para
            códigos nuevos que aún no tienen velocidad medida.
         b. Demanda de la próxima semana por cliente (Rionegro, Cauca, Ecuador,
            Rep. Dominicana), a partir de las semanas anteriores y la época del año.
         c. Riesgo de atraso de un pedido (0 a 1), aprendido repitiendo el historial
            semana a semana contra la capacidad de cada máquina.

    2. LÓGICA DIFUSA (Mamdani, funciones triangulares, defuzzificación por centroide)
       Convierte holgura de entrega, riesgo de atraso y tamaño del pedido en una
       prioridad de 0 a 1, con reglas en lenguaje natural (ver REGLAS_DIFUSAS).

    3. METAHEURÍSTICA (algoritmo genético con búsqueda local)
       Arma UNA SECUENCIA POR MÁQUINA para la semana que empieza en el corte:
         - cada pedido solo va a las máquinas permitidas por su código madre (DATOS);
           p. ej. los polietilenos PCR solo a la CAST LINE 1;
         - los que pueden ir a dos máquinas se reparten según la carga;
         - se minimiza el atraso ponderado por la prioridad difusa y los cambios de
           semielaborado, sin pasar la capacidad de la semana;
         - lo que no cabe queda como pendiente para la semana siguiente.

USO
---
    python modelo_mp.py --programa "06.Programa de producción MP.xlsm" \\
                        --historial "pedidos para planta Materias Primas.xlsx" \\
                        [--estado estado_mp.json] [--corte 2026-12-14] [--salida propuesta_mp]

    --estado   archivo que exporta el programa HTML ("Exportar estado al corte"): pedidos
               en curso con lo ya producido y la capacidad disponible por máquina. Si no se
               da, se toma todo lo pedido en PEDIDOS CLIENTES como pendiente.
    --salida   genera propuesta_mp.json (para cargar en el programa HTML) y
               propuesta_mp.xlsx (para revisar a mano).

Requisitos: Python 3.9+, numpy y openpyxl  (pip install numpy openpyxl)

Todo lo que se puede ajustar a mano está en la sección PARÁMETROS, justo abajo.
"""
import argparse
import datetime as dt
import json
import math
import re
import sys
from collections import defaultdict

import numpy as np
import openpyxl

# ════════════════════════════════════════════════════════════════════════════════════
# PARÁMETROS (ajustables a mano)
# ════════════════════════════════════════════════════════════════════════════════════
# --- Generales -----------------------------------------------------------------------
SEMILLA = 7                      # semilla del azar: con la misma semilla y los mismos datos sale la misma propuesta
DIAS_HORIZONTE = 7               # días que cubre la propuesta desde el corte (el corte es semanal)
MIN_DIA = 1440                   # minutos de un día (24 h × 60)

# --- Tiempos de cambio entre pedidos en la misma máquina ----------------------------------
CAMBIO_SE_MIN = 60               # minutos de cambio cuando cambia el semielaborado (madre)
CAMBIO_GRAMAJE_MIN = 90          # minutos de cambio cuando además cambia el gramaje

# --- Reserva de capacidad para la demanda que viene -------------------------------------
RESERVA_DEMANDA = 0.5            # fracción de la demanda pronosticada de la próxima semana que se reserva
RESERVA_MAX = 0.25               # la reserva nunca pasa de este % de la capacidad de la máquina

# --- Limpieza del historial -------------------------------------------------------------
KG_MAX_PEDIDO = 50000            # pedidos históricos por encima se descartan (no son kg de película)

# --- Algoritmo genético -----------------------------------------------------------------
GA_POBLACION = 60                # secuencias candidatas que compiten en cada generación
GA_GENERACIONES = 250            # rondas de cruce y mutación (más = mejor resultado, pero más lento)
GA_MUTACION = 0.25               # probabilidad de intercambiar dos pedidos o cambiar la máquina de uno

# --- Red neuronal -----------------------------------------------------------------------
RED_CAPAS = (16, 8)              # neuronas de cada capa oculta
RED_EPOCAS = 1500                # vueltas de entrenamiento sobre todos los datos
RED_TASA = 0.01                  # tasa de aprendizaje (tamaño del paso del optimizador Adam)

# --- Máquinas que se secuencian ---------------------------------------------------------
# Deben escribirse igual que en la columna "Máquina" de la hoja DATOS del programa.
MAQUINAS = ["CAST LINE 1", "CAST LINE 2", "PERFORADORA", "INYECTORA 2"]

# --- Clientes ---------------------------------------------------------------------------
# Centro de SAP (columna B de PEDIDOS CLIENTES) → cliente. Si un centro no está aquí se toma como RIONEGRO.
CENTROS = {"CO12": "RIONEGRO", "CO50": "RIONEGRO", "CO60": "CAUCA", "CO61": "CAUCA",
           "EC10": "ECUADOR", "DO10": "REP. DOMINICANA"}
# Clientes para los que la red neuronal pronostica demanda.
CLIENTES = ["RIONEGRO", "CAUCA", "ECUADOR", "REP. DOMINICANA"]

# ════════════════════════════════════════════════════════════════════════════════════
# UTILIDADES
# ════════════════════════════════════════════════════════════════════════════════════
def num(v, d=0.0):
    """Convierte una celda a número; si está vacía o no es número, devuelve d (0 por defecto)."""
    try:
        if v is None or v == "":
            return d
        return float(v)
    except (TypeError, ValueError):
        return d


def fecha(v):
    """Convierte una celda o un texto (AAAA-MM-DD, DD/MM/AAAA o ISO con hora) a fecha y hora; None si no se puede."""
    if isinstance(v, dt.datetime):
        return v
    if isinstance(v, dt.date):
        return dt.datetime(v.year, v.month, v.day)
    if isinstance(v, str):
        for f in ("%Y-%m-%d", "%d/%m/%Y", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M"):
            try:
                return dt.datetime.strptime(v[:19], f)
            except ValueError:
                pass
    return None


def codigo(v):
    """Código de material como texto, sin el ".0" que deja Excel en los números (5306446.0 → "5306446")."""
    if v is None:
        return None
    s = str(v).strip()
    if s.endswith(".0"):
        s = s[:-2]
    return s or None


def rasgos_texto(desc):
    """Rasgos de un material a partir de su descripción: gramaje, ancho, PCR, color, tipo."""
    d = (desc or "").upper()
    # gramaje: número seguido de G ("16G", "16 G/M2"); ancho: 3-4 dígitos seguidos de MM ("1180MM")
    g = re.search(r"(\d{2}(?:[.,]\d)?)\s*G", d)
    a = re.search(r"(\d{3,4})\s*MM", d)
    return {
        "gramaje": float(g.group(1).replace(",", ".")) if g else 18.0,
        "ancho": float(a.group(1)) if a else 1200.0,
        "pcr": 1.0 if "PCR" in d else 0.0,
        "blanco": 1.0 if (" BL" in d or "BLANC" in d) else 0.0,
        "trans": 1.0 if "TRANS" in d or "TRS" in d else 0.0,
        "erb": 1.0 if "ERB" in d else 0.0,
        "carbo": 1.0 if "CARBO" in d else 0.0,
        "perf": 1.0 if "PERF" in d else 0.0,
        "bs": 1.0 if " BS" in d or d.startswith("BS") else 0.0,
    }


# Orden fijo de los rasgos cuando se pasan a la red neuronal.
RASGOS = ["gramaje", "ancho", "pcr", "blanco", "trans", "erb", "carbo", "perf", "bs"]


# ════════════════════════════════════════════════════════════════════════════════════
# 1. LECTURA DEL PROGRAMA Y DEL HISTORIAL
# ════════════════════════════════════════════════════════════════════════════════════
class Maestro:
    """DATOS del programa: PT (hija) → SE (madre) → máquinas permitidas y velocidades."""

    def __init__(self):
        self.pt_se = {}            # PT -> SE (de qué rollo madre sale cada referencia hija)
        self.desc = {}             # código -> descripción
        self.se_maq = defaultdict(set)   # SE -> máquinas donde se puede producir (p. ej. PCR solo CAST LINE 1)
        self.vel = {}              # (SE, máquina) -> kg/min real
        self.me = {}               # (SE, máquina) -> %ME

    def maquinas(self, se):
        """Máquinas permitidas para un semielaborado; si no está en DATOS se asume CAST LINE 1."""
        return sorted(self.se_maq.get(se, set())) or ["CAST LINE 1"]


def leer_programa(ruta):
    """Lee el programa (.xlsm): la hoja DATOS (maestro) y la hoja PEDIDOS CLIENTES (pedidos pendientes).
    Devuelve (Maestro, lista de pedidos)."""
    wb = openpyxl.load_workbook(ruta, read_only=True, data_only=True)
    m = Maestro()
    # DATOS: B = PT, C = descripción PT, D = SE (madre), E = descripción SE, G = máquina,
    #        H = %ME, I = velocidad nominal, P = velocidad real (se prefiere la real)
    for r in wb["DATOS"].iter_rows(min_row=2, values_only=True):
        pt, dpt, se, dse, maq = codigo(r[1]), r[2], codigo(r[3]), r[4], r[6]
        if not pt or not se or not maq or pt == "99999" or str(maq).upper() == "MÁQUINA":
            continue
        maq = str(maq).strip().upper()
        m.pt_se[pt] = se
        m.desc[pt] = str(dpt or "").strip()
        m.desc[se] = str(dse or "").strip()
        m.se_maq[se].add(maq)
        vr = num(r[15]) or num(r[8])
        if vr > 0:
            m.vel[(se, maq)] = vr
        if num(r[7]) > 0:
            m.me[(se, maq)] = num(r[7])
    # PEDIDOS CLIENTES: A = fecha pedido, B = centro, C = documento de compras, D = posición, E = material PT,
    #                   F = texto, G = fecha documento, H = fecha de entrega, I = cantidad, N = tipo,
    #                   O = código semi, P = descripción semi, Q = cantidad semi (kg de madre a producir)
    pedidos = []
    for r in wb["PEDIDOS CLIENTES"].iter_rows(min_row=2, values_only=True):
        mat = codigo(r[4])
        if not mat:
            continue
        se = codigo(r[14]) or m.pt_se.get(mat)
        kg_semi = num(r[16]) or num(r[8]) * 1.1     # sin cantidad semi: lo pedido + 10 % de desperdicio
        pedidos.append({
            "id": f"{codigo(r[2]) or ''}-{codigo(r[3]) or ''}",
            "centro": str(r[1] or "").strip(),
            "cliente": CENTROS.get(str(r[1] or "").strip(), "RIONEGRO"),
            "pt": mat, "desc_pt": str(r[5] or "").strip(),
            "se": se, "desc_se": str(r[15] or m.desc.get(se, "")).strip(),
            "tipo": str(r[13] or "").strip(),
            "fecha_pedido": fecha(r[0]) or fecha(r[6]),
            "fecha_entrega": fecha(r[7]),
            "kg": kg_semi, "kg_producido": 0.0,
        })
    wb.close()
    return m, pedidos


def cliente_de_hoja(nombre, centro=None):
    """Cliente de un pedido histórico: por su centro si lo trae; si no, por el nombre de la hoja."""
    if centro and str(centro).strip() in CENTROS:
        return CENTROS[str(centro).strip()]
    n = nombre.upper()
    if re.search(r"ECU", n):
        return "ECUADOR"
    if re.search(r"\bRD\b|REP|DOM", n):
        return "REP. DOMINICANA"
    if re.search(r"CAU", n):
        return "CAUCA"
    return "RIONEGRO"


def leer_historial(ruta):
    """Lee las hojas de pedidos (formatos variables) y devuelve una lista de pedidos históricos."""
    wb = openpyxl.load_workbook(ruta, read_only=True, data_only=True)
    filas = []
    # cada hoja puede tener otro formato: se busca la fila de títulos (la que tiene "Material")
    # en las primeras 15 filas y de ahí se ubican las columnas por su nombre
    for ws in wb.worksheets:
        datos = list(ws.iter_rows(min_row=1, max_row=min(ws.max_row or 0, 400), values_only=True))
        cab = None
        for i, r in enumerate(datos[:15]):
            celdas = [str(v).strip().lower() if v is not None else "" for v in r]
            if any(c.startswith("material") for c in celdas):
                cab = (i, celdas)
                break
        if not cab:
            continue
        i0, celdas = cab

        def col(*claves):
            """Posición de la primera columna cuyo título empieza por alguna de las claves."""
            for j, c in enumerate(celdas):
                if any(c.startswith(k) for k in claves):
                    return j
            return None

        c_mat, c_txt = col("material"), col("texto")
        c_ent, c_doc = col("fecha de entrega", "fecha entrega"), col("fecha documento", "fecha doc")
        c_cant, c_cen = col("cantidad", "ctd", "cant"), col("centro")
        if c_mat is None or c_cant is None:
            continue
        for r in datos[i0 + 1:]:
            if c_mat >= len(r):
                continue
            mat = codigo(r[c_mat])
            if not mat or not re.match(r"^\d{4,8}$", mat):
                continue
            kg = num(r[c_cant] if c_cant < len(r) else None)
            if kg <= 0:
                continue
            ent = fecha(r[c_ent]) if c_ent is not None and c_ent < len(r) else None
            doc = fecha(r[c_doc]) if c_doc is not None and c_doc < len(r) else None
            cen = r[c_cen] if c_cen is not None and c_cen < len(r) else None
            filas.append({
                "pt": mat, "desc": str(r[c_txt] or "") if c_txt is not None and c_txt < len(r) else "",
                # sin fecha de documento se estima 35 días antes de la entrega (plazo típico)
                "kg": kg, "entrega": ent, "documento": doc or (ent - dt.timedelta(days=35) if ent else None),
                "cliente": cliente_de_hoja(ws.title, cen),
            })
    wb.close()
    # solo películas en kg: fuera tapas de inyección (unidades) y valores atípicos
    return [f for f in filas if f["documento"] and f["kg"] <= KG_MAX_PEDIDO
            and not re.search(r"TAPA|ADL|SPOOL", f["desc"].upper())]


def aplicar_estado(pedidos, ruta):
    """Ajusta lo producido y la capacidad con el archivo que exporta el programa HTML."""
    with open(ruta, encoding="utf-8") as f:
        est = json.load(f)
    # Formato nuevo: la app manda TODOS los pedidos y reemplazan a los del Excel.
    # Formato anterior: solo trae lo producido por pedido y se descuenta de los del Excel.
    if est.get("reemplaza_pedidos"):
        # el programa HTML manda la lista completa (incluye pedidos del correo; sin los cancelados)
        pedidos[:] = []
        for p in est.get("pedidos", []):
            if p.get("cancelado") or not p.get("pt"):
                continue
            pedidos.append({
                "id": str(p.get("id")), "centro": p.get("centro", ""),
                "cliente": p.get("cliente") or CENTROS.get(str(p.get("centro", "")).strip(), "RIONEGRO"),
                "pt": codigo(p.get("pt")), "desc_pt": p.get("desc_pt", ""),
                "se": codigo(p.get("se")) or None, "desc_se": p.get("desc_se", ""),
                "tipo": p.get("tipo", ""),
                "fecha_pedido": fecha(p.get("fecha_pedido")), "fecha_entrega": fecha(p.get("fecha_entrega")),
                "kg": num(p.get("kg")), "kg_producido": num(p.get("kg_producido")),
            })
    else:
        hechos = {str(p.get("id")): num(p.get("kg_producido")) for p in est.get("pedidos", [])}
        for p in pedidos:
            if p["id"] in hechos:
                p["kg_producido"] = hechos[p["id"]]
    for n in est.get("pedidos_nuevos", []):
        pedidos.append(n)
    # minutos disponibles por máquina en la semana (ya sin paros) y fecha de corte
    cap = {k.upper(): num(v) for k, v in est.get("capacidad_min", {}).items()}
    corte = fecha(est.get("corte"))
    return cap, corte


# ════════════════════════════════════════════════════════════════════════════════════
# 2. RED NEURONAL (perceptrón multicapa con numpy)
# ════════════════════════════════════════════════════════════════════════════════════
class Red:
    """Perceptrón multicapa: entradas normalizadas → capas ocultas tanh → salida lineal o sigmoide."""

    def __init__(self, n_in, capas=RED_CAPAS, salida="lineal", semilla=SEMILLA):
        """n_in = número de entradas; salida "lineal" para valores (velocidad, kg) o "sigmoide" para
        probabilidades (riesgo 0 a 1). Los pesos arrancan pequeños al azar (inicialización de Xavier)."""
        rng = np.random.default_rng(semilla)
        tam = [n_in, *capas, 1]
        self.W = [rng.normal(0, 1 / math.sqrt(a), (a, b)) for a, b in zip(tam[:-1], tam[1:])]
        self.b = [np.zeros(b) for b in tam[1:]]
        self.salida = salida
        self.mu = self.sd = None
        self.ymu, self.ysd = 0.0, 1.0

    def _adelante(self, X):
        """Pasa los datos por la red y devuelve la salida de cada capa (se usa para entrenar y predecir)."""
        A = [X]
        for i, (W, b) in enumerate(zip(self.W, self.b)):
            z = A[-1] @ W + b
            if i < len(self.W) - 1:
                A.append(np.tanh(z))
            else:
                A.append(1 / (1 + np.exp(-z)) if self.salida == "sigmoide" else z)
        return A

    def entrenar(self, X, y, epocas=RED_EPOCAS, tasa=RED_TASA, l2=1e-3):
        """Ajusta los pesos para que la red reproduzca y a partir de X (error cuadrático medio).
        Normaliza entradas y salida, usa retropropagación con el optimizador Adam y una penalización l2
        que evita que la red se memorice los datos. Devuelve el error final (normalizado)."""
        X = np.asarray(X, float)
        y = np.asarray(y, float).reshape(-1, 1)
        self.mu, self.sd = X.mean(0), X.std(0) + 1e-9
        Xn = (X - self.mu) / self.sd
        if self.salida == "lineal":
            self.ymu, self.ysd = float(y.mean()), float(y.std() + 1e-9)
            yn = (y - self.ymu) / self.ysd
        else:
            yn = y
        mW = [np.zeros_like(W) for W in self.W]
        vW = [np.zeros_like(W) for W in self.W]
        mb = [np.zeros_like(b) for b in self.b]
        vb = [np.zeros_like(b) for b in self.b]
        perdida = None
        # mW/vW, mb/vb: promedios móviles del gradiente y de su cuadrado (memoria de Adam)
        for t in range(1, epocas + 1):            # Adam, lote completo
            A = self._adelante(Xn)
            d = (A[-1] - yn) / len(Xn)
            perdida = float(np.mean((A[-1] - yn) ** 2))
            for i in range(len(self.W) - 1, -1, -1):   # de la última capa a la primera (retropropagación)
                gW = A[i].T @ d + l2 * self.W[i]
                gb = d.sum(0)
                if i > 0:
                    d = (d @ self.W[i].T) * (1 - A[i] ** 2)
                for P, G, M, V in ((self.W, gW, mW, vW), (self.b, gb, mb, vb)):
                    M[i] = 0.9 * M[i] + 0.1 * G
                    V[i] = 0.999 * V[i] + 0.001 * G * G
                    P[i] = P[i] - tasa * (M[i] / (1 - 0.9 ** t)) / (np.sqrt(V[i] / (1 - 0.999 ** t)) + 1e-8)
        return perdida

    def predecir(self, X):
        """Predice con la red entrenada (devuelve en las unidades originales de y)."""
        X = (np.asarray(X, float) - self.mu) / self.sd
        out = self._adelante(X)[-1].ravel()
        return out * self.ysd + self.ymu if self.salida == "lineal" else out


def vector_material(desc, maquina):
    """Entradas de la red de velocidad: rasgos del material + la máquina codificada (1 en su posición)."""
    r = rasgos_texto(desc)
    return [r[k] for k in RASGOS] + [1.0 if maquina == m else 0.0 for m in MAQUINAS]


def red_velocidad(m):
    """a. Velocidad real (kg/min) por semielaborado y máquina."""
    # cada par (semielaborado, máquina) con velocidad real en DATOS es un ejemplo de entrenamiento
    X, y = [], []
    for (se, maq), v in m.vel.items():
        X.append(vector_material(m.desc.get(se, ""), maq))
        y.append(v)
    if len(X) < 5:
        return None, None
    red = Red(len(X[0]))
    perdida = red.entrenar(X, y)
    return red, perdida


def semana(d):
    """Lunes de la semana de una fecha (para agrupar el historial por semanas)."""
    return (d - dt.timedelta(days=d.weekday())).date()


def red_demanda(hist):
    """b. Demanda de la próxima semana por cliente (kg), con rezagos de 4 semanas y estacionalidad."""
    # kg pedidos por cliente y por semana
    serie = defaultdict(lambda: defaultdict(float))
    for h in hist:
        serie[h["cliente"]][semana(h["documento"])] += h["kg"]
    if not serie:
        return None, {}
    todas = sorted({s for c in serie.values() for s in c})
    if len(todas) < 8:
        return None, {}
    # todas las semanas seguidas (las que no tuvieron pedidos cuentan como 0)
    sem = [todas[0] + dt.timedelta(weeks=i) for i in range((todas[-1] - todas[0]).days // 7 + 1)]
    X, y = [], []
    for c in CLIENTES:
        v = [serie[c].get(s, 0.0) for s in sem]
        # entrada: kg de las 4 semanas anteriores + época del año (seno y coseno de la semana) + cliente
        # salida: kg de la semana siguiente
        for i in range(4, len(sem)):
            ang = 2 * math.pi * sem[i].isocalendar()[1] / 52
            X.append(v[i - 4:i] + [math.sin(ang), math.cos(ang)] + [1.0 if c == k else 0.0 for k in CLIENTES])
            y.append(v[i])
    red = Red(len(X[0]), capas=(12, 6))
    red.entrenar(X, y, epocas=1200)
    # se guardan las últimas 4 semanas (para pronosticar) y el pico del último año (tope del pronóstico)
    ultimas = {c: [serie[c].get(s, 0.0) for s in sem[-4:]] for c in CLIENTES}
    ultimas["_tope"] = {c: max([serie[c].get(s, 0.0) for s in sem[-52:]] or [0.0]) for c in CLIENTES}
    return red, ultimas


def pronostico_demanda(red, ultimas, corte):
    """kg que se espera pida cada cliente la semana del corte, según la red de demanda."""
    if red is None:
        return {}
    ang = 2 * math.pi * corte.isocalendar()[1] / 52
    out = {}
    for c in CLIENTES:
        x = ultimas[c] + [math.sin(ang), math.cos(ang)] + [1.0 if c == k else 0.0 for k in CLIENTES]
        out[c] = min(ultimas["_tope"][c], max(0.0, float(red.predecir([x])[0])))   # nunca más que el pico del último año
    return out


def vector_riesgo(holgura_dias, kg, carga_previa_min, cap_min, gramaje):
    """Entradas de la red de riesgo: días hasta la entrega, toneladas, qué tan cargada está ya la máquina
    (0 = vacía, 1 = llena) y gramaje."""
    return [holgura_dias, kg / 1000.0, carga_previa_min / max(cap_min, 1), gramaje]


def red_riesgo(hist, m, vel_red):
    """c. Riesgo de atraso: se repite el historial semana a semana (EDD por máquina) y se aprende
    qué pedidos terminaron después de su fecha de entrega."""
    if not hist:
        return None
    por_sem = defaultdict(list)
    for h in hist:
        if h["entrega"]:
            por_sem[semana(h["documento"])].append(h)
    cola = defaultdict(list)      # pedidos esperando turno en cada máquina
    X, y = [], []
    # semana por semana: los pedidos que llegan entran a la cola de su máquina y se producen por fecha de
    # entrega (EDD); cada pedido deja un ejemplo: sus datos → ¿terminó tarde? (1) o a tiempo (0)
    for s in sorted(por_sem):
        inicio = dt.datetime.combine(s, dt.time(6))
        for h in por_sem[s]:
            se = m.pt_se.get(h["pt"], h["pt"])
            maq = m.maquinas(se)[0]
            cola[maq].append((h, se))
        for maq, lista in cola.items():
            lista.sort(key=lambda t: t[0]["entrega"])
            t = 0.0
            cap = DIAS_HORIZONTE * MIN_DIA
            resto = []
            for h, se in lista:
                v = velocidad(m, vel_red, se, maq)
                dur = h["kg"] * 1.1 / max(v, 0.1)
                fin = inicio + dt.timedelta(minutes=t + dur)
                hol = (h["entrega"] - inicio).total_seconds() / 86400
                r = rasgos_texto(h.get("desc") or m.desc.get(se, ""))
                X.append(vector_riesgo(hol, h["kg"], t, cap, r["gramaje"]))
                y.append(1.0 if fin > h["entrega"] else 0.0)
                t += dur
                if t > cap:
                    resto.append((h, se))
            cola[maq] = resto[-40:]               # lo que no cupo pasa a la semana siguiente
    # sin suficientes ejemplos, o si todos fueron a tiempo (o todos tarde), no hay nada que aprender
    if len(X) < 20 or len(set(y)) < 2:
        return None
    red = Red(4, capas=(10, 5), salida="sigmoide")
    red.entrenar(X, y, epocas=1200)
    return red


def velocidad(m, vel_red, se, maq):
    """Velocidad (kg/min) de un semielaborado en una máquina: la real de DATOS si existe; si no, la que
    estima la red neuronal por sus rasgos; y si tampoco hay red, 5 kg/min."""
    v = m.vel.get((se, maq))
    if v:
        return v
    if vel_red is not None:
        return max(0.5, float(vel_red.predecir([vector_material(m.desc.get(se, ""), maq)])[0]))
    return 5.0


# ════════════════════════════════════════════════════════════════════════════════════
# 3. LÓGICA DIFUSA (Mamdani)
# ════════════════════════════════════════════════════════════════════════════════════
def tri(x, a, b, c):
    """Pertenencia triangular: 0 fuera de [a, c], sube hasta 1 en b y baja otra vez.
    Si a = b (o b = c) el triángulo queda abierto hacia ese lado (hombro)."""
    if x <= a or x >= c:
        return 1.0 if (x == b) else (1.0 if (a == b and x <= a) or (b == c and x >= c) else 0.0)
    return (x - a) / (b - a) if x < b else (c - x) / (c - b)


# Conjuntos difusos (a, b, c) de cada variable:
#   holgura  = días entre el corte y la fecha de entrega (negativo = ya vencido)
#   riesgo   = probabilidad de atraso que da la red neuronal (0 a 1)
#   tamaño   = kg pendientes del pedido
#   prioridad = salida (0 a 1)
CONJ_HOLGURA = {"vencido": (-60, -60, 0), "critica": (-2, 2, 6), "ajustada": (3, 8, 14), "amplia": (10, 30, 90)}
CONJ_RIESGO = {"bajo": (0, 0, 0.4), "medio": (0.2, 0.5, 0.8), "alto": (0.6, 1, 1)}
CONJ_TAMANO = {"pequeno": (0, 0, 3000), "mediano": (1500, 5000, 9000), "grande": (7000, 20000, 20000)}
CONJ_PRIORIDAD = {"baja": (0, 0, 0.4), "media": (0.25, 0.5, 0.75), "alta": (0.6, 0.8, 0.95), "urgente": (0.85, 1, 1)}

# Reglas "SI holgura es … Y riesgo es … Y tamaño es … ENTONCES prioridad es …".
# Se pueden agregar o cambiar reglas aquí, usando los nombres de los conjuntos de arriba.
REGLAS_DIFUSAS = [
    # (holgura, riesgo, tamaño) -> prioridad          (None = cualquiera)
    (("vencido", None, None), "urgente"),
    (("critica", "alto", None), "urgente"),
    (("critica", "medio", None), "alta"),
    (("critica", "bajo", None), "alta"),
    (("ajustada", "alto", None), "alta"),
    (("ajustada", "medio", "grande"), "alta"),
    (("ajustada", "medio", None), "media"),
    (("ajustada", "bajo", None), "media"),
    (("amplia", "alto", None), "media"),
    (("amplia", "medio", "grande"), "media"),
    (("amplia", None, "pequeno"), "baja"),
    (("amplia", "bajo", None), "baja"),
]


def prioridad_difusa(holgura, riesgo, kg):
    """Prioridad 0 a 1 de un pedido (inferencia de Mamdani):
    1. qué tanto pertenece cada dato a cada conjunto (fuzzificación);
    2. fuerza de cada regla = el mínimo de sus condiciones; cada salida se queda con la regla más fuerte;
    3. se recortan los conjuntos de salida con esa fuerza, se unen y se toma el centro de gravedad."""
    g = {
        "h": {k: tri(max(-60, min(90, holgura)), *v) for k, v in CONJ_HOLGURA.items()},
        "r": {k: tri(riesgo, *v) for k, v in CONJ_RIESGO.items()},
        "t": {k: tri(min(kg, 20000), *v) for k, v in CONJ_TAMANO.items()},
    }
    fuerza = defaultdict(float)
    for (h, r, t), sal in REGLAS_DIFUSAS:
        w = min(g["h"][h] if h else 1, g["r"][r] if r else 1, g["t"][t] if t else 1)
        fuerza[sal] = max(fuerza[sal], w)
    xs = np.linspace(0, 1, 101)
    agreg = np.zeros_like(xs)
    for sal, w in fuerza.items():
        a, b, c = CONJ_PRIORIDAD[sal]
        agreg = np.maximum(agreg, np.minimum(w, [tri(x, a, b, c) for x in xs]))
    if agreg.sum() == 0:
        return 0.5
    return float((xs * agreg).sum() / agreg.sum())


# ════════════════════════════════════════════════════════════════════════════════════
# 4. METAHEURÍSTICA (algoritmo genético + búsqueda local) · una secuencia por máquina
# ════════════════════════════════════════════════════════════════════════════════════
def cambio(a, b, m):
    """Minutos de cambio al pasar del semielaborado a al b en la misma máquina (0 si es el mismo)."""
    if a is None or a == b:
        return 0.0
    ga = rasgos_texto(m.desc.get(a, ""))["gramaje"]
    gb = rasgos_texto(m.desc.get(b, ""))["gramaje"]
    return CAMBIO_GRAMAJE_MIN if ga != gb else CAMBIO_SE_MIN


def evaluar(cromosoma, tareas, m, vel_red, corte, cap):
    """cromosoma = (orden, máquina elegida por tarea). Devuelve costo y plan."""
    # Costo = atraso de cada pedido × su prioridad + minutos de cambio + castigo por dejar pedidos por fuera.
    # Se recorre el orden y cada pedido se pone al final de su máquina, después del cambio que necesite.
    orden, maqs = cromosoma
    t = defaultdict(float)        # minuto en que queda libre cada máquina (desde el corte)
    ultimo = {}
    costo = 0.0
    plan = defaultdict(list)
    for i in orden:
        tk = tareas[i]
        maq = maqs[i]
        c = cambio(ultimo.get(maq), tk["se"], m)
        dur = tk["kg_pend"] / max(velocidad(m, vel_red, tk["se"], maq), 0.1)
        ini = t[maq] + c
        fin = ini + dur
        if fin > cap.get(maq, DIAS_HORIZONTE * MIN_DIA):
            # no cabe esta semana: pasa a la siguiente. Se cobra como si terminara después del horizonte,
            # para que dejar por fuera un pedido vencido o urgente siempre salga más caro que hacerlo.
            fin_sig = corte + dt.timedelta(days=DIAS_HORIZONTE + 3)
            atraso_sig = max(0.0, (fin_sig - tk["entrega"]).total_seconds() / 86400) if tk["entrega"] else 0
            costo += (atraso_sig + 1) * (1 + 9 * tk["prioridad"]) * 100 + 2000 * tk["prioridad"]
            plan[maq + "|pendiente"].append((i, None, None, c))
            continue
        t[maq] = fin
        ultimo[maq] = tk["se"]
        fin_dt = corte + dt.timedelta(minutes=fin)
        atraso = max(0.0, (fin_dt - tk["entrega"]).total_seconds() / 86400) if tk["entrega"] else 0
        costo += atraso * (1 + 9 * tk["prioridad"]) * 100 + c
        costo += fin / MIN_DIA * tk["prioridad"]   # lo prioritario, más temprano
        plan[maq].append((i, ini, fin, c))
    return costo, plan


def genetico(tareas, m, vel_red, corte, cap, rng):
    """Busca la secuencia de menor costo. Cada individuo es (orden de los pedidos, máquina de cada pedido).
    Devuelve el mejor individuo y su plan por máquina."""
    n = len(tareas)
    if n == 0:
        return None, {}
    opciones = [tk["maquinas"] for tk in tareas]

    def aleatorio():
        """Individuo al azar: orden cualquiera y una máquina permitida al azar para cada pedido."""
        orden = list(rng.permutation(n))
        return (orden, [rng.choice(o) for o in opciones])

    def edd():
        """Individuo semilla: por fecha de entrega (lo más urgente primero) y cada pedido a la máquina
        permitida menos cargada. Asegura que el genético nunca dé algo peor que la regla simple."""
        orden = sorted(range(n), key=lambda i: (tareas[i]["entrega"] or corte + dt.timedelta(days=99),
                                                -tareas[i]["prioridad"]))
        carga = defaultdict(float)
        maqs = []
        for i in range(n):
            o = opciones[i]
            mejor = min(o, key=lambda q: carga[q])
            carga[mejor] += tareas[i]["kg_pend"] / max(velocidad(m, vel_red, tareas[i]["se"], mejor), 0.1)
            maqs.append(mejor)
        return (orden, maqs)

    # población inicial: la semilla EDD + individuos al azar
    pob = [edd()] + [aleatorio() for _ in range(GA_POBLACION - 1)]
    puntaje = [evaluar(c, tareas, m, vel_red, corte, cap)[0] for c in pob]
    for _ in range(GA_GENERACIONES):
        nueva = []
        # élite: los 4 mejores pasan tal cual a la siguiente generación
        elite = sorted(range(len(pob)), key=lambda i: puntaje[i])[:4]
        nueva.extend(pob[i] for i in elite)
        while len(nueva) < GA_POBLACION:
            # selección por torneo: de 3 al azar gana el de menor costo (dos veces: padre y madre)
            a, b = (min(rng.choice(len(pob), 3), key=lambda i: puntaje[i]) for _ in range(2))
            pa, pb = pob[a], pob[b]
            # cruce de orden (OX): el hijo toma un tramo del padre y el resto en el orden de la madre
            x1, x2 = sorted(rng.choice(n + 1, 2, replace=False)) if n > 1 else (0, n)
            medio = pa[0][x1:x2]
            resto = [g for g in pb[0] if g not in medio]
            hijo = resto[:x1] + medio + resto[x1:]
            # la máquina de cada pedido se hereda al azar de uno de los dos
            maqs = [pa[1][i] if rng.random() < 0.5 else pb[1][i] for i in range(n)]
            # mutaciones: intercambiar dos pedidos de lugar / mover un pedido a otra máquina permitida
            if rng.random() < GA_MUTACION and n > 1:
                i, j = rng.choice(n, 2, replace=False)
                hijo[i], hijo[j] = hijo[j], hijo[i]
            if rng.random() < GA_MUTACION:
                k = rng.integers(n)
                maqs[k] = rng.choice(opciones[k])
            nueva.append((hijo, maqs))
        pob = nueva
        puntaje = [evaluar(c, tareas, m, vel_red, corte, cap)[0] for c in pob]
    mejor = pob[int(np.argmin(puntaje))]
    # búsqueda local: se prueba intercambiar cada par de pedidos vecinos y se deja el cambio si baja el
    # costo; se repite hasta que ningún intercambio mejore
    costo, _ = evaluar(mejor, tareas, m, vel_red, corte, cap)
    mejoro = True
    while mejoro:
        mejoro = False
        for i in range(n - 1):
            o = list(mejor[0])
            o[i], o[i + 1] = o[i + 1], o[i]
            c2, _ = evaluar((o, mejor[1]), tareas, m, vel_red, corte, cap)
            if c2 < costo - 1e-9:
                mejor, costo, mejoro = (o, mejor[1]), c2, True
    return mejor, evaluar(mejor, tareas, m, vel_red, corte, cap)[1]


# ════════════════════════════════════════════════════════════════════════════════════
# 5. PROPUESTA
# ════════════════════════════════════════════════════════════════════════════════════
def razon(tk, maq, c, atraso_dias, primero=False):
    """Texto corto que explica por qué el pedido quedó en esa posición (se ve en la app y en el Excel)."""
    partes = []
    if tk["entrega"]:
        partes.append(f"entrega {tk['entrega']:%d-%b}, holgura {tk['holgura']:.0f} días")
    if atraso_dias > 0:
        partes.append(f"riesgo: termina {atraso_dias:.1f} días tarde")
    if c == 0 and not primero:
        partes.append("mismo semielaborado que el anterior (sin cambio)")
    if len(tk["maquinas"]) == 1:
        partes.append(f"solo puede ir en {maq}")
    partes.append(f"prioridad {tk['prioridad']:.2f}, riesgo {tk['riesgo']:.0%}")
    return "; ".join(partes)


def proponer(m, pedidos, hist, corte, cap):
    """Arma la propuesta completa: entrena las tres redes, calcula la prioridad difusa de cada pedido
    pendiente, corre el genético y devuelve el diccionario que se guarda como JSON."""
    rng = np.random.default_rng(SEMILLA)
    # 1. redes neuronales
    vel_red, perdida_vel = red_velocidad(m)
    dem_red, ultimas = red_demanda(hist)
    pron = pronostico_demanda(dem_red, ultimas, corte)
    riesgo_red = red_riesgo(hist, m, vel_red)
    # 2. capacidad: la que manda la app o, si no, la semana completa
    cap = {q: cap.get(q, DIAS_HORIZONTE * MIN_DIA) for q in MAQUINAS}
    # reserva de capacidad para la demanda pronosticada (repartida por carga típica)
    reserva_kg = RESERVA_DEMANDA * sum(pron.values())
    if reserva_kg:
        for q in ("CAST LINE 1", "CAST LINE 2"):
            v_media = np.mean([v for (se, mq), v in m.vel.items() if mq == q] or [5.0])
            cap[q] = cap[q] - min(RESERVA_MAX * cap[q], (reserva_kg / 2) / v_media)

    # 3. tareas: cada pedido con kg pendientes, su holgura, su riesgo (red) y su prioridad (lógica difusa)
    tareas = []
    for p in pedidos:
        pend = p["kg"] - p.get("kg_producido", 0.0)
        if pend <= 1 or not p.get("se"):
            continue
        ent = p.get("fecha_entrega")
        hol = (ent - corte).total_seconds() / 86400 if ent else 60.0
        r = rasgos_texto(p.get("desc_se") or m.desc.get(p["se"], ""))
        maqs = [q for q in m.maquinas(p["se"]) if q in MAQUINAS]
        riesgo = float(riesgo_red.predecir([vector_riesgo(hol, pend, 0, cap[maqs[0]], r["gramaje"])])[0]) \
            if riesgo_red is not None else max(0.0, min(1.0, 1 - hol / 21))
        tareas.append({**p, "kg_pend": pend, "entrega": ent, "holgura": hol, "riesgo": riesgo,
                       "maquinas": maqs, "prioridad": prioridad_difusa(hol, riesgo, pend)})

    # 4. metaheurística
    mejor, plan = genetico(tareas, m, vel_red, corte, cap, rng)
    # 5. salida: secuencia por máquina con horas, atraso y razón; aparte, los pendientes
    salida = {"corte": corte.isoformat(), "horizonte_dias": DIAS_HORIZONTE,
              "generado": dt.datetime.now().isoformat(timespec="seconds"),
              "maquinas": {}, "pendientes": [], "pronostico_demanda_kg": {k: round(v) for k, v in pron.items()},
              "modelo": {"velocidad_error_cuadratico_normalizado": perdida_vel,
                         "red_riesgo": riesgo_red is not None, "red_demanda": dem_red is not None,
                         "historial_pedidos": len(hist)}}
    for clave, lista in plan.items():
        if clave.endswith("|pendiente"):
            for i, _, _, _ in lista:
                tk = tareas[i]
                salida["pendientes"].append({"id": tk["id"], "pt": tk["pt"], "se": tk["se"], "cliente": tk["cliente"],
                                             "kg": round(tk["kg_pend"]), "entrega": tk["entrega"].isoformat() if tk["entrega"] else None,
                                             "prioridad": round(tk["prioridad"], 2), "maquina": clave.split("|")[0]})
            continue
        sec = []
        for pos, (i, ini, fin, c) in enumerate(lista, 1):
            tk = tareas[i]
            fin_dt = corte + dt.timedelta(minutes=fin)
            atr = max(0.0, (fin_dt - tk["entrega"]).total_seconds() / 86400) if tk["entrega"] else 0.0
            sec.append({"pos": pos, "id": tk["id"], "cliente": tk["cliente"], "pt": tk["pt"], "desc_pt": tk["desc_pt"],
                        "se": tk["se"], "desc_se": tk["desc_se"], "kg": round(tk["kg_pend"]),
                        "inicio": (corte + dt.timedelta(minutes=ini)).isoformat(timespec="minutes"),
                        "fin": fin_dt.isoformat(timespec="minutes"),
                        "entrega": tk["entrega"].isoformat() if tk["entrega"] else None,
                        "cambio_min": round(c), "atraso_dias": round(atr, 1),
                        "prioridad": round(tk["prioridad"], 2), "riesgo": round(tk["riesgo"], 2),
                        "razon": razon(tk, clave, c, atr, pos == 1)})
        usado = lista[-1][2] if lista else 0
        salida["maquinas"][clave] = {"capacidad_min": round(cap[clave]), "usado_min": round(usado),
                                     "ocupacion": round(usado / max(cap[clave], 1), 3), "secuencia": sec}
    return salida


def escribir_excel(prop, ruta):
    """Excel para revisar a mano: hoja RESUMEN, una hoja por máquina con su secuencia y hoja PENDIENTES."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "RESUMEN"
    ws.append(["Corte", prop["corte"], "Horizonte (días)", prop["horizonte_dias"]])
    ws.append([])
    ws.append(["Máquina", "Pedidos", "Kg", "Ocupación", "Atrasos"])
    for q, d in prop["maquinas"].items():
        s = d["secuencia"]
        ws.append([q, len(s), sum(x["kg"] for x in s), d["ocupacion"], sum(1 for x in s if x["atraso_dias"] > 0)])
    ws.append([])
    ws.append(["Pronóstico de demanda próxima semana (kg)"])
    for c, v in prop["pronostico_demanda_kg"].items():
        ws.append([c, v])
    for q, d in prop["maquinas"].items():
        h = wb.create_sheet(q[:31])
        cols = ["pos", "id", "cliente", "pt", "desc_pt", "se", "desc_se", "kg", "inicio", "fin", "entrega",
                "cambio_min", "atraso_dias", "prioridad", "riesgo", "razon"]
        h.append([c.upper() for c in cols])
        for x in d["secuencia"]:
            h.append([x[c] for c in cols])
    if prop["pendientes"]:
        h = wb.create_sheet("PENDIENTES")
        cols = list(prop["pendientes"][0].keys())
        h.append([c.upper() for c in cols])
        for x in prop["pendientes"]:
            h.append([x[c] for c in cols])
    wb.save(ruta)


def main(argv=None):
    """Punto de entrada: lee los argumentos, los archivos, arma la propuesta y escribe el .json y el .xlsx."""
    ap = argparse.ArgumentParser(description="Secuencia semanal por máquina del programa de materias primas.")
    ap.add_argument("--programa", required=True)
    ap.add_argument("--historial")
    ap.add_argument("--estado")
    ap.add_argument("--corte", help="AAAA-MM-DD (por defecto hoy)")
    ap.add_argument("--salida", default="propuesta_mp")
    a = ap.parse_args(argv)

    m, pedidos = leer_programa(a.programa)
    hist = leer_historial(a.historial) if a.historial else []
    cap, corte = {}, None
    if a.estado:
        cap, corte = aplicar_estado(pedidos, a.estado)
        # pedidos que llegaron sin semielaborado (p. ej. del correo): se busca su madre en DATOS
        for p in pedidos:
            p["se"] = p.get("se") or m.pt_se.get(p["pt"])
            p["desc_se"] = p.get("desc_se") or m.desc.get(p["se"], "")
            if not p.get("kg"):
                p["kg"] = 0.0
        pedidos[:] = [p for p in pedidos if p["se"]]
    # corte: el que se pase con --corte; si no, el del estado; si no, hoy. Siempre a las 6:00 (inicio de turno)
    corte = fecha(a.corte) if a.corte else (corte or dt.datetime.now())
    corte = corte.replace(hour=6, minute=0, second=0, microsecond=0)
    prop = proponer(m, pedidos, hist, corte, cap)
    with open(a.salida + ".json", "w", encoding="utf-8") as f:
        json.dump(prop, f, ensure_ascii=False, indent=1, default=str)
    escribir_excel(prop, a.salida + ".xlsx")
    print(f"Corte {corte:%Y-%m-%d} · historial: {len(hist)} pedidos")
    for q, d in prop["maquinas"].items():
        s = d["secuencia"]
        print(f"  {q:12s} {len(s):3d} pedidos · {sum(x['kg'] for x in s):>8,} kg · ocupación {d['ocupacion']:.0%}"
              f" · atrasos {sum(1 for x in s if x['atraso_dias'] > 0)}")
    print(f"  Pendientes para la semana siguiente: {len(prop['pendientes'])}")
    print(f"  Pronóstico próxima semana (kg): {prop['pronostico_demanda_kg']}")
    print(f"Archivos: {a.salida}.json y {a.salida}.xlsx")


if __name__ == "__main__":
    sys.exit(main())
