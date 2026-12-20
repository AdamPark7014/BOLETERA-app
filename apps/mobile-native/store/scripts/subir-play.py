#!/usr/bin/env python3
"""Sube un AAB a Google Play con la API (sin abrir Play Console).

Sirve para CUALQUIER app de la cuenta de desarrollador de Adam (ARTA, NEXARA,
Finanvoz, Ágora…): la cuenta de servicio arta-play-publisher es administradora
de la cuenta. Guía completa: C:\\dev\\scripts\\play\\README.md y apps/mobile-native/store/PUBLICAR-DESDE-GITHUB.md.
Copia de C:\\dev\\scripts\\play\\subir-play.py con --mapping (R8).

Requisitos (una vez por computadora):
    pip install google-auth requests

La llave JSON NUNCA va al repo. Por omisión se busca en
    %USERPROFILE%\\.claves\\play-publisher.json   (Windows)
    ~/.claves/play-publisher.json                (Mac/Linux)
o en la ruta de la variable PLAY_JSON.

Ejemplos:
    # Ver qué versión hay en cada canal
    python subir-play.py --paquete com.artaproducciones.ops --ver

    # Subir a producción (Play lo revisa antes de publicarlo)
    python subir-play.py --paquete com.artaproducciones.ops \\
        --aab "%USERPROFILE%\\Documents\\ARTA-builds\\arta-1.0.6-9.aab" \\
        --canal production --notas "Mejoras de diseño y estabilidad."

    # Prueba interna primero
    python subir-play.py --paquete mx.nexara.mobile.nativeapp --aab app.aab --canal internal
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

try:
    import requests  # noqa: F401  (google.auth.transport.requests lo necesita)
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account
except ImportError:
    sys.exit("Falta instalar: pip install google-auth requests")

API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications"
UPLOAD = "https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications"
SCOPE = "https://www.googleapis.com/auth/androidpublisher"
CANALES = ("internal", "alpha", "beta", "production")


def llave_por_omision() -> Path:
    if os.environ.get("PLAY_JSON"):
        return Path(os.environ["PLAY_JSON"])
    return Path.home() / ".claves" / "play-publisher.json"


def revisar(r, que: str):
    if r.status_code >= 300:
        sys.exit(f"Error al {que} ({r.status_code}): {r.text}")
    return r.json() if r.text else {}


def main() -> None:
    p = argparse.ArgumentParser(description="Sube un AAB a Google Play.")
    p.add_argument("--paquete", required=True, help="applicationId, p. ej. com.artaproducciones.ops")
    p.add_argument("--aab", help="Ruta del .aab firmado con la llave de subida")
    p.add_argument("--canal", default="internal", choices=CANALES,
                   help="internal (prueba interna), alpha (cerrada), beta (abierta) o production")
    p.add_argument("--notas", default="", help="Novedades de la versión (español)")
    p.add_argument("--idioma", default="es-419", help="Idioma de las notas (es-419, es-ES, en-US…)")
    p.add_argument("--porcentaje", type=float,
                   help="Lanzamiento escalonado, p. ej. 20 para 20 %% (solo producción)")
    p.add_argument("--borrador", action="store_true",
                   help="Deja la versión como borrador en Play Console para lanzarla a mano")
    p.add_argument("--mapping", type=Path, help="mapping.txt de R8 para desofuscar fallos en Play Console")
    p.add_argument("--ver", action="store_true", help="Solo muestra qué versión hay en cada canal")
    p.add_argument("--llave", type=Path, default=llave_por_omision(), help="Llave JSON de la cuenta de servicio")
    a = p.parse_args()

    if not a.llave.is_file():
        sys.exit(f"No encuentro la llave en {a.llave}. Ver docs/store/PLAY-API.md, paso 3.")
    cred = service_account.Credentials.from_service_account_file(str(a.llave), scopes=[SCOPE])
    s = AuthorizedSession(cred)
    base = f"{API}/{a.paquete}/edits"

    edit = revisar(s.post(base, json={}), "abrir la edición")["id"]

    if a.ver:
        for t in revisar(s.get(f"{base}/{edit}/tracks"), "leer los canales").get("tracks", []):
            for rel in t.get("releases", []):
                print(f"{t['track']:<11} {rel.get('status', ''):<11} "
                      f"códigos {','.join(rel.get('versionCodes', []))}  {rel.get('name', '')}")
        s.delete(f"{base}/{edit}")
        return

    if not a.aab:
        sys.exit("Falta --aab")
    aab = Path(os.path.expandvars(a.aab))
    if not aab.is_file():
        sys.exit(f"No existe {aab}")

    print(f"Subiendo {aab.name} ({aab.stat().st_size / 1e6:.1f} MB) a {a.paquete}…")
    with aab.open("rb") as f:
        r = s.post(f"{UPLOAD}/{a.paquete}/edits/{edit}/bundles",
                   params={"uploadType": "media"}, data=f,
                   headers={"Content-Type": "application/octet-stream"}, timeout=900)
    codigo = revisar(r, "subir el AAB")["versionCode"]
    print(f"AAB aceptado: versionCode {codigo}")

    if a.mapping:
        if not a.mapping.is_file():
            sys.exit(f"No existe el mapping {a.mapping}")
        with a.mapping.open("rb") as f:
            r = s.post(f"{UPLOAD}/{a.paquete}/edits/{edit}/apks/{codigo}/deobfuscationFiles/proguardMapping",
                       params={"uploadType": "media"}, data=f,
                       headers={"Content-Type": "application/octet-stream"}, timeout=600)
        revisar(r, "subir el mapping de R8")
        print("mapping.txt de R8 subido")

    release = {"versionCodes": [str(codigo)]}
    if a.borrador:
        release["status"] = "draft"
    elif a.porcentaje and a.canal == "production" and a.porcentaje < 100:
        release["status"] = "inProgress"
        release["userFraction"] = a.porcentaje / 100
    else:
        release["status"] = "completed"
    if a.notas:
        release["releaseNotes"] = [{"language": a.idioma, "text": a.notas}]

    r = s.put(f"{base}/{edit}/tracks/{a.canal}", json={"track": a.canal, "releases": [release]})
    if r.status_code >= 300 and "draft" in r.text.lower() and "app" in r.text.lower() and not a.borrador:
        sys.exit("Play dice que la app aún está en borrador (le faltan pasos de configuración en Play Console): "
                 "solo admite versiones con --borrador. Termina el panel «Configurar la app» y vuelve a correr.\n" + r.text)
    revisar(r, f"asignar al canal {a.canal}")

    r = s.post(f"{base}/{edit}:commit")
    if r.status_code >= 300 and "changesNotSentForReview" in r.text:
        # Apps con cambios pendientes en Play Console: hay que mandarlos a revisión desde ahí.
        r = s.post(f"{base}/{edit}:commit", params={"changesNotSentForReview": "true"})
        revisar(r, "confirmar la edición")
        print("Listo, pero Play pide enviar los cambios a revisión a mano: "
              "Play Console > Resumen de publicación > Enviar cambios a revisión.")
        return
    revisar(r, "confirmar la edición")
    estado = "borrador" if a.borrador else release["status"]
    print(f"Listo: versionCode {codigo} en {a.canal} ({estado}). "
          "Play lo revisa antes de publicarlo; mira el estado en Play Console > Resumen de publicación.")


if __name__ == "__main__":
    main()
