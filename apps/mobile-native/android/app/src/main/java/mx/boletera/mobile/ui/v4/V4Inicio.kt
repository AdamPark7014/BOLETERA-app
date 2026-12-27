package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.detalleDeError
import mx.boletera.mobile.ui.comprador.EventoCard
import mx.boletera.mobile.ui.comprador.FiltroInicio
import mx.boletera.mobile.ui.comprador.ciudadesPresentes
import mx.boletera.mobile.ui.comprador.diaLargo
import mx.boletera.mobile.ui.comprador.diasParaEvento
import mx.boletera.mobile.ui.comprador.elegirDestacados
import mx.boletera.mobile.ui.comprador.filtrar
import mx.boletera.mobile.ui.comprador.lugarDeTarjeta
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.mismaCiudad
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.saludo
import mx.boletera.mobile.ui.comprador.textoCantidadBoletos
import mx.boletera.mobile.ui.comun.PlacaMarca

/*
 * Inicio del comprador, diseño v4 (maqueta 01, aprobada por Adam el 21-12-2026): logo, ciudad y lupa; «Hola, Ana»; la tarjeta de
 * «Tu próximo evento» con el anillo de días y «Ver boleto» (sin boleto, el evento destacado con «Ver boletos»); la rejilla de
 * categorías (filtra); «Esta semana» con «Ver todo» y el resto de la cartelera.
 *
 * Misma lógica que el Inicio anterior: ciudad, filtros (categoría, esta semana, guardados), guardar con el corazón, atajo al boleto
 * del día (el «Ver boleto» abre su QR), estados de carga, vacío, error y sin señal. Las reglas de negocio no se tocan.
 */

private const val SEMANA = "semana"
private const val GUARDADOS = "guardados"
private const val PASO_DE_LISTA = 20

/** Cuántos eventos pasan por la portada. */
private const val MAXIMO_PORTADA = 5

@Composable
fun V4InicioScreen(
    nombre: String?,
    eventos: List<EventoCard>,
    cargando: Boolean,
    error: String?,
    sinSenal: Boolean,
    ciudad: String?,
    ahora: Long,
    onCiudad: (String?) -> Unit,
    onBuscar: () -> Unit,
    onAbrirEvento: (EventoCard) -> Unit,
    onReintentar: () -> Unit,
    /** El evento más próximo del que hay boletos vigentes: «Tu próximo evento». */
    proximo: V4ProximoEvento?,
    onAbrirBoleto: (String) -> Unit,
    tieneBoletos: Boolean,
    onVerBoletos: () -> Unit,
    guardados: Set<String>,
    onGuardar: (EventoCard) -> Unit,
    /** Todos los eventos con boleto vigente (el principal y el «más tarde hoy» salen de aquí). Vacío = solo `proximo`. */
    proximos: List<V4ProximoEvento> = emptyList(),
    /** «Abrir QR»: el QR del primer boleto de ese evento. Sin esto, abre `onAbrirBoleto(ticketId)`. */
    onAbrirQr: ((V4ProximoEvento) -> Unit)? = null,
    /** Mis boletos, Cómo llegar, Agregar al calendario o Transferir, del evento principal. */
    onAcceso: (V4Acceso, V4ProximoEvento) -> Unit = { _, _ -> },
    /** «Para ti»: lo que se recomienda con su motivo; vacío = la sección no sale. */
    paraTi: List<V4ParaTi> = emptyList(),
    onMisGustos: () -> Unit = {},
    onMasComo: (String) -> Unit = {},
    onMenosComo: (String) -> Unit = {},
) {
    // null = sin filtro; «semana»; «guardados»; o el id de un módulo de categoría (musica, deportes…).
    var seleccion by rememberSaveable { mutableStateOf<String?>(null) }
    var limite by rememberSaveable { mutableStateOf(PASO_DE_LISTA) }
    var verCiudades by remember { mutableStateOf(false) }

    val enCiudad = remember(eventos, ciudad) { filtrar(eventos, FiltroInicio(ciudad = ciudad), ahora) }
    val modulos = remember(enCiudad) { V4InicioLogica.modulosPresentes(enCiudad) }
    val delGuardado = remember(enCiudad, guardados) { enCiudad.filter { it.id in guardados } }
    // Si la ciudad cambia y la categoría elegida ya no existe ahí, se suelta el filtro.
    val activa = seleccion?.takeIf { s -> s == SEMANA || (s == GUARDADOS && delGuardado.isNotEmpty()) || s in modulos }
    val secciones = remember(enCiudad, ahora) { V4InicioLogica.secciones(enCiudad, ahora) }
    val principal = remember(enCiudad) { elegirDestacados(enCiudad, 1).firstOrNull() }
    val filtrados: List<EventoCard>? = remember(activa, enCiudad, delGuardado, ahora) {
        when (activa) {
            null -> null
            SEMANA -> filtrar(enCiudad, FiltroInicio(estaSemana = true), ahora)
            GUARDADOS -> delGuardado
            else -> V4InicioLogica.delModulo(enCiudad, activa.orEmpty())
        }
    }

    // Con boleto: la hora corre sola (una vez por minuto, solo con la pantalla a la vista) y el principal es el evento más cercano; con
    // dos el mismo día, tocar el compacto los intercambia.
    // La zona del recinto sale de la cartelera si bajó; sin ella, Ciudad de México.
    val lista = remember(proximos, proximo, eventos) {
        proximos.ifEmpty { listOfNotNull(proximo) }.map { p ->
            val zona = eventos.firstOrNull { it.id == p.eventoId }?.zonaHoraria
            if (zona != null && zona != p.zonaHoraria) p.copy(zonaHoraria = zona) else p
        }
    }
    val ahoraViva by rememberAhoraViva(activo = lista.isNotEmpty())
    var elegidoId by rememberSaveable { mutableStateOf<String?>(null) }
    val principalBoleto = remember(lista, elegidoId, ahoraViva) {
        lista.firstOrNull { it.eventoId == elegidoId } ?: V4InicioBoletoLogica.elegirPrincipal(lista, ahoraViva)
    }
    val delMismoDia = remember(principalBoleto, lista) {
        principalBoleto?.let { V4InicioBoletoLogica.delMismoDia(it, lista, V4InicioBoletoLogica.zonaDe(it.zonaHoraria)) }.orEmpty()
    }
    val otroHoy = remember(delMismoDia, ahoraViva) { delMismoDia.minByOrNull { abs((it.inicioMs ?: 0L) - ahoraViva) } }

    // El tinte de toda la pantalla sale del arte del evento de la tarjeta de arriba.
    val eventoDelProximo = remember(principalBoleto, eventos) { principalBoleto?.let { p -> eventos.firstOrNull { it.id == p.eventoId } } }
    val eventoHero = eventoDelProximo ?: principal
    val matiz = rememberMatizDelEvento(eventoDelProximo?.arte ?: principalBoleto?.arte ?: eventoHero?.arte, eventoDelProximo?.imagen ?: principalBoleto?.imagen ?: eventoHero?.imagen)
    // Con boleto, «Destacado» baja justo debajo de los accesos (un evento distinto al del boleto).
    val destacado = remember(enCiudad, lista, principalBoleto, activa) {
        if (principalBoleto == null || activa != null) null
        else {
            val conBoleto = lista.map { it.eventoId }.toSet()
            elegirDestacados(enCiudad, enCiudad.size).firstOrNull { it.id !in conBoleto }
        }
    }

    // Tableta y teléfono acostado (maquetas 90): el teléfono vertical conserva su columna; las demás formas usan el ancho.
    val forma = v4Forma()
    // Teléfono vertical con cartelera: los destacados van a sangre, con el boleto montado sobre el borde. Sin repetir los que ya tienes.
    val destacados = remember(enCiudad, lista) {
        val conBoleto = lista.map { it.eventoId }.toSet()
        elegirDestacados(enCiudad.filter { it.id !in conBoleto }.ifEmpty { enCiudad }, MAXIMO_PORTADA)
    }
    val conPortada = forma == V4Forma.TELEFONO && destacados.isNotEmpty()
    val altoDePortada = v4AltoDePortada(LocalConfiguration.current.screenHeightDp, letraGrande())
    val desplazamiento = rememberLazyListState()
    val densidad = LocalDensity.current
    // Con la foto bajo la barra de estado la hora va en blanco; al pasarla, vuelve a los colores de la pantalla.
    val sobreLaFoto by remember(conPortada, altoDePortada, densidad) {
        val limiteDeFoto = with(densidad) { (altoDePortada - 60.dp).toPx() }
        derivedStateOf { conPortada && desplazamiento.firstVisibleItemIndex == 0 && desplazamiento.firstVisibleItemScrollOffset < limiteDeFoto }
    }
    var enPortada by remember { mutableStateOf<EventoCard?>(null) }
    var opcionesDe by remember { mutableStateOf<V4ParaTi?>(null) }
    val paraTiAqui = remember(paraTi, ciudad) { paraTi.filter { ciudad == null || mismaCiudad(it.evento.ciudad, ciudad) } }
    V4Tema(matiz = matiz, columna = forma == V4Forma.TELEFONO, barrasClaras = sobreLaFoto) {
        opcionesDe?.let { r ->
            V4HojaPorQue(r, onMas = { onMasComo(r.gusto) }, onMenos = { onMenosComo(r.gusto) }, onCerrar = { opcionesDe = null })
        }
        val arriba = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        // Con la cartelera de la última vez en pantalla: decir que no es de ahora (maqueta 42), con su «Reintentar».
        val avisoViejo: @Composable (Modifier) -> Unit = { m ->
            Box(m) {
                V4AvisoDeBoletos(
                    texto = if (sinSenal) "Sin conexión · se muestra la cartelera de la última vez." else "No pudimos actualizar · se muestra la cartelera de la última vez.",
                    glifo = if (sinSenal) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                    accion = "Reintentar",
                    onAccion = onReintentar,
                )
            }
        }
        val hayAvisoViejo = error != null && eventos.isNotEmpty()
        val boletoCompacto: @Composable (V4ProximoEvento) -> Unit = { p ->
            V4BoletoEnInicio(
                p = p,
                ahora = ahoraViva,
                imagen = eventoDelProximo?.imagen ?: p.imagen,
                arte = eventoDelProximo?.arte ?: p.arte,
                onAbrirQr = { onAbrirQr?.invoke(p) ?: onAbrirBoleto(p.ticketId) },
            )
        }
        val otroDeHoy: LazyListScope.() -> Unit = {
            if (principalBoleto != null && otroHoy != null) item(key = "otro-hoy") {
                V4OtroDelDia(
                    principal = principalBoleto,
                    otro = otroHoy,
                    eventos = eventos,
                    masHoy = (delMismoDia.size - 1).coerceAtLeast(0),
                    ahora = ahoraViva,
                    onIntercambiar = { elegidoId = otroHoy.eventoId },
                    onVerHoy = onVerBoletos,
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        }
        val portada: LazyListScope.() -> Unit = {
            item(key = "portada") {
                Column {
                    V4PortadaDeInicio(
                        destacados = destacados,
                        guardados = guardados,
                        ciudad = ciudad,
                        alto = altoDePortada,
                        arriba = arriba,
                        ahora = ahora,
                        onCiudad = { verCiudades = true },
                        onAbrir = onAbrirEvento,
                        onGuardar = onGuardar,
                        onPagina = { enPortada = it },
                        boleto = if (principalBoleto != null) { { boletoCompacto(principalBoleto) } } else null,
                    )
                    // El crédito de la foto que se ve (licencias que lo exigen). El renglón se aparta para que la pantalla no brinque.
                    if (destacados.any { it.arte?.tieneCredito == true }) {
                        Box(Modifier.fillMaxWidth().heightIn(min = 26.dp).padding(horizontal = V4Dim.Pad), contentAlignment = Alignment.BottomEnd) {
                            enPortada?.arte?.takeIf { it.tieneCredito }?.let { V4CreditoDeFoto(it, "Foto", Modifier, Modifier.padding(top = 8.dp)) }
                        }
                    }
                }
            }
            if (hayAvisoViejo) item(key = "aviso-viejo") { avisoViejo(Modifier.padding(horizontal = V4Dim.Pad)) }
            otroDeHoy()
        }
        // La ciudad, la lupa y el saludo (con el aviso de cartelera vieja).
        val cabecera: LazyListScope.(Boolean) -> Unit = { conSaludo ->
            item(key = "cabecera") {
                Column(Modifier.padding(horizontal = V4Dim.Pad), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    V4BarraInicio(ciudad, onCiudad = { verCiudades = true }, onBuscar = onBuscar, conLogo = !forma.conRiel)
                    if (conSaludo) V4Saludo(nombre, ahora)
                    if (hayAvisoViejo) avisoViejo(Modifier)
                }
            }

        }
        // La tarjeta de arriba (con sus accesos): con boletos, el próximo evento; sin ellos, el evento destacado.
        val hero: LazyListScope.() -> Unit = {
            if (cargando && eventos.isEmpty() && principalBoleto == null) {
                item(key = "hero-esqueleto") {
                    V4Esqueleto(Modifier.padding(horizontal = V4Dim.Pad).fillMaxWidth().height(244.dp), radio = V4Dim.RXl)
                }
            } else if (principalBoleto != null && forma == V4Forma.TELEFONO) {
                // Sin cartelera (o sin eventos en la ciudad) el boleto sigue arriba, igual que sobre la portada.
                item(key = "boleto") { Box(Modifier.padding(horizontal = 16.dp)) { boletoCompacto(principalBoleto) } }
                otroDeHoy()
            } else if (principalBoleto != null) {
                item(key = "hero-boleto") {
                    V4InicioConBoleto(
                        principal = principalBoleto,
                        eventos = eventos,
                        otro = otroHoy,
                        masHoy = (delMismoDia.size - 1).coerceAtLeast(0),
                        ahora = ahoraViva,
                        onAbrirQr = { onAbrirQr?.invoke(principalBoleto) ?: onAbrirBoleto(principalBoleto.ticketId) },
                        onAcceso = { onAcceso(it, principalBoleto) },
                        onIntercambiar = { otroHoy?.let { elegidoId = it.eventoId } },
                        onVerHoy = onVerBoletos,
                    )
                }
                if (destacado != null) item(key = "destacado") {
                    V4Destacado(destacado, { onAbrirEvento(destacado) }, Modifier.padding(horizontal = V4Dim.Pad))
                }
            } else if (principal != null) {
                item(key = "hero") {
                    V4Hero(
                        kicker = V4InicioLogica.fechaDelEvento(principal.inicio, principal.zonaHoraria).ifEmpty { "Evento destacado" },
                        titulo = principal.titulo,
                        cuando = null,
                        lugar = lugarDeTarjeta(principal),
                        imagen = principal.imagen,
                        arte = principal.arte,
                        dias = diasParaEvento(principal.inicio, ahora, principal.zonaHoraria),
                        hora = V4InicioLogica.horaDelEvento(principal.inicio, principal.zonaHoraria),
                        pieTitulo = if (principal.agotado) "Agotado" else principal.precioDesde?.let { "desde ${precio(it)}" } ?: "",
                        pieDetalle = null,
                        textoBoton = if (principal.agotado) "Ver evento" else "Ver boletos",
                        onClick = { onAbrirEvento(principal) },
                        modifier = Modifier.padding(horizontal = V4Dim.Pad),
                    )
                }
            }

        }
        // Categorías, «Esta semana» y la lista, o el estado que toque (sin cartelera, sin señal, sin eventos en la ciudad).
        val cuerpo: LazyListScope.() -> Unit = {
            when {
                cargando && eventos.isEmpty() -> item(key = "esqueleto") { V4EsqueletoInicio() }

                error != null && eventos.isEmpty() -> item(key = "error") {
                    V4Estado(
                        glifo = if (sinSenal) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                        titulo = if (sinSenal) "Sin señal" else "No pudimos cargar la cartelera",
                        // Una frase completa con su punto; nunca el cuerpo crudo del servidor pegado a la siguiente frase.
                        detalle = detalleDeError(error) + if (tieneBoletos) " Tus boletos guardados siguen funcionando." else "",
                        boton = "Reintentar",
                        onBoton = onReintentar,
                        botonExtra = if (tieneBoletos) "Mis boletos" else null,
                        onBotonExtra = onVerBoletos,
                        tono = if (sinSenal) V4Tono.Atencion else V4Tono.Error,
                    )
                }

                eventos.isEmpty() -> item(key = "vacio") {
                    V4Estado(
                        glifo = V4Gl.TicketFill,
                        titulo = "Todavía no hay eventos",
                        detalle = "Cuando se publique la cartelera la verás aquí. Vuelve en un momento.",
                        boton = "Actualizar",
                        onBoton = onReintentar,
                    )
                }

                // Hay cartelera, pero no en la ciudad elegida (maqueta 40): se ofrece la ciudad con más eventos y cambiar de ciudad.
                enCiudad.isEmpty() && ciudad != null -> item(key = "vacio-ciudad") {
                    val otra = ciudadesPresentes(eventos).firstOrNull { !mismaCiudad(it, ciudad) }
                    V4Estado(
                        glifo = V4Gl.CalendarDots,
                        titulo = "Aún no hay eventos en $ciudad",
                        detalle = "Cuando se publique uno, lo verás aquí." + if (otra != null) " Mientras tanto, mira lo que hay en $otra." else "",
                        boton = if (otra != null) "Ver eventos en $otra" else "Ver todas las ciudades",
                        onBoton = { onCiudad(otra) },
                        botonExtra = "Cambiar ciudad",
                        onBotonExtra = { verCiudades = true },
                    )
                }

                else -> {
                    val categoriasItem: LazyListScope.() -> Unit = {
                        item(key = "categorias") {
                            Column {
                                V4Seccion("Categorías", Modifier.padding(horizontal = V4Dim.Pad))
                                Spacer(Modifier.height(V4Dim.TituloAContenido))
                                LazyRow(
                                    contentPadding = PaddingValues(horizontal = 16.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    items(modulos, key = { it }) { id ->
                                        V4Categoria(V4Mod.de(id).nombre, id, activa == id) {
                                            seleccion = if (activa == id) null else id
                                            limite = PASO_DE_LISTA
                                        }
                                    }
                                    if (delGuardado.isNotEmpty()) item(key = GUARDADOS) {
                                        V4Categoria("Guardados", GUARDADOS, activa == GUARDADOS) {
                                            seleccion = if (activa == GUARDADOS) null else GUARDADOS
                                            limite = PASO_DE_LISTA
                                        }
                                    }
                                }
                            }
                        }
                    }
                    // «Esta semana» va primero y las categorías debajo (o arriba si hay un filtro puesto).
                    if (filtrados != null) categoriasItem()

                    if (filtrados == null) {
                        if (paraTiAqui.size >= V4GustosLogica.MINIMO) item(key = "para-ti") {
                            V4SeccionParaTi(paraTiAqui, guardados, onAbrirEvento, onGuardar, onMisGustos, onOpciones = { opcionesDe = it })
                        }
                        if (secciones.franja.isNotEmpty()) item(key = "franja") {
                            Column {
                                V4Seccion(
                                    secciones.tituloFranja,
                                    Modifier.padding(horizontal = V4Dim.Pad),
                                    accion = if (secciones.esSemana) "Ver todo" else null,
                                    colorAccion = LocalV4.current.goldText,
                                    onAccion = {
                                        seleccion = SEMANA
                                        limite = PASO_DE_LISTA
                                    },
                                )
                                Spacer(Modifier.height(V4Dim.TituloAContenido))
                                if (forma.acostada) {
                                    Column(Modifier.padding(horizontal = V4Dim.Pad), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                                        secciones.franja.forEach { e -> V4EventoAncho(e, e.id in guardados, { onAbrirEvento(e) }, { onGuardar(e) }) }
                                    }
                                } else LazyRow(
                                    contentPadding = PaddingValues(horizontal = V4Dim.Pad),
                                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                                ) {
                                    items(secciones.franja, key = { it.id }) { e ->
                                        V4TarjetaDeCartel(e, e.id in guardados, { onAbrirEvento(e) }, { onGuardar(e) }, Modifier.width(224.dp))
                                    }
                                }
                            }
                        }
                        categoriasItem()
                        if (secciones.resto.isNotEmpty()) item(key = "resto") {
                            V4ListaDeEventos(
                                titulo = if (secciones.esSemana) "Próximos eventos" else "Más eventos",
                                lista = secciones.resto,
                                limite = limite,
                                onMas = { limite += PASO_DE_LISTA },
                                onAbrir = onAbrirEvento,
                            )
                        }
                    } else {
                        item(key = "filtrada") {
                            val titulo = when (activa) {
                                SEMANA -> "Esta semana"
                                GUARDADOS -> "Guardados"
                                else -> V4Mod.de(activa.orEmpty()).nombre
                            }
                            if (filtrados.isEmpty()) {
                                V4Estado(
                                    glifo = V4Gl.LupaRegular,
                                    titulo = "Nada más por aquí",
                                    detalle = detalleSinEventos(titulo, ciudad),
                                    boton = "Quitar filtros",
                                    onBoton = { seleccion = null },
                                )
                            } else {
                                V4ListaDeEventos(
                                    titulo = titulo,
                                    lista = filtrados,
                                    limite = limite,
                                    onMas = { limite += PASO_DE_LISTA },
                                    onAbrir = onAbrirEvento,
                                    accion = "Quitar filtro",
                                    onAccion = { seleccion = null },
                                )
                            }
                        }
                    }
                }
            }
        }
        val separacion = Arrangement.spacedBy(V4Dim.GapSec)
        val relleno = PaddingValues(top = arriba + 8.dp, bottom = 28.dp)
        if (!forma.acostada) {
            // Teléfono vertical: la columna de siempre. Tableta vertical: una sola columna centrada a 704 dp.
            LazyColumn(
                Modifier.widthIn(max = if (forma == V4Forma.TABLET_V) V4Forma.ANCHO_TABLET_V + V4Dim.Pad * 2 else Dp.Unspecified).fillMaxSize().v4OrillaDeAbajo(desplazamiento).v4VeloDeBarraDeEstado(desplazamiento, oscuro = sobreLaFoto),
                state = desplazamiento,
                contentPadding = if (conPortada) PaddingValues(bottom = 28.dp) else relleno,
                verticalArrangement = separacion,
            ) {
                if (conPortada) portada() else {
                    cabecera(true)
                    hero()
                }
                cuerpo()
            }
        } else {
            // Acostada: a la izquierda tu próximo evento y sus accesos; a la derecha la cartelera. En teléfono acostado la ciudad y la
            // lupa pasan a la derecha y el saludo se quita para no gastar el poco alto que hay.
            val tabletaH = forma == V4Forma.TABLET_H
            val izquierda = androidx.compose.foundation.lazy.rememberLazyListState()
            val derecha = androidx.compose.foundation.lazy.rememberLazyListState()
            Row(Modifier.fillMaxSize().padding(horizontal = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                LazyColumn(
                    Modifier.weight(if (tabletaH) 0.5f else 0.46f).fillMaxHeight().v4OrillaDeAbajo(izquierda),
                    state = izquierda,
                    contentPadding = relleno,
                    verticalArrangement = separacion,
                ) {
                    if (tabletaH) cabecera(true)
                    hero()
                }
                LazyColumn(
                    Modifier.weight(if (tabletaH) 0.5f else 0.54f).fillMaxHeight().v4OrillaDeAbajo(derecha),
                    state = derecha,
                    contentPadding = relleno,
                    verticalArrangement = separacion,
                ) {
                    if (!tabletaH) cabecera(false)
                    cuerpo()
                }
            }
        }

        // La hoja vive dentro del tema para heredar sus colores (se dibuja en su propia ventana, encima de la pantalla).
        if (verCiudades) {
            V4HojaDeCiudades(
                eventos = eventos,
                ciudad = ciudad,
                onElegir = {
                    onCiudad(it)
                    verCiudades = false
                },
                onCerrar = { verCiudades = false },
            )
        }
    }
}

private fun detalleSinEventos(titulo: String, ciudad: String?): String = buildString {
    append("No hay más eventos")
    when (titulo) {
        "Esta semana" -> append(" esta semana")
        "Guardados" -> append(" guardados")
        else -> append(" de ${titulo.lowercase()}")
    }
    if (ciudad != null) append(" en $ciudad")
    append(". Prueba con otra categoría.")
}

/* ── Cabecera ── */

/** Logo, la ciudad (toca para cambiarla) y la lupa que abre Buscar. Zonas táctiles de 48 dp. */
@Composable
private fun V4BarraInicio(ciudad: String?, onCiudad: () -> Unit, onBuscar: () -> Unit, conLogo: Boolean = true) {
    val c = LocalV4.current
    val pastilla = RoundedCornerShape(20.dp)
    Row(Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap), verticalAlignment = Alignment.CenterVertically) {
        // Con el riel lateral el logo ya está en el riel.
        if (conLogo) {
            PlacaMarca(ancho = 48.dp)
            Spacer(Modifier.width(12.dp))
        }
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            Box(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .clip(RoundedCornerShape(24.dp))
                    .clickable(role = Role.Button, onClickLabel = "Elegir ciudad", onClick = onCiudad)
                    .padding(vertical = 4.dp),
                contentAlignment = Alignment.Center,
            ) {
                Row(
                    Modifier
                        .heightIn(min = 40.dp)
                        .v4Sombra(1, pastilla)
                        .clip(pastilla)
                        .background(c.card)
                        .then(if (c.oscuro) Modifier.border(1.dp, c.line2, pastilla) else Modifier)
                        .padding(start = 10.dp, end = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    V4Icono(V4Gl.MapPinFill, c.goldText, tam = 18.dp)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        ciudad ?: "Todas las ciudades",
                        color = c.tx,
                        style = V4Letra.Strong.copy(fontSize = 15.sp, lineHeight = 20.sp),
                        // Con letra grande «Todas las ciudades» pasa a dos renglones en vez de cortarse en «ciud…».
                        maxLines = if (letraGrande()) 2 else 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false).padding(vertical = if (letraGrande()) 6.dp else 0.dp),
                    )
                    Spacer(Modifier.width(6.dp))
                    V4Icono(V4Gl.CaretDown, c.tx2, tam = 12.dp)
                }
            }
        }
        V4BotonIcono(V4Gl.Lupa, "Buscar eventos", onBuscar)
    }
}

@Composable
private fun V4Saludo(nombre: String?, ahora: Long) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(saludo(nombre), color = c.tx, style = V4Letra.Title, modifier = Modifier.semantics { heading() })
        Text(V4InicioLogica.fechaDeHoy(ahora), color = c.tx3, style = V4Letra.Body)
    }
}

/* ── Tarjeta principal: «Tu próximo evento» ── */

/**
 * La tarjeta de arriba, con el color del evento: cartel, anillo de días, título y sitio, un renglón perforado como boleto y, abajo,
 * lo que hay (boletos o precio) con un solo botón champaña. Toda ella abre lo mismo que el botón.
 */
@Composable
private fun V4Hero(
    kicker: String,
    titulo: String,
    cuando: String?,
    lugar: String?,
    imagen: String?,
    arte: ArteEvento?,
    dias: Int?,
    hora: String,
    pieTitulo: String,
    pieDetalle: String?,
    textoBoton: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val forma = RoundedCornerShape(V4Dim.RXl)
    val anillo = V4InicioLogica.textoDelAnillo(dias, hora)
    val grande = anillo.first
    val chico = anillo.second
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val compacto = maxWidth < 340.dp
        val anchoCartel = if (compacto) 80.dp else 92.dp
        val altoCartel = if (compacto) 107.dp else 123.dp
        val formaCartel = RoundedCornerShape(16.dp)
        val reservaAnillo = if (grande.isNotEmpty()) 58.dp else 0.dp
        Column(
            Modifier
                .fillMaxWidth()
                .v4Pulsable(onClick, "Ver $titulo")
                .shadow(18.dp, forma, clip = false, ambientColor = tinte.evGlow, spotColor = tinte.evGlow)
                .clip(forma)
                .background(tinte.evDeep)
                .then(if (c.oscuro) Modifier.border(1.dp, Color.White.copy(alpha = 0.08f), forma) else Modifier)
                .drawBehind {
                    drawRect(
                        Brush.radialGradient(
                            colors = listOf(Color.hsl(tinte.matiz, 0.70f, 0.38f, 0.55f), Color.Transparent),
                            center = Offset(size.width, 0f),
                            radius = size.width * 0.95f,
                        ),
                    )
                },
        ) {
            Box(Modifier.fillMaxWidth().padding(start = 20.dp, top = 20.dp, end = 20.dp)) {
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                    V4ImagenEvento(
                        url = imagen,
                        titulo = titulo,
                        modifier = Modifier
                            .size(anchoCartel, altoCartel)
                            .clip(formaCartel)
                            .border(1.dp, Color.White.copy(alpha = 0.16f), formaCartel),
                        arte = arte,
                        uso = UsoArte.CARTEL,
                        anchoPx = 360,
                        tituloDeRespaldo = false,
                    )
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f).fillMaxHeight()) {
                        Text(
                            kicker,
                            color = V4Oro.C300,
                            style = V4Letra.MetaStrong,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(end = reservaAnillo),
                        )
                        Text(
                            titulo,
                            color = Color.White,
                            style = V4Letra.FigM.copy(fontSize = 23.sp, lineHeight = 26.sp),
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 6.dp, end = reservaAnillo).semantics { heading() },
                        )
                        Spacer(Modifier.height(8.dp))
                        Spacer(Modifier.weight(1f))
                        if (cuando != null) {
                            Text(cuando, color = Color.White.copy(alpha = 0.92f), style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                        if (lugar != null) {
                            Text(
                                lugar,
                                color = Color.White.copy(alpha = 0.62f),
                                style = V4Letra.Label.copy(fontWeight = FontWeight.Normal),
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                if (grande.isNotEmpty()) {
                    V4AnilloDias(
                        progreso = V4InicioLogica.progresoDelAnillo(dias),
                        grande = grande,
                        chico = chico,
                        modifier = Modifier.align(Alignment.TopEnd).offset(x = 4.dp, y = (-2).dp),
                    )
                }
            }

            // Renglón perforado: dos muescas a los lados (del color de la pantalla) y una línea punteada champaña.
            val fondo = c.bg
            Canvas(Modifier.fillMaxWidth().padding(top = 14.dp).height(22.dp)) {
                val y = size.height / 2f
                drawLine(
                    color = V4Oro.C300.copy(alpha = 0.45f),
                    start = Offset(22.dp.toPx(), y),
                    end = Offset(size.width - 22.dp.toPx(), y),
                    strokeWidth = 1.5.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx())),
                )
                drawCircle(fondo, radius = 11.dp.toPx(), center = Offset(0f, y))
                drawCircle(fondo, radius = 11.dp.toPx(), center = Offset(size.width, y))
            }

            Row(
                Modifier.fillMaxWidth().heightIn(min = 68.dp).padding(horizontal = 20.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(Modifier.weight(1f)) {
                    if (pieTitulo.isNotEmpty()) {
                        Text(
                            pieTitulo,
                            color = Color.White,
                            style = V4Letra.Strong.copy(fontSize = 15.sp, lineHeight = 19.sp),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    if (pieDetalle != null) {
                        Text(
                            pieDetalle,
                            color = Color.White.copy(alpha = 0.66f),
                            style = V4Letra.Label.copy(fontWeight = FontWeight.Normal),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 1.dp),
                        )
                    }
                }
                Spacer(Modifier.width(12.dp))
                V4Boton(textoBoton, onClick, estilo = V4EstiloBoton.Champana, anchoCompleto = false, alto = 48.dp)
            }
        }
    }
}

/* ── Categorías ── */

/** Un módulo de categoría de 62 dp con su nombre; el elegido lleva un aro negro. Un toque filtra, otro quita el filtro. */
@Composable
private fun V4Categoria(nombre: String, moduloId: String, seleccionada: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    Column(
        Modifier
            .width(78.dp)
            .clip(RoundedCornerShape(V4Dim.RMd))
            .selectable(selected = seleccionada, role = Role.Tab, onClick = onClick)
            .padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Box(
            Modifier
                .size(70.dp)
                .then(if (seleccionada) Modifier.border(2.dp, c.ink, RoundedCornerShape(22.dp)) else Modifier),
            contentAlignment = Alignment.Center,
        ) {
            V4IconoModulo(moduloId, tam = 62.dp)
        }
        Text(
            nombre,
            color = if (seleccionada) c.tx else c.tx2,
            style = if (seleccionada) V4Letra.MetaStrong else V4Letra.Meta.copy(fontWeight = FontWeight.Medium),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
        )
    }
}

/* ── Esta semana ── */

/** «Esta semana» en pantalla ancha: una tarjeta por evento con el cartel a la izquierda, sus datos y el precio abajo a la derecha. */
@Composable
private fun V4EventoAncho(e: EventoCard, guardado: Boolean, onClick: () -> Unit, onGuardar: () -> Unit) {
    val c = LocalV4.current
    val sub = listOfNotNull(diaLargo(e.inicio, e.zonaHoraria).takeIf { it.isNotEmpty() }, lugarDeTarjeta(e)).joinToString(" · ")
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, onClick = onClick, etiquetaDeToque = "Ver ${e.titulo}", relleno = PaddingValues(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            V4ImagenEvento(
                url = e.imagen,
                titulo = e.titulo,
                modifier = Modifier.size(96.dp, 120.dp).clip(RoundedCornerShape(V4Dim.RMd)),
                arte = e.arte,
                uso = UsoArte.TARJETA,
                anchoPx = 400,
                tituloDeRespaldo = false,
            )
            Column(Modifier.weight(1f).heightIn(min = 120.dp), verticalArrangement = Arrangement.SpaceBetween) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(e.titulo, color = c.tx, style = V4Letra.Section, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (sub.isNotEmpty()) Text(sub, color = c.tx3, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    V4BotonIcono(
                        if (guardado) V4Gl.HeartFill else V4Gl.Heart,
                        if (guardado) "Quitar de guardados" else "Guardar evento",
                        onGuardar,
                        tinte = if (guardado) c.bad else null,
                        tam = 40.dp,
                    )
                    Spacer(Modifier.weight(1f))
                    if (e.agotado) {
                        V4Insignia("Agotado", V4Tono.Atencion)
                    } else e.precioDesde?.let {
                        Text("desde ${precio(it)}", color = c.goldText, style = V4Letra.LabelStrong, maxLines = 1)
                    }
                }
            }
        }
    }
}

/* ── Lista de eventos ── */

/** Una sola tarjeta con una fila por evento (línea de 1 px entre ellas); con más de `limite`, «Ver más eventos». */
@Composable
private fun V4ListaDeEventos(
    titulo: String,
    lista: List<EventoCard>,
    limite: Int,
    onMas: () -> Unit,
    onAbrir: (EventoCard) -> Unit,
    accion: String? = null,
    onAccion: (() -> Unit)? = null,
) {
    Column(Modifier.padding(horizontal = V4Dim.Pad)) {
        V4Seccion(titulo, accion = accion, onAccion = onAccion, colorAccion = LocalV4.current.goldText)
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        V4Tarjeta {
            lista.take(limite).forEachIndexed { i, e -> V4FilaEvento(e, conLinea = i > 0) { onAbrir(e) } }
        }
        if (lista.size > limite) {
            V4Boton("Ver más eventos", onMas, Modifier.padding(top = 16.dp), estilo = V4EstiloBoton.Secundario)
        }
    }
}

/** Cartel de 56 × 74, título, «Sáb 20 dic · Arena CDMX» y «desde $480.00» a la derecha (o «Agotado»). */
@Composable
private fun V4FilaEvento(e: EventoCard, conLinea: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    // Con letra grande el precio baja con el texto: al lado, el nombre se quedaba en «Concierto de Prueb…».
    val apilada = letraGrande()
    val sub = listOfNotNull(diaLargo(e.inicio, e.zonaHoraria).takeIf { it.isNotEmpty() }, lugarDeTarjeta(e)).joinToString(" · ")
    Column(Modifier.fillMaxWidth().clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onClick)) {
        if (conLinea) V4Linea(Modifier.padding(start = 16.dp + 56.dp + 14.dp))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 88.dp).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            V4ImagenEvento(
                url = e.imagen,
                titulo = e.titulo,
                modifier = Modifier.size(56.dp, 74.dp).clip(RoundedCornerShape(12.dp)),
                arte = e.arte,
                uso = UsoArte.TARJETA,
                anchoPx = 240,
                tituloDeRespaldo = false,
            )
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(e.titulo, color = c.tx, style = V4Letra.Strong, maxLines = if (apilada) 4 else 2, overflow = TextOverflow.Ellipsis)
                if (sub.isNotEmpty()) Text(sub.sinPuntoAlInicio(), color = c.tx3, style = V4Letra.Meta, maxLines = if (apilada) 4 else 2, overflow = TextOverflow.Ellipsis)
                if (apilada) {
                    if (e.agotado) V4Insignia("Agotado", V4Tono.Atencion)
                    else e.precioDesde?.let { Text("desde ${precio(it)}", color = c.tx, style = V4Letra.CifraTexto) }
                }
            }
            if (apilada) return@Row
            Spacer(Modifier.width(12.dp))
            if (e.agotado) {
                V4Insignia("Agotado", V4Tono.Atencion)
            } else e.precioDesde?.let {
                Column(horizontalAlignment = Alignment.End) {
                    Text("desde", color = c.tx3, style = V4Letra.Meta, maxLines = 1)
                    Text(precio(it), color = c.tx, style = V4Letra.CifraTexto, maxLines = 1)
                }
            }
        }
    }
}

/* ── Esqueleto y hoja de ciudades ── */

/** Lo que se ve mientras llega la cartelera: categorías y dos carteles, con el mismo espaciado de la pantalla real. */
@Composable
private fun V4EsqueletoInicio() {
    Column(verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec)) {
        Column {
            V4Esqueleto(Modifier.padding(horizontal = V4Dim.Pad).width(140.dp).height(24.dp))
            Spacer(Modifier.height(V4Dim.TituloAContenido))
            Row(Modifier.padding(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(22.dp)) {
                repeat(4) { V4Esqueleto(Modifier.size(56.dp), radio = 14.dp) }
            }
        }
        Column {
            V4Esqueleto(Modifier.padding(horizontal = V4Dim.Pad).width(160.dp).height(24.dp))
            Spacer(Modifier.height(V4Dim.TituloAContenido))
            Row(Modifier.padding(horizontal = V4Dim.Pad), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                repeat(2) { V4Esqueleto(Modifier.width(252.dp).height(136.dp), radio = V4Dim.RLg) }
            }
        }
    }
}

/** «¿En qué ciudad?»: Todas y las que tiene la cartelera, con cuántos eventos hay en cada una. La elegida lleva una palomita. */
@Composable
private fun V4HojaDeCiudades(eventos: List<EventoCard>, ciudad: String?, onElegir: (String?) -> Unit, onCerrar: () -> Unit) {
    val c = LocalV4.current
    val cuentas = remember(eventos) { eventos.groupingBy { it.ciudad?.trim().orEmpty() }.eachCount() }
    val ciudades = remember(eventos) { ciudadesPresentes(eventos) }
    V4HojaModal(onCerrar = onCerrar) {
        Text(
            "¿En qué ciudad?",
            color = c.tx,
            style = V4Letra.Section,
            modifier = Modifier.padding(top = 4.dp, bottom = 8.dp).semantics { heading() },
        )
        Column(Modifier.verticalScroll(rememberScrollState())) {
            V4Fila(
                titulo = "Todas las ciudades",
                subtitulo = "${cuentas.values.sum()} eventos",
                onClick = { onElegir(null) },
                fin = { if (ciudad == null) V4Icono(V4Gl.Check, c.tx, tam = 20.dp) },
            )
            ciudades.forEach { nombre ->
                val n = cuentas[nombre] ?: 0
                V4Fila(
                    titulo = nombre,
                    subtitulo = if (n == 1) "1 evento" else "$n eventos",
                    onClick = { onElegir(nombre) },
                    conLinea = true,
                    fin = { if (mismaCiudad(nombre, ciudad)) V4Icono(V4Gl.Check, c.tx, tam = 20.dp) },
                )
            }
        }
    }
}
