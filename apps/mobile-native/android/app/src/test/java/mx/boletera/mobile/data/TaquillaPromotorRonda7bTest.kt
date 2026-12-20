package mx.boletera.mobile.data

import mx.boletera.mobile.ui.promotor.ladoDelAnillo
import mx.boletera.mobile.ui.promotor.ladoDelAnilloAcotado
import mx.boletera.mobile.ui.promotor.tamCifraDelAnilloEn
import mx.boletera.mobile.ui.taquilla.sinCifrasHuerfanas
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 7 del capataz (Android): lugares legibles de Entregar, cifras sin huérfanas, anillo con tope y nombre del CSV. */
class TaquillaPromotorRonda7bTest {
    private val nbsp = '\u00A0'

    // ── A6-TAQUILLA-25: «General-GA-8» se dice como en Puerta ──

    @Test
    fun lugarCrudoSeDiceEnVozAlta() {
        assertEquals("General · Fila${nbsp}GA · Asiento${nbsp}8", lugarLegible("General-GA-8"))
        assertEquals("Platea 104 · Fila${nbsp}C · Asiento${nbsp}3", lugarLegible("Platea 104-C-3"))
        assertEquals("Entrada general", lugarLegible("GA"))
        assertEquals("Entrada general", lugarLegible("  "))
    }

    @Test
    fun lugarYaLegibleNoSeToca() {
        assertEquals("Sección A · Fila 3 · Asiento 12", lugarLegible("Sección A · Fila 3 · Asiento 12"))
        assertEquals("Zona 1", lugarLegible("Zona 1"))
    }

    @Test
    fun resumenDeLaOrdenUsaElLugarLegible() {
        val b = { lugar: String -> PosBoletoOrden("c", "SOLD", lugar) }
        assertEquals(
            "2 × General · Fila${nbsp}GA · Asiento${nbsp}8, Entrada general",
            resumenDeBoletos(listOf(b("General-GA-8"), b("General-GA-8"), b("GA"))),
        )
    }

    // ── A6-TAQUILLA-12: el desglose no deja «IVA» y su cifra en renglones distintos ──

    @Test
    fun desgloseSinCifrasHuerfanas() {
        val d = desgloseDeTotal(780.0, 120.0, 82.8).sinCifrasHuerfanas()
        assertTrue(d.contains("IVA${nbsp}\$82.80"))
        assertTrue(d.contains("servicio${nbsp}\$120.00"))
        assertFalse("ningún espacio normal antes de un importe", d.contains(" \$"))
        // El texto que se lee es el mismo: solo cambia el tipo de espacio.
        assertEquals(desgloseDeTotal(780.0, 120.0, 82.8).replace(Regex("[ ]"), " "), d.replace(nbsp, ' '))
    }

    // ── A6-PROMOTOR-07: anillo de Entradas con tope en dp ──

    @Test
    fun anilloDeEntradasConTope() {
        assertEquals(176f, ladoDelAnilloAcotado(1.0f, apaisado = false), 0.01f)
        assertEquals(200f, ladoDelAnilloAcotado(2.0f, apaisado = false), 0.01f)
        assertEquals(152f, ladoDelAnilloAcotado(1.0f, apaisado = true), 0.01f)
        // La regla sin tope sigue como estaba (los tests de la ronda 3 no cambian).
        assertEquals(264f, ladoDelAnillo(2.0f), 0.01f)
    }

    @Test
    fun cifraDelAnilloAcotadoCabeEnElAro() {
        val lado = ladoDelAnilloAcotado(2.0f, apaisado = false)
        val sp = tamCifraDelAnilloEn(lado, caracteres = 5, fontScale = 2.0f)
        // sp × escala = dp en pantalla: 5 caracteres de 0.56 em no pasan del 80 % del aro.
        assertTrue(sp * 2.0f * 0.56f * 5 <= lado * 0.8f + 0.01f)
        assertTrue(sp <= 48f)
    }

    // ── A6-PROMOTOR-11: el nombre del CSV sale del título, sin acentos rotos ──

    @Test
    fun nombreDelCsvDelTituloConAcentos() {
        val ahora = 1_766_000_000_000L
        val nombre = nombreArchivoVentas("Función de Hoy · Demo de Puerta", ahora)
        assertTrue(nombre, nombre.startsWith("ventas-funcion-de-hoy-demo-de-puerta-"))
        assertTrue(nombre.endsWith(".csv"))
        assertFalse(nombre.contains("funci-n"))
    }

    // ── A6-PROMOTOR-05: el anillo del héroe dice «<1 %» como el Perfil ──

    @Test
    fun porcentajeSuaveDelHeroe() {
        assertEquals("<1 %", FormatoEquipo.pctSuave(6, 22_300))
        assertEquals("0 %", FormatoEquipo.pctSuave(0, 22_300))
        assertEquals("50 %", FormatoEquipo.pctSuave(50, 100))
    }
}
