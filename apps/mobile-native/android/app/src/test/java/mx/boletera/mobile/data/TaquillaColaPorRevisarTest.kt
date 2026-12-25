package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Ventas sin señal que el servidor NO aceptó (21-12-2026): el cliente ya pagó en efectivo, así que quedan «Por revisar» con su motivo,
 * se guardan en el teléfono y solo las mueve el cajero. Nunca se descartan en silencio ni se reenvían con otra clave.
 */
class TaquillaColaPorRevisarTest {

    private fun checkout(id: String, extra: String = "") =
        """{"eventId":"e1","offerId":"o1","quantity":2,"paymentMethod":"CASH","clientSaleId":"$id","cashReceived":500,"changeGiven":0,"expectedTotal":500$extra}"""

    private fun venta(id: String, creada: Long = 1L, extra: String = "", total: Double = 500.0) = VentaEnCola(
        clientSaleId = id,
        terminalId = "t1",
        sessionId = "s1",
        checkoutData = checkout(id, extra),
        total = total,
        estimado = true,
        boletos = 2,
        resumen = "2 × Pista",
        creadaMs = creada,
        recibido = 500.0,
        cambio = 0.0,
    )

    // ───────────── Qué hacer con lo que contestó offline/sync ─────────────

    @Test
    fun leeLosFailuresDelSync() {
        val r = parseResultadoEnvioCola(
            """{"synced":0,"failed":1,"errors":["x"],"failures":[{"clientSaleId":"a","code":"SETTLEMENT_REFUND_REQUIRED","message":"Hay que devolver","publicId":"BT-12","refundAmount":500,"currency":"MXN","paymentMethod":"CASH"},{"clientSaleId":"b","code":"ORDER_TOTAL_CHANGED","message":"Cambió","expectedTotal":500,"total":575}],"mode":"ONLINE"}""",
        )
        assertEquals(2, r.fallas.size)
        val a = r.fallas[0]
        assertEquals("a", a.clientSaleId)
        assertEquals("SETTLEMENT_REFUND_REQUIRED", a.codigo)
        assertEquals("BT-12", a.publicId)
        assertEquals(500.0, a.montoADevolver!!, 0.001)
        assertEquals("CASH", a.metodoDePago)
        val b = r.fallas[1]
        assertEquals(500.0, b.totalEsperado!!, 0.001)
        assertEquals(575.0, b.total!!, 0.001)
        assertTrue(r.legible)
    }

    @Test
    fun unaSubidaDeVerdad_sale_de_la_cola() {
        val r = parseResultadoEnvioCola("""{"synced":1,"failed":0,"errors":[],"failures":[],"mode":"ONLINE"}""")
        assertEquals(DestinoDeEnvio.Subida, destinoDeEnvio(r, "a", 1000L))
    }

    @Test
    fun porDevolver_quedaPorRevisarConSuFolioYMonto() {
        val r = parseResultadoEnvioCola(
            """{"synced":0,"failed":1,"errors":[],"failures":[{"clientSaleId":"a","code":"SETTLEMENT_REFUND_REQUIRED","message":"No se pudieron emitir los boletos","publicId":"BT-12","refundAmount":500,"currency":"MXN","paymentMethod":"CASH"}]}""",
        )
        val d = destinoDeEnvio(r, "a", 1234L) as DestinoDeEnvio.PorRevisar
        assertEquals("SETTLEMENT_REFUND_REQUIRED", d.revision.codigo)
        assertEquals("BT-12", d.revision.publicId)
        assertEquals(500.0, d.revision.montoADevolver!!, 0.001)
        assertEquals("MXN", d.revision.moneda)
        assertEquals(1234L, d.revision.marcadaMs)
        assertTrue(d.revision.conflicto() is ConflictoDeCobro.PorDevolver)
    }

    @Test
    fun ventaFallidaYTotalCambiado_tambienQuedanPorRevisar() {
        val fallida = parseResultadoEnvioCola(
            """{"synced":0,"failed":1,"errors":[],"failures":[{"clientSaleId":"a","code":"ORDER_FAILED","message":"No se completó","publicId":"BT-9"}]}""",
        )
        val d1 = destinoDeEnvio(fallida, "a", 1L) as DestinoDeEnvio.PorRevisar
        assertTrue(d1.revision.conflicto() is ConflictoDeCobro.VentaFallida)

        val total = parseResultadoEnvioCola(
            """{"synced":0,"failed":1,"errors":[],"failures":[{"clientSaleId":"a","code":"ORDER_TOTAL_CHANGED","message":"El total cambió","expectedTotal":500,"total":575}]}""",
        )
        val d2 = destinoDeEnvio(total, "a", 1L) as DestinoDeEnvio.PorRevisar
        val c = d2.revision.conflicto() as ConflictoDeCobro.TotalCambiado
        assertEquals(500.0, c.esperado, 0.001)
        assertEquals(575.0, c.total, 0.001)
    }

    @Test
    fun ordenEnProceso_no_es_rechazo_se_reintenta() {
        val r = parseResultadoEnvioCola(
            """{"synced":0,"failed":1,"errors":["ORDER_PENDING"],"failures":[{"clientSaleId":"a","code":"ORDER_PENDING","message":"Sigue en proceso"}]}""",
        )
        val d = destinoDeEnvio(r, "a", 1L) as DestinoDeEnvio.EnProceso
        assertEquals(CodigosDeCobro.EN_PROCESO, d.revision.codigo)
    }

    @Test
    fun unaRespuestaIlegible_no_marca_nada_se_reintenta() {
        val r = parseResultadoEnvioCola("<html>portal de la red</html>")
        assertFalse(r.legible)
        // Ilegible no prueba que no llegó (un proxy pudo contestar después del cobro): «en proceso» sin confirmar, misma clave.
        assertTrue(destinoDeEnvio(r, "a", 1L) is DestinoDeEnvio.EnProceso)
    }

    @Test
    fun sinFailures_soloErrors_elTextoDecideElMotivo() {
        // Un API anterior solo trae `errors`: se sigue marcando «por revisar», con el motivo traducido.
        val sesion = parseResultadoEnvioCola("""{"synced":0,"failed":1,"errors":["Session not found"]}""")
        val d = destinoDeEnvio(sesion, "a", 5L) as DestinoDeEnvio.PorRevisar
        assertNull(d.revision.codigo)
        assertEquals("El turno de esa venta ya no existe en el servidor. Avisa a tu supervisor.", d.revision.mensaje)
        assertNull(d.revision.conflicto())

        val espanol = parseResultadoEnvioCola("""{"synced":0,"failed":1,"errors":["El turno ya se cerró"]}""")
        assertEquals("El turno ya se cerró", (destinoDeEnvio(espanol, "a", 5L) as DestinoDeEnvio.PorRevisar).revision.mensaje)
    }

    @Test
    fun sinInformacionAlguna_nuncaSeDescarta() {
        // 0 enviadas, 0 rechazadas y nada que decir: no se quita la venta, queda por revisar con el texto genérico.
        val r = parseResultadoEnvioCola("""{"synced":0,"failed":0,"errors":[]}""")
        val d = destinoDeEnvio(r, "a", 5L) as DestinoDeEnvio.PorRevisar
        assertEquals("El servidor no aceptó la venta. Avisa a tu supervisor.", d.revision.mensaje)
    }

    @Test
    fun unaSubidaConFalla_noEsUnaSubida() {
        val r = parseResultadoEnvioCola(
            """{"synced":1,"failed":1,"errors":[],"failures":[{"clientSaleId":"a","code":"ORDER_FAILED","message":"Falló"}]}""",
        )
        assertTrue(destinoDeEnvio(r, "a", 1L) is DestinoDeEnvio.PorRevisar)
    }

    @Test
    fun laFallaSeBuscaPorClientSaleId() {
        val r = parseResultadoEnvioCola(
            """{"synced":0,"failed":2,"errors":[],"failures":[{"clientSaleId":"a","code":"ORDER_FAILED","message":"Falló A"},{"clientSaleId":"b","code":"SETTLEMENT_REFUND_REQUIRED","message":"Devolver B","refundAmount":300}]}""",
        )
        assertEquals("SETTLEMENT_REFUND_REQUIRED", (destinoDeEnvio(r, "b", 1L) as DestinoDeEnvio.PorRevisar).revision.codigo)
        assertEquals("ORDER_FAILED", (destinoDeEnvio(r, "a", 1L) as DestinoDeEnvio.PorRevisar).revision.codigo)
    }

    @Test
    fun rechazoHttp_leeElCodigoDelCuerpoSiLoTrae() {
        val conCodigo = revisionDeRechazoHttp("""{"code":"ORDER_FAILED","publicId":"BT-1"}""", "No se pudo", 9L)
        assertEquals("ORDER_FAILED", conCodigo.codigo)
        assertEquals("BT-1", conCodigo.publicId)
        assertEquals("No se pudo", conCodigo.mensaje)
        val sinCuerpo = revisionDeRechazoHttp(null, "El servidor no aceptó la venta.", 9L)
        assertNull(sinCuerpo.codigo)
        assertEquals(9L, sinCuerpo.marcadaMs)
        assertNull(revisionDeRechazoHttp("no es json", "x", 1L).codigo)
    }

    // ───────────── Marcar «Por revisar» y que sobreviva ─────────────

    @Test
    fun marcarPorRevisar_guardaElMotivoYNoQuitaLaVenta() {
        val almacen = AlmacenEnMemoria()
        val cola = ColaOffline(almacen)
        cola.agregar(venta("a"))
        cola.agregar(venta("b", creada = 2L))
        assertEquals(2, cola.enCamino().size)
        assertTrue(cola.porRevisar().isEmpty())

        val rev = RevisionDeVenta("SETTLEMENT_REFUND_REQUIRED", "Hay que devolver", "BT-12", 500.0, null, null, "MXN", "CASH", 77L)
        cola.marcarPorRevisar("a", rev)

        assertEquals(listOf("b"), cola.enCamino().map { it.clientSaleId })
        assertEquals(listOf("a"), cola.porRevisar().map { it.clientSaleId })
        assertEquals(2, cola.cantidad)

        // Otra instancia (la app se cerró y se abrió): lo mismo, con todos los datos.
        val reabierta = ColaOffline(almacen).porRevisar().single()
        assertEquals("a", reabierta.clientSaleId)
        assertEquals(1, reabierta.intentos)
        assertEquals("Hay que devolver", reabierta.error)
        assertEquals(rev, reabierta.revision)
        assertEquals(checkout("a"), reabierta.checkoutData)
    }

    @Test
    fun unaVentaMarcada_noSeReintenta_noEstaEnCamino() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        cola.marcarPorRevisar("a", RevisionDeVenta(null, "No se aceptó"))
        assertTrue("el envío solo toma las que están en camino", cola.enCamino().isEmpty())
        // Volver a marcarla suma un intento y no la saca.
        cola.marcarPorRevisar("a", RevisionDeVenta("ORDER_FAILED", "Falló"))
        assertEquals(2, cola.porRevisar().single().intentos)
        assertEquals("ORDER_FAILED", cola.porRevisar().single().revision?.codigo)
    }

    @Test
    fun marcarRechazo_antiguo_tambienQuedaPorRevisar() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        cola.marcarRechazo("a", "El turno ya no existe")
        val v = cola.porRevisar().single()
        assertTrue(v.porRevisar)
        assertEquals("El turno ya no existe", v.error)
        assertEquals("El turno ya no existe", v.revision?.mensaje)
    }

    @Test
    fun marcarIntento_noEsRechazo() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        cola.marcarIntento("a")
        assertEquals(listOf("a"), cola.enCamino().map { it.clientSaleId })
        assertTrue(cola.porRevisar().isEmpty())
    }

    @Test
    fun jsonDeUnaVersionAnterior_siguePareciendoLoMismo() {
        // Sin `revision` (la versión anterior solo dejaba `error`): una con error ya estaba rechazada; una sin él, en camino.
        val sinMarca = JSONObject(venta("a").aJson().toString())
        val rechazada = JSONObject(venta("b", creada = 2L).aJson().toString()).put("error", "No la aceptó el servidor")
        assertFalse(sinMarca.has("revision"))
        val cola = ColaOffline(AlmacenEnMemoria(JSONArray().put(sinMarca).put(rechazada).toString()))
        assertEquals(listOf("a"), cola.enCamino().map { it.clientSaleId })
        val b = cola.porRevisar().single()
        assertEquals("b", b.clientSaleId)
        assertNull(b.revision)
        assertEquals("No la aceptó el servidor", b.revisionEfectiva()?.mensaje)
        assertNull(b.revisionEfectiva()?.codigo)
    }

    @Test
    fun jsonConUnaRevisionDanada_noRompeLaVenta() {
        val o = JSONObject(venta("a").aJson().toString()).put("error", "Falló").put("revision", "basura")
        val v = VentaEnCola.deJson(o)!!
        assertNull(v.revision)
        assertTrue("sigue por revisar por su error", v.porRevisar)
        val sinMensaje = JSONObject(venta("b").aJson().toString()).put("revision", JSONObject().put("code", "ORDER_FAILED"))
        assertNull(VentaEnCola.deJson(sinMensaje)!!.revision)
    }

    @Test
    fun laVentaGuardadaSinSenalNoPideEntregarBoletos() {
        // Mismo texto que iOS (TaquillaSinSenal.guardadaTitulo y guardadaDetalle).
        assertEquals("Venta guardada", VentaSinSenal.GUARDADA_TITULO)
        assertEquals(
            "Sin señal: la venta quedó en este teléfono y se envía sola cuando vuelva. Los boletos se entregan después.",
            VentaSinSenal.GUARDADA_DETALLE,
        )
    }

    @Test
    fun sinEnviarElEncabezadoNoDiceCobrado() {
        assertEquals("Venta guardada", VentaSinSenal.encabezado(sinEnviar = true, cortesia = false))
        assertEquals("COBRADO", VentaSinSenal.encabezado(sinEnviar = false, cortesia = false))
        assertEquals("CORTESÍA", VentaSinSenal.encabezado(sinEnviar = false, cortesia = true))
    }

    @Test
    fun textosDeLaCuenta() {
        assertEquals("2 por revisar", VentaSinSenal.textoPorRevisar(2))
        assertEquals("Hay 1 venta por revisar. Resuélvela aquí antes de cerrar el turno.", VentaSinSenal.textoNoCerrarPorRevisar(1))
        assertEquals("Hay 3 ventas por revisar. Resuélvelas aquí antes de cerrar el turno.", VentaSinSenal.textoNoCerrarPorRevisar(3))
    }

    // ───────────── La tarjeta de cada venta en «Por revisar» ─────────────

    @Test
    fun filaConNombreCorreoOSinNombre() {
        val conNombre = venta("a", extra = ",\"buyerName\":\"Ana Pérez\",\"buyerEmail\":\"ana@correo.mx\"")
        assertEquals("Ana Pérez", filaPorRevisar(conNombre).cliente)
        val soloCorreo = venta("b", extra = ",\"buyerEmail\":\"ana@correo.mx\"")
        assertEquals("ana@correo.mx", filaPorRevisar(soloCorreo).cliente)
        assertEquals("Sin nombre", filaPorRevisar(venta("c")).cliente)
        assertEquals("Sin nombre", filaPorRevisar(venta("d").copy(checkoutData = "no es json")).cliente)
    }

    @Test
    fun filaPorDevolver_pideYaDevolvi() {
        val v = venta("a", total = 300.0).copy(
            revision = RevisionDeVenta("SETTLEMENT_REFUND_REQUIRED", "Devolver", "BT-12", 300.0, null, null, "MXN", "CASH", 1L),
            error = "Devolver",
            creadaMs = 3_600_000L,
        )
        val f = filaPorRevisar(v)
        assertEquals(AccionPorRevisar.YA_DEVOLVI, f.accion)
        assertEquals("Ya devolví", f.etiqueta)
        assertEquals(
            "Devuelve $300.00 en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver».",
            f.consejo,
        )
        assertEquals("¿Ya le devolviste $300.00 al cliente?", f.pregunta)
        assertEquals(300.0, f.monto, 0.001)
        assertEquals("2 × Pista", f.resumen)
        assertEquals(3_600_000L, f.horaMs)
    }

    @Test
    fun filaTotalCambiado_confirmaYReenvia_sinPreguntaAparte() {
        val v = venta("a", total = 300.0).copy(
            revision = RevisionDeVenta("ORDER_TOTAL_CHANGED", "El total cambió", null, null, 300.0, 340.0, "MXN", null, 1L),
            error = "El total cambió",
        )
        val f = filaPorRevisar(v)
        assertEquals(AccionPorRevisar.CONFIRMAR_Y_ENVIAR, f.accion)
        assertEquals("Confirmar $340.00 y enviar", f.etiqueta)
        assertEquals("El total cambió de $300.00 a $340.00. Cobra $40.00 más al cliente y avisa a tu supervisor.", f.consejo)
        assertNull(f.pregunta)
    }

    @Test
    fun filaGenerica_yFallida_pidenYaLaResolvi() {
        val generica = filaPorRevisar(venta("a", total = 300.0).copy(error = "El servidor no aceptó la venta. Avisa a tu supervisor."))
        assertEquals(AccionPorRevisar.YA_LA_RESOLVI, generica.accion)
        assertEquals("Ya la resolví", generica.etiqueta)
        assertEquals(
            "No se registró la venta de $300.00. El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero.",
            generica.consejo,
        )
        assertEquals("¿Ya resolviste esta venta con el cliente?", generica.pregunta)

        val fallida = filaPorRevisar(
            venta("b", total = 300.0).copy(revision = RevisionDeVenta("ORDER_FAILED", "Falló", "BT-9"), error = "Falló"),
        )
        assertEquals("Ya la resolví", fallida.etiqueta)
        assertEquals(
            "La venta de $300.00 no se completó y no se registró. Véndela otra vez con una venta nueva o devuelve el efectivo al cliente.",
            fallida.consejo,
        )
    }

    // ───────────── Confirmar el total nuevo y reenviar la MISMA venta ─────────────

    private fun conflictoDe500a575() = ConflictoDeCobro.TotalCambiado(500.0, 575.0, "MXN")

    @Test
    fun conTotalConfirmado_subeExpectedTotalYLoRecibido_sinCambiarLaClave() {
        val original = venta("a")
        val nueva = original.conTotalConfirmado(conflictoDe500a575())
        assertEquals("a", nueva.clientSaleId)
        assertEquals(575.0, nueva.total, 0.001)
        assertFalse(nueva.estimado)
        val d = JSONObject(nueva.checkoutData)
        assertEquals(575.0, d.getDouble("expectedTotal"), 0.001)
        assertEquals("el efectivo recibido sube a lo que hace falta", 575.0, d.getDouble("cashReceived"), 0.001)
        assertEquals(0.0, d.getDouble("changeGiven"), 0.001)
        assertEquals("a", d.getString("clientSaleId"))
        assertEquals(575.0, nueva.recibido!!, 0.001)
        assertEquals(0.0, nueva.cambio!!, 0.001)
        // La transacción del sync lleva la misma `clientSaleId`.
        assertEquals("a", nueva.transaccion().getString("clientSaleId"))
        // El resto de la venta no se toca.
        assertEquals(2, d.getInt("quantity"))
        assertEquals("o1", d.getString("offerId"))
        // Lo guardado no se modificó: el reenvío es en memoria hasta que sube.
        assertEquals(500.0, original.total, 0.001)
        assertEquals(500.0, JSONObject(original.checkoutData).getDouble("expectedTotal"), 0.001)
    }

    @Test
    fun conTotalConfirmado_limpiaLaMarca_yLaVentaVuelveAEstarEnCamino() {
        val cola = ColaOffline(AlmacenEnMemoria())
        val original = venta("a")
        cola.agregar(original)
        val rev = RevisionDeVenta("ORDER_TOTAL_CHANGED", "El total cambió", null, null, 500.0, 575.0, "MXN", null, 5L)
        cola.marcarPorRevisar("a", rev)
        val marcada = cola.porRevisar().single()
        val c = marcada.revisionEfectiva()!!.conflicto() as ConflictoDeCobro.TotalCambiado

        val nueva = marcada.conTotalConfirmado(c)
        assertNull(nueva.error)
        assertNull(nueva.revision)
        assertFalse(nueva.porRevisar)
        assertEquals("a", nueva.clientSaleId)
        // Lo guardado no cambia hasta que suba: sigue marcada, con el mismo cuerpo y la misma clave.
        assertEquals(listOf("a"), cola.porRevisar().map { it.clientSaleId })
        assertEquals(original.checkoutData, cola.porRevisar().single().checkoutData)
    }

    @Test
    fun conTotalConfirmado_conEfectivoDeSobra_recalculaElCambio() {
        val v = venta("a").copy(recibido = 1000.0, cambio = 500.0, checkoutData = checkout("a").replace("\"cashReceived\":500", "\"cashReceived\":1000"))
        val nueva = v.conTotalConfirmado(conflictoDe500a575())
        val d = JSONObject(nueva.checkoutData)
        assertEquals(1000.0, d.getDouble("cashReceived"), 0.001)
        assertEquals(425.0, d.getDouble("changeGiven"), 0.001)
        assertEquals(425.0, nueva.cambio!!, 0.001)
    }

    @Test
    fun conTotalConfirmado_sinEfectivoRecibido_tomaElTotalNuevoExacto() {
        val v = venta("a").copy(recibido = null, cambio = null)
        val nueva = v.conTotalConfirmado(conflictoDe500a575())
        assertEquals(575.0, nueva.recibido!!, 0.001)
        assertEquals(0.0, nueva.cambio!!, 0.001)
    }

    // ───────────── expectedTotal en el cobro y en la venta guardada ─────────────

    private fun ventaDeCobro(metodo: MetodoPago = MetodoPago.EFECTIVO, cortesia: Boolean = false) = PosVenta(
        eventId = "e1", offerId = "o1", cantidad = 2, metodo = metodo, tipos = emptyMap(), cortesia = cortesia,
        motivoCortesia = if (cortesia) "house" else "", pinGerente = if (cortesia) "1234" else "",
    )

    @Test
    fun elCobroLlevaExpectedTotal_loQueElCajeroVio() {
        val d = cuerpoDeCobro("t1", "s1", "u1", ventaDeCobro(), "id-1", 500.0, 0.0, 500.0, expectedTotal = 500.0).getJSONObject("checkoutData")
        assertEquals(500.0, d.getDouble("expectedTotal"), 0.001)
        val tarjeta = cuerpoDeCobro("t1", "s1", "u1", ventaDeCobro(MetodoPago.TARJETA), "id-1", null, null, 575.5, expectedTotal = 575.5)
            .getJSONObject("checkoutData")
        assertEquals(575.5, tarjeta.getDouble("expectedTotal"), 0.001)
    }

    @Test
    fun sinExpectedTotal_comoLasVentasViejas_nadaSeCompara() {
        val d = cuerpoDeCobro("t1", "s1", "u1", ventaDeCobro(), "id-1", 500.0, 0.0, 500.0).getJSONObject("checkoutData")
        assertFalse(d.has("expectedTotal"))
        // Una venta guardada por la versión anterior sigue mandándose tal cual, sin expectedTotal.
        val vieja = venta("old").copy(checkoutData = """{"eventId":"e1","offerId":"o1","quantity":2,"paymentMethod":"CASH","clientSaleId":"old"}""")
        assertFalse(vieja.transaccion().getJSONObject("checkoutData").has("expectedTotal"))
    }

    @Test
    fun laCortesiaNoLlevaExpectedTotal() {
        val d = cuerpoDeCobro("t1", "s1", "u1", ventaDeCobro(cortesia = true), "id-1", null, null, 0.0, expectedTotal = 500.0).getJSONObject("checkoutData")
        assertFalse(d.has("expectedTotal"))
    }

    @Test
    fun laVentaGuardadaSinSenalLlevaElTotalGuardado() {
        // Lo que hace `guardarSinSenal`: expectedTotal = el total guardado.
        val total = 630.0
        val datos = cuerpoDeCobro("t1", "s1", "u1", ventaDeCobro(), "id-2", 700.0, 70.0, total, expectedTotal = total).getJSONObject("checkoutData")
        val guardada = venta("id-2").copy(checkoutData = datos.toString(), total = total)
        assertNotNull(guardada)
        assertEquals(630.0, guardada.transaccion().getJSONObject("checkoutData").getDouble("expectedTotal"), 0.001)
        assertEquals(630.0, guardada.total, 0.001)
    }
}
