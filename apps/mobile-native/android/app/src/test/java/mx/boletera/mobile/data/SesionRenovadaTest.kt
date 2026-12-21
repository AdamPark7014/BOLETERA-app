package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Un 401 que llega DESPUÉS de renovar bien la sesión es de esa ruta (no deja pasar a esta cuenta), no una sesión vencida: no debe
 * sacar a nadie de la app (en iOS, «Editar evento» cerraba la sesión por un 401 de una sola ruta).
 */
class SesionRenovadaTest {

    private val sinRenovar = ApiException(401, "Unauthorized")
    private val trasRenovar = sinRenovar.trasRenovar()

    @Test
    fun trasRenovar_conservaElRestoDelError() {
        val e = ApiException(401, "No autorizado", reason = "R", errorCode = "E", body = "{}").trasRenovar()
        assertEquals(401, e.code)
        assertEquals("No autorizado", e.message)
        assertEquals("R", e.reason)
        assertEquals("E", e.errorCode)
        assertEquals("{}", e.body)
        assertTrue(e.sesionRenovada)
    }

    @Test
    fun unaSesionQueNoSeRenovo_siEsSesionVencida() {
        assertTrue(sinRenovar.esSesionVencida)
        assertFalse(sinRenovar.esSinPermiso)
        assertEquals(ErrorEquipo.SinSesion, clasificarError(sinRenovar))
        assertEquals(TipoErrorPersonal.SESION_VENCIDA, errorParaPersonal(sinRenovar).tipo)
    }

    @Test
    fun un401TrasRenovar_esSinPermiso_yNoCierraLaSesion() {
        assertFalse(trasRenovar.esSesionVencida)
        assertTrue(trasRenovar.esSinPermiso)
        assertEquals(ErrorEquipo.SinPermiso, clasificarError(trasRenovar))
        assertEquals(TipoErrorPersonal.SIN_PERMISO, errorParaPersonal(trasRenovar).tipo)
    }

    @Test
    fun el403SigueSiendoSinPermiso() {
        val e = ApiException(403, "Forbidden")
        assertTrue(e.esSinPermiso)
        assertFalse(e.esSesionVencida)
        assertEquals(ErrorEquipo.SinPermiso, clasificarError(e))
    }

    @Test
    fun puerta_un401TrasRenovar_dice_sinPermiso_noSesionVencida() {
        val r = interpretarErrorEscaneo(trasRenovar) as ResultadoPuerta.Aviso
        assertEquals(TipoErrorPersonal.SIN_PERMISO, r.tipo)
        val vencida = interpretarErrorEscaneo(sinRenovar) as ResultadoPuerta.Aviso
        assertEquals(TipoErrorPersonal.SESION_VENCIDA, vencida.tipo)
    }
}
