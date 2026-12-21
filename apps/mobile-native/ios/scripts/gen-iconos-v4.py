#!/usr/bin/env python3
"""
Íconos del sistema v4 (iPhone): Phosphor 2.1.1 (MIT) como activos vectoriales de plantilla en
`Resources/Assets.xcassets/IconosV4/v4_<nombre>[_bold|_fill].imageset`.

Aparte de `Assets.xcassets/Phosphor` (el catálogo v2, que vigila `pnpm iconos:movil:check`): el v4 se agrega sin
tocarlo para no arrastrar las pantallas en pausa.

Fuente: las SVG de Phosphor de la maqueta (`<nombre>__regular|bold|fill.svg`), que salen del mismo paquete
`@phosphor-icons/core`. Uso:
    python -I apps/mobile-native/ios/scripts/gen-iconos-v4.py --fuente <carpeta con las SVG> [--iconos <iconos.json>]
Con `--iconos` (el `iconos.json` de la maqueta) también escribe `UI/V4/V4Catalogo.swift` (un módulo = nombre, color, glifo) y
agrega los glifos rellenos que pida. Agregar un ícono suelto: ponerlo en `PEDIDOS` y volver a correr (idempotente; no borra nada).
En Swift: `V4Glifo("music-notes", .relleno)` carga `v4_music_notes_fill`.
"""
import argparse
import json
import re
import sys
from pathlib import Path

PEDIDOS = {
    "fill": """
        music-notes basketball mask-happy microphone-stage tent users-three presentation-chart paint-brush-broad
        sparkle ticket shopping-cart arrows-left-right heart user-plus swap calendar-check bell-ringing shield-check
        circle-half chat-circle-dots credit-card bank storefront calendar-star receipt chart-bar calendar-dots users
        arrow-u-up-left seal-percent map-trifold identification-badge plus package calculator money coins gift qr-code
        pulse magnifying-glass dots-three clock-countdown warning house user-circle eye map-pin navigation-arrow
        armchair cube lightning check-circle bell trend-up x-circle smiley soccer-ball star fire lock-simple arrow-clockwise calendar-plus seal-check sign-out key tray
        microphone camera cloud-arrow-up trash list-bullets gear lock image keyboard note-pencil hand-pointing seat upload-simple
        squares-four buildings palette file-text prohibit calendar-blank
    """,
    "regular": """
        house magnifying-glass ticket user-circle calendar-star receipt chart-bar package calculator export heart
        cube arrows-out pencil-simple bell map-pin caret-down caret-right caret-left arrow-left x check sparkle eye
        navigation-arrow map-trifold dots-three arrow-counter-clockwise arrow-up-right trend-up trend-down armchair
        qr-code info arrow-up-left clock-counter-clockwise tag
        microphone camera cloud-arrow-up trash list-bullets gear lock image upload-simple keyboard warning check-circle
        seat hand-pointing note-pencil warning-circle
        arrow-u-up-left arrow-u-up-right dots-three-vertical palette corners-out table buildings squares-four wifi-slash
        calendar-blank plus minus arrows-clockwise
    """,
    "bold": """
        arrow-left caret-down caret-left caret-right x check plus minus dots-three arrows-out arrows-in trend-up
        arrow-up-right arrow-counter-clockwise pencil-simple
    """,
}

CONTENIDO = {
    "images": [{"filename": "", "idiom": "universal"}],
    "info": {"author": "xcode", "version": 1},
    "properties": {"preserves-vector-representation": True, "template-rendering-intent": "template"},
}


def escribir(ruta: Path, texto: str) -> None:
    """Siempre con fin de línea LF (los archivos del repo son LF; en Windows `write_text` los dejaba CRLF)."""
    ruta.write_bytes(texto.replace("\r\n", "\n").encode("utf8"))


def convertir(svg: str) -> str:
    """SVG de Phosphor → el formato de los íconos del catálogo v2: 24 pt, viewBox 256, relleno negro (se tiñe en la app)."""
    rutas = re.findall(r'<path d="([^"]+)"', svg)
    if not rutas:
        raise ValueError("sin <path>")
    caminos = "".join(f'<path fill="#000000" d="{d}"/>' for d in rutas)
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 256 256">{caminos}</svg>'


COLORES = {
    "#F0503C": "coral", "#EE8F00": "ambar", "#5FA31B": "lima", "#12A06A": "esmeralda", "#0EA2B2": "turquesa",
    "#2F6BFF": "azul", "#7547F5": "violeta", "#B23FC4": "orquidea", "#DB3A80": "magenta", "#5B687A": "pizarra",
}


def modulos(ruta: Path):
    """[(id, nombre, grupo, glifo, color, firma)] del iconos.json de la maqueta."""
    salida = []
    for m in json.loads(ruta.read_text(encoding="utf8")):
        crudo = m["color"].upper()
        firma = crudo.startswith("#17140F")
        color = "firma" if firma else COLORES[crudo]
        salida.append((m["id"], m["nombre"], m["grupo"], m["glifo"].split("/")[-1], color, firma))
    return salida


def escribir_catalogo(mods, destino: Path) -> None:
    filas = "\n".join(
        f'    V4Modulo(id: "{i}", nombre: "{n}", grupo: "{g}", glifo: "{gl}", color: V4Modulos.{c}, firma: {"true" if f else "false"}),'
        for (i, n, g, gl, c, f) in mods
    )
    destino.parent.mkdir(parents=True, exist_ok=True)
    escribir(
        destino,
        "// Generado por `ios/scripts/gen-iconos-v4.py` desde el `iconos.json` de la maqueta v4: un color y un glifo por módulo.\n"
        "// Cambiar: editar la lista de la maqueta y volver a correr el generador (no se edita a mano).\n"
        "import SwiftUI\n\n"
        "/// Los módulos del diseño v4 (mismos ids y colores que Android `V4Catalogo`).\n"
        "let V4Catalogo: [V4Modulo] = [\n" + filas + "\n]\n",
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fuente", required=True)
    ap.add_argument("--iconos")
    ap.add_argument("--destino", default=str(Path(__file__).resolve().parents[1] / "Resources/Assets.xcassets/IconosV4"))
    a = ap.parse_args()
    if a.iconos:
        mods = modulos(Path(a.iconos))
        PEDIDOS["fill"] += " " + " ".join(m[3] for m in mods)
        escribir_catalogo(mods, Path(__file__).resolve().parents[1] / "BlackTicket/UI/V4/V4Catalogo.swift")
    fuente, destino = Path(a.fuente), Path(a.destino)
    destino.mkdir(parents=True, exist_ok=True)
    raiz = destino / "Contents.json"
    if not raiz.exists():
        escribir(raiz, json.dumps({"info": {"author": "xcode", "version": 1}}, indent=2) + "\n")
    hechos, faltan = 0, []
    for peso, nombres in PEDIDOS.items():
        for nombre in sorted(set(nombres.split())):
            origen = fuente / f"{nombre}__{peso}.svg"
            if not origen.exists():
                faltan.append(f"{nombre}__{peso}")
                continue
            base = "v4_" + nombre.replace("-", "_") + ("" if peso == "regular" else f"_{peso}")
            carpeta = destino / f"{base}.imageset"
            carpeta.mkdir(exist_ok=True)
            escribir(carpeta / f"{base}.svg", convertir(origen.read_text(encoding="utf8")))
            c = json.loads(json.dumps(CONTENIDO))
            c["images"][0]["filename"] = f"{base}.svg"
            escribir(carpeta / "Contents.json", json.dumps(c, indent=2) + "\n")
            hechos += 1
    print(f"{hechos} íconos escritos en {destino}")
    if faltan:
        print("No están en la fuente:", ", ".join(faltan))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
