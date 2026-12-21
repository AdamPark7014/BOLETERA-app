package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Las devoluciones pendientes («Devuelve $X al cliente») viven en el teléfono hasta «Ya lo devolví». Mismas semánticas que
 * `packages/shared/src/pending-refund-store.ts` (y sus pruebas): sin duplicar por id, de la más vieja a la más nueva, y un dato
 * dañado se ignora sin romper la pantalla.
 */
class TaquillaDevolucionesTest {

    /** Un almacén en memoria: lo que SharedPreferences hace en el teléfono. */
    private class AlmacenFalso(var texto: String? = null) : AlmacenDeDevoluciones {
        var escrituras = 0
        override fun leer(): String? = texto
        override fun escribir(json: String) {
            texto = json
            escrituras++
        }
    }

    private fun devolucion(id: String, creada: String, monto: Double = 500.0, origen: OrigenDeDevolucion = OrigenDeDevolucion.SERVIDOR) =
        DevolucionPendiente(
            id = id,
            publicId = if (origen == OrigenDeDevolucion.SERVIDOR) id else null,
            monto = monto,
            efectivo = monto,
            tarjeta = 0.0,
            moneda = "MXN",
            origen = origen,
            creadaIso = creada,
        )

    @Test
    fun sinNadaGuardado_noHayDevoluciones() {
        assertTrue(DevolucionesPendientes(AlmacenFalso()).leer().isEmpty())
    }

    @Test
    fun agregaYLeeDeLaMasViejaALaMasNueva() {
        val tienda = DevolucionesPendientes(AlmacenFalso())
        tienda.agregar(devolucion("BT-2", "2026-12-21T10:05:00.000Z"))
        tienda.agregar(devolucion("BT-1", "2026-12-21T10:00:00.000Z"))
        tienda.agregar(devolucion("BT-3", "2026-12-21T10:10:00.000Z"))
        assertEquals(listOf("BT-1", "BT-2", "BT-3"), tienda.leer().map { it.id })
    }

    @Test
    fun noDuplicaPorId_y_seQuedaConLaPrimera() {
        val almacen = AlmacenFalso()
        val tienda = DevolucionesPendientes(almacen)
        tienda.agregar(devolucion("BT-1", "2026-12-21T10:00:00.000Z", monto = 500.0))
        val escrituras = almacen.escrituras
        val lista = tienda.agregar(devolucion("BT-1", "2026-12-21T10:30:00.000Z", monto = 999.0))
        assertEquals(1, lista.size)
        assertEquals(500.0, lista.single().monto, 0.001)
        assertEquals("2026-12-21T10:00:00.000Z", lista.single().creadaIso)
        assertEquals("un duplicado no escribe otra vez", escrituras, almacen.escrituras)
    }

    @Test
    fun resolverQuitaSoloEsa() {
        val tienda = DevolucionesPendientes(AlmacenFalso())
        tienda.agregar(devolucion("BT-1", "2026-12-21T10:00:00.000Z"))
        tienda.agregar(devolucion("BT-2", "2026-12-21T10:05:00.000Z"))
        assertEquals(listOf("BT-2"), tienda.resolver("BT-1").map { it.id })
        assertEquals(listOf("BT-2"), tienda.leer().map { it.id })
        // Resolver una que no existe no toca nada.
        assertEquals(listOf("BT-2"), tienda.resolver("BT-99").map { it.id })
        assertTrue(tienda.resolver("BT-2").isEmpty())
        assertTrue(tienda.leer().isEmpty())
    }

    @Test
    fun sobreviveACerrarLaApp_otraInstanciaLeeLoMismo() {
        val almacen = AlmacenFalso()
        DevolucionesPendientes(almacen).agregar(devolucion("local-1", "2026-12-21T10:00:00.000Z", 250.5, OrigenDeDevolucion.TOTAL_CANCELADO))
        val reabierta = DevolucionesPendientes(almacen).leer().single()
        assertEquals("local-1", reabierta.id)
        assertNull(reabierta.publicId)
        assertEquals(250.5, reabierta.monto, 0.001)
        assertEquals(OrigenDeDevolucion.TOTAL_CANCELADO, reabierta.origen)
        assertEquals("MXN", reabierta.moneda)
    }

    @Test
    fun guardaConLasMismasLlavesQueLaWeb() {
        val almacen = AlmacenFalso()
        DevolucionesPendientes(almacen).agregar(
            DevolucionPendiente("BT-12", "BT-12", 500.0, 50.0, 450.0, "MXN", OrigenDeDevolucion.SERVIDOR, "2026-12-21T10:00:00.000Z"),
        )
        val o = JSONArray(almacen.texto!!).getJSONObject(0)
        assertEquals("BT-12", o.getString("id"))
        assertEquals("BT-12", o.getString("publicId"))
        assertEquals(500.0, o.getDouble("amount"), 0.001)
        assertEquals(50.0, o.getDouble("cash"), 0.001)
        assertEquals(450.0, o.getDouble("card"), 0.001)
        assertEquals("MXN", o.getString("currency"))
        assertEquals("SERVER", o.getString("origin"))
        assertEquals("2026-12-21T10:00:00.000Z", o.getString("createdAt"))
    }

    @Test
    fun datoDanado_seIgnora() {
        assertTrue(DevolucionesPendientes(AlmacenFalso("esto no es json")).leer().isEmpty())
        assertTrue(DevolucionesPendientes(AlmacenFalso("{\"id\":\"x\"}")).leer().isEmpty())
        assertTrue(DevolucionesPendientes(AlmacenFalso("")).leer().isEmpty())
    }

    @Test
    fun entradasInvalidas_seDescartanYLasBuenasSeQuedan() {
        val bueno = devolucion("BT-1", "2026-12-21T10:00:00.000Z").aJson()
        val sinFecha = JSONObject(bueno.toString()).put("id", "BT-5")
        sinFecha.remove("createdAt")
        val arreglo = JSONArray()
            .put("texto suelto")
            .put(JSONObject(bueno.toString()).put("id", ""))
            .put(JSONObject(bueno.toString()).put("id", "BT-2").put("amount", 0))
            .put(JSONObject(bueno.toString()).put("id", "BT-3").put("amount", "500"))
            .put(JSONObject(bueno.toString()).put("id", "BT-4").put("cash", "mucho"))
            .put(sinFecha)
            .put(bueno)
        val tienda = DevolucionesPendientes(AlmacenFalso(arreglo.toString()))
        assertEquals(listOf("BT-1"), tienda.leer().map { it.id })
        // Agregar sobre un almacén con basura deja solo lo válido.
        assertEquals(listOf("BT-1", "BT-9"), tienda.agregar(devolucion("BT-9", "2026-12-21T11:00:00.000Z")).map { it.id })
    }

    @Test
    fun unOrigenDesconocido_seLeeComoDelServidor() {
        val o = devolucion("BT-1", "2026-12-21T10:00:00.000Z").aJson().put("origin", "OTRO")
        val d = DevolucionesPendientes(AlmacenFalso(JSONArray().put(o).toString())).leer().single()
        assertEquals(OrigenDeDevolucion.SERVIDOR, d.origen)
    }
}
