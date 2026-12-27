#!/usr/bin/env python3
"""Piezas del guion de capturas de Android (adb + uiautomator, sin tocar la app).

Todo lo que el guion hace pasa por aquí: volcar la jerarquía de la pantalla, buscar un elemento por su texto o su
descripción, tocarlo, deslizar, teclear por trozos (verificando), sacar la captura y anotar lo que no apareció.

Regla de oro (la misma de iOS): una captura se guarda SOLO si apareció un elemento propio de su pantalla. Si no
apareció, no hay PNG en la carpeta de capturas: queda anotado en `resumen-<perfil>.txt` y la jerarquía y el
pantallazo van a `debug/` para ver qué había.

Sin dependencias externas salvo Pillow (opcional: sin él no se miden los lienzos negros).
"""
from __future__ import annotations

import base64
import json
import os
import re
import socket
import struct
import subprocess
import sys
import time
import traceback
import unicodedata
import xml.etree.ElementTree as ET
from dataclasses import dataclass

try:  # Pillow solo sirve para medir si un lienzo salió negro
    from PIL import Image
except Exception:  # pragma: no cover
    Image = None

ADB = os.environ.get("ADB", "adb")
PAQUETE = os.environ.get("PAQUETE", "mx.boletera.mobile.debug")
ACTIVIDAD = f"{PAQUETE}/mx.boletera.mobile.MainActivity"
_densidad = None


def densidad() -> float:
    """Px por dp de la pantalla de ahora: el guion cambia `wm density` por forma (420 en teléfono, 320 en tableta, 410 acostado)."""
    global _densidad
    if _densidad is None:
        numeros = re.findall(r"(\d+)", sh("wm density"))
        _densidad = (int(numeros[-1]) if numeros else 420) / 160.0
    return _densidad


def ahora() -> float:
    return time.time()


def log(*partes) -> None:
    print(time.strftime("%H:%M:%S"), *partes, flush=True)


def adb(*args: str, timeout: int = 60, binario: bool = False):
    try:
        r = subprocess.run([ADB, *args], capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return b"" if binario else ""
    return r.stdout if binario else r.stdout.decode("utf-8", "replace")


def sh(cmd: str, timeout: int = 60) -> str:
    return adb("shell", cmd, timeout=timeout)


def nz(s: str | None) -> str:
    """Texto comparable: sin NBSP, sin mayúsculas ni espacios repetidos."""
    if not s:
        return ""
    s = unicodedata.normalize("NFKC", s).replace("\u00a0", " ").replace("\u202f", " ")
    return re.sub(r"\s+", " ", s).strip().casefold()


_RE_BOUNDS = re.compile(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]")


class _WebSocketMinimo:
    """Cliente WebSocket mínimo (solo texto) para hablar con las herramientas de desarrollo de un WebView depurable."""

    def __init__(self, host: str, puerto: int, ruta: str):
        self.s = socket.create_connection((host, puerto), 10)
        clave = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(
            (
                f"GET {ruta} HTTP/1.1\r\nHost: {host}:{puerto}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {clave}\r\nSec-WebSocket-Version: 13\r\n\r\n"
            ).encode()
        )
        resp = b""
        while b"\r\n\r\n" not in resp:
            c = self.s.recv(1)
            if not c:
                raise EOFError("el WebView cerró la conexión")
            resp += c
        if b" 101 " not in resp.split(b"\r\n")[0]:
            raise RuntimeError("el WebView no aceptó el WebSocket: " + resp.split(b"\r\n")[0].decode("latin-1"))

    def enviar(self, obj) -> None:
        datos = json.dumps(obj).encode()
        n = len(datos)
        cab = bytearray([0x81])
        if n < 126:
            cab.append(0x80 | n)
        elif n < 65536:
            cab.append(0x80 | 126)
            cab += struct.pack(">H", n)
        else:
            cab.append(0x80 | 127)
            cab += struct.pack(">Q", n)
        mascara = os.urandom(4)
        cab += mascara
        self.s.sendall(bytes(cab) + bytes(b ^ mascara[i % 4] for i, b in enumerate(datos)))

    def _exacto(self, n: int) -> bytes:
        buf = b""
        while len(buf) < n:
            c = self.s.recv(n - len(buf))
            if not c:
                raise EOFError("conexión cerrada")
            buf += c
        return buf

    def recibir(self, espera: float):
        self.s.settimeout(espera)
        msg = b""
        while True:
            b1, b2 = self._exacto(2)
            fin, op, ln = b1 & 0x80, b1 & 0x0F, b2 & 0x7F
            if ln == 126:
                ln = struct.unpack(">H", self._exacto(2))[0]
            elif ln == 127:
                ln = struct.unpack(">Q", self._exacto(8))[0]
            carga = self._exacto(ln)
            if op == 8:
                raise EOFError("el WebView cerró")
            if op in (9, 10):
                continue
            msg += carga
            if fin:
                return json.loads(msg.decode("utf-8", "replace"))

    def cerrar(self) -> None:
        try:
            self.s.close()
        except OSError:
            pass


_SONDA_JS = r"""(async () => {
  const out = {};
  const cs = [...document.querySelectorAll('canvas')];
  out.lienzos = cs.map(c => ({ w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight }));
  out.ventana = [innerWidth, innerHeight, devicePixelRatio];
  const prueba = document.createElement('canvas');
  prueba.width = 8; prueba.height = 8;
  const g = prueba.getContext('webgl2') || prueba.getContext('webgl');
  out.webglNuevo = !!g;
  if (g) {
    const e = g.getExtension('WEBGL_debug_renderer_info');
    out.gl = { version: g.getParameter(g.VERSION), render: e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '' };
    g.clearColor(1, 0.5, 0, 1); g.clear(g.COLOR_BUFFER_BIT);
    const px = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
    out.pruebaNaranja = Array.from(px);
  }
  if (cs[0]) {
    out.lienzoReal = await new Promise(res => requestAnimationFrame(() => {
      try {
        const c = cs[0];
        const gl = c.getContext('webgl2') || c.getContext('webgl');
        if (!gl) { res('el lienzo no deja pedir su contexto'); return; }
        const w = c.width, h = c.height, px = new Uint8Array(4), r = [];
        for (const [fx, fy] of [[.5, .5], [.3, .5], [.7, .5], [.5, .3], [.5, .7], [.5, .85]]) {
          gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          r.push(Array.from(px));
        }
        res({ px: r, contextoPerdido: gl.isContextLost(), error: gl.getError() });
      } catch (e) { res('error: ' + e); }
    }));
  }
  return JSON.stringify(out);
})()"""


@dataclass
class Nodo:
    text: str
    desc: str
    cls: str
    clickable: bool
    enabled: bool
    selected: bool
    checked: bool
    focused: bool
    password: bool
    scrollable: bool
    l: int
    t: int
    r: int
    b: int
    rid: str = ""

    @property
    def cx(self) -> int:
        return (self.l + self.r) // 2

    @property
    def cy(self) -> int:
        return (self.t + self.b) // 2

    @property
    def w(self) -> int:
        return self.r - self.l

    @property
    def h(self) -> int:
        return self.b - self.t

    @property
    def etiqueta(self) -> str:
        return " | ".join(x for x in (self.text, self.desc) if x)

    def __repr__(self) -> str:  # pragma: no cover
        return f"<{self.cls.split('.')[-1]} '{self.etiqueta[:50]}' [{self.l},{self.t},{self.r},{self.b}]>"


def parsear(xml: str) -> list[Nodo]:
    nodos: list[Nodo] = []
    try:
        raiz = ET.fromstring(xml)
    except ET.ParseError:
        return nodos
    for e in raiz.iter("node"):
        m = _RE_BOUNDS.match(e.get("bounds", ""))
        if not m:
            continue
        l, t, r, b = (int(x) for x in m.groups())
        nodos.append(
            Nodo(
                text=e.get("text", "") or "",
                desc=e.get("content-desc", "") or "",
                cls=e.get("class", "") or "",
                clickable=e.get("clickable") == "true",
                enabled=e.get("enabled") != "false",
                selected=e.get("selected") == "true",
                checked=e.get("checked") == "true",
                focused=e.get("focused") == "true",
                password=e.get("password") == "true",
                scrollable=e.get("scrollable") == "true",
                l=l,
                t=t,
                r=r,
                b=b,
                rid=e.get("resource-id", "") or "",
            )
        )
    return nodos


def _como_lista(q):
    if q is None:
        return []
    if isinstance(q, (list, tuple)):
        return list(q)
    return [q]


class Pantalla:
    """Un teléfono (emulador) y el perfil que se está fotografiando."""

    muertos = 0  # volcados seguidos sin jerarquía con `adb shell` mudo (ver `volcar`)

    def __init__(self, perfil: str, salida: str, depurar: str):
        self.perfil = perfil
        self.salida = salida
        self.depurar = depurar
        os.makedirs(salida, exist_ok=True)
        os.makedirs(os.path.join(depurar, "xml"), exist_ok=True)
        self.nodos: list[Nodo] = []
        self.xml = ""
        self.ok: list[str] = []
        self.omitidas: list[tuple[str, str]] = []
        self.notas: list[str] = []
        self.pistas_por: dict[str, list[str]] = {}
        self.W, self.H = self._tamano()
        self._n_dep = 0
        self.limite: float | None = None  # hora (time.time) después de la cual el guion se rinde
        self.x_scroll: float | None = None  # fracción del ancho donde se desliza (con dos paneles: el de la lista o el del detalle); None = el centro
        self.y_sube: float = 0.26  # fracción del alto donde empieza el dedo al subir; más abajo si arriba hay algo fijo que no se desliza

    # ------------------------------------------------------------------ dispositivo
    def _tamano(self) -> tuple[int, int]:
        m = re.search(r"(\d+)x(\d+)", sh("wm size").splitlines()[-1] if sh("wm size").strip() else "")
        if m:
            return int(m.group(1)), int(m.group(2))
        return 1080, 2400

    def lanzar(self, limpiar: bool = False) -> None:
        """Abre la app. `limpiar` borra sus datos (sesión incluida) y vuelve a dar los permisos."""
        sh(f"am force-stop {PAQUETE}")
        if limpiar:
            sh(f"pm clear {PAQUETE}")
            for permiso in ("CAMERA", "POST_NOTIFICATIONS"):
                sh(f"pm grant {PAQUETE} android.permission.{permiso}")
        sh(f"am start -n {ACTIVIDAD}")
        time.sleep(3)

    def en_app(self) -> bool:
        foco = sh("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | head -3")
        return PAQUETE in foco

    def asegurar_app(self) -> None:
        if not self.en_app():
            log("la app no está al frente: se vuelve a abrir")
            sh(f"am start -n {ACTIVIDAD}")
            time.sleep(3)

    def teclado_visible(self) -> bool:
        return "mInputShown=true" in sh("dumpsys input_method | grep -m1 mInputShown")

    def evidencia(self, nombre: str) -> None:
        """Deja en la depuración (no en las capturas) la jerarquía y el pantallazo de este momento."""
        try:
            self.volcar()
            self._guardar_debug(nombre, self.pantallazo())
        except Exception as e:  # pragma: no cover
            log(f"  evidencia {nombre}: {e}")

    def ocultar_teclado(self) -> None:
        """Esconde el teclado SOLO si de verdad hay un campo con el foco y el teclado salió.

        `mInputShown` de `dumpsys` se queda en `true` aunque el teclado ya se haya ido (así un BACK de más abrió «¿Cambiar de
        función?» en la Puerta), y un BACK sin teclado llega a la app. Después de ENTER con acción de buscar el campo suelta el
        foco solo: ahí no se toca nada.
        """
        self.volcar()
        if any("EditText" in n.cls and n.focused for n in self.nodos) and self.teclado_visible():
            sh("input keyevent 4")
            time.sleep(0.6)

    # ------------------------------------------------------------------ jerarquía
    def volcar(self, intentos: int = 8, _dialogos: int = 0) -> bool:
        inicio = ahora()
        for i in range(intentos):
            # Una sola jerarquía no puede comerse minutos: con el teléfono atascado la primera corrida pasó de 80 minutos.
            if i >= 2 and ahora() - inicio > 40:
                log("volcar: la jerarquía no sale (teléfono atascado); se sigue sin ella")
                break
            salida = sh("uiautomator dump /sdcard/bt_ui.xml", timeout=25)
            if "dumped" not in salida:
                # el uiautomator que se quedó colgado en el teléfono se mata para que no se amontonen
                sh("pkill -f uiautomator", timeout=10)
                if i == 1:
                    self._despertar_telefono()
            if "dumped" in salida:
                xml = adb("exec-out", "cat", "/sdcard/bt_ui.xml", binario=True).decode("utf-8", "replace")
                if "<hierarchy" in xml:
                    self.xml = xml
                    self.nodos = parsear(xml)
                    # Un emulador recién arrancado, con la CPU a tope, deja «Pixel Launcher no responde» encima de todo
                    # (así salieron vacíos tres perfiles de la primera corrida): se descarta y se vuelve a mirar.
                    if _dialogos < 4 and self._descartar_dialogo_del_sistema():
                        time.sleep(1.5)
                        return self.volcar(intentos, _dialogos + 1)
                    return True
            time.sleep(0.7 + 0.2 * i)
        # Sin jerarquía: ¿el teléfono sigue contestando? Tres volcados seguidos fallidos con `adb shell` mudo = emulador muerto
        # (pasó en comprador y compra de la corrida 50734216304: 70 minutos de runner mirando un teléfono que ya no existía).
        if "vivo" in sh("echo vivo", timeout=10):
            self.muertos = 0
        else:
            self.muertos += 1
            log(f"  el teléfono no contesta a adb shell ({self.muertos}/3)")
            if self.muertos >= 3:
                raise TelefonoMuerto("el emulador dejó de contestar a adb")
        return False

    def _despertar_telefono(self) -> None:
        """Si la jerarquía no sale, anota en qué estado está el teléfono (pantalla, foco) y lo despierta."""
        try:
            info = sh("dumpsys power | grep -E 'mWakefulness=|Display Power'; dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'", timeout=20)
            log("  teléfono sin jerarquía:", " | ".join(x.strip() for x in info.splitlines())[:360])
            sh("input keyevent 224; wm dismiss-keyguard; svc power stayon true", timeout=15)
        except Exception as e:  # noqa: BLE001
            log("  _despertar_telefono:", repr(e)[:100])

    _RE_DIALOGO = re.compile(r"(isn.t responding|no responde|keeps stopping|se detuvo|has stopped|dejó de funcionar)", re.I)

    def _descartar_dialogo_del_sistema(self) -> bool:
        """Si hay un diálogo de «no responde» / «se detuvo» del sistema, toca «Esperar» (o «Aceptar») y avisa."""
        textos = [n.text for n in self.nodos if n.text]
        if not any(self._RE_DIALOGO.search(t) for t in textos):
            return False
        for boton in ("Wait", "Esperar", "OK", "Aceptar", "Close app", "Cerrar app"):
            for n in self.nodos:
                if n.text.strip().casefold() == boton.casefold() and n.w > 0:
                    log(f"diálogo del sistema ({[t for t in textos if self._RE_DIALOGO.search(t)][:1]}): se toca «{boton}»")
                    self.tocar_nodo(n)
                    return True
        return False

    def visibles(self) -> list[Nodo]:
        return [n for n in self.nodos if n.w > 0 and n.h > 0 and n.r > 0 and n.l < self.W and n.b > 0 and n.t < self.H]

    def buscar(
        self,
        q,
        *,
        exacto: bool = False,
        campo: str = "ambos",
        ymin: float | None = None,
        ymax: float | None = None,
        xmin: float | None = None,
        xmax: float | None = None,
        clic: bool | None = None,
        cls: str | None = None,
        habilitado: bool | None = None,
    ) -> list[Nodo]:
        """Nodos de la última jerarquía cuyo texto o descripción coincide con alguna alternativa de `q`.

        `q` es un texto, una lista de alternativas o un `re.Pattern`. `ymin`/`ymax`/`xmin`/`xmax` son fracciones de la
        pantalla sobre el centro del nodo (la barra de abajo está en y > 0.85).
        """
        alternativas = _como_lista(q)
        res: list[Nodo] = []
        # Teléfono acostado: el encabezado ocupa el doble de la pantalla (hay la mitad de alto).
        if ymax is not None and ymax < 0.4 and os.environ.get("PANTALLA") == "telefono-h":
            ymax *= 2
        for n in self.visibles():
            if ymin is not None and n.cy < ymin * self.H:
                continue
            if ymax is not None and n.cy > ymax * self.H:
                continue
            if xmin is not None and n.cx < xmin * self.W:
                continue
            if xmax is not None and n.cx > xmax * self.W:
                continue
            if clic is not None and n.clickable != clic:
                continue
            if habilitado is not None and n.enabled != habilitado:
                continue
            if cls is not None and cls not in n.cls:
                continue
            textos = []
            if campo in ("ambos", "text"):
                textos.append(nz(n.text))
            if campo in ("ambos", "desc"):
                textos.append(nz(n.desc))
            for a in alternativas:
                hit = False
                if isinstance(a, re.Pattern):
                    hit = any(a.search(t) for t in textos if t) or any(a.search(t) for t in (n.text, n.desc) if t)
                else:
                    aa = nz(a)
                    hit = any((t == aa) if exacto else (aa in t) for t in textos if t)
                if hit:
                    res.append(n)
                    break
        # «Guardar Gala en el Foro» también contiene el nombre del evento: el corazón y las opciones de una tarjeta van al final,
        # salvo que se busquen por su palabra. Solo cambia el orden (sort es estable).
        accion = ("guardar ", "quitar ", "opciones de ")
        if not any(isinstance(a, re.Pattern) or nz(a).startswith(tuple(x.strip() for x in accion)) for a in alternativas):
            res.sort(key=lambda n: nz(n.desc).startswith(accion))
        return res

    def hay(self, q, **kw) -> bool:
        return bool(self.buscar(q, **kw))

    def esperar(self, q, t: float = 20, **kw) -> Nodo | None:
        fin = ahora() + t
        while True:
            if self.limite and ahora() > self.limite:
                raise TimeoutError("se acabó el tiempo del perfil")
            self.volcar()
            r = self.buscar(q, **kw)
            if r:
                return r[0]
            if ahora() > fin:
                return None
            time.sleep(0.4)

    def esperar_que_no(self, q, t: float = 20, **kw) -> bool:
        fin = ahora() + t
        while True:
            self.volcar()
            if not self.buscar(q, **kw):
                return True
            if ahora() > fin:
                return False
            time.sleep(0.5)

    # ------------------------------------------------------------------ gestos
    def tocar_xy(self, x: int, y: int) -> None:
        sh(f"input tap {int(x)} {int(y)}")
        time.sleep(0.9)

    def tocar_nodo(self, n: Nodo) -> None:
        self.tocar_xy(n.cx, n.cy)

    def tocar(self, q, t: float = 15, **kw) -> Nodo | None:
        n = self.esperar(q, t=t, **kw)
        if n is None:
            return None
        self.tocar_nodo(n)
        return n

    def tocar_si_hay(self, q, **kw) -> bool:
        """Toca lo que hay en la jerarquía ya volcada (sin esperar)."""
        r = self.buscar(q, **kw)
        if r:
            self.tocar_nodo(r[0])
            return True
        return False

    def pulsacion_larga(self, n: Nodo, ms: int = 900) -> None:
        sh(f"input swipe {n.cx} {n.cy} {n.cx} {n.cy} {ms}")
        time.sleep(1.0)

    def atras(self) -> None:
        sh("input keyevent 4")
        time.sleep(0.9)

    def tecla(self, *codigos: int) -> None:
        sh("input keyevent " + " ".join(str(c) for c in codigos))
        time.sleep(0.5)

    def bajar(self, fraccion: float = 0.45) -> None:
        """Muestra lo de abajo (el dedo sube)."""
        x = int(self.W * self.x_scroll) if self.x_scroll else self.W // 2
        # Teléfono acostado con dos columnas: a 74 % del alto el dedo cae sobre la barra fija y la columna no se mueve.
        acostado = self.x_scroll and os.environ.get("PANTALLA") == "telefono-h"
        y1 = int(self.H * (0.60 if acostado else 0.74))
        y2 = max(int(y1 - self.H * fraccion), int(self.H * 0.05))
        sh(f"input swipe {x} {y1} {x} {y2} 650")
        time.sleep(1.1)

    def subir(self, fraccion: float = 0.45) -> None:
        """Muestra lo de arriba (el dedo baja)."""
        x = int(self.W * self.x_scroll) if self.x_scroll else self.W // 2
        y1 = int(self.H * self.y_sube)
        y2 = min(int(y1 + self.H * fraccion), int(self.H * 0.95))
        sh(f"input swipe {x} {y1} {x} {y2} 650")
        time.sleep(1.1)

    def firma(self) -> frozenset:
        return frozenset((nz(n.text), nz(n.desc), n.t // 40) for n in self.visibles() if n.text or n.desc)

    def al_final(self, max_pasos: int = 12, fraccion: float = 0.55) -> int:
        """Baja hasta que la pantalla ya no cambie; devuelve cuántos deslizamientos hizo."""
        self.volcar()
        previa = self.firma()
        for i in range(max_pasos):
            self.bajar(fraccion)
            self.volcar()
            nueva = self.firma()
            if nueva == previa:
                return i
            previa = nueva
        return max_pasos

    def al_inicio(self, max_pasos: int = 12, fraccion: float = 0.55) -> int:
        self.volcar()
        previa = self.firma()
        for i in range(max_pasos):
            self.subir(fraccion)
            self.volcar()
            nueva = self.firma()
            if nueva == previa:
                return i
            previa = nueva
        return max_pasos

    def buscar_bajando(self, q, max_pasos: int = 8, **kw) -> Nodo | None:
        """Busca `q`; si no está a la vista, sube al principio y baja de a poco hasta encontrarlo."""
        self.volcar()
        if not self.buscar(q, **kw):
            self.al_inicio()
        for _ in range(max_pasos + 1):
            self.volcar()
            r = self.buscar(q, **kw)
            if r:
                return r[0]
            previa = self.firma()
            self.bajar(0.4)
            self.volcar()
            if self.firma() == previa:
                return None
        return None

    # ------------------------------------------------------------------ texto
    def campos(self) -> list[Nodo]:
        c = [n for n in self.visibles() if "EditText" in n.cls]
        return sorted(c, key=lambda n: (n.t, n.l))

    def _teclear(self, texto: str, trozo: int = 3, pausa: float = 0.18) -> None:
        partes = []
        for i in range(0, len(texto), trozo):
            t = texto[i : i + trozo].replace(" ", "%s")
            partes.append(f"input text '{t}'")
        sh(("; sleep %.2f; " % pausa).join(partes), timeout=120)

    def escribir(self, campo: Nodo | None, texto: str, secreto: bool = False, intentos: int = 3) -> bool:
        """Toca el campo, lo vacía, teclea por trozos y comprueba (sin imprimir la clave)."""
        if campo is not None:
            self.tocar_nodo(campo)
        time.sleep(0.5)
        for intento in range(intentos):
            self.tecla(123)  # fin
            sh("input keyevent " + " ".join(["67"] * 40))
            time.sleep(0.4)
            self._teclear(texto, trozo=3 if intento == 0 else 2, pausa=0.18 + 0.15 * intento)
            time.sleep(0.6)
            self.volcar()
            enfocado = [n for n in self.nodos if "EditText" in n.cls and n.focused]
            if not enfocado and secreto:
                enfocado = [n for n in self.nodos if "EditText" in n.cls and n.password]
            if not enfocado:
                enfocado = self.campos()[:1]
            if not enfocado:
                return True  # no se puede verificar
            vivo = enfocado[0]
            if secreto or vivo.password:
                # La jerarquía enmascara la clave: se compara solo el largo.
                if len(vivo.text) in (0, len(texto)):
                    if len(vivo.text) == 0:
                        log("  (clave: la jerarquía no deja ver el largo; se da por escrita)")
                    return True
            elif nz(vivo.text) == nz(texto):
                return True
            log(f"  escribir: intento {intento + 1} no coincide (leí {len(vivo.text)} caracteres, esperaba {len(texto)})")
        return False


    def sonda_webview(self, nombre: str, espera_consola: float = 2.5) -> dict:
        """Diagnóstico del WebView del 3D (la app de depuración lo deja depurable). NUNCA tumba el recorrido.

        Anota la consola de la página, si WebGL dibuja (un lienzo nuevo pintado de naranja y leído) y qué hay en el lienzo
        real, y guarda el pantallazo que el propio WebView saca de su página (`<perfil>-<nombre>-webview.png` en depuración):
        así se distingue «el emulador no enseña el lienzo» de «la escena no dibuja».
        """
        info: dict = {}
        ws = None
        try:
            pid = sh(f"pidof {PAQUETE}").split()
            if not pid:
                return {"error": "no hay proceso de la app"}
            adb("forward", "--remove-all", timeout=15)
            adb("forward", "tcp:9333", f"localabstract:webview_devtools_remote_{pid[0]}", timeout=15)
            import urllib.request

            lista = json.loads(urllib.request.urlopen("http://127.0.0.1:9333/json", timeout=10).read().decode())
            paginas = [x for x in lista if x.get("type") == "page" and x.get("webSocketDebuggerUrl")]
            if not paginas:
                return {"error": f"el WebView no ofrece páginas depurables ({len(lista)} destinos)"}
            info["pagina"] = (paginas[0].get("url") or "")[:80]
            url = paginas[0]["webSocketDebuggerUrl"]
            ruta = "/" + url.split("//", 1)[1].split("/", 1)[1]
            ws = _WebSocketMinimo("127.0.0.1", 9333, ruta)
            consola: list[str] = []
            nid = [0]

            def pedir(metodo, params=None, espera=20.0):
                nid[0] += 1
                mi = nid[0]
                ws.enviar({"id": mi, "method": metodo, "params": params or {}})
                fin = ahora() + espera
                while ahora() < fin:
                    m = ws.recibir(max(0.5, fin - ahora()))
                    if m.get("id") == mi:
                        return m
                    _anotar(m)
                return {}

            def _anotar(m):
                mt = m.get("method", "")
                pr = m.get("params", {})
                if mt == "Runtime.consoleAPICalled":
                    txt = " ".join(str(a.get("value", a.get("description", ""))) for a in pr.get("args", []))
                    consola.append(f"{pr.get('type')}: {txt}"[:300])
                elif mt == "Runtime.exceptionThrown":
                    d = pr.get("exceptionDetails", {})
                    consola.append("EXCEPCIÓN: " + str(d.get("exception", {}).get("description", d.get("text", "")))[:300])
                elif mt == "Log.entryAdded":
                    e = pr.get("entry", {})
                    consola.append(f"log {e.get('level')}: {e.get('text', '')}"[:300])

            pedir("Runtime.enable")
            pedir("Log.enable")
            fin = ahora() + espera_consola
            while ahora() < fin:
                try:
                    _anotar(ws.recibir(0.5))
                except (socket.timeout, TimeoutError):
                    pass
            r = pedir("Runtime.evaluate", {"expression": _SONDA_JS, "awaitPromise": True, "returnByValue": True}, espera=30)
            valor = r.get("result", {}).get("result", {}).get("value")
            if valor:
                try:
                    info.update(json.loads(valor))
                except ValueError:
                    info["js"] = str(valor)[:300]
            else:
                info["js"] = str(r)[:300]
            sc = pedir("Page.captureScreenshot", {"format": "png"}, espera=40)
            b64 = sc.get("result", {}).get("data")
            if b64:
                png = base64.b64decode(b64)
                info["webview_png_bytes"] = len(png)
                try:
                    with open(os.path.join(self.depurar, f"{self.perfil}-{nombre}-webview.png"), "wb") as f:
                        f.write(png)
                except OSError:
                    pass
                neg = self.negro(png, region=(0.0, 0.15, 1.0, 0.85))
                info["webview_negro"] = None if neg is None else round(neg, 3)
            info["consola"] = consola[:25]
        except Exception as e:  # noqa: BLE001
            info["error"] = f"{type(e).__name__}: {e}"
        finally:
            if ws is not None:
                ws.cerrar()
            adb("forward", "--remove-all", timeout=15)
        resumen = json.dumps(info, ensure_ascii=False)
        log(f"SONDA WebView {nombre}: {resumen[:600]}")
        self.notas.append(f"SONDA WebView {nombre}: {resumen[:1800]}")
        return info

    # ------------------------------------------------------------------ capturas
    def pantallazo(self) -> bytes:
        png = adb("exec-out", "screencap", "-p", timeout=45, binario=True)
        if not png or len(png) < 2000:
            # «el pantallazo salió vacío» tiró la compra de la primera ronda: se despierta el teléfono y se reintenta una vez
            self._despertar_telefono()
            time.sleep(1.5)
            png = adb("exec-out", "screencap", "-p", timeout=45, binario=True)
        return png

    def _guardar_debug(self, nombre: str, png: bytes | None = None) -> None:
        self._n_dep += 1
        base = f"{self.perfil}-{self._n_dep:03d}-{nombre}"
        try:
            with open(os.path.join(self.depurar, "xml", base + ".xml"), "w", encoding="utf-8") as f:
                f.write(self.xml)
            if png:
                with open(os.path.join(self.depurar, base + ".png"), "wb") as f:
                    f.write(png)
        except OSError:
            pass

    def captura(self, nombre: str, marcadores, t: float = 20, extra_espera: float = 0.0, **kw) -> bool:
        """Espera un marcador propio de la pantalla y, solo entonces, guarda el PNG `<perfil>-<nombre>.png`."""
        acostado = os.environ.get("PANTALLA") == "telefono-h"
        n = self.esperar(marcadores, t=min(t, 12) if acostado else t, **kw)
        # Teléfono acostado: lo que se busca puede quedar justo abajo; se baja de a poco antes de darlo por perdido.
        for _ in range(3 if acostado else 0):
            if n is not None:
                break
            self.bajar(0.3)
            n = self.esperar(marcadores, t=2, **kw)
        if extra_espera:
            time.sleep(extra_espera)
        png = self.pantallazo()
        if n is None:
            self.omitir(nombre, f"no apareció {marcadores!r}", png)
            return False
        return self.guardar(nombre, png)

    def guardar(self, nombre: str, png: bytes | None = None) -> bool:
        if png is None:
            png = self.pantallazo()
        if len(png) < 2000:
            self.omitir(nombre, "el pantallazo salió vacío", png)
            return False
        # Con otra forma de pantalla (PANTALLA=tablet-v, tablet-h, telefono-h) el nombre lleva su sufijo y no pisa las del teléfono vertical.
        sufijo = f"-{os.environ['PANTALLA']}" if os.environ.get("PANTALLA") else ""
        # Con letra grande del sistema (LETRA=1.3 o 2.0) el nombre suma «-letra1.3»: tampoco pisa las de letra normal.
        if os.environ.get("LETRA"):
            sufijo += f"-letra{os.environ['LETRA']}"
        archivo = f"{self.perfil}-{nombre}{sufijo}.png"
        with open(os.path.join(self.salida, archivo), "wb") as f:
            f.write(png)
        self._guardar_debug(nombre, None)
        self.ok.append(nombre)
        try:
            self.pistas_por[nombre] = self.pistas()
        except Exception:
            self.pistas_por[nombre] = []
        log(f"CAPTURA {archivo}")
        return True

    def omitir(self, nombre: str, motivo: str, png: bytes | None = None) -> None:
        self._guardar_debug("omitida-" + nombre, png)
        visibles = [n.etiqueta for n in self.visibles() if n.text or n.desc][:60]
        self.omitidas.append((nombre, motivo))
        self.notas.append(f"OMITIDA {nombre}: {motivo}\n    visible: {visibles}")
        log(f"OMITIDA {nombre}: {motivo}")

    def negro(self, png: bytes, region=(0.0, 0.2, 1.0, 0.8)) -> float | None:
        """Fracción de píxeles casi negros en una región (None sin Pillow)."""
        if Image is None:
            return None
        import io

        im = Image.open(io.BytesIO(png)).convert("L")
        w, h = im.size
        caja = (int(region[0] * w), int(region[1] * h), int(region[2] * w), int(region[3] * h))
        recorte = im.crop(caja).resize((96, 96))
        px = list(recorte.getdata())
        return sum(1 for v in px if v < 14) / len(px)

    def pistas(self) -> list[str]:
        """Pistas automáticas de la última jerarquía (se confirman a ojo en la captura)."""
        out: list[str] = []
        hojas = [n for n in self.visibles() if (n.text or n.desc) and n.w > 0 and n.h > 0]
        # textos encimados: dos nodos con texto que se pisan sin que uno contenga al otro
        for i, a in enumerate(hojas):
            for b in hojas[i + 1 :]:
                il, it, ir, ib = max(a.l, b.l), max(a.t, b.t), min(a.r, b.r), min(a.b, b.b)
                if ir <= il or ib <= it:
                    continue
                inter = (ir - il) * (ib - it)
                menor = min(a.w * a.h, b.w * b.h)
                if menor <= 0 or inter / menor < 0.35:
                    continue
                dentro = (a.l <= b.l and a.t <= b.t and a.r >= b.r and a.b >= b.b) or (
                    b.l <= a.l and b.t <= a.t and b.r >= a.r and b.b >= a.b
                )
                if dentro:
                    continue
                out.append(f"se pisan «{a.etiqueta[:30]}» y «{b.etiqueta[:30]}»")
        # blancos táctiles menores de 44 dp
        dp = densidad()
        minimo = int(44 * dp)
        for n in self.visibles():
            if n.clickable and n.enabled and (n.w < minimo or n.h < minimo) and (n.text or n.desc):
                out.append(f"blanco táctil chico ({int(n.w / dp)}x{int(n.h / dp)} dp) «{n.etiqueta[:30]}»")
        # fuera de la pantalla
        for n in self.nodos:
            if (n.text or n.desc) and (n.l < -2 or n.r > self.W + 2) and n.w > 0:
                out.append(f"se sale por el lado «{n.etiqueta[:30]}»")
        return out[:25]

    # ------------------------------------------------------------------ resumen
    def escribir_resumen(self) -> None:
        ruta = os.path.join(self.salida, f"resumen-{self.perfil}.txt")
        with open(ruta, "w", encoding="utf-8") as f:
            f.write(f"Perfil {self.perfil}\n")
            f.write(f"Capturas guardadas: {len(self.ok)}\n")
            for n in self.ok:
                f.write(f"  OK      {n}\n")
            f.write(f"Omitidas: {len(self.omitidas)}\n")
            for n, m in self.omitidas:
                f.write(f"  OMITIDA {n}: {m}\n")
            f.write("\nPistas automáticas por captura (se confirman a ojo):\n")
            for n, ps in self.pistas_por.items():
                if ps:
                    f.write(f"  {n}:\n")
                    for x in ps:
                        f.write(f"      - {x}\n")
            if self.notas:
                f.write("\nDetalle de lo omitido (lo que SÍ había en pantalla):\n")
                for x in self.notas:
                    f.write(x + "\n")


class TelefonoMuerto(BaseException):
    """El emulador ya no contesta a `adb shell` (se congeló o `adb` lo perdió): seguir solo gasta minutos del runner.

    Hereda de BaseException para que ningún `except Exception` de un paso la trague; `main()` la atrapa y escribe el resumen.
    """


class Paso:
    """`with Paso(p, 'nombre', recuperar):` captura cualquier error, lo anota y recupera la pantalla."""

    def __init__(self, p: Pantalla, nombre: str, recuperar=None):
        self.p, self.nombre, self.recuperar = p, nombre, recuperar

    def __enter__(self):
        log(f"--- {self.nombre}")
        try:
            carga = sh("cat /proc/loadavg", timeout=8).split()[:3]
            libre = [l for l in sh("cat /proc/meminfo", timeout=8).splitlines() if l.startswith(("MemAvailable", "MemFree"))]
            log(f"    teléfono: carga {carga}, {' '.join(x.split()[1] + ' kB' for x in libre[:2])}")
        except Exception:  # noqa: BLE001
            pass
        return self

    def __exit__(self, tipo, valor, tb):
        if tipo is None:
            return False
        if tipo is KeyboardInterrupt or (isinstance(tipo, type) and issubclass(tipo, TelefonoMuerto)):
            return False
        detalle = "".join(traceback.format_exception(tipo, valor, tb))[-900:]
        log(f"ERROR en {self.nombre}: {valor}")
        try:
            self.p.omitir(self.nombre, f"error del guion: {valor}")
            self.p.notas.append(detalle)
            if self.recuperar:
                self.recuperar()
        except Exception as e:  # pragma: no cover
            log("no se pudo recuperar:", e)
        return True
