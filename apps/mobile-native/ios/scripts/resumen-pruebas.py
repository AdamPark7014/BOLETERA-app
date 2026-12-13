#!/usr/bin/env python3
"""Resume en una pantalla el log de `xcodebuild test` de las pruebas unitarias de iOS.

Uso:  resumen-pruebas.py <log> [--minimo N] [--markdown <archivo>] [--titulo <texto>]

  <log>        la salida completa de `xcodebuild test` (sin pasarla por xcbeautify).
  --minimo N   si corrieron menos de N pruebas, avisa (ver BlackTicketTests/).
  --markdown   archivo al que se AGREGA el resumen en Markdown (en CI: $GITHUB_STEP_SUMMARY).
  --titulo     encabezado del resumen (en CI dice si el trabajo todavía no bloquea).

Escribe en stdout avisos de GitHub Actions (`::notice::` / `::warning::`) para que el resultado quede en
las anotaciones del trabajo, que se leen sin sesión (el repo es público). NUNCA devuelve error: el
veredicto lo da el paso de `xcodebuild`; esto solo cuenta y explica.
"""
import argparse
import re
import sys

EJECUTADAS = re.compile(r"Executed (\d+) tests?, with (\d+) failures? \((\d+) unexpected\)")
CASO = re.compile(r"^Test [Cc]ase '-\[(?:\S+\.)?(\S+) (\S+)\]' (passed|failed)")
FALLO_DE_PRUEBA = re.compile(r"error: -\[(?:\S+\.)?(\S+) (\S+)\] : (.*)$")
ERROR = re.compile(r"(?:fatal )?error: ")
VEREDICTO = re.compile(r"\*\* (TEST BUILD FAILED|TEST SUCCEEDED|TEST FAILED|BUILD FAILED|BUILD SUCCEEDED) \*\*")


def escapar(texto):
    """Formato de datos de un comando de flujo (`::warning::datos`)."""
    return texto.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def sin_ruta(linea):
    """Quita la ruta del runner: `/Users/runner/.../BlackTicketTests/Archivo.swift:9: ...` -> `BlackTicketTests/Archivo.swift:9: ...`"""
    return re.sub(r"^.*/(BlackTicket[^/]*/)", r"\1", linea.strip())


def analizar(lineas):
    ejecutadas = None
    veredicto = None
    pasaron, fallaron = [], []
    motivos = {}
    errores = []
    for linea in lineas:
        linea = linea.rstrip("\r\n")
        m = EJECUTADAS.search(linea)
        if m:
            # Cada suite repite la cuenta; la última línea es el total.
            ejecutadas = (int(m.group(1)), int(m.group(2)))
        m = CASO.match(linea)
        if m:
            nombre = m.group(1) + "." + m.group(2)
            (pasaron if m.group(3) == "passed" else fallaron).append(nombre)
        m = FALLO_DE_PRUEBA.search(linea)
        if m:
            motivos.setdefault(m.group(1) + "." + m.group(2), m.group(3).strip())
        elif ERROR.search(linea) and not linea.lstrip().startswith(("echo ", "+")):
            errores.append(sin_ruta(linea))
        m = VEREDICTO.search(linea)
        if m:
            veredicto = m.group(1)
    unicos = []
    for e in errores:
        if e not in unicos:
            unicos.append(e)
    return ejecutadas, veredicto, pasaron, fallaron, motivos, unicos


def main():
    p = argparse.ArgumentParser()
    p.add_argument("log")
    p.add_argument("--minimo", type=int, default=0)
    p.add_argument("--markdown", default="")
    p.add_argument("--titulo", default="Pruebas unitarias de iOS")
    args = p.parse_args()

    try:
        with open(args.log, encoding="utf-8", errors="replace") as f:
            lineas = f.readlines()
    except OSError as e:
        print("::warning title=Pruebas iOS::No se pudo leer el log de xcodebuild: " + escapar(str(e)))
        return 0

    ejecutadas, veredicto, pasaron, fallaron, motivos, errores = analizar(lineas)
    md = ["## " + args.titulo, ""]

    if ejecutadas is None:
        # Ni una prueba llegó a correr: no compiló, no arrancó la app anfitriona o no se generó el proyecto.
        aviso = "Las pruebas NO llegaron a correr (veredicto de xcodebuild: %s)." % (veredicto or "ninguno")
        md.append("**%s**" % aviso)
        md.append("")
        md.append("Casi siempre es un error de compilación de las pruebas o de la app anfitriona. Primeros errores del log:")
        md.append("")
        md.append("```")
        md.extend(errores[:15] or ["(el log no trae ninguna línea con «error:»; mira el artefacto ios-pruebas-logs)"])
        md.append("```")
        print("::warning title=Pruebas iOS::" + escapar(aviso + " " + " | ".join(errores[:5])))
    else:
        total, con_fallo = ejecutadas
        if con_fallo == 0:
            md.append("**%d pruebas corrieron y TODAS pasaron.**" % total)
            print("::notice title=Pruebas iOS::%d pruebas, todas pasaron." % total)
        else:
            md.append("**%d pruebas corrieron y %d fallaron.**" % (total, con_fallo))
            md.append("")
            for nombre in sorted(set(fallaron)):
                md.append("- `%s`: %s" % (nombre, motivos.get(nombre, "sin detalle en el log")))
                print("::warning title=Prueba de iOS fallida::" + escapar("%s: %s" % (nombre, motivos.get(nombre, "sin detalle"))))
            print("::warning title=Pruebas iOS::%d pruebas, %d fallaron." % (total, con_fallo))
        if args.minimo and total < args.minimo:
            nota = "Se esperaban al menos %d pruebas y solo corrieron %d: ¿falta un archivo en BlackTicketTests/?" % (args.minimo, total)
            md.append("")
            md.append("> " + nota)
            print("::warning title=Pruebas iOS::" + escapar(nota))

    md.append("")
    if args.markdown:
        try:
            with open(args.markdown, "a", encoding="utf-8") as f:
                f.write("\n".join(md) + "\n")
        except OSError as e:
            print("::warning title=Pruebas iOS::No se pudo escribir el resumen: " + escapar(str(e)))
    else:
        print("\n".join(md))
    return 0


if __name__ == "__main__":
    sys.exit(main())
