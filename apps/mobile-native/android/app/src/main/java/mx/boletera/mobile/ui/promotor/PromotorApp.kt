package mx.boletera.mobile.ui.promotor

import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Brush
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.rememberScrollState
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.UnfoldMore
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminOperacionApi
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FacturacionApi
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.data.PromotorApi
import mx.boletera.mobile.data.PromotorSalaApi
import mx.boletera.mobile.data.RotulosPerfilPromotor
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.nombreDeRol
import mx.boletera.mobile.data.perfilesDisponibles
import mx.boletera.mobile.data.separarProximos
import mx.boletera.mobile.ui.CifraPerfil
import mx.boletera.mobile.ui.GrupoPerfil
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.TemaDePerfil
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.AvisoDeActualizacion
import mx.boletera.mobile.ui.admin.BarraEquipo
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EstadoError
import mx.boletera.mobile.ui.admin.GestionDeEvento
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.admin.ANCHO_MAXIMO_CONTENIDO_DP
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.usaRielEquipo
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TopBarBT
import mx.boletera.mobile.ui.comun.escribirCorreo
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraInferior
import mx.boletera.mobile.ui.v4.V4DesvanecidoAbajo
import mx.boletera.mobile.ui.v4.V4RielFlotante
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EquipoTema
import mx.boletera.mobile.ui.v4.V4FacturacionPantalla
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Pestana
import mx.boletera.mobile.ui.v4.V4Tarjeta
import androidx.compose.ui.text.style.TextOverflow

private const val REFRESCO_MS = 30_000L

/** Cada cuánto se vuelve a leer la lista de eventos del promotor. */
private const val REFRESCO_EVENTOS_MS = 60_000L

/** A quién le escribe un promotor sin acceso o con dudas. */
internal const val CORREO_DE_SOPORTE = "soporte@boletera.com"

/**
 * El color de los datos del perfil (barras, anillos, fichas): el champaña de la marca, como en el iPhone; más hondo en Marfil para que
 * también se lea en cifras. Conserva el nombre de antes («VerdePromotor») para no tocar cada pantalla; ya no es verde.
 */
internal val VerdePromotor: Color
    @Composable get() = if (LocalV4.current.oscuro) V4Oro.C300 else V4Oro.C600

/** El champaña que se lee sobre la tarjeta oscura (anillo y cifras): el de la marca, en lugar del verde menta de antes. */
internal val MentaPromotor: Color = V4Oro.C300

private const val PESTANA_VENTAS = 0
private const val PESTANA_ENTRADAS = 1
private const val PESTANA_PERFIL = 2

/**
 * Interfaz del promotor: Ventas · Entradas · Perfil. Solo ve los eventos que el equipo le dio
 * y nunca el cargo por servicio ni la comisión (el API no se los manda). Sin eventos hay una sola
 * pantalla de inicio (y Perfil), no dos pestañas que dicen lo mismo.
 * Es pantalla completa y maneja sus propios márgenes del sistema: no la metas dentro de otro
 * Scaffold con padding.
 */
@Composable
fun PromotorApp(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    TemaDePerfil(Perfil.PROMOTOR) {
        // Diseño v4: Marfil por omisión (o Noche si la persona lo eligió en Perfil › Apariencia) y la `Piel` de siempre con esos colores.
        V4EquipoTema { PromotorRaiz(api, session, onCambiarPerfil, onSalir) }
    }
}

@Composable
private fun PromotorRaiz(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    val piel = LocalPiel.current
    val promotor = remember(api) { PromotorApi(api) }
    // Estado de cuenta y exportar: las rutas de «promoter» de la ola 3 (el resto de la gestión es del Admin y el servidor se la niega).
    val operaciones = remember(api) { AdminOperacionApi(api) }
    val configuracion = LocalConfiguration.current
    // Tableta y teléfono acostado: riel a la izquierda (como el Admin) y contenido con tope de ancho, centrado (G1, G2).
    val conRiel = usaRielEquipo(configuracion.screenWidthDp, configuracion.screenHeightDp)
    val alSinSesion = {
        // 401: se anota quién era para que Entrar diga «Tu sesión venció» y no «Cerraste sesión».
        session.marcarSesionVencida()
        session.logout()
        onSalir()
    }
    var pestana by rememberSaveable { mutableIntStateOf(PESTANA_VENTAS) }
    var elegido by rememberSaveable { mutableStateOf<String?>(null) }
    // «Sala» y «Accesos» (client-hub): dos hojas desde Perfil, para escribirle a Black Ticket y cortar un acceso perdido.
    val salaApi = remember(api) { PromotorSalaApi(api) }
    var verSala by rememberSaveable { mutableStateOf(false) }
    var verAccesos by rememberSaveable { mutableStateOf(false) }
    val facturacion = remember(api) { FacturacionApi(api) }
    var verFacturacion by rememberSaveable { mutableStateOf(false) }
    // Teléfono acostado: el evento que se ve y cómo cambiarlo, cuando su tarjeta ya salió de la vista (va en la fila del título).
    var eventoEnCabecera by remember { mutableStateOf<EventoEnCabecera?>(null) }
    val acostado = configuracion.screenHeightDp < 480
    val snackbar = remember { SnackbarHostState() }
    // Se vuelve a preguntar cada minuto: si el equipo le da acceso o cambia un evento, se entera solo.
    val eventos = rememberCarga("eventos", REFRESCO_EVENTOS_MS, alSinSesion) { promotor.eventos() }
    val estadoEventos = eventos.estado
    val lista = (estadoEventos as? EstadoCarga.Listo)?.dato.orEmpty()

    // Las tres pestañas siempre (PR-A4-10): en error o sin señal la barra pasaba de 3 a 2 y «Entradas» desaparecía. Sin eventos,
    // Ventas y Entradas muestran la misma pantalla de inicio con su salida («Actualizar» y «Escribir a Black Ticket»).
    val visibles = listOf(PESTANA_VENTAS, PESTANA_ENTRADAS, PESTANA_PERFIL)
    val pestanaActual = if (pestana in visibles) pestana else PESTANA_VENTAS
    // La barra flotante del diseño v4 (la misma del comprador): Ventas · Entradas · Perfil.
    val pestanasV4 = listOf(
        V4Pestana(PESTANA_VENTAS.toString(), "Ventas", V4GlEquipo.ChartLineUpRegular, V4GlEquipo.ChartLineUpFill),
        V4Pestana(PESTANA_ENTRADAS.toString(), "Entradas", V4GlEquipo.DoorRegular, V4GlEquipo.DoorBold),
        V4Pestana(PESTANA_PERFIL.toString(), "Perfil", V4Gl.UserCircle, V4Gl.UserCircleFill),
    )

    val primerNombre = session.userName()?.trim()?.substringBefore(' ')?.takeIf { it.isNotBlank() }
    val saludo = if (primerNombre != null) "Hola, $primerNombre" else null

    // Pantalla completa, como en el Admin: tapa también la barra de abajo.
    if (verFacturacion) {
        V4FacturacionPantalla(facturacion, session.organizationId(), alSinSesion, onCerrar = { verFacturacion = false })
        return
    }

    Scaffold(
        containerColor = piel.fondo,
        snackbarHost = {
            SnackbarHost(snackbar) { datos ->
                Snackbar(
                    datos,
                    containerColor = piel.destacado,
                    contentColor = piel.sobreDestacado,
                    actionColor = MentaPromotor,
                )
            }
        },
        bottomBar = {
            if (!conRiel) {
                V4BarraInferior(
                    pestanas = pestanasV4,
                    actual = pestanaActual.toString(),
                    onIr = { ruta -> ruta.toIntOrNull()?.takeIf { it in visibles }?.let { pestana = it } },
                )
            }
        },
    ) { pad ->
        Row(Modifier.padding(pad).consumeWindowInsets(pad).fillMaxSize()) {
        if (conRiel) {
            // El mismo riel flotante de Taquilla y Puerta.
            V4RielFlotante(
                pestanas = pestanasV4,
                actual = pestanaActual.toString(),
                onIr = { ruta -> ruta.toIntOrNull()?.takeIf { it in visibles }?.let { pestana = it } },
            )
        }
        Box(Modifier.weight(1f).fillMaxHeight()) {
            if (pestanaActual == PESTANA_PERFIL) {
                // La misma columna centrada de 720 dp que Ventas y Entradas: el título «Perfil» ya no salta de lugar (PR-A4-09).
                ColumnaCentrada(Modifier.background(piel.fondo), maximo = ANCHO_MAXIMO_CONTENIDO_DP.dp) {
                PerfilEquipoScreen(
                    nombre = session.userName(),
                    correo = session.userEmail(),
                    rol = nombreDeRol(session.userRole()),
                    organizacion = session.organizationName(),
                    perfilActual = Perfil.PROMOTOR,
                    disponibles = perfilesDisponibles(session.userRole()),
                    onCambiar = onCambiarPerfil,
                    onSalir = onSalir,
                    gruposExtra = listOf(
                        GrupoPerfil(
                            "Con Black Ticket",
                            listOf(
                                DatosFila("Sala", Ph.ChatCircle, "Escribe al equipo y sigue tus conversaciones", onClick = { verSala = true }),
                                DatosFila("Accesos", Ph.Key, "Sucursales y contraseñas de tu organización", onClick = { verAccesos = true }),
                                DatosFila("Facturación", Ph.Receipt, "Datos fiscales y facturas de tus boletos", onClick = { verFacturacion = true }),
                            ),
                        ),
                    ),
                    cifras = listOf(
                        CifraPerfil(if (estadoEventos is EstadoCarga.Listo) FormatoEquipo.entero(lista.size) else "–", "Eventos"),
                        CifraPerfil(if (estadoEventos is EstadoCarga.Listo) FormatoEquipo.entero(lista.sumOf { it.vendidos }) else "–", RotulosPerfilPromotor.boletos(lista.size)),
                        CifraPerfil(
                            if (estadoEventos is EstadoCarga.Listo && lista.isNotEmpty()) {
                                FormatoEquipo.pctSuave(lista.sumOf { it.vendidos }, lista.sumOf { it.capacidad })
                            } else "–",
                            RotulosPerfilPromotor.aforo(lista.size),
                        ),
                    ),
                    // Sin señal las cifras no quedan mudas en «–»: se dice por qué y, si hubo un dato antes, de cuándo es (A6-PROMOTOR-04).
                    avisoDeCifras = when (estadoEventos) {
                        is EstadoCarga.Fallo -> ({
                            AvisoAmbar(
                                if (estadoEventos.error is ErrorEquipo.SinSenal) "Sin señal: todavía no hay cifras. Aparecen solas al volver."
                                else "No pudimos cargar tus cifras. Se intentan de nuevo solas.",
                            )
                        })
                        is EstadoCarga.Listo -> estadoEventos.aviso?.let { aviso -> { AvisoDeActualizacion(aviso, estadoEventos.actualizadoMs) } }
                        else -> null
                    },
                )
                }
                if (verSala) HojaSala(salaApi, lista, alSinSesion) { verSala = false }
                if (verAccesos) HojaAccesos(salaApi, alSinSesion) { verAccesos = false }
            } else {
                // El contenido no pasa de 720 dp y va centrado: en tableta ya no son botones y tarjetas de 1,450 px.
                ColumnaCentrada(Modifier.background(piel.fondo), maximo = ANCHO_MAXIMO_CONTENIDO_DP.dp) {
                Column(Modifier.fillMaxSize()) {
                    // Con eventos a la vista el saludo viaja dentro de lo que se desplaza: la banda fija es solo el título y deja de
                    // comerse una línea permanente de alto (A6-PROMOTOR-02). En los estados de una sola pantalla se queda en la banda.
                    // Diseño v4: en Ventas el título es el saludo («Hola, Rodrigo») y debajo el rol y la organización; en Entradas, su nombre.
                    CabeceraDelPromotor(
                        titulo = if (pestanaActual == PESTANA_ENTRADAS) "Entradas" else (saludo ?: "Ventas"),
                        subtitulo = listOfNotNull("Promotor", session.organizationName()?.trim()?.takeIf { it.isNotBlank() }).joinToString(" · "),
                        compacta = acostado,
                        evento = eventoEnCabecera,
                    )
                    when (val e = estadoEventos) {
                        EstadoCarga.Cargando -> Column(
                            Modifier.fillMaxSize().padding(horizontal = Esp.Margen, vertical = Esp.S),
                            verticalArrangement = Arrangement.spacedBy(Esp.M),
                        ) {
                            Esqueleto(Modifier.fillMaxWidth().height(72.dp), RoundedCornerShape(Radio.Tarjeta))
                            Esqueleto(Modifier.fillMaxWidth().height(192.dp), RoundedCornerShape(Radio.Tarjeta), oscuro = true)
                            Esqueleto(Modifier.fillMaxWidth().height(144.dp), RoundedCornerShape(Radio.Tarjeta))
                        }
                        is EstadoCarga.Fallo -> SinEventos(
                            eventos = eventos,
                            error = e.error.mensaje,
                            nombre = session.userName(),
                            correo = session.userEmail(),
                        )
                        is EstadoCarga.Listo -> {
                            if (e.dato.isEmpty()) {
                                SinEventos(eventos, error = null, nombre = session.userName(), correo = session.userEmail())
                            } else {
                                ConEvento(
                                    lista = e.dato,
                                    elegido = elegido,
                                    alElegir = { elegido = it },
                                    pestana = pestanaActual,
                                    promotor = promotor,
                                    snackbar = snackbar,
                                    alSinSesion = alSinSesion,
                                    saludo = null,
                                    eventoArriba = if (acostado) ({ eventoEnCabecera = it }) else null,
                                    gestion = GestionDeEvento(operaciones, session.userRole(), session.organizationId(), alSinSesion, completo = false),
                                )
                            }
                        }
                    }
                }
                }
            }
        }
        }
    }
}

/**
 * Sin eventos todavía: una sola pantalla con salida. Se jala para actualizar, hay un botón «Actualizar»
 * y otro para escribirle a Black Ticket con el mensaje ya redactado.
 */
@Composable
private fun SinEventos(eventos: Carga<List<EventoLista>>, error: String?, nombre: String?, correo: String?) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val scope = rememberCoroutineScope()
    val apaisado = LocalConfiguration.current.let { it.screenWidthDp > it.screenHeightDp }
    PullTodo(
        refrescando = eventos.refrescando,
        alJalar = { scope.launch { eventos.cargar(conIndicador = true) } },
        modifier = Modifier.fillMaxSize(),
    ) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val alto = maxHeight
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = alto)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Esp.L, vertical = Esp.L),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                val mensaje: @Composable (TextAlign) -> Unit = { alineacion ->
                    Cifra(
                        if (error == null) "Aún no tienes eventos" else "No pudimos cargar tus eventos",
                        28.sp,
                        piel.tinta,
                        maxLineas = 2,
                        peso = FontWeight.SemiBold,
                    )
                    Spacer(Modifier.height(Esp.S))
                    Texto(
                        error ?: "Cuando el equipo de Black Ticket te dé acceso a uno, aquí verás sus ventas y sus entradas.",
                        color = piel.tintaSuave,
                        alineacion = alineacion,
                    )
                    Spacer(Modifier.height(Esp.L))
                    BotonBT("Actualizar", { scope.launch { eventos.cargar(conIndicador = true) } }, cargando = eventos.refrescando)
                    Spacer(Modifier.height(Esp.S))
                    BotonBT(
                        "Escribir a Black Ticket",
                        {
                            val quien = listOfNotNull(nombre?.takeIf { it.isNotBlank() }, correo?.takeIf { it.isNotBlank() }).joinToString(" · ")
                            escribirCorreo(
                                contexto,
                                CORREO_DE_SOPORTE,
                                "Acceso de promotor a mis eventos",
                                "Hola, entré a la app de promotor y todavía no veo ningún evento." +
                                    (if (quien.isNotBlank()) "\nMi cuenta: $quien" else "") +
                                    "\n¿Me pueden dar acceso?",
                            )
                        },
                        estilo = EstiloBoton.Secundario,
                    )
                }
                if (apaisado) {
                    // Teléfono acostado: la ilustración al lado y los botones junto al texto, sin quedar bajo ninguna barra (G2).
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.L)) {
                        IlustracionBoleto(Modifier.size(width = 168.dp, height = 116.dp))
                        Column(Modifier.weight(1f)) { mensaje(TextAlign.Start) }
                    }
                } else {
                    IlustracionBoleto(Modifier.size(width = 208.dp, height = 144.dp))
                    Spacer(Modifier.height(Esp.L))
                    mensaje(TextAlign.Center)
                }
                // Aire bajo el último botón: con letra 2.0 «Escribir a Black Ticket» ya no queda pegado a la barra de abajo (A6-PROMOTOR-09).
                Spacer(Modifier.height(Esp.L))
            }
        }
    }
}

/** Un boleto con muescas en verde: ilustración del estado vacío (dibujada, sin imágenes). */
@Composable
private fun IlustracionBoleto(modifier: Modifier = Modifier) {
    val verde = LocalV4.current.ink
    Canvas(modifier.clearAndSetSemantics { }) {
        val ancho = size.width
        val alto = size.height
        // Halo suave detrás.
        drawCircle(verde.copy(alpha = 0.10f), radius = alto * 0.62f, center = Offset(ancho / 2f, alto / 2f))
        val cuerpo = Rect(ancho * 0.06f, alto * 0.14f, ancho * 0.94f, alto * 0.86f)
        val radioEsquina = alto * 0.12f
        val radioMuesca = alto * 0.11f
        val base = Path().apply { addRoundRect(RoundRect(cuerpo, CornerRadius(radioEsquina))) }
        val muescaIzq = Path().apply { addOval(androidx.compose.ui.geometry.Rect(Offset(cuerpo.left, cuerpo.center.y), radioMuesca)) }
        val muescaDer = Path().apply { addOval(androidx.compose.ui.geometry.Rect(Offset(cuerpo.right, cuerpo.center.y), radioMuesca)) }
        val boleto = Path.combine(PathOperation.Difference, Path.combine(PathOperation.Difference, base, muescaIzq), muescaDer)
        drawPath(boleto, verde)
        // Línea de corte punteada.
        val xCorte = cuerpo.left + cuerpo.width * 0.70f
        drawLine(
            color = MentaPromotor,
            start = Offset(xCorte, cuerpo.top + alto * 0.08f),
            end = Offset(xCorte, cuerpo.bottom - alto * 0.08f),
            strokeWidth = 2.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx())),
        )
        // Renglones del boleto.
        val izq = cuerpo.left + cuerpo.width * 0.10f
        val barra = { y: Float, largo: Float, a: Float ->
            drawRoundRect(
                color = Color.White.copy(alpha = a),
                topLeft = Offset(izq, y),
                size = Size(cuerpo.width * largo, alto * 0.07f),
                cornerRadius = CornerRadius(alto * 0.035f),
            )
        }
        barra(cuerpo.top + cuerpo.height * 0.24f, 0.40f, 0.95f)
        barra(cuerpo.top + cuerpo.height * 0.44f, 0.30f, 0.55f)
        barra(cuerpo.top + cuerpo.height * 0.64f, 0.36f, 0.55f)
        // Estrella-contraseña del talón.
        drawCircle(MentaPromotor, radius = alto * 0.11f, center = Offset(cuerpo.right - cuerpo.width * 0.15f, cuerpo.center.y), style = Stroke(width = 3.dp.toPx()))
    }
}

/** El evento que se ve: el que eligió la persona, o el próximo más cercano. */
private fun eventoActual(lista: List<EventoLista>, elegido: String?): EventoLista {
    lista.firstOrNull { it.id == elegido }?.let { return it }
    val (proximos, _) = separarProximos(lista, System.currentTimeMillis())
    return proximos.firstOrNull() ?: lista.first()
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ConEvento(
    lista: List<EventoLista>,
    elegido: String?,
    alElegir: (String) -> Unit,
    pestana: Int,
    promotor: PromotorApi,
    snackbar: SnackbarHostState,
    alSinSesion: () -> Unit,
    saludo: String? = null,
    /** Acostado: el evento va en la fila del título (se avisa aquí) en vez de en su propia barra. */
    eventoArriba: ((EventoEnCabecera?) -> Unit)? = null,
    gestion: GestionDeEvento? = null,
) {
    val piel = LocalPiel.current
    val actual = eventoActual(lista, elegido)
    var hoja by remember { mutableStateOf(false) }
    val resumen = rememberCarga(actual.id, REFRESCO_MS, alSinSesion) { promotor.resumen(actual.id) }
    // Ventas por tipo de comprador: otra llamada (otra tabla en el API) que solo se pide con la pestaña Ventas a la vista.
    val tipos = rememberCarga("tipos-${actual.id}", REFRESCO_MS, alSinSesion, activa = pestana == PESTANA_VENTAS) {
        promotor.tiposDeComprador(actual.id)
    }
    // Ventas cruzadas por zona (canal, tipo, día): otra llamada al API, también solo con Ventas a la vista.
    val matriz = rememberCarga("matriz-${actual.id}", REFRESCO_MS, alSinSesion, activa = pestana == PESTANA_VENTAS) {
        promotor.matrizDeVentas(actual.id)
    }

    // Fija solo una barra de 48 dp con el nombre del evento y el cambio; la tarjeta completa va dentro de lo que se
    // desplaza. Antes el selector se comía entre el 29 y el 46 % de la pantalla (capataz r3, P3-G1).
    // El nombre del evento se dice UNA vez (PR-A4-01): la tarjeta va al inicio de lo que se desplaza y la barra fija de 48 dp
    // solo aparece cuando la tarjeta ya salió de la vista; antes las dos estaban siempre, con el mismo nombre.
    val scrollVentas = rememberScrollState()
    val scrollEntradas = rememberScrollState()
    val scroll = if (pestana == PESTANA_VENTAS) scrollVentas else scrollEntradas
    var altoTarjeta by remember { mutableStateOf(0) }
    val tarjetaDelEvento: @Composable () -> Unit = {
        Column(Modifier.onSizeChanged { altoTarjeta = it.height }) {
            if (saludo != null) Texto(saludo, color = piel.tintaSuave, tam = 14.sp, maxLineas = 1, modifier = Modifier.padding(bottom = Esp.S))
            SelectorEvento(actual, indice = lista.indexOf(actual) + 1, total = lista.size, margen = false) { hoja = true }
        }
    }
    val conBarra = barraDeEventoVisible(scroll.value, altoTarjeta)
    val avisar by rememberUpdatedState(eventoArriba)
    LaunchedEffect(conBarra, actual.id, lista.size) {
        avisar?.invoke(if (conBarra) EventoEnCabecera(actual.titulo, if (lista.size > 1) ({ hoja = true }) else null) else null)
    }
    DisposableEffect(Unit) { onDispose { avisar?.invoke(null) } }
    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        AnimatedVisibility(visible = conBarra && eventoArriba == null) {
            BarraDeEvento(actual, puedeCambiar = lista.size > 1) { hoja = true }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (pestana == PESTANA_VENTAS) {
                VentasPantalla(resumen, tipos, matriz, promotor, snackbar, encabezado = tarjetaDelEvento, scroll = scrollVentas, gestion = gestion)
            } else {
                EntradasPantalla(resumen, encabezado = tarjetaDelEvento, scroll = scrollEntradas)
            }
            // Lo que sube se desvanece bajo la banda fija, sin filete ni corte en seco.
            Box(
                Modifier.fillMaxWidth().height(24.dp)
                    .graphicsLayer { alpha = (scroll.value / 24.dp.toPx()).coerceIn(0f, 1f) }
                    .background(Brush.verticalGradient(listOf(piel.fondo, piel.fondo.copy(alpha = 0f)))),
            )
            V4DesvanecidoAbajo(piel.fondo)
        }
    }

    if (hoja) {
        val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        val alcance = rememberCoroutineScope()
        ModalBottomSheet(
            onDismissRequest = { hoja = false },
            sheetState = estado,
            containerColor = piel.superficie,
            contentColor = piel.tinta,
            shape = RoundedCornerShape(topStart = Radio.Hoja, topEnd = Radio.Hoja),
        ) {
            Cifra("Elige un evento", 24.sp, piel.tinta, Modifier.padding(horizontal = Esp.Margen, vertical = Esp.S), FontWeight.SemiBold)
            LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false), contentPadding = PaddingValues(bottom = Esp.L)) {
                items(lista, key = { it.id }) { e ->
                    val activo = e.id == actual.id
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickable(role = Role.Button) {
                                alcance.launch { estado.hide() }.invokeOnCompletion {
                                    alElegir(e.id)
                                    hoja = false
                                }
                            }
                            .heightIn(min = 72.dp)
                            .padding(horizontal = Esp.Margen, vertical = Esp.S),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        PosterDeEvento(e.imagen, e.titulo, e.empieza, ancho = 48.dp, color = VerdePromotor, conFecha = false, zona = e.zona)
                        Spacer(Modifier.width(Esp.M))
                        Column(Modifier.weight(1f)) {
                            Texto(e.titulo, peso = FontWeight.SemiBold, maxLineas = 2)
                            Texto(
                                listOf(FormatoEquipo.fechaEvento24ConZona(e.empieza, e.zona), "${FormatoEquipo.pctTexto(e.porcentaje).replace(' ', '\u00A0')}\u00A0vendido")
                                    .filter { it.isNotBlank() }.joinToString(" · "),
                                color = piel.tintaSuave,
                                tam = 14.sp,
                                // Con letra 2.0 la fecha y el «% vendido» pasan a un segundo renglón en vez de cortarse (PR-A4-14).
                                maxLineas = 2,
                                tabular = true,
                            )
                        }
                        if (activo) {
                            Icon(Icons.Outlined.Check, contentDescription = "Evento abierto", tint = VerdePromotor)
                        }
                    }
                }
            }
        }
    }
}

/** El evento a la vista, dicho en la fila del título con el teléfono acostado; `alCambiar` null = es el único. */
private class EventoEnCabecera(val titulo: String, val alCambiar: (() -> Unit)?)

/** ¿Ya salió la tarjeta del evento de la vista? Entonces (y solo entonces) aparece la barra fija con su nombre. */
internal fun barraDeEventoVisible(desplazadoPx: Int, altoTarjetaPx: Int): Boolean =
    altoTarjetaPx > 0 && desplazadoPx >= altoTarjetaPx - 8

/** La barra fija de 48 dp: el nombre del evento en un renglón y el ícono de cambio. */
@Composable
private fun BarraDeEvento(evento: EventoLista, puedeCambiar: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.fondo)
            .then(if (puedeCambiar) Modifier.clickable(role = Role.Button, onClickLabel = "Cambiar de evento", onClick = onClick) else Modifier)
            .heightIn(min = 48.dp)
            .padding(horizontal = Esp.Margen),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Texto(evento.titulo, peso = FontWeight.SemiBold, maxLineas = 1, modifier = Modifier.weight(1f))
        if (puedeCambiar) {
            Spacer(Modifier.width(Esp.S))
            Icon(Icons.Outlined.UnfoldMore, contentDescription = "Cambiar de evento", tint = VerdePromotor)
        }
    }
}

/**
 * El evento que estás viendo (diseño v4): una cápsula con su arte, el nombre, la fecha y la flecha de cambio. Toda la tarjeta se toca
 * para cambiar de evento (con un solo evento no hay a dónde cambiar y no se toca).
 */
@Composable
private fun SelectorEvento(evento: EventoLista, indice: Int, total: Int, margen: Boolean = true, onClick: () -> Unit) {
    val c = LocalV4.current
    val puedeCambiar = total > 1
    val ahora = System.currentTimeMillis()
    val cuando = listOf(FormatoEquipo.fechaEvento24ConZona(evento.empieza, evento.zona), FormatoEquipo.cuandoEmpieza(evento.empieza, ahora, evento.zona))
        .filter { it.isNotBlank() }.joinToString(" · ")
    V4Tarjeta(
        Modifier.then(if (margen) Modifier.padding(horizontal = Esp.Margen, vertical = Esp.S) else Modifier).fillMaxWidth(),
        radio = V4Dim.RXl,
        onClick = if (puedeCambiar) onClick else null,
        etiquetaDeToque = if (puedeCambiar) "Cambiar de evento" else null,
        relleno = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
    ) {
        Row(Modifier.heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
            PosterDeEvento(evento.imagen, evento.titulo, evento.empieza, ancho = 54.dp, color = VerdePromotor, conFecha = false, zona = evento.zona)
            Spacer(Modifier.width(Esp.M))
            Column(Modifier.weight(1f)) {
                Text(evento.titulo, color = c.tx, style = V4Letra.Strong.copy(fontSize = 17.sp, lineHeight = 23.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (cuando.isNotBlank()) Text(cuando, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (puedeCambiar) {
                    Text("$indice de $total eventos", color = c.goldText, style = V4Letra.LabelStrong.copy(fontFeatureSettings = "tnum"), maxLines = 1)
                }
            }
            if (puedeCambiar) {
                Spacer(Modifier.width(Esp.S))
                V4Icono(V4Gl.CaretDown, c.tx2, tam = 22.dp)
            }
        }
    }
}

/** Título grande en Archivo y su subtítulo («Promotor · Escenario Puebla»), sobre el fondo de la pantalla; no se desplaza. */
@Composable
private fun CabeceraDelPromotor(titulo: String, subtitulo: String, compacta: Boolean = false, evento: EventoEnCabecera? = null) {
    val c = LocalV4.current
    // Acostado una sola fila: el título y, a su derecha, quién eres o el evento que estás viendo. Alto fijo: nada brinca al desplazar.
    if (compacta) {
        Row(
            Modifier.fillMaxWidth().background(c.bg).heightIn(min = 48.dp).padding(horizontal = Esp.Margen),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(titulo, color = c.tx, style = V4Letra.Section, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Spacer(Modifier.width(Esp.M))
            if (evento == null) {
                Text(subtitulo, color = c.tx2, style = V4Letra.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            } else {
                Row(
                    Modifier.weight(1f)
                        .then(evento.alCambiar?.let { Modifier.clickable(role = Role.Button, onClickLabel = "Cambiar de evento", onClick = it) } ?: Modifier)
                        .heightIn(min = 48.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(evento.titulo, color = c.tx2, style = V4Letra.Strong, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (evento.alCambiar != null) {
                        Spacer(Modifier.width(Esp.S))
                        Icon(Icons.Outlined.UnfoldMore, contentDescription = "Cambiar de evento", tint = VerdePromotor)
                    }
                }
            }
        }
        return
    }
    Column(Modifier.fillMaxWidth().background(c.bg).padding(horizontal = Esp.Margen).padding(top = 12.dp, bottom = 6.dp)) {
        mx.boletera.mobile.ui.comun.ConLetraAcotada {
            Text(titulo, color = c.tx, style = V4Letra.Title, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (subtitulo.isNotBlank()) {
            Text(subtitulo, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
