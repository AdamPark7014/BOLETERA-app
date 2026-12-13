package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PerfilTest {
    @Test
    fun cadaRolAbreSuInterfaz() {
        assertEquals(Perfil.COMPRADOR, perfilDe("CUSTOMER"))
        assertEquals(Perfil.COMPRADOR, perfilDe(null))
        assertEquals(Perfil.COMPRADOR, perfilDe("ROL_NUEVO"))
        assertEquals(Perfil.ADMIN, perfilDe("SUPER_ADMIN"))
        assertEquals(Perfil.ADMIN, perfilDe("finance"))
        assertEquals(Perfil.PROMOTOR, perfilDe("PROMOTER"))
        assertEquals(Perfil.TAQUILLA, perfilDe("TAQUILLA_SUPERVISOR"))
        assertEquals(Perfil.PUERTA, perfilDe("SCANNER"))
    }

    @Test
    fun laInterfazInicialSiempreEstaEntreLasDisponibles() {
        val roles = listOf(
            "CUSTOMER", "PROMOTER", "VENUE_MANAGER", "ARTIST", "ADMIN", "SUPER_ADMIN", "TAQUILLA",
            "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "SCANNER", "FINANCE", "MARKETING", "SUPPORT",
            "AUDITOR", "AFFILIATE",
        )
        for (r in roles) {
            val lista = perfilesDisponibles(r)
            assertEquals(r, perfilDe(r), lista.first())
        }
    }

    @Test
    fun soloQuienCobraPuedeAbrirTaquilla() {
        assertTrue(Perfil.TAQUILLA in perfilesDisponibles("ADMIN"))
        assertFalse(Perfil.TAQUILLA in perfilesDisponibles("FINANCE"))
        assertFalse(Perfil.TAQUILLA in perfilesDisponibles("SCANNER"))
        assertFalse(Perfil.ADMIN in perfilesDisponibles("PROMOTER"))
    }
}
