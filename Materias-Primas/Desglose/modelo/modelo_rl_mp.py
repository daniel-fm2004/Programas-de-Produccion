#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MODELO HÍBRIDO DE SECUENCIACIÓN · PROGRAMA DE MATERIAS PRIMAS (Essity, planta Cauca)
====================================================================================

Tres capas, entrenadas sobre un simulador de eventos discretos (gemelo digital simplificado de la planta):

  1. CAPA DE MEMORIA · codificador GRU
     Lee la historia reciente de cada máquina (los últimos 14 días al corte: disponibilidad del MOT, kg
     planeados, kg reales, cumplimiento del día y atraso acumulado) y la resume en un vector de contexto
     h (8 números). Se entrena prediciendo el cumplimiento (real / plan) del día siguiente; esa predicción
     también fija el ritmo de cada máquina en el simulador.

  2. CAPA DE DECISIÓN · agente de aprendizaje por refuerzo (PPO)
     Cada vez que una máquina queda libre, el agente escoge cuál orden sigue en esa máquina. Una red
     puntúa cada orden candidata con sus datos (planeada o nueva, holgura, prioridad difusa, riesgo, kg,
     cambio que genera, atraso si se hace ya…) más el contexto h de la máquina. La política se aprende con
     Proximal Policy Optimization (PPO-clip), con ventajas GAE y una red de valor.

  3. CAPA DE ROBUSTEZ · enmascaramiento de acciones
     Antes del softmax, las órdenes que no se pueden programar reciben -inf (probabilidad 0): cerradas o ya
     programadas, máquina no permitida en DATOS, sin capacidad en el horizonte (mantenimiento o fin de mes),
     falta de materia prima, pedidos nuevos que le quitarían capacidad a lo planeado, y cualquier otra
     mientras haya una orden en curso. El agente solo aprende a ordenar lo viable.

La lógica que ya traía el programa se conserva: la orden en curso va primero, lo planeado ocupa la
capacidad antes que lo nuevo, el cambio cuesta 60 min (90 si cambia el gramaje) y la recompensa es menos
el mismo costo del modelo anterior (atraso ponderado por la prioridad difusa + cambios + castigo por dejar
pedidos por fuera + castigo por alejarse del plan).

USO
---
  1) En la app (Propuesta de secuencia → Modelo avanzado) "Exportar estado para el modelo" en varios cortes
     (una semana distinta cada vez): estado_rl_AAAA-MM-DD.json
  2) Entrenar:
        python modelo_rl_mp.py entrenar --estados estado_rl_*.json --salida politica_mp.json [--iter 150]
  3) En la app: "Cargar política entrenada" (politica_mp.json) y "Generar propuesta" con el modelo
     "Red + RL". También se puede proponer desde aquí:
        python modelo_rl_mp.py proponer --estado estado_rl_2026-12-20.json --politica politica_mp.json

Requisitos: Python 3.9+ y numpy (pip install numpy). Sin otras librerías: las redes y sus gradientes
están escritos a mano para que se puedan leer y revisar.
"""
import argparse
import glob
import json
import math
import sys
import time

import numpy as np

# ════════════════════════════════════════════════════════════════════════════════════
# PARÁMETROS
# ════════════════════════════════════════════════════════════════════════════════════
SEMILLA = 7
VENTANA = 14                # días de historia que lee la capa de memoria
N_HIST = 5                  # rasgos por día de la historia (ver estado: maquinas[].serie)
GRU_H = 8                   # tamaño del vector de contexto
GRU_EPOCAS = 400
POL_CAPAS = (64, 32)        # capas ocultas de la política (puntaje de cada candidata)
VAL_CAPAS = (64,)           # capas ocultas de la red de valor
PPO_ITER = 150              # actualizaciones de la política
PPO_EPISODIOS = 32          # semanas simuladas por actualización
PPO_EPOCAS = 4              # pasadas de optimización sobre cada lote
PPO_CLIP = 0.2
PPO_TASA = 3e-4
PPO_ENTROPIA = 0.01
IMIT_EPISODIOS = 160        # escenarios para el arranque por imitación de la regla base
IMIT_EPOCAS = 30
GAMMA = 1.0                 # episodio finito: se suma todo el costo de la semana
LAMBDA = 0.95
ESCALA = 1000.0             # recompensa = -costo / ESCALA
PEN_PLAN = 60.0             # costo por puesto que se mueve una orden planeada (respeta el plan)
PEN_PLANEADA_FUERA = 3000.0 # castigo extra por dejar sin hacer una orden planeada que cabía
MAQUINAS = ["CAST LINE 1", "CAST LINE 2", "PERFORADORA", "INYECTORA 2"]
N_CAND = 17 + GRU_H + len(MAQUINAS)   # rasgos de cada candidata
N_VAL = GRU_H + len(MAQUINAS) + 5     # rasgos del estado para la red de valor


def sigm(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -30, 30)))


# ════════════════════════════════════════════════════════════════════════════════════
# 1. CAPA DE MEMORIA · GRU
# ════════════════════════════════════════════════════════════════════════════════════
class GRU:
    """GRU de una capa + cabeza lineal que predice el cumplimiento del día siguiente.

        z_t = σ(W_z x_t + U_z h_{t-1} + b_z)            puerta de actualización
        r_t = σ(W_r x_t + U_r h_{t-1} + b_r)            puerta de reinicio
        ĥ_t = tanh(W_h x_t + U_h (r_t ⊙ h_{t-1}) + b_h)  candidato
        h_t = (1 - z_t) ⊙ h_{t-1} + z_t ⊙ ĥ_t
        ŷ_t = w_o · h_t + b_o                            cumplimiento previsto de t+1
    """

    def __init__(self, n_in=N_HIST, n_h=GRU_H, semilla=SEMILLA):
        rng = np.random.default_rng(semilla)
        s = 1 / math.sqrt(n_in + n_h)
        self.P = {k: rng.normal(0, s, (n_in, n_h)) for k in ("Wz", "Wr", "Wh")}
        self.P.update({k: rng.normal(0, s, (n_h, n_h)) for k in ("Uz", "Ur", "Uh")})
        self.P.update({k: np.zeros(n_h) for k in ("bz", "br", "bh")})
        self.P["wo"] = rng.normal(0, s, n_h)
        self.P["bo"] = np.array([1.0])
        self.n_h = n_h
        self.sigma = {}  # desviación del error por máquina (ruido del simulador)

    def adelante(self, X):
        """X: (T, n_in). Devuelve h (T+1, n_h), cache y predicciones (T,)."""
        P, T = self.P, len(X)
        h = np.zeros((T + 1, self.n_h))
        cache = []
        for t in range(T):
            hp = h[t]
            z = sigm(X[t] @ P["Wz"] + hp @ P["Uz"] + P["bz"])
            r = sigm(X[t] @ P["Wr"] + hp @ P["Ur"] + P["br"])
            hc = np.tanh(X[t] @ P["Wh"] + (r * hp) @ P["Uh"] + P["bh"])
            h[t + 1] = (1 - z) * hp + z * hc
            cache.append((z, r, hc, hp))
        y = h[1:] @ P["wo"] + P["bo"][0]
        return h, cache, y

    def contexto(self, X):
        """Vector de contexto (último h) de una ventana de historia."""
        if len(X) == 0:
            return np.zeros(self.n_h), 1.0
        h, _, y = self.adelante(np.asarray(X, float))
        return h[-1], float(y[-1])

    def gradiente(self, X, Y, M):
        """Error cuadrático sobre los días con objetivo (M = 1) y su gradiente por retropropagación en el
        tiempo (BPTT)."""
        P = self.P
        h, cache, y = self.adelante(X)
        e = (y - Y) * M
        n = max(M.sum(), 1)
        loss = float((e ** 2).sum() / n)
        G = {k: np.zeros_like(v) for k, v in P.items()}
        dy = 2 * e / n
        G["wo"] += h[1:].T @ dy
        G["bo"] += dy.sum()
        dh_next = np.zeros(self.n_h)
        for t in reversed(range(len(X))):
            z, r, hc, hp = cache[t]
            dh = dy[t] * P["wo"] + dh_next
            dz = dh * (hc - hp)
            dhc = dh * z
            dhp = dh * (1 - z)
            da_h = dhc * (1 - hc ** 2)
            G["Wh"] += np.outer(X[t], da_h)
            G["Uh"] += np.outer(r * hp, da_h)
            G["bh"] += da_h
            drh = da_h @ P["Uh"].T
            dr = drh * hp
            dhp += drh * r
            da_r = dr * r * (1 - r)
            G["Wr"] += np.outer(X[t], da_r)
            G["Ur"] += np.outer(hp, da_r)
            G["br"] += da_r
            dhp += da_r @ P["Ur"].T
            da_z = dz * z * (1 - z)
            G["Wz"] += np.outer(X[t], da_z)
            G["Uz"] += np.outer(hp, da_z)
            G["bz"] += da_z
            dhp += da_z @ P["Uz"].T
            dh_next = dhp
        return loss, G

    def entrenar(self, secuencias, epocas=GRU_EPOCAS, tasa=0.01):
        """secuencias: lista de (X, Y, M, máquina). Adam sobre todas las secuencias."""
        opt = Adam(self.P, tasa)
        loss = None
        for _ in range(epocas):
            G = {k: np.zeros_like(v) for k, v in self.P.items()}
            loss = 0.0
            for X, Y, M, _ in secuencias:
                l, g = self.gradiente(X, Y, M)
                loss += l
                for k in G:
                    G[k] += g[k] / len(secuencias)
            for k in G:
                G[k] += 1e-4 * self.P[k]
            opt.paso(G)
            loss /= max(len(secuencias), 1)
        # ruido del simulador: desviación del error de predicción por máquina
        err = {}
        for X, Y, M, maq in secuencias:
            _, _, y = self.adelante(X)
            err.setdefault(maq, []).extend(list((y - Y)[M > 0]))
        self.sigma = {m: float(max(0.05, min(0.35, np.std(v)))) if len(v) > 2 else 0.12 for m, v in err.items()}
        return loss

    def a_json(self):
        return {k: v.tolist() for k, v in self.P.items()} | {"sigma": self.sigma}

    @classmethod
    def de_json(cls, d):
        g = cls()
        for k in g.P:
            g.P[k] = np.asarray(d[k], float)
        g.sigma = d.get("sigma", {})
        return g


# ════════════════════════════════════════════════════════════════════════════════════
# Redes densas (política y valor) y optimizador Adam
# ════════════════════════════════════════════════════════════════════════════════════
class Adam:
    def __init__(self, P, tasa, b1=0.9, b2=0.999, eps=1e-8):
        self.P, self.tasa, self.b1, self.b2, self.eps, self.t = P, tasa, b1, b2, eps, 0
        self.m = {k: np.zeros_like(v) for k, v in P.items()}
        self.v = {k: np.zeros_like(v) for k, v in P.items()}

    def paso(self, G, clip=1.0):
        self.t += 1
        norma = math.sqrt(sum(float((g ** 2).sum()) for g in G.values()))
        f = clip / norma if norma > clip else 1.0       # recorte del gradiente
        for k, g in G.items():
            g = g * f
            self.m[k] = self.b1 * self.m[k] + (1 - self.b1) * g
            self.v[k] = self.b2 * self.v[k] + (1 - self.b2) * g * g
            mh = self.m[k] / (1 - self.b1 ** self.t)
            vh = self.v[k] / (1 - self.b2 ** self.t)
            self.P[k] -= self.tasa * mh / (np.sqrt(vh) + self.eps)


class Densa:
    """Perceptrón tanh → salida lineal de 1 neurona (puntaje o valor)."""

    def __init__(self, n_in, capas, semilla):
        rng = np.random.default_rng(semilla)
        tam = [n_in, *capas, 1]
        self.P = {}
        for i, (a, b) in enumerate(zip(tam[:-1], tam[1:])):
            self.P[f"W{i}"] = rng.normal(0, 1 / math.sqrt(a), (a, b)) * (0.01 if i == len(tam) - 2 else 1)
            self.P[f"b{i}"] = np.zeros(b)
        self.n = len(tam) - 1

    def adelante(self, X):
        A = [X]
        for i in range(self.n):
            z = A[-1] @ self.P[f"W{i}"] + self.P[f"b{i}"]
            A.append(np.tanh(z) if i < self.n - 1 else z)
        return A

    def salida(self, X):
        return self.adelante(X)[-1][:, 0]

    def atras(self, A, dout):
        """dout: (filas,) gradiente respecto a la salida. Devuelve gradientes de los parámetros."""
        G = {}
        d = dout.reshape(-1, 1)
        for i in reversed(range(self.n)):
            G[f"W{i}"] = A[i].T @ d
            G[f"b{i}"] = d.sum(0)
            if i > 0:
                d = (d @ self.P[f"W{i}"].T) * (1 - A[i] ** 2)
        return G

    def a_json(self):
        return {k: v.tolist() for k, v in self.P.items()}

    def cargar(self, d):
        for k in self.P:
            self.P[k] = np.asarray(d[k], float)


# ════════════════════════════════════════════════════════════════════════════════════
# 2. SIMULADOR DE EVENTOS DISCRETOS (gemelo digital simplificado)
# ════════════════════════════════════════════════════════════════════════════════════
def _iso(s):
    return np.datetime64(s[:16]) if s else None


def minutos(a, b):
    """Minutos de b a a (a - b)."""
    return float((a - b) / np.timedelta64(1, "m"))


class Sim:
    """Una semana (o lo que falte del mes) desde el corte.

    Tiempo: minutos desde t0 (06:00 del día siguiente al corte). Cada máquina tiene minutos disponibles por
    día (MOT, ya sin paros); el trabajo solo avanza en esos minutos, empezando al inicio del día.
    Evento: la máquina abierta que queda libre primero pide su siguiente orden (acción del agente).
    """

    def __init__(self, est, gru, rng=None, estocastico=False):
        self.est = est
        self.t0 = _iso(est["t0"])
        self.tfin = minutos(_iso(est["hasta"]), self.t0)
        self.cambio = est.get("cambio", {"se": 60, "gram": 90})
        self.maqs = [m["nombre"] for m in est["maquinas"]]
        self.cap = {m["nombre"]: list(m["cap_dia"]) for m in est["maquinas"]}
        # contexto de memoria (GRU) y ritmo de cada máquina
        self.ctx, self.ritmo = {}, {}
        for m in est["maquinas"]:
            h, y = gru.contexto(np.asarray(m["hist"], float)) if gru else (np.zeros(GRU_H), 1.0)
            self.ctx[m["nombre"]] = h
            r = min(1.2, max(0.6, y)) if m.get("hist_real") else 1.0
            if estocastico and rng is not None:
                r = min(1.3, max(0.5, r + rng.normal(0, gru.sigma.get(m["nombre"], 0.12) if gru else 0.12)))
            self.ritmo[m["nombre"]] = r if estocastico else 1.0
        self.ord = [dict(o) for o in est["ordenes"]]
        for o in self.ord:
            o["_ent"] = minutos(_iso(o["entrega"]), self.t0) if o.get("entrega") else None
            o["_hecha"] = False
        self.t = {q: self.arranque(q) for q in self.maqs}
        self.ult = {q: est.get("ultimo", {}).get(q) for q in self.maqs}   # (se, gramaje) de lo último hecho
        self.abierta = {q: True for q in self.maqs}
        self.n_plan = {q: 0 for q in self.maqs}
        self.plan_res = {q: sorted([o for o in self.ord if o["tipo"] in ("curso", "planeado") and o["maq"] == q],
                                   key=lambda o: o["pos_plan"]) for q in self.maqs}
        self.costo = 0.0
        self.log = {q: [] for q in self.maqs}

    def arranque(self, q):
        m = next(x for x in self.est["maquinas"] if x["nombre"] == q)
        return float(m.get("arranque", 0.0))

    def disp(self, q, d):
        c = self.cap[q]
        return c[d] if 0 <= d < len(c) else 0.0

    def correr(self, q, t, mins):
        """Avanza mins minutos de trabajo desde t saltando lo no disponible. Devuelve (inicio, fin)."""
        ini, rem, g = None, mins, 0
        while rem > 1e-9 and g < 5000:
            g += 1
            d = int(math.floor(t / 1440 + 1e-12))
            if d >= len(self.cap[q]):
                t += rem          # después del horizonte: tiempo corrido (no cabe de todos modos)
                ini = t - rem if ini is None else ini
                rem = 0
                break
            fin_d = d * 1440 + self.disp(q, d)
            if t >= fin_d - 1e-9:
                t = (d + 1) * 1440
                continue
            if ini is None:
                ini = t
            u = min(rem, fin_d - t)
            t += u
            rem -= u
        return (t if ini is None else ini), t

    def libre(self, q, t):
        """Minutos de trabajo disponibles desde t hasta el fin del horizonte."""
        tot, d = 0.0, int(math.floor(t / 1440 + 1e-12))
        while d * 1440 < self.tfin and d < len(self.cap[q]):
            a = max(d * 1440, t)
            b = min(self.tfin, d * 1440 + self.disp(q, d))
            if b > a:
                tot += b - a
            d += 1
        return tot

    def cambio_min(self, q, o):
        if o["tipo"] == "paro":
            return 0.0
        u = self.ult[q]
        if not u or u[0] == o["se"]:
            return 0.0
        return float(self.cambio.get("gram", 90) if (u[1] is not None and o["gram"] is not None and u[1] != o["gram"]) else self.cambio.get("se", 60))

    def carga_plan(self, q, ult, excluir=None):
        """Minutos de trabajo que necesita lo planeado pendiente de la máquina q (sin `excluir`), en su orden del
        plan y con los cambios reales entre una orden y la siguiente, si la máquina queda en el estado `ult`."""
        tot, u = 0.0, ult
        for o in self.plan_res_pend(q):
            if o is excluir:
                continue
            if o["tipo"] == "planeado":
                if u and u[0] != o["se"]:
                    tot += float(self.cambio.get("gram", 90) if (u[1] is not None and o["gram"] is not None and u[1] != o["gram"]) else self.cambio.get("se", 60))
                u = (o["se"], o["gram"])
            tot += self.dur(q, o) or 0.0
        return tot

    def n_caben(self, q, ult, minutos_libres, excluir=None):
        """Cuántas órdenes planeadas pendientes de q (sin `excluir`) alcanzan en `minutos_libres`, recorriéndolas en
        su orden del plan con sus cambios y saltando las que ya no caben."""
        n, usado, u, salto = 0, 0.0, ult, False
        for o in self.plan_res_pend(q):
            if o is excluir:
                continue
            if o["tipo"] == "paro" and salto:
                break          # una planeada antes del paro no cabe: lo de después del paro no se alcanza
            c = 0.0
            if o["tipo"] == "planeado" and u and u[0] != o["se"]:
                c = float(self.cambio.get("gram", 90) if (u[1] is not None and o["gram"] is not None and u[1] != o["gram"]) else self.cambio.get("se", 60))
            d = self.dur(q, o) or 0.0
            if usado + c + d <= minutos_libres + 1e-6:
                usado += c + d
                if o["tipo"] == "planeado":
                    n += 1
                    u = (o["se"], o["gram"])
            elif o["tipo"] == "paro":
                break
            else:
                salto = True
        return n

    def plan_res_pend(self, q):
        return sorted([o for o in self.ord if not o["_hecha"] and o["tipo"] in ("planeado", "paro") and o["maq"] == q],
                      key=lambda o: o["pos_plan"])

    def dur(self, q, o):
        if o["tipo"] == "paro":
            return float(o["min"]) if o["maq"] == q else None
        v = (o.get("vel") or {}).get(q)
        return o["kg"] / max(v * self.ritmo[q], 0.05) if v else None

    def siguiente(self):
        """Máquina abierta que queda libre primero (None = terminó la semana)."""
        ab = [q for q in self.maqs if self.abierta[q]]
        return min(ab, key=lambda q: self.t[q]) if ab else None

    # ── 3. capa de robustez: máscara ──
    def candidatas(self, q):
        """Lista de (orden | None = cerrar máquina, válida) para la máquina q."""
        pend = [o for o in self.ord if not o["_hecha"]]
        curso = [o for o in pend if o["tipo"] == "curso" and o["maq"] == q]
        FIJO = ("curso", "planeado", "paro")
        libre = self.libre(q, self.t[q])
        # carga que lo planeado todavía necesita en esta máquina (reserva de capacidad)
        # (producción + un cambio de semielaborado por cada planeada, para que los cambios que metan los pedidos
        # nuevos no terminen sacando del horizonte a lo planeado)
        # cuántas planeadas alcanzan hoy en el horizonte: ninguna decisión puede bajar ese número
        n_hoy = self.n_caben(q, self.ult[q], libre)
        # un paro de la secuencia separa tramos: lo de después no pasa antes que él, y el paro solo entra
        # cuando se terminó lo planeado que iba antes
        fijos_q = [o for o in pend if o["tipo"] in ("planeado", "paro") and o["maq"] == q]
        paros_q = [o for o in fijos_q if o["tipo"] == "paro"]
        paro_sig = min(paros_q, key=lambda o: o["pos_plan"]) if paros_q else None
        out = []
        plan_valida = False
        for o in pend:
            ok = True
            if curso and o is not curso[0]:
                ok = False                                            # la orden en curso va primero
            if paro_sig is not None and o["maq"] == q and o["tipo"] == "planeado" and o["pos_plan"] > paro_sig["pos_plan"]:
                ok = False                                            # va después de un paro de la secuencia
            if o["tipo"] == "paro" and o["maq"] == q and (o is not paro_sig or any(
                    x["tipo"] == "planeado" and x["pos_plan"] < o["pos_plan"] for x in fijos_q)):
                ok = False                                            # el paro va en su lugar
            if o["tipo"] in FIJO and o["maq"] != q:
                ok = False                                            # lo planeado se queda en su máquina
            if o["tipo"] == "nuevo" and q not in (o.get("maquinas") or []):
                ok = False                                            # máquina no permitida (DATOS)
            if o.get("bloqueado"):
                ok = False                                            # falta materia prima / en espera
            d = self.dur(q, o) if ok else None
            if ok and d is None:
                ok = False                                            # sin velocidad para la máquina
            if ok:
                c = self.cambio_min(q, o)
                _, fin = self.correr(q, self.t[q], c + d)
                if fin > self.tfin + 1e-6:
                    ok = False                                        # no cabe (fin de horizonte, mantenimiento)
                elif o["tipo"] == "nuevo" and self.n_caben(q, (o["se"], o["gram"]), libre - (c + d)) < n_hoy:
                    ok = False                                        # le quitaría capacidad a lo planeado
                elif o["tipo"] == "planeado" and self.n_caben(q, (o["se"], o["gram"]), libre - (c + d), o) < n_hoy - 1:
                    ok = False                                        # dejaría por fuera otra planeada que sí cabía
            if ok and o["tipo"] in FIJO:
                plan_valida = True
            out.append((o, ok))
        out.append((None, not plan_valida))                           # cerrar la máquina
        return out

    def rasgos(self, q, cands):
        """Matriz de rasgos de las candidatas (filas) para la política."""
        libre = max(self.libre(q, self.t[q]), 1.0)
        cap_q = max(self.libre(q, 0.0), 1.0)
        plan_pend = [o for o in self.ord if not o["_hecha"] and o["tipo"] in ("planeado", "paro") and o["maq"] == q]
        frac_plan = len(plan_pend) / max(len(self.plan_res[q]), 1)
        sig = min([o["pos_plan"] for o in plan_pend] or [0])
        base = np.concatenate([self.ctx[q], [1.0 if q == m else 0.0 for m in MAQUINAS]])
        F = np.zeros((len(cands), N_CAND))
        for i, (o, _) in enumerate(cands):
            f = F[i]
            if o is None:
                f[0] = 1.0
            else:
                d = self.dur(q, o) or 0.0
                c = self.cambio_min(q, o)
                _, fin = self.correr(q, self.t[q], c + d)
                f[1] = o["tipo"] == "curso"
                f[2] = o["tipo"] == "planeado"
                f[3] = o["tipo"] == "nuevo"
                f[4] = (o["pos_plan"] - sig) / 10.0 if o["tipo"] in ("planeado", "paro") else 0.0
                if o["tipo"] == "paro":
                    f[15], f[16] = 1 - libre / cap_q, frac_plan
                    f[17:] = base
                    continue
                f[5] = np.clip(o["holgura"] / 30.0, -2, 3)
                f[6] = o["prioridad"]
                f[7] = o["riesgo"]
                f[8] = o["kg"] / 10000.0
                f[9] = min(1.5, (c + d) / libre)
                f[10] = c / 90.0
                f[11] = 1.0 if (self.ult[q] and self.ult[q][0] == o["se"]) else 0.0
                atr = max(0.0, (fin - o["_ent"]) / 1440) if o["_ent"] is not None else 0.0
                f[12] = min(3.0, atr / 7.0)
                f[13] = len(o.get("maquinas") or [q]) / 4.0
                f[14] = np.clip(((o["_ent"] - fin) / 1440 / 7.0) if o["_ent"] is not None else 3.0, -3, 3)
            f[15] = 1 - libre / cap_q
            f[16] = frac_plan
            f[17:] = base
        return F

    def estado_valor(self, q):
        pend = [o for o in self.ord if not o["_hecha"]]
        tot = max(len(self.ord), 1)
        g = [len([o for o in pend if o["tipo"] != "nuevo"]) / tot, len([o for o in pend if o["tipo"] == "nuevo"]) / tot,
             float(np.mean([o["prioridad"] for o in pend])) if pend else 0.0,
             sum(self.abierta.values()) / len(self.maqs), self.t[q] / max(self.tfin, 1)]
        return np.concatenate([self.ctx[q], [1.0 if q == m else 0.0 for m in MAQUINAS], g])

    def costo_orden(self, q, o, c, fin):
        if o["tipo"] == "paro":
            return 0.0, 0.0
        p = o["prioridad"]
        atr = max(0.0, (fin - o["_ent"]) / 1440) if o["_ent"] is not None else 0.0
        k = 100 * (1 + 9 * p) * atr + c + p * fin / 1440
        if o["tipo"] == "planeado":
            self.n_plan[q] += 1
            rango = [x["id"] for x in self.plan_res[q] if x["tipo"] == "planeado"].index(o["id"]) + 1
            k += PEN_PLAN * abs(self.n_plan[q] - rango)
        return k, atr

    def paso(self, q, o):
        """Aplica la acción: programa la orden o en la máquina q (o la cierra si o es None). Devuelve el costo."""
        if o is None:
            self.abierta[q] = False
            return 0.0
        c = self.cambio_min(q, o)
        d = self.dur(q, o)
        ini_c, fin_c = self.correr(q, self.t[q], c) if c else (self.t[q], self.t[q])
        ini, fin = self.correr(q, fin_c, d)
        self.t[q] = fin
        if o["tipo"] != "paro":
            self.ult[q] = (o["se"], o["gram"])
        o["_hecha"] = True
        k, atr = self.costo_orden(q, o, c, fin)
        self.log[q].append({"o": o, "c": c, "ini": ini, "fin": fin, "atr": atr, "ini_c": ini_c})
        self.costo += k
        return k

    def castigo_fuera(self, o):
        """Costo de dejar la orden o sin hacer en el horizonte (el mismo del modelo anterior)."""
        if o["tipo"] == "paro":
            return 0.0
        p = o["prioridad"]
        sig = self.tfin + 3 * 1440
        atr_sig = max(0.0, (sig - o["_ent"]) / 1440) if o["_ent"] is not None else 0.0
        k = 100 * (1 + 9 * p) * (atr_sig + 1) + 2000 * p
        if o["tipo"] in ("curso", "planeado") and self.dur(o["maq"], o) is not None and self.dur(o["maq"], o) <= self.libre(o["maq"], 0.0):
            k += PEN_PLANEADA_FUERA
        return k

    def costo_final(self):
        """Castigo por lo que quedó por fuera (como el modelo anterior)."""
        k = 0.0
        sig = self.tfin + 3 * 1440
        for o in self.ord:
            if o["_hecha"] or o["tipo"] == "paro":
                continue
            p = o["prioridad"]
            atr_sig = max(0.0, (sig - o["_ent"]) / 1440) if o["_ent"] is not None else 0.0
            k += 100 * (1 + 9 * p) * (atr_sig + 1) + 2000 * p
            if o["tipo"] in ("curso", "planeado") and self.dur(o["maq"], o) is not None:
                # castigo extra solo si cabía en su máquina al inicio de la semana
                if self.dur(o["maq"], o) <= self.libre(o["maq"], 0.0):
                    k += PEN_PLANEADA_FUERA
        self.costo += k
        return k


# ════════════════════════════════════════════════════════════════════════════════════
# Política con máscara
# ════════════════════════════════════════════════════════════════════════════════════
class Agente:
    def __init__(self, semilla=SEMILLA):
        self.pol = Densa(N_CAND, POL_CAPAS, semilla)
        self.val = Densa(N_VAL, VAL_CAPAS, semilla + 1)

    def probs(self, F, mascara):
        """Softmax de los puntajes con la máscara (-inf a las inválidas)."""
        lg = self.pol.salida(F)
        lg = np.where(mascara, lg, -np.inf)
        lg = lg - lg[mascara].max()
        e = np.where(mascara, np.exp(lg), 0.0)
        return e / e.sum(), lg


def episodio(est, gru, ag, rng, estocastico=True, codicioso=False, heuristica=False):
    """Simula la semana completa. Devuelve (pasos, costo total, sim)."""
    sim = Sim(est, gru, rng, estocastico)
    pasos = []
    guard = 0
    while guard < 2000:
        guard += 1
        q = sim.siguiente()
        if q is None:
            break
        cands = sim.candidatas(q)
        M = np.array([ok for _, ok in cands])
        if not M.any():
            sim.abierta[q] = False
            continue
        F = sim.rasgos(q, cands)
        if heuristica:
            # regla base: lo planeado en su orden; luego lo nuevo por peso de la prioridad sobre el tiempo de
            # máquina que ocupa (WSPT: (1 + 9p) / (cambio + producción)), y en empate la entrega más próxima
            idx = [i for i, (o, ok) in enumerate(cands) if ok]
            def clave(i):
                o = cands[i][0]
                if o is None:
                    return (3, 0, 0)
                if o["tipo"] != "nuevo":
                    return (0 if o["tipo"] == "curso" else 1, o["pos_plan"], 0)
                t = sim.cambio_min(q, o) + (sim.dur(q, o) or 1e9)
                return (2, -(1 + 9 * o["prioridad"]) / max(t, 1.0), o["_ent"] if o["_ent"] is not None else 9e9)
            a = min(idx, key=clave)
            p = None
        else:
            p, _ = ag.probs(F, M)
            a = int(np.argmax(p)) if codicioso else int(rng.choice(len(p), p=p))
        o = cands[a][0]
        evitado = sim.castigo_fuera(o) if o is not None else 0.0
        sv = sim.estado_valor(q)
        k = sim.paso(q, o)
        # recompensa = castigo que se evita al programarla − costo que genera (equivale a −costo total,
        # sin la constante de los pedidos que no caben en ningún caso: menos ruido para aprender)
        pasos.append({"F": F, "M": M, "a": a, "lp": float(np.log(p[a] + 1e-12)) if p is not None else 0.0,
                      "v": float(ag.val.salida(sv[None])[0]) if not heuristica else 0.0,
                      "s": sv, "r": (evitado - k) / ESCALA})
    sim.costo_final()
    return pasos, sim.costo, sim


# ════════════════════════════════════════════════════════════════════════════════════
# Entrenamiento
# ════════════════════════════════════════════════════════════════════════════════════
def secuencias_gru(estados):
    """Ventanas de la historia de cada máquina en cada estado: X (rasgos del día), Y (cumplimiento del día
    siguiente), M (1 si ese día siguiente tuvo plan)."""
    out, vistos = [], set()
    for est in estados:
        for m in est["maquinas"]:
            serie = m.get("serie") or []
            clave = (m["nombre"], json.dumps(serie[:3]), len(serie))
            if clave in vistos or len(serie) < 4:
                continue
            vistos.add(clave)
            X = np.asarray([s["x"] for s in serie], float)
            Y = np.asarray([s["y"] if s.get("y") is not None else 0.0 for s in serie], float)
            Mk = np.asarray([1.0 if s.get("y") is not None else 0.0 for s in serie])
            for i in range(0, max(1, len(X) - VENTANA + 1), 3):
                out.append((X[i:i + VENTANA], Y[i:i + VENTANA], Mk[i:i + VENTANA], m["nombre"]))
    return out


def variar(est, rng):
    """Escenario de entrenamiento: perturba entregas, a veces mete un mantenimiento de un día y pedidos
    urgentes extra (copias de pedidos reales con entrega cercana)."""
    e = json.loads(json.dumps(est))
    t0 = _iso(e["t0"])
    for o in e["ordenes"]:
        if o.get("entrega") and rng.random() < 0.5:
            nd = _iso(o["entrega"]) + np.timedelta64(int(rng.integers(-2, 3)), "D")
            o["entrega"] = str(nd)
            o["holgura"] = minutos(nd, t0) / 1440
    for m in e["maquinas"]:
        if rng.random() < 0.3 and len(m["cap_dia"]) > 1:
            m["cap_dia"][int(rng.integers(0, len(m["cap_dia"])))] = 0.0      # mantenimiento
    nuevos = [o for o in e["ordenes"] if o["tipo"] == "nuevo"]
    for _ in range(int(rng.integers(0, 4))):
        if not nuevos:
            break
        o = dict(nuevos[int(rng.integers(len(nuevos)))])
        o["id"] = o["id"] + "-sim" + str(int(rng.integers(1e6)))
        nd = t0 + np.timedelta64(int(rng.integers(1, 6)), "D")
        o["entrega"], o["holgura"], o["prioridad"] = str(nd), minutos(nd, t0) / 1440, min(1.0, o["prioridad"] + 0.2)
        e["ordenes"].append(o)
    return e


def ventajas(pasos):
    """GAE(λ) con γ = 1 sobre un episodio."""
    A = np.zeros(len(pasos))
    g = 0.0
    for i in reversed(range(len(pasos))):
        vsig = pasos[i + 1]["v"] if i + 1 < len(pasos) else 0.0
        dlt = pasos[i]["r"] + GAMMA * vsig - pasos[i]["v"]
        g = dlt + GAMMA * LAMBDA * g
        A[i] = g
    R = A + np.array([p["v"] for p in pasos])
    return A, R


def imitar(ag, estados, gru, rng, log):
    """Clonación de comportamiento: la política aprende a escoger lo que escoge la regla base (entropía
    cruzada sobre el softmax con máscara). También ajusta la red de valor con el retorno de esos episodios."""
    datos = []
    for _ in range(IMIT_EPISODIOS):
        est = variar(estados[int(rng.integers(len(estados)))], rng)
        pasos, _, _ = episodio(est, gru, ag, rng, estocastico=True, heuristica=True)
        g = 0.0
        for p in reversed(pasos):
            g += p["r"]
            p["R"] = g
        datos.extend(pasos)
    op, opv = Adam(ag.pol.P, 3e-3), Adam(ag.val.P, 3e-3)
    for ep in range(IMIT_EPOCAS):
        orden = rng.permutation(len(datos))
        acierto = 0
        for ini in range(0, len(datos), 256):
            idx = orden[ini:ini + 256]
            Gp = {k: np.zeros_like(v) for k, v in ag.pol.P.items()}
            Gv = {k: np.zeros_like(v) for k, v in ag.val.P.items()}
            for j in idx:
                p = datos[j]
                A = ag.pol.adelante(p["F"])
                lg = np.where(p["M"], A[-1][:, 0], -np.inf)
                lg = lg - lg[p["M"]].max()
                e = np.where(p["M"], np.exp(lg), 0.0)
                pi = e / e.sum()
                acierto += int(np.argmax(pi) == p["a"])
                d = (pi - (np.arange(len(pi)) == p["a"])) * p["M"] / len(idx)
                g = ag.pol.atras(A, d)
                for k in Gp:
                    Gp[k] += g[k]
                Av = ag.val.adelante(p["s"][None])
                g = ag.val.atras(Av, np.array([(Av[-1][0, 0] - p["R"]) / len(idx)]))
                for k in Gv:
                    Gv[k] += g[k]
            op.paso(Gp)
            opv.paso(Gv)
    log(f"Arranque por imitación: {len(datos)} decisiones de la regla base, la política acierta {100 * acierto / max(len(datos), 1):.0f} %")


def entrenar(estados, iteraciones=PPO_ITER, salida="politica_mp.json", log=print):
    rng = np.random.default_rng(SEMILLA)
    t_ini = time.time()
    # 1. memoria
    gru = GRU()
    sec = secuencias_gru(estados)
    if sec:
        lg = gru.entrenar(sec)
        log(f"Capa de memoria (GRU): {len(sec)} ventanas de historia, error cuadrático {lg:.4f}, ruido por máquina {gru.sigma}")
    else:
        log("Capa de memoria (GRU): sin historia suficiente; contexto en cero")
    # referencia: regla planeado-primero / prioridad
    base = [episodio(e, gru, None, rng, estocastico=False, heuristica=True)[1] for e in estados]
    log(f"Costo con la regla base (planeado primero; lo nuevo por prioridad / tiempo de máquina): {np.mean(base):,.0f}")
    # 2. decisión: dos arranques (imitando la regla base / desde cero) y PPO; se queda la mejor política
    resultados = []
    for arranque in ("imitación", "cero"):
        ag = Agente(SEMILLA + (0 if arranque == "imitación" else 11))
        if arranque == "imitación":
            imitar(ag, estados, gru, rng, log)
        else:
            log("Arranque desde cero (política sin sesgo inicial: explora más)")
        m, P, V = ppo(ag, estados, gru, rng, iteraciones, log, t_ini, contar_inicio=arranque == "imitación")
        log(f"  → arranque por {arranque}: mejor costo en los cortes reales {m:,.0f}")
        resultados.append((m, P, V, arranque))
    mejor, mejor_P, mejor_V, arr = min(resultados, key=lambda x: x[0])
    ag = Agente()
    ag.pol.P.update(mejor_P)
    ag.val.P.update(mejor_V)
    pol = {"version": 1, "tipo": "gru+ppo+mascara", "generado": time.strftime("%Y-%m-%dT%H:%M"),
           "rasgos": N_CAND, "ventana": VENTANA, "maquinas": MAQUINAS,
           "gru": gru.a_json(), "politica": ag.pol.a_json(), "valor": ag.val.a_json(),
           "evaluacion": {"costo_regla_base": float(np.mean(base)), "costo_politica": mejor, "arranque": arr,
                          "mejora_pct": float(100 * (1 - mejor / np.mean(base))) if np.mean(base) else 0.0,
                          "por_corte": [{"corte": e["corte"], "horizonte": "mes" if e.get("hasta_fin_mes") else "semana",
                                         "base": float(b), "politica": float(episodio(e, gru, ag, rng, estocastico=False, codicioso=True)[1])}
                                        for e, b in zip(estados, base)],
                          "cortes": len(estados), "iteraciones": iteraciones}}
    with open(salida, "w", encoding="utf-8") as f:
        json.dump(pol, f)
    log(f"Política guardada en {salida} (arranque por {arr}): costo {mejor:,.0f} frente a {np.mean(base):,.0f} de la regla base ({pol['evaluacion']['mejora_pct']:.1f} % menos)")
    return pol


def ppo(ag, estados, gru, rng, iteraciones, log, t_ini, contar_inicio=True):
    """Entrenamiento PPO; devuelve (mejor costo medio en los cortes reales, pesos de la política, de valor)."""
    op_p, op_v = Adam(ag.pol.P, PPO_TASA), Adam(ag.val.P, 1e-3)
    # punto de partida: si viene de imitar, cuenta; si arranca desde cero, solo cuenta lo que aprenda
    if contar_inicio:
        ev0 = [episodio(e, gru, ag, rng, estocastico=False, codicioso=True)[1] for e in estados]
        mejor = float(np.mean(ev0))
    else:
        mejor = float("inf")
    mejor_P = {k: v.copy() for k, v in ag.pol.P.items()}
    mejor_V = {k: v.copy() for k, v in ag.val.P.items()}
    for it in range(1, iteraciones + 1):
        lote, costos = [], []
        for _ in range(PPO_EPISODIOS):
            est = variar(estados[int(rng.integers(len(estados)))], rng)
            pasos, c, _ = episodio(est, gru, ag, rng, estocastico=True)
            if not pasos:
                continue
            A, R = ventajas(pasos)
            for p, a, r in zip(pasos, A, R):
                p["A"], p["R"] = a, r
            lote.extend(pasos)
            costos.append(c)
        if not lote:
            break
        Aall = np.array([p["A"] for p in lote])
        mu, sd = Aall.mean(), Aall.std() + 1e-8
        for _ in range(PPO_EPOCAS):
            orden = rng.permutation(len(lote))
            for ini in range(0, len(lote), 256):
                Gp = {k: np.zeros_like(v) for k, v in ag.pol.P.items()}
                Gv = {k: np.zeros_like(v) for k, v in ag.val.P.items()}
                idx = orden[ini:ini + 256]
                for j in idx:
                    p = lote[j]
                    adv = (p["A"] - mu) / sd
                    Acts = ag.pol.adelante(p["F"])
                    lg = Acts[-1][:, 0]
                    lg = np.where(p["M"], lg, -np.inf)
                    lg = lg - lg[p["M"]].max()
                    e = np.where(p["M"], np.exp(lg), 0.0)
                    pi = e / e.sum()
                    lp = math.log(pi[p["a"]] + 1e-12)
                    ratio = math.exp(lp - p["lp"])
                    # PPO-clip: el gradiente solo pasa si el término sin recortar es el activo
                    activo = not ((adv > 0 and ratio > 1 + PPO_CLIP) or (adv < 0 and ratio < 1 - PPO_CLIP))
                    d = np.zeros(len(pi))
                    if activo:
                        g = -adv * ratio
                        d += g * ((np.arange(len(pi)) == p["a"]) - pi)
                    logpi = np.where(p["M"], np.log(pi + 1e-12), 0.0)
                    H = -float((pi * logpi).sum())
                    d += PPO_ENTROPIA * pi * (logpi + H) * p["M"]          # -β·dH/dlogit
                    d = np.where(p["M"], d, 0.0) / len(idx)
                    g = ag.pol.atras(Acts, d)
                    for k in Gp:
                        Gp[k] += g[k]
                    Av = ag.val.adelante(p["s"][None])
                    dv = np.array([(Av[-1][0, 0] - p["R"]) / len(idx)])
                    g = ag.val.atras(Av, dv)
                    for k in Gv:
                        Gv[k] += g[k]
                op_p.paso(Gp)
                op_v.paso(Gv)
        # evaluación determinística en los estados reales
        ev = [episodio(e, gru, ag, rng, estocastico=False, codicioso=True)[1] for e in estados]
        m = float(np.mean(ev))
        if m < mejor:
            mejor, mejor_P, mejor_V = m, {k: v.copy() for k, v in ag.pol.P.items()}, {k: v.copy() for k, v in ag.val.P.items()}
        if it == 1 or it % 10 == 0 or it == iteraciones:
            log(f"  iteración {it:4d}: costo simulado medio {np.mean(costos):,.0f} · costo en los cortes reales {m:,.0f} (mejor {mejor:,.0f}) · {time.time() - t_ini:.0f} s")
    return mejor, mejor_P, mejor_V


def cargar_politica(ruta):
    with open(ruta, encoding="utf-8") as f:
        d = json.load(f)
    gru = GRU.de_json(d["gru"])
    ag = Agente()
    ag.pol.cargar(d["politica"])
    ag.val.cargar(d["valor"])
    return gru, ag, d


def proponer(est, gru, ag):
    """Secuencia determinística (la acción más probable en cada paso, sin ruido)."""
    rng = np.random.default_rng(SEMILLA)
    _, costo, sim = episodio(est, gru, ag, rng, estocastico=False, codicioso=True)
    out = {"corte": est["t0"], "costo": costo, "maquinas": {}}
    for q, lst in sim.log.items():
        out["maquinas"][q] = [{"id": x["o"]["id"], "tipo": x["o"]["tipo"], "pt": x["o"].get("pt"), "kg": x["o"]["kg"],
                               "cambio_min": x["c"], "inicio_min": round(x["ini"], 1), "fin_min": round(x["fin"], 1),
                               "atraso_dias": round(x["atr"], 2)} for x in lst]
    out["pendientes"] = [o["id"] for o in sim.ord if not o["_hecha"]]
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("entrenar")
    a.add_argument("--estados", nargs="+", required=True)
    a.add_argument("--salida", default="politica_mp.json")
    a.add_argument("--iter", type=int, default=PPO_ITER)
    b = sub.add_parser("proponer")
    b.add_argument("--estado", required=True)
    b.add_argument("--politica", required=True)
    b.add_argument("--salida", default="propuesta_rl.json")
    args = ap.parse_args(argv)
    if args.cmd == "entrenar":
        rutas = [r for x in args.estados for r in (glob.glob(x) or [x])]
        estados = []
        for r in rutas:
            with open(r, encoding="utf-8") as f:
                estados.append(json.load(f))
        print(f"{len(estados)} cortes cargados: {', '.join(rutas)}")
        entrenar(estados, args.iter, args.salida)
    else:
        with open(args.estado, encoding="utf-8") as f:
            est = json.load(f)
        gru, ag, _ = cargar_politica(args.politica)
        out = proponer(est, gru, ag)
        with open(args.salida, "w", encoding="utf-8") as f:
            json.dump(out, f, indent=1, default=str)
        print(f"Propuesta guardada en {args.salida} (costo {out['costo']:,.0f})")


if __name__ == "__main__":
    sys.exit(main())
