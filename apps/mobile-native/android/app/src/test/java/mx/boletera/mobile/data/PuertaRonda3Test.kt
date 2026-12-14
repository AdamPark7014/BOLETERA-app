package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 3 del capataz en la Puerta: admitir por persona (PU-G4) y avisos aparte de rechazos (PU-G5). */
class PuertaRonda3Test {

    private fun boleto(id: String, titular: String?, estado: String, correo: String? = "ana@correo.mx", asiento: String = "1") =
        PuertaBoletoBuscado(id, "BT-$id", titular, correo, "Cielo 301", "C", asiento, estado, "General", null)

    @Test
    fun losBoletosDeUnaPersonaSeAgrupanSinImportarMayusculas() {
        val lista = listOf(
            boleto("1", "Ana García Ruiz", "SOLD", asiento = "7"),
            boleto("2", "ana garcía ruiz", "USED", asiento = "4"),
            boleto("3", "Ana García Ruiz", "SOLD", asiento = "3"),
            boleto("4", "Luis Pérez", "SOLD", correo = "luis@correo.mx"),
        )
        val grupos = agruparPorTitular(lista)
        assertEquals(2, grupos.size)
        assertEquals(3, grupos[0].boletos.size)
        assertEquals("Ana García Ruiz", grupos[0].titular)
        assertEquals(1, grupos[1].boletos.size)
    }

    @Test
    fun elMismoNombreConOtroCorreoSonPersonasDistintas() {
        val lista = listOf(
            boleto("1", "Ana García", "SOLD", correo = "a@x.mx"),
            boleto("2", "Ana García", "SOLD", correo = "b@x.mx"),
        )
        assertEquals(2, agruparPorTitular(lista).size)
    }

    @Test
    fun sinTitularCadaBoletoEsSuPropioGrupo() {
        val lista = listOf(boleto("1", null, "SOLD"), boleto("2", null, "SOLD"), boleto("3", "  ", "SOLD"))
        assertEquals(3, agruparPorTitular(lista).size)
    }

    @Test
    fun elResumenDiceCuantosEntraronYCuantosFaltan() {
        val g = agruparPorTitular(
            listOf(
                boleto("1", "Ana", "USED"),
                boleto("2", "Ana", "USED"),
                boleto("3", "Ana", "SOLD"),
                boleto("4", "Ana", "SOLD"),
                boleto("5", "Ana", "SOLD"),
            ),
        ).single()
        assertEquals("5 boletos · 2 ya entraron · 3 sin usar", g.resumen)
        assertEquals(2, g.yaEntraron)
        assertEquals(3, g.sinUsar)
    }

    @Test
    fun enEntradaPasanLosSinUsarYEnSalidaLosQueYaEntraron() {
        val g = agruparPorTitular(listOf(boleto("1", "Ana", "USED"), boleto("2", "Ana", "SOLD"), boleto("3", "Ana", "RESOLD"))).single()
        assertEquals(listOf("2"), g.quePasan(ModoPuerta.ENTRADA).map { it.id })
        assertEquals(listOf("1"), g.quePasan(ModoPuerta.SALIDA).map { it.id })
    }

    @Test
    fun unGrupoSinNadaQueDecirNoEnsuciaElResumen() {
        val g = agruparPorTitular(listOf(boleto("1", "Ana", "RESOLD"), boleto("2", "Ana", "RESOLD"))).single()
        assertEquals("2 boletos", g.resumen)
        assertTrue(g.quePasan(ModoPuerta.ENTRADA).isEmpty())
    }

    // ── Cifras de la sesión: los avisos van aparte y las líneas viejas se siguen leyendo ──

    @Test
    fun losAvisosSeGuardanYSeLeen() {
        val c = ContadoresPuerta(escaneos = 12, entradas = 9, salidas = 2, rechazos = 1, dentro = 7, avisos = 3)
        assertEquals(c, ContadoresPuerta.deLinea(c.enLinea()))
        assertEquals(3, ContadoresPuerta.deLinea(c.enLinea()).avisos)
    }

    @Test
    fun unaLineaGuardadaAntesDeLosAvisosSigueValiendo() {
        val vieja = ContadoresPuerta.deLinea("12|9|2|1|7")
        assertEquals(ContadoresPuerta(12, 9, 2, 1, 7, 0), vieja)
    }
}
