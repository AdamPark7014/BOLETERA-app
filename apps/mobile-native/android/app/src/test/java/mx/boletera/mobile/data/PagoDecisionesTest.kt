package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PagoDecisionesTest {
    private fun huella(
        holds: List<String> = listOf("h2", "h1"),
        metodo: String = "CARD",
        cuotas: Int? = null,
        promo: String? = null,
        tipos: List<BuyerTypeLine> = emptyList(),
        correo: String = "ana@example.test",
    ) = huellaDePedido("ev1", holds, metodo, cuotas, promo, tipos, correo)

    /* ── Doble toque y señal a medio cobro: la llave no cambia entre intentos ── */

    @Test
    fun elMismoIntentoLlevaLaMismaLlave() {
        assertEquals(llaveDePedido(huella()), llaveDePedido(huella()))
        // El orden de los lugares y las mayúsculas del correo no inventan otro intento.
        assertEquals(llaveDePedido(huella(holds = listOf("h1", "h2"))), llaveDePedido(huella(holds = listOf("h2", "h1"))))
        assertEquals(llaveDePedido(huella(correo = "ANA@example.test ")), llaveDePedido(huella()))
        assertTrue(llaveDePedido(huella()).startsWith("ord-"))
    }

    @Test
    fun siCambiaLoQueSeCobraNaceOtraLlave() {
        val base = llaveDePedido(huella())
        assertNotEquals(base, llaveDePedido(huella(metodo = "SPEI")))
        assertNotEquals(base, llaveDePedido(huella(holds = listOf("h1", "h3"))))
        assertNotEquals(base, llaveDePedido(huella(promo = "VERANO")))
        assertNotEquals(base, llaveDePedido(huella(correo = "otra@example.test")))
        assertNotEquals(base, llaveDePedido(huella(tipos = listOf(BuyerTypeLine("nino", "o1", 1)))))
        assertNotEquals(llaveDePedido(huella(cuotas = 3)), base)
    }

    @Test
    fun otrosDosGeneralesIgualesSonOtraOrdenPorqueLaHuellaLlevaLosIdsDeLosApartados() {
        // Misma zona, misma cantidad, mismo método y correo: lo que cambia son los apartados (ids nuevos), y con ellos la llave.
        val primera = llaveDePedido(huella(holds = listOf("h1", "h2")))
        val segunda = llaveDePedido(huella(holds = listOf("h3", "h4")))
        assertNotEquals(primera, segunda)
    }

    @Test
    fun losMesesSoloCuentanConTarjetaYLosTiposEnCeroNoCuentan() {
        assertEquals(llaveDePedido(huella(metodo = "SPEI", cuotas = 6)), llaveDePedido(huella(metodo = "SPEI")))
        assertEquals(llaveDePedido(huella(cuotas = 1)), llaveDePedido(huella()))
        assertEquals(llaveDePedido(huella(tipos = listOf(BuyerTypeLine("nino", "o1", 0)))), llaveDePedido(huella()))
        assertEquals(llaveDePedido(huella(promo = " verano ")), llaveDePedido(huella(promo = "VERANO")))
    }

    @Test
    fun laLlaveEsCortaYSoloLleva_letrasYNumeros() {
        val l = llaveDePedido(huella())
        assertEquals(44, l.length)
        assertTrue(l.removePrefix("ord-").all { it.isDigit() || it in 'a'..'f' })
    }

    /* ── El botón de pagar ── */

    private fun puede(
        ocupado: Boolean = false,
        vencido: Boolean = false,
        calculando: Boolean = false,
        tipos: String? = null,
        cotFallida: Boolean = false,
        nombre: String = "Ana Pérez",
        correo: String = "ana@example.test",
    ) = puedePagar(ocupado, vencido, calculando, tipos, cotFallida, nombre, correo)

    @Test
    fun sePuedePagarConTodoEnOrden() = assertTrue(puede())

    @Test
    fun noSePuedePagarMientrasSeProcesaVenceElApartadoOSeCalcula() {
        assertFalse(puede(ocupado = true))
        assertFalse(puede(vencido = true))
        assertFalse(puede(calculando = true))
        assertFalse(puede(tipos = "Falta un boleto general."))
        assertFalse(puede(cotFallida = true))
    }

    @Test
    fun hacenFaltaNombreYUnCorreoCompleto() {
        assertFalse(puede(nombre = "  "))
        assertFalse(puede(correo = ""))
        assertFalse(puede(correo = "ana@"))
        assertFalse(puede(correo = "ana@correo")) // sin dominio completo
    }

    @Test
    fun unDobleToqueSeIgnora() {
        assertFalse(toqueRepetido(10_000, null))
        assertTrue(toqueRepetido(10_500, 10_000))
        assertTrue(toqueRepetido(11_999, 10_000))
        assertFalse(toqueRepetido(12_000, 10_000))
        assertFalse(toqueRepetido(5_000, 10_000)) // el reloj retrocedió: no bloquea para siempre
    }

    /* ── Un cobro a la vez ── */

    @Test
    fun conToquesSimultaneosSoloUnoCobra() {
        val candado = CandadoDePago()
        val hilos = 32
        val listos = java.util.concurrent.CountDownLatch(hilos)
        val salida = java.util.concurrent.CountDownLatch(1)
        val ganadores = java.util.concurrent.atomic.AtomicInteger(0)
        val pool = java.util.concurrent.Executors.newFixedThreadPool(hilos)
        repeat(hilos) {
            pool.execute {
                listos.countDown()
                salida.await()
                if (candado.tomar()) ganadores.incrementAndGet()
            }
        }
        assertTrue(listos.await(5, java.util.concurrent.TimeUnit.SECONDS))
        salida.countDown()
        pool.shutdown()
        assertTrue(pool.awaitTermination(5, java.util.concurrent.TimeUnit.SECONDS))
        assertEquals(1, ganadores.get())
        assertTrue(candado.estaPuesto)
    }

    @Test
    fun unaFallaSueltaElCandadoYUnaOrdenCreadaLoDejaPuesto() {
        val candado = CandadoDePago()
        assertTrue(candado.tomar())
        assertFalse(candado.tomar()) // el segundo toque, o el «reintentar» mientras cobra, no entra
        candado.soltar() // el cobro falló: se puede volver a intentar
        assertFalse(candado.estaPuesto)
        assertTrue(candado.tomar())
        // La orden se creó: nadie lo suelta y un toque de más no genera otra orden sobre los mismos lugares.
        assertFalse(candado.tomar())
        assertTrue(candado.estaPuesto)
    }

    @Test
    fun pagarYVolverAPagarTrasUnaFallaMandanLaMismaLlave() {
        // Sin contador ni estado guardado: la llave sale de lo que se compra, así que un giro, un cambio de tema o la app que vuelve
        // de segundo plano no la pierden; otro método, cupón o meses sí la cambian.
        val primera = llaveDePedido(huella())
        val trasLaFalla = llaveDePedido(huella())
        assertEquals(primera, trasLaFalla)
        assertNotEquals(primera, llaveDePedido(huella(cuotas = 6)))
        assertNotEquals(primera, llaveDePedido(huella(metodo = "OXXO")))
        assertNotEquals(primera, llaveDePedido(huella(promo = "VERANO")))
    }

    /* ── Cuando falla ── */

    @Test
    fun sinErrorNoHayAviso() {
        assertNull(avisoDeFalloDePago(null))
        assertNull(avisoDeFalloDePago("   "))
    }

    @Test
    fun elApartadoVencidoDuranteElPagoMandaAElegirDeNuevo() {
        listOf(
            "Invalid or expired holds",
            "El apartado venció. Vuelve a la ficha.",
            "Tus lugares ya se liberaron o les queda muy poco tiempo. Elígelos de nuevo para pagar.",
        ).forEach {
            val a = avisoDeFalloDePago(it)!!
            assertEquals(it, CausaDePago.APARTADO_VENCIDO, a.causa)
            assertTrue(a.elegirDeNuevo)
            assertEquals("Tu apartado venció", a.titulo)
        }
    }

    @Test
    fun laTarjetaRechazadaOfreceOtroCaminoSinPrometerQueNoHuboCargo() {
        val a = avisoDeFalloDePago("El banco rechazó la tarjeta.")!!
        assertEquals(CausaDePago.TARJETA_RECHAZADA, a.causa)
        assertFalse(a.elegirDeNuevo)
        assertTrue("SPEI" in a.detalle)
        // El texto del error no confirma el estado de la orden: no se promete nada del dinero.
        assertFalse("ningún cargo" in a.detalle)
        assertEquals(CausaDePago.TARJETA_RECHAZADA, avisoDeFalloDePago("Fondos insuficientes")!!.causa)
    }

    @Test
    fun sinSenalAMedioCobroNoAsustaYDiceQueNoSeCobraDosVeces() {
        listOf("Sin conexión. Revisa tu señal e inténtalo de nuevo.", "Unable to resolve host \"api\"", "timeout", "failed to connect to /10.0.0.1").forEach {
            val a = avisoDeFalloDePago(it)!!
            assertEquals(it, CausaDePago.SIN_SENAL, a.causa)
            assertTrue("no se cobra dos veces" in a.detalle)
            assertFalse(a.elegirDeNuevo)
        }
    }

    @Test
    fun laSesionVencidaYElTextoTecnicoSeDicenEnEspanol() {
        assertEquals(CausaDePago.SESION, avisoDeFalloDePago("Tu sesión venció. Vuelve a entrar.")!!.causa)
        val tecnico = avisoDeFalloDePago("Internal Server Error")!!
        assertEquals(CausaDePago.OTRA, tecnico.causa)
        assertEquals("Inténtalo de nuevo en un momento.", tecnico.detalle)
        assertEquals("Ya intentaste pagar varias veces.", avisoDeFalloDePago("Ya intentaste pagar varias veces")!!.detalle)
    }

    /* ── Al volver del banco ── */

    @Test
    fun leeElEstadoDelPedido() {
        assertEquals(EstadoDePedido.PAGADO, parseEstadoDePedido("""{"publicId":"x","status":"COMPLETED"}"""))
        assertEquals(EstadoDePedido.RECHAZADO, parseEstadoDePedido("""{"status":"FAILED"}"""))
        assertEquals(EstadoDePedido.PENDIENTE, parseEstadoDePedido("""{"status":"PENDING"}"""))
        assertEquals(EstadoDePedido.VENCIDO, parseEstadoDePedido("""{"status":"CANCELLED"}"""))
        assertEquals(EstadoDePedido.EN_REVISION, parseEstadoDePedido("""{"status":"PENDING_REFUND"}"""))
        assertEquals(EstadoDePedido.REEMBOLSADO, parseEstadoDePedido("""{"status":"PARTIALLY_REFUNDED"}"""))
        assertEquals(EstadoDePedido.DESCONOCIDO, parseEstadoDePedido("no es json"))
        assertEquals(EstadoDePedido.DESCONOCIDO, parseEstadoDePedido("""{"status":null}"""))
    }

    @Test
    fun alVolverDelBancoCadaEstadoDiceQueSigue() {
        val pagado = vistaDePago(EstadoDePedido.PAGADO, conBanco = true)
        assertEquals(SiguientePaso.VER_BOLETOS, pagado.paso)
        assertFalse(pagado.sigueEsperando)

        val rechazado = vistaDePago(EstadoDePedido.RECHAZADO, conBanco = true)
        assertEquals(SiguientePaso.OTRA_TARJETA, rechazado.paso)
        assertFalse(rechazado.sigueEsperando)
        assertTrue("ningún cargo" in rechazado.detalle)

        val vencido = vistaDePago(EstadoDePedido.VENCIDO, conBanco = true)
        assertEquals(SiguientePaso.ELEGIR_DE_NUEVO, vencido.paso)

        val espera = vistaDePago(EstadoDePedido.PENDIENTE, conBanco = true)
        assertTrue(espera.sigueEsperando)
        assertEquals("Termina el pago en tu banco", espera.titulo)
        assertEquals("Pedido creado", vistaDePago(EstadoDePedido.PENDIENTE, conBanco = false, conReferencia = true).titulo)
        // Sin banco ni referencia (el pedido salió sin acción de pago): no manda a «la referencia de abajo» que no existe.
        assertEquals("Confirmando tu pedido", vistaDePago(EstadoDePedido.PENDIENTE, conBanco = false, conReferencia = false).titulo)
    }

    @Test
    fun soloSeSigueConsultandoMientrasEstaPendiente() {
        assertTrue(debeSeguirConsultando(EstadoDePedido.PENDIENTE, 0))
        assertTrue(debeSeguirConsultando(EstadoDePedido.DESCONOCIDO, 10))
        assertFalse(debeSeguirConsultando(EstadoDePedido.PAGADO, 1))
        assertFalse(debeSeguirConsultando(EstadoDePedido.RECHAZADO, 1))
        assertFalse(debeSeguirConsultando(EstadoDePedido.PENDIENTE, PAGO_CONSULTAS_MAXIMAS))
    }

    /* ── Cupón: válido, inválido, vencido ── */

    @Test
    fun unCuponValidoQuedaAplicadoEnMayusculas() {
        assertEquals(ResultadoDeCodigo.Aplicado("VERANO"), leerValidacionDeCodigo(" verano ", true, """{"valid":true}"""))
        assertEquals(ResultadoDeCodigo.Aplicado("VERANO"), leerValidacionDeCodigo("verano", true, "{}"))
    }

    @Test
    fun unCuponInvalidoConRespuesta200NoSeAplica() {
        val r = leerValidacionDeCodigo("FALSO", true, """{"valid":false,"reason":"Código inválido"}""")
        assertEquals(ResultadoDeCodigo.NoAplica(MOTIVO_DE_CODIGO_POR_OMISION), r)
        assertEquals(ResultadoDeCodigo.NoAplica(MOTIVO_DE_CODIGO_POR_OMISION), leerValidacionDeCodigo("FALSO", true, """{"valid":false}"""))
    }

    @Test
    fun unCuponVencidoDiceElMotivoDelServidorConPunto() {
        assertEquals(
            ResultadoDeCodigo.NoAplica("Este código venció el 15 de diciembre."),
            leerValidacionDeCodigo("NAVIDAD", true, """{"valid":false,"reason":"Este código venció el 15 de diciembre"}"""),
        )
        assertEquals(
            ResultadoDeCodigo.NoAplica("Código agotado."),
            leerValidacionDeCodigo("X", true, """{"valid":false,"reason":"Código agotado."}"""),
        )
    }

    @Test
    fun unaRespuestaDeErrorNuncaCuentaComoAplicado() {
        assertTrue(leerValidacionDeCodigo("X", false, null) is ResultadoDeCodigo.NoAplica)
        assertTrue(leerValidacionDeCodigo("X", false, """{"valid":true}""") is ResultadoDeCodigo.NoAplica)
    }

    @Test
    fun laCotizacionYLaOrdenLlevanElCuponSoloSiHay() {
        val con = cartQuoteBody("ev1", "o1", 2, emptyMap(), "verano")
        assertEquals("verano", con.optString("promotionCode"))
        assertFalse(cartQuoteBody("ev1", "o1", 2, emptyMap()).has("promotionCode"))
        assertFalse(cartQuoteBody("ev1", "o1", 2, emptyMap(), "  ").has("promotionCode"))
    }

    @Test
    fun laCotizacionLlevaElMetodoYLosMesesSoloConTarjeta() {
        val tarjeta = cartQuoteBody("ev1", "o1", 2, emptyMap(), null, "CARD", 6)
        assertEquals("CARD", tarjeta.optString("paymentMethod"))
        assertEquals(6, tarjeta.optInt("installments"))
        // De contado o con otro método no hay meses.
        assertFalse(cartQuoteBody("ev1", "o1", 2, emptyMap(), null, "CARD", 1).has("installments"))
        assertFalse(cartQuoteBody("ev1", "o1", 2, emptyMap(), null, "CARD", null).has("installments"))
        val spei = cartQuoteBody("ev1", "o1", 2, emptyMap(), null, "SPEI", 6)
        assertEquals("SPEI", spei.optString("paymentMethod"))
        assertFalse(spei.has("installments"))
        // Sin método (llamadas de siempre) el cuerpo no cambia.
        assertFalse(cartQuoteBody("ev1", "o1", 2, emptyMap()).has("paymentMethod"))
    }

    @Test
    fun tarjetaSpeiTarjetaVuelveALaLlaveDelPrimerCobro() {
        // La llave sale de la huella (no se guarda una sola): el primer cobro con tarjeta pudo llegar aunque la respuesta se perdió, y al
        // volver a tarjeta tras probar SPEI el servidor devuelve esa misma orden en vez de crear otra.
        val primera = llaveDePedido(huella(metodo = "CARD"))
        val spei = llaveDePedido(huella(metodo = "SPEI"))
        val denuevo = llaveDePedido(huella(metodo = "CARD"))
        assertNotEquals(primera, spei)
        assertEquals(primera, denuevo)
    }

    @Test
    fun unErrorTecnicoNuncaSeEnseñaTalCual() {
        assertNull(fraseSegura(null))
        assertNull(fraseSegura("  "))
        assertEquals("Los lugares ya no están.", fraseSegura("Los lugares ya no están"))
        assertEquals("No pudimos apartar tus lugares. Inténtalo de nuevo en un momento.", fraseSegura("Internal Server Error", "apartar tus lugares"))
        assertEquals("No pudimos completar eso. Inténtalo de nuevo en un momento.", fraseSegura("""[{"field":"x"}]"""))
    }
}
