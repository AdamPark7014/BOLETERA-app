package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.util.TimeZone

/** Las reglas de la puerta que no dependen de la pantalla: veredicto, hora, código, señal, lo que se recuerda y medidas. */
class ReglasPuertaTest {

    private val utc = TimeZone.getTimeZone("UTC")
    private val mexico = TimeZone.getTimeZone("America/Mexico_City")

    private fun ms(iso: String) = Instant.parse(iso).toEpochMilli()

    private fun boleto(
        codigo: String = "BT-7K2M9",
        titular: String? = "Ana Pérez",
        nota: String? = null,
    ) = PuertaBoleto(codigo, "A", "3", "12", "Concierto", titular, "General", null, nota)

    private fun pase(sinRed: Boolean = false, firma: Boolean = false, listaMs: Long? = null, titular: String? = "Ana Pérez") =
        ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(titular = titular), sinRed = sinRed, firmaVerificada = firma, listaMs = listaMs)

    // ── Veredicto: verde solo cuando de verdad se pudo comprobar (G11) ──

    @Test
    fun conSenalElPaseEsVerdeSinNadaMas() {
        val p = presentacionDePase(pase(), utc)
        assertEquals(TonoVeredicto.VERDE, p.tono)
        assertEquals("PASE", p.palabra)
        assertEquals("PASE", p.completa)
        assertNull(p.subpalabra)
        assertNull(p.explicacion)
    }

    @Test
    fun sinSenalYSinComprobarElCodigoSaleAmbarConLaHoraDeLaLista() {
        val p = presentacionDePase(pase(sinRed = true, firma = false, listaMs = ms("2026-12-13T18:42:00Z")), utc)
        assertEquals(TonoVeredicto.AMBAR, p.tono)
        assertEquals("PASE", p.palabra)
        assertEquals("SIN VERIFICAR", p.subpalabra)
        assertEquals("PASE · SIN VERIFICAR", p.completa)
        val texto = p.explicacion!!
        // «Sin señal» se dice UNA vez (en la caja), no tres (A6-PUERTA-02).
        assertEquals(1, Regex("sin señal", RegexOption.IGNORE_CASE).findAll(p.subpalabra + " " + texto).count())
        assertTrue(texto, texto.contains("18:42"))
        assertTrue(texto, texto.contains("No se pudo comprobar el código"))
        assertTrue("sin jerga de firma", !texto.contains("firma"))
    }

    @Test
    fun sinSenalYComprobadoElCodigoSigueVerdePeroDiceQueNoHaySenal() {
        val p = presentacionDePase(pase(sinRed = true, firma = true, listaMs = ms("2026-12-13T18:42:00Z")), utc)
        assertEquals(TonoVeredicto.VERDE, p.tono)
        assertEquals("PASE · SIN SEÑAL", p.completa)
        assertTrue(p.explicacion!!.contains("se comprobó"))
        assertTrue(p.explicacion!!.contains("18:42"))
    }

    @Test
    fun jamasEsVerdeCompletoSiNoSeVerifico() {
        for (sinRed in listOf(false, true)) for (firma in listOf(false, true)) {
            val tono = presentacionDePase(pase(sinRed, firma), utc).tono
            val debeSerVerde = !sinRed || firma
            assertEquals("sinRed=$sinRed firma=$firma", debeSerVerde, tono == TonoVeredicto.VERDE)
        }
    }

    @Test
    fun sinHoraDeListaNoInventaUnaHora() {
        val texto = presentacionDePase(pase(sinRed = true, firma = false, listaMs = null), utc).explicacion!!
        assertTrue(texto, texto.contains("la lista del teléfono"))
        assertFalse(texto, Regex("\\d\\d:\\d\\d").containsMatchIn(texto))
    }

    @Test
    fun salidaYReingresoConservanSuPalabra() {
        val salida = ResultadoPuerta.Pase(AccionPuerta.SALIDA, boleto(), sinRed = true, firmaVerificada = false)
        val p = presentacionDePase(salida, utc)
        assertEquals("SALIDA", p.palabra)
        assertEquals("SALIDA · SIN VERIFICAR", p.completa)
        assertEquals("REINGRESO", presentacionDePase(ResultadoPuerta.Pase(AccionPuerta.REINGRESO, boleto()), utc).palabra)
    }

    @Test
    fun elAvisoDiceQueHacerEnMayusculas() {
        assertEquals("REPITE EL ESCANEO", accionDeAviso(TipoErrorPersonal.SIN_SENAL))
        assertEquals("REPITE EL ESCANEO", accionDeAviso(TipoErrorPersonal.OTRO))
        assertEquals("ENTRA DE NUEVO", accionDeAviso(TipoErrorPersonal.SESION_VENCIDA))
        assertEquals("AVISA A SUPERVISIÓN", accionDeAviso(TipoErrorPersonal.SIN_PERMISO))
    }

    // ── Código y hora (G12, G13) ──

    @Test
    fun elCodigoTieneUnSoloFormato() {
        assertEquals("BT-7K2M9", codigoLegible("BT-7K2M9"))
        assertEquals("BT-7K2M9", codigoLegible("bt-7k2m9"))
        assertEquals("BT-9K2P7Q", codigoLegible("cm4x9k2p7q"))
        assertEquals("BT-ABC", codigoLegible("abc"))
        assertEquals("", codigoLegible(null))
        assertEquals("", codigoLegible("   "))
        assertEquals("", codigoLegible("---"))
    }

    @Test
    fun laHoraEsLaDelDispositivoNoLaDeUtc() {
        val instante = ms("2026-12-13T18:42:00Z")
        assertEquals("18:42", horaDelDia(instante, utc))
        assertEquals("12:42", horaDelDia(instante, mexico))
    }

    @Test
    fun elHistorialPoneLaFechaSoloSiFueOtroDia() {
        val ahora = ms("2026-12-13T20:00:00Z") // 14:00 en México, día 13
        assertEquals("12:42", horaDeHistorial(ms("2026-12-13T18:42:00Z"), ahora, mexico))
        // 00:42 UTC del 13 = 18:42 del día 12 en México: otro día, se dice cuál.
        assertEquals("12 dic · 18:42", horaDeHistorial(ms("2026-12-13T00:42:00Z"), ahora, mexico))
    }

    @Test
    fun alCruzarLaMedianocheElHistorialNoConfunde() {
        val despuesDeMedianoche = ms("2026-12-13T06:10:00Z") // 00:10 del 13 en México
        val antes = ms("2026-12-13T05:50:00Z") // 23:50 del 12
        assertEquals("00:10", horaDeHistorial(despuesDeMedianoche, despuesDeMedianoche + 60_000, mexico))
        assertEquals("12 dic · 23:50", horaDeHistorial(antes, despuesDeMedianoche + 60_000, mexico))
    }

    // ── Historial legible (G13) ──

    @Test
    fun elRenglonDelPaseConTitularDiceNombreCodigoYLugar() {
        val r = renglonDeHistorial(pase(sinRed = false), utc)
        assertEquals("PASE", r.titulo)
        assertEquals("Ana Pérez", r.principal)
        assertEquals("BT-7K2M9 · Sección A · Fila 3 · Asiento 12", r.apoyo)
        assertEquals(TonoVeredicto.VERDE, r.tono)
    }

    @Test
    fun elRenglonDelPaseSinSenalYSinTitularUsaElCodigo() {
        val r = renglonDeHistorial(pase(sinRed = true, firma = false, titular = null), utc)
        assertEquals("PASE · SIN VERIFICAR", r.titulo)
        assertEquals("Boleto BT-7K2M9", r.principal)
        assertEquals(TonoVeredicto.AMBAR, r.tono)
    }

    @Test
    fun elRenglonDelRechazoLlevaElCodigoYLaSenal() {
        val r = renglonDeHistorial(
            ResultadoPuerta.Rechazo("YA ENTRÓ", "Este boleto ya entró, en este teléfono.", codigo = "cm4x9k2p7q", yaEntro = true, sinRed = true),
            utc,
        )
        assertEquals("YA ENTRÓ", r.titulo)
        assertEquals("Este boleto ya entró, en este teléfono.", r.principal)
        assertEquals("BT-9K2P7Q · Sin señal", r.apoyo)
        assertEquals(TonoVeredicto.ROJO, r.tono)
    }

    @Test
    fun elRenglonDelAvisoEsAmbar() {
        val r = renglonDeHistorial(ResultadoPuerta.Aviso("SIN SEÑAL", "Vuelve a escanear.", TipoErrorPersonal.SIN_SENAL), utc)
        assertEquals(TonoVeredicto.AMBAR, r.tono)
        assertNull(r.apoyo)
    }

    // ── Chip de señal (G14) ──

    @Test
    fun sinSenalConPendientesDiceCuantosFaltan() {
        val chip = chipDeSenal(hayRed = false, pendientes = 3, sincronizando = false, hayLista = true)!!
        assertEquals("Sin señal · 3 por enviar", chip.texto)
        assertEquals(TonoVeredicto.AMBAR, chip.tono)
    }

    @Test
    fun sinSenalSinPendientesYConListaValidaEnElTelefono() {
        val chip = chipDeSenal(false, 0, false, hayLista = true)!!
        assertEquals("Sin señal · validando en el teléfono", chip.texto)
        assertEquals(TonoVeredicto.AMBAR, chip.tono)
    }

    @Test
    fun sinSenalYSinListaEsRojo() {
        val chip = chipDeSenal(false, 0, false, hayLista = false)!!
        assertEquals("Sin señal · sin lista descargada", chip.texto)
        assertEquals(TonoVeredicto.ROJO, chip.tono)
    }

    @Test
    fun conSenalSoloHayChipSiHayAlgoQueDecir() {
        assertNull(chipDeSenal(true, 0, false, true))
        assertEquals("Sincronizando 5…", chipDeSenal(true, 5, true, true)!!.texto)
        assertEquals("12 por enviar", chipDeSenal(true, 12, false, true)!!.texto)
    }

    @Test
    fun elChipYElEstadoDeEnvioNoSeContradicen() {
        for (red in listOf(false, true)) for (n in listOf(0, 4)) for (sinc in listOf(false, true)) {
            val chip = chipDeSenal(red, n, sinc, true)
            val linea = estadoDeSincronizacion(red, n, sinc)
            if (n > 0) {
                assertTrue("$red $n $sinc", chip != null && linea.contains(n.toString()))
            }
            if (red && n == 0 && !sinc) {
                assertNull(chip)
                assertEquals("Todo enviado", linea)
            }
        }
    }

    @Test
    fun elEstadoDeEnvioHablaClaro() {
        assertEquals("Todo enviado", estadoDeSincronizacion(true, 0, false))
        assertEquals("Sin señal · nada pendiente", estadoDeSincronizacion(false, 0, false))
        assertEquals("3 por enviar cuando vuelva la señal", estadoDeSincronizacion(false, 3, false))
        assertEquals("Enviando 3 escaneos…", estadoDeSincronizacion(true, 3, true))
        assertEquals("3 por enviar", estadoDeSincronizacion(true, 3, false))
    }

    // ── Aforo y lo que la puerta recuerda (G8) ──

    @Test
    fun elAforoUsaLoUltimoQueDijoElServidorMasLoLocal() {
        assertEquals(105, aforoDentro(100, 90, 5))
        assertEquals(95, aforoDentro(null, 90, 5))
        assertNull(aforoDentro(null, null, 0))
        assertEquals(0, aforoDentro(2, null, -9)) // nunca negativo
    }

    @Test
    fun laFuncionRecordadaSobreviveEnUnaLinea() {
        val f = FuncionRecordada("ev1", "Concierto: «Noche»", "2026-12-13T20:00:00.000Z", "Auditorio")
        assertEquals(f, FuncionRecordada.deLinea(f.enLinea()))
        val sinDetalle = FuncionRecordada("ev2", "Obra", null, null)
        assertEquals(sinDetalle, FuncionRecordada.deLinea(sinDetalle.enLinea()))
    }

    @Test
    fun laFuncionRecordadaRechazaLoDanado() {
        assertNull(FuncionRecordada.deLinea(null))
        assertNull(FuncionRecordada.deLinea(""))
        assertNull(FuncionRecordada.deLinea("solo-un-campo"))
        assertNull(FuncionRecordada.deLinea("\u001Ftitulo"))
    }

    @Test
    fun losContadoresSobrevivenEnUnaLinea() {
        val c = ContadoresPuerta(escaneos = 12, entradas = 9, salidas = 2, rechazos = 1, dentro = 7)
        assertEquals(c, ContadoresPuerta.deLinea(c.enLinea()))
        val sinDentro = c.copy(dentro = null)
        assertEquals(sinDentro, ContadoresPuerta.deLinea(sinDentro.enLinea()))
    }

    @Test
    fun losContadoresDanadosVuelvenACero() {
        assertEquals(ContadoresPuerta.Cero, ContadoresPuerta.deLinea(null))
        assertEquals(ContadoresPuerta.Cero, ContadoresPuerta.deLinea("1|2|x|4|5"))
        assertEquals(ContadoresPuerta.Cero, ContadoresPuerta.deLinea("1|2"))
    }

    // ── Medidas del veredicto según la pantalla (G9, G10, G16) ──

    @Test
    fun laPalabraCabeEnUnaLineaEnCualquierAncho() {
        for (ancho in listOf(320f, 360f, 390f, 430f, 600f, 820f, 1180f, 1920f)) {
            for (palabra in listOf("PASE", "SALIDA", "REINGRESO", "VALIDAR")) {
                val m = ReglasVeredicto.medidas(ancho, 520f, palabra)
                val ocupa = m.palabraSp * 0.68f * palabra.length.coerceAtLeast(4)
                // El mínimo de 40 sp puede pasarse en un teléfono muy angosto con una palabra muy larga; ahí baja de renglón.
                if (m.palabraSp > 40f) assertTrue("$palabra a $ancho: $ocupa > ${m.anchoTextoDp}", ocupa <= m.anchoTextoDp + 0.5f)
                assertTrue(m.anchoTextoDp <= ReglasVeredicto.ANCHO_TEXTO_MAX_DP)
            }
        }
    }

    @Test
    fun laPalabraCreceConLaPantalla() {
        val telefono = ReglasVeredicto.medidas(390f, 528f, "PASE")
        val tableta = ReglasVeredicto.medidas(820f, 780f, "PASE")
        assertTrue(telefono.palabraSp >= 100f)
        assertTrue(tableta.palabraSp > telefono.palabraSp)
        assertTrue(tableta.titularSp > telefono.titularSp)
    }

    @Test
    fun enHorizontalLaAlturaTambienManda() {
        val acostado = ReglasVeredicto.medidas(844f, 359f, "PASE")
        assertTrue("no pasa de lo que cabe a lo alto: ${acostado.palabraSp}", acostado.palabraSp <= 359f * 0.25f + 1f || acostado.palabraSp <= 88f)
        assertTrue(acostado.palabraSp >= 40f)
    }

    @Test
    fun enTabletaElTextoNoSeEstiraAMilQuinientosDp() {
        val m = ReglasVeredicto.medidas(1920f, 1000f, "PASE")
        assertEquals(720f, m.anchoTextoDp, 0.01f)
    }

    @Test
    fun laHojaCubreMasConLetraGrandeOAcostado() {
        // 0.66 → 0.80 (PU-G1): a 1x vertical la hoja se cortaba y la pista «Toca para cerrar» quedaba fuera.
        assertEquals(0.80f, ReglasVeredicto.fraccionDeAlto(apaisado = false, fontScale = 1.0f), 0.001f)
        assertEquals(0.86f, ReglasVeredicto.fraccionDeAlto(apaisado = false, fontScale = 2.0f), 0.001f)
        assertEquals(0.92f, ReglasVeredicto.fraccionDeAlto(apaisado = true, fontScale = 1.0f), 0.001f)
    }

    @Test
    fun conLetraGrandeLaFuncionVaEnDosRenglonesYSinDetalle() {
        assertEquals(1, ReglasFuncion.lineasDeNombre(1.0f))
        assertEquals(1, ReglasFuncion.lineasDeNombre(1.15f))
        assertEquals(2, ReglasFuncion.lineasDeNombre(1.3f))
        assertEquals(2, ReglasFuncion.lineasDeNombre(2.0f))
        assertTrue(ReglasFuncion.conDetalle(1.0f))
        assertFalse(ReglasFuncion.conDetalle(1.3f))
        assertFalse(ReglasFuncion.conDetalle(2.0f))
    }

    @Test
    fun unaPresentacionSiempreTieneTextoParaLectoresDePantalla() {
        val p = presentacionDePase(pase(sinRed = true), utc)
        assertNotNull(p.completa)
        assertTrue(p.completa.startsWith(p.palabra))
    }
}

/** Capataz r4, ronda 5 de Android: puerta. */
class PuertaRonda5Test {
    private fun boleto(estado: String, tipo: String? = "General", seccion: String? = "General", fila: String? = "GA", asiento: String? = "4") =
        PuertaBoletoBuscado("t1", "ABC123", "Ana", "ana@x.mx", seccion, fila, asiento, estado, tipo, null)

    @org.junit.Test fun laDescripcionNoRepiteElTipoComoSeccion() {
        val d = descripcionDeBoleto("General", "General", "GA", "4")
        org.junit.Assert.assertEquals("General · Fila\u00A0GA · Asiento\u00A04", d)
        org.junit.Assert.assertEquals("Preferente · Sección\u00A0Norte · Fila\u00A03", descripcionDeBoleto("Preferente", "Norte", "3", null))
        org.junit.Assert.assertEquals("Entrada general", descripcionDeBoleto(null, null, null, " "))
    }

    @org.junit.Test fun siLaSeccionSoloDifiereEnAcentosNoSeRepite() {
        org.junit.Assert.assertEquals("Sección\u00A0Ñandú · Fila\u00A01".replace("Sección\u00A0Ñandú · ", "Cancha · Sección\u00A0Ñandú · "),
            descripcionDeBoleto("Cancha", "Ñandú", "1", null))
        org.junit.Assert.assertEquals("Séptimo · Fila\u00A01", descripcionDeBoleto("Séptimo", "septimo", "1", null))
    }

    @org.junit.Test fun elBotonApagadoDiceQueFalta() {
        org.junit.Assert.assertEquals(ReglasAdmision.NOMBRE_E_IDENTIFICACION, ReglasAdmision.motivoApagado("", false, false))
        org.junit.Assert.assertEquals(ReglasAdmision.ESCRIBE_NOMBRE, ReglasAdmision.motivoApagado("  ", true, false))
        org.junit.Assert.assertEquals(ReglasAdmision.MARCA_IDENTIFICACION, ReglasAdmision.motivoApagado("Ana", false, false))
        org.junit.Assert.assertNull(ReglasAdmision.motivoApagado("Ana", true, false))
        // Mientras envía no se regaña.
        org.junit.Assert.assertNull(ReglasAdmision.motivoApagado("", false, true))
        // En salida la frase habla de la salida.
        org.junit.Assert.assertTrue(ReglasAdmision.motivoApagado("Ana", false, false, salida = true)!!.contains("registrar la salida"))
    }

    @org.junit.Test fun yaEntroConLaPuertaEnEntradaOfreceCambiarASalida() {
        val usado = boleto("USED")
        org.junit.Assert.assertEquals(ModoPuerta.SALIDA, CambioDeModoPuerta.sugerido(usado, ModoPuerta.ENTRADA))
        org.junit.Assert.assertNull(CambioDeModoPuerta.sugerido(usado, ModoPuerta.SALIDA))
        org.junit.Assert.assertEquals(ModoPuerta.ENTRADA, CambioDeModoPuerta.sugerido(boleto("SOLD"), ModoPuerta.SALIDA))
        org.junit.Assert.assertEquals("Cambiar a Salida", CambioDeModoPuerta.textoDelBoton(ModoPuerta.SALIDA))
        // Un revendido no pasa por ningún lado: no hay botón que ofrecer.
        org.junit.Assert.assertNull(CambioDeModoPuerta.sugerido(boleto("RESOLD"), ModoPuerta.ENTRADA))
        org.junit.Assert.assertNull(CambioDeModoPuerta.sugerido(boleto("CANCELLED"), ModoPuerta.SALIDA))
    }

    @org.junit.Test fun laPildoraDeFuncionDeCamaraLleva2RenglonesDePie() {
        org.junit.Assert.assertEquals(2, ReglasFuncion.lineasDeNombreEnPildora(1.0f, acostado = false))
        org.junit.Assert.assertEquals(2, ReglasFuncion.lineasDeNombreEnPildora(2.0f, acostado = false))
        // Ronda 7 (A6-PUERTA-04): también acostado caben dos renglones en los 56 dp de la píldora; «Función de Ho…» ya no se corta.
        org.junit.Assert.assertEquals(2, ReglasFuncion.lineasDeNombreEnPildora(1.0f, acostado = true))
    }
}

/** PU-A4-06: el andamio de pruebas del escáner no puede llegar al usuario de la tienda. */
class CampoDeDemostracionSoloDebugTest {
    private val fuente = java.io.File("src/main/java/mx/boletera/mobile/ui/puerta/PuertaEscaner.kt")

    @org.junit.Test fun elCampoSoloSeMuestraEnDebug() {
        val texto = fuente.readText()
        // Toda llamada a CampoDeDemostracion va tras BuildConfig.DEBUG (en release R8 la quita: isMinifyEnabled = true).
        val llamadas = Regex("^.*CampoDeDemostracion\\(vm\\).*$", RegexOption.MULTILINE).findAll(texto).map { it.value }.toList()
        org.junit.Assert.assertTrue("debe haber una llamada", llamadas.isNotEmpty())
        llamadas.forEach { org.junit.Assert.assertTrue(it, it.contains("BuildConfig.DEBUG")) }
        // Y la pulsación larga que lo muestra también.
        val largo = texto.indexOf("detectTapGestures(onLongPress")
        org.junit.Assert.assertTrue(largo > 0)
        org.junit.Assert.assertTrue(texto.substring(maxOf(0, largo - 160), largo).contains("BuildConfig.DEBUG"))
    }

    @org.junit.Test fun elEnsayoDeDemoSoloPasaConDebug() {
        // El ViewModel tampoco interpreta «demo:» fuera de debug.
        val vm = java.io.File("src/main/java/mx/boletera/mobile/ui/puerta/PuertaViewModel.kt").readText()
        val i = vm.indexOf("fun leidoDeDemostracion")
        org.junit.Assert.assertTrue(i > 0)
        org.junit.Assert.assertTrue(vm.substring(i, minOf(vm.length, i + 400)).contains("BuildConfig.DEBUG"))
    }

    @org.junit.Test fun sinNadaEscaneadoElPerfilDiceUnaSolaLinea() {
        org.junit.Assert.assertTrue(sesionSinEscaneos(0, 0, 0, 0, 0))
        // Cualquier cifra distinta de cero (también un aviso) devuelve las cifras de siempre.
        org.junit.Assert.assertFalse(sesionSinEscaneos(1, 0, 0, 0, 0))
        org.junit.Assert.assertFalse(sesionSinEscaneos(0, 1, 0, 0, 0))
        org.junit.Assert.assertFalse(sesionSinEscaneos(0, 0, 1, 0, 0))
        org.junit.Assert.assertFalse(sesionSinEscaneos(0, 0, 0, 1, 0))
        org.junit.Assert.assertFalse(sesionSinEscaneos(0, 0, 0, 0, 1))
        org.junit.Assert.assertEquals("Aún no escaneas en esta sesión", SESION_SIN_ESCANEOS)
    }
}
