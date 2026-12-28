"""Imprimir boletos en las capturas de Android: una impresora ESC/POS de mentira en el runner y sus pantallas.

La siembra da de alta «Caja 1» en 10.0.2.2:9100, que desde el emulador es esta misma máquina.
"""
from __future__ import annotations

import re
import socket
import threading
import time

from capturas_lib import Paso, Pantalla, log


class Impresora:
    """Contesta como una ESC/POS con papel: DLE EOT n (0x12 = todo bien) y GS r 1 (0 = ya imprimió)."""

    def __init__(self, puerto: int = 9100) -> None:
        self.papeles: list[bytes] = []
        self._s = socket.create_server(("127.0.0.1", puerto))
        threading.Thread(target=self._atender, daemon=True).start()

    def _atender(self) -> None:
        while True:
            try:
                con, _ = self._s.accept()
            except OSError:
                return
            papel = b""
            try:
                with con:
                    con.settimeout(30)
                    while datos := con.recv(4096):
                        for _ in range(datos.count(b"\x10\x04")):
                            con.sendall(b"\x12")
                        papel += datos
                        if papel.endswith(b"\x1dr\x01"):
                            con.sendall(b"\x00")
            except OSError as e:
                log("impresora de mentira:", repr(e))
            if b"\x1b@" in papel:
                self.papeles.append(papel)
                log(f"impresora de mentira: papel de {len(papel)} bytes, {papel.count(bytes([0x1D, 0x28, 0x6B, 3, 0, 0x31, 0x51]))} QR")

    def apagar(self) -> None:
        # Con solo close(), el accept() que ya esperaba en el otro hilo todavía atiende una conexión más.
        self._s.shutdown(socket.SHUT_RDWR)
        self._s.close()


def imprimir_desde_el_exito(p: Pantalla) -> None:
    """Desde la pantalla de éxito: «Enviar o imprimir boletos» → «Imprimir». Sale en papel y después falla con la impresora apagada."""
    with Paso(p, "imprimir"):
        impresora = Impresora()
        try:
            n = p.buscar_bajando("Enviar o imprimir boletos", ymin=0.1, ymax=0.9)
            if n is None:
                raise RuntimeError("no vi «Enviar o imprimir boletos»")
            p.tocar_nodo(n)
            p.esperar(["Correo del cliente", "Otra app", "Enviar por correo"], t=30)
            p.captura("enviar-boletos", ["Correo del cliente", "Otra app", "Enviar por correo"], t=10, extra_espera=1)
            n = p.buscar_bajando("Imprimir", exacto=True, ymin=0.1, ymax=0.95)
            if n is None:
                raise RuntimeError("no vi «Imprimir» en la hoja de enviar")
            p.tocar_nodo(n)
            p.captura("imprimir", ["Caja 1"], t=30, extra_espera=1)
            p.tocar(re.compile(r"^Imprimir \d+ boletos?$"), t=10)
            p.captura("imprimir-listo", ["Ya salió de la impresora"], t=40, extra_espera=1)
            if len(impresora.papeles) != 1:
                p.omitir("imprimir-papel", f"llegaron {len(impresora.papeles)} papeles a la impresora de mentira", p.pantallazo())
        finally:
            impresora.apagar()
        time.sleep(1)
        p.tocar("Reimprimir", t=10)
        p.captura("imprimir-sin-impresora", ["La impresora no contesta"], t=40, extra_espera=1)
    for _ in range(3):
        p.volcar()
        if p.hay("Nueva venta"):
            return
        if not p.tocar_si_hay("Cerrar", exacto=True):
            p.atras()
        time.sleep(1)


def impresoras(p: Pantalla, ir_a_perfil) -> None:
    """Quien administra la taquilla: la lista de impresoras, una ficha y el alta. No guarda nada."""
    with Paso(p, "impresoras"):
        ir_a_perfil()
        n = p.buscar_bajando("Impresoras", exacto=True, ymin=0.1, ymax=0.88)
        if n is None:
            raise RuntimeError("no vi «Impresoras» en el Perfil")
        p.tocar_nodo(n)
        p.captura("impresoras", ["Agregar impresora"], t=30, extra_espera=1.5)
        p.tocar("Caja 1", t=10)
        p.captura("impresora-ficha", ["Dirección IP"], t=20, extra_espera=1.5)
        p.al_final()
        p.captura("impresora-ficha-abajo", ["Quitar impresora"], t=10)
        p.tocar("Cancelar", t=10)
        p.tocar("Agregar impresora", t=15)
        p.captura("impresora-nueva", ["Dirección IP"], t=20, extra_espera=1.5)
