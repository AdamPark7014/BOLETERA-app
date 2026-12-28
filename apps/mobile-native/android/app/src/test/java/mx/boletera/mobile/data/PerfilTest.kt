package mx.boletera.mobile.data

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PerfilTest {
    @After
    fun sinListaDelServidor() = ModulosDelServidor.poner(null, null)

    @Test
    fun laListaDelServidorMandaSobreLaCopiaDeLaApp() {
        ModulosDelServidor.poner("finance", listOf("admin.reportes", "puerta.escanear", "modulo.que.esta.app.no.conoce"))
        assertEquals(listOf(Perfil.ADMIN, Perfil.PUERTA), perfilesDisponibles("FINANCE"))
        assertTrue(puedeVerReportes("FINANCE"))
        assertFalse(puedeVerOrdenes("FINANCE"))
        // La lista es de ese rol: a otro no se le aplica.
        assertTrue(puedeVerOrdenes("ADMIN"))
    }

    @Test
    fun sinListaDelServidorValeLaCopia() {
        ModulosDelServidor.poner("FINANCE", emptyList())
        assertTrue(puedeVerOrdenes("FINANCE"))
        assertTrue(modulosDe("ROL_NUEVO").isEmpty())
        assertFalse(modulosDe("ADMIN").any { it.endsWith(".boletos") })
    }

    @Test
    fun unServidorAnteriorNoEscondeLosModulosRecientes() {
        ModulosDelServidor.poner("VENUE_MANAGER", listOf("admin.eventos"))
        assertEquals(setOf("admin.eventos", "admin.equipo", "admin.cajas", "admin.artistas", "admin.abonos"), modulosDe("VENUE_MANAGER"))
        ModulosDelServidor.poner("VENUE_MANAGER", listOf("admin.eventos", "admin.cajas"))
        assertEquals(setOf("admin.eventos", "admin.cajas"), modulosDe("VENUE_MANAGER"))
    }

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

    @Test
    fun compradorVaAlFinalYLasCuentasDeAdministracionNoLoTienen() {
        val roles = listOf(
            "CUSTOMER", "PROMOTER", "VENUE_MANAGER", "ARTIST", "ADMIN", "SUPER_ADMIN", "TAQUILLA",
            "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "SCANNER", "FINANCE", "MARKETING", "SUPPORT",
            "AUDITOR", "AFFILIATE", null, "",
        )
        for (r in roles) {
            val lista = perfilesDisponibles(r)
            if (perfilDe(r) == Perfil.ADMIN) {
                assertFalse("$r: sin Comprador", Perfil.COMPRADOR in lista)
            } else {
                assertEquals("$r: Comprador al final", Perfil.COMPRADOR, lista.last())
            }
            assertEquals("$r: sin modos repetidos", lista.size, lista.toSet().size)
        }
    }

    @Test
    fun elCompradorPuroNoVeSelectorDeModos() {
        assertEquals(listOf(Perfil.COMPRADOR), perfilesDisponibles("CUSTOMER"))
        assertEquals(listOf(Perfil.COMPRADOR), perfilesDisponibles(null))
    }

    @Test
    fun losModosDeTrabajoSiguenSoloALosPermisosDelApi() {
        assertEquals(listOf(Perfil.ADMIN, Perfil.TAQUILLA, Perfil.PUERTA), perfilesDisponibles("SUPER_ADMIN"))
        assertEquals(listOf(Perfil.ADMIN), perfilesDisponibles("FINANCE"))
        assertEquals(listOf(Perfil.PROMOTOR, Perfil.COMPRADOR), perfilesDisponibles("PROMOTER"))
        assertEquals(listOf(Perfil.TAQUILLA, Perfil.PUERTA, Perfil.COMPRADOR), perfilesDisponibles("TAQUILLA"))
        assertEquals(listOf(Perfil.PUERTA, Perfil.COMPRADOR), perfilesDisponibles("SCANNER"))
        assertFalse(Perfil.TAQUILLA in perfilesDisponibles("FINANCE"))
        assertFalse(Perfil.PUERTA in perfilesDisponibles("TAQUILLA_SUPERVISOR"))
        assertFalse(Perfil.ADMIN in perfilesDisponibles("SCANNER"))
    }

    @Test
    fun soloElCompradorDeVerdadSeBorraDesdeLaAppDelComprador() {
        assertTrue(puedeBorrarseDesdeComprador("CUSTOMER"))
        assertTrue(puedeBorrarseDesdeComprador(null))
        for (r in listOf("SUPER_ADMIN", "ADMIN", "FINANCE", "PROMOTER", "TAQUILLA", "SCANNER")) {
            assertFalse("$r no se borra solo", puedeBorrarseDesdeComprador(r))
        }
    }

    @Test
    fun elPerfilElegidoQueYaNoEstaDisponibleVuelveAlDelRol() {
        // La lógica de SessionStore.perfilActivo: un perfil guardado que el rol ya no permite se ignora.
        val elegido = Perfil.TAQUILLA
        val vigente = elegido.takeIf { it in perfilesDisponibles("FINANCE") } ?: perfilDe("FINANCE")
        assertEquals(Perfil.ADMIN, vigente)
        // Quien administra y traía guardado el perfil de comprador de una versión anterior abre en Admin, sin preguntarle nada.
        val comprador = Perfil.COMPRADOR.takeIf { it in perfilesDisponibles("ADMIN") } ?: perfilDe("ADMIN")
        assertEquals(Perfil.ADMIN, comprador)
        assertFalse(debeElegirPerfil("ADMIN", Perfil.COMPRADOR))
        assertTrue(debeElegirPerfil("ADMIN", null))
        assertFalse(debeElegirPerfil("FINANCE", null))
    }
}
