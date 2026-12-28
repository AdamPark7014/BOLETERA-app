package mx.boletera.mobile.ui.admin.organizacion

import mx.boletera.mobile.ui.v4.v4Degradado
import androidx.compose.ui.graphics.Color
import mx.boletera.mobile.ui.v4.sinPuntoAlInicio
import mx.boletera.mobile.ui.comprador.letraGrande
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
import kotlinx.coroutines.launch
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.AdminOrganizacionApi
import mx.boletera.mobile.data.ArtistaAdmin
import mx.boletera.mobile.data.FormaDeArtista
import mx.boletera.mobile.data.filtrarArtistas
import mx.boletera.mobile.data.formaDeArtista
import mx.boletera.mobile.data.puedeEditarArtistas
import mx.boletera.mobile.data.validarArtista
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EstadoError
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.eventos.CampoDeTextoLargo
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comprador.urlImagen
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.V4CampoBusqueda
import mx.boletera.mobile.ui.v4.V4Estado
import mx.boletera.mobile.ui.v4.V4Gl

/**
 * El catálogo de artistas de la organización: buscar, dar de alta, cambiar y borrar a quien no está en ningún evento. Es lo que se elige
 * después en «Editar evento › Artistas». La gerencia de recinto lo lee; solo quien administra lo cambia (el API también lo exige).
 * La foto se elige de la galería o se pega como enlace.
 */
@Composable
internal fun ArtistasPantalla(
    api: AdminOrganizacionApi,
    rol: String?,
    orgNombre: String?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val puedeEditar = puedeEditarArtistas(rol)
    val carga = rememberCarga("artistas", 0L, alSinSesion, recordar = true) { api.artistas() }
    var busqueda by remember { mutableStateOf("") }
    // `nuevo` = hoja de alta; un id = hoja de ese artista.
    var hoja by remember { mutableStateOf<String?>(null) }

    PantallaDeOrganizacion(
        titulo = "Artistas",
        subtitulo = orgNombre,
        onAtras = onCerrar,
        pie = if (puedeEditar) ({ BotonBT("Nuevo artista", { hoja = NUEVO }, icono = Ph.Plus) }) else null,
    ) {
        when (val e = carga.estado) {
            EstadoCarga.Cargando -> {
                Esqueleto(Modifier.fillMaxWidth().height(56.dp), RoundedCornerShape(Radio.Campo))
                Esqueleto(Modifier.fillMaxWidth().height(240.dp), RoundedCornerShape(Radio.Tarjeta))
            }
            is EstadoCarga.Fallo -> EstadoError(e.error, alReintentar = { alcance.launch { carga.cargar() } })
            is EstadoCarga.Listo -> {
                val todos = e.dato
                if (todos.isEmpty()) {
                    V4Estado(glifo = V4Gl.Ticket, titulo = "Todavía no hay artistas", detalle = "Los que agregues salen en el cartel de tus eventos.", modulo = "musica")
                } else {
                    V4CampoBusqueda(busqueda, { busqueda = it }, "Buscar por nombre o género")
                    val vistos = filtrarArtistas(todos, busqueda)
                    if (vistos.isEmpty()) Texto("Ningún artista se llama así.", color = piel.tintaSuave)
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(Radio.Tarjeta)).background(piel.superficie)) {
                        vistos.forEachIndexed { i, a ->
                            FilaDeArtista(a, onClick = { hoja = a.id })
                            if (i < vistos.lastIndex) Box(Modifier.fillMaxWidth().padding(start = 76.dp).height(1.dp).background(piel.borde))
                        }
                    }
                }
            }
        }
    }

    val abierta = hoja
    if (abierta != null) {
        val lista = (carga.estado as? EstadoCarga.Listo)?.dato.orEmpty()
        val artista = if (abierta == NUEVO) null else lista.firstOrNull { it.id == abierta }
        if (abierta == NUEVO || artista != null) {
            HojaDeArtista(
                api = api,
                artista = artista,
                puedeEditar = puedeEditar,
                alSinSesion = alSinSesion,
                alCambiar = { alcance.launch { carga.cargar() } },
                onCerrar = { hoja = null },
            )
        }
    }
}

private const val NUEVO = "nuevo"

@Composable
private fun FilaDeArtista(a: ArtistaAdmin, onClick: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .clickable(role = Role.Button, onClickLabel = "Abrir a ${a.nombre}", onClick = onClick)
            .padding(horizontal = Esp.M, vertical = Esp.S),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Esp.M),
    ) {
        ImagenRedonda(a.imagen, a.nombre, 48.dp)
        Column(Modifier.weight(1f)) {
            val renglones = if (letraGrande()) 3 else 1
            Texto(a.nombre, peso = FontWeight.SemiBold, maxLineas = renglones)
            Texto(a.resumen.sinPuntoAlInicio(), tam = 14.sp, color = piel.tintaSuave, maxLineas = renglones)
        }
    }
}

/** Una foto redonda cargada con la caché de Coil; si no hay o no llega, la inicial sobre el color de Artistas. Es decorativa para TalkBack. */
@Composable
internal fun ImagenRedonda(url: String?, nombre: String, tamano: Dp) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val final = remember(url, tamano) { urlImagen(url, BuildConfig.WEB_BASE_URL, 192) }
    Box(
        Modifier.size(tamano).clip(CircleShape).background(v4Degradado("arte")).border(1.dp, piel.borde, CircleShape).clearAndSetSemantics { },
        contentAlignment = Alignment.Center,
    ) {
        Texto(nombre.trim().take(1).uppercase().ifBlank { "·" }, tam = (tamano.value * 0.4f).sp, peso = FontWeight.Bold, color = Color.White)
        if (final != null) {
            AsyncImage(
                model = remember(final) { ImageRequest.Builder(contexto).data(final).crossfade(150).build() },
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

@Composable
private fun HojaDeArtista(
    api: AdminOrganizacionApi,
    artista: ArtistaAdmin?,
    puedeEditar: Boolean,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, artista?.id ?: NUEVO)
    val fInicial = remember(artista?.id) { artista?.let { formaDeArtista(it) } ?: FormaDeArtista() }
    var f by remember(artista?.id) { mutableStateOf(fInicial) }
    var intentado by remember(artista?.id) { mutableStateOf(false) }
    var borrando by remember(artista?.id) { mutableStateOf(false) }
    val errores = validarArtista(f)
    val editable = puedeEditar

    HojaDeGestion(
        titulo = artista?.nombre ?: "Nuevo artista",
        subtitulo = artista?.resumen,
        onCerrar = onCerrar,
        textoCerrar = if (editable) null else "Listo",
        conCambios = editable && f != fInicial,
        fija = if (editable) ({
            MensajesDeAccion(accion)
            BotonBT(
                if (artista == null) "Dar de alta" else "Guardar cambios",
                {
                    intentado = true
                    if (errores.isEmpty()) {
                        alcance.launch {
                            val bien = accion.correr(if (artista == null) "Artista dado de alta." else "Artista guardado.") {
                                if (artista == null) api.crearArtista(f) else api.editarArtista(artista, f)
                            }
                            if (bien) {
                                alCambiar()
                                if (artista == null) onCerrar()
                            }
                        }
                    }
                },
                habilitado = !accion.trabajando,
                cargando = accion.trabajando,
            )
        }) else null,
    ) {
        if (!editable) MensajesDeAccion(accion)
        if (artista != null) ImagenRedonda(f.imagen.ifBlank { artista.imagen }, artista.nombre, 72.dp)
        CampoBT(f.nombre, { f = f.copy(nombre = it) }, "Nombre", error = errores["nombre"].takeIf { intentado }, habilitado = editable, relleno = false)
        CampoBT(f.genero, { f = f.copy(genero = it) }, "Género", error = errores["genero"], habilitado = editable, relleno = false)
        CampoDeTextoLargo(f.bio, { f = f.copy(bio = it) }, "Biografía", error = errores["bio"], lineasMinimas = 3, lineasMaximas = 6, maximoDeLetras = 2000)
        if (editable) ImagenDeFicha(f.imagen, "artista", "Elegir foto", api, accion) { f = f.copy(imagen = it) }
        if (!esImagenSubida(f.imagen)) CampoBT(
            f.imagen, { f = f.copy(imagen = it) }, "Enlace de la foto",
            error = errores["imagen"],
            teclado = KeyboardOptions(keyboardType = KeyboardType.Uri),
            habilitado = editable,
            relleno = false,
        )
        CampoBT(f.instagram, { f = f.copy(instagram = it) }, "Instagram", error = errores["instagram"], habilitado = editable, relleno = false)
        CampoBT(
            f.sitio, { f = f.copy(sitio = it) }, "Sitio web",
            error = errores["sitio"],
            teclado = KeyboardOptions(keyboardType = KeyboardType.Uri),
            habilitado = editable,
            relleno = false,
        )
        CampoBT(
            f.spotify, { f = f.copy(spotify = it) }, "Spotify",
            error = errores["spotify"],
            teclado = KeyboardOptions(keyboardType = KeyboardType.Uri),
            habilitado = editable,
            relleno = false,
        )
        if (editable && artista != null) {
            if (artista.sePuedeBorrar) {
                BotonBT("Borrar artista", { borrando = true }, estilo = EstiloBoton.Texto, peligro = true, habilitado = !accion.trabajando)
            } else {
                Texto(
                    "Está en ${artista.eventos} ${if (artista.eventos == 1) "evento" else "eventos"}: quítalo de ellos en «Editar evento › Artistas» antes de borrarlo.",
                    tam = 14.sp,
                    color = piel.tintaSuave,
                )
            }
        }
    }

    if (borrando && artista != null) {
        ConfirmacionBT(
            titulo = "¿Borrar a ${artista.nombre}?",
            mensaje = "Se borra del catálogo y no se puede deshacer. Su página pública deja de existir.",
            textoAccion = "Sí, borrar",
            peligro = true,
            onConfirmar = {
                borrando = false
                alcance.launch {
                    if (accion.correr { api.borrarArtista(artista.id) }) {
                        alCambiar()
                        onCerrar()
                    }
                }
            },
            onCancelar = { borrando = false },
        )
    }
}
