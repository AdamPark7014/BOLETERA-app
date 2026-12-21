package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RecintosGuardadosTest {

    private val lista = listOf(
        Recinto("v1", "Auditorio Metropolitano", "auditorio", "Puebla", 5634, 3, 5, EstadoMapa.PUBLICADO, 3, "2026-12-18T10:00:00Z"),
        Recinto("v2", "Teatro Principal", "teatro", "Cholula", 1200, 0, 0, null, null, null),
    )

    @Test fun `una lista guardada vuelve igual`() {
        assertEquals(lista, recintosDeTexto(recintosATexto(lista)))
    }

    @Test fun `un recinto sin mapa conserva sus huecos`() {
        val r = recintosDeTexto(recintosATexto(lista))!![1]
        assertNull(r.estadoMapa)
        assertNull(r.version)
        assertNull(r.actualizado)
    }

    @Test fun `texto dañado o de otra version no da lista`() {
        assertNull(recintosDeTexto("no es json"))
        assertNull(recintosDeTexto("""{"v":9,"r":[]}"""))
        assertNull(recintosDeTexto(""))
    }

    @Test fun `una lista vacia guardada es una lista vacia, no nada`() {
        assertEquals(emptyList<Recinto>(), recintosDeTexto(recintosATexto(emptyList())))
    }
}
