package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.AccionDePublicacion
import mx.boletera.mobile.data.ArregloDePublicacion
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ListaDePublicacion
import mx.boletera.mobile.data.PuntoDePublicacion
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.SeccionDeOrdenes
import mx.boletera.mobile.data.SentidoDelta
import mx.boletera.mobile.ui.admin.EtiquetaEvento
import mx.boletera.mobile.ui.admin.EventoVista
import mx.boletera.mobile.ui.admin.TonoEtiqueta
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lógica pura del admin v4: lo que dicen las cabeceras, los tonos, las cifras compactas y las proporciones del embudo. */
class V4AdminLogicaTest {
    @Test
    fun elSaludoUsaElPrimerNombreYSinNombreDiceHoy() {
        assertEquals("Hola, Mariana", v4TituloDeHoy("Mariana López"))
        assertEquals("Hola, Mariana", v4TituloDeHoy("  Mariana  "))
        assertEquals("Hoy", v4TituloDeHoy(null))
        assertEquals("Hoy", v4TituloDeHoy("   "))
    }

    @Test
    fun elSubtituloJuntaOrganizacionYFechaSinSobrantes() {
        assertEquals("Black Ticket · sábado 20 de febrero", v4SubtituloDeHoy("Black Ticket", "sábado 20 de febrero"))
        assertEquals("sábado 20 de febrero", v4SubtituloDeHoy(null, "sábado 20 de febrero"))
        assertEquals("sábado 20 de febrero", v4SubtituloDeHoy("  ", "sábado 20 de febrero"))
    }

    @Test
    fun cadaEtiquetaDeEventoTieneSuTono() {
        assertEquals(V4Tono.Info, v4TonoDeEtiqueta(EtiquetaEvento(Riesgo.AL_CORRIENTE.etiqueta, TonoEtiqueta.EXITO)))
        assertEquals(V4Tono.Ok, v4TonoDeEtiqueta(EtiquetaEvento("Adelantado", TonoEtiqueta.EXITO)))
        assertEquals(V4Tono.Ok, v4TonoDeEtiqueta(EtiquetaEvento("Agotado", TonoEtiqueta.EXITO)))
        assertEquals(V4Tono.Atencion, v4TonoDeEtiqueta(EtiquetaEvento("Vigilar", TonoEtiqueta.AVISO)))
        assertEquals(V4Tono.Error, v4TonoDeEtiqueta(EtiquetaEvento("Atrasado", TonoEtiqueta.PELIGRO)))
        assertEquals(V4Tono.Neutro, v4TonoDeEtiqueta(EtiquetaEvento("Borrador", TonoEtiqueta.SUAVE)))
    }

    @Test
    fun elMatizDeUnaClaveEsEstableYCaeEnElCirculo() {
        val a = v4MatizDe("evt-1")
        assertEquals(a, v4MatizDe("evt-1"), 0f)
        assertTrue(a in 0f..359f)
        assertNotEquals(v4MatizDe("evt-1"), v4MatizDe("evt-2"))
        assertTrue(v4MatizDe("") in 0f..359f)
    }

    @Test
    fun elDineroCompactoNoPierdeLaEscala() {
        assertEquals("$0", v4DineroCompacto(0.0))
        assertEquals("$850", v4DineroCompacto(850.0))
        assertEquals("$12.5 k", v4DineroCompacto(12_500.0))
        assertEquals("$242 k", v4DineroCompacto(242_000.0))
        assertEquals("$3 k", v4DineroCompacto(3_000.0))
        assertEquals("$1.3 M", v4DineroCompacto(1_300_000.0))
        assertEquals("−$12.5 k", v4DineroCompacto(-12_500.0))
        assertEquals("$0", v4DineroCompacto(Double.NaN))
    }

    @Test
    fun elPorcentajeDelEmbudoLlevaUnDecimalSoloSiEsChico() {
        assertEquals("7.1 %", v4PorcentajeDe(71, 1000))
        assertEquals("64 %", v4PorcentajeDe(64, 100))
        assertEquals("91 %", v4PorcentajeDe(91, 100))
        assertEquals("100 %", v4PorcentajeDe(5, 5))
        assertNull(v4PorcentajeDe(5, 0))
    }

    @Test
    fun lasBarrasDelEmbudoNuncaDesaparecenSiTienenDatos() {
        assertEquals(1f, v4AnchoDeEmbudo(900, 900), 0f)
        assertEquals(0.5f, v4AnchoDeEmbudo(450, 900), 0.0001f)
        assertEquals(0.06f, v4AnchoDeEmbudo(1, 10_000), 0f)
        assertEquals(0f, v4AnchoDeEmbudo(0, 900), 0f)
        assertEquals(0f, v4AnchoDeEmbudo(10, 0), 0f)
        assertEquals(1f, v4AnchoDeEmbudo(2_000, 900), 0f)
    }

    @Test
    fun cuandoFueUnaOrdenDiceHoyAyerOLaFecha() {
        // 20 de febrero de 2027, 21:41 en México (UTC-6) = 21 de febrero 03:41 UTC.
        val ahora = FormatoEquipo.parseInstante("2027-02-21T03:41:00Z")!!
        assertTrue(v4CuandoDeOrden("2027-02-21T03:36:00Z", ahora).startsWith("hoy "))
        assertTrue(v4CuandoDeOrden("2027-02-20T03:36:00Z", ahora).startsWith("ayer "))
        assertTrue(v4CuandoDeOrden("2027-02-10T18:00:00Z", ahora).contains("feb"))
        assertEquals("", v4CuandoDeOrden(null, ahora))
        assertEquals("", v4CuandoDeOrden("no es fecha", ahora))
    }

    @Test
    fun elAnilloSeLeeConSuRotuloYElRitmoEsperado() {
        assertEquals("72 % vendido, esperado por la fecha 68 %", v4DescripcionDeAnillo(72, "vendido", 68))
        assertEquals("72 % vendido", v4DescripcionDeAnillo(72, "vendido", null))
    }

    @Test
    fun elSegmentadoDeOrdenesSoloTraeLasSeccionesDelRol() {
        assertEquals(listOf("Todas"), v4EtiquetasDeSecciones(listOf(SeccionDeOrdenes.ORDENES)))
        assertEquals(
            listOf("Todas", "Reembolsos", "Clientes"),
            v4EtiquetasDeSecciones(listOf(SeccionDeOrdenes.ORDENES, SeccionDeOrdenes.REEMBOLSOS, SeccionDeOrdenes.COMPRADORES)),
        )
    }

    @Test
    fun lasCifrasDeHoyVanEnTresColumnasSoloSiCaben() {
        assertEquals(3, v4ColumnasDeCifras(390, letraGrande = false))
        assertEquals(3, v4ColumnasDeCifras(360, letraGrande = false))
        assertEquals(1, v4ColumnasDeCifras(320, letraGrande = false))
        assertEquals(1, v4ColumnasDeCifras(390, letraGrande = true))
    }

    @Test
    fun elCambioSeSeparaDeSuFlecha() {
        assertEquals(SentidoDelta.SUBE to "12 %", v4SeparaCambio("▲ 12 %"))
        assertEquals(SentidoDelta.BAJA to "8 %", v4SeparaCambio("▼ 8 %"))
        assertEquals(SentidoDelta.IGUAL to "Antes: $60", v4SeparaCambio("Antes: $60"))
        assertEquals(SentidoDelta.IGUAL to "Sin ventas antes", v4SeparaCambio("Sin ventas antes"))
    }

    @Test
    fun laCuentaDeUnaFilaPasaALaInsigniaYElTituloQuedaLimpio() {
        assertEquals("Reembolsos por aprobar" to 3, v4TituloSinCuenta("3 reembolsos por aprobar", 3))
        assertEquals("Orden cobrada sin boletos" to 1, v4TituloSinCuenta("1 orden cobrada sin boletos", 1))
        // Si el título no empieza con la cuenta (una alerta de inventario) se deja igual.
        assertEquals("Zona Luneta por agotarse" to null, v4TituloSinCuenta("Zona Luneta por agotarse", 2))
        assertEquals("Todo bien" to null, v4TituloSinCuenta("Todo bien", 0))
    }

    @Test
    fun cadaFilaDePorAtenderTieneSuModuloYLasAlertasCaenEnEventos() {
        assertEquals("a_sinboletos", v4ModuloDeAtencion("sin-emitir"))
        assertEquals("a_contracargos", v4ModuloDeAtencion("disputas"))
        assertEquals("a_reembolsos", v4ModuloDeAtencion("reembolsos"))
        assertEquals("a_atorados", v4ModuloDeAtencion("trabados"))
        assertEquals("eventos", v4ModuloDeAtencion("atrasados"))
        assertEquals("eventos", v4ModuloDeAtencion("inv-123"))
    }

    @Test
    fun soloWebAppYTaquillaAbrenSuListaDeOrdenes() {
        assertEquals("WEB", v4CanalDeOrden("web"))
        assertEquals("MOBILE", v4CanalDeOrden("app"))
        assertEquals("TAQUILLA", v4CanalDeOrden("taquilla"))
        assertNull(v4CanalDeOrden("other"))
    }

    // ───── Lista de eventos ─────

    // 20 de febrero de 2027, 12:00 en México.
    private val ahora = FormatoEquipo.parseInstante("2027-02-20T18:00:00Z")!!

    private fun ritmo(id: String, riesgo: Riesgo) = RitmoEvento(id, "E$id", "SCHEDULED", null, 10, 100, 20, 20.0, 1000.0, 0.2, 0.6, riesgo)

    private fun evento(id: String, titulo: String, empieza: String?, estado: String = "SCHEDULED", lugar: String = "Teatro", riesgo: Riesgo? = null) =
        EventoVista(id, titulo, null, empieza, estado, lugar, 20, 100, riesgo?.let { ritmo(id, it) })

    private val catalogo = listOf(
        evento("a", "Noche de Stand Up", "2027-03-12T02:30:00Z", lugar = "Teatro de la Ciudad", riesgo = Riesgo.EN_RIESGO),
        evento("b", "Ópera Prima", "2027-02-25T02:30:00Z", lugar = "Auditorio Nacional", riesgo = Riesgo.AL_CORRIENTE),
        evento("c", "Borrador sin fecha", null, estado = "DRAFT"),
        evento("d", "Concierto de enero", "2027-01-10T02:30:00Z", estado = "COMPLETED"),
    )

    @Test
    fun todosSeparaProximosBorradoresYPasadosEnOrden() {
        val l = v4FiltrarEventos(catalogo, "", V4VistaDeEventos.TODOS, ahora)
        assertEquals(listOf("b", "a"), l.proximos.map { it.id })
        assertEquals(listOf("c"), l.borradores.map { it.id })
        assertEquals(listOf("d"), l.pasados.map { it.id })
    }

    @Test
    fun atrasadosSoloDejaLosQueVanEnRiesgo() {
        val l = v4FiltrarEventos(catalogo, "", V4VistaDeEventos.ATRASADOS, ahora)
        assertEquals(listOf("a"), l.proximos.map { it.id })
        assertTrue(l.borradores.isEmpty())
        assertTrue(l.pasados.isEmpty())
    }

    @Test
    fun pasadosSoloDejaLosQueYaFueron() {
        val l = v4FiltrarEventos(catalogo, "", V4VistaDeEventos.PASADOS, ahora)
        assertTrue(l.proximos.isEmpty())
        assertEquals(listOf("d"), l.pasados.map { it.id })
    }

    @Test
    fun laBusquedaIgnoraAcentosMayusculasYBuscaEnLaSede() {
        assertEquals(listOf("b"), v4FiltrarEventos(catalogo, "opera", V4VistaDeEventos.TODOS, ahora).proximos.map { it.id })
        assertEquals(listOf("a"), v4FiltrarEventos(catalogo, "  CIUDAD ", V4VistaDeEventos.TODOS, ahora).proximos.map { it.id })
        assertTrue(v4FiltrarEventos(catalogo, "zzz", V4VistaDeEventos.TODOS, ahora).vacia)
    }

    @Test
    fun elTonoDeUnaOrdenSigueSuEstado() {
        assertEquals(V4Tono.Ok, v4TonoDeOrden("COMPLETED"))
        assertEquals(V4Tono.Atencion, v4TonoDeOrden("PENDING"))
        assertEquals(V4Tono.Atencion, v4TonoDeOrden("PARTIALLY_REFUNDED"))
        assertEquals(V4Tono.Error, v4TonoDeOrden("PENDING_REFUND"))
        assertEquals(V4Tono.Error, v4TonoDeOrden("FAILED"))
        assertEquals(V4Tono.Neutro, v4TonoDeOrden("REFUNDED"))
        assertEquals(V4Tono.Neutro, v4TonoDeOrden("ALGO_NUEVO"))
    }

    @Test
    fun laLineaDeUnaOrdenNoDejaPuntosSueltos() {
        assertEquals(listOf("Web", "hoy 9:36 p. m.", "2 boletos"), v4LineaDeOrden("Web", "hoy 9:36 p. m.", "2 boletos"))
        assertEquals(listOf("App", "ayer 8:00 p. m."), v4LineaDeOrden("App", "ayer 8:00 p. m.", null))
        assertEquals(listOf("Taquilla"), v4LineaDeOrden("Taquilla", " ", ""))
        assertTrue(v4LineaDeOrden("", "", null).isEmpty())
    }

    @Test
    fun elPorcentajeDeUnCanalNuncaDiceCeroDeAlgoQueExiste() {
        assertEquals("<1 %", v4TextoDePorcentaje(0.3, 120.0))
        assertEquals("0 %", v4TextoDePorcentaje(0.0, 0.0))
        assertEquals("46 %", v4TextoDePorcentaje(46.2, 581600.0))
    }

    @Test
    fun elProgresoDeUnaMetaSinMetaEsNuloYNuncaPasaDeUno() {
        assertNull(v4ProgresoDeMeta(500.0, null))
        assertNull(v4ProgresoDeMeta(500.0, 0.0))
        assertEquals(0.5f, v4ProgresoDeMeta(500.0, 1000.0)!!, 0.0001f)
        assertEquals(1f, v4ProgresoDeMeta(2000.0, 1000.0)!!, 0.0001f)
    }

    // ───────────── Editar y publicar un evento ─────────────

    private fun punto(id: String, estado: String, mensaje: String, accion: String? = null, titulo: String = id) =
        PuntoDePublicacion(id, titulo, estado, mensaje, "", accion?.let { AccionDePublicacion(it, "") })

    private fun lista(vararg puntos: PuntoDePublicacion): ListaDePublicacion {
        val bloqueos = puntos.count { it.bloquea }
        return ListaDePublicacion(bloqueos == 0, puntos.size, puntos.count { !it.bloquea && !it.avisa }, puntos.count { it.avisa }, bloqueos, puntos.toList())
    }

    @Test
    fun lasCosasPorCorregirCambianDePalabraSegunElEstadoDelEvento() {
        assertEquals("Faltan 2 cosas para publicar", v4CosasPorCorregir(2, publicado = false))
        assertEquals("Falta 1 cosa para publicar", v4CosasPorCorregir(1, publicado = false))
        assertEquals("Faltan 3 cosas por corregir", v4CosasPorCorregir(3, publicado = true))
        assertEquals("Falta 1 cosa por corregir", v4CosasPorCorregir(1, publicado = true))
        assertEquals("Faltan 0 cosas para publicar", v4CosasPorCorregir(-4, publicado = false))
    }

    @Test
    fun elTitularDeLaRevisionDiceLoQueFaltaOElResumenDeSiempre() {
        val faltan = lista(punto("a", "blocker", "x"), punto("b", "blocker", "y"), punto("c", "ok", "z"))
        assertEquals("Faltan 2 cosas para publicar", v4TitularDeRevision(faltan, borrador = true))
        assertEquals("Faltan 2 cosas por corregir", v4TitularDeRevision(faltan, borrador = false))
        assertEquals("Todo listo para publicar", v4TitularDeRevision(lista(punto("a", "ok", "x")), borrador = true))
    }

    @Test
    fun elAnilloYLaBarraSalenDeLosPuntosEnOrden() {
        val l = ListaDePublicacion(false, 9, 7, 0, 2, emptyList())
        assertEquals("7/9", v4TextoDelAnillo(l))
        assertEquals("7 de 9 puntos en orden", v4TextoDelAvance(l))
        assertEquals(7f / 9f, v4ParteCumplida(l), 0.0001f)
        assertEquals(0f, v4ParteCumplida(ListaDePublicacion(true, 0, 0, 0, 0, emptyList())), 0f)
    }

    @Test
    fun losNumerosDeUnTextoSalenEnOrden() {
        assertEquals(listOf("80", "100"), v4NumerosDeTexto("Asignación de canales: 80 % (debe ser 100 %)."))
        assertEquals(listOf("3", "380"), v4NumerosDeTexto("3 secciones · 380 asientos."))
        assertEquals(listOf("350.00"), v4NumerosDeTexto("desde \$350.00."))
        assertTrue(v4NumerosDeTexto("sin cifras").isEmpty())
    }

    @Test
    fun laLineaRojaDeUnaFilaSaleDelMensajeDelServidor() {
        val canales = punto("channels", "blocker", "Asignación de canales: 80 % (debe ser 100 %).")
        assertEquals("Suman 80 %, deben sumar 100 %", v4AvisoDeUnPunto(canales))
        val ventana = punto("sales_window", "blocker", "Falta la ventana de venta (apertura y cierre). Indica cuándo abre y cierra la venta antes de publicar.")
        assertEquals("Falta la ventana de venta", v4AvisoDeUnPunto(ventana))
        assertEquals("Sin recinto", v4AvisoDeUnPunto(punto("venue", "blocker", "  Sin recinto.  ")))
        assertEquals("Mapa de asientos", v4AvisoDeUnPunto(punto("map", "blocker", " ", titulo = "Mapa de asientos")))
        assertNull(v4AvisoDeUnPunto(punto("channels", "ok", "Asignación de canales: 100 %.")))
        assertNull(v4AvisoDeUnPunto(punto("images", "warning", "Sin imagen de portada.")))
    }

    @Test
    fun cadaFilaTomaElAvisoDelPrimerPuntoQueBloqueaYLlevaASuHoja() {
        val l = lista(
            punto("sales_window", "blocker", "Falta la ventana de venta (apertura y cierre)."),
            punto("channels", "blocker", "Canales: 80 % (debe ser 100 %)."),
            punto("venue", "ok", "Recinto: Teatro."),
        )
        assertEquals("Falta la ventana de venta", v4AvisoParaArreglo(ArregloDePublicacion.HORARIOS, l))
        assertEquals("Suman 80 %, deben sumar 100 %", v4AvisoParaArreglo(ArregloDePublicacion.CANALES, l))
        assertNull(v4AvisoParaArreglo(ArregloDePublicacion.DATOS, l))
        assertNull(v4AvisoParaArreglo(ArregloDePublicacion.HORARIOS, null))
    }

    @Test
    fun loQueFaltaParaPublicarSeDiceEnSingularOPlural() {
        assertEquals("Estoy revisando el evento. Espera un momento.", v4FaltaParaPublicar(null))
        assertNull(v4FaltaParaPublicar(lista(punto("a", "ok", "x"))))
        assertEquals("Antes de publicar falta resolver 1 cosa de la lista.", v4FaltaParaPublicar(lista(punto("a", "blocker", "x"))))
        assertEquals("Antes de publicar faltan 2 cosas de la lista.", v4FaltaParaPublicar(lista(punto("a", "blocker", "x"), punto("b", "blocker", "y"))))
    }

    @Test
    fun elBotonDeCadaArregloDiceLoQueHace() {
        val p = punto("x", "blocker", "m")
        assertEquals("Completar los horarios", v4TextoDelArreglo(ArregloDePublicacion.HORARIOS, p))
        assertEquals("Repartir los canales", v4TextoDelArreglo(ArregloDePublicacion.CANALES, p))
        assertEquals("Igualar el cupo al mapa", v4TextoDelArreglo(ArregloDePublicacion.IGUALAR_AFORO, p))
        val conEtiqueta = PuntoDePublicacion("x", "x", "blocker", "m", "", AccionDePublicacion("sync_capacity", "Igualar a 138 butacas"))
        assertEquals("Igualar a 138 butacas", v4TextoDelArreglo(ArregloDePublicacion.IGUALAR_AFORO, conEtiqueta))
        assertEquals("", v4TextoDelArreglo(ArregloDePublicacion.NINGUNO, p))
    }

    @Test
    fun laFechaDelEncabezadoLlevaElAnioSoloSiNoEsElDeEsteAno() {
        assertEquals("vie 12 mar · 20:30", v4FechaDelEncabezado("2027-03-12T20:30", 2027))
        assertEquals("vie 12 mar 2027 · 20:30", v4FechaDelEncabezado("2027-03-12T20:30", 2026))
        assertEquals("", v4FechaDelEncabezado("", 2027))
        assertEquals("", v4FechaDelEncabezado("12 de marzo", 2027))
    }

    @Test
    fun elTextoDeEventoPublicadoCuentaLugaresYSecciones() {
        assertEquals("Ya se puede comprar.", v4TextoDePublicado(0, 0))
        assertEquals("380 lugares en 3 secciones ya se pueden vender.", v4TextoDePublicado(380, 3))
        assertEquals("1 lugar en 1 sección ya se puede vender.", v4TextoDePublicado(1, 1))
        assertEquals("120 lugares ya se pueden vender.", v4TextoDePublicado(120, 0))
    }

    @Test
    fun cadaPendienteDeHoyTieneSuPropioColorYNuncaVaGris() {
        val claves = listOf("sin-emitir", "disputas", "reembolsos", "trabados", "atrasados")
        val colores = claves.map { v4TileDeAtencion(it, false).second }
        assertEquals(colores.size, colores.toSet().size)
        colores.forEach { assertNotEquals(V4Modulos.Pizarra, it) }
        // Una alerta de inventario: coral si es crítica, ámbar si no.
        assertEquals(V4Modulos.Coral, v4TileDeAtencion("agotado-1", true).second)
        assertEquals(V4Modulos.Ambar, v4TileDeAtencion("bajo-1", false).second)
    }

    @Test
    fun lasFilasDeGestionTomanElMismoColorEnTodasLasPantallas() {
        assertEquals(V4Modulos.Orquidea, v4ColorDeFila("Cupones"))
        assertEquals(V4Modulos.Pizarra, v4ColorDeFila("Exportar"))
        assertEquals(v4ColorDeFila("Una fila nueva"), v4ColorDeFila("Una fila nueva"))
    }

    @Test
    fun lasFilasConIconoPropioTomanElModuloYLasDemasSeQuedanConTile() {
        assertEquals("taquilla", v4ClaveDeModuloDeFila("Taquilla"))
        assertEquals("boletos", v4ClaveDeModuloDeFila("Comprador"))
        assertEquals("equipo", v4ClaveDeModuloDeFila("Equipo"))
        assertEquals("recintos", v4ClaveDeModuloDeFila("Recintos y mapas"))
        assertEquals("cupones", v4ClaveDeModuloDeFila("Cupones"))
        assertEquals("liquidaciones", v4ClaveDeModuloDeFila("Estado de cuenta"))
        assertNull(v4ClaveDeModuloDeFila("Cancelar evento"))
        assertNull(v4ClaveDeModuloDeFila("Una fila nueva"))
        assertEquals("puerta", v4ClaveDeModuloDeFila("Acceso en vivo"))
        assertEquals("cortesia", v4ClaveDeModuloDeFila("Apartados y cortesías"))
        assertEquals("reventa", v4ClaveDeModuloDeFila("Reventa"))
        assertEquals("apariencia", v4ClaveDeModuloDeFila("Apariencia"))
        assertEquals("soporte", v4ClaveDeModuloDeFila("Escribir a soporte"))
    }

    @Test
    fun cadaRolDelEquipoTieneSuMatizYElMismoRolSiempreElMismo() {
        val roles = listOf("SUPER_ADMIN", "PROMOTER", "TAQUILLA", "SCANNER", "CUSTOMER")
        val matices = roles.map { v4MatizDeRol(it) }
        assertEquals(matices.size, matices.toSet().size)
        assertEquals(v4MatizDeRol("ADMIN"), v4MatizDeRol("SUPER_ADMIN"))
        assertEquals(v4MatizDeRol("taquilla"), v4MatizDeRol("TAQUILLA"))
        assertEquals(v4MatizDeRol("ROL_NUEVO"), v4MatizDeRol("ROL_NUEVO"))
    }

    @Test
    fun elMargenDeLaBoleteraSoloSeMuestraAparteSiDifiereDeLaComision() {
        assertTrue(!mx.boletera.mobile.ui.admin.hayMargenAparte(6210.0, 6210.0))
        assertTrue(!mx.boletera.mobile.ui.admin.hayMargenAparte(6210.0, 6210.004))
        assertTrue(mx.boletera.mobile.ui.admin.hayMargenAparte(6210.0, 6900.0))
        assertTrue(mx.boletera.mobile.ui.admin.hayMargenAparte(0.0, 150.0))
    }

    @Test
    fun laFechaYElRecintoSoloSePartenEnLosPuntosMediosNuncaDentroDeUnTramo() {
        val nbsp = '\u00A0'
        assertEquals("dom${nbsp}10${nbsp}ene${nbsp}· 20:00${nbsp}· en${nbsp}20${nbsp}días", v4SinPartirTramos("dom 10 ene · 20:00 · en 20 días"))
        assertEquals("Foro${nbsp}Central${nbsp}· Ciudad${nbsp}de${nbsp}México", v4SinPartirTramos("Foro Central · Ciudad de México"))
        assertEquals("", v4SinPartirTramos(""))
        // Lo que cuenta es que el texto no cambie salvo por los espacios duros.
        assertEquals("Hoy 21 dic", v4SinPartirTramos("Hoy 21 dic").replace(nbsp, ' '))
    }

    @Test
    fun `con cientos de pasados, Todos ensena los mas recientes y el filtro o la busqueda los ensena completos`() {
        val pasados = (1..529).toList()
        assertEquals((1..V4_PASADOS_EN_TODOS).toList(), v4PasadosALaVista(pasados, V4VistaDeEventos.TODOS, ""))
        assertEquals(529, v4PasadosALaVista(pasados, V4VistaDeEventos.PASADOS, "").size)
        assertEquals(529, v4PasadosALaVista(pasados, V4VistaDeEventos.TODOS, "gira").size)
    }
}
