package mx.boletera.mobile.ui.admin

import mx.boletera.mobile.data.puedeGestionarEquipo
import mx.boletera.mobile.data.puedeVerEquipo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Reglas puras de Órdenes (filtros en dos renglones) y de Equipo (qué rol ve y qué rol gestiona), iguales a las del API. */
class BuscadorYEquipoTest {

    @Test
    fun elBloqueDeDosRenglonesSoloSeFijaEnPantallasAltas() {
        assertFalse(BuscadorFijo.sePuedeFijar(480))
        assertFalse(BuscadorFijo.sePuedeFijar(640))
        assertFalse(BuscadorFijo.sePuedeFijar(699))
        assertTrue(BuscadorFijo.sePuedeFijar(700))
        assertTrue(BuscadorFijo.sePuedeFijar(820))
    }

    @Test
    fun elRenglonNoRepiteElEstadoQueElFiltroYaFija() {
        assertTrue(BuscadorFijo.estadoRepetido("COMPLETED", "COMPLETED"))
        assertTrue(BuscadorFijo.estadoRepetido("completed", "COMPLETED"))
        assertFalse(BuscadorFijo.estadoRepetido(null, "COMPLETED"))
        assertFalse(BuscadorFijo.estadoRepetido("", "COMPLETED"))
        assertFalse(BuscadorFijo.estadoRepetido("PENDING", "COMPLETED"))
    }

    @Test
    fun veElEquipoQuienElApiDejaLeer() {
        listOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "admin").forEach { assertTrue(it, puedeVerEquipo(it)) }
        listOf("PROMOTER", "FINANCE", "MARKETING", "SUPPORT", "AUDITOR", "TAQUILLA", "SCANNER", "CUSTOMER").forEach { assertFalse(it, puedeVerEquipo(it)) }
        assertFalse(puedeVerEquipo(null))
    }

    @Test
    fun soloGestionaElEquipoQuienElApiDejaEscribir() {
        listOf("ADMIN", "SUPER_ADMIN").forEach { assertTrue(it, puedeGestionarEquipo(it)) }
        assertFalse(puedeGestionarEquipo("PROMOTER"))
        // El gerente de recinto ve la lista pero el API le niega invitar y dar de baja: no se le ofrece.
        assertFalse(puedeGestionarEquipo("VENUE_MANAGER"))
        assertFalse(puedeGestionarEquipo("FINANCE"))
        assertFalse(puedeGestionarEquipo(null))
    }

    @Test
    fun quienGestionaTambienVe() {
        listOf("ADMIN", "SUPER_ADMIN", "PROMOTER", "VENUE_MANAGER", "FINANCE", "SUPPORT").forEach {
            if (puedeGestionarEquipo(it)) assertTrue(it, puedeVerEquipo(it))
        }
        assertEquals(true, puedeVerEquipo("VENUE_MANAGER") && !puedeGestionarEquipo("VENUE_MANAGER"))
    }
}
