package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AccesiblesTest {
    private fun asientos(accesible: BooleanArray?) = AsientosMapa(
        ids = arrayOf("a1", "a2", "a3", "a4"),
        xs = FloatArray(4) { it * 10f },
        ys = FloatArray(4) { 5f },
        filas = Array(4) { "C" },
        numeros = arrayOf("1", "2", "3", "4"),
        palcos = IntArray(4),
        restringido = BooleanArray(4),
        letrerosDeFila = emptyList(),
        accesible = accesible ?: BooleanArray(0),
    )

    @Test
    fun soloSeOfreceLoAccesibleQueEstaLibreAhora() {
        val a = asientos(booleanArrayOf(true, true, false, true))
        val estados = mapOf(
            "a1" to EstadoAsiento.DISPONIBLE,
            "a2" to EstadoAsiento.APARTADO, // alguien lo tiene apartado
            "a3" to EstadoAsiento.DISPONIBLE, // libre, pero no accesible
            "a4" to EstadoAsiento.VENDIDO,
        )
        assertEquals(listOf(0), a.indicesAccesiblesLibres(estados))
    }

    @Test
    fun sinEstadosLeidosOSinMarcasNoSeOfreceNada() {
        assertTrue(asientos(booleanArrayOf(true, true, true, true)).indicesAccesiblesLibres(emptyMap()).isEmpty())
        val libres = mapOf("a1" to EstadoAsiento.DISPONIBLE)
        assertTrue(asientos(null).indicesAccesiblesLibres(libres).isEmpty())
        assertFalse(asientos(null).esAccesible(0))
    }

    @Test
    fun leeLaMarcaDeAccesibleComoLaWeb() {
        assertTrue(asientoAccesibleDeJson(JSONObject("""{"id":"x","metadata":{"accessible":true}}""")))
        assertTrue(asientoAccesibleDeJson(JSONObject("""{"id":"x","tier":"WHEELCHAIR"}""")))
        assertTrue(asientoAccesibleDeJson(JSONObject("""{"id":"x","tier":"pmr"}""")))
        assertFalse(asientoAccesibleDeJson(JSONObject("""{"id":"x","metadata":{"accessible":false}}""")))
        assertFalse(asientoAccesibleDeJson(JSONObject("""{"id":"x","metadata":{"box":3}}""")))
        assertFalse(asientoAccesibleDeJson(JSONObject("""{"id":"x"}""")))
    }
}
