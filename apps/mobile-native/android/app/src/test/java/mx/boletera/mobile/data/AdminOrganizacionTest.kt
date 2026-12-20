package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quién ve qué en Perfil › Mi organización. Cada fila sale solo a los roles que el API acepta (nada que dé 403). */
class AdminOrganizacionTest {

    private val todosLosRoles = listOf(
        "SUPER_ADMIN", "ADMIN", "VENUE_MANAGER", "FINANCE", "MARKETING", "AUDITOR", "SUPPORT", "PROMOTER", "BOX_OFFICE", "GATE_STAFF", "USER", "", null,
    )

    @Test
    fun `quien administra ve las cuatro pantallas en su organizacion`() {
        val todas = listOf(DestinoDeOrganizacion.MARCA, DestinoDeOrganizacion.ARTISTAS, DestinoDeOrganizacion.PROMOTORES, DestinoDeOrganizacion.ABONOS)
        assertEquals(todas, destinosDeOrganizacion("ADMIN", "org1"))
        assertEquals(todas, destinosDeOrganizacion("SUPER_ADMIN", "org1"))
        assertEquals("el rol llega en cualquier mayuscula", todas, destinosDeOrganizacion(" admin ", "org1"))
    }

    @Test
    fun `la gerencia de recinto solo lee artistas y abonos`() {
        assertEquals(listOf(DestinoDeOrganizacion.ARTISTAS, DestinoDeOrganizacion.ABONOS), destinosDeOrganizacion("VENUE_MANAGER", "org1"))
        assertFalse(puedeEditarArtistas("VENUE_MANAGER"))
        assertFalse(puedeEditarAbonos("VENUE_MANAGER"))
        assertFalse(puedeGestionarPromotores("VENUE_MANAGER"))
        assertFalse(puedeVerMarca("VENUE_MANAGER"))
    }

    @Test
    fun `los demas roles no ven ninguna pantalla de la organizacion`() {
        // PROMOTER figura en algunos @Roles del API, pero el guard lo rechaza fuera de promoter/*: aquí nunca entra.
        for (rol in listOf("FINANCE", "MARKETING", "AUDITOR", "SUPPORT", "PROMOTER", "BOX_OFFICE", "GATE_STAFF", "USER", "", null)) {
            assertEquals("rol $rol", emptyList<DestinoDeOrganizacion>(), destinosDeOrganizacion(rol, "org1"))
            assertFalse("rol $rol", puedeVerMarca(rol))
            assertFalse("rol $rol", puedeVerArtistas(rol))
            assertFalse("rol $rol", puedeEditarArtistas(rol))
            assertFalse("rol $rol", puedeGestionarPromotores(rol))
            assertFalse("rol $rol", puedeVerAbonos(rol))
            assertFalse("rol $rol", puedeEditarAbonos(rol))
            assertFalse("rol $rol", puedeEditarCupones(rol))
        }
    }

    @Test
    fun `quien puede editar tambien puede ver, nunca al reves`() {
        for (rol in todosLosRoles) {
            if (puedeEditarArtistas(rol)) assertTrue(puedeVerArtistas(rol))
            if (puedeEditarAbonos(rol)) assertTrue(puedeVerAbonos(rol))
            if (puedeEditarCupones(rol)) assertTrue(puedeVerCupones(rol))
        }
        assertTrue(puedeVerCupones("VENUE_MANAGER"))
        assertFalse(puedeEditarCupones("VENUE_MANAGER"))
    }

    @Test
    fun `sin organizacion propia no hay nada que abrir`() {
        assertEquals(emptyList<DestinoDeOrganizacion>(), destinosDeOrganizacion("ADMIN", null))
        assertEquals(emptyList<DestinoDeOrganizacion>(), destinosDeOrganizacion("ADMIN", "  "))
        assertEquals(emptyList<DestinoDeOrganizacion>(), destinosDeOrganizacion("SUPER_ADMIN", null))
    }

    @Test
    fun `la plataforma que mira otra organizacion solo ve marca y abonos, que viajan con la organizacion`() {
        // Artistas y promotores el API los resuelve con la organización del token: con otra elegida darían los de la propia.
        assertEquals(
            listOf(DestinoDeOrganizacion.MARCA, DestinoDeOrganizacion.ABONOS),
            destinosDeOrganizacion("SUPER_ADMIN", "org1", "org2"),
        )
        assertEquals(
            listOf(DestinoDeOrganizacion.MARCA, DestinoDeOrganizacion.ABONOS),
            destinosDeOrganizacion("SUPER_ADMIN", null, "org2"),
        )
        // Elegir la propia es lo mismo que no elegir.
        assertEquals(4, destinosDeOrganizacion("SUPER_ADMIN", "org1", "org1").size)
    }

    @Test
    fun `la organizacion de trabajo es la elegida y si no la propia`() {
        assertEquals("org2", organizacionDeTrabajo("org1", "org2"))
        assertEquals("org1", organizacionDeTrabajo("org1", null))
        assertEquals("org1", organizacionDeTrabajo("org1", " "))
        assertEquals(null, organizacionDeTrabajo(null, null))
    }

    @Test
    fun `la consulta de organizacion solo se manda cuando no es la propia`() {
        assertEquals("", consultaDeOrganizacion("org1", null))
        assertEquals("", consultaDeOrganizacion("org1", "org1"))
        assertEquals("?organizationId=org2", consultaDeOrganizacion("org1", "org2"))
        assertEquals("?organizationId=org2", consultaDeOrganizacion(null, "org2"))
        assertEquals("?organizationId=a+b%26c", consultaDeOrganizacion("org1", "a b&c"))
    }

    @Test
    fun `cada destino tiene titulo y resumen para su fila`() {
        for (d in DestinoDeOrganizacion.entries) {
            assertTrue(d.titulo.isNotBlank())
            assertTrue(d.resumen.isNotBlank())
        }
    }
}
