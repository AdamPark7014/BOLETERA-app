package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import mx.boletera.mobile.EstadoGuardados
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.Guardado
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.parseCatalogEvent
import mx.boletera.mobile.ui.comprador.diaYMes
import mx.boletera.mobile.ui.comprador.recintoCorto
import org.json.JSONObject

/**
 * «Guardados» (Perfil), láminas 147 y 148: los eventos con el corazón, en cuadrícula, cada uno con su cartel, fecha, recinto y un chip con lo que
 * sirve para decidir (`V4GuardadosLogica.chip`). Con la lista a la vista un error no la tapa; vacío invita a guardar; cargando es el
 * esqueleto de las tarjetas; sin señal y sesión vencida dicen lo suyo.
 */
@Composable
fun V4GuardadosScreen(
    estado: EstadoGuardados,
    ahora: Long,
    onVolver: () -> Unit,
    onAbrir: (Guardado) -> Unit,
    onQuitar: (Guardado) -> Unit,
    onReintentar: () -> Unit,
    onExplorar: () -> Unit,
    /**
     * Con esto cada tarjeta dice «Abre…», «Agotado» o «Desde $…»: lee la ficha pública del evento (`discovery/events/{slug}`), porque
     * `me/favorites` no manda ni el precio ni la apertura de la venta. Sin él solo salen «Cancelado» y «Ya pasó».
     */
    api: ApiClient? = null,
    /** Eventos a cuya lista de espera se apuntó la persona: solo ellos dicen «Agotado · en lista». */
    enListaDeEspera: Set<String> = emptySet(),
) {
    val fichas = remember { mutableStateMapOf<String, CatalogEvent>() }
    val porPedir = remember(estado.items, ahora) { V4GuardadosLogica.fichasPorPedir(estado.items, ahora) }
    LaunchedEffect(api, porPedir) {
        val cliente = api ?: return@LaunchedEffect
        coroutineScope {
            val cupo = Semaphore(3)
            porPedir.filter { it.eventId !in fichas }.forEach { g ->
                launch {
                    cupo.withPermit {
                        try {
                            fichas[g.eventId] = pedirFicha(cliente, g.slug)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (_: Exception) {
                            // Sin ficha la tarjeta se queda sin chip: nunca se adivina un precio ni una fecha de venta.
                        }
                    }
                }
            }
        }
    }

    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            val vacia = estado.items.isEmpty()
            val porRenglon = v4CartelesPorRenglon()
            val encabezado: @Composable (Modifier) -> Unit = { m ->
                val subtitulo = estado.items.size.takeIf { estado.cargado && it > 0 }?.let { if (it == 1) "1 evento" else "$it eventos" }.orEmpty()
                V4PantallaTitulo("Guardados", subtitulo, onVolver, m)
            }
            val margen = Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp)
            when {
                !estado.cargado && estado.cargando -> {
                    encabezado(margen)
                    V4EsqueletoDeGuardados()
                }
                vacia && estado.error != null -> {
                    encabezado(margen)
                    val titulo = when (estado.causa) {
                        CausaDeFalla.SIN_SENAL -> "Sin señal"
                        CausaDeFalla.SESION -> "Tu sesión venció"
                        else -> "No pudimos cargar tus guardados"
                    }
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        V4Estado(
                            glifo = if (estado.causa == CausaDeFalla.SIN_SENAL) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                            titulo = titulo,
                            detalle = detalleSinRepetirTitulo(titulo, estado.error),
                            boton = "Reintentar",
                            onBoton = onReintentar,
                            tono = if (estado.causa == CausaDeFalla.SIN_SENAL) V4Tono.Atencion else V4Tono.Error,
                        )
                    }
                }
                estado.cargado && vacia -> {
                    encabezado(margen)
                    V4SinGuardados(onExplorar)
                }
                else -> LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 8.dp, bottom = 28.dp),
                    verticalArrangement = Arrangement.spacedBy(24.dp),
                ) {
                    item(key = "encabezado") { encabezado(Modifier.padding(horizontal = V4Dim.Pad)) }
                    // La lista que se ve puede ser la de antes: si no se pudo actualizar, se dice y se ofrece otra vez.
                    if (estado.causa != null) {
                        item(key = "sin-actualizar") {
                            Box(Modifier.padding(horizontal = V4Dim.Pad)) { V4ListaDeAntes(estado.causa == CausaDeFalla.SIN_SENAL, onReintentar) }
                        }
                    }
                    items(estado.items.chunked(porRenglon), key = { it.first().eventId }) { renglon ->
                        V4RenglonDeCarteles(renglon, porRenglon) { g, m ->
                            V4TarjetaDeGuardado(
                                g = g,
                                chip = V4GuardadosLogica.chip(g, fichas[g.eventId], ahora, g.eventId in enListaDeEspera),
                                apagado = V4GuardadosLogica.apagado(g, ahora),
                                onAbrir = { onAbrir(g) },
                                onQuitar = { onQuitar(g) },
                                modifier = m,
                            )
                        }
                    }
                }
            }
        }
    }
}

private suspend fun pedirFicha(api: ApiClient, slug: String): CatalogEvent {
    val raw = api.get("discovery/events/${slug.trim()}", auth = false)
    // La ficha trae también el mapa del recinto: se lee fuera del hilo principal.
    return withContext(Dispatchers.Default) { parseCatalogEvent(JSONObject(raw)) }
}

/** El aviso de que lo que se ve es lo último que cargó, con «Reintentar». */
@Composable
internal fun V4ListaDeAntes(sinSenal: Boolean, onReintentar: () -> Unit) {
    val c = LocalV4.current
    Column {
        V4AvisoDeTono(
            if (sinSenal) "Sin señal. Ves lo último que cargó." else "No pudimos actualizar. Ves lo último que cargó.",
            V4Tono.Atencion,
        )
        Box(
            Modifier.heightIn(min = V4Dim.Tap).clip(CircleShape).clickable(role = Role.Button, onClick = onReintentar).padding(horizontal = 4.dp),
            contentAlignment = Alignment.CenterStart,
        ) { Text("Reintentar", color = c.goldText, style = V4Letra.LabelStrong) }
    }
}

@Composable
private fun V4TarjetaDeGuardado(
    g: Guardado,
    chip: V4ChipDeGuardado?,
    apagado: Boolean,
    onAbrir: () -> Unit,
    onQuitar: () -> Unit,
    modifier: Modifier,
) {
    val c = LocalV4.current
    V4CartelConPie(
        titulo = g.titulo,
        imagen = g.imagen,
        arte = null,
        fecha = diaYMes(g.inicio, g.timezone),
        guardado = true,
        apagado = apagado,
        onClick = onAbrir,
        onGuardar = onQuitar,
        modifier = modifier,
    ) {
        (recintoCorto(g.recinto) ?: g.ciudad?.takeIf { it.isNotBlank() })?.let {
            Text(it, color = c.tx2, style = V4Letra.Label.copy(fontWeight = FontWeight.Normal), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (chip != null) {
            val (fondo, letra) = coloresDeChip(chip.tono)
            V4Etiqueta(chip.texto, fondo, letra, Modifier.padding(top = 6.dp), radio = 12.dp)
        }
    }
}

@Composable
private fun coloresDeChip(tono: V4TonoDeChip) = LocalV4.current.let { c ->
    when (tono) {
        V4TonoDeChip.ORO -> if (c.oscuro) V4Oro.C300.copy(alpha = 0.16f) to V4Oro.C300 else V4Oro.C100 to c.goldText
        V4TonoDeChip.PRECIO -> c.infoBg to c.info
        V4TonoDeChip.GRIS -> c.bg2 to c.tx2
        V4TonoDeChip.ERROR -> c.badBg to c.bad
    }
}

/** Lámina 148: el ícono de Guardados, qué hacer y el botón a la cartelera, al centro (y con desplazamiento si la letra es grande). */
@Composable
private fun V4SinGuardados(onExplorar: () -> Unit) {
    val c = LocalV4.current
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val alto = maxHeight
        // Teléfono acostado: dibujo chico y menos aire, para que «Ver eventos» quede a la vista.
        val bajo = alto < 360.dp
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = alto).padding(horizontal = 40.dp, vertical = if (bajo) 8.dp else 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            V4IconoModulo("guardados", tam = if (bajo) 56.dp else 88.dp)
            Spacer(Modifier.height(if (bajo) 8.dp else 24.dp))
            Text(
                "Aún no guardas eventos",
                color = c.tx,
                style = V4Letra.Title.copy(fontSize = 24.sp, lineHeight = 28.sp),
                textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading() },
            )
            Spacer(Modifier.height(8.dp))
            Text(
                "Toca el corazón de un evento y lo tendrás aquí, listo para cuando abra la venta.",
                color = c.tx3,
                style = V4Letra.Body,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = if (bajo) 460.dp else 290.dp),
            )
            Spacer(Modifier.height(if (bajo) 12.dp else 28.dp))
            V4Boton("Ver eventos", onExplorar, anchoCompleto = false)
        }
    }
}

@Composable
private fun V4EsqueletoDeGuardados() {
    val porRenglon = v4CartelesPorRenglon()
    Column(
        Modifier.padding(vertical = 8.dp).semantics { contentDescription = "Cargando tus guardados" },
        verticalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        repeat(2) {
            V4RenglonDeCarteles(List(porRenglon) { it }, porRenglon) { _, m -> V4Esqueleto(m.height(280.dp), radio = 26.dp) }
        }
    }
}
