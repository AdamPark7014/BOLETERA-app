package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** «Inventario bajo» con 0 por vender es AGOTADO: el título dice lo que pasa (capturas reales de iPhone, ronda 1). */
class AlertaInventarioTest {

    private fun alerta(titulo: String, explicacion: String, etiqueta: String = "General", severidad: String = "critical") =
        AlertaOperativa("inv-1", "inventory", severidad, titulo, explicacion, "", "offer", "o1", etiqueta)

    @Test
    fun conCeroPorVender_dice_agotado() {
        val (titulo, detalle) = textoDeAlertaDeInventario(alerta("Inventario bajo — General", "Quedan 0 de 40 en Concierto de Prueba 2026."))
        assertEquals("Agotado — General", titulo)
        assertEquals("Se vendieron los 40 de Concierto de Prueba 2026.", detalle)
    }

    @Test
    fun conPocosPorVender_seQuedaComoLoDiceElServidor() {
        val (titulo, detalle) = textoDeAlertaDeInventario(alerta("Inventario bajo — VIP", "Quedan 3 de 60 en Gala.", "VIP"))
        assertEquals("Inventario bajo — VIP", titulo)
        assertEquals("Quedan 3 de 60 en Gala.", detalle)
    }

    @Test
    fun unaExplicacionQueNoSeEntiende_noSeInventa() {
        val (titulo, detalle) = textoDeAlertaDeInventario(alerta("Inventario bajo — X", ""))
        assertEquals("Inventario bajo — X", titulo)
        assertNull(detalle)
    }

    @Test
    fun quedan10_noEsAgotado() {
        assertEquals("Inventario bajo — A", textoDeAlertaDeInventario(alerta("Inventario bajo — A", "Quedan 10 de 100 en E.")).first)
    }

    @Test
    fun enLaListaPorAtender_elAgotadoSale_conSuTitulo() {
        val items = itemsPorAtender(null, listOf(alerta("Inventario bajo — General", "Quedan 0 de 40 en E.")), emptyList())
        assertEquals("Agotado — General", items.single().titulo)
    }
}
