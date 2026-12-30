package mx.boletera.mobile.ui.v4

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.BuyerApi
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.Dinero
import mx.boletera.mobile.data.RecintoPublico
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.TipoSeguido
import mx.boletera.mobile.data.fraseSegura
import mx.boletera.mobile.data.parseRecintoPublico
import mx.boletera.mobile.data.planoDeRecinto
import mx.boletera.mobile.data.rutaDePlano
import mx.boletera.mobile.data.rutaDeRecinto
import mx.boletera.mobile.ui.abrirEnlace
import mx.boletera.mobile.ui.compartirTexto
import mx.boletera.mobile.ui.comprador.BotonSeguir
import mx.boletera.mobile.ui.comprador.aCard
import mx.boletera.mobile.ui.comprador.diaYMes
import mx.boletera.mobile.ui.comun.abrirEnMapa
import mx.boletera.mobile.ui.visor3d.DatosVisor3D
import mx.boletera.mobile.ui.visor3d.Visor3D
import mx.boletera.mobile.ui.visor3d.calidadDelTelefono
import org.json.JSONObject

/*
 * La página de un recinto para el comprador: foto, próximos eventos, cómo llegar, taquilla y el recinto en 3D, sin salir de la app.
 * Se sostiene sola (pide `discovery/venues/{slug}` con su propio cliente), como «Seguir»: quien la abre solo pasa el slug.
 */

/** Abre la página de un recinto desde cualquier pantalla del comprador; null donde no se puede (la app del equipo). */
val LocalAbrirRecinto = staticCompositionLocalOf<((slug: String) -> Unit)?> { null }

private sealed interface CargaDeRecinto {
    data object Cargando : CargaDeRecinto
    data class Falla(val titulo: String, val detalle: String, val reintentar: Boolean) : CargaDeRecinto
    data class Listo(val recinto: RecintoPublico) : CargaDeRecinto
}

/** El último recinto visto: al volver de un evento la página sale al momento y se actualiza por detrás. */
private var ultimoRecinto: RecintoPublico? = null

@Composable
fun V4RecintoScreen(slug: String, onVolver: () -> Unit, onAbrirEvento: (CatalogEvent) -> Unit) {
    val contexto = LocalContext.current
    val api = remember { ApiClient(SessionStore(contexto)) }
    var carga by remember(slug) { mutableStateOf(cargaInicial(slug)) }
    var intento by remember(slug) { mutableIntStateOf(0) }
    var ver3D by rememberSaveable(slug) { mutableStateOf(false) }
    // Vive aquí para que al cerrar el 3D la página siga donde estaba.
    val posicion = rememberScrollState()

    LaunchedEffect(slug, intento) {
        if (carga !is CargaDeRecinto.Listo) carga = CargaDeRecinto.Cargando
        val previo = carga as? CargaDeRecinto.Listo
        carga = try {
            parseRecintoPublico(api.get(rutaDeRecinto(slug), auth = false))?.let { ultimoRecinto = it; CargaDeRecinto.Listo(it) }
                ?: CargaDeRecinto.Falla("No encontramos este recinto", "Puede que ya no esté en la cartelera.", reintentar = false)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if ((e as? ApiException)?.code == 404) {
                CargaDeRecinto.Falla("No encontramos este recinto", "Puede que ya no esté en la cartelera.", reintentar = false)
            } else {
                // Con el recinto a la vista, una actualización fallida no lo borra.
                previo ?: CargaDeRecinto.Falla(
                    "No pudimos cargar el recinto",
                    fraseSegura((e as? ApiException)?.message, "cargar el recinto") ?: "Revisa tu conexión e inténtalo de nuevo.",
                    reintentar = true,
                )
            }
        }
    }

    val listo = (carga as? CargaDeRecinto.Listo)?.recinto
    // Vive aquí para que al volver del 3D el plano siga puesto y el 3D no lo baje otra vez.
    var plano by remember(slug) { mutableStateOf<CargaDePlano>(CargaDePlano.Cargando) }
    var intentoPlano by remember(slug) { mutableIntStateOf(0) }
    LaunchedEffect(slug, listo?.eventoDel3D, listo?.planoSinEvento, intentoPlano) {
        if (listo == null) return@LaunchedEffect
        plano = CargaDePlano.Cargando
        plano = cargarPlano(api, contexto, listo)
    }
    if (ver3D && listo?.tiene3D == true) {
        RecintoEn3D(api, listo, (plano as? CargaDePlano.Listo)?.json) { ver3D = false }
        return
    }
    when (val estado = carga) {
        CargaDeRecinto.Cargando -> V4Tema(ancho = v4AnchoDeLectura()) { RecintoCargando(onVolver) }
        is CargaDeRecinto.Falla -> V4Tema(ancho = v4AnchoDeLectura()) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).statusBarsPadding().padding(top = 8.dp)) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver, Modifier.padding(horizontal = V4Dim.Pad))
                V4Estado(
                    V4Gl.MapPinFill, estado.titulo, estado.detalle,
                    modulo = "recintos",
                    boton = if (estado.reintentar) "Reintentar" else null,
                    onBoton = if (estado.reintentar) ({ intento++ }) else null,
                )
            }
        }
        is CargaDeRecinto.Listo -> RecintoListo(
            estado.recinto, posicion, onVolver, onAbrirEvento,
            plano = { V4PlanoRecinto(plano, onReintentar = { intentoPlano++ }, onVer3D = { ver3D = true }) },
        ) { ver3D = true }
    }
}

/** El mapa del recinto tal como lo manda el API: el de su próximo evento o, sin funciones, el plano en uso. */
private suspend fun bajarMapa(api: ApiClient, contexto: Context, r: RecintoPublico): JSONObject? {
    r.eventoDel3D?.let { return BuyerApi(api, SessionStore(contexto)).eventBySlugConMapa(it).snapshot }
    val crudo = r.planoSinEvento?.let { api.get(rutaDePlano(it), auth = false) } ?: return null
    // Un recinto grande pesa varios MB: se lee fuera del hilo de la pantalla.
    return withContext(Dispatchers.Default) { runCatching { JSONObject(crudo) }.getOrNull() }
}

private suspend fun cargarPlano(api: ApiClient, contexto: Context, r: RecintoPublico): CargaDePlano = try {
    val mapa = if (r.tiene3D) bajarMapa(api, contexto, r) else null
    withContext(Dispatchers.Default) {
        planoDeRecinto(mapa)?.let { CargaDePlano.Listo(it, mapa.toString()) } ?: CargaDePlano.SinPlano
    }
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    if ((e as? ApiException)?.code == 404) CargaDePlano.SinPlano else CargaDePlano.Falla
}

private fun cargaInicial(slug: String): CargaDeRecinto =
    ultimoRecinto?.takeIf { it.slug == slug }?.let { CargaDeRecinto.Listo(it) } ?: CargaDeRecinto.Cargando

@Composable
private fun RecintoCargando(onVolver: () -> Unit) {
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = V4Dim.Pad, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver)
        V4Esqueleto(Modifier.fillMaxWidth().height(200.dp), radio = V4Dim.RXl)
        V4Esqueleto(Modifier.width(240.dp).height(32.dp))
        V4Esqueleto(Modifier.fillMaxWidth().height(V4Dim.Boton), radio = V4Dim.RXl)
        repeat(3) { V4Esqueleto(Modifier.fillMaxWidth().height(72.dp), radio = V4Dim.RLg) }
    }
}

@Composable
private fun RecintoListo(
    r: RecintoPublico,
    desplazamiento: ScrollState,
    onVolver: () -> Unit,
    onAbrirEvento: (CatalogEvent) -> Unit,
    plano: @Composable () -> Unit,
    onVer3D: () -> Unit,
) {
    val contexto = LocalContext.current
    val compartir = {
        compartirTexto(contexto, r.nombre, "${r.nombre}\n${BuildConfig.WEB_BASE_URL.trimEnd('/')}/venues/${Uri.encode(r.slug)}")
    }
    if (v4Forma().acostada) V4Tema(columna = false) {
        val c = LocalV4.current
        // Dos columnas: la foto y los datos del lugar a la izquierda, la cartelera a la derecha.
        Column(Modifier.fillMaxSize().statusBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(
                Modifier.widthIn(max = V4Forma.ANCHO_CONTENIDO).fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver)
                Text(
                    r.nombre, color = c.tx, style = V4Letra.Section, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).padding(horizontal = 12.dp).semantics { heading() },
                )
                V4BotonIcono(V4Gl.Export, "Compartir", compartir)
            }
            Row(
                Modifier.weight(1f).widthIn(max = V4Forma.ANCHO_CONTENIDO).fillMaxWidth().padding(horizontal = V4Dim.Pad),
                horizontalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                Column(Modifier.weight(1f).fillMaxHeight().v4Desplazable(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    V4ImagenEvento(
                        r.portada(), r.nombre,
                        Modifier.fillMaxWidth().height(if (v4Forma().esTableta) 280.dp else 150.dp).clip(RoundedCornerShape(V4Dim.RXl)),
                        foco = Alignment.Center,
                    )
                    if (r.linea.isNotEmpty()) V4Renglones(r.linea, color = c.tx2, style = V4Letra.Body)
                    AccionesDelRecinto(r, onVer3D)
                    DatosDelLugar(r)
                    Spacer(Modifier.navigationBarsPadding().height(16.dp))
                }
                Column(Modifier.weight(1f).fillMaxHeight().v4Desplazable(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    ProximosDelRecinto(r, onAbrirEvento)
                    plano()
                    Spacer(Modifier.navigationBarsPadding().height(16.dp))
                }
            }
        }
    } else {
        RecintoVertical(r, desplazamiento, onVolver, compartir, onAbrirEvento, plano, onVer3D)
    }
}

/** La foto del recinto; si no tiene, el arte de su próximo evento (nunca una franja de color vacía). */
private fun RecintoPublico.portada(): String? = imagen?.takeIf { it.isNotBlank() } ?: eventos.firstNotNullOfOrNull { e -> e.image?.takeIf { it.isNotBlank() } }

@Composable
private fun RecintoVertical(
    r: RecintoPublico,
    desplazamiento: ScrollState,
    onVolver: () -> Unit,
    onCompartir: () -> Unit,
    onAbrirEvento: (CatalogEvent) -> Unit,
    plano: @Composable () -> Unit,
    onVer3D: () -> Unit,
) {
    val limite = with(LocalDensity.current) { 220.dp.toPx() }
    val sobreFoto by remember(desplazamiento, limite) { derivedStateOf { desplazamiento.value < limite } }
    V4Tema(columna = false, barrasClaras = sobreFoto) {
        val c = LocalV4.current
        Column(Modifier.fillMaxSize().verticalScroll(desplazamiento), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.clip(RoundedCornerShape(bottomStart = V4Dim.RXl, bottomEnd = V4Dim.RXl))) {
                V4ImagenEvento(
                    r.portada(), r.nombre,
                    Modifier.fillMaxWidth().height(if (v4Forma().esTableta) 380.dp else 280.dp),
                    foco = Alignment.Center,
                    tituloDeRespaldo = false,
                )
                // La hora y la batería se leen también sobre una foto clara.
                Box(Modifier.fillMaxWidth().height(120.dp).background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.6f), Color.Transparent))))
            }
            Column(
                Modifier.widthIn(max = v4AnchoDeLectura()).fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(top = 20.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(r.nombre, color = c.tx, style = V4Letra.Title, modifier = Modifier.semantics { heading() })
                    if (r.linea.isNotEmpty()) V4Renglones(r.linea, color = c.tx2, style = V4Letra.Body)
                }
                AccionesDelRecinto(r, onVer3D)
                ProximosDelRecinto(r, onAbrirEvento)
                plano()
                DatosDelLugar(r)
                Spacer(Modifier.navigationBarsPadding().height(16.dp))
            }
        }
        if (desplazamiento.canScrollForward) Box(Modifier.fillMaxSize()) { V4DesvanecidoAbajo(c.bg) }
        // Volver y compartir se quedan a la vista; al subir la foto, sobre el fondo de la pantalla y con el nombre.
        Column(Modifier.fillMaxWidth().background(if (sobreFoto) Color.Transparent else c.bg).statusBarsPadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver, sobreArte = sobreFoto)
                Text(
                    if (sobreFoto) "" else r.nombre, color = c.tx, style = V4Letra.Strong, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).padding(horizontal = 12.dp),
                )
                V4BotonIcono(V4Gl.Export, "Compartir", onCompartir, sobreArte = sobreFoto)
            }
            if (!sobreFoto) V4Linea()
        }
    }
}

@Composable
private fun AccionesDelRecinto(r: RecintoPublico, onVer3D: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (r.tiene3D) V4Boton("Ver en 3D", onVer3D, icono = V4Gl.CubeFill)
        BotonSeguir(TipoSeguido.RECINTO, r.id, r.nombre, v4 = true)
    }
}

@Composable
private fun ProximosDelRecinto(r: RecintoPublico, onAbrirEvento: (CatalogEvent) -> Unit) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
        V4Seccion("Próximos eventos")
        if (r.eventos.isEmpty()) {
            V4Tarjeta(Modifier.fillMaxWidth()) {
                V4Estado(
                    V4Gl.CalendarFill, "Sin fechas por ahora",
                    "Si sigues este recinto, te avisamos cuando anuncie una.", modulo = "calendario",
                )
            }
        } else {
            V4Tarjeta(Modifier.fillMaxWidth()) {
                r.eventos.forEachIndexed { i, e ->
                    if (i > 0) V4Linea(Modifier.padding(horizontal = 16.dp))
                    RenglonDeEvento(e) { onAbrirEvento(e) }
                }
            }
        }
        if (r.eventos.size >= 40) Text("Mostramos las primeras fechas.", color = c.tx3, style = V4Letra.Meta)
    }
}

@Composable
private fun RenglonDeEvento(e: CatalogEvent, onClick: () -> Unit) {
    val c = LocalV4.current
    val tarjeta = remember(e) { e.aCard() }
    val fecha = diaYMes(e.startsAt, e.timezone)
    val cuando = if (e.fechasTotal > 1) "${e.fechasTotal} fechas" else V4EventoLogica.diaYHora24(e.startsAt, e.timezone)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 72.dp).clickable(role = Role.Button, onClickLabel = "Ver el evento", onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (fecha != null) {
            Column(
                Modifier.widthIn(min = 52.dp).clip(RoundedCornerShape(V4Dim.RSm)).background(c.bg2).padding(horizontal = 8.dp, vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(fecha.first, color = c.tx, style = V4Letra.FigS)
                Text(fecha.second.lowercase(), color = c.tx2, style = V4Letra.Meta)
            }
            Spacer(Modifier.width(12.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(e.title, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (cuando.isNotEmpty()) V4Renglones(cuando, color = c.tx2, style = V4Letra.Meta)
        }
        Spacer(Modifier.width(12.dp))
        val precio = tarjeta.precioDesde
        when {
            tarjeta.agotado -> Text("Agotado", color = c.tx2, style = V4Letra.LabelStrong)
            precio != null -> Column(horizontalAlignment = Alignment.End) {
                Text("Desde", color = c.tx2, style = V4Letra.Meta)
                Text(Dinero.pesosAuto(precio), color = c.tx, style = V4Letra.FigS, textAlign = TextAlign.End)
            }
        }
    }
}

@Composable
private fun DatosDelLugar(r: RecintoPublico) {
    val contexto = LocalContext.current
    val c = LocalV4.current
    var sinApp by remember { mutableStateOf(false) }
    val flecha: @Composable () -> Unit = { V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp) }
    V4Tarjeta(Modifier.fillMaxWidth()) {
        V4Fila(
            "Cómo llegar", subtitulo = r.direccion ?: r.ciudad, modulo = "como_llegar",
            onClick = { abrirMapaDelRecinto(contexto, r) }, fin = { flecha() },
        )
        r.horarioTaquilla?.let { V4Fila("Taquilla del recinto", subtitulo = it, modulo = "taquilla", conLinea = true) }
        r.telefono?.let { tel ->
            V4Fila("Llamar", subtitulo = tel, modulo = "soporte", conLinea = true, onClick = { sinApp = !marcar(contexto, tel) }, fin = { flecha() })
        }
        r.sitio?.let { url ->
            V4Fila("Sitio del recinto", subtitulo = Uri.parse(url).host, modulo = "recintos", conLinea = true, onClick = { sinApp = !abrirEnlace(contexto, url) }, fin = { flecha() })
        }
    }
    if (sinApp) V4AvisoDeTono("No encontramos una app para abrirlo en este aparato.", V4Tono.Atencion, Modifier.padding(top = 12.dp))
    r.descripcion?.let {
        Column(Modifier.padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
            V4Seccion("Sobre el recinto")
            Text(it, color = c.tx2, style = V4Letra.Body)
        }
    }
}

/** Con coordenadas, el punto exacto con su nombre; sin ellas, la dirección escrita. */
private fun abrirMapaDelRecinto(contexto: Context, r: RecintoPublico) {
    if (r.lat != null && r.lng != null) {
        val punto = "${r.lat},${r.lng}"
        if (abrirEnlace(contexto, "geo:$punto?q=$punto(${Uri.encode(r.nombre)})")) return
    }
    abrirEnMapa(contexto, r.lugarEnMapa)
}

private fun marcar(contexto: Context, telefono: String): Boolean = runCatching {
    contexto.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(telefono))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}.isSuccess

/** El recinto en 3D a pantalla completa, con el mapa que ya trae la ficha de su próximo evento. */
@Composable
private fun RecintoEn3D(api: ApiClient, recinto: RecintoPublico, mapaJson: String?, onCerrar: () -> Unit) {
    val contexto = LocalContext.current
    var intento by remember { mutableIntStateOf(0) }
    var datos by remember { mutableStateOf<DatosVisor3D?>(null) }
    var fallo by remember { mutableStateOf(false) }
    // El plano ya no está publicado (404): reintentar no lo trae.
    var sinPlano by remember { mutableStateOf(false) }
    val eventoSlug = recinto.eventoDel3D
    val plano = recinto.planoSinEvento
    LaunchedEffect(eventoSlug, plano, intento) {
        fallo = false
        sinPlano = false
        try {
            val json = mapaJson ?: bajarMapa(api, contexto, recinto)?.let { withContext(Dispatchers.Default) { it.toString() } }
            if (json.isNullOrBlank()) fallo = true
            else datos = DatosVisor3D(seatMapJson = json, calidad = calidadDelTelefono(contexto))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (eventoSlug == null && (e as? ApiException)?.code == 404) sinPlano = true else fallo = true
        }
    }
    BackHandler(onBack = onCerrar)
    V4Tema(columna = false) {
        Box(Modifier.fillMaxSize().background(LocalV4.current.bg).statusBarsPadding().navigationBarsPadding()) {
            val listo = datos
            when {
                listo != null -> Visor3D(datos = listo, modifier = Modifier.fillMaxSize(), conCapas = false)
                sinPlano -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    V4Estado(V4Gl.MapTrifoldFill, "El plano no está disponible", "Este recinto todavía no lo publica.")
                }
                fallo -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    V4Estado(V4Gl.CubeFill, "No pudimos abrir el 3D", "Revisa tu conexión e inténtalo de nuevo.", boton = "Reintentar", onBoton = { intento++ })
                }
                else -> CircularProgressIndicator(Modifier.align(Alignment.Center), color = LocalV4.current.tx)
            }
            V4BotonIcono(V4Gl.X, "Cerrar", onCerrar, Modifier.align(Alignment.TopStart).padding(12.dp))
        }
    }
}
