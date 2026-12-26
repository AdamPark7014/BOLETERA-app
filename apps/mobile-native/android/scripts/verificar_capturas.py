#!/usr/bin/env python3
"""Falla (código 1) si un perfil de `android-capturas.yml` salió sin sus capturas imprescindibles.

Uso:  python3 verificar_capturas.py <perfil> <carpeta con los PNG>

Un grupo vacío o incompleto NO puede dar «success»: la primera corrida dejó `compra`, `puerta` y `promotor` con 417 bytes
y los tres trabajos salieron en verde. Aquí cada perfil trae su mínimo y sus pantallas imprescindibles (las que el
dueño pidió ver sí o sí: mapa, 3D, «desde tu asiento», pago, confirmación, cobro, escáner). Un nombre que termina en `*`
pide al menos una captura con ese prefijo.
"""
from __future__ import annotations

import glob
import os
import sys

ESPERADAS = {
    "comprador": {
        "minimo": 25,
        "imprescindibles": [
            "inicio-arriba", "inicio-medio", "buscar-resultados", "ficha-arriba", "plano-2d",
            "plano-asiento-elegido", "plano-3d", "desde-tu-asiento", "boletos", "boleto-qr", "perfil",
        ],
    },
    "compra": {
        "minimo": 8,
        "imprescindibles": [
            "compra-ficha", "compra-zona-elegida", "compra-pago", "compra-confirmacion", "compra-boletos", "compra-boleto-qr",
            "giro-2-acostado-datos", "giro-3-acostado-6-meses", "giro-4-vertical-transferencia",
        ],
    },
    "admin": {
        "minimo": 25,
        "imprescindibles": [
            "hoy-arriba", "eventos-lista", "evento-ficha", "crear-evento", "ordenes-lista", "orden-detalle",
            "reportes", "perfil", "recintos-lista", "recinto-editor", "recinto-3d",
        ],
    },
    "gerente": {
        "minimo": 9,
        "imprescindibles": ["hoy", "modulos", "eventos-lista", "evento-ficha", "reportes", "perfil", "recinto-ficha", "recinto-3d"],
    },
    "finanzas": {
        "minimo": 6,
        "imprescindibles": ["hoy", "modulos", "ordenes-lista", "reportes", "liquidaciones", "perfil"],
    },
    "promotor": {
        "minimo": 5,
        "imprescindibles": ["ventas-arriba", "entradas", "perfil"],
    },
    "taquilla": {
        "minimo": 14,
        "imprescindibles": [
            "abrir-turno", "abrir-turno-con-monto", "vender", "cobro-efectivo", "taquilla-exito", "entregar", "corte", "perfil",
        ],
    },
    "puerta": {
        "minimo": 8,
        "imprescindibles": ["escanear", "veredicto-*", "en-vivo", "buscar", "perfil"],
    },
}


def main() -> int:
    if len(sys.argv) < 3:
        print("Uso: verificar_capturas.py <perfil> <carpeta>", file=sys.stderr)
        return 2
    perfil, carpeta = sys.argv[1], sys.argv[2]
    esp = ESPERADAS.get(perfil)
    if esp is None:
        print(f"::error::Perfil sin lista esperada: {perfil}")
        return 1
    nombres = sorted(
        os.path.basename(f)[len(perfil) + 1 : -4] for f in glob.glob(os.path.join(carpeta, f"{perfil}-*.png"))
    )
    faltan = []
    for n in esp["imprescindibles"]:
        if n.endswith("*"):
            if not any(x.startswith(n[:-1]) for x in nombres):
                faltan.append(n)
        elif n not in nombres:
            faltan.append(n)
    problemas = []
    if len(nombres) < esp["minimo"]:
        problemas.append(f"solo {len(nombres)} capturas; se esperaban al menos {esp['minimo']}")
    if faltan:
        problemas.append("faltan: " + ", ".join(faltan))
    linea = f"{perfil}: {len(nombres)} capturas (mínimo {esp['minimo']})"
    resumen = os.environ.get("GITHUB_STEP_SUMMARY")
    if resumen:
        with open(resumen, "a", encoding="utf-8") as f:
            f.write(f"\n**Lista esperada de {perfil}:** {'FALLA — ' + '; '.join(problemas) if problemas else 'completa'}\n")
    if problemas:
        print(f"::error::Capturas de Android · {linea}: " + " | ".join(problemas))
        return 1
    print(f"OK {linea}; imprescindibles completas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
