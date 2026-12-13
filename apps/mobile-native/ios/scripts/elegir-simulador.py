#!/usr/bin/env python3
"""Crea y escribe el UDID de un simulador de iPhone para las pruebas unitarias de iOS.

Uso:  elegir-simulador.py [nombre-del-simulador]      (por omisión: BlackTicket-pruebas)

Salida: en stdout SOLO el UDID (para `UDID="$(python3 elegir-simulador.py)"`); todo lo demás va a
stderr. Código 1 si no hay runtime de iOS o ningún iPhone se pudo crear.

No se fija ningún nombre de simulador a mano porque cada imagen de macOS trae los suyos. Se toma el
runtime de iOS MÁS NUEVO y se prueba `simctl create` con cada tipo de iPhone, de mejor a peor, hasta que
uno sirva. Los primeros candidatos son los iPhone NN Pro Max (NN >= 15); detrás van los demás iPhone por
si esa imagen no trae ninguno de esos.

Mismo criterio que el de NEXARA (`apps/mobile-native/ios/scripts/elegir-simulador.py`), copiado aquí.
"""
import json
import re
import subprocess
import sys


def simctl(*args):
    return subprocess.run(["xcrun", "simctl", *args], capture_output=True, text=True)


def runtime_mas_nuevo(runtimes):
    """Identificador del runtime de iOS disponible con la versión más alta; "" si no hay ninguno."""
    encontrados = []
    for r in runtimes:
        ident = r.get("identifier", "")
        if ".SimRuntime.iOS-" not in ident:
            continue
        if r.get("isAvailable") is False:
            continue
        version = tuple(int(x) for x in re.findall(r"\d+", r.get("version", "0")))
        encontrados.append((version, ident))
    encontrados.sort()
    return encontrados[-1][1] if encontrados else ""


def candidatos(nombres):
    """Nombres de tipo de iPhone, del que mejor sirve al que peor.

    Pro Max (15 en adelante, como las capturas) -> Pro -> numerados sin sufijo -> cualquier otro iPhone.
    """
    pro_max, pro, numerados, otros = [], [], [], []
    for nombre in nombres:
        m = re.fullmatch(r"iPhone (\d+)( Pro Max| Pro)?", nombre)
        if m:
            numero, sufijo = int(m.group(1)), m.group(2)
            if sufijo == " Pro Max" and numero >= 15:
                pro_max.append((numero, nombre))
            elif sufijo == " Pro":
                pro.append((numero, nombre))
            elif sufijo is None:
                numerados.append((numero, nombre))
            else:
                otros.append(nombre)
        elif nombre.startswith("iPhone"):
            otros.append(nombre)
    orden = []
    for lista in (pro_max, pro, numerados):
        orden.extend(n for _, n in sorted(lista, reverse=True))
    orden.extend(sorted(otros))
    return orden


def main():
    nombre_nuevo = sys.argv[1] if len(sys.argv) > 1 else "BlackTicket-pruebas"

    r = simctl("list", "--json", "runtimes")
    if r.returncode != 0:
        print("simctl list runtimes fallo: " + r.stderr.strip(), file=sys.stderr)
        return 1
    runtime = runtime_mas_nuevo(json.loads(r.stdout).get("runtimes", []))
    if not runtime:
        print("No hay ningun runtime de iOS disponible en este Xcode.", file=sys.stderr)
        return 1
    print("Runtime de iOS elegido: " + runtime, file=sys.stderr)

    r = simctl("list", "--json", "devicetypes")
    if r.returncode != 0:
        print("simctl list devicetypes fallo: " + r.stderr.strip(), file=sys.stderr)
        return 1
    tipos = {}
    for t in json.loads(r.stdout).get("devicetypes", []):
        if t.get("name") and t.get("identifier"):
            tipos[t["name"]] = t["identifier"]

    for nombre in candidatos(tipos):
        r = simctl("create", nombre_nuevo, tipos[nombre], runtime)
        udid = r.stdout.strip()
        if r.returncode == 0 and udid:
            print("Simulador elegido: %s (%s)" % (nombre, udid), file=sys.stderr)
            print(udid)
            return 0
        print("  %s no se pudo crear con %s: %s" % (nombre, runtime, r.stderr.strip()), file=sys.stderr)

    print("Ningun tipo de iPhone se pudo crear con " + runtime, file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
