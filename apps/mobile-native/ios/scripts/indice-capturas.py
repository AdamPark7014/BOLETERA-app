#!/usr/bin/env python3
"""Arma la carpeta de capturas de una ronda del capataz y su INDICE.md (solo biblioteca estándar de Python 3).

Dos pasos:

  1) ensamblar: junta lo que bajó `gh run download` de una o varias corridas de `ios-capturas.yml` en UNA carpeta plana
     (PNG, `resumen-<perfil>-<variante>.txt` y `debug/`). Cada --origen se recorre completo; si dos corridas traen el mismo
     archivo gana la última (el orden de los --origen manda) y el pisado se avisa en pantalla.

       python3 indice-capturas.py ensamblar --destino C:\\dev\\datos\\capataz\\boletera-app\\2026-12-14-r4-ios ^
           --origen C:\\tmp\\corridaA --origen C:\\tmp\\corridaB

  2) indice: escribe `INDICE.md` en esa carpeta con la misma estructura que el de `2026-12-13-r3-ios`: procedencia por
     corrida, cuántas capturas hay por perfil y variante, qué es cada captura (en qué variantes está y en cuáles falta),
     lo que NO se pudo capturar (sale de la sección «Omitidas» de cada resumen, sin contar lo que al final sí se guardó),
     las capturas idénticas entre sí (sha256) y, si se pasa, los cambios frente a la ronda anterior. Las secciones que
     escribe una persona (límites conocidos, hallazgos) entran tal cual desde `--notas archivo.md`.

       python3 indice-capturas.py indice --carpeta C:\\dev\\datos\\capataz\\boletera-app\\2026-12-14-r4-ios --ronda 4 ^
           --previa C:\\dev\\datos\\capataz\\boletera-app\\2026-12-13-r3-ios ^
           --corrida "49400000001|abc1234|auth y comprador, todas las variantes" ^
           --corrida "49400000002|abc1234|admin, promotor, taquilla y puerta" ^
           --notas C:\\tmp\\notas-r4.md

Nada de esto toca la app ni el API: solo lee y copia archivos.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import shutil
import sys
from collections import defaultdict
from pathlib import Path

PERFILES = ["auth", "comprador", "admin", "promotor", "taquilla", "puerta"]
ORDEN_COLUMNAS = [
    "iPhone vertical",
    "iPhone horizontal",
    "iPhone letra-grande",
    "iPhone oscuro",
    "iPhone letra-maxima",
    "iPhone movimiento-reducido",
    "iPad vertical",
    "iPad horizontal",
]
# Ronda 7: dos variantes nuevas (letra máxima AX XXXL y movimiento reducido) y resúmenes extra por perfil
# (`resumen-comprador-estados-…`, `resumen-comprador-compra-…`, `resumen-comprador-movimiento-…`) que se suman al del perfil.
ORIENTACIONES = "vertical|horizontal|letra-grande|letra-maxima|movimiento-reducido|oscuro"
PATRON_PNG = re.compile(
    r"^(?P<perfil>[a-z]+)-(?P<pantalla>.+)-(?P<dispositivo>(?:iphone|ipad)[a-z0-9-]*?)-"
    rf"(?P<orientacion>{ORIENTACIONES})\.png$"
)
PATRON_RESUMEN = re.compile(
    r"^resumen-(?P<perfil>[a-z]+)(?:-(?:estados|compra|movimiento))?-(?P<dispositivo>(?:iphone|ipad)[a-z0-9-]*?)-"
    rf"(?P<orientacion>{ORIENTACIONES})\.txt$"
)


def nombre_de_variante(dispositivo: str, orientacion: str) -> str:
    familia = "iPhone" if dispositivo.startswith("iphone") else "iPad"
    return f"{familia} {orientacion}"


def orden_de_variante(nombre: str) -> int:
    return ORDEN_COLUMNAS.index(nombre) if nombre in ORDEN_COLUMNAS else len(ORDEN_COLUMNAS)


# ---------------------------------------------------------------------------------------------------------------------
# ensamblar
# ---------------------------------------------------------------------------------------------------------------------

def ensamblar(destino: Path, origenes: list[Path]) -> int:
    destino.mkdir(parents=True, exist_ok=True)
    (destino / "debug").mkdir(exist_ok=True)
    copiados = 0
    pisados: list[str] = []
    for origen in origenes:
        if not origen.is_dir():
            print(f"AVISO: el origen no existe o no es carpeta: {origen}", file=sys.stderr)
            continue
        for archivo in sorted(origen.rglob("*")):
            if not archivo.is_file() or archivo.name.startswith("."):
                continue
            en_debug = "debug" in archivo.relative_to(origen).parts[:-1]
            es_png = archivo.suffix.lower() == ".png"
            es_resumen = archivo.name.startswith("resumen-") and archivo.suffix == ".txt"
            if not (en_debug or es_png or es_resumen):
                continue
            salida = (destino / "debug" / archivo.name) if en_debug else (destino / archivo.name)
            if salida.exists() and salida.read_bytes() != archivo.read_bytes():
                pisados.append(salida.name)
            shutil.copy2(archivo, salida)
            copiados += 1
    print(f"Copiados {copiados} archivos a {destino}")
    if pisados:
        print(f"Pisados por una corrida posterior ({len(pisados)}):")
        for nombre in sorted(set(pisados)):
            print(f"  - {nombre}")
    return 0


# ---------------------------------------------------------------------------------------------------------------------
# lectura de la carpeta
# ---------------------------------------------------------------------------------------------------------------------

def leer_pngs(carpeta: Path) -> dict[tuple[str, str, str], Path]:
    """(perfil, pantalla, variante) -> archivo."""
    encontrados: dict[tuple[str, str, str], Path] = {}
    for archivo in sorted(carpeta.glob("*.png")):
        m = PATRON_PNG.match(archivo.name)
        if not m:
            print(f"AVISO: PNG con nombre que no sigue perfil-pantalla-variante: {archivo.name}", file=sys.stderr)
            continue
        variante = nombre_de_variante(m["dispositivo"], m["orientacion"])
        encontrados[(m["perfil"], m["pantalla"], variante)] = archivo
    return encontrados


def leer_omitidas(carpeta: Path) -> dict[tuple[str, str], list[str]]:
    """(perfil, variante) -> motivos de la sección «Omitidas» de su resumen."""
    omitidas: dict[tuple[str, str], list[str]] = {}
    for archivo in sorted(carpeta.glob("resumen-*.txt")):
        m = PATRON_RESUMEN.match(archivo.name)
        if not m:
            continue
        variante = nombre_de_variante(m["dispositivo"], m["orientacion"])
        motivos: list[str] = []
        dentro = False
        for linea in archivo.read_text(encoding="utf-8", errors="replace").splitlines():
            if linea.startswith("Omitidas ("):
                dentro = True
                continue
            if dentro and linea.startswith("  - "):
                motivos.append(linea[4:].strip())
        # Un perfil puede tener varios resúmenes en la misma variante (el principal, `-estados`, `-compra`): los motivos se suman.
        omitidas.setdefault((m["perfil"], variante), []).extend(motivos)
    return omitidas


def variantes_por_perfil(pngs: dict, omitidas: dict) -> dict[str, list[str]]:
    por_perfil: dict[str, set[str]] = defaultdict(set)
    for perfil, _pantalla, variante in pngs:
        por_perfil[perfil].add(variante)
    for perfil, variante in omitidas:
        por_perfil[perfil].add(variante)
    return {p: sorted(v, key=orden_de_variante) for p, v in por_perfil.items()}


def motivo_sigue_vigente(perfil: str, variante: str, motivo: str, pngs: dict) -> bool:
    """Una omisión deja de contar si esa pantalla se guardó más tarde en la misma variante (p. ej. se reintentó)."""
    m = re.match(r"^([a-z0-9-]+): ", motivo)
    if not m:
        return True
    return (perfil, m.group(1), variante) not in pngs


# ---------------------------------------------------------------------------------------------------------------------
# INDICE.md
# ---------------------------------------------------------------------------------------------------------------------

def sha256(archivo: Path) -> str:
    h = hashlib.sha256()
    with archivo.open("rb") as f:
        for bloque in iter(lambda: f.read(1 << 20), b""):
            h.update(bloque)
    return h.hexdigest()


def tabla_de_corridas(corridas: list[str], repo: str) -> list[str]:
    lineas = [
        "| Corrida | Commit | Qué aporta |",
        "|---|---|---|",
    ]
    if not corridas:
        lineas.append("| (completar) | (completar) | (qué perfiles y variantes salen de esta corrida) |")
        return lineas
    for crudo in corridas:
        partes = [p.strip() for p in crudo.split("|", 2)]
        while len(partes) < 3:
            partes.append("")
        id_corrida, commit, aporta = partes
        enlace = f"[{id_corrida}](https://github.com/{repo}/actions/runs/{id_corrida})" if id_corrida.isdigit() else id_corrida
        lineas.append(f"| {enlace} | `{commit}` | {aporta} |")
    return lineas


def generar_indice(carpeta: Path, ronda: str, previa: Path | None, corridas: list[str], notas: Path | None, repo: str) -> str:
    pngs = leer_pngs(carpeta)
    omitidas = leer_omitidas(carpeta)
    variantes = variantes_por_perfil(pngs, omitidas)
    perfiles = [p for p in PERFILES if p in variantes] + sorted(p for p in variantes if p not in PERFILES)
    total = len(pngs)

    nombre_previa = previa.name if previa else "la ronda anterior"
    out: list[str] = []
    out.append(f"# Capturas reales del simulador de iOS · Black Ticket · ronda {ronda}")
    out.append("")
    out.append(
        f"Estructura igual a `{nombre_previa}`: carpeta plana, un PNG por captura con nombre `perfil-pantalla-variante.png`, "
        "un `resumen-<perfil>-<variante>.txt` por prueba y el árbol de accesibilidad de cada omisión en `debug/`. "
        "Si dos corridas traen la misma captura, queda la de la corrida más reciente de la tabla (cada una trae el commit con el que se tomó)."
    )
    out.append("")
    out.append("## Corridas de GitHub Actions usadas")
    out.append("")
    out.extend(tabla_de_corridas(corridas, repo))
    out.append("")
    out.append(
        "- Fuente: simulador de Xcode en macOS (GitHub Actions), app compilada en DEBUG, **contra el API real del repo** "
        "(Postgres + Redis + migraciones + `seed-ci.ts` con datos obviamente falsos, `@ci.example.com`). La contraseña de las "
        "cuentas de prueba se inventa en cada corrida y no vive en el repo. No hay modo demo en la app: lo que se ve lo "
        "devolvió el API (salvo los veredictos de la Puerta, que usan el campo de demostración `-BT_DEMO_PUERTA_CAMPO` de la "
        "versión de pruebas, porque el simulador no tiene cámara)."
    )
    out.append(
        "- Reglas respetadas: no se compró en el comprador (ni abonos: «Pagar» no se toca), no se transfirió ni se registró "
        "ninguna cuenta, no se apuntó a nadie en la lista de espera, no se admitió a nadie en la puerta. Las hojas de cobro, "
        "retiro, entrega y cierre de caja se abren y se cancelan. La única escritura de dinero permitida es UNA venta en "
        "efectivo de taquilla en la base desechable del runner (captura `taquilla-cobro-exito`)."
    )
    out.append("")

    # --- Conteo por perfil y variante ---
    out.append("## Cuántas capturas hay por perfil y variante")
    out.append("")
    out.append("| Perfil | " + " | ".join(ORDEN_COLUMNAS) + " | Total |")
    out.append("|---|" + "---|" * (len(ORDEN_COLUMNAS) + 1))
    for perfil in perfiles:
        celdas = []
        suma = 0
        for columna in ORDEN_COLUMNAS:
            if columna not in variantes[perfil]:
                celdas.append("·")
                continue
            n = sum(1 for (p, _s, v) in pngs if p == perfil and v == columna)
            suma += n
            celdas.append(str(n))
        out.append(f"| {perfil} | " + " | ".join(celdas) + f" | {suma} |")
    out.append("")
    out.append(
        f"Total: **{total}** PNG. `·` = esa variante no se pidió o no se pudo sacar (el modo oscuro solo se pide para el admin)."
    )
    out.append("")

    # --- Qué es cada captura ---
    out.append("## Qué es cada captura")
    out.append("")
    for perfil in perfiles:
        out.append(f"### {perfil}")
        out.append("")
        pantallas = sorted({s for (p, s, _v) in pngs if p == perfil})
        todas = sorted(variantes[perfil])
        for pantalla in pantallas:
            estan = sorted({v for (p, s, v) in pngs if p == perfil and s == pantalla})
            faltan = [v for v in todas if v not in estan]
            linea = f"- **{pantalla}** — en: {', '.join(estan)}"
            if faltan:
                linea += f" · falta en: {', '.join(faltan)}"
            out.append(linea)
        out.append("")

    # --- Lo que no se pudo capturar ---
    out.append("## Lo que NO se pudo capturar (omitidas por la prueba, con su motivo)")
    out.append("")
    out.append(
        "Cada captura se guarda solo si antes aparece un elemento propio de su pantalla; si no aparece, se omite y queda "
        "anotada aquí (y su árbol de accesibilidad en `debug/`). No se listan las omisiones que la propia prueba corrigió "
        "guardando esa pantalla más tarde en la misma variante."
    )
    out.append("")
    hubo = False
    for perfil in perfiles:
        for variante in variantes[perfil]:
            motivos = []
            for motivo in omitidas.get((perfil, variante), []):
                if motivo_sigue_vigente(perfil, variante, motivo, pngs) and motivo not in motivos:
                    motivos.append(motivo)
            if not motivos:
                continue
            hubo = True
            out.append(f"- **{perfil} · {variante}**")
            for motivo in motivos:
                out.append(f"  - {motivo}")
    if not hubo:
        out.append("- Ninguna.")
    out.append("")

    # --- Notas escritas por una persona (límites conocidos, hallazgos) ---
    if notas is not None and notas.is_file():
        out.append(notas.read_text(encoding="utf-8").rstrip())
        out.append("")

    # --- Cambios frente a la ronda anterior ---
    if previa is not None and previa.is_dir():
        anteriores = {(p, s) for (p, s, _v) in leer_pngs(previa)}
        actuales = {(p, s) for (p, s, _v) in pngs}
        nuevas = sorted(actuales - anteriores)
        quitadas = sorted(anteriores - actuales)
        out.append(f"## Cambios frente a `{previa.name}`")
        out.append("")
        out.append(f"Pantallas nuevas ({len(nuevas)}):")
        out.extend([f"- {p} · {s}" for p, s in nuevas] or ["- Ninguna."])
        out.append("")
        out.append(f"Pantallas que ya no salen ({len(quitadas)}):")
        out.extend([f"- {p} · {s}" for p, s in quitadas] or ["- Ninguna."])
        out.append("")

    # --- Idénticas entre sí ---
    out.append("## Capturas idénticas entre sí (la pantalla no cambió entre dos puntos de la prueba)")
    out.append("")
    por_hash: dict[str, list[str]] = defaultdict(list)
    for archivo in pngs.values():
        por_hash[sha256(archivo)].append(archivo.name)
    grupos = sorted(sorted(nombres) for nombres in por_hash.values() if len(nombres) > 1)
    if grupos:
        for nombres in grupos:
            out.append("- " + " = ".join(f"`{n}`" for n in nombres))
    else:
        out.append("- Ninguna.")
    out.append("")
    return "\n".join(out)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="orden", required=True)

    e = sub.add_parser("ensamblar", help="junta las carpetas bajadas de las corridas en una sola")
    e.add_argument("--destino", required=True, type=Path)
    e.add_argument("--origen", required=True, action="append", type=Path)

    i = sub.add_parser("indice", help="escribe INDICE.md en la carpeta")
    i.add_argument("--carpeta", required=True, type=Path)
    i.add_argument("--ronda", required=True)
    i.add_argument("--previa", type=Path, help="carpeta de la ronda anterior (para decir qué pantallas son nuevas)")
    i.add_argument("--corrida", action="append", default=[], help='"id|commit|qué aporta" (se puede repetir)')
    i.add_argument("--notas", type=Path, help="markdown con los límites conocidos y los hallazgos (se copia tal cual)")
    i.add_argument("--repo", default="AdamPark7014/BOLETERA-app")

    args = parser.parse_args()
    if args.orden == "ensamblar":
        return ensamblar(args.destino, args.origen)
    if not args.carpeta.is_dir():
        print(f"No existe la carpeta {args.carpeta}", file=sys.stderr)
        return 2
    texto = generar_indice(args.carpeta, args.ronda, args.previa, args.corrida, args.notas, args.repo)
    (args.carpeta / "INDICE.md").write_text(texto, encoding="utf-8", newline="\n")
    print(f"Escrito {args.carpeta / 'INDICE.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
