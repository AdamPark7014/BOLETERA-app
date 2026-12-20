package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RenovarSesionTest {
    @Test
    fun leeElParNuevo() {
        val r = parseSesionRenovada("""{"accessToken":"a1","refreshToken":"r1","user":{"id":"u"}}""")
        assertEquals(SesionRenovada("a1", "r1"), r)
    }

    @Test
    fun sinRenovacionEnServidoresViejos() {
        assertEquals(SesionRenovada("a1", null), parseSesionRenovada("""{"accessToken":"a1","user":{}}"""))
    }

    @Test
    fun sinTokenDeAccesoNoSirve() {
        assertNull(parseSesionRenovada("""{"refreshToken":"r1"}"""))
        assertNull(parseSesionRenovada("""{"accessToken":"  "}"""))
        assertNull(parseSesionRenovada("no es json"))
    }
}
