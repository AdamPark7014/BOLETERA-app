#!/usr/bin/env python3
"""Crea un simulador para las capturas del capataz y escribe su UDID.

Uso:  simulador-capturas.py iphone|ipad [nombre-del-simulador]

Salida: en stdout SOLO «UDID<TAB>nombre del tipo»; todo lo demás va a stderr. Código 1 si no hay runtime de iOS o
ningún tipo de la familia se pudo crear.

Familias (de la que Adam pidió a la que sirve si la imagen de macOS no la trae):
  iphone  ->  «iPhone 16 Pro» (vertical y horizontal, letra grande y oscuro); si no, el iPhone Pro de número más
              alto (sin Max), luego cualquier iPhone numerado.
  iphone-375 ->  iPhone de 375 pt de ancho (Fase 1 del sistema v2): «iPhone 13 mini», «iPhone 12 mini» o «iPhone SE (3rd generation)».
  ipad    ->  iPad de 11 pulgadas (Pro M4, Air M2/M3, Pro 3.ª gen.); si no, de 13 pulgadas; si no, cualquier iPad.

No se fija ningún nombre a mano porque cada imagen de macOS trae los suyos: se toma el runtime de iOS MÁS NUEVO y se
prueba `simctl create` con cada candidato, de mejor a peor, hasta que uno sirva (mismo criterio que
`elegir-simulador.py`, de donde sale la lógica del runtime).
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


def candidatos_iphone(nombres):
    """iPhone 16 Pro primero; luego los Pro (sin Max) de mayor a menor; luego los numerados; luego el resto."""
    exacto = [n for n in nombres if n == "iPhone 16 Pro"]
    pro, numerados, otros = [], [], []
    for nombre in nombres:
        if nombre in exacto:
            continue
        m = re.fullmatch(r"iPhone (\d+)( Pro)?", nombre)
        if m and m.group(2):
            pro.append((int(m.group(1)), nombre))
        elif m:
            numerados.append((int(m.group(1)), nombre))
        elif nombre.startswith("iPhone"):
            otros.append(nombre)
    orden = list(exacto)
    for lista in (pro, numerados):
        orden.extend(n for _, n in sorted(lista, reverse=True))
    orden.extend(sorted(otros))
    return orden


def candidatos_ipad(nombres):
    """iPad de 11 pulgadas (lo más nuevo primero), luego de 13, luego cualquier iPad."""
    ipads = [n for n in nombres if n.startswith("iPad")]

    def rango(nombre):
        # M4 > M3 > M2 > M1 > sin chip; «Pro» antes que «Air» a igual chip.
        chip = re.search(r"\(M(\d)\)", nombre)
        return (int(chip.group(1)) if chip else 0, 1 if "Pro" in nombre else 0)

    once = sorted((n for n in ipads if "11-inch" in n or "11\"" in n), key=rango, reverse=True)
    trece = sorted((n for n in ipads if "13-inch" in n or "12.9" in n), key=rango, reverse=True)
    resto = sorted(n for n in ipads if n not in once and n not in trece)
    return once + trece + resto


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("iphone", "iphone-375", "ipad"):
        print(__doc__, file=sys.stderr)
        return 2
    familia = sys.argv[1]
    nombre_nuevo = sys.argv[2] if len(sys.argv) > 2 else "BlackTicket-capturas-" + familia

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

    if familia == "iphone":
        orden = candidatos_iphone(list(tipos))
    elif familia == "iphone-375":
        deseados = ["iPhone 13 mini", "iPhone 12 mini", "iPhone SE (3rd generation)"]
        orden = [n for n in deseados if n in tipos] + [n for n in candidatos_iphone(list(tipos)) if n not in deseados]
    else:
        orden = candidatos_ipad(list(tipos))
    for nombre in orden:
        r = simctl("create", nombre_nuevo, tipos[nombre], runtime)
        udid = r.stdout.strip()
        if r.returncode == 0 and udid:
            print("Simulador elegido: %s (%s)" % (nombre, udid), file=sys.stderr)
            print("%s\t%s" % (udid, nombre))
            return 0
        print("  %s no se pudo crear con %s: %s" % (nombre, runtime, r.stderr.strip()), file=sys.stderr)

    print("Ningun tipo de %s se pudo crear con %s" % (familia, runtime), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
