#!/usr/bin/env python3
"""Llena la ficha de App Store de Black Ticket por API (textos, URLs, categorías, edad y datos de revisión).

NO crea la app (la API no puede: la crea Adam en App Store Connect) ni sube capturas ni declara las etiquetas de
privacidad (eso es a mano; ver FICHA-ES-MX.md). Por omisión es un ENSAYO: solo lee y dice qué cambiaría.
Con --aplicar escribe. Corre en la PC de Adam (usa la llave del equipo y los archivos de C:\\dev\\secrets); no corre en CI.

    python apps/mobile-native/store/scripts/asc_ficha.py --version 1.0.0            # ensayo
    python apps/mobile-native/store/scripts/asc_ficha.py --version 1.0.0 --aplicar  # escribe

Lee:
  store/ficha-es-MX.json                           textos (públicos)
  store/produccion.env                             WEB_BASE_URL → URLs de privacidad, soporte y marketing
  C:\\dev\\secrets\\boletera-store\\cuenta-revision.txt   correo= y contrasena=   (cuenta demo; nunca al repo)
  C:\\dev\\secrets\\boletera-store\\contacto-revision.txt nombre= apellido= telefono= correo=  (contacto de Adam)
  llave: C:\\dev\\secrets\\arta-ios (AuthKey_*.p8 + issuer-id.txt), o --llaves <carpeta>

SIN PROBAR contra una app real (la app aún no existe en App Store Connect): cada paso se atrapa y se reporta; si Apple
cambia un campo, el script lo dice y sigue con el resto.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from asc_signing import Asc, AscError, make_jwt  # noqa: E402

STORE = Path(__file__).resolve().parent.parent
SECRETOS = Path(r"C:\dev\secrets\boletera-store")
EDITABLE = {"PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"}
EDAD = {  # cuestionario de edad: todo «no» (resultado 4+)
    "alcoholTobaccoOrDrugUseOrReferences": "NONE",
    "contests": "NONE",
    "gambling": False,
    "gamblingSimulated": "NONE",
    "horrorOrFearThemes": "NONE",
    "matureOrSuggestiveThemes": "NONE",
    "medicalOrTreatmentInformation": "NONE",
    "profanityOrCrudeHumor": "NONE",
    "sexualContentGraphicAndNudity": "NONE",
    "sexualContentOrNudity": "NONE",
    "unrestrictedWebAccess": False,
    "violenceCartoonOrFantasy": "NONE",
    "violenceRealistic": "NONE",
    "violenceRealisticProlongedGraphicOrSadistic": "NONE",
}


def leer_kv(ruta: Path) -> dict[str, str]:
    kv: dict[str, str] = {}
    if ruta.is_file():
        for linea in ruta.read_text(encoding="utf-8").splitlines():
            if "=" in linea and not linea.lstrip().startswith("#"):
                k, v = linea.split("=", 1)
                kv[k.strip()] = v.strip()
    return kv


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--version", required=True, help="versión de App Store, p. ej. 1.0.0")
    p.add_argument("--aplicar", action="store_true", help="escribir en App Store Connect (sin esto es un ensayo)")
    p.add_argument("--llaves", default=r"C:\dev\secrets\arta-ios")
    a = p.parse_args()

    ficha = json.loads((STORE / "ficha-es-MX.json").read_text(encoding="utf-8"))
    prod = leer_kv(STORE / "produccion.env")
    web = prod.get("WEB_BASE_URL", "").rstrip("/")
    t = ficha["es-MX"]
    url_priv = t.get("urlPrivacidad") or f"{web}/privacidad"
    url_soporte = t.get("urlSoporte") or f"{web}/ayuda"
    url_mkt = t.get("urlMarketing") or f"{web}/"
    cuenta = leer_kv(SECRETOS / "cuenta-revision.txt")
    contacto = leer_kv(SECRETOS / "contacto-revision.txt")

    p8 = glob.glob(os.path.join(a.llaves, "AuthKey_*.p8"))[0]
    key_id = os.path.basename(p8)[len("AuthKey_"):-3]
    issuer = Path(a.llaves, "issuer-id.txt").read_text().strip()
    asc = Asc(make_jwt(p8, key_id, issuer))
    modo = "APLICAR" if a.aplicar else "ENSAYO"

    def hacer(que: str, metodo: str, ruta: str, cuerpo: dict | None = None) -> dict | None:
        print(f"  [{modo}] {que}")
        if not a.aplicar:
            return None
        try:
            return asc.call(metodo, ruta, cuerpo)
        except AscError as exc:
            print(f"    AVISO no se pudo: {str(exc)[:300]}")
            return None

    apps = asc.call("GET", "/apps", query={"filter[bundleId]": ficha["app"]["bundleId"]})["data"]
    if not apps:
        sys.exit("La app mx.boletera.mobile NO existe en App Store Connect: Adam la crea en Apps > + > Nueva app "
                 "(iOS, nombre «Black Ticket», idioma Español (México), bundle mx.boletera.mobile, SKU boletera-mobile).")
    app_id = apps[0]["id"]
    print(f"App {apps[0]['attributes']['name']} ({app_id})")

    # --- versión editable
    vers = asc.call("GET", f"/apps/{app_id}/appStoreVersions", query={"filter[platform]": "IOS", "limit": "20"})["data"]
    ver = next((v for v in vers if v["attributes"]["versionString"] == a.version), None) or next(
        (v for v in vers if v["attributes"].get("appStoreState") in EDITABLE), None)
    if ver is None:
        r = hacer(f"crear la versión {a.version}", "POST", "/appStoreVersions", {"data": {
            "type": "appStoreVersions", "attributes": {"platform": "IOS", "versionString": a.version},
            "relationships": {"app": {"data": {"type": "apps", "id": app_id}}}}})
        ver = r["data"] if r else None
    if ver is None:
        print("  (ensayo: sin versión editable aún)")
        ver_id = None
    else:
        ver_id = ver["id"]
        hacer(f"copyright «{ficha['app']['copyright']}» y versión {a.version}", "PATCH", f"/appStoreVersions/{ver_id}", {"data": {
            "type": "appStoreVersions", "id": ver_id,
            "attributes": {"copyright": ficha["app"]["copyright"], "versionString": a.version}}})

    # --- textos de la versión (es-MX)
    if ver_id:
        locs = asc.call("GET", f"/appStoreVersions/{ver_id}/appStoreVersionLocalizations")["data"]
        attrs = {"description": t["descripcion"], "keywords": t["palabrasClave"], "promotionalText": t["textoPromocional"],
                 "supportUrl": url_soporte, "marketingUrl": url_mkt}
        loc = next((l for l in locs if l["attributes"].get("locale") == "es-MX"), None)
        if loc:
            hacer("textos de la versión es-MX", "PATCH", f"/appStoreVersionLocalizations/{loc['id']}", {"data": {
                "type": "appStoreVersionLocalizations", "id": loc["id"], "attributes": attrs}})
        else:
            hacer("crear textos de la versión es-MX", "POST", "/appStoreVersionLocalizations", {"data": {
                "type": "appStoreVersionLocalizations", "attributes": {"locale": "es-MX", **attrs},
                "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": ver_id}}}}})

    # --- info de la app: categorías, nombre, subtítulo, privacidad, edad
    infos = asc.call("GET", f"/apps/{app_id}/appInfos")["data"]
    info = next((i for i in infos if i["attributes"].get("appStoreState") in EDITABLE), infos[0] if infos else None)
    if info:
        info_id = info["id"]
        hacer(f"categorías {ficha['app']['categoriaPrincipal']} / {ficha['app']['categoriaSecundaria']}", "PATCH", f"/appInfos/{info_id}", {"data": {
            "type": "appInfos", "id": info_id, "relationships": {
                "primaryCategory": {"data": {"type": "appCategories", "id": ficha["app"]["categoriaPrincipal"]}},
                "secondaryCategory": {"data": {"type": "appCategories", "id": ficha["app"]["categoriaSecundaria"]}}}}})
        ils = asc.call("GET", f"/appInfos/{info_id}/appInfoLocalizations")["data"]
        il = next((l for l in ils if l["attributes"].get("locale") == "es-MX"), None)
        ia = {"name": ficha["app"]["nombre"], "subtitle": ficha["app"]["subtitulo"], "privacyPolicyUrl": url_priv}
        if il:
            hacer(f"nombre, subtítulo y URL de privacidad ({url_priv})", "PATCH", f"/appInfoLocalizations/{il['id']}", {"data": {
                "type": "appInfoLocalizations", "id": il["id"], "attributes": ia}})
        else:
            hacer(f"crear nombre, subtítulo y URL de privacidad ({url_priv})", "POST", "/appInfoLocalizations", {"data": {
                "type": "appInfoLocalizations", "attributes": {"locale": "es-MX", **ia},
                "relationships": {"appInfo": {"data": {"type": "appInfos", "id": info_id}}}}})
        try:
            edad = asc.call("GET", f"/appInfos/{info_id}/ageRatingDeclaration")["data"]
            hacer("clasificación de edad (todo «no», resultado 4+)", "PATCH", f"/ageRatingDeclarations/{edad['id']}", {"data": {
                "type": "ageRatingDeclarations", "id": edad["id"], "attributes": EDAD}})
        except AscError as exc:
            print(f"  AVISO no pude leer la clasificación de edad: {str(exc)[:200]}")

    # --- datos de revisión
    if ver_id:
        faltan = [k for k in ("nombre", "apellido", "telefono", "correo") if not contacto.get(k)]
        if faltan:
            print(f"  OMITIDO datos de revisión: falta contacto-revision.txt ({', '.join(faltan)}).")
        elif not (cuenta.get("correo") and cuenta.get("contrasena")):
            print("  OMITIDO datos de revisión: falta cuenta-revision.txt (correo= y contrasena=).")
        else:
            attrs = {"contactFirstName": contacto["nombre"], "contactLastName": contacto["apellido"],
                     "contactPhone": contacto["telefono"], "contactEmail": contacto["correo"],
                     "demoAccountRequired": True, "demoAccountName": cuenta["correo"],
                     "demoAccountPassword": cuenta["contrasena"], "notes": ficha["notasRevision"]}
            try:
                det = asc.call("GET", f"/appStoreVersions/{ver_id}/appStoreReviewDetail")["data"]
            except AscError:
                det = None
            if det:
                hacer("datos de revisión (contacto, cuenta demo y notas)", "PATCH", f"/appStoreReviewDetails/{det['id']}", {"data": {
                    "type": "appStoreReviewDetails", "id": det["id"], "attributes": attrs}})
            else:
                hacer("crear datos de revisión (contacto, cuenta demo y notas)", "POST", "/appStoreReviewDetails", {"data": {
                    "type": "appStoreReviewDetails", "attributes": attrs,
                    "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": ver_id}}}}})

    print("Falta a mano: etiquetas de privacidad (App Privacy), capturas y precio/disponibilidad (gratis, México y los países que Adam quiera).")


if __name__ == "__main__":
    try:
        main()
    except AscError as exc:
        sys.exit(str(exc))
