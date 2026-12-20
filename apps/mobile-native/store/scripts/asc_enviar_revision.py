#!/usr/bin/env python3
"""Manda una versión de iOS a revisión de la App Store solo con la llave de API.

Sin entrar a App Store Connect: espera a que Apple procese el build, crea (o reusa)
la versión de App Store, le liga el build, pone las novedades en todos los idiomas
y la envía a revisión. Lo usan los flujos «iOS · TestFlight» (con revision=true) e
«iOS · enviar a revisión». Guía: apps/mobile-native/store/PUBLICAR-DESDE-GITHUB.md.

Antes de enviar revisa que la ficha esté completa (verificar_ficha): sin descripción,
URL de privacidad, clasificación de edad, cuenta de revisión o capturas, Apple contesta con
un 409 poco claro. Con SOLO_VERIFICAR=1 solo hace esa revisión y no envía nada.

Variables:
  ASC_KEY_PATH, ASC_KEY_ID, ASC_ISSUER_ID   llave .p8 de App Store Connect (rol Admin o App Manager)
  BUNDLE_ID        por omisión mx.boletera.mobile
  APP_VERSION      p. ej. 1.0.6 (versión de la tienda)
  BUILD_NUMBER     p. ej. 18
  WHATS_NEW        novedades (obligatorias en una actualización; vacías en la primera versión)
  WAIT_MINUTES     cuánto esperar el procesado del build (por omisión 60)
"""
from __future__ import annotations

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from asc_signing import Asc, AscError, make_jwt  # noqa: E402

EDITABLE = {
    "PREPARE_FOR_SUBMISSION",
    "DEVELOPER_REJECTED",
    "REJECTED",
    "METADATA_REJECTED",
    "INVALID_BINARY",
}


def env(name: str, default: str | None = None) -> str:
    value = os.environ.get(name, default)
    if not value:
        sys.exit(f"Falta la variable {name}")
    return value


class Cliente:
    """Renueva el JWT (dura ~18 min) en cada llamada larga."""

    def __init__(self) -> None:
        self.key = (env("ASC_KEY_PATH"), env("ASC_KEY_ID"), env("ASC_ISSUER_ID"))
        self.asc = Asc(make_jwt(*self.key))
        self.desde = time.time()

    def call(self, *a, **k) -> dict:
        if time.time() - self.desde > 900:
            self.asc = Asc(make_jwt(*self.key))
            self.desde = time.time()
        return self.asc.call(*a, **k)


def verificar_ficha(c: "Cliente", app_id: str, ver_id: str) -> list[str]:
    """Lista lo que le falta a la ficha para poder enviarla (vacío = completa)."""
    faltan: list[str] = []
    locs = c.call("GET", f"/appStoreVersions/{ver_id}/appStoreVersionLocalizations")["data"]
    if not locs:
        faltan.append("la versión no tiene ningún idioma (crea es-MX)")
    for loc in locs:
        a, idioma = loc["attributes"], loc["attributes"].get("locale")
        for campo, nombre in (("description", "descripción"), ("keywords", "palabras clave"), ("supportUrl", "URL de soporte")):
            if not (a.get(campo) or "").strip():
                faltan.append(f"[{idioma}] falta {nombre}")
        try:
            sets = c.call("GET", f"/appStoreVersionLocalizations/{loc['id']}/appScreenshotSets")["data"]
        except AscError:
            sets = []
        con_capturas = 0
        for st in sets:
            n = c.call("GET", f"/appScreenshotSets/{st['id']}/appScreenshots")["data"]
            con_capturas += 1 if n else 0
        if not con_capturas:
            faltan.append(f"[{idioma}] no hay capturas de pantalla (iPhone 6.9\" y, si el binario es universal, iPad 13\")")
    infos = c.call("GET", f"/apps/{app_id}/appInfos")["data"]
    for info in infos:
        ils = c.call("GET", f"/appInfos/{info['id']}/appInfoLocalizations")["data"]
        for il in ils:
            a = il["attributes"]
            if not (a.get("privacyPolicyUrl") or "").strip():
                faltan.append(f"[{a.get('locale')}] falta la URL de privacidad")
            if not (a.get("subtitle") or "").strip():
                faltan.append(f"[{a.get('locale')}] falta el subtítulo (recomendado)")
        try:
            edad = c.call("GET", f"/appInfos/{info['id']}/ageRatingDeclaration")["data"]
            if edad["attributes"].get("alcoholTobaccoOrDrugUseOrReferences") is None:
                faltan.append("falta la clasificación de edad (cuestionario)")
        except AscError:
            faltan.append("falta la clasificación de edad (cuestionario)")
        try:
            cat = c.call("GET", f"/appInfos/{info['id']}/primaryCategory")["data"]
            if not cat:
                faltan.append("falta la categoría principal")
        except AscError:
            faltan.append("falta la categoría principal")
    try:
        rev = c.call("GET", f"/appStoreVersions/{ver_id}/appStoreReviewDetail")["data"]
    except AscError:
        rev = None
    if not rev:
        faltan.append("faltan los datos de revisión (contacto y cuenta de prueba)")
    else:
        a = rev["attributes"]
        for campo, nombre in (("contactEmail", "correo de contacto"), ("contactPhone", "teléfono de contacto")):
            if not (a.get(campo) or "").strip():
                faltan.append(f"datos de revisión: falta {nombre}")
        if a.get("demoAccountRequired") and not ((a.get("demoAccountName") or "").strip() and (a.get("demoAccountPassword") or "").strip()):
            faltan.append("datos de revisión: falta usuario o contraseña de la cuenta de prueba")
        if not (a.get("notes") or "").strip():
            faltan.append("datos de revisión: faltan las notas para el revisor")
    return faltan


def main() -> None:
    c = Cliente()
    bundle = env("BUNDLE_ID", "mx.boletera.mobile")
    version = env("APP_VERSION")
    build_no = env("BUILD_NUMBER")
    whats_new = os.environ.get("WHATS_NEW", "").strip()  # la primera versión de una app no admite novedades
    espera = int(os.environ.get("WAIT_MINUTES", "60"))

    apps = c.call("GET", "/apps", query={"filter[bundleId]": bundle})["data"]
    if not apps:
        sys.exit(f"No hay app con bundle {bundle} en App Store Connect")
    app_id = apps[0]["id"]

    # 1. Build procesado
    build = None
    limite = time.time() + espera * 60
    while time.time() < limite:
        datos = c.call(
            "GET",
            "/builds",
            query={
                "filter[app]": app_id,
                "filter[version]": build_no,
                "filter[preReleaseVersion.version]": version,
                "limit": "1",
            },
        )["data"]
        if datos:
            estado = datos[0]["attributes"].get("processingState")
            print(f"Build {version} ({build_no}): {estado}", flush=True)
            if estado == "VALID":
                build = datos[0]
                break
            if estado in {"FAILED", "INVALID"}:
                sys.exit(f"Apple rechazó el build: {estado}")
        else:
            print(f"Build {version} ({build_no}) todavía no aparece; espero…", flush=True)
        time.sleep(60)
    if not build:
        sys.exit(f"El build no quedó listo en {espera} min")

    if build["attributes"].get("usesNonExemptEncryption") is None:
        # Cumplimiento de exportación: la app solo usa HTTPS del sistema.
        c.call("PATCH", f"/builds/{build['id']}", body={
            "data": {"type": "builds", "id": build["id"], "attributes": {"usesNonExemptEncryption": False}}})
        print("Cumplimiento de exportación: sin cifrado propio")

    # 2. Versión de App Store (crea, reusa o renombra la editable)
    versiones = c.call(
        "GET", f"/apps/{app_id}/appStoreVersions",
        query={"filter[platform]": "IOS", "limit": "20"},
    )["data"]
    ver = next((v for v in versiones if v["attributes"]["versionString"] == version), None)
    if ver and ver["attributes"].get("appStoreState") not in EDITABLE:
        estado = ver["attributes"].get("appStoreState")
        if estado in {"WAITING_FOR_REVIEW", "IN_REVIEW"}:
            print(f"La versión {version} ya está en revisión ({estado}).")
            return
        sys.exit(f"La versión {version} ya existe en estado {estado}; usa un número nuevo")
    if not ver:
        editable = next((v for v in versiones if v["attributes"].get("appStoreState") in EDITABLE), None)
        if editable:
            ver = c.call("PATCH", f"/appStoreVersions/{editable['id']}", body={
                "data": {"type": "appStoreVersions", "id": editable["id"],
                         "attributes": {"versionString": version}}})["data"]
            print(f"Reuso la versión editable y la renombro a {version}")
        else:
            ver = c.call("POST", "/appStoreVersions", body={
                "data": {"type": "appStoreVersions",
                         "attributes": {"platform": "IOS", "versionString": version},
                         "relationships": {"app": {"data": {"type": "apps", "id": app_id}}}}})["data"]
            print(f"Versión {version} creada")
    ver_id = ver["id"]

    # 3. Build y novedades
    c.call("PATCH", f"/appStoreVersions/{ver_id}/relationships/build",
           body={"data": {"type": "builds", "id": build["id"]}})
    print(f"Build {build_no} ligado a {version}")
    locs = c.call("GET", f"/appStoreVersions/{ver_id}/appStoreVersionLocalizations")["data"]
    for loc in (locs if whats_new else []):
        try:
            c.call("PATCH", f"/appStoreVersionLocalizations/{loc['id']}", body={
                "data": {"type": "appStoreVersionLocalizations", "id": loc["id"],
                         "attributes": {"whatsNew": whats_new}}})
            print(f"Novedades en {loc['attributes'].get('locale')}")
        except AscError as exc:
            # La primera versión de una app nueva no admite «Novedades»: no es un error.
            print(f"Novedades no aceptadas en {loc['attributes'].get('locale')} (¿primera versión?): {str(exc)[:160]}")

    # 3b. La ficha debe estar completa antes de enviar
    faltan = verificar_ficha(c, app_id, ver_id)
    if faltan:
        print("La ficha de App Store Connect está incompleta:")
        for f in faltan:
            print(f"  - {f}")
        if os.environ.get("FORZAR_ENVIO") != "1":
            sys.exit("No se envía a revisión. Completa la ficha (apps/mobile-native/store/FICHA-ES-MX.md) y vuelve a correr el flujo.")
    else:
        print("Ficha completa: descripción, URLs, capturas, edad, categoría y datos de revisión.")
    if os.environ.get("SOLO_VERIFICAR") == "1":
        print("SOLO_VERIFICAR=1: no se envía nada.")
        return

    # 4. Envío a revisión (reusa un envío abierto si lo hay)
    abiertos = c.call("GET", "/reviewSubmissions", query={
        "filter[app]": app_id, "filter[platform]": "IOS",
        "filter[state]": "READY_FOR_REVIEW,UNRESOLVED_ISSUES"})["data"]
    if abiertos:
        envio = abiertos[0]
    else:
        envio = c.call("POST", "/reviewSubmissions", body={
            "data": {"type": "reviewSubmissions", "attributes": {"platform": "IOS"},
                     "relationships": {"app": {"data": {"type": "apps", "id": app_id}}}}})["data"]
    try:
        c.call("POST", "/reviewSubmissionItems", body={
            "data": {"type": "reviewSubmissionItems", "relationships": {
                "reviewSubmission": {"data": {"type": "reviewSubmissions", "id": envio["id"]}},
                "appStoreVersion": {"data": {"type": "appStoreVersions", "id": ver_id}}}}})
    except AscError as exc:
        if exc.code != 409:
            raise
        print("La versión ya estaba en el envío")
    c.call("PATCH", f"/reviewSubmissions/{envio['id']}", body={
        "data": {"type": "reviewSubmissions", "id": envio["id"], "attributes": {"submitted": True}}})
    estado = c.call("GET", f"/appStoreVersions/{ver_id}")["data"]["attributes"].get("appStoreState")
    print(f"Listo: {version} ({build_no}) enviada a revisión. Estado: {estado}. "
          "Se publica sola cuando Apple la apruebe.")


if __name__ == "__main__":
    try:
        main()
    except AscError as exc:
        sys.exit(str(exc))
