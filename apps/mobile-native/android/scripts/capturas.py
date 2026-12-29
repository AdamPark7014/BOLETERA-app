#!/usr/bin/env python3
"""Recorrido de capturas REALES de la app de Android (emulador de 1080x2400, tema Noche, API real del runner).

Uso:  python3 capturas.py <perfil>        con perfil = comprador | compra | admin | gerente | finanzas | promotor | taquilla | puerta

Lo lanza `capturas-android.sh` dentro del emulador de `.github/workflows/android-capturas.yml`. No cambia la app: la
maneja por fuera (adb + uiautomator) igual que lo haría una persona. Las contraseñas de las cuentas de prueba se
inventan en el runner (BT_CLAVE, enmascarada) y nunca se imprimen.

Cada captura se guarda solo si apareció un elemento propio de su pantalla (ver `capturas_lib.Pantalla.captura`).
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from capturas_impresion import impresoras, imprimir_desde_el_exito  # noqa: E402
from capturas_lib import PAQUETE, Paso, Pantalla, TelefonoMuerto, adb, ahora, log, nz, sh  # noqa: E402

CLAVE = os.environ.get("BT_CLAVE", "")
DOMINIO = os.environ.get("CI_SEED_DOMINIO", "ci.example.com")
API = "http://127.0.0.1:4001/api/v1"
# 0.90: «boletos» y «ventas» de la tarjeta de Hoy asoman justo encima de la barra (0.88).
BARRA = {"ymin": 0.90}

CUENTAS = {
    "comprador": "comprador",
    "admin": "admin",
    "gerente": "gerente",
    "finanzas": "finanzas",
    "promotor": "promotor",
    "taquilla": "taquilla",
    "puerta": "scanner",
}

# Lo primero que se ve ya dentro de cada app (sirve para saber que el inicio de sesión funcionó).
HOME = {
    # Si hay un boleto de un evento en menos de 48 h, la app abre en «Boletos» y no en «Inicio».
    "comprador": ["¿Qué te gusta ver?", "Buscar eventos", "Todas las ciudades", "Próximos eventos", "Más para ti", "Esta semana", "Mostrar QR", "Aún no tienes boletos", "Todavía no hay boletos aquí", "Reventa de boletos"],
    "admin": ["Ventas de hoy", "Nada espera tu decisión", "esperan tu decisión", "espera tu decisión"],
    "gerente": ["Función de hoy", "Ventas de hoy", "Nada espera tu decisión", "esperan tu decisión", "espera tu decisión"],
    "finanzas": ["Ventas de hoy", "Nada espera tu decisión", "esperan tu decisión", "espera tu decisión"],
    "promotor": ["Ingreso de boletos", "Cobrado por órdenes", "Ventas por día", "Aún no tienes eventos", "Hola, Promotora", "Promotor · "],
    "taquilla": ["Fondo de caja", "Abrir turno", "Abrir con $", "Retomaste", "Conectando con el servidor"],
    "puerta": ["¿Qué función escaneas?", "Apunta al QR del boleto", "Cargando funciones", "No hay funciones"],
}


# ---------------------------------------------------------------------------------------------------------------------
# Entrada
# ---------------------------------------------------------------------------------------------------------------------
def entrar(p: Pantalla, perfil: str, entrada_capturas: bool = False, modo: str = "Administración") -> None:
    correo = f"{CUENTAS[perfil]}@{DOMINIO}"
    p.lanzar(limpiar=True)
    n = p.esperar(["Entrar con contraseña", "Tu lugar te espera", "Correo"], t=60)
    if n is None:
        p.asegurar_app()  # a veces, recién borrados sus datos, la app no llega al frente y se queda el escritorio del teléfono
        n = p.esperar(["Entrar con contraseña", "Tu lugar te espera", "Correo"], t=60)
    if n is None:
        p.omitir("auth-entrada", "no apareció la pantalla de entrada", p.pantallazo())
        raise RuntimeError("la app no llegó a la pantalla de entrada")
    if entrada_capturas:
        p.captura("auth-entrada-codigo", ["Tu lugar te espera", "Continuar"], t=5)
    p.tocar("Entrar con contraseña", t=15)
    p.esperar(["Mejor entro con un código", "Contraseña"], t=15)
    if entrada_capturas:
        p.captura("auth-entrada-clave", ["Mejor entro con un código"], t=5)

    for intento in range(3):
        p.volcar()
        campos = p.campos()
        if campos:
            p.escribir(campos[0], correo)
        else:
            p.tocar("Correo", t=5)
            p.escribir(None, correo)
        if os.environ.get("PANTALLA") == "telefono-h":
            # Acostado el teclado tapa la contraseña: el toque caía en la barra del teclado y abría el selector de fotos.
            p.ocultar_teclado()
        p.volcar()
        campos = p.campos()
        if len(campos) >= 2:
            p.escribir(campos[1], CLAVE, secreto=True)
        else:
            p.tecla(61)  # TAB: pasa a la contraseña
            p.escribir(None, CLAVE, secreto=True)
        if os.environ.get("PANTALLA") == "telefono-h":
            p.ocultar_teclado()
        p.volcar()
        boton = p.buscar("Entrar", exacto=True, clic=True)
        if boton:
            p.tocar_nodo(boton[0])
        else:
            p.tecla(66)
        if p.esperar(HOME[perfil] + ["Elige tu perfil"], t=120):
            p.volcar()
            if p.hay("Elige tu perfil"):
                # Administra y además vende o escanea: primero escoge con qué perfil entra.
                p.captura("elegir-perfil", ["Elige tu perfil"], t=5, extra_espera=1)
                p.tocar(modo, t=10)
                p.esperar(HOME["taquilla" if modo == "Taquilla" else perfil], t=60)
            log(f"sesión iniciada como {correo}")
            if perfil == "comprador":
                primera_vez(p, entrada_capturas)
            return
        p.volcar()
        if p.hay("incorrectos"):
            log("el API dijo «Correo o contraseña incorrectos»: se reintenta tecleando más despacio")
        else:
            log("la entrada no avanzó: se reintenta")
        p.ocultar_teclado()
    p.omitir("auth-entrada", "no se pudo entrar con la cuenta de prueba", p.pantallazo())
    raise RuntimeError("no se pudo iniciar sesión")


def primera_vez(p: Pantalla, elegir: bool) -> None:
    """«¿Qué te gusta ver?» sale una sola vez, en Inicio, cuando ya hay cartelera. Con `elegir` se escogen gustos y se captura."""
    if not p.esperar(["¿Qué te gusta ver?"], t=8):
        # Con un boleto en menos de 48 h la app abre en Boletos: la pregunta espera a que se entre a Inicio.
        pestana(p, "Inicio")
        if not p.esperar(["¿Qué te gusta ver?"], t=25):
            p.omitir("primera-vez", "no salió «¿Qué te gusta ver?» (hacen falta 3 gustos con foto en la cartelera)", p.pantallazo())
            return
    if not elegir:
        p.tocar("Ahora no", t=10)
        time.sleep(1)
        return
    p.captura("primera-vez", ["¿Qué te gusta ver?"], t=10, extra_espera=3)
    puestos = 0
    for gusto in ["Música", "Teatro", "Festivales", "Comedia", "Stand up", "Deportes", "Familiar"]:
        p.volcar()
        if puestos < 3 and p.tocar_si_hay(gusto, exacto=True, campo="ambos"):
            puestos += 1
    p.captura("primera-vez-elegidos", ["Ver mis eventos"], t=8)
    p.tocar(["Ver mis eventos", "Ver eventos"], t=10)
    time.sleep(1)


def capturar_boleto(p, prefijo):
    """El boleto v4: arriba (QR con su anillo), abajo (acciones y datos) y la hoja «Más»."""
    p.captura(f"{prefijo}-qr", ["Código de acceso del boleto", "Cambia en", "Boleto 1 de", "Tu boleto"], t=30, extra_espera=1)
    p.bajar(0.6)
    p.volcar()
    if p.hay(["Transferir", "Revender"]):
        p.captura(f"{prefijo}-abajo", ["Transferir", "Revender", "Código del boleto", "Código de orden"], t=8)
        if p.tocar("Más opciones del boleto", t=6, campo="desc"):
            p.captura(f"{prefijo}-mas", ["Más opciones", "Descargar PDF", "Reenviar a mi correo", "Cómo llegar"], t=10)
            p.atras()
    else:
        p.omitir(f"{prefijo}-abajo", "no vi Transferir ni Revender (el boleto no es el v4 vertical)", p.pantallazo())
    p.al_inicio()


def volver_al_inicio(p: Pantalla, perfil: str, pasos: int = 10) -> None:
    """Después de un error: BACK hasta ver algo propio del inicio; si la app se cerró, la vuelve a abrir."""
    for _ in range(pasos):
        p.asegurar_app()
        p.volcar()
        if p.buscar(HOME[perfil]):
            return
        # «¿Salir sin crear el evento?»: otro BACK cierra el aviso y se quedaba dando vueltas ahí el resto del recorrido.
        if p.tocar_si_hay("Descartar y salir", exacto=True):
            time.sleep(1)
            continue
        p.atras()


def api(metodo: str, ruta: str, cuerpo=None, token: str | None = None):
    datos = None if cuerpo is None else json.dumps(cuerpo).encode()
    req = urllib.request.Request(API + ruta, data=datos, method=metodo)
    req.add_header("content-type", "application/json")
    if token:
        req.add_header("authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            cruda = r.read().decode()
            return r.status, (json.loads(cruda) if cruda else None)
    except urllib.error.HTTPError as e:
        return e.code, None
    except Exception as e:  # noqa: BLE001
        log("api:", metodo, ruta, "->", repr(e)[:120])
        return 0, None


def avatar(p: Pantalla):
    """El avatar del perfil (arriba a la derecha) es un botón sin texto ni descripción."""
    p.volcar()
    # Acostado (teléfono horizontal) la franja de arriba ocupa más del alto: el avatar queda cerca del 15 %.
    tope = 0.24 if p.W > p.H else 0.14
    c = [
        n
        for n in p.visibles()
        if n.clickable and (not n.text or re.fullmatch(r"[A-ZÁÉÍÓÚÑ]{1,3}", n.text)) and not n.desc and n.cy < tope * p.H and n.cx > 0.74 * p.W and 90 < n.w < 260
    ]
    return max(c, key=lambda n: n.cx) if c else None


def sonda_3d(p: Pantalla, nombre: str) -> None:
    """Diagnóstico del WebView del 3D. Si el pantallazo del emulador sale negro pero el WebView sí dibuja, guarda ese dibujo."""
    info = p.sonda_webview(nombre)
    neg_wv = info.get("webview_negro")
    ruta = os.path.join(p.depurar, f"{p.perfil}-{nombre}-webview.png")
    if neg_wv is not None and neg_wv < 0.9 and os.path.exists(ruta):
        with open(ruta, "rb") as f:
            p.guardar(f"{nombre}-webview", f.read())


def cuadro_3d(p: Pantalla, t: float = 120, region=(0.0, 0.25, 1.0, 0.65)) -> bytes:
    """Espera el primer cuadro REAL del visor 3D: repite el pantallazo hasta que el lienzo deje de ser negro (o se acabe el plazo).

    En el emulador (SwiftShader) el WebView tarda decenas de segundos en presentar su primer cuadro aunque el visor ya avisó «listo»;
    capturar antes da un rectángulo negro que no es del producto. Quien llama debe haber esperado antes un marcador que solo existe con
    el visor LISTO (los controles de la app: «Reiniciar», «Desde tu asiento», «Explorar en 3D»): la tarjeta de carga y el plano de
    relleno no cuentan como cuadro del 3D. Devuelve el último pantallazo (negro o no) para que quien llama decida.
    """
    fin = time.time() + t
    png = p.pantallazo()
    while time.time() < fin:
        negro = p.negro(png, region)
        if negro is None or negro < 0.9:
            time.sleep(2.5)
            return p.pantallazo()
        time.sleep(3)
        png = p.pantallazo()
    return png


def cayo_a_plano(p: Pantalla) -> str | None:
    """Si la app dejó el plano y lo dijo con su frase (el 3D tardó, no abrió o el teléfono lo cerró), devuelve esa frase."""
    p.volcar()
    n = p.buscar(["El 3D tardó demasiado", "No pudimos abrir el 3D", "Este teléfono no abre el 3D", "El teléfono cerró el 3D", "Este aparato no abre el 3D", "El aparato cerró el 3D"], campo="ambos")
    return n[0].etiqueta if n else None


def salir_de_pagina_completa(p: Pantalla) -> None:
    """Cobrar y Elegir lugar exacto son páginas completas que tapan la barra de pestañas: si quedó una abierta, se vuelve a Vender."""
    for _ in range(3):
        p.volcar()
        if not p.buscar(["Volver a la venta"], campo="desc"):
            return
        p.tocar_si_hay("Volver a la venta", campo="desc")
        time.sleep(1.2)


def vender_con_terminal(p: Pantalla, metodo: str, nombre: str) -> None:
    """Una venta con tarjeta o mixta hasta «COBRADO», en dos pasos: «Confirmar total» (todavía sin terminal) y «Ya cobré».

    Si algo no aparece es falla, no se salta en silencio."""
    p.esperar_que_no("Conectando con la caja", t=30)
    p.volcar()
    zona = p.buscar(["Quedan", "Disponible"], ymin=0.25, ymax=0.8)
    if not zona:
        raise RuntimeError(f"no vi ninguna zona vendible para la venta con {metodo}")
    p.tocar_nodo(zona[0])
    if not p.tocar("Cobrar", t=10, exacto=True, ymin=0.78):
        raise RuntimeError("no vi el botón «Cobrar» de la barra de Vender")
    if not p.tocar(metodo, t=15, exacto=True, ymax=0.7):
        raise RuntimeError(f"no vi «{metodo}» en Cobrar")
    if metodo == "Mixto":
        if not p.tocar(["$100", "$200"], t=15, exacto=True, ymin=0.5):
            raise RuntimeError("no vi los billetes del pago mixto")
        p.captura("cobro-mixto-con-efectivo", ["Tarjeta (el resto)"], t=15, extra_espera=1.5)
    if not p.tocar(re.compile(r"^Confirmar total"), t=30, habilitado=True):
        raise RuntimeError(f"no vi «Confirmar total» con {metodo}")
    p.captura(f"cobro-{nombre}-lista", ["Ya cobré"], t=40, extra_espera=1)
    if not p.tocar("Ya cobré", t=10, exacto=True):
        raise RuntimeError(f"no vi «Ya cobré» con {metodo}")
    if p.esperar("COBRADO", t=60, exacto=True) is None:
        raise RuntimeError(f"la venta con {metodo} no terminó en «COBRADO»")
    p.captura(f"taquilla-exito-{nombre}", ["COBRADO"], t=10, extra_espera=1)
    p.tocar("Nueva venta", t=10)
    time.sleep(2)


def _cerrar_turno(p: Pantalla) -> list:
    """Los «Cerrar turno» a la vista, de arriba abajo: en la hoja de cierre el título va primero y el botón al final. El botón es un
    contenedor tocable con un texto hijo que NO sale como tocable en uiautomator, así que se toca el texto (cae dentro del botón)."""
    return sorted(p.buscar("Cerrar turno", exacto=True), key=lambda n: n.cy)


def _teclas_de_cierre(p: Pantalla) -> dict:
    """Las teclas del teclado de la hoja de cierre, por su texto. Se ubican debajo de «Contar por billetes y monedas» (en vertical) y no
    por una altura fija: con letra grande la hoja es más alta y la primera fila queda arriba de la mitad de la pantalla."""
    tope = 0.2 * p.H
    if p.H > p.W:
        boton = p.buscar("Contar por billetes y monedas")
        # Con el PIN a la vista el botón puede haberse desplazado fuera: entonces basta con dejar fuera la cabecera.
        tope = boton[0].cy if boton else 0.12 * p.H
    teclas = {}
    for n in p.visibles():
        t = n.text.strip()
        if len(t) == 1 and t in "0123456789." and n.cy > tope and t not in teclas:
            teclas[t] = n
    return teclas


def abrir_mas(p: Pantalla) -> None:
    """La pestaña «Módulos»: quién eres, tus módulos y «Tu cuenta y ajustes»."""
    if not pestana(p, "Módulos", ["Tu cuenta y ajustes", "Cambiar de perfil", "Recintos", "Marca y tienda", "Equipo", "Cajas", "Comisiones e IVA"], t=20):
        raise RuntimeError("no abrió «Módulos»")
    p.al_inicio()


def abrir_modulo(p: Pantalla, nombre: str) -> None:
    """Más → la tarjeta de un módulo («Recintos», «Equipo»…) o la fila de la cuenta."""
    abrir_mas(p)
    n = p.buscar_bajando(nombre, ymin=0.1, exacto=True)
    if n is None:
        raise RuntimeError(f"no vi «{nombre}» en Módulos")
    p.tocar_nodo(n)


def pestana(p: Pantalla, nombre: str, marcadores=None, t: float = 25) -> bool:
    # Teléfono vertical: la barra de abajo. Tableta y teléfono acostado: el riel flotante de la izquierda (diseños 94 y 95); ahí el título
    # de la cabecera también dice «Entregar» o «Corte»: el riel pone el nombre en la descripción (el título es solo texto), y su nodo
    # NO sale como «clickable» en uiautomator (Role.Tab con selectable), por eso no se filtra por `clic`.
    p.volcar()
    n = None
    if not p.buscar(nombre, **BARRA):
        rail = p.buscar(nombre, xmax=0.2, campo="desc")
        if rail:
            p.tocar_nodo(rail[0])
            n = rail[0]
    if n is None:
        n = p.tocar(nombre, t=15, **BARRA)
    if n is None:
        return False
    if marcadores:
        return p.esperar(marcadores, t=t) is not None
    return True


def elegir_tema(p: Pantalla, nombre: str) -> bool:
    """Perfil → Ajustes → la tarjeta «Clara», «Oscura» o «Automática». Sin elección el comprador sigue al teléfono (el emulador va en Noche)."""
    volver_al_inicio(p, "comprador")
    pestana(p, "Perfil", ["Mis boletos", "Mis compras", "Abonos de temporada"], t=20)
    p.volcar()
    # El Perfil v4 no trae engrane: la fila «Apariencia» (de «Mi cuenta», más abajo) lleva a Ajustes.
    n = p.buscar("Ajustes") or p.buscar("Apariencia", ymin=0.1)
    for _ in range(5):
        if n:
            break
        p.bajar(0.5)
        p.volcar()
        n = p.buscar("Ajustes") or p.buscar("Apariencia", ymin=0.1)
    if not n:
        return False
    p.tocar_nodo(n[0])
    time.sleep(1.5)
    ok = p.tocar(nombre, t=10, exacto=True) is not None
    time.sleep(2)
    p.atras()
    time.sleep(1)
    return ok


# ---------------------------------------------------------------------------------------------------------------------
# Comprador
# ---------------------------------------------------------------------------------------------------------------------
def ida_y_vuelta_a_la_ficha(p: Pantalla, prefijo: str = "") -> None:
    """De la portada de Inicio a su ficha y de regreso: la hora y la batería se leen sobre la foto al entrar y al volver."""
    p.volcar()
    # Con boleto y pantalla ancha no hay portada: la tarjeta «Destacado» abre la misma ficha.
    abierta = p.tocar_si_hay("Ver lugares", exacto=True, ymin=0.1, ymax=0.9)
    if not abierta and p.buscar_bajando(["Destacado", "DESTACADO"], max_pasos=4, ymin=0.1, ymax=0.75):
        p.volcar()
        abierta = tocar_titulo(p, "Función de hoy")
    if not abierta:
        p.omitir(prefijo + "inicio-ficha", "no vi «Ver lugares» en la portada", p.pantallazo())
        return
    p.captura(prefijo + "inicio-ficha", ["Elegir lugares", "Elige tu lugar", "Elegir boletos", "Añadir al calendario"], t=40, extra_espera=1.5)
    p.atras()
    p.captura(prefijo + "inicio-regreso-de-la-ficha", ["Todas las ciudades", "Abrir QR", "DESTACADO"], t=15, extra_espera=1)


def tocar_titulo(p: Pantalla, titulo: str) -> bool:
    """Toca la tarjeta de un evento por su nombre, nunca su corazón: acostado, el título puede quedar abajo y solo se ve «Guardar …»."""
    for _ in range(4):
        n = [x for x in p.buscar(titulo, ymin=0.12) if not (x.desc or "").lower().startswith(("guardar ", "quitar ", "opciones de "))]
        if n:
            p.tocar_nodo(n[0])
            return True
        p.bajar(0.25)
        p.volcar()
    return False


def abrir_evento_por_busqueda(p: Pantalla, consulta: str, titulo: str) -> None:
    """Abre la ficha de un evento desde Buscar (no todos salen en Inicio: «Concierto de Prueba» y «Clásico de prueba» no)."""
    pestana(p, "Buscar", ["Búsquedas populares", "rock este sábado"], t=15)
    campos = p.campos()
    if campos:
        p.escribir(campos[0], consulta)
        p.tecla(66)
    p.esperar([titulo], t=20, ymin=0.12)
    p.ocultar_teclado()
    p.volcar()
    # Con el teléfono acostado la tarjeta del resultado queda bajo el doblez: se baja hasta verla antes de tocarla.
    p.buscar_bajando([titulo], max_pasos=3, ymin=0.12)
    if not tocar_titulo(p, titulo):
        raise RuntimeError(f"no encontré «{titulo}» en la búsqueda")


def lugares_especiales(p: Pantalla, pre: str = "") -> None:
    """«Gala en el Foro», zona «Mezanine» (solo semilla de CI: lugares libres salteados y tres accesibles).

    Captura la hoja de la zona con «Necesito un lugar accesible», la lista de lugares accesibles libres y «Mejor lugar · 2 juntos», que
    no encuentra dos lugares juntos y avisa «No hay lugares juntos» antes de pagar (`together:false`). Al final se pide otra zona: los
    lugares apartados se sueltan."""
    volver_al_inicio(p, "comprador")
    abrir_evento_por_busqueda(p, "gala", "Gala en el Foro")
    p.esperar(["Elegir lugares", "Elige tu lugar", "Ver mapa y elegir"], t=40)
    if not p.tocar(["Elegir lugares", "Ver mapa y elegir", "Elegir boletos"], t=15):
        raise RuntimeError("no encontré cómo abrir el mapa")
    p.volcar()
    p.tocar_si_hay("Plano", exacto=True, ymax=0.6)
    time.sleep(1.5)
    p.esperar(["Acercar el mapa", "Mapa del recinto"], t=60)
    # En tableta horizontal la lista de zonas ya está a la vista al lado del mapa: no hay botón que abrir.
    p.volcar()
    p.tocar_si_hay("Ver todas las zonas")
    time.sleep(1)
    fila = p.buscar_bajando("Mezanine", exacto=True, campo="text", max_pasos=4)
    if fila is None:
        raise RuntimeError("no apareció la zona «Mezanine» (¿la semilla de CI no la trae?)")
    p.tocar_nodo(fila)
    time.sleep(1.5)
    p.captura(f"{pre}mezanine-zona", ["Necesito un lugar accesible"], t=15)
    # Lugares accesibles libres de la zona
    if p.tocar("Necesito un lugar accesible", t=8):
        p.captura(f"{pre}lugares-accesibles", ["Elige hasta", "no tiene lugares accesibles", "No pudimos leer"], t=25, extra_espera=1)
        p.volcar()
        if p.tocar_si_hay(re.compile(r"^Fila [A-Z] . Asiento \d+$"), ymin=0.4):
            time.sleep(0.8)
            p.captura(f"{pre}lugares-accesibles-elegido", ["Elegir este", "Elegir estos"], t=10)
        p.volcar()
        if not p.tocar_si_hay("Cerrar", exacto=True, ymin=0.4):
            p.atras()
        time.sleep(1)
    else:
        p.omitir(f"{pre}lugares-accesibles", "no vi «Necesito un lugar accesible»", p.pantallazo())
    # «Mejor lugar» con 2 boletos: no hay dos juntos
    p.volcar()
    if p.tocar_si_hay("Agregar un boleto", campo="desc") or p.tocar_si_hay("Agregar un boleto"):
        time.sleep(0.8)
    p.captura(f"{pre}mezanine-dos-boletos", [re.compile(r"Mejor lugar . 2 juntos")], t=10)
    if p.tocar(re.compile(r"Mejor lugar . 2 juntos"), t=8):
        if p.captura(f"{pre}sin-juntos", ["No hay lugares juntos"], t=40, extra_espera=1):
            p.tocar_si_hay("Buscar otra zona")
            time.sleep(1.5)
    else:
        p.omitir(f"{pre}sin-juntos", "no vi «Mejor lugar · 2 juntos»", p.pantallazo())
    p.atras()
    p.atras()


def abrir_enlace(p: Pantalla, url: str, marcadores=None) -> None:
    """Abre un enlace profundo en la app (`boletera://espera/<token>`), como si llegara de un aviso.

    Arranque en frío (`-S`): la app lee el enlace al abrirse, que es lo que pasa al tocar un aviso con la app cerrada. Con la app
    ya abierta el aviso entra por otra puerta y a veces no navega; si no aparece nada de lo esperado se reintenta una vez.
    """
    for intento in range(2):
        sh(f"am start -S -a android.intent.action.VIEW -d {url} {PAQUETE}")
        time.sleep(4)
        if not marcadores or p.esperar(marcadores, t=20):
            return
        log(f"el enlace {url} no abrió su pantalla (intento {intento + 1})")


def espera_sql(sentencia: str) -> bool:
    """Ajusta la lista de espera SEMBRADA (plazos de las ligas) en la base desechable del runner. Sin `psql` no hace nada.

    Mismo acceso que `api-ci.sh rearmar-espera` (127.0.0.1:5433, base `boletera`); `{dominio}` es el de la siembra de prueba.
    """
    dominio = os.environ.get("CI_SEED_DOMINIO", "ci.example.com")
    try:
        r = subprocess.run(
            ["psql", "-h", "127.0.0.1", "-p", "5433", "-U", "postgres", "-d", "boletera", "-v", "ON_ERROR_STOP=1", "-q",
             "-c", sentencia.replace("{dominio}", dominio)],
            capture_output=True, timeout=30,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return r.returncode == 0


def comprador(p: Pantalla) -> None:
    rec = lambda: volver_al_inicio(p, "comprador")  # noqa: E731
    entrar(p, "comprador", entrada_capturas=True)
    pestana(p, "Inicio", ["Buscar eventos", "Todas las ciudades"], t=30)
    p.esperar(["desde $", "Ver boletos", "Abrir QR", "Tu próximo evento"], t=60)
    time.sleep(3)  # carteles
    # El emulador va en Noche y el comprador sin elección sigue al teléfono: la ronda en Marfil pide «Clara» y la de Noche, «Oscura».
    with Paso(p, "tema-clara", rec):
        elegir_tema(p, "Clara")
        pestana(p, "Inicio", ["Buscar eventos", "Todas las ciudades"], t=30)
        p.esperar(["desde $", "Ver boletos", "Abrir QR", "Tu próximo evento"], t=40)
        time.sleep(2)

    with Paso(p, "inicio", rec):
        p.captura("inicio-arriba", ["Buscar eventos", "Todas las ciudades"], t=30)
        # Inicio con boleto (v4, pantalla 47): solo sale si la cuenta tiene un próximo boleto; «Abrir QR» va directo al QR.
        p.volcar()
        if p.hay(["Abrir QR"]):
            p.captura("inicio-con-boleto", ["Tu próximo evento", "Abrir QR"], t=10)
        tableta_h = os.environ.get("PANTALLA") == "tablet-h"
        p.x_scroll = 0.78 if tableta_h else None  # dos columnas: «Para ti» va en la derecha
        n = p.buscar_bajando("Mis gustos", ymin=0.05 if tableta_h else 0.12)
        if n is None:
            p.omitir("inicio-para-ti", "no vi «Para ti» en Inicio", p.pantallazo())
        else:
            p.captura("inicio-para-ti", ["Para ti"], t=8, extra_espera=2)
            p.bajar(0.5)
            p.volcar()
            # Arriba de la barra flotante: un toque debajo cae en la pestaña, la hoja no abre y el «atrás» sacaba de la app.
            if p.tocar_si_hay(re.compile(r"^Opciones de "), campo="desc", ymin=0.1, ymax=0.84):
                p.captura("inicio-para-ti-porque", ["Lo ves porque"], t=8, extra_espera=1)
                p.volcar()
                if p.hay(["Lo ves porque"]):
                    p.atras()
        p.x_scroll = None
        p.bajar(0.5)
        p.captura("inicio-medio", ["Ver todo", "desde $", "Esta semana"], t=15)
        p.al_final()
        p.captura("inicio-abajo", ["Ver todo", "desde $", "Próximos eventos", "Más para ti", "Arena Ciudad", "Foro Central"], t=15)
        p.al_inicio()
        p.volcar()
        if p.tocar_si_hay("Abrir QR", ymin=0.1, ymax=0.9):
            p.captura("inicio-abrir-qr", ["Código de acceso del boleto", "Cambia en", "Boleto 1 de", "Tu boleto"], t=30, extra_espera=1)
            p.atras()
            p.captura("inicio-regreso-del-boleto", ["Todas las ciudades"], t=15, extra_espera=1)
        ida_y_vuelta_a_la_ficha(p)

    with Paso(p, "buscar", rec):
        pestana(p, "Buscar", ["Búsquedas populares", "rock este sábado"], t=20)
        p.captura("buscar-vacio", ["Búsquedas populares", "rock este sábado"], t=10)
        campos = p.campos()
        if campos:
            p.escribir(campos[0], "gala")
            p.tecla(66)  # ENTER = «Buscar» del teclado
        hallo = p.esperar([re.compile(r"\d+ resultados?"), "Nada exacto", "No encontramos"], t=15)
        if hallo is None:
            log("ENTER no lanzó la búsqueda: se prueba con una búsqueda popular")
            p.ocultar_teclado()
            p.tocar_si_hay("Borrar lo escrito")
            p.volcar()
            p.tocar_si_hay("Conciertos este fin de semana")
            p.esperar([re.compile(r"\d+ resultados?"), "Nada exacto", "No encontramos"], t=20)
        p.ocultar_teclado()
        p.captura("buscar-resultados", [re.compile(r"\d+ resultados?"), "Nada exacto", "No encontramos"], t=10)
        # filtros: un solo botón «Filtros» abre la hoja con fecha, precio y ciudad; «Ver N resultados» los aplica
        if p.tocar("Filtros", t=8, ymin=0.08, ymax=0.45):
            p.captura("buscar-filtro-fecha", ["Cualquier fecha", "Este fin de semana"], t=10)
            if not p.tocar_si_hay("Este mes", exacto=True):
                p.tocar_si_hay("Cualquier fecha", exacto=True)
            time.sleep(0.8)
            if os.environ.get("PANTALLA") == "telefono-h":
                p.bajar(0.4)
            p.captura("buscar-filtro-precio", ["Cualquier precio", "Hasta $500"], t=10)
            p.tocar_si_hay("Hasta $500", exacto=True)
            time.sleep(0.8)
            if not p.tocar_si_hay(re.compile(r"Ver( \d+)? resultados?")):
                p.atras()
            time.sleep(1.2)
            p.captura("buscar-filtrado", ["Quitar todo", "Ningún resultado cumple", re.compile(r"\d+ resultados?")], t=10)
        else:
            p.omitir("buscar-filtro-fecha", "no vi el botón «Filtros»", p.pantallazo())
            p.omitir("buscar-filtro-precio", "no vi el botón «Filtros»", p.pantallazo())
        # Los filtros se quitan: con «Este mes» puesto, «Gala en el Foro» (a 20 días) no sale y el recorrido siguiente se pierde
        # (así salió vacío el comprador de la corrida 50720101561).
        p.ocultar_teclado()
        p.volcar()
        if not p.tocar_si_hay("Quitar filtros") and not p.tocar_si_hay("Quitar todo"):
            for _ in range(3):
                if not p.tocar_si_hay(re.compile(r"Hasta \$500|Este mes|Puebla"), ymin=0.08, ymax=0.5):
                    break
                time.sleep(0.8)
                p.volcar()
        p.tocar_si_hay("Borrar lo escrito")

    with Paso(p, "ficha-con-mapa", rec):
        # La ficha de «Gala en el Foro» (con mapa) desde Buscar.
        pestana(p, "Buscar", ["Búsquedas populares", "rock este sábado"], t=15)
        campos = p.campos()
        if campos:
            p.escribir(campos[0], "gala")
            p.tecla(66)
        p.esperar(["Gala en el Foro"], t=20, ymin=0.12)
        p.ocultar_teclado()
        p.volcar()
        if not tocar_titulo(p, "Gala en el Foro"):
            p.tocar_si_hay("Conciertos este fin de semana")
            p.esperar("Gala en el Foro", t=15)
            tocar_titulo(p, "Gala en el Foro")
        p.captura("ficha-arriba", ["Elegir lugares", "Elige tu lugar", "Elige tu lugar en el mapa", "Ver mapa y elegir", "Elegir boletos"], t=40, extra_espera=1.5)
        # ¿La ficha trae su propia escena 3D? La sonda dice si hay un WebView y si dibuja (si no hay, solo lo anota).
        time.sleep(3)
        sonda_3d(p, "ficha-3d")
        # Teléfono acostado: la ficha se desplaza en la columna de la derecha, no sobre el cartel.
        # (El deslizamiento de la librería arranca a 74 % del alto: con el teléfono acostado cae sobre la barra fija «Elegir lugares»
        # y no mueve la columna; aquí se arranca más arriba.)
        hh = None
        if os.environ.get("PANTALLA") == "telefono-h":
            p.x_scroll = 0.72
            def hh(veces):
                for _ in range(veces):
                    sh(f"input swipe {int(p.W * 0.72)} {int(p.H * 0.60)} {int(p.W * 0.72)} {int(p.H * 0.10)} 600")
                    time.sleep(1.0)
        elif os.environ.get("PANTALLA") == "tablet-h":
            p.x_scroll = 0.86  # al centro está el plano: el dedo lo tocaba y abría el mapa completo
        if hh:
            hh(1)
        else:
            p.bajar(0.5)
        # La ficha abre el recinto en 3D si lo tiene (con el plano de relleno mientras llega el primer cuadro): para esta captura
        # se pide el plano, que no depende de la velocidad del emulador. El 3D tiene su paso aparte («ficha-3d»).
        p.volcar()
        p.tocar_si_hay("Plano", exacto=True, ymin=0.15, ymax=0.9)
        time.sleep(1.5)
        p.captura("ficha-medio", ["Mapa completo", "Cómo llegar", "Añadir al calendario", "Taquilla", "reventa", "Elegir boletos"], t=12)
        if hh:
            hh(4)
        else:
            p.al_final()
        p.captura("ficha-abajo", ["Imagen:", "Cómo llegar", "Añadir al calendario", "reventa", "Taquilla", "Con"], t=12)
        p.al_inicio()
        p.x_scroll = None

    # La página del recinto, desde el renglón del lugar en la ficha; al terminar, la ficha queda como estaba (arriba).
    with Paso(p, "recinto", rec):
        p.x_scroll = 0.86 if os.environ.get("PANTALLA") == "tablet-h" else None
        n = p.buscar_bajando("Foro Central", max_pasos=4)
        if not n:
            p.omitir("recinto-pagina", "no vi «Foro Central» en la ficha", p.pantallazo())
        else:
            p.tocar_nodo(n)
            if p.esperar(["Próximos eventos"], t=20):
                p.captura("recinto-pagina", ["Próximos eventos"], t=5, extra_espera=1.5)
                p.al_final()
                p.captura("recinto-pagina-final", ["Taquilla del recinto", "Cómo llegar", "Sobre el recinto"], t=8)
                p.atras()
            else:
                p.omitir("recinto-pagina", "no abrió la página del recinto", p.pantallazo())
        p.esperar(["Elegir lugares", "Ver mapa y elegir", "Elegir boletos"], t=15)
        p.al_inicio()
        p.x_scroll = None

    with Paso(p, "plano", lambda: (p.atras(), p.atras())):
        if not p.tocar(["Elegir lugares", "Ver mapa y elegir", "Elegir boletos"], t=15):
            raise RuntimeError("no encontré cómo abrir el mapa")
        # La ficha abre el recinto en 3D por omisión (si lo tiene): el plano se pide con el segmento «Plano».
        p.volcar()
        p.tocar_si_hay("Plano", exacto=True, ymax=0.6)
        time.sleep(1.5)
        p.captura("plano-2d", ["Acercar el mapa", "Mapa del recinto"], t=60, extra_espera=2)
        # zonas
        # Tableta acostada: la lista de zonas ya está a la vista, al lado del plano.
        if p.tocar_si_hay("Ver todas las zonas") or p.buscar("Pista general", exacto=True, campo="text"):
            p.captura("plano-zonas", ["Platea", "Pista general"], t=10)
            # El nombre sale dos veces: en el encabezado del nivel (no se toca) y en la fila de la zona; se toca la de abajo.
            p.volcar()
            filas = sorted(p.buscar("Platea", exacto=True, campo="text"), key=lambda n: n.cy)
            if filas:
                p.tocar_nodo(filas[-1])
            time.sleep(1.5)
            p.captura("plano-zona-elegida", ["Elegir asientos", "Comprar ·", "Mejor lugar"], t=12)
        else:
            p.omitir("plano-zonas", "no vi «Ver todas las zonas»", p.pantallazo())
        # asientos: se toca alrededor del centro del mapa hasta que la hoja cambie a «Comprar · 1 boleto»
        p.tocar_si_hay("Elegir asientos")
        time.sleep(2.5)
        p.volcar()
        mapa = p.buscar("Mapa del recinto", campo="desc")
        elegido = False
        if mapa:
            m = mapa[0]
            dx = int(11 * 2.625)
            probes = [(0, 0), (dx, 0), (-dx, 0), (0, dx), (0, -dx), (3 * dx, 0), (-3 * dx, 0), (2 * dx, 2 * dx), (-2 * dx, -2 * dx), (0, 4 * dx), (5 * dx, 0), (-5 * dx, 0)]
            for ox, oy in probes:
                p.tocar_xy(m.cx + ox, m.cy + oy)
                p.volcar()
                # «Fila C · Asiento 7» es la hoja; «Platea, Fila C · Asiento 7», una butaca del plano sin elegir.
                if p.hay([re.compile(r"Comprar . 1 boleto"), re.compile(r"^Fila \S+ · Asiento \d+$"), "Continuar al pago"]):
                    elegido = True
                    break
        if elegido:
            p.captura("plano-asiento-elegido", [re.compile(r"Comprar . \d+ boleto"), "Asiento"], t=8)
        else:
            p.omitir("plano-asiento-elegido", "ningún toque cerca del centro eligió un asiento", p.pantallazo())

        # 3D
        if p.tocar("3D", t=8, exacto=True):
            p.esperar_que_no("Preparando el 3D", t=30)
            # A pantalla completa el visor no pone «Recentrar el recinto» (los controles son de la app: «Reiniciar», «Desde tu asiento»).
            ok3d = p.esperar(["Recentrar el recinto", "Reiniciar", "Desde tu asiento", "Mejor vista"], t=150, campo="ambos")
            if ok3d:
                p.esperar_que_no("Cargando el recinto en 3D", t=60, campo="desc")
                sonda_3d(p, "plano-3d")
            png = cuadro_3d(p, t=120)
            negro = p.negro(png)
            frase = cayo_a_plano(p)
            if frase:
                p.omitir("plano-3d", f"la app dejó el plano: «{frase}»", png)
            elif not ok3d:
                p.omitir("plano-3d", "nunca apareció ningún control del 3D (el 3D no terminó de dibujar)", png)
            elif negro is not None and negro > 0.93:
                p.omitir("plano-3d", f"el lienzo 3D salió NEGRO ({negro:.0%} de píxeles negros)", png)
            else:
                p.guardar("plano-3d", png)
                p.notas.append(f"plano-3d: píxeles casi negros en el centro: {negro if negro is None else format(negro, '.0%')}")
            # Desde tu asiento
            if p.tocar("Desde tu asiento", t=8):
                p.esperar(["Vista general", "Mirar atrás"], t=20)
                png = cuadro_3d(p, t=90)
                negro = p.negro(png)
                if cayo_a_plano(p):
                    p.omitir("desde-tu-asiento", f"la app dejó el plano: «{cayo_a_plano(p)}»", png)
                elif negro is not None and negro > 0.93:
                    p.omitir("desde-tu-asiento", f"el lienzo salió NEGRO ({negro:.0%})", png)
                elif p.hay(["Vista general", "Mirar atrás"]):
                    p.guardar("desde-tu-asiento", png)
                else:
                    p.omitir("desde-tu-asiento", "no apareció «Vista general»", png)
                p.tocar_si_hay("Vista general")
                cuadro_3d(p, t=90)
                p.captura("3d-vista-general", ["Recentrar el recinto", "Desde tu asiento", "Reiniciar"], t=12, campo="ambos")
            else:
                p.omitir("desde-tu-asiento", "no apareció la píldora «Desde tu asiento» (¿sin asiento elegido?)", p.pantallazo())
            p.tocar_si_hay("Plano", exacto=True, ymax=0.6)
            time.sleep(2)
        else:
            p.omitir("plano-3d", "no vi el segmento «3D»", p.pantallazo())

        # volver al anterior
        p.volcar()
        if not p.tocar_si_hay("Volver", exacto=True, campo="desc"):
            p.atras()
        p.captura("volver-a-la-ficha", ["Elegir lugares", "Elige tu lugar", "Elegir boletos", "Ver mapa y elegir", "Elige tu lugar en el mapa"], t=15)
        p.atras()

    with Paso(p, "mezanine", rec):
        lugares_especiales(p)

    # Maquetas 83 a 85: un evento SIN mapa («Concierto de Prueba 2026»): las zonas en lista, la cantidad con «¿Dónde te sientas?» y el desglose.
    with Paso(p, "zona-general", rec):
        volver_al_inicio(p, "comprador")
        abrir_evento_por_busqueda(p, "concierto", "Concierto de Prueba 2026")
        p.esperar(["Concierto de Prueba 2026"], t=30)
        if os.environ.get("PANTALLA") in ("telefono-h", "tablet-h"):
            p.x_scroll = 0.72
        p.buscar_bajando(["Elige tu zona", "Elige una zona"], max_pasos=5)  # con letra grande queda debajo del doblez
        p.captura("ficha-sin-mapa", ["Elige tu zona", "Elige una zona"], t=15, extra_espera=1.5)
        p.volcar()
        # Con letra grande la barra «Elige una zona» ocupa hasta un tercio de la pantalla: una fila bajo la barra no se puede tocar.
        fila = p.buscar("General", ymin=0.2, ymax=0.7) or p.buscar("VIP", ymin=0.2, ymax=0.7)
        for _ in range(6 if os.environ.get("PANTALLA") == "telefono-h" else 1):
            if fila:
                break
            p.bajar(0.4)
            p.volcar()
            fila = p.buscar("General", ymin=0.2, ymax=0.7) or p.buscar("VIP", ymin=0.2, ymax=0.7)
        if not fila:  # teléfono acostado: la lista de zonas puede quedar más abajo y la barra no la tapa
            fila = p.buscar("General", ymin=0.2, ymax=0.95) or p.buscar("VIP", ymin=0.2, ymax=0.95)
        if fila:
            p.tocar_nodo(fila[0])
            time.sleep(1)
            p.captura("zona-general-elegida", ["Tus boletos", "Elige tu zona"], t=15)
            p.bajar(0.45)  # «Tus boletos» y «¿Dónde te sientas?» quedan debajo de la lista de zonas
            p.volcar()
            if not p.hay(["¿Dónde te sientas?"]):
                p.bajar(0.45)  # letra grande: una pantalla más
            p.captura("zona-general-cantidad", ["¿Dónde te sientas?", "Cantidad"], t=15)
            p.volcar()
            if p.tocar_si_hay("Ver desglose"):
                time.sleep(1)
                p.captura("zona-general-desglose", ["Ocultar desglose", "Total"], t=10)
            else:
                p.omitir("zona-general-desglose", "no vi «Ver desglose»", p.pantallazo())
        else:
            p.omitir("zona-general-cantidad", "no vi la fila «General» ni «VIP»", p.pantallazo())
            p.omitir("zona-general-desglose", "no se eligió zona", p.pantallazo())
        p.x_scroll = None
        p.atras()

    # Un recinto SIN butacas numeradas («Rodeo de Prueba», solo semilla de CI): pista de tierra y un cuadrito por lugar del cupo.
    with Paso(p, "zonas-sin-butaca", rec):
        volver_al_inicio(p, "comprador")
        abrir_evento_por_busqueda(p, "rodeo", "Rodeo de Prueba")
        p.esperar(["Elegir lugares", "Elige tu lugar", "Ver mapa y elegir"], t=40)
        if not p.tocar(["Elegir lugares", "Ver mapa y elegir", "Elegir boletos"], t=15):
            raise RuntimeError("no encontré cómo abrir el mapa del rodeo")
        p.volcar()
        p.tocar_si_hay("Plano", exacto=True, ymax=0.6)
        time.sleep(1.5)
        p.captura("rodeo-plano", ["Acercar el mapa", "Mapa del recinto"], t=60, extra_espera=2)
        p.volcar()
        if p.tocar_si_hay("Acercar el mapa", campo="desc") or p.tocar_si_hay("Acercar el mapa"):
            time.sleep(1.5)
            p.captura("rodeo-plano-cerca", ["Alejar el mapa", "Mapa del recinto"], t=10, extra_espera=1)
        p.volcar()
        p.tocar_si_hay("Ver todas las zonas")
        time.sleep(1)
        fila = p.buscar_bajando("Tendido", exacto=True, campo="text", max_pasos=4)
        if fila is None:
            p.omitir("rodeo-zona", "no apareció la zona «Tendido»", p.pantallazo())
        else:
            p.tocar_nodo(fila)
            time.sleep(1.5)
            p.captura("rodeo-zona", ["Comprar", "Boletos"], t=12)
        p.atras()
        p.atras()

    # Maquetas 86 y 87: un evento AGOTADO («Clásico de prueba»): «Agotado» con «Lista de espera» y, al tocarlo, «Te apuntamos a la lista de espera».
    with Paso(p, "agotado", rec):
        volver_al_inicio(p, "comprador")
        abrir_evento_por_busqueda(p, "prueba", "Clásico de prueba")  # sin acento: `input text` de adb lo pierde
        p.captura("ficha-agotado", ["Agotado", "Lista de espera"], t=40, extra_espera=1.5)
        p.buscar_bajando("Lista de espera", max_pasos=4, exacto=True, ymin=0.2)  # con letra grande el botón queda debajo del doblez
        p.volcar()
        if p.tocar_si_hay("Lista de espera", exacto=True, ymin=0.2):
            time.sleep(2)
            p.captura("ficha-espera-apuntada", ["Te apuntamos a la lista de espera"], t=25)
        else:
            p.omitir("ficha-espera-apuntada", "no vi el botón «Lista de espera»", p.pantallazo())
        p.atras()

    # Un evento con varias fechas («Jazz en vivo», solo semilla de CI): «Elige tu fecha» en la ficha y, al tocar otra, su propia ficha.
    with Paso(p, "varias-fechas", rec):
        volver_al_inicio(p, "comprador")
        abrir_evento_por_busqueda(p, "jazz", "Jazz en vivo")
        p.esperar(["Jazz en vivo"], t=30)
        p.buscar_bajando(["Elige tu fecha"], max_pasos=5)
        p.captura("ficha-varias-fechas", ["Elige tu fecha"], t=15, extra_espera=1.5)
        p.volcar()
        # La tercera tarjeta queda fuera, a la derecha: se desliza la fila de fechas hacia la izquierda.
        fila = p.buscar("Elige tu fecha")
        # Muy abajo, el dedo caía en la barra de gestos y salía de la app.
        for _ in range(3):
            if fila and fila[0].t < p.H * 0.6:
                break
            p.bajar(0.3)
            p.volcar()
            fila = p.buscar("Elige tu fecha")
        if fila and fila[0].t < p.H * 0.75:
            y = fila[0].t + int(p.H * 0.08)
            for _ in range(3):  # con letra al doble cada tarjeta ocupa casi todo el ancho
                sh(f"input swipe {int(p.W * 0.85)} {y} {int(p.W * 0.15)} {y} 500")
                time.sleep(1.2)
                p.volcar()
                if p.buscar("Última fecha", ymin=0.12):
                    break
        if p.tocar_si_hay("Última fecha", ymin=0.12):
            time.sleep(2)
            p.buscar_bajando(["Elige tu fecha"], max_pasos=5)
            p.captura("ficha-otra-fecha", ["Elige tu fecha", "Última fecha"], t=25, extra_espera=1.5)
        else:
            p.omitir("ficha-otra-fecha", "no vi la tarjeta «Última fecha»", p.pantallazo())
        p.atras()

    # Maquetas 88 y 89: el aviso «Se liberó un lugar para ti» (liga sembrada, plazo de 4 h) y el turno vencido (liga sembrada ya vencida).
    with Paso(p, "espera-aviso", rec):
        # El plazo de la liga sembrada corre solo: se renueva ~47 min justo antes de abrirla para que la cuenta regresiva sea real.
        espera_sql(
            "UPDATE \"WaitlistEntry\" SET status = 'NOTIFIED', \"claimToken\" = 'ci-espera-prueba-0001', "
            "\"notifiedAt\" = (now() AT TIME ZONE 'utc'), \"claimExpiresAt\" = (now() AT TIME ZONE 'utc') + interval '47 minutes' "
            "WHERE email = 'espera.pruebas@{dominio}'"
        )
        abrir_enlace(p, "boletera://espera/ci-espera-prueba-0001", ["Tiempo para comprar", "Comprar ahora"])
        p.captura("espera-aviso", ["Tiempo para comprar", "Comprar ahora"], t=30, extra_espera=1)
        p.al_final()
        p.captura("espera-aviso-abajo", ["Comprar ahora", "Ver cartelera"], t=10)
        p.atras()

    with Paso(p, "espera-vencida", rec):
        # Un turno que vence frente a quien lo mira: la liga de la segunda entrada sembrada se arma con ~50 s de plazo y se deja correr.
        # (Una liga ya vencida la barre el API cada minuto y queda como «no existe»: no sirve de ejemplo.)
        listo = espera_sql(
            "UPDATE \"WaitlistEntry\" SET status = 'NOTIFIED', \"claimToken\" = 'ci-espera-vencida-0002', "
            "\"notifiedAt\" = (now() AT TIME ZONE 'utc'), \"claimExpiresAt\" = (now() AT TIME ZONE 'utc') + interval '50 seconds' "
            "WHERE email = 'espera.vencida@{dominio}'"
        )
        if not listo:
            p.omitir("espera-vencida", "no hay `psql` para armar la liga de plazo corto (solo existe en el runner de CI)", p.pantallazo())
        else:
            abrir_enlace(p, "boletera://espera/ci-espera-vencida-0002", ["Tiempo para comprar", "Comprar ahora", "Tu tiempo terminó"])
            p.captura("espera-vencida", ["Tu tiempo terminó"], t=80, extra_espera=1)
        p.atras()

    with Paso(p, "boletos", rec):
        volver_al_inicio(p, "comprador")
        pestana(p, "Boletos", ["Próximos", "Todavía no hay boletos aquí", "Aún no tienes boletos"], t=30)
        time.sleep(2)
        p.captura("boletos", ["Próximos", "Todavía no hay boletos aquí", "Aún no tienes boletos"], t=15)
        # «Pasados» es la segunda pestaña de la pantalla; al terminar se regresa a «Próximos».
        if p.tocar_si_hay(re.compile(r"^Pasados( \d+)?$"), ymax=0.5):
            time.sleep(1)
            p.captura("boletos-pasados", ["¿Compraste sin cuenta?", "Agregar con código de orden"], t=8)
            p.volcar()
            p.tocar_si_hay(re.compile(r"^Próximos( \d+)?$"), ymax=0.5)
            time.sleep(1)
        else:
            p.omitir("boletos-pasados", "no vi la pestaña «Pasados»", p.pantallazo())
        # Tocar la tarjeta del primer evento abre su boleto (la descripción termina en «N boletos» o «N boletos · zona»).
        if p.tocar([re.compile(r"\d+ boletos?( · .*)?$")], t=8, ymin=0.15, ymax=0.85):
            capturar_boleto(p, "boleto")
            p.atras()

    with Paso(p, "perfil", rec):
        volver_al_inicio(p, "comprador")
        pestana(p, "Perfil", ["Mis boletos", "Mis compras", "Abonos de temporada"], t=20)
        p.captura("perfil", ["Abonos de temporada", "Mis boletos", "Mis compras"], t=10)
        p.bajar(0.55)
        p.captura("perfil-medio", ["Mi cuenta", "Datos y seguridad", "Apariencia", "Escribir a soporte"], t=10)
        p.al_final()
        p.captura("perfil-abajo", ["Cerrar sesión", "versión"], t=10)
        p.al_inicio()

        def sub(nombre, toque, marcadores, **kw):
            p.volcar()
            n = p.buscar(toque, **kw) or []
            # El Perfil v4 es largo: se baja de a poco y, si se pasó, se vuelve al principio y se baja otra vez.
            for _ in range(4):
                if n:
                    break
                p.bajar(0.4)
                p.volcar()
                n = p.buscar(toque, **kw) or []
            if not n:
                p.al_inicio()
                for _ in range(4):
                    p.bajar(0.4)
                    p.volcar()
                    n = p.buscar(toque, **kw) or []
                    if n:
                        break
            if not n:
                p.omitir(nombre, f"no vi dónde tocar {toque!r}", p.pantallazo())
                return
            p.tocar_nodo(n[0])
            time.sleep(1.5)
            p.captura(nombre, marcadores, t=25, ymax=0.2)
            p.atras()
            time.sleep(1)
            p.volcar()
            if not p.buscar(["Mis boletos", "Mi cuenta", "Mis compras"]):
                p.atras()

        sub("perfil-mis-compras", "Mis compras", ["Mis compras"])
        sub("perfil-reventa", "Reventa", ["Reventa oficial", "Reventa"], campo="ambos", ymin=0.1)
        sub("perfil-abonos", "Abonos", ["Abonos de temporada", "Abonos"], ymin=0.1)
        # Solo se mira: «Pagar» crearía una compra.
        sub("perfil-membresia", "Membresía", ["Membresía"], ymin=0.1, exacto=True)
        sub("perfil-mis-gustos", "Mis gustos", ["Mis gustos"])
        sub("perfil-guardados", "Guardados", ["Guardados"])
        sub("perfil-transferencias", "Transferencias", ["Transferencias"])
        sub("perfil-datos-seguridad", "Datos y seguridad", ["Datos y seguridad"])
        sub("perfil-ajustes", "Apariencia", ["Ajustes", "Apariencia"], ymin=0.1)

    # El recinto en 3D DENTRO de la ficha v4 (el toque en «3D» de la tarjeta «Elige tu lugar»). Va al final y aparte: es lo más
    # pesado de la pantalla y, si el emulador se congela aquí, no se pierde ninguna captura anterior.
    with Paso(p, "ficha-3d", rec):
        volver_al_inicio(p, "comprador")
        pestana(p, "Buscar", ["Búsquedas populares", "rock este sábado"], t=15)
        campos = p.campos()
        if campos:
            p.escribir(campos[0], "gala")
            p.tecla(66)
        p.esperar(["Gala en el Foro"], t=20, ymin=0.12)
        p.ocultar_teclado()
        p.volcar()
        if not tocar_titulo(p, "Gala en el Foro"):
            raise RuntimeError("no encontré «Gala en el Foro»")
        p.esperar(["Elige tu lugar", "Elegir lugares"], t=40)
        tableta_h = os.environ.get("PANTALLA") == "tablet-h"
        if not tableta_h:  # ahí la tarjeta «Elige tu lugar» ya está arriba, a la izquierda
            p.bajar(0.35)
        p.volcar()
        if p.tocar_si_hay("3D", exacto=True, ymin=0.05 if tableta_h else 0.2, ymax=0.9):
            p.esperar_que_no("Preparando el 3D", t=30)
            ok3d = p.esperar(["Explorar en 3D", "Recentrar el recinto"], t=150, campo="ambos")
            sonda_3d(p, "ficha-3d-inline")
            png = cuadro_3d(p, t=90, region=(0.1, 0.3, 0.9, 0.7))
            negro = p.negro(png)
            if cayo_a_plano(p):
                p.omitir("ficha-3d-inline", f"la app dejó el plano: «{cayo_a_plano(p)}»", png)
            elif not ok3d:
                p.omitir("ficha-3d-inline", "nunca apareció «Explorar en 3D» ni «Recentrar el recinto»", png)
            elif negro is not None and negro > 0.93:
                p.omitir("ficha-3d-inline", f"el lienzo 3D salió NEGRO ({negro:.0%})", png)
            else:
                p.guardar("ficha-3d-inline", png)
        else:
            p.omitir("ficha-3d-inline", "no vi el segmento «3D» de la tarjeta (¿el evento no trae recinto en 3D?)", p.pantallazo())
        p.atras()

    # Lo mismo en Noche (Perfil → Ajustes → «Oscura»).
    with Paso(p, "noche", rec):
        elegir_tema(p, "Oscura")
        volver_al_inicio(p, "comprador")
        pestana(p, "Inicio", ["Buscar eventos", "Todas las ciudades"], t=30)
        time.sleep(2)
        p.captura("noche-inicio", ["Buscar eventos", "Todas las ciudades"], t=20)
        p.volcar()
        if p.tocar_si_hay("Abrir QR", ymin=0.1, ymax=0.9):
            p.captura("noche-boleto", ["Código de acceso del boleto", "Cambia en", "Boleto 1 de", "Tu boleto"], t=30, extra_espera=1)
            p.atras()
            p.captura("noche-inicio-regreso-del-boleto", ["Todas las ciudades"], t=15, extra_espera=1)
        ida_y_vuelta_a_la_ficha(p, "noche-")
        pestana(p, "Buscar", ["Búsquedas populares", "rock este sábado"], t=15)
        campos = p.campos()
        if campos:
            p.escribir(campos[0], "gala")
            p.tecla(66)
        p.esperar(["Gala en el Foro"], t=20, ymin=0.12)
        p.ocultar_teclado()
        p.volcar()
        if p.tocar_si_hay("Gala en el Foro", ymin=0.12):
            p.captura("noche-ficha-arriba", ["Elegir lugares", "Elige tu lugar"], t=40, extra_espera=1.5)
            p.x_scroll = 0.86 if os.environ.get("PANTALLA") == "tablet-h" else None
            p.bajar(0.5)
            p.volcar()
            p.tocar_si_hay("Plano", exacto=True, ymin=0.15, ymax=0.9)
            time.sleep(1.5)
            p.captura("noche-ficha-medio", ["Mapa completo", "Cómo llegar", "Añadir al calendario", "Taquilla", "reventa"], t=12)
            p.al_inicio()
            p.x_scroll = None
            if p.tocar(["Elegir lugares", "Ver mapa y elegir"], t=15):
                p.volcar()
                p.tocar_si_hay("Plano", exacto=True, ymax=0.6)
                time.sleep(1.5)
                p.captura("noche-plano", ["Acercar el mapa", "Mapa del recinto"], t=60, extra_espera=2)
                p.atras()
            p.atras()

    with Paso(p, "noche-mezanine", rec):
        lugares_especiales(p, "noche-")

    cruces_sistema_app(p)


def cruces_sistema_app(p: Pantalla) -> None:
    """Los cuatro cruces teléfono/app (claro u oscuro cada uno) de Inicio y Buscar, donde salen los íconos 3D de módulo.

    La variante clara u oscura de cada ícono la manda la apariencia de la APP, no el modo del teléfono: con el teléfono en oscuro y la
    app en «Clara» los íconos no pueden salir de marco negro sobre fondo claro. Al terminar el teléfono vuelve a Noche."""
    rec = lambda: volver_al_inicio(p, "comprador")  # noqa: E731
    try:
        for sistema, cmd in (("noche", "yes"), ("dia", "no")):
            adb("shell", "cmd", "uimode", "night", cmd)
            time.sleep(3)
            for app, etiqueta in (("clara", "Clara"), ("oscura", "Oscura")):
                with Paso(p, f"cruce-{sistema}-{app}", rec):
                    elegir_tema(p, etiqueta)
                    volver_al_inicio(p, "comprador")
                    pestana(p, "Inicio", ["Buscar eventos", "Todas las ciudades"], t=30)
                    time.sleep(2)
                    p.captura(f"cruce-tel-{sistema}-app-{app}-inicio", ["Buscar eventos", "Todas las ciudades", "Abrir QR"], t=20)
                    pestana(p, "Buscar", ["Búsquedas populares", "rock este sábado", "Borrar lo escrito"], t=15)
                    # Buscar conserva lo último que se escribió: se borra para volver a su portada.
                    p.volcar()
                    if p.tocar_si_hay("Borrar lo escrito"):
                        p.ocultar_teclado()
                    time.sleep(1.5)
                    p.captura(f"cruce-tel-{sistema}-app-{app}-buscar", ["Búsquedas populares", "rock este sábado"], t=15)
    finally:
        adb("shell", "cmd", "uimode", "night", "yes")
        time.sleep(2)


# ---------------------------------------------------------------------------------------------------------------------
# Compra completa (Concierto de Prueba) con el pago de demostración
# ---------------------------------------------------------------------------------------------------------------------
def girar(p: Pantalla, acostado: bool) -> None:
    """Gira el teléfono de verdad (la app abierta recibe el cambio, no se vuelve a abrir) y espera a que la pantalla gire."""
    corto, largo = sorted((p.W, p.H))
    sh("settings put system accelerometer_rotation 0")
    sh(f"settings put system user_rotation {1 if acostado else 0}")
    p.W, p.H = (largo, corto) if acostado else (corto, largo)
    p.x_scroll = 0.75 if acostado else None  # acostado, el formulario de Pago va en la columna derecha
    p.y_sube = 0.5 if acostado else 0.26  # y arriba queda fijo el aviso del apartado: empezando ahí, la columna no se mueve
    for _ in range(12):
        time.sleep(1)
        p.volcar()
        if p.nodos and (max(n.r for n in p.nodos) > max(n.b for n in p.nodos)) == acostado:
            time.sleep(1.5)
            return
    raise RuntimeError("la pantalla no giró")


def exigir_en_pago(p: Pantalla, cuando: str, esperados: dict) -> None:
    """Recorre Pago de arriba abajo y falla si falta algo de `esperados` (nombre de lo que se busca y su texto o patrón)."""
    faltan = dict(esperados)
    p.al_inicio()
    previa = None
    for _ in range(9):
        p.volcar()
        faltan = {k: q for k, q in faltan.items() if not p.buscar(q)}
        if not faltan or p.firma() == previa:
            break
        previa = p.firma()
        p.bajar(0.4)
    if faltan:  # el último deslizamiento no se había leído, y lo de arriba se lee otra vez desde el principio
        for _ in range(2):
            p.volcar()
            faltan = {k: q for k, q in faltan.items() if not p.buscar(q)}
            p.al_inicio()
        p.volcar()
        faltan = {k: q for k, q in faltan.items() if not p.buscar(q)}
    if faltan:
        p.evidencia(f"giro-falla-{cuando}")
        raise RuntimeError(f"{cuando}: se perdió {', '.join(faltan)}")
    p.notas.append(f"giro en Pago, {cuando}: siguen {', '.join(esperados)}")


def total_a_la_vista(p: Pantalla) -> None:
    """Acostado, «Total a pagar» y su cifra se ven enteros arriba de «Pagar», sin deslizar."""
    p.volcar()
    boton = p.buscar(re.compile(r"^Pagar \$"))
    cifra = [n for n in (p.buscar(re.compile(r"^\$[\d,]+\.\d\d$")) or []) if boton and n.b <= boton[0].t and boton[0].t - n.b < p.H * 0.25]
    if not boton or not p.buscar("Total a pagar") or not cifra:
        p.evidencia("giro-falla-total")
        raise RuntimeError("acostado, el total no se ve entero arriba de «Pagar»")
    p.notas.append("giro en Pago, acostado: el total se ve entero arriba de «Pagar»")


def abre_la_cartelera(p: Pantalla) -> bool:
    """La pestaña «Inicio» abre la cartelera. Vuelve donde se había quedado: se sube antes de buscar lo de arriba."""
    if not pestana(p, "Inicio"):
        return False
    time.sleep(1.5)
    p.al_inicio()
    return p.esperar(["Buscar eventos", "Todas las ciudades"], t=20) is not None


def salio_de_la_compra(p: Pantalla, como: str) -> None:
    """Tras salir de una compra hecha se ve Mis boletos, y la pestaña «Inicio» abre la cartelera (antes regresaba a la compra)."""
    if p.esperar(["Reventa de boletos"], t=30) is None:
        raise RuntimeError(f"{como}: no llegó a Mis boletos")
    if not abre_la_cartelera(p):
        p.evidencia("salida-falla-inicio")
        raise RuntimeError(f"{como}: la pestaña «Inicio» no abre Inicio")
    p.notas.append(f"salir de la compra {como}: Mis boletos e Inicio abren bien")


def giro_en_pago(p: Pantalla) -> None:
    """Girar el teléfono en Pago no borra la forma de pago, los meses ni los datos escritos (vertical y acostado son dos pantallas)."""
    # «Mis compras» deja abierto el detalle de la compra, sin barra de abajo y con el mismo título del evento: primero se sale.
    volver_al_inicio(p, "comprador")
    if not abre_la_cartelera(p):
        raise RuntimeError("después de comprar, la pestaña «Inicio» no abre Inicio")
    n = p.buscar_bajando("Concierto de Prueba", ymin=0.12)
    if n is None:
        abrir_evento_por_busqueda(p, "concierto", "Concierto de Prueba 2026")
    else:
        p.tocar_nodo(n)
    if p.esperar(["Elige tu zona"], t=40) is None:
        raise RuntimeError("no se abrió la ficha de «Concierto de Prueba»")
    # VIP: un boleto pasa del mínimo para meses sin intereses.
    zona = p.buscar_bajando(re.compile(r"^VIP, ", re.I), campo="desc", ymax=0.8)
    if zona is None:
        raise RuntimeError("no vi la zona «VIP»")
    p.tocar_nodo(zona)
    if not p.tocar(re.compile(r"Comprar . (1 boleto|\$)"), t=15):
        raise RuntimeError("no vi «Comprar · 1 boleto»")
    if not p.tocar("Cambiar mis datos", t=60):
        raise RuntimeError("no vi «Cambiar mis datos» en Pago")
    datos = ["Ana Giro", f"ana.giro@{DOMINIO}", "5550001111"]
    for i, dato in enumerate(datos):
        p.volcar()
        campos = p.campos()
        if len(campos) < 3:
            raise RuntimeError(f"esperaba 3 campos en «Tus datos» y vi {len(campos)}")
        if not p.escribir(campos[i], dato):
            raise RuntimeError(f"no pude escribir el dato {i + 1}")
        p.ocultar_teclado()
        time.sleep(0.8)
    escritos = {"nombre": datos[0], "correo": datos[1], "teléfono": re.compile(r"555\D*000\D*1111")}
    plan = p.buscar_bajando("6 meses", exacto=True, ymax=0.85)
    if plan is None:
        raise RuntimeError("no vi el plan de 6 meses")
    p.tocar_nodo(plan)
    con_meses = re.compile(r"6 meses sin intereses")
    if p.esperar(con_meses, t=20) is None:
        raise RuntimeError("los 6 meses no quedaron elegidos")
    exigir_en_pago(p, "antes de girar", {**escritos, "6 meses": con_meses})
    p.captura("giro-1-vertical-6-meses", con_meses, t=10)
    try:
        girar(p, True)
        exigir_en_pago(p, "acostado con tarjeta", {"6 meses": con_meses, "hora en 24 h": re.compile(r"\b20:00\b"), **escritos})
        total_a_la_vista(p)
        p.captura("giro-2-acostado-datos", datos[0], t=10)
        if p.buscar_bajando("6 meses", exacto=True, xmin=0.5, ymin=0.28, ymax=0.9) is not None:
            p.captura("giro-3-acostado-6-meses", con_meses, t=10)
        spei = p.buscar_bajando(["SPEI", "Transferencia SPEI"], exacto=True, xmin=0.5, ymin=0.28, ymax=0.9)
        if spei is None:
            raise RuntimeError("acostado no vi «SPEI»")
        p.tocar_nodo(spei)
        if p.esperar("Generar referencia", t=20) is None:
            raise RuntimeError("acostado no quedó elegida la transferencia")
        girar(p, False)
        exigir_en_pago(p, "de vuelta en vertical con transferencia", {"transferencia": "Generar referencia", **escritos})
        p.captura("giro-4-vertical-transferencia", "Generar referencia", t=10)
        p.al_inicio()
        p.captura("giro-5-vertical-datos", datos[0], t=10)
    finally:
        girar(p, False)
    # Se termina esta compra (transferencia) para probar la otra salida: el botón «Ir a mis boletos».
    if p.buscar_bajando("Generar referencia") is None or not p.tocar("Generar referencia", t=10):
        raise RuntimeError("no pude generar la referencia")
    if p.esperar(["Ir a mis boletos", "Ver mis boletos", "Referencia de pago"], t=60) is None:
        raise RuntimeError("no se creó el pedido")
    boton = p.buscar_bajando(re.compile(r"^(Ir a|Ver) mis boletos$"))
    if boton is None:
        raise RuntimeError("no vi el botón de Mis boletos")
    p.tocar_nodo(boton)
    salio_de_la_compra(p, "con el botón de Mis boletos")


def compra(p: Pantalla) -> None:
    rec = lambda: volver_al_inicio(p, "comprador")  # noqa: E731
    entrar(p, "comprador")
    pestana(p, "Inicio", ["Buscar eventos", "Todas las ciudades"], t=30)
    p.esperar(["desde $", "Ver boletos"], t=60)
    time.sleep(3)

    with Paso(p, "compra", rec):
        n = p.buscar_bajando("Concierto de Prueba", ymin=0.12, max_pasos=20 if os.environ.get("PANTALLA") == "telefono-h" else 8)
        if n is None:  # tableta y teléfono acostado: Inicio enseña menos eventos
            abrir_evento_por_busqueda(p, "concierto", "Concierto de Prueba 2026")
        else:
            p.tocar_nodo(n)
        p.captura("compra-ficha", ["Elige tu zona", "Elige una zona", "Este evento no tiene mapa"], t=40, extra_espera=1.5)
        p.volcar()
        # La barra «Elige una zona» tapa hasta un tercio de la pantalla con letra grande: la fila se busca por encima de ella.
        if os.environ.get("PANTALLA") in ("telefono-h", "tablet-h"):
            p.x_scroll = 0.72
        fila = p.buscar("General", ymin=0.2, ymax=0.7) or []
        for _ in range(8 if os.environ.get("PANTALLA") == "telefono-h" else 4):
            if fila:
                break
            p.bajar(0.4)
            p.volcar()
            fila = p.buscar("General", ymin=0.2, ymax=0.7) or []
        if not fila:
            fila = p.buscar("General", ymin=0.2, ymax=0.95) or []
        p.x_scroll = None
        if not fila:
            raise RuntimeError("no vi la zona «General»")
        p.tocar_nodo(fila[0])
        p.captura("compra-zona-elegida", ["Comprar ·"], t=15)
        if not p.tocar(re.compile(r"Comprar . (\d+ boleto|\$)"), t=10):
            raise RuntimeError("no vi el botón «Comprar · 1 boleto»")
        p.captura("compra-pago", ["Tu apartado vence en", "Tu lugar está apartado", "Método de pago", "Pagar $"], t=60, extra_espera=1.5)
        p.bajar(0.5)
        p.captura("compra-pago-abajo", ["Transferencia SPEI", "Efectivo en OXXO", "Pagar $", "Generar referencia"], t=10)
        # Campo de cupón del pago (nuevo): se abre y se prueba con un código que no existe; la orden no cambia.
        p.volcar()
        enlace = p.buscar("¿Tienes un código de descuento?")
        if not enlace:
            p.bajar(0.4)
            p.volcar()
            enlace = p.buscar("¿Tienes un código de descuento?")
        if enlace:
            p.tocar_nodo(enlace[0])
            time.sleep(1.2)
            p.captura("compra-pago-cupon", ["Código de descuento (opcional)", "Aplicar código"], t=12)
            campos = p.campos()
            if campos:
                p.escribir(max(campos, key=lambda n: n.t), "NOEXISTE")
                p.ocultar_teclado()
                p.volcar()
                if p.tocar_si_hay("Aplicar código"):
                    time.sleep(4)
                p.captura("compra-pago-cupon-invalido", ["Código de descuento (opcional)", "Aplicar código"], t=10)
        else:
            p.omitir("compra-pago-cupon", "no vi «¿Tienes un código de descuento?» en el pago", p.pantallazo())
        p.volcar()
        if not p.hay(["SPEI", "Transferencia SPEI"]):
            p.subir(0.4)
            p.volcar()
        # Desde el pago nuevo la opción se llama «SPEI» (antes «Transferencia SPEI»).
        if p.tocar("SPEI", t=8, exacto=True) or p.tocar("Transferencia SPEI", t=4):
            time.sleep(1)
            p.captura("compra-pago-spei", ["Generar referencia"], t=10)
        p.ocultar_teclado()
        if not p.tocar(["Generar referencia"], t=10):
            p.bajar(0.5)
            p.tocar(["Generar referencia"], t=8)
        p.captura("compra-confirmacion", ["Pedido creado", "Referencia de pago", "Ir a mis boletos"], t=60, extra_espera=1)
        p.bajar(0.5)
        p.captura("compra-confirmacion-abajo", ["Referencia de pago", "Copiar", "Ir a mis boletos"], t=10)

    with Paso(p, "pago-de-demostracion", rec):
        # La app de Android no trae «Simular pago» para eventos: el pago de demostración lo confirma el propio comprador
        # contra la base desechable del runner (POST orders/:publicId/demo-confirm), igual que lo haría la página del banco.
        estado, cuerpo = api("POST", "/auth/login", {"email": f"comprador@{DOMINIO}", "password": CLAVE})
        token = (cuerpo or {}).get("accessToken")
        if not token:
            raise RuntimeError(f"no pude iniciar sesión por el API (HTTP {estado})")
        estado, ordenes = api("GET", "/orders/mine", token=token)
        lista = ordenes if isinstance(ordenes, list) else next((v for v in (ordenes or {}).values() if isinstance(v, list)), [])
        pend = [o for o in lista if "PEND" in str(o.get("status", "")).upper()]
        pend.sort(key=lambda o: str(o.get("createdAt", "")), reverse=True)
        if not pend:
            raise RuntimeError(f"no hay orden pendiente en /orders/mine (HTTP {estado}, {len(lista)} órdenes)")
        publico = pend[0].get("publicId") or pend[0].get("id")
        estado, _ = api("POST", f"/orders/{publico}/demo-confirm", {}, token=token)
        log(f"demo-confirm HTTP {estado}")
        p.notas.append(f"demo-confirm de la orden pendiente más reciente: HTTP {estado}")
        if estado not in (200, 201):
            raise RuntimeError(f"demo-confirm respondió HTTP {estado}")

    with Paso(p, "boleto-comprado", rec):
        # El pago de demostración ya se confirmó: la pantalla se entera sola (pregunta cada 4 s) y pasa a «¡Listo!» (maqueta 15).
        time.sleep(6)
        p.captura("compra-terminada", ["¡Listo!", "Total pagado", "Ver mis boletos"], t=40, extra_espera=1.5)
        p.bajar(0.5)
        p.captura("compra-terminada-abajo", ["Titular", "Agregar al calendario", "Ver mis boletos"], t=10)
        p.volcar()
        # «Atrás» desde «¡Listo!» lleva a Mis boletos; el botón se prueba al final del paso «giro-en-pago».
        p.atras()
        salio_de_la_compra(p, "con «atrás» desde «¡Listo!»")
        pestana(p, "Boletos", ["Próximos"], t=30)
        p.tocar_si_hay("Próximos", exacto=True)
        time.sleep(2)
        p.captura("compra-boletos", ["Próximos"], t=20)
        if p.tocar([re.compile(r"\d+ boletos?( · .*)?$")], t=8, ymin=0.15, ymax=0.85):
            capturar_boleto(p, "compra-boleto")
            p.atras()
        pestana(p, "Perfil", ["Mis boletos", "Mis compras", "Abonos de temporada"], t=20)
        if p.tocar("Mis compras", t=8):
            time.sleep(1.5)
            p.captura("compra-mis-compras", [re.compile(r"\d+ compras?"), "Compra"], t=25, ymax=0.2)

    # Con otra forma de pantalla el teléfono ya va «acostado» sin girar: ahí no aplica.
    if not os.environ.get("PANTALLA"):
        with Paso(p, "giro-en-pago", rec):
            giro_en_pago(p)


# ---------------------------------------------------------------------------------------------------------------------
# Admin
# ---------------------------------------------------------------------------------------------------------------------
# Maquetas 110 a 121 y 136: Crear evento. Sin dato inventado: una frase corta y, a mano, un título, un recinto de la siembra y una zona.
FRASE_PARA_IA = "Concierto de Los Angeles Azules el 14 de marzo a las 8 pm, general 650 y VIP 1800"


def cerrar_teclado(p) -> None:
    """Esconde el teclado si está abierto (con «atrás» sin teclado se saldría de la pantalla)."""
    if p.teclado_visible():
        p.tecla(4)
        time.sleep(0.8)


def mover_panel_derecho(p, bajando: bool) -> None:
    """Desplaza el panel de la derecha del editor (tableta y teléfono acostado): el gesto empieza dentro del panel, sobre el botón fijo de abajo no."""
    x = int(p.W * 0.8)
    a, b = (0.62, 0.2) if bajando else (0.2, 0.62)
    sh(f"input swipe {x} {int(p.H * a)} {x} {int(p.H * b)} 600")
    time.sleep(1.1)


def escribir_bajo_etiqueta(p, etiqueta: str, texto: str) -> bool:
    """Escribe en el campo que está justo debajo de `etiqueta`, bajando hasta verlo (teléfono acostado: caben pocos campos a la vez)."""
    rotulo = p.buscar_bajando(etiqueta, max_pasos=6, exacto=True)
    if rotulo is None:
        return False
    # El campo no puede quedar en la franja de abajo (pie fijo y barra del sistema): se sube hasta que la etiqueta esté en la mitad de arriba.
    for _ in range(3):
        if rotulo.cy < 0.5 * p.H:
            break
        p.bajar(0.3)
        p.volcar()
        nuevos = p.buscar(etiqueta, exacto=True)
        if not nuevos:
            return False
        rotulo = nuevos[0]
    p.volcar()
    debajo = [c for c in p.campos() if c.t >= rotulo.t]
    if not debajo:
        return False
    return p.escribir(min(debajo, key=lambda c: c.t), texto)


def crear_evento_con_ia(p) -> None:
    """Camino «Con IA»: atajo Escribir, la frase, el borrador y sus tarjetas. Vuelve a «¿Cómo lo quieres armar?»."""
    # En el teléfono acostado los atajos de «Con IA» quedan bajo el texto: se baja hasta verlos.
    atajo = p.buscar_bajando("Escribir", max_pasos=5, exacto=True)
    if atajo is None:
        p.omitir("crear-ia-escribir", "no vi el atajo «Escribir»", p.pantallazo())
        return
    p.tocar_nodo(atajo)
    time.sleep(1.0)
    p.volcar()
    campos = p.campos()
    if not campos or not p.escribir(campos[0], FRASE_PARA_IA):
        p.omitir("crear-ia-escribir", "no pude escribir la frase", p.pantallazo())
        p.atras()
        return
    cerrar_teclado(p)
    p.captura("crear-ia-escribir", ["Tu frase", "Armar borrador"], t=15)
    if not p.tocar("Armar borrador", t=10, exacto=True):
        p.omitir("crear-borrador", "no vi el botón «Armar borrador»", p.pantallazo())
        p.atras()
        return
    p.volcar()
    if p.hay("Armando tu borrador"):
        p.captura("crear-ia-armando", ["Armando tu borrador", "Tarda unos 15 segundos"], t=5)
    if p.esperar(["Revisa el borrador", "No pude armar el borrador"], t=120) is None:
        p.omitir("crear-borrador", "el borrador no llegó en 120 s", p.pantallazo())
    elif p.hay("Revisa el borrador"):
        time.sleep(1.5)
        p.captura("crear-borrador", ["Revisa el borrador", "Arte del evento", "Datos del evento"], t=10)
        p.bajar(0.5)
        p.captura("crear-borrador-medio", ["Fecha y recinto", "Datos del evento", "Zonas y precios", "Recinto", "Categoría", "Descripción (opcional)"], t=10)
        p.al_final()
        p.captura("crear-borrador-abajo", ["Zonas y precios", "Cupo de todas las zonas", "Agregar zona", "Otras funciones"], t=10)
        p.al_inicio()
        p.atras()  # del borrador a la frase
    else:
        # El servidor no pudo armarlo (sin IA o sin señal): se fotografía el aviso en rojo, con su motivo.
        p.captura("crear-borrador-error", ["No pude armar el borrador"], t=5)
    cerrar_teclado(p)
    p.atras()  # de la frase a «¿Cómo lo quieres armar?»
    time.sleep(1)


def crear_evento_paso_a_paso(p) -> None:
    """Camino «Paso a paso»: los cuatro pasos y «Evento creado». Crea un borrador en la base desechable de esta máquina."""
    p.volcar()
    if not p.tocar_si_hay("Paso a paso"):
        if not p.tocar("Paso a paso", t=8):
            p.omitir("crear-evento-datos", "no vi «Paso a paso»", p.pantallazo())
            return
    p.captura("crear-evento-datos", ["Paso 1 de 4", "Datos del evento", "Título"], t=20)
    p.volcar()
    campos = p.campos()
    if not campos or not p.escribir(campos[0], "Concierto de prueba"):
        p.omitir("crear-evento-fecha", "no pude escribir el título", p.pantallazo())
        p.atras()
        return
    cerrar_teclado(p)
    if not p.tocar("Siguiente", t=8, exacto=True):
        p.omitir("crear-evento-fecha", "no vi «Siguiente» en el paso 1", p.pantallazo())
        return
    p.captura("crear-evento-fecha", ["Paso 2 de 4", "Fecha y recinto"], t=15)
    # El primer recinto de la siembra (sus filas dicen «N lugares»).
    # En el teléfono acostado el campo queda debajo de la fecha: se baja hasta verlo.
    campo_recinto = p.buscar_bajando("Elegir recinto", max_pasos=4)
    if campo_recinto is not None:
        p.tocar_nodo(campo_recinto)
        time.sleep(1.2)
        p.volcar()
        filas = p.buscar(re.compile(r"lugares"), ymin=0.2)
        if filas:
            p.tocar_nodo(filas[0])
            time.sleep(1.0)
    # Con el recinto elegido, el enlace al mapa queda debajo: se baja hasta verlo.
    p.buscar_bajando(re.compile(r"mapa del recinto"), max_pasos=4)
    p.captura("crear-evento-fecha-recinto", ["Ver o editar el mapa del recinto", "Crear el mapa del recinto", "Elegir recinto"], t=10)
    if not p.tocar("Siguiente", t=8, exacto=True):
        p.omitir("crear-evento-zonas", "no vi «Siguiente» en el paso 2", p.pantallazo())
        return
    p.captura("crear-evento-zonas", ["Paso 3 de 4", "Zonas y precios"], t=15)
    p.volcar()
    campos = p.campos()
    if os.environ.get("PANTALLA") == "telefono-h" or float(os.environ.get("LETRA") or 1) >= 1.6:
        # Teléfono acostado o letra al doble: el precio y el cupo quedan debajo del nombre, fuera de la primera pantalla.
        if escribir_bajo_etiqueta(p, "Precio (MXN)", "500"):
            escribir_bajo_etiqueta(p, "Cupo", "100")
        cerrar_teclado(p)
        p.al_inicio(max_pasos=10)
    elif len(campos) >= 3:
        p.escribir(campos[1], "500")
        # Al escribir el precio puede aparecer un aviso y mover los campos: se vuelve a leer la pantalla antes del cupo.
        p.volcar()
        campos = p.campos()
        if len(campos) >= 3:
            p.escribir(campos[2], "100")
        cerrar_teclado(p)
    p.captura("crear-evento-zonas-llenas", ["Paso 3 de 4", "Zonas y precios"], t=10)
    # Si venía armado de la IA, otra zona (VIP) puede quedar sin cupo: «Repartir el aforo del recinto» se lo da, como haría la persona.
    p.volcar()
    if p.buscar("Sin cupo"):
        p.al_final()
        if p.tocar_si_hay("Repartir el aforo del recinto"):
            time.sleep(1.2)
            cerrar_teclado(p)
            p.al_inicio()
    if p.tocar("Siguiente", t=8, exacto=True):
        time.sleep(1)
        p.volcar()
        if p.buscar("no tiene cupo"):  # la segunda zona llegó sin cupo y el aviso la abrió: se le pone, como haría la persona
            escribir_bajo_etiqueta(p, "Cupo", "50")
            cerrar_teclado(p)
            p.tocar("Siguiente", t=8, exacto=True)
        p.captura("crear-evento-revisar", ["Paso 4 de 4", "Así queda"], t=15)
        if p.tocar("Crear evento", t=8, exacto=True):
            p.captura("crear-evento-creado", ["Evento creado", "Quedó como borrador"], t=90, extra_espera=2)
            p.volcar()
            if not p.tocar_si_hay("Cerrar", campo="desc"):
                p.atras()
            time.sleep(1)
        else:
            p.omitir("crear-evento-creado", "no vi «Crear evento» en el paso 4", p.pantallazo())
    else:
        p.omitir("crear-evento-revisar", "no pasé del paso 3 (falta algo en zonas)", p.pantallazo())


def abrir_gestionar(p: Pantalla, alto_chips: float) -> bool:
    """Toca la pestaña «Gestionar»; con letra al doble queda fuera, a la derecha: se desliza la fila de pestañas."""
    p.esperar(["Resumen"], t=40)
    for _ in range(4):
        p.volcar()
        if p.tocar_si_hay("Gestionar", exacto=True, ymax=alto_chips):
            return True
        fila = p.buscar("Resumen", exacto=True, ymax=alto_chips) or p.buscar("Días", exacto=True, ymax=alto_chips)
        if not fila:
            break
        y = fila[0].cy
        sh(f"input swipe {int(p.W * 0.85)} {y} {int(p.W * 0.2)} {y} 400")
        time.sleep(0.8)
    return p.tocar("Gestionar", t=10, exacto=True, ymax=alto_chips)


def admin(p: Pantalla) -> None:
    rec = lambda: volver_al_inicio(p, "admin")  # noqa: E731
    entrar(p, "admin")
    time.sleep(2)
    # Tableta horizontal: Eventos y Órdenes van en dos paneles; se desliza sobre el de la lista (a ~30 % del ancho) o sobre el del detalle
    # (a ~72 %), no sobre la raya del medio.
    dos = os.environ.get("PANTALLA") == "tablet-h"
    # Teléfono acostado (844 × 390): una sola columna con riel, pero tan bajita que cada bloque cae mucho más abajo de la pantalla.
    ph = os.environ.get("PANTALLA") == "telefono-h"
    # Teléfono acostado o letra enorme: cabe menos en pantalla, así que se baja más y los chips quedan más abajo.
    poco = ph or float(os.environ.get("LETRA") or 1) >= 1.6
    alto_chips = 0.55 if dos else 0.95 if poco else 0.4
    en_perfil = lambda: setattr(p, "x_scroll", 0.75 if (dos or ph) else None)  # noqa: E731
    en_lista = lambda: setattr(p, "x_scroll", 0.3 if dos else None)  # noqa: E731
    en_detalle = lambda: setattr(p, "x_scroll", 0.72 if dos else None)  # noqa: E731
    al_centro = lambda: setattr(p, "x_scroll", None)  # noqa: E731

    with Paso(p, "hoy", rec):
        p.captura("hoy-arriba", HOME["admin"], t=40, extra_espera=2)
        for _ in range(3 if poco else 1):
            p.bajar(0.5)
        p.captura("hoy-medio", ["Ventas de hoy", "Próximos eventos", "por venta"], t=10)
        p.al_final()
        p.captura("hoy-abajo", ["Ventas de hoy", "Próximos eventos", "por venta", "Clásico de prueba"], t=10)
        p.al_inicio()

    with Paso(p, "eventos", rec):
        pestana(p, "Eventos", ["Próximos", "Todos", "Aún no hay eventos"], t=25)
        time.sleep(1.5)
        en_lista()
        p.captura("eventos-lista", ["Próximos", "Borradores", "Todos"], t=15)
        p.bajar(0.5)
        p.captura("eventos-lista-abajo", ["Diciembre 2026", "Enero 2027", "Próximos", "Pasados", "Borradores", "Todos", "En venta"], t=10)
        p.al_inicio()
        n = p.buscar_bajando("Gala en el Foro", ymin=0.12, ymax=0.85)
        if n is None:
            raise RuntimeError("no vi «Gala en el Foro» en la lista de eventos")
        p.tocar_nodo(n)
        en_detalle()
        p.captura("evento-ficha", ["Boletos vendidos", "Resumen"], t=40, extra_espera=1.5)
        # El mapa del evento, desde la tarjeta del Resumen.
        if p.buscar_bajando("Mapa en 3D", max_pasos=4, exacto=True, ymin=0.15, ymax=0.9) and p.tocar_si_hay("Mapa en 3D", exacto=True, ymin=0.15, ymax=0.9):
            if p.esperar(["Recentrar el recinto"], t=150, campo="ambos"):
                p.guardar("evento-mapa-3d", cuadro_3d(p, t=120))
            else:
                p.omitir("evento-mapa-3d", "el 3D no terminó de dibujar", p.pantallazo())
            p.volcar()
            if not p.tocar_si_hay("Volver al evento", campo="desc"):
                p.atras()
            time.sleep(1.5)
            p.al_inicio()
        else:
            p.omitir("evento-mapa-3d", "el Resumen no trae «Mapa en 3D»", p.pantallazo())
        p.bajar(0.5)
        p.captura("evento-ficha-medio", ["Disponibles", "Ya entraron", "Cobrado por órdenes", "% vendido"], t=10)
        p.al_final()
        p.captura("evento-ficha-abajo", ["Cobrado por órdenes", "Ver", "Disponibles"], t=10)
        p.al_inicio()
        for chip, marcas in (
            ("Zonas", ["Zonas", "Las más vendidas"]),
            ("Días", ["Ventas por día", "Todavía no hay ventas"]),
            ("Dinero", ["Dinero del evento", "Cobrado a compradores"]),
            ("Gestionar", ["Editar evento", "Operación de venta", "Cupones"]),
        ):
            if p.tocar(chip, t=8, exacto=True, ymax=alto_chips):
                time.sleep(1.2)
                p.captura(f"evento-{nz(chip)}", marcas, t=15)
                if chip == "Gestionar":
                    for fila, nombre, marca in (
                        ("Acceso en vivo", "evento-acceso", ["Ya entraron", "No tienes permiso"]),
                        ("Apartados y cortesías", "evento-apartados", ["Apartados ahora", "No tienes permiso"]),
                        ("Reventa", "evento-reventa", ["A la venta", "Sin reventa"]),
                    ):
                        if p.buscar_bajando(fila, max_pasos=5, exacto=True, ymin=0.25, ymax=0.85) and p.tocar_si_hay(fila, exacto=True, ymin=0.25, ymax=0.85):
                            p.captura(nombre, marca, t=20, extra_espera=1)
                            p.volcar()
                            if not p.tocar_si_hay("Cerrar", campo="desc"):
                                p.atras()
                            time.sleep(1)
                        else:
                            p.omitir(nombre, f"no vi la fila «{fila}»", p.pantallazo())
                    for _ in range(3 if (poco or dos) else 1):
                        p.bajar(0.5)
                    p.captura("evento-gestionar-abajo", ["Cupones", "Promotores", "Estado de cuenta", "Exportar", "Meta de ventas"], t=10)
            else:
                p.omitir(f"evento-{nz(chip)}", f"no vi el chip «{chip}»", p.pantallazo())
        p.volcar()
        al_centro()
        if not p.tocar_si_hay("Volver", campo="desc"):
            p.atras()
        time.sleep(1)

    with Paso(p, "crear-evento", rec):
        pestana(p, "Eventos", ["Próximos", "Todos"], t=20)
        en_lista()
        p.al_inicio(max_pasos=10 if poco else 3)
        al_centro()
        if p.tocar("Crear", t=8, exacto=True, ymax=0.3):
            p.captura("crear-evento", ["¿Cómo lo quieres armar?", "Paso a paso", "Con IA"], t=20)
            crear_evento_con_ia(p)
            crear_evento_paso_a_paso(p)
        else:
            p.omitir("crear-evento", "no vi el botón «Crear»", p.pantallazo())

    with Paso(p, "editar-evento", rec):
        volver_al_inicio(p, "admin")
        pestana(p, "Eventos", ["Próximos", "Todos"], t=20)
        en_lista()
        p.al_inicio(max_pasos=10 if poco else 3)
        n = p.buscar_bajando("Gala en el Foro", ymin=0.12, ymax=0.85)
        al_centro()
        if n is None:
            p.omitir("editar-evento", "no vi «Gala en el Foro» en la lista de eventos", p.pantallazo())
        else:
            p.tocar_nodo(n)
            if abrir_gestionar(p, alto_chips) and p.tocar("Editar evento", t=15):
                # Maquetas 50 y 51: tarjeta del evento, publicación con su anillo, filas de «Evento», «Venta» y «Más».
                p.captura("editar-evento", ["Revisar y publicar", "Ver la revisión", "Publicación", "Revisión del evento"], t=30, extra_espera=1.5)
                for _ in range(5 if poco else 2):
                    p.bajar(0.6)
                p.captura("editar-evento-abajo", ["Duplicar evento", "Cancelar evento", "Canales de venta", "Tipos de comprador"], t=10)
                p.al_inicio()
                # Fechas del evento: la lista, una fecha y «Agregar fechas». Solo se mira.
                # La fila vive en «Gestionar», una pantalla antes.
                p.atras()
                time.sleep(1.5)
                abrir_gestionar(p, alto_chips)
                en_detalle()
                p.buscar_bajando("Fechas", max_pasos=8 if poco else 3, exacto=True, ymin=0.2, ymax=0.85)
                p.volcar()
                if p.tocar_si_hay("Fechas", exacto=True):
                    p.captura("fechas", ["Agregar fechas"], t=25, extra_espera=1.5)
                    if p.tocar_si_hay("Agregar fechas", exacto=True):
                        p.captura("fechas-agregar", ["Otra fecha"], t=10, extra_espera=1)
                        p.atras()
                        time.sleep(1)
                    p.volcar()
                    una = p.buscar(re.compile(r"\d de \d|lugares$"), ymin=0.25, ymax=0.88)
                    if una:
                        p.tocar_nodo(una[-1])
                        p.captura("fechas-una", ["Abren puertas", "Editar evento"], t=10, extra_espera=1)
                        p.atras()
                        time.sleep(1)
                    p.atras()
                    time.sleep(1)
                    p.al_inicio()
                else:
                    p.omitir("fechas", "no vi la fila «Fechas»", p.pantallazo())
                abrir_gestionar(p, alto_chips)
                p.tocar("Editar evento", t=10)
                time.sleep(1.5)
                al_centro()
                p.buscar_bajando(["Revisar y publicar", "Ver la revisión"], max_pasos=4 if poco else 3, ymin=0.2, ymax=0.88)
                # Maqueta 52: la hoja de la lista de comprobación.
                p.volcar()
                if p.tocar_si_hay("Revisar y publicar") or p.tocar_si_hay("Ver la revisión"):
                    p.captura("publicar-evento", ["puntos en orden", "Publicar evento", "Publicación"], t=25, extra_espera=1.0)
                    p.atras()
                    time.sleep(1)
                else:
                    p.omitir("publicar-evento", "no vi el botón de revisar y publicar", p.pantallazo())
            else:
                p.omitir("editar-evento", "no llegué a «Editar evento» desde Gestionar", p.pantallazo())

    with Paso(p, "ordenes", rec):
        volver_al_inicio(p, "admin")
        pestana(p, "Ventas", ["Últimas ventas", "ORD-", "No hay ventas así", "Todavía no hay ventas"], t=30)
        time.sleep(1.5)
        p.captura("ordenes-lista", ["Últimas ventas", "ORD-", "No hay ventas así", "Todavía no hay ventas"], t=15)
        p.bajar(0.5)
        p.captura("ordenes-lista-abajo", ["Ver más ventas", "Últimas ventas", "ORD"], t=10)
        p.al_inicio()
        p.volcar()
        # Filtros en dos renglones (nuevo): se abre el de estado para verlo.
        if p.tocar_si_hay("Estado", exacto=True, ymin=0.08, ymax=0.4):
            time.sleep(1.2)
            p.captura("ordenes-filtro-estado", ["Completada", "Pagada", "Pendiente", "Reembolsada", "Todos"], t=10)
            p.atras()
            time.sleep(1)
        p.volcar()
        fila = p.buscar(re.compile(r"ORD-|CI-ORD"), ymin=0.3, ymax=0.97 if poco else 0.9)
        for _ in range(3 if poco else 1):  # acostado, el folio de la primera orden queda debajo del doblez
            if fila:
                break
            p.bajar(0.35)
            p.volcar()
            fila = p.buscar(re.compile(r"ORD-|CI-ORD"), ymin=0.3, ymax=0.97 if poco else 0.9)
        if fila:
            p.tocar_nodo(fila[0])
            p.captura("orden-detalle", ["Boletos de la orden", "Método de pago", "Subtotal", "Copiar"], t=25, extra_espera=1)
            p.atras()
            time.sleep(1)
        else:
            p.omitir("orden-detalle", "no vi una fila de orden (folio ORD-)", p.pantallazo())
        for seccion, marcas in (("Reembolsos", ["Por cerrar", "Nada por cerrar"]), ("Clientes", ["Nombre, correo o folio", "Más recientes"])):
            p.volcar()
            if p.tocar_si_hay(seccion, exacto=True, ymax=0.3):
                time.sleep(1.2)
                p.captura(f"ordenes-{nz(seccion)}", marcas, t=20)
        p.volcar()
        p.tocar_si_hay("Todas", exacto=True, ymax=0.3)

    with Paso(p, "reportes", rec):
        pestana(p, "Reportes", ["Por canal", "Ventas netas", "Ventas brutas"], t=40)
        time.sleep(2)
        p.captura("reportes", ["Ventas brutas", "Por canal", "Todavía no hay ventas", "30 días"], t=15)
        for _ in range(3 if poco else 1):
            p.bajar(0.5)
        p.captura("reportes-medio", ["Ocupación por evento", "Por canal", "Cupones"], t=10)
        p.al_final()
        p.captura("reportes-abajo", ["Ocupación por evento", "Exportar CSV", "Cupones", "Por canal"], t=10)
        p.al_inicio()
        for seccion, marcas in (("Cuentas", ["Neto a pagar", "Pagos por hacer"]), ("Conciliación", ["Todo cuadra", "Hay diferencias"])):
            p.volcar()
            if p.tocar_si_hay(seccion, exacto=True, ymax=0.3):
                time.sleep(1.5)
                p.captura(f"reportes-{nz(seccion)}", marcas, t=20)

    with Paso(p, "mas", rec):
        rec()
        abrir_mas(p)
        en_perfil()
        p.captura("mas", ["Clientes", "Tu cuenta y ajustes"], t=10)
        p.al_final()
        p.captura("mas-abajo", ["Tu cuenta y ajustes", "Cambiar de perfil"], t=10)
        p.al_inicio()

    with Paso(p, "perfil", rec):
        abrir_modulo(p, "Tu cuenta y ajustes")
        en_perfil()
        p.captura("perfil", ["Cambiar de perfil", "Mi cuenta"], t=20)
        p.al_final()
        p.captura("perfil-abajo", ["Cerrar sesión", "Legal", "Ayuda"], t=10)
        p.atras()
        time.sleep(1)

    with Paso(p, "equipo", rec):
        abrir_modulo(p, "Equipo")
        p.captura("equipo", ["Activos ·", "Invitar a una persona"], t=25)
        p.tocar_si_hay("Listo")
        time.sleep(1)
        p.volcar()
        if not p.buscar("Tu cuenta y ajustes"):
            p.atras()

    # Comisiones e IVA: el simulador, los conceptos, un concepto y las tasas. Solo se mira.
    with Paso(p, "cobros", rec):
        abrir_modulo(p, "Comisiones e IVA")
        p.captura("cobros", ["Paga el comprador"], t=30, extra_espera=1.5)
        # El simulador también dice «Cargo por servicio»: la fila que se toca es la última, bajo «Al comprador».
        p.buscar_bajando("Al comprador", ymin=0.12, ymax=0.6)
        filas = p.buscar("Cargo por servicio", ymin=0.12, ymax=0.88)
        if filas:
            p.tocar_nodo(filas[-1])
            if ph:
                p.bajar(0.4)
            p.captura("cobros-concepto", ["Cómo se cobra", "Dónde aplica"], t=10, extra_espera=1.5)
            p.atras()
            time.sleep(1)
        if p.buscar_bajando("Cambiar tasas", ymin=0.12, ymax=0.88, exacto=True) is not None:
            p.captura("cobros-tasas", ["Cambiar tasas"], t=8)
            if p.tocar_si_hay("Cambiar tasas", exacto=True):
                p.captura("cobros-tasas-hoja", ["IVA de los cargos"], t=10, extra_espera=1)
                p.atras()
                time.sleep(1)
        p.atras()
        time.sleep(1)

    # Pagos a organizadores y a quien revendió. Solo se mira: no se marca ninguno.
    with Paso(p, "pagos", rec):
        abrir_modulo(p, "Pagos")
        p.captura("pagos", ["Ya pagado", "Nada por pagar"], t=30, extra_espera=1.5)
        if p.tocar_si_hay("Pendiente", exacto=True):
            p.captura("pagos-detalle", ["Se le paga"], t=10, extra_espera=1)
            p.atras()
            time.sleep(1)
        if p.tocar_si_hay("Reventa", exacto=True):
            p.captura("pagos-reventa", ["Por depositar", "Nada por pagar"], t=20, extra_espera=1.5)
            if p.tocar_si_hay("Por pagar", exacto=True, ymin=0.45):
                p.captura("pagos-reventa-detalle", ["Se le deposita"], t=10, extra_espera=1)
                p.atras()
                time.sleep(1)
        p.atras()
        time.sleep(1)

    # Mensajes: lo que espera respuesta y una conversación abierta. Solo se mira: no se envía nada.
    with Paso(p, "mensajes", rec):
        abrir_modulo(p, "Mensajes")
        p.captura("mensajes", ["abrimos puertas", "Estás al día"], t=30, extra_espera=1.5)
        if p.tocar_si_hay("abrimos puertas"):
            p.captura("mensajes-conversacion", ["Tu respuesta", "Escribe tu respuesta"], t=20, extra_espera=1.5)
            p.atras()
            time.sleep(1)
        p.atras()
        time.sleep(1)

    # Cajas: las abiertas, las ventas sin red, un corte y las reglas. Solo se mira: no se atiende ni se guarda nada.
    with Paso(p, "cajas", rec):
        abrir_modulo(p, "Cajas")
        p.captura("cajas", ["Cortes de caja", "Reglas del corte", "Vendido en"], t=30, extra_espera=1.5)
        if p.tocar_si_hay("sin red por revisar"):
            p.captura("cajas-sin-red", ["Ya la atendí"], t=10, extra_espera=1)
            p.atras()
            time.sleep(1)
        for fila, nombre, espera in (("Cuadró", "cajas-corte", "Cuenta del efectivo"), ("Pedir PIN si la diferencia pasa de", "cajas-reglas", "Guardar cambios")):
            if p.buscar_bajando(fila, ymin=0.12, ymax=0.88) is not None and p.tocar_si_hay(fila, exacto=True):
                p.captura(nombre, [espera], t=10, extra_espera=1)
                p.atras()
                time.sleep(1)
        p.atras()
        time.sleep(1)

    # Marca y tienda, Artistas, Promotores y Abonos. Solo se mira: no se guarda, no se borra ni se da acceso a nadie.
    with Paso(p, "marca", rec):
        abrir_modulo(p, "Marca y tienda")
        p.captura("marca", ["Guardar cambios", "Identidad"], t=30, extra_espera=1.5)
        p.buscar_bajando(["WhatsApp", "Teléfono", "Correo"], ymin=0.2, ymax=0.85)
        p.captura("marca-abajo", ["WhatsApp", "Teléfono", "Correo"], t=8)
        p.atras()
        time.sleep(1)
    with Paso(p, "artistas", rec):
        abrir_modulo(p, "Artistas")
        p.captura("artistas", ["Buscar por nombre o género", "Todavía no hay artistas", "Nuevo artista"], t=30, extra_espera=1.5)
        if p.tocar_si_hay("Banda de Prueba", exacto=True):
            p.captura("artistas-ficha", ["Biografía", "Guardar cambios"], t=10, extra_espera=1.5)
            p.atras()
            time.sleep(1)
        p.atras()
        time.sleep(1)
    with Paso(p, "promotores", rec):
        abrir_modulo(p, "Promotores")
        p.captura("promotores", ["Concierto de Prueba 2026", "Noche Indie"], t=30, extra_espera=1.5)
        if p.tocar_si_hay("Concierto de Prueba 2026", exacto=True):
            p.captura("promotores-evento", ["promotor"], t=15, extra_espera=1.5)
            p.atras()
            time.sleep(1)
        p.atras()
        time.sleep(1)
    with Paso(p, "abonos", rec):
        abrir_modulo(p, "Abonos")
        p.captura("abonos", ["Crear abono"], t=30, extra_espera=1.5)
        if p.tocar_si_hay("Membresías", exacto=True):
            p.captura("membresias", ["Crear plan", "Dar de alta a un socio"], t=15, extra_espera=1.5)
        p.atras()
        time.sleep(1)

    # Facturación: la lista, los datos fiscales y elegir la orden. Solo se mira: nunca se timbra.
    with Paso(p, "facturacion", rec):
        abrir_modulo(p, "Facturación")
        p.captura("facturacion", ["Comprobantes", "Faltan tus datos fiscales"], t=30, extra_espera=1.5)
        for boton, nombre, espera in (
            ("Editar datos fiscales", "facturacion-datos", "Razón social"),
            ("Agregar datos fiscales", "facturacion-datos", "Razón social"),
            ("Facturar una orden", "facturacion-elegir-orden", "Buscar orden"),
        ):
            if p.tocar_si_hay(boton, exacto=True):
                p.captura(nombre, [espera], t=10, extra_espera=2)
                p.atras()
                time.sleep(1)
        p.atras()
        time.sleep(1)

    with Paso(p, "recintos", rec):
        abrir_modulo(p, "Recintos")
        # La lista (maquetas 122 y 137): en tableta horizontal y teléfono acostado trae ya la ficha del primer recinto a la derecha;
        # se desliza sobre ese panel (el de la ficha), no sobre la lista.
        p.x_scroll = 0.72 if (dos or ph) else None
        p.captura("recintos-lista", ["Nuevo recinto", "recinto", "Buscar"], t=40, extra_espera=1.5)
        p.volcar()
        fila = p.buscar("Foro Central")
        if not fila:
            fila = [x for x in p.visibles() if x.clickable and x.cy > 0.2 * p.H and x.cy < 0.9 * p.H and "recinto" not in nz(x.etiqueta)[:12]]
        if fila:
            p.tocar_nodo(fila[0])
            # La ficha del recinto (maquetas 123 y 137): su plano, «Ver plano» y «Ver en 3D», las cifras y los eventos.
            p.captura("recinto-ficha", ["Ver plano", "Armar el mapa", "Publicado", "Sin mapa"], t=40, extra_espera=2)
            p.bajar(0.5)
            p.captura("recinto-ficha-abajo", ["Eventos aquí", "El mapa", "Ningún evento próximo"], t=10)
            ver_plano = p.buscar_bajando("Ver plano", ymin=0.1)
            if ver_plano is None:
                p.al_inicio()
                time.sleep(1)
                ver_plano = p.buscar_bajando("Ver plano", ymin=0.1)
            if ver_plano is not None:
                p.tocar_nodo(ver_plano)
                p.x_scroll = None
                p.captura("recinto-editor", ["Editar con IA", "Más acciones", "Deshacer"], t=90, extra_espera=2)
                # Una zona elegida (maqueta 131): las demás se apagan y salen «Cambiar nombre», «Color» y «Nivel y protección».
                zona_kw = {"xmin": 0.62} if (dos or ph) else {"ymin": 0.55}
                if p.tocar("Platea", t=6, **zona_kw):
                    # Con cinco zonas la tarjeta de la elegida queda bajo la lista: el panel de la derecha se baja para verla entera.
                    if dos or ph:
                        mover_panel_derecho(p, True)
                    p.captura("recinto-zona", ["Cambiar nombre", "Color", "Nivel y protección"], t=10, extra_espera=1)
                    if dos or ph:
                        mover_panel_derecho(p, False)
                    p.tocar_si_hay("Platea", **zona_kw)
                    time.sleep(1)
                # Una zona de pie (Pista general): dice «40 de pie», no un cero (en teléfono de pie sus fichas se desplazan: solo si se alcanza).
                p.volcar()
                if (dos or ph) and p.tocar_si_hay("Pista general", **zona_kw):
                    time.sleep(1)
                    if dos or ph:
                        mover_panel_derecho(p, True)  # la tarjeta de la elegida queda bajo la lista: se baja para verla entera
                    p.captura("recinto-zona-pie", ["De pie", "Cambiar nombre", "Color"], t=10, extra_espera=1)
                    if dos or ph:
                        mover_panel_derecho(p, False)
                    p.tocar_si_hay("Pista general", **zona_kw)
                    time.sleep(1)
                if p.tocar("Más acciones", t=8, campo="desc"):
                    p.captura("recinto-mas-acciones", ["Ver en 3D", "Bloquear lugares", "Publicación"], t=10)
                    if p.tocar("Armar otro mapa", t=8):
                        p.captura("recinto-armar-mapa", ["Otro mapa", "Desde una plantilla", "Descríbelo con IA"], t=15)
                        if p.tocar_si_hay("Descríbelo con IA"):
                            p.captura("recinto-describir", ["Describe la sala", "Crear con IA", "Ejemplos"], t=15)
                            p.atras()
                            time.sleep(1)
                        if p.tocar_si_hay("Foto o PDF de un plano"):
                            p.captura("recinto-plano-elegir", ["Desde un plano", "Tomar foto", "Elegir de la galería"], t=15)
                            p.atras()
                            time.sleep(1)
                        if p.tocar("Desde una plantilla", t=8):
                            p.captura("recinto-plantilla", ["Plantilla", "Ver cómo queda", "Teatro"], t=15)
                            if p.tocar("Ver cómo queda", t=8):
                                # La propuesta en vista previa: el servidor no guarda nada hasta que se confirma.
                                p.captura("recinto-propuesta", ["Usar y guardar", "Descartar", "Propuesta"], t=90, extra_espera=2)
                                p.tocar_si_hay("Descartar")
                                time.sleep(1.5)
                    else:
                        p.atras()
                if p.tocar("Más acciones", t=8, campo="desc"):
                    if p.tocar("Ver en 3D", t=8):
                        ok3d = p.esperar("Recentrar el recinto", t=150, campo="desc")
                        if ok3d:
                            p.esperar_que_no("Cargando el recinto en 3D", t=60, campo="desc")
                            time.sleep(4)
                            sonda_3d(p, "recinto-3d")
                        png = p.pantallazo()
                        negro = p.negro(png)
                        if p.hay("No pudimos abrir el 3D"):
                            p.omitir("recinto-3d", "la app dice «No pudimos abrir el 3D»", png)
                        elif not ok3d:
                            p.omitir("recinto-3d", "nunca apareció «Recentrar el recinto»", png)
                        elif negro is not None and negro > 0.93:
                            p.omitir("recinto-3d", f"el lienzo 3D salió NEGRO ({negro:.0%})", png)
                        else:
                            p.guardar("recinto-3d", png)
                        p.atras()
                        time.sleep(1)
                # Bloquear lugares (maquetas 133 y 134): primero el evento, luego el plano con la selección y el motivo.
                if p.tocar("Más acciones", t=8, campo="desc") and p.tocar("Bloquear lugares", t=8):
                    p.captura("recinto-bloquear-evento", ["¿De qué evento?", "Sin eventos vigentes", "Bloquear lugares", "Bloqueados"], t=40, extra_espera=1.5)
                    p.volcar()
                    hay_evento = [x for x in p.visibles() if x.clickable and "evento" not in nz(x.etiqueta)[:6] and 0.2 * p.H < x.cy < 0.8 * p.H]
                    if p.hay("¿De qué evento?") and hay_evento:
                        p.tocar_nodo(hay_evento[0])
                        p.captura("recinto-bloquear", ["Bloqueados (", "Bloquear lugares", "Toca en el mapa"], t=40, extra_espera=2)
                    p.atras()
                    time.sleep(1)
            else:
                p.x_scroll = None
                p.omitir("recinto-editor", "no vi «Ver plano» en la ficha", p.pantallazo())
            # Pantalla de «Nuevo recinto» (solo el formulario: no se crea nada).
            if p.tocar_si_hay("Nuevo recinto"):
                p.captura("recinto-nuevo", ["Nuevo recinto", "Nombre del recinto", "Crear recinto"], t=15)
                p.atras()
                time.sleep(1)
        else:
            p.omitir("recinto-editor", "no vi ningún recinto en la lista", p.pantallazo())
        al_centro()

    # Lo mismo en Noche (Más → Tu cuenta y ajustes → Apariencia → «Oscura»): Crear evento, la lista y la ficha de recintos y el plano.
    with Paso(p, "noche-admin", rec):
        rec()
        abrir_modulo(p, "Tu cuenta y ajustes")
        en_perfil()
        n = p.buscar_bajando("Apariencia", ymin=0.1)
        if n is None:
            raise RuntimeError("no vi la fila «Apariencia»")
        p.tocar_nodo(n)
        time.sleep(1.2)
        if p.tocar("Oscura", t=8, exacto=True) is None:
            raise RuntimeError("no vi la opción «Oscura»")
        time.sleep(2)
        p.volcar()
        if p.hay("Fondo oscuro"):
            p.atras()
        time.sleep(1)
        pestana(p, "Eventos", ["Próximos", "Todos"], t=20)
        en_lista()
        p.al_inicio(max_pasos=10 if poco else 3)
        al_centro()
        if p.tocar("Crear", t=8, exacto=True, ymax=0.3):
            p.captura("noche-crear-evento", ["¿Cómo lo quieres armar?", "Paso a paso", "Con IA"], t=20)
            p.atras()
            time.sleep(1)
        abrir_modulo(p, "Recintos")
        p.x_scroll = 0.72 if (dos or ph) else None
        p.captura("noche-recintos-lista", ["Nuevo recinto", "recinto", "Buscar"], t=40, extra_espera=1.5)
        p.volcar()
        fila = p.buscar("Foro Central")
        if fila:
            p.tocar_nodo(fila[0])
            p.captura("noche-recinto-ficha", ["Ver plano", "Publicado", "Sin mapa"], t=40, extra_espera=2)
            ver_plano = p.buscar_bajando("Ver plano", ymin=0.1)
            if ver_plano is not None:
                p.tocar_nodo(ver_plano)
                p.x_scroll = None
                p.captura("noche-recinto-editor", ["Editar con IA", "Más acciones", "Deshacer"], t=90, extra_espera=2)
                zona_kw = {"xmin": 0.62} if (dos or ph) else {"ymin": 0.55}
                if p.tocar("Platea", t=6, **zona_kw):
                    if dos or ph:
                        mover_panel_derecho(p, True)
                    p.captura("noche-recinto-zona", ["Cambiar nombre", "Color", "Nivel y protección"], t=10, extra_espera=1)
        al_centro()


# ---------------------------------------------------------------------------------------------------------------------
# Gerente de recinto y Finanzas: la misma app de administración con menos módulos (packages/shared/src/modulos-por-perfil.ts)
# ---------------------------------------------------------------------------------------------------------------------
def modulos_exactos(p: Pantalla, si: list, no: list) -> None:
    """«modulos» solo se guarda si la barra trae justo lo de este perfil; si sobra o falta algo, el perfil sale en rojo."""
    p.volcar()
    # Acostado o en tableta la barra es el riel de la izquierda y el nombre va en la descripción.
    en_barra = lambda x: p.buscar(x, exacto=True, **BARRA) or p.buscar(x, exacto=True, xmax=0.2, campo="desc")  # noqa: E731
    faltan = [x for x in si if not en_barra(x)]
    sobran = [x for x in no if en_barra(x)]
    if faltan or sobran:
        p.omitir("modulos", f"en la barra faltan {faltan} y sobran {sobran}", p.pantallazo())
    else:
        p.guardar("modulos", p.pantallazo())


def reportes_y_perfil(p: Pantalla, rec, en_barra: bool) -> None:
    with Paso(p, "reportes", rec):
        if en_barra:
            pestana(p, "Reportes", ["Por canal", "Ventas netas", "Ocupación por evento"], t=40)
        else:
            abrir_modulo(p, "Reportes")
        time.sleep(1.5)
        p.captura("reportes", ["Por canal", "Ventas netas", "Ventas brutas", "Ocupación por evento"], t=20)
        p.al_final()
        p.captura("reportes-abajo", ["Embudo de venta", "Exportar CSV", "Ocupación por evento"], t=10)
        p.al_inicio()
    with Paso(p, "mas", rec):
        rec()
        abrir_mas(p)
        p.captura("mas", ["Favoritos", "Comisiones e IVA", "Tu cuenta y ajustes"], t=20)
    with Paso(p, "perfil", rec):
        abrir_modulo(p, "Tu cuenta y ajustes")
        p.esperar(["Cambiar de perfil", "Mi cuenta"], t=20)
        if p.hay("Mis boletos"):
            p.omitir("perfil", "«Mis boletos» sale en un perfil de trabajo", p.pantallazo())
        else:
            p.captura("perfil", ["Cambiar de perfil", "Mi cuenta"], t=10)
        p.al_final()
        p.captura("perfil-abajo", ["Cerrar sesión", "Legal", "Ayuda"], t=10)
        p.al_inicio()


def gerente(p: Pantalla) -> None:
    rec = lambda: volver_al_inicio(p, "gerente")  # noqa: E731
    entrar(p, "gerente")
    time.sleep(2)
    p.captura("hoy", HOME["gerente"], t=40, extra_espera=2)
    modulos_exactos(p, ["Hoy", "Eventos", "Reportes", "Módulos"], ["Ventas", "Vender", "Boletos", "Mis boletos"])
    with Paso(p, "eventos", rec):
        pestana(p, "Eventos", ["Próximos", "Todos", "Aún no hay eventos"], t=30)
        p.captura("eventos-lista", ["Próximos", "Todos"], t=15, extra_espera=1.5)
        n = p.buscar_bajando("Gala en el Foro", ymin=0.12, ymax=0.85)
        if n is None:
            raise RuntimeError("no vi «Gala en el Foro» en la lista de eventos")
        p.tocar_nodo(n)
        p.captura("evento-ficha", ["Boletos vendidos", "Resumen"], t=40, extra_espera=1.5)
        p.volcar()
        for ajeno in ("Gestionar", "Ver órdenes"):
            if p.hay(ajeno):
                p.omitir(f"evento-{nz(ajeno)}", f"«{ajeno}» sale para el gerente", p.pantallazo())
        p.al_final()
        p.captura("evento-ficha-abajo", ["Cobrado por órdenes", "Disponibles", "% vendido"], t=10)
        if p.tocar("Zonas", t=8, exacto=True):
            p.captura("evento-zonas", ["Zonas", "Las más vendidas"], t=15, extra_espera=1)
        p.atras()
        time.sleep(1)
    reportes_y_perfil(p, rec, en_barra=True)
    with Paso(p, "recintos", rec):
        abrir_modulo(p, "Recintos")
        p.captura("recintos-lista", ["Nuevo recinto", "recinto", "Buscar"], t=40, extra_espera=1.5)
        if p.tocar("Foro Central", t=10) is None:
            raise RuntimeError("no vi «Foro Central»")
        p.captura("recinto-ficha", ["Ver plano", "Ver en 3D", "Publicado"], t=40, extra_espera=2)
        n = p.buscar_bajando("Ver en 3D", ymin=0.1)
        if n is None:
            raise RuntimeError("no vi «Ver en 3D» en la ficha del recinto")
        p.tocar_nodo(n)
        listo = p.esperar("Recentrar el recinto", t=150, campo="desc")
        if listo:
            p.esperar_que_no("Cargando el recinto en 3D", t=60, campo="desc")
            time.sleep(4)
        png = p.pantallazo()
        negro = p.negro(png)
        if not p.en_app():
            p.omitir("recinto-3d", "abrir el 3D sacó de la app", png)
        elif not listo or (negro is not None and negro > 0.93):
            p.omitir("recinto-3d", "el 3D no abrió o salió negro", png)
        else:
            p.guardar("recinto-3d", png)
        p.atras()


def finanzas(p: Pantalla) -> None:
    rec = lambda: volver_al_inicio(p, "finanzas")  # noqa: E731
    entrar(p, "finanzas")
    time.sleep(2)
    p.captura("hoy", HOME["finanzas"], t=40, extra_espera=2)
    modulos_exactos(p, ["Hoy", "Ventas", "Reportes", "Módulos"], ["Eventos", "Vender", "Boletos", "Mis boletos"])
    with Paso(p, "ordenes", rec):
        pestana(p, "Ventas", ["Últimas ventas", "ORD-", "No hay ventas así"], t=30)
        p.captura("ordenes-lista", ["Últimas ventas", "ORD-", "No hay ventas así"], t=20, extra_espera=1.5)
        if p.tocar_si_hay("Reembolsos", ymax=0.4):
            p.captura("reembolsos", ["Reembolsos", "Por hacer", "No hay"], t=20, extra_espera=1.5)
    reportes_y_perfil(p, rec, en_barra=True)
    # Finanzas consulta: ni «Cambiar tasas» ni «Facturar una orden».
    for modulo, nombre, marcas, ajeno in (
        ("Comisiones e IVA", "cobros", ["Al comprador", "Tasas"], "Cambiar tasas"),
        ("Facturación", "facturacion", ["Comprobantes", "Faltan tus datos fiscales"], "Facturar una orden"),
    ):
        with Paso(p, nombre, rec):
            abrir_modulo(p, modulo)
            if not p.esperar(marcas, t=15):  # letra al doble: el simulador llena la primera pantalla
                p.buscar_bajando(marcas, max_pasos=5)
            p.captura(nombre, marcas, t=30, extra_espera=1.5)
            p.al_final()
            p.volcar()
            if p.hay(ajeno):
                p.omitir(f"{nombre}-ajeno", f"«{ajeno}» sale para Finanzas", p.pantallazo())
            p.atras()
            time.sleep(1)
    with Paso(p, "liquidaciones", rec):
        pestana(p, "Reportes", ["Por canal", "Ventas netas"], t=30)
        p.al_inicio()
        p.tocar("Cuentas", t=8, exacto=True, ymax=0.4)
        p.captura("liquidaciones", ["Neto a pagar", "Pagos por hacer"], t=20, extra_espera=1.5)


# ---------------------------------------------------------------------------------------------------------------------
# Promotor
# ---------------------------------------------------------------------------------------------------------------------
def promotor(p: Pantalla) -> None:
    rec = lambda: volver_al_inicio(p, "promotor")  # noqa: E731
    entrar(p, "promotor")
    time.sleep(2)

    with Paso(p, "ventas", rec):
        p.captura("ventas-arriba", ["Ingreso de boletos", "Cobrado por órdenes", "Ventas por día", "Aún no tienes eventos"], t=40, extra_espera=2)
        p.bajar(0.5)
        p.captura("ventas-medio", ["Ventas por día", "Ritmo de venta", "Por zona", "Disponibles"], t=10)
        p.bajar(0.5)
        p.captura("ventas-medio-2", ["Por tipo de comprador", "Por zona", "Ritmo de venta"], t=10)
        if p.buscar_bajando("Lo que queda por vender", max_pasos=10, exacto=True, ymin=0.12, ymax=0.5):
            p.captura("ventas-por-vender", ["Lo que queda por vender"], t=8, extra_espera=1)
        else:
            p.omitir("ventas-por-vender", "no vi «Lo que queda por vender» (evento agotado)", p.pantallazo())
        p.al_final()
        p.captura("ventas-abajo", ["Estado de cuenta", "Ventas en CSV", "Compartir evento", "Por zona"], t=10)
        p.al_inicio()
        # selector de evento
        p.volcar()
        sel = p.buscar(re.compile(r"\d+ de \d+ eventos"))
        if sel:
            p.tocar_nodo(sel[0])
            p.captura("ventas-elegir-evento", ["Elige un evento"], t=12)
            p.atras()

    with Paso(p, "entradas", rec):
        pestana(p, "Entradas", ["Han entrado", "Última hora", "Por entrar", "Todavía no hay boletos vendidos"], t=30)
        time.sleep(1.5)
        p.captura("entradas", ["Han entrado", "Última hora", "Por entrar", "Todavía no hay boletos vendidos"], t=15)
        p.bajar(0.5)
        p.captura("entradas-abajo", ["Puerta por día", "Entraron", "Por entrar", "Última hora"], t=10)

    with Paso(p, "perfil", rec):
        pestana(p, "Perfil", ["Cambiar de perfil", "Cerrar sesión", "Mi cuenta"], t=20)
        p.captura("perfil", ["Eventos", "Cambiar de perfil", "Mi cuenta"], t=10)
        p.al_final()
        p.captura("perfil-abajo", ["Cerrar sesión", "Legal", "Ayuda"], t=10)
        p.al_inicio()

    with Paso(p, "sala", rec):
        # Perfil › Con Black Ticket › Sala (nuevo): elegir evento, conversaciones, nueva conversación.
        # Acostado el Perfil va en dos columnas y las filas están en la derecha.
        p.x_scroll = 0.75 if os.environ.get("PANTALLA") == "telefono-h" else None
        n = p.buscar_bajando("Escribe al equipo y sigue tus conversaciones", ymin=0.1)
        p.x_scroll = None
        if n is None:
            p.omitir("sala", "no vi la fila «Sala» de «Con Black Ticket» en el Perfil", p.pantallazo())
        else:
            p.captura("perfil-con-black-ticket", ["Con Black Ticket", "Accesos"], t=8)
            p.tocar_nodo(n)
            p.captura("sala", ["¿De qué evento es la conversación?", "Abiertas"], t=40, extra_espera=1.5)
            p.volcar()
            if p.hay("¿De qué evento es la conversación?"):
                ev = p.buscar(["Función de hoy", "Concierto de Prueba", "Noche Indie"], ymin=0.3)
                if ev:
                    p.tocar_nodo(ev[0])
                    p.captura("sala-conversaciones", ["Abiertas", "Resueltas", "Nueva conversación", "Todavía no hay"], t=40, extra_espera=1)
            p.volcar()
            if p.tocar_si_hay("Nueva conversación"):
                p.captura("sala-nueva", ["Cuéntanos qué necesitas", "Abrir conversación"], t=15)
                p.volcar()
                if not p.tocar_si_hay("Volver a la lista"):
                    p.atras()
                time.sleep(1)
            p.atras()
            time.sleep(1)
            p.volcar()
            if p.hay(["Abiertas", "¿De qué evento"]):
                p.atras()
                time.sleep(1)

    with Paso(p, "accesos", rec):
        p.volcar()
        p.x_scroll = 0.75 if os.environ.get("PANTALLA") == "telefono-h" else None
        n = p.buscar_bajando("Sucursales y contraseñas de tu organización", ymin=0.1)
        p.x_scroll = None
        if n is None:
            p.omitir("accesos", "no vi la fila «Accesos» de «Con Black Ticket» en el Perfil", p.pantallazo())
        else:
            p.tocar_nodo(n)
            p.captura("accesos", ["Sucursales y contraseñas", "Buscar sucursal o usuario", "Ninguna cuenta coincide"], t=40, extra_espera=1.5)
            p.bajar(0.5)
            p.captura("accesos-abajo", ["Sucursales y contraseñas", "Deshabilitar", "Habilitar", "Todavía no entra"], t=10)
            p.atras()
            time.sleep(1)


# ---------------------------------------------------------------------------------------------------------------------
# Taquilla
# ---------------------------------------------------------------------------------------------------------------------
def taquilla(p: Pantalla) -> None:
    def rec():
        p.asegurar_app()
        p.volcar()
        p.tocar_si_hay("Cancelar")
        p.tocar_si_hay("Volver", campo="desc")

    entrar(p, "taquilla")
    time.sleep(2)

    with Paso(p, "abrir-turno", rec):
        p.esperar(["Abrir con $", "Abrir turno con", "Retomaste", "Otro monto"], t=60)
        time.sleep(1.5)
        p.captura("abrir-turno", ["Abrir con $", "Abrir turno con", "Fondo de caja", "Retomaste"], t=10)
        p.volcar()
        if p.hay("Retomaste"):
            p.tocar_si_hay("Seguir con este turno")
        elif p.hay("Otro monto"):
            p.tocar("Otro monto", t=5)
            p.captura("abrir-turno-teclado", ["Fondo de caja inicial", "Abrir turno con"], t=10)
        p.volcar()
        if p.hay("Abrir turno con"):
            # Las teclas son un número (TextView sin clic) dentro de un recuadro que sí se toca: se toca el centro del número.
            for tecla in ("5", "0", "0"):
                p.volcar()
                t_ = p.buscar(tecla, exacto=True, campo="text", ymin=0.3, ymax=0.9, cls="TextView")
                if t_:
                    p.tocar_nodo(t_[0])
                else:
                    log(f"  no vi la tecla {tecla} del teclado de la caja")
            p.captura("abrir-turno-con-monto", ["Abrir turno con $500"], t=8)
            p.tocar(["Abrir turno con"], t=8)
        elif p.hay("Abrir con $"):
            p.tocar(["Abrir con $"], t=8)
        if p.esperar(["Elige una zona", "Zona elegida", "Quedan", "No hay funciones a la venta"], t=90) is None:
            raise RuntimeError("no abrió el turno / no llegó a Vender")

    with Paso(p, "vender", rec):
        p.esperar_que_no("Conectando con la caja", t=60)
        time.sleep(2)
        p.captura("vender", ["Elige una zona", "Quedan", "Disponible", "No hay funciones a la venta"], t=20)
        p.volcar()
        zona = p.buscar(["Quedan", "Disponible"], ymin=0.25, ymax=0.8, clic=None)
        if zona:
            # Con el rediseño 09, tocar la zona deja 1 boleto y la barra de abajo dice «1 boleto · General» y «Cobrar».
            p.tocar_nodo(zona[0])
            p.captura("vender-zona-elegida", ["1 boleto", "Cobrar"], t=12)
            p.volcar()
            cuenta = p.buscar("1", exacto=True, campo="text", ymin=0.2, ymax=0.6, cls="TextView")
            if cuenta:
                mas = [n for n in p.visibles() if n.clickable and not n.text and not n.desc and abs(n.cy - cuenta[0].cy) < 80 and n.cx > cuenta[0].cx]
                if mas:
                    p.tocar_nodo(max(mas, key=lambda n: n.cx))
                    time.sleep(1)
            p.captura("vender-dos-boletos", ["2 boletos"], t=8)
        else:
            p.omitir("vender-zona-elegida", "no vi ninguna zona vendible", p.pantallazo())
        p.volcar()
        if p.tocar_si_hay("Código o cortesía"):
            p.captura("vender-mas-opciones", ["Cortesía", "Código de descuento", "PIN"], t=10)
            p.atras()
            time.sleep(1)

    with Paso(p, "cobro-efectivo", rec):
        # Rediseño 10: «Cobrar» abre la pantalla de cobro (efectivo por omisión) con el selector de método arriba.
        if not p.tocar("Cobrar", t=10, exacto=True, ymin=0.78):
            raise RuntimeError("no vi el botón «Cobrar» de la barra de Vender")
        p.captura("cobro-efectivo", ["Total a cobrar", "¿Con cuánto paga?", "Confirmar cobro"], t=25, extra_espera=1.5)
        p.volcar()
        if p.tocar_si_hay("$1,000", exacto=True):
            time.sleep(1)
            p.captura("cobro-efectivo-cambio", ["Cambio", "$1,000.00"], t=8)
            p.volcar()
            p.tocar_si_hay("Exacto", exacto=True)
            time.sleep(1)
        if p.tocar_si_hay("Tarjeta", exacto=True, ymax=0.7):
            time.sleep(1.5)
            p.captura("cobro-tarjeta", ["Confirmar total"], t=20)
        if p.tocar_si_hay("Mixto", exacto=True, ymax=0.7):
            time.sleep(1.5)
            p.captura("cobro-mixto", ["¿Cuánto paga en efectivo?", "Tarjeta (el resto)"], t=15)
        # vuelve a efectivo exacto y cobra (base desechable del runner)
        p.tocar_si_hay("Efectivo", exacto=True, ymax=0.7)
        time.sleep(1)
        p.tocar_si_hay("Exacto", exacto=True)
        time.sleep(1)
        desde = time.time()
        if not p.tocar(re.compile(r"Confirmar cobro"), t=10):
            # Se anota como falla aunque llegue tarde: cuánto tardó dice si es una petición lenta o un total que nunca se calcula.
            foto = p.pantallazo()
            if not p.tocar(re.compile(r"Confirmar cobro"), t=45):
                raise RuntimeError("no vi «Confirmar cobro $…» en 55 s después de pasar de Mixto a Efectivo")
            p.omitir("cobro-mixto-a-efectivo", f"el total tardó {time.time() - desde:.0f} s en volver al pasar de Mixto a Efectivo", foto)
        p.captura("taquilla-exito", ["COBRADO", "Nueva venta", "Cobrado", "Folio"], t=60, extra_espera=1)
        p.bajar(0.5)
        p.captura("taquilla-exito-abajo", ["Nueva venta", "Enviar o imprimir boletos", "Entregar boletos", "Folio"], t=10)
        imprimir_desde_el_exito(p)
        p.tocar_si_hay("Nueva venta")
        time.sleep(2)

    with Paso(p, "cobro-efectivo-directo", rec):
        # Una venta en efectivo sin tocar Tarjeta ni Mixto: el botón tiene que estar listo y cobrar.
        p.esperar_que_no("Conectando con la caja", t=30)
        p.volcar()
        zona = p.buscar(["Quedan", "Disponible"], ymin=0.25, ymax=0.8)
        if not zona:
            raise RuntimeError("no vi ninguna zona vendible para la venta directa en efectivo")
        p.tocar_nodo(zona[0])
        time.sleep(1)
        if not p.tocar("Cobrar", t=10, exacto=True, ymin=0.78):
            raise RuntimeError("no vi el botón «Cobrar» de la barra de Vender")
        time.sleep(1.5)
        if not p.tocar(re.compile(r"Confirmar cobro"), t=20):
            raise RuntimeError("no vi «Confirmar cobro $…» en una venta directa en efectivo")
        p.captura("taquilla-exito-directo", ["COBRADO", "Nueva venta", "Cobrado", "Folio"], t=60, extra_espera=1)
        p.tocar_si_hay("Nueva venta")
        time.sleep(2)

    # Una venta completa con tarjeta y otra mixta. La terminal es aparte y aquí no hay ninguna: «Ya cobré» solo lo afirma el cajero.
    with Paso(p, "cobro-tarjeta-venta", rec):
        vender_con_terminal(p, "Tarjeta", "tarjeta")
    salir_de_pagina_completa(p)
    with Paso(p, "cobro-mixto-venta", rec):
        vender_con_terminal(p, "Mixto", "mixto")

    salir_de_pagina_completa(p)
    with Paso(p, "entregar", rec):
        pestana(p, "Entregar", ["Buscar orden", "Busca la orden del cliente", "Por entregar", "No hay nada por entregar"], t=25)
        p.esperar_que_no("Buscando lo que falta por entregar", t=25)
        time.sleep(1.5)
        # Entregar abre con «Por entregar · N» (nuevo), sin tener que buscar.
        p.captura("entregar", ["Por entregar", "No hay nada por entregar", "Busca la orden del cliente", "Buscar orden"], t=15)
        p.bajar(0.5)
        p.captura("entregar-por-entregar-abajo", ["Por entregar", "Siguen", "Entregados", "ORD-"], t=8)
        p.al_inicio(max_pasos=3)
        campos = p.campos()
        if campos:
            # «comprador» está en el correo y el nombre de las órdenes que deja la siembra. Se busca con la lupa del campo
            # (no con ENTER: en la primera corrida un ENTER terminó abriendo el Perfil).
            p.escribir(campos[0], "comprador")
            p.evidencia("entregar-tras-escribir")
            p.volcar()
            lupa = p.buscar("Buscar", exacto=True, campo="desc", ymax=0.3)
            if lupa:
                p.tocar_nodo(lupa[0])
            else:
                p.tecla(66)
        p.esperar(["ORD-", "No encontramos esa orden", "Ninguna es de esta función", "No se pudo buscar"], t=40)
        p.volcar()
        if p.hay("Cambiar de perfil"):
            log("  la búsqueda terminó en el Perfil: se vuelve a Entregar")
            p.evidencia("entregar-cayo-en-perfil")
            p.atras()
            p.volcar()
        p.ocultar_teclado()
        p.captura("entregar-resultados", ["ORD-", "No encontramos esa orden", "Ninguna es de esta función", "No se pudo buscar"], t=10)
        p.volcar()
        if p.tocar_si_hay("Todas", exacto=True):
            time.sleep(2)
            p.captura("entregar-todas", ["ORD-", "No encontramos esa orden"], t=15)
        p.volcar()
        orden = p.buscar("ORD-", ymin=0.25, ymax=0.9)
        if orden:
            p.tocar_nodo(orden[0])
            p.captura("entregar-detalle", ["Revisé su identificación", "Reenviar boletos"], t=25, extra_espera=1)
            # Con la casilla marcada se enciende «Entregar N boletos». Se captura y se desmarca: no se entrega nada.
            p.volcar()
            if p.tocar_si_hay("Revisé su identificación"):
                time.sleep(1.0)
                p.captura("entregar-identificacion", ["Revisé su identificación"], t=12)
                p.volcar()
                p.tocar_si_hay("Revisé su identificación")
                time.sleep(0.6)
            p.atras()
            time.sleep(1)

    salir_de_pagina_completa(p)
    with Paso(p, "lugar-exacto", rec):
        # «Elegir lugar exacto» solo sale en una función con asientos numerados: en la siembra, «Gala en el Foro».
        pestana(p, "Vender", ["Elige una zona", "Quedan", "Disponible", "No hay funciones a la venta"], t=25)
        time.sleep(1.5)
        p.volcar()
        sel = p.buscar("Cambiar de función", campo="desc") or p.buscar(["Función de hoy", "Concierto de Prueba"], ymax=0.3, clic=True)
        if not sel:
            p.omitir("lugar-exacto", "no encontré el selector «Cambiar de función» (¿una sola función a la venta?)", p.pantallazo())
        else:
            p.tocar_nodo(sel[0])
            p.captura("vender-elegir-funcion", ["Gala en el Foro", "Función de hoy", "En curso", "Hoy"], t=15)
            hallada = p.tocar_si_hay("Gala en el Foro")
            if not hallada:
                p.bajar(0.4)
                p.volcar()
                hallada = p.tocar_si_hay("Gala en el Foro")
            if not hallada:
                p.omitir("lugar-exacto", "la lista de funciones de la taquilla no trae «Gala en el Foro»", p.pantallazo())
                p.atras()
            else:
                time.sleep(2)
                p.esperar_que_no("Conectando con la caja", t=40)
                p.captura("vender-gala", ["Gala en el Foro", "Elige una zona", "Quedan"], t=30, ymax=0.4)
                p.volcar()
                # Una zona numerada: la primera de la lista es la pista general, que no tiene lugar exacto.
                zona = p.buscar("Mezanine", ymin=0.25, ymax=0.8, clic=None) or p.buscar(["Quedan", "Disponible"], ymin=0.25, ymax=0.8, clic=None)
                if zona:
                    p.tocar_nodo(zona[0])
                    time.sleep(1.2)
                p.volcar()
                fila = p.buscar("Elegir lugar exacto", ymin=0.2, ymax=0.95)
                for _ in range(3):
                    if fila:
                        break
                    # El dedo empieza a media lista: con una zona elegida la barra de cobro crece y `bajar` empezaría sobre ella, sin mover nada.
                    sh(f"input swipe {p.W // 3} {int(p.H * 0.58)} {p.W // 3} {int(p.H * 0.28)} 650")
                    time.sleep(1.1)
                    p.volcar()
                    # Arriba de la barra de cobro, para que el toque caiga en la fila y no en «Cobrar».
                    fila = p.buscar("Elegir lugar exacto", ymin=0.1, ymax=0.66)
                if not fila:
                    p.omitir("vender-lugar-fila", "no sale la fila «Elegir lugar exacto» en Vender", p.pantallazo())
                else:
                    p.captura("vender-lugar-fila", ["Elegir lugar exacto"], t=8)
                    p.tocar_nodo(fila[0])
                    p.captura("lugar-plano", ["Elegir lugar exacto", "Toca una sección", "Elige un asiento"], t=60, extra_espera=2)
                    p.volcar()
                    if p.tocar_si_hay("Lista", exacto=True, ymax=0.4):
                        time.sleep(1.5)
                        p.captura("lugar-lista", ["Elige la sección", "libres de", "Todas las secciones"], t=15)
                        p.volcar()
                        if p.hay("Elige la sección"):
                            sec = p.buscar(re.compile(r"\d+ libres de \d+"), campo="text", ymin=0.2, ymax=0.8)
                            if sec:
                                p.tocar_nodo(sec[0])
                                time.sleep(1.5)
                        p.volcar()
                        # La descripción sale en un nodo aparte que no se marca como tocable: sin filtrar por `clic`.
                        asiento = p.buscar(re.compile(r"asiento \d+.*libre"), campo="desc")
                        p.captura("lugar-lista-filas", ["libres", "Todas las secciones"], t=15)
                        if asiento:
                            p.tocar_nodo(asiento[0])
                            time.sleep(1)
                            p.captura("lugar-asiento-elegido", [re.compile(r"Usar \d+ asientos?"), "1 asiento"], t=10)
                            if p.tocar_si_hay(re.compile(r"Usar \d+ asientos?")):
                                time.sleep(2)
                                p.captura("vender-lugar-elegido", ["Quitar", re.compile(r"\d+ asientos?")], t=15)
                                p.volcar()
                                p.tocar_si_hay("Quitar", exacto=True, ymax=0.9)
                                time.sleep(1)
                        else:
                            p.omitir("lugar-asiento-elegido", "no vi ningún asiento libre en la lista", p.pantallazo())
                    else:
                        p.omitir("lugar-lista", "no vi el segmento «Lista»", p.pantallazo())
                    p.volcar()
                    if p.buscar("Volver a la venta", campo="desc"):
                        p.tocar_si_hay("Volver a la venta", campo="desc")
                        time.sleep(1)

    salir_de_pagina_completa(p)
    with Paso(p, "corte", rec):
        pestana(p, "Corte", ["Efectivo que debe haber en caja", "Calculando el corte"], t=40)
        time.sleep(2)
        p.captura("corte", ["Efectivo que debe haber en caja", "Fondo inicial"], t=25)
        p.bajar(0.5)
        p.captura("corte-medio", ["Ventas con tarjeta", "Total vendido", "Ventas en efectivo", "Últimas ventas"], t=10)
        p.al_final()
        p.captura("corte-abajo", ["Últimas ventas", "Cerrar turno", "Retirar efectivo"], t=10)
        # solo se ABRE la hoja de cierre y se cancela: NO se cierra el turno
        p.volcar()
        cerrar = _cerrar_turno(p)
        if cerrar:
            p.tocar_nodo(cerrar[0])
            p.captura("corte-cerrar-turno-hoja", ["Efectivo contado", "Debe haber en caja"], t=15)
            # Diseño 79: con un monto muy lejos de lo esperado el cierre pide el PIN de gerente (la regla la decide el API).
            p.volcar()
            tecla_uno = _teclas_de_cierre(p).get("1")
            if tecla_uno:
                p.tocar_nodo(tecla_uno)
                time.sleep(0.8)
                p.volcar()
                p.captura("corte-pin-gerente", ["PIN de gerente", "Faltan", "Sobran"], t=10)
            # Diseño 68: contar por billetes y monedas.
            p.volcar()
            if p.tocar_si_hay("Contar por billetes y monedas"):
                time.sleep(1)
                p.volcar()
                # Los «+» de las filas son texto dentro de un botón (la etiqueta del clic no sale como descripción): se toca el de
                # $1,000 y el de $500 para que la hoja muestre «Faltan» como el diseño 68.
                mas = sorted((n for n in p.buscar("+", exacto=True) if n.cx > 0.7 * p.W), key=lambda n: n.cy)
                for n in mas[:2]:
                    p.tocar_nodo(n)
                    time.sleep(0.5)
                p.volcar()
                p.captura("corte-cierre-billetes", ["Teclear el total", "$1,000"], t=10)
            p.volcar()
            p.tocar_si_hay("Cancelar")
            time.sleep(1)

    with Paso(p, "perfil", rec):
        # Desde el rediseño 09 el Perfil es la cuarta pestaña de la barra (ya no hay avatar).
        if not pestana(p, "Perfil", ["Tu turno", "Mi cuenta", "Cerrar sesión"], t=20):
            a = avatar(p)
            if a is None:
                raise RuntimeError("no encontré la pestaña ni el avatar del perfil")
            p.tocar_nodo(a)
        p.captura("perfil", ["Tu turno", "Mi cuenta", "Cerrar sesión"], t=15)
        p.al_final()
        p.captura("perfil-abajo", ["Cerrar sesión", "versión", "Legal"], t=10)

    # Lo ÚLTIMO del recorrido (diseño 69): se cierra el turno de la base desechable del runner con el efectivo exacto. Nada de esto toca
    # datos reales: la base muere con la máquina. Si algo falla, queda anotado como omitido y lo anterior no se pierde.
    salir_de_pagina_completa(p)
    with Paso(p, "turno-cerrado", rec):
        pestana(p, "Corte", ["Efectivo que debe haber en caja", "Calculando el corte"], t=40)
        time.sleep(2)
        p.al_final()
        p.volcar()
        cerrar = _cerrar_turno(p)
        if not cerrar:
            raise RuntimeError("no vi el botón «Cerrar turno» del Corte")
        p.tocar_nodo(cerrar[0])
        p.esperar(["Debe haber en caja"], t=15)
        time.sleep(1)
        p.volcar()
        etiqueta = p.buscar("Debe haber en caja")
        if not etiqueta:
            raise RuntimeError("no vi «Debe haber en caja» en la hoja de cierre")
        fila = etiqueta[0]
        cifras = [n for n in p.visibles() if re.fullmatch(r"\$[\d,]+\.\d\d", n.text.strip()) and abs(n.cy - fila.cy) < 70 and n.cx > fila.cx]
        if not cifras:
            raise RuntimeError("no vi la cifra de «Debe haber en caja»")
        esperado = cifras[0].text.strip().lstrip("$").replace(",", "")
        entero, _, centavos = esperado.partition(".")
        teclas_a_tocar = list(entero) + (["."] + list(centavos.rstrip("0")) if centavos.strip("0") else [])
        # Se buscan una sola vez: el teclado no debe moverse mientras se teclea, y si se moviera el turno no cerraría y se vería.
        teclas = _teclas_de_cierre(p)
        for ch in teclas_a_tocar:
            if ch not in teclas:
                raise RuntimeError(f"no vi la tecla {ch!r} del teclado")
            p.tocar_nodo(teclas[ch])
            time.sleep(0.3)
        time.sleep(0.8)
        p.volcar()
        boton = _cerrar_turno(p)
        if not boton:
            raise RuntimeError("no vi el botón «Cerrar turno» de la hoja")
        p.tocar_nodo(boton[-1])
        p.captura("turno-cerrado", ["TURNO CERRADO", "Entrega el efectivo"], t=30, extra_espera=1)
        p.volcar()
        p.tocar_si_hay("Listo")
        time.sleep(1)

    with Paso(p, "entrar-gerente"):
        entrar(p, "gerente", modo="Taquilla")
    impresoras(p, lambda: p.tocar_nodo(avatar(p)))  # sin turno no hay barra: el Perfil se abre con el avatar


# ---------------------------------------------------------------------------------------------------------------------
# Puerta
# ---------------------------------------------------------------------------------------------------------------------
def _verde(p: Pantalla, png: bytes) -> bool:
    """¿El pantallazo es de un veredicto verde (PASE)? Para el que se cierra solo a los 1.5 s."""
    try:
        import io

        from PIL import Image  # type: ignore

        im = Image.open(io.BytesIO(png)).convert("RGB").resize((48, 96))
        px = list(im.getdata())
        return sum(1 for r, g, b in px if g > r + 40 and g > b + 40) / len(px) > 0.25
    except Exception:  # noqa: BLE001
        return False


def puerta(p: Pantalla) -> None:
    def rec():
        p.asegurar_app()
        p.volcar()
        for q in ("Entendido · siguiente", "Ya revisé · siguiente", "Siguiente"):
            if p.tocar_si_hay(q):
                break
        p.volcar()
        p.tocar_si_hay("Seguir en esta función")
        p.tocar_si_hay("Cerrar")
        p.tocar_si_hay("Cancelar")

    entrar(p, "puerta")
    time.sleep(2)

    with Paso(p, "elegir-funcion", rec):
        if p.esperar(["¿Qué función escaneas?", "Apunta al QR del boleto"], t=60) and p.hay("¿Qué función escaneas?"):
            p.esperar_que_no("Cargando funciones", t=30)
            time.sleep(1)
            p.captura("elegir-funcion", ["¿Qué función escaneas?", "Elegir esta función"], t=10)
            p.volcar()
            fila = p.buscar("Función de hoy") or p.buscar("Elegir esta función", campo="desc")
            if fila:
                p.tocar_nodo(fila[0])
            time.sleep(2)
            p.volcar()
            if p.hay("¿Por cuál puerta entras?"):
                p.captura("elegir-puerta", ["¿Por cuál puerta entras?", "Entran:"], t=8)
                if not p.tocar_si_hay("Entran:"):
                    p.tocar_si_hay("Sin puerta")
                time.sleep(1.5)

    with Paso(p, "escanear", rec):
        p.esperar("Apunta al QR del boleto", t=45)
        time.sleep(2)
        p.captura("escanear", ["Apunta al QR del boleto", "Necesitamos la cámara"], t=15)

    with Paso(p, "veredictos", rec):
        def demo(codigo: str):
            p.volcar()
            campos = p.campos()
            if not campos:
                letrero = p.buscar("Apunta al QR del boleto")
                if not letrero:
                    raise RuntimeError("no vi el letrero del escáner")
                p.pulsacion_larga(letrero[0])
                p.volcar()
                campos = p.campos()
            if not campos:
                raise RuntimeError("la pulsación larga no abrió el campo demo")
            p.escribir(campos[0], codigo)
            # Con el teclado abierto el botón se mueve: un toque con coordenadas viejas cayó en la tecla «m» y dejó
            # «demo:franjam» (así se perdieron cinco veredictos de la corrida anterior). Se cierra el teclado y se mide de nuevo.
            p.ocultar_teclado()
            time.sleep(0.8)
            p.volcar()
            boton = p.buscar("Probar", exacto=True)
            if not boton:
                raise RuntimeError("no vi el botón «Probar»")
            texto = [n.text for n in p.campos()][:1]
            if texto and texto[0] != codigo:
                log(f"  el campo demo quedó con {texto[0]!r} y no con {codigo!r}")
            return boton[0]

        casos = [
            ("pase", "demo:pase", ["PASE"], None),
            ("franja", "demo:franja", ["REVISA", "PASE"], "Ya revisé · siguiente"),
            ("ya-entro", "demo:yaentro", ["ENTRÓ", "Este boleto ya se usó"], "Entendido · siguiente"),
            ("puerta-equivocada", "demo:equivocada", ["PUERTA EQUIVOCADA", "puerta Norte"], "Entendido · siguiente"),
            ("aviso", "demo:aviso", ["REPITE", "Vuelve a escanear"], "Siguiente"),
            ("sin-red", "demo:sinred", ["PASE", "PIDE ID", "SIN SEÑAL"], "Siguiente"),
        ]
        for nombre, codigo, marcas, cierre in casos:
            try:
                boton = demo(codigo)
                if cierre is None:
                    # El PASE limpio se cierra solo a los 1.5 s y cada `adb` tarda cerca de un segundo: el toque y tres pantallazos
                    # van en UN solo `adb shell` (en el teléfono, sin viajes de ida y vuelta) y después se baja el primero verde.
                    sh(
                        f"input tap {boton.cx} {boton.cy}; screencap -p /sdcard/_pase1.png; sleep 0.2; "
                        "screencap -p /sdcard/_pase2.png; sleep 0.3; screencap -p /sdcard/_pase3.png"
                    )
                    pngs = [adb("exec-out", "cat", f"/sdcard/_pase{i}.png", timeout=30, binario=True) for i in (1, 2, 3)]
                    verde = next((x for x in pngs if x and len(x) > 2000 and _verde(p, x)), None)
                    if verde is not None:
                        p.guardar(f"veredicto-{nombre}", verde)
                    else:
                        p.omitir(f"veredicto-{nombre}", "el pantallazo del PASE no salió verde (se cerró antes o no apareció)", pngs[0] or None)
                    time.sleep(2)
                else:
                    p.tocar_nodo(boton)
                    ok = p.captura(f"veredicto-{nombre}", marcas, t=20)
                    p.volcar()
                    # El botón del veredicto es un contenedor tocable con un texto hijo que NO es tocable: `clic=True` no lo encuentra.
                    for q in (cierre, "Entendido · siguiente", "Ya revisé · siguiente", "Siguiente"):
                        if p.tocar_si_hay(q):
                            break
                    else:
                        p.atras()
                    time.sleep(1.5)
                    if nombre == "sin-red":
                        # segunda vez el mismo código = «YA ENTRÓ» con pastilla sin señal
                        boton = demo(codigo)
                        p.tocar_nodo(boton)
                        p.captura("veredicto-sin-red-repetido", ["YA ENTRÓ", "ENTRÓ", "en este teléfono"], t=20)
                        p.volcar()
                        for q in ("Entendido · siguiente", "Siguiente", "Ya revisé · siguiente"):
                            if p.tocar_si_hay(q):
                                break
                        else:
                            p.atras()
                        time.sleep(1.5)
            except Exception as e:  # noqa: BLE001
                p.omitir(f"veredicto-{nombre}", f"error del guion: {e}", p.pantallazo())
                rec()
        p.ocultar_teclado()

    with Paso(p, "en-vivo", rec):
        pestana(p, "En vivo", ["Han entrado", "Salieron", "Cargando el conteo"], t=30)
        time.sleep(2)
        p.captura("en-vivo", ["Han entrado", "Faltan", "Salieron"], t=20)
        p.bajar(0.5)
        p.captura("en-vivo-abajo", ["Por puerta", "Entradas por minuto"], t=10)

    with Paso(p, "buscar", rec):
        pestana(p, "Buscar", ["Nombre, correo o código", "¿No trae el teléfono?"], t=25)
        # Con escaneos en la sesión la pantalla enseña «Últimos escaneos»; sin ellos, el aviso centrado.
        p.captura("buscar", ["¿No trae el teléfono?", "Últimos escaneos", "Nombre, correo o código"], t=10)
        campos = p.campos()
        if campos:
            p.escribir(campos[0], "Pruebas")  # la gente sembrada de la función de hoy se apellida «Pruebas»
            p.tecla(66)
        p.esperar(["Código BT-", "Sin usar", "Ya entró", "Sin resultados"], t=30)
        # La búsqueda ya esconde el teclado sola, pero el campo conserva el foco: un BACK de «ocultar_teclado» aquí llega a la app y
        # abre «¿Cambiar de función?» (tapaba los resultados y el perfil). No se manda BACK; si la hoja salió, se descarta.
        p.volcar()
        if p.tocar_si_hay("Seguir en esta función"):
            time.sleep(1)
        p.captura("buscar-resultados", ["Código BT-", "Sin usar", "Ya entró", "Sin resultados"], t=10)
        p.bajar(0.5)
        p.captura("buscar-resultados-abajo", ["Código BT-", "Sin usar", "Ya entró", "Revisar"], t=8)

    with Paso(p, "perfil", rec):
        a = avatar(p)
        if a is None:
            pestana(p, "Escanear", ["Apunta al QR del boleto"], t=15)
            a = avatar(p)
        if a is None:
            raise RuntimeError("no encontré el avatar del perfil")
        p.tocar_nodo(a)
        p.captura("perfil", ["Esta sesión en la puerta", "Boletos revisados", "Cerrar sesión"], t=15)
        p.al_final()
        p.captura("perfil-abajo", ["Cerrar sesión", "versión", "Legal"], t=10)


PERFILES = {
    "comprador": comprador,
    "compra": compra,
    "admin": admin,
    "gerente": gerente,
    "finanzas": finanzas,
    "promotor": promotor,
    "taquilla": taquilla,
    "puerta": puerta,
}


def main() -> int:
    if len(sys.argv) < 2 or sys.argv[1] not in PERFILES:
        print("Uso: capturas.py " + "|".join(PERFILES), file=sys.stderr)
        return 2
    if not CLAVE:
        print("Falta BT_CLAVE (la contraseña inventada del runner)", file=sys.stderr)
        return 2
    perfil = sys.argv[1]
    salida = os.environ.get("OUT_DIR", "build/capturas")
    depurar = os.environ.get("DBG_DIR", "build/debug")
    p = Pantalla(perfil, salida, depurar)
    minutos = float(os.environ.get("TIEMPO_MAX_MIN", "55"))
    p.limite = ahora() + minutos * 60
    log(f"perfil {perfil}: pantalla {p.W}x{p.H}, límite {minutos:.0f} min")

    # Vigilante: pase lo que pase con el teléfono, a los `minutos` + 6 se escribe el resumen y se sale. Sin esto, un emulador
    # atascado dejó dos perfiles de la primera corrida más de 80 minutos sin decir nada.
    import threading

    def _vigilante() -> None:
        log("VIGILANTE: se acabó el tiempo; se escribe el resumen y se sale")
        try:
            p.notas.append("El vigilante cortó el recorrido: el teléfono se atascó o el guion pasó del tiempo.")
            p.escribir_resumen()
        finally:
            os._exit(0)

    reloj = threading.Timer(minutos * 60 + 6 * 60, _vigilante)
    reloj.daemon = True
    reloj.start()
    try:
        PERFILES[perfil](p)
    except TelefonoMuerto as e:
        log("FIN: el teléfono dejó de contestar:", e)
        p.notas.append(f"El emulador dejó de contestar a adb en pleno recorrido ({e}); se cortó para no gastar el runner.")
    except Exception as e:  # noqa: BLE001
        log("FIN CON ERROR:", repr(e))
        p.notas.append(f"El perfil terminó con error: {e!r}")
    finally:
        p.escribir_resumen()
    log(f"listo: {len(p.ok)} capturas, {len(p.omitidas)} omitidas")
    return 0 if p.ok else 1


if __name__ == "__main__":
    sys.exit(main())
