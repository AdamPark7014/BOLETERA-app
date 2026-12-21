package mx.boletera.mobile.ui.recintos

import androidx.compose.ui.graphics.Color
import kotlinx.coroutines.CancellationException
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.MapaEditable
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException

/** Lo puro de las pantallas de Recintos: fallas dichas en palabras, color de una zona y la vista que se pinta. */
class RecintosUiTest {

    @Test fun `un 401 es sesion vencida y un 403 conserva la frase del servidor`() {
        assertEquals(TipoFalla.SESION, fallaDe(ApiException(401, "x")).tipo)
        val p = fallaDe(ApiException(403, "No tienes permiso para publicar este mapa."))
        assertEquals(TipoFalla.PERMISO, p.tipo)
        assertEquals("No tienes permiso para publicar este mapa.", p.mensaje)
    }

    @Test fun `sin senal es codigo cero o un error de red`() {
        assertEquals(TipoFalla.SIN_SENAL, fallaDe(ApiException(0, "x")).tipo)
        assertEquals(TipoFalla.SIN_SENAL, fallaDe(IOException("boom")).tipo)
    }

    @Test fun `un tiempo agotado no se confunde con falta de senal`() {
        val f = fallaDe(SocketTimeoutException("timeout"))
        assertEquals(TipoFalla.OTRA, f.tipo)
        assertTrue(f.mensaje.contains("tardó"))
    }

    @Test fun `un 429 pide esperar y un 5xx deja la frase del servidor`() {
        assertTrue(fallaDe(ApiException(429, "x")).mensaje.contains("Espera"))
        assertEquals("La IA no contestó.", fallaDe(ApiException(503, "La IA no contestó.")).mensaje)
    }

    @Test fun `la cancelacion no es una falla y se relanza`() {
        try {
            fallaDe(CancellationException("cancelado"))
            fail("debía relanzar")
        } catch (e: CancellationException) {
            assertEquals("cancelado", e.message)
        }
    }

    @Test fun `el color de una zona sale de su hex y un valor raro cae al respaldo`() {
        val gris = Color(128, 128, 128)
        assertEquals(Color(212, 175, 55), colorDeHex("#d4af37", gris))
        assertEquals(Color(212, 175, 55), colorDeHex("D4AF37", gris))
        assertEquals(gris, colorDeHex("#fff", gris))
        assertEquals(gris, colorDeHex("no-es-color", gris))
        assertEquals(gris, colorDeHex(null, gris))
    }

    @Test fun `los megas se dicen con un decimal y punto`() {
        assertEquals("0.0 MB", formatoMB(0))
        assertEquals("3.2 MB", formatoMB(3_200_000))
        assertEquals("7.0 MB", formatoMB(7_000_000))
    }

    private fun mapaChico(): MapaEditable {
        val asientos = JSONArray()
        for (i in 0 until 6) {
            asientos.put(
                JSONObject().put("id", "a-$i").put("label", "A-$i").put("row", "A").put("x", i * 22.0).put("y", 0.0).put("elevation", 0.0)
                    .put("position", JSONObject().put("x", i * 22.0).put("y", 0.0).put("z", 0.0)),
            )
        }
        val zona = JSONObject().put("id", "z1").put("name", "Platea").put("slug", "platea").put("color", "#d4af37").put("seats", asientos)
        val mapa = JSONObject()
            .put("version", 3)
            .put("viewport", JSONObject().put("width", 600).put("height", 400))
            .put("venue", JSONObject().put("scale", 40).put("stage", JSONObject().put("x", 0).put("y", -120).put("width", 120).put("depth", 40).put("kind", "stage")))
            .put("sections", JSONArray().put(zona))
        return MapaEditable.desdeJson(mapa)
    }

    @Test fun `la vista trae el color y el nombre de cada zona por su id`() {
        val vista = vistaDe(mapaChico())
        assertNotNull(vista)
        assertEquals(Color(212, 175, 55), vista!!.colores["z1"])
        assertEquals("Platea", vista.nombres["z1"])
        assertEquals(1, vista.mapa.secciones.size)
    }

    @Test fun `una zona de pie dice cuantos de pie o, si el dato falta, solo de pie`() {
        fun zona(json: String) = MapaEditable.desdeJson(JSONObject("""{"sections":[$json]}""")).zonas.first()
        assertEquals("40 de pie", cifraDeZona(zona("""{"id":"p","name":"Pista","color":"#a855f7","capacity":40,"seats":[]}""")))
        assertEquals("De pie", cifraDeZona(zona("""{"id":"p","name":"Pista","color":"#a855f7","seats":[]}""")))
        assertEquals("De pie", cifraDeZona(zona("""{"id":"p","name":"Pista","color":"#a855f7","capacity":0,"seats":[]}""")))
        val conButacas = zona("""{"id":"v","name":"VIP","color":"#d4af37","seats":[{"id":"a","label":"A-1","row":"A","x":1,"y":1},{"id":"b","label":"A-2","row":"A","x":2,"y":1}]}""")
        assertEquals("2", cifraDeZona(conButacas))
    }

    @Test fun `un mapa vacio no arma vista`() {
        assertEquals(null, vistaDe(MapaEditable.vacioNuevo()))
    }
}
