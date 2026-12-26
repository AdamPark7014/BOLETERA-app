package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Los tres 409 de `POST taquilla/checkout` (21-12-2026): total cambiado, por devolver y venta fallida. Las cadenas son LITERALES, las
 * mismas de `packages/shared/scripts/checkout-conflict.test.cjs`: si una cambia aquí cambia también en la web y en el iPhone.
 */
class TaquillaConflictosTest {

    private val ahora = "2026-12-21T10:00:00.000Z"

    // ───────────── Hoja «El total cambió» ─────────────

    @Test
    fun hojaEnEfectivo_dice_antes_ahora_y_confirmar() {
        val h = hojaDeTotalCambiado(MetodoPago.EFECTIVO, 500.0, 575.0)
        assertEquals("El total cambió", h.titulo)
        assertEquals(listOf("Antes $500.00", "Ahora $575.00", "Confírmalo con el cliente antes de cobrar."), h.lineas)
        assertEquals("Cobrar $575.00", h.etiquetaConfirmar)
        assertEquals("Cancelar", h.etiquetaCancelar)
        assertNull("en efectivo no se cobró nada que devolver", h.devolverAlCancelar)
        assertEquals(75.0, h.diferencia, 0.001)
    }

    @Test
    fun hojaConTarjeta_dice_cuanto_falta_y_cancelar_devuelve_lo_cobrado() {
        val h = hojaDeTotalCambiado(MetodoPago.TARJETA, 500.0, 575.0)
        assertEquals("El total cambió", h.titulo)
        assertEquals(listOf("La terminal ya cobró $500.00. El total ahora es $575.00: faltan $75.00."), h.lineas)
        assertEquals("Ya cobré los $75.00", h.etiquetaConfirmar)
        assertEquals("Cancelar y devolver $500.00", h.etiquetaCancelar)
        assertEquals(500.0, h.devolverAlCancelar!!, 0.001)
    }

    @Test
    fun hojaMixta_dice_lo_que_cobro_la_tarjeta_y_pide_el_resto_en_efectivo() {
        val h = hojaDeTotalCambiado(MetodoPago.MIXTO, 500.0, 575.0, tarjeta = 450.0)
        assertEquals(listOf("La tarjeta ya cobró $450.00. El total ahora es $575.00: faltan $75.00 en efectivo."), h.lineas)
        assertEquals("Ya recibí los $75.00", h.etiquetaConfirmar)
        // Se devuelve TODO lo que recibió el cajero (tarjeta y efectivo), no solo la tarjeta.
        assertEquals("Cancelar y devolver $500.00", h.etiquetaCancelar)
        assertEquals(500.0, h.devolverAlCancelar!!, 0.001)
    }

    @Test
    fun siElTotalBajo_laDiferenciaEsLoQueSobra() {
        val h = hojaDeTotalCambiado(MetodoPago.TARJETA, 500.0, 400.0)
        // Si bajó, la diferencia es lo que sobra (25-12-2026: el ensayo también exige las bajas).
        assertEquals(100.0, h.diferencia, 0.0)
        assertEquals("Ya devolví $100.00", h.etiquetaConfirmar)
    }

    // ───────────── Repartir lo que se devuelve ─────────────

    @Test
    fun repartirDevolucion_efectivo_tarjeta_y_mixto() {
        assertEquals(RepartoDeDevolucion(500.0, 0.0), repartirDevolucion(500.0, MetodoPago.EFECTIVO))
        assertEquals(RepartoDeDevolucion(0.0, 500.0), repartirDevolucion(500.0, MetodoPago.TARJETA))
        assertEquals(RepartoDeDevolucion(50.0, 450.0), repartirDevolucion(500.0, MetodoPago.MIXTO, 450.0))
    }

    @Test
    fun repartirDevolucion_mixto_no_pasa_de_lo_devuelto_ni_inventa_tarjeta() {
        // La tarjeta cobró más de lo que se devuelve: todo va por tarjeta.
        assertEquals(RepartoDeDevolucion(0.0, 500.0), repartirDevolucion(500.0, MetodoPago.MIXTO, 900.0))
        // Sin dato de tarjeta todo es efectivo.
        assertEquals(RepartoDeDevolucion(500.0, 0.0), repartirDevolucion(500.0, MetodoPago.MIXTO))
        // Un negativo no es una devolución.
        assertEquals(RepartoDeDevolucion(0.0, 0.0), repartirDevolucion(-20.0, MetodoPago.EFECTIVO))
    }

    @Test
    fun repartirDevolucion_redondea_a_centavos_y_suma_lo_devuelto() {
        val r = repartirDevolucion(99.99, MetodoPago.MIXTO, 50.0)
        assertEquals(49.99, r.efectivo, 0.0001)
        assertEquals(50.0, r.tarjeta, 0.0001)
        assertEquals(99.99, r.efectivo + r.tarjeta, 0.0001)
    }

    // ───────────── Pantalla «Devuelve $X al cliente» ─────────────

    private fun porDevolver(folio: String? = "BT-12", monto: Double = 500.0) =
        ConflictoDeCobro.PorDevolver(folio, monto, "MXN", "CASH", "NO_TICKETS", "No se pudieron emitir")

    @Test
    fun textosDeDevolucion_mixta_con_folio() {
        val d = devolucionDeConflicto(porDevolver(), MetodoPago.MIXTO, 450.0, ahora)
        val t = textosDeDevolucion(d)
        assertEquals("Devuelve $500.00 al cliente", t.titulo)
        assertEquals("La venta no se completó: no se emitieron boletos.", t.explicacion)
        assertEquals("Venta BT-12", t.folio)
        assertEquals(listOf("Efectivo $50.00", "Tarjeta $450.00: anula el cobro en la terminal"), t.lineas)
        assertEquals("No entregues boletos ni imprimas nada.", t.aviso)
        assertEquals("Ya lo devolví", t.boton)
    }

    @Test
    fun textosDeDevolucion_solo_efectivo_y_solo_tarjeta() {
        val efectivo = textosDeDevolucion(devolucionDeConflicto(porDevolver(), MetodoPago.EFECTIVO, null, ahora))
        assertEquals(listOf("Efectivo $500.00"), efectivo.lineas)
        val tarjeta = textosDeDevolucion(devolucionDeConflicto(porDevolver(), MetodoPago.TARJETA, 500.0, ahora))
        assertEquals(listOf("Tarjeta $500.00: anula el cobro en la terminal"), tarjeta.lineas)
    }

    @Test
    fun devolucionPorCancelar_dice_que_el_cajero_cancelo_y_no_trae_folio() {
        val d = devolucionDeCancelacion(500.0, MetodoPago.TARJETA, 500.0, "MXN", "local-abc", ahora)
        val t = textosDeDevolucion(d)
        assertEquals("Devuelve $500.00 al cliente", t.titulo)
        assertEquals("Cancelaste la venta porque el total cambió.", t.explicacion)
        assertNull(t.folio)
        assertEquals(OrigenDeDevolucion.TOTAL_CANCELADO, d.origen)
        assertEquals("local-abc", d.id)
        assertNull(d.publicId)
    }

    @Test
    fun devolucionSinFolio_usa_un_id_local_y_no_dice_folio() {
        val d = devolucionDeConflicto(porDevolver(folio = null), MetodoPago.EFECTIVO, null, ahora)
        assertEquals("local-$ahora", d.id)
        assertNull(textosDeDevolucion(d).folio)
    }

    // ───────────── Venta fallida con el cajero presente ─────────────

    @Test
    fun avisoDeVentaFallida_distingue_efectivo_de_terminal() {
        assertEquals("Esa venta no se completó y no hubo cobro. Vuelve a cobrar.", avisoDeVentaFallida(MetodoPago.EFECTIVO))
        val terminal = "Esa venta no se completó. La terminal ya cobró: no la cobres otra vez, solo vuelve a registrarla."
        assertEquals(terminal, avisoDeVentaFallida(MetodoPago.TARJETA))
        assertEquals(terminal, avisoDeVentaFallida(MetodoPago.MIXTO))
    }

    // ───────────── Por revisar: consejo y botón ─────────────

    @Test
    fun consejoPorRevisar_para_cada_conflicto() {
        assertEquals(
            "Devuelve $300.00 en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver».",
            consejoPorRevisar(porDevolver(monto = 300.0), 300.0),
        )
        assertEquals(
            "La venta de $300.00 no se completó y no se registró. Véndela otra vez con una venta nueva o devuelve el efectivo al cliente.",
            consejoPorRevisar(ConflictoDeCobro.VentaFallida("BT-1", null), 300.0),
        )
        assertEquals(
            "El total cambió de $300.00 a $340.00. Cobra $40.00 más al cliente y avisa a tu supervisor.",
            consejoPorRevisar(ConflictoDeCobro.TotalCambiado(300.0, 340.0, "MXN"), 300.0),
        )
        assertEquals(
            "No se registró la venta de $300.00. El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero.",
            consejoPorRevisar(null, 300.0),
        )
    }

    @Test
    fun consejoPorRevisar_siElTotalBajo_diceDevolver() {
        val bajo = ConflictoDeCobro.TotalCambiado(540.0, 500.0, "MXN")
        val inicio = "El total bajó de $540.00 a $500.00."
        assertEquals("$inicio Devuelve $40.00 al cliente y avisa a tu supervisor.", consejoPorRevisar(bajo, 540.0))
        assertEquals(
            "$inicio La terminal ya cobró $540.00: devuelve $40.00 en la terminal y avisa a tu supervisor.",
            consejoPorRevisar(bajo, 540.0, forma = MetodoPago.TARJETA),
        )
        assertEquals(
            "$inicio Devuelve $40.00 al cliente (en la terminal si la tarjeta cobró de más) y avisa a tu supervisor.",
            consejoPorRevisar(bajo, 540.0, forma = MetodoPago.MIXTO),
        )
    }

    @Test
    fun etiquetaPorRevisar_para_cada_conflicto() {
        assertEquals("Ya devolví", etiquetaPorRevisar(porDevolver()))
        assertEquals("Confirmar $340.00 y enviar", etiquetaPorRevisar(ConflictoDeCobro.TotalCambiado(300.0, 340.0, "MXN")))
        assertEquals("Ya la resolví", etiquetaPorRevisar(ConflictoDeCobro.VentaFallida(null, null)))
        assertEquals("Ya la resolví", etiquetaPorRevisar(null))
    }

    // ───────────── Leer el 409 ─────────────

    @Test
    fun lee_el_total_cambiado() {
        val c = conflictoDeCobro(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":500,"total":575.5,"currency":"MXN"}""")
        assertEquals(ConflictoDeCobro.TotalCambiado(500.0, 575.5, "MXN"), c)
    }

    @Test
    fun lee_el_por_devolver_con_sus_valores_por_omision() {
        val c = conflictoDeCobro(
            409,
            """{"code":"SETTLEMENT_REFUND_REQUIRED","publicId":" BT-12 ","refundAmount":500,"reason":"NO_TICKETS","message":"No hay boletos"}""",
        ) as ConflictoDeCobro.PorDevolver
        assertEquals("BT-12", c.publicId)
        assertEquals(500.0, c.monto, 0.001)
        assertEquals("MXN", c.moneda)
        assertEquals("CASH", c.metodoDePago)
        assertEquals("NO_TICKETS", c.motivo)
        assertEquals("No hay boletos", c.mensaje)
        val tarjeta = conflictoDeCobro(409, """{"code":"SETTLEMENT_REFUND_REQUIRED","refundAmount":"120.5","paymentMethod":"card"}""") as ConflictoDeCobro.PorDevolver
        assertEquals("CARD", tarjeta.metodoDePago)
        assertEquals(120.5, tarjeta.monto, 0.001)
        assertNull("sin folio no se inventa uno", tarjeta.publicId)
    }

    @Test
    fun lee_la_venta_fallida() {
        assertEquals(
            ConflictoDeCobro.VentaFallida("BT-9", "Falló"),
            conflictoDeCobro(409, """{"code":"ORDER_FAILED","publicId":"BT-9","message":"Falló"}"""),
        )
        assertEquals(ConflictoDeCobro.VentaFallida(null, null), conflictoDeCobro(409, """{"code":"ORDER_FAILED"}"""))
    }

    @Test
    fun numeros_en_texto_y_cifras_invalidas() {
        val enTexto = conflictoDeCobro(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":"500","total":"575"}""")
        assertEquals(ConflictoDeCobro.TotalCambiado(500.0, 575.0, "MXN"), enTexto)
        // Un total en cero o ausente no se puede enseñar: se cae al mensaje del servidor.
        assertNull(conflictoDeCobro(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":500,"total":0}"""))
        assertNull(conflictoDeCobro(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":500}"""))
        assertNull(conflictoDeCobro(409, """{"code":"SETTLEMENT_REFUND_REQUIRED","refundAmount":0}"""))
        assertNull(conflictoDeCobro(409, """{"code":"SETTLEMENT_REFUND_REQUIRED"}"""))
    }

    @Test
    fun solo_el_409_cuenta_y_lo_danado_no_rompe() {
        val cuerpo = """{"code":"ORDER_FAILED","publicId":"BT-9"}"""
        assertNull(conflictoDeCobro(400, cuerpo))
        assertNull(conflictoDeCobro(500, cuerpo))
        assertNull(conflictoDeCobro(null, cuerpo))
        assertNotNull(conflictoDeCobro(409, cuerpo))
        assertNull(conflictoDeCobro(409, null))
        assertNull(conflictoDeCobro(409, ""))
        assertNull(conflictoDeCobro(409, "esto no es json"))
        assertNull(conflictoDeCobro(409, "[1,2]"))
        assertNull(conflictoDeCobro(409, """{"code":"OTRA_COSA","expectedTotal":500,"total":575}"""))
        assertNull(conflictoDeCobro(409, """{"message":"Conflicto"}"""))
    }

    @Test
    fun conflictoDeApi_lee_el_cuerpo_crudo_de_la_excepcion() {
        val e = ApiException(409, "El total cambió", body = """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":500,"total":575}""")
        assertEquals(ConflictoDeCobro.TotalCambiado(500.0, 575.0, "MXN"), conflictoDeApi(e))
        assertNull(conflictoDeApi(ApiException(409, "Ocupado")))
        assertNull(conflictoDeApi(ApiException(422, "x", body = """{"code":"ORDER_FAILED"}""")))
    }

    // ───────────── Qué hace la taquilla con cada uno ─────────────

    private fun instantanea(forma: MetodoPago, esperado: Double = 500.0, tarjeta: Double? = null, recibido: Double? = null) =
        InstantaneaDeVenta(forma, esperado, tarjeta, recibido)

    @Test
    fun plan_total_cambiado_pregunta_antes_de_cobrar() {
        val c = ConflictoDeCobro.TotalCambiado(500.0, 575.0, "MXN")
        val p = planDeConflicto(c, instantanea(MetodoPago.EFECTIVO), ahora) as PlanDeConflicto.PreguntarTotal
        assertEquals("Cobrar $575.00", p.hoja.etiquetaConfirmar)
        assertEquals(c, p.conflicto)
        val mixto = planDeConflicto(c, instantanea(MetodoPago.MIXTO, tarjeta = 450.0), ahora) as PlanDeConflicto.PreguntarTotal
        assertEquals("Ya recibí los $75.00", mixto.hoja.etiquetaConfirmar)
    }

    @Test
    fun plan_por_devolver_muestra_la_devolucion_repartida() {
        val p = planDeConflicto(porDevolver(), instantanea(MetodoPago.MIXTO, tarjeta = 450.0), ahora) as PlanDeConflicto.MostrarDevolucion
        assertEquals("BT-12", p.devolucion.id)
        assertEquals(50.0, p.devolucion.efectivo, 0.001)
        assertEquals(450.0, p.devolucion.tarjeta, 0.001)
        assertEquals(OrigenDeDevolucion.SERVIDOR, p.devolucion.origen)
    }

    @Test
    fun plan_venta_fallida_rearma_la_venta_y_marca_la_terminal_si_ya_cobro() {
        val c = ConflictoDeCobro.VentaFallida("BT-9", null)
        val efectivo = planDeConflicto(c, instantanea(MetodoPago.EFECTIVO), ahora) as PlanDeConflicto.RearmarVenta
        assertEquals("Esa venta no se completó y no hubo cobro. Vuelve a cobrar.", efectivo.aviso)
        assertEquals(false, efectivo.terminalYaCobro)
        val tarjeta = planDeConflicto(c, instantanea(MetodoPago.TARJETA), ahora) as PlanDeConflicto.RearmarVenta
        assertEquals(true, tarjeta.terminalYaCobro)
        val mixto = planDeConflicto(c, instantanea(MetodoPago.MIXTO, tarjeta = 450.0), ahora) as PlanDeConflicto.RearmarVenta
        assertEquals(true, mixto.terminalYaCobro)
    }

    // ───────────── Reenviar tras confirmar el total nuevo ─────────────

    private val subio = ConflictoDeCobro.TotalCambiado(500.0, 575.0, "MXN")

    @Test
    fun reenvio_en_efectivo_sube_lo_recibido_solo_si_hace_falta() {
        val justo = reenvioTrasConfirmar(instantanea(MetodoPago.EFECTIVO, recibido = 500.0), subio)
        assertEquals(ReenvioConTotalNuevo(575.0, 575.0, 575.0, null), justo)
        val sobra = reenvioTrasConfirmar(instantanea(MetodoPago.EFECTIVO, recibido = 1000.0), subio)
        assertEquals(ReenvioConTotalNuevo(575.0, 575.0, 1000.0, null), sobra)
    }

    @Test
    fun reenvio_con_tarjeta_cobra_todo_en_tarjeta_y_no_toca_efectivo() {
        assertEquals(ReenvioConTotalNuevo(575.0, null, null, 575.0), reenvioTrasConfirmar(instantanea(MetodoPago.TARJETA), subio))
    }

    @Test
    fun reenvio_mixto_deja_la_tarjeta_y_sube_el_efectivo() {
        val r = reenvioTrasConfirmar(instantanea(MetodoPago.MIXTO, tarjeta = 450.0, recibido = 50.0), subio)
        assertEquals(ReenvioConTotalNuevo(575.0, 125.0, 125.0, 450.0), r)
        val conSobra = reenvioTrasConfirmar(instantanea(MetodoPago.MIXTO, tarjeta = 450.0, recibido = 200.0), subio)
        assertEquals(ReenvioConTotalNuevo(575.0, 125.0, 200.0, 450.0), conSobra)
    }

    @Test
    fun isoDeMomento_es_utc_y_se_ordena_como_texto() {
        assertEquals("1970-01-01T00:00:00.000Z", isoDeMomento(0L))
        assertTrue(isoDeMomento(1_000L) < isoDeMomento(2_000L))
    }
}
