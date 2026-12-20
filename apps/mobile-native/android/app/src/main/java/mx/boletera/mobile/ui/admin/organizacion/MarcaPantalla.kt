package mx.boletera.mobile.ui.admin.organizacion

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
import kotlinx.coroutines.launch
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.AdminOrganizacionApi
import mx.boletera.mobile.data.COLORES_SUGERIDOS
import mx.boletera.mobile.data.FormaDeMarca
import mx.boletera.mobile.data.MAXIMO_SUBTITULO
import mx.boletera.mobile.data.MAXIMO_TITULAR
import mx.boletera.mobile.data.MarcaLeida
import mx.boletera.mobile.data.SUBTITULO_POR_OMISION
import mx.boletera.mobile.data.TITULAR_POR_OMISION
import mx.boletera.mobile.data.VistaPreviaDeTienda
import mx.boletera.mobile.data.cambiosDeMarca
import mx.boletera.mobile.data.formaDeMarca
import mx.boletera.mobile.data.normalizarColor
import mx.boletera.mobile.data.resumenDeCambios
import mx.boletera.mobile.data.validarMarca
import mx.boletera.mobile.data.vistaPrevia
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EstadoError
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.eventos.CampoDeTextoLargo
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comprador.contrasteRelativo
import mx.boletera.mobile.ui.comprador.urlImagen
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio

/**
 * «Marca y tienda»: la vista previa de la tienda arriba, que cambia mientras se escribe, y debajo la identidad (color, logo y dirección),
 * los textos de la portada y los datos de la organización. Un solo «Guardar» que manda solo lo que cambió, cada parte a su ruta.
 * Para el comprador hoy cambian el color principal, el titular, el subtítulo y el WhatsApp; el correo y el PDF de boletos llevan la
 * marca de Black Ticket. El logo es un enlace: el servidor no tiene ruta para subir archivos de la organización.
 */
@Composable
internal fun MarcaPantalla(
    api: AdminOrganizacionApi,
    orgId: String,
    propiaId: String?,
    orgNombre: String?,
    selector: (@Composable () -> Unit)?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("marca-$orgId", 0L, alSinSesion) { api.marca(orgId, propiaId) }
    val accion = rememberAccionEnHoja(alSinSesion, orgId)

    when (val e = carga.estado) {
        EstadoCarga.Cargando -> PantallaDeOrganizacion("Marca y tienda", orgNombre, onCerrar) {
            selector?.invoke()
            Esqueleto(Modifier.fillMaxWidth().height(260.dp), RoundedCornerShape(Radio.Tarjeta))
            Esqueleto(Modifier.fillMaxWidth().height(180.dp), RoundedCornerShape(Radio.Tarjeta))
        }
        is EstadoCarga.Fallo -> PantallaDeOrganizacion("Marca y tienda", orgNombre, onCerrar) {
            selector?.invoke()
            EstadoError(e.error, alReintentar = { alcance.launch { carga.cargar() } })
        }
        is EstadoCarga.Listo -> MarcaEditor(
            m = e.dato,
            orgNombre = orgNombre,
            selector = selector,
            accion = accion,
            onCerrar = onCerrar,
            guardar = { original, forma ->
                alcance.launch {
                    val cambios = cambiosDeMarca(original, forma)
                    val bien = accion.correr(resumenDeCambios(cambios)) { api.guardarMarca(orgId, propiaId, original, forma) }
                    // También tras un fallo a medias: lo que sí quedó guardado se tiene que ver.
                    carga.cargar()
                    bien
                }
            },
        )
    }
}

@Composable
private fun MarcaEditor(
    m: MarcaLeida,
    orgNombre: String?,
    selector: (@Composable () -> Unit)?,
    accion: AccionEnHoja,
    onCerrar: () -> Unit,
    guardar: (MarcaLeida, FormaDeMarca) -> Unit,
) {
    val piel = LocalPiel.current
    var f by remember(m) { mutableStateOf(formaDeMarca(m)) }
    var intentado by remember(m) { mutableStateOf(false) }
    var confirmaDireccion by remember(m) { mutableStateOf(false) }
    val errores = validarMarca(f)
    val cambios = cambiosDeMarca(m, f)
    // Solo avisa si ya había una dirección que se va a cambiar o quitar: la primera vez no rompe ningún enlace.
    val cambiaLaDireccion = !m.tema.subdominio.isNullOrBlank() && f.subdominio.trim().lowercase() != m.tema.subdominio

    val intentarGuardar = {
        intentado = true
        if (errores.isEmpty() && cambios.hay) {
            if (cambiaLaDireccion) confirmaDireccion = true else guardar(m, f)
        }
    }

    PantallaDeOrganizacion(
        titulo = "Marca y tienda",
        subtitulo = orgNombre,
        onAtras = onCerrar,
        pie = {
            MensajesDeAccion(accion)
            BotonBT(
                if (cambios.hay) "Guardar cambios" else "Sin cambios por guardar",
                intentarGuardar,
                habilitado = cambios.hay && !accion.trabajando,
                cargando = accion.trabajando,
            )
        },
    ) {
        selector?.invoke()
        VistaPreviaDeTiendaUi(vistaPrevia(f, m.contenido.primeraFoto))

        SeccionDeMarca("Identidad")
        Texto("Color principal", tam = 14.sp, color = piel.tintaSuave)
        PaletaDeColores(actual = normalizarColor(f.color), onElegir = { f = f.copy(color = it) })
        CampoBT(
            f.color, { f = f.copy(color = it) }, "Otro color (#RRGGBB)",
            error = errores["color"].takeIf { intentado || f.color.length >= 7 },
            alPerderEnfoque = { normalizarColor(f.color)?.let { f = f.copy(color = it) } },
            relleno = false,
        )
        CampoBT(
            f.logo, { f = f.copy(logo = it) }, "Logo (enlace de la imagen)",
            error = errores["logo"].takeIf { intentado || f.logo.isNotBlank() },
            ayuda = "Pega el enlace https:// de tu logo. Subir un archivo desde el teléfono llegará cuando el servidor lo permita.",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Uri),
            relleno = false,
        )
        CampoBT(
            f.subdominio, { f = f.copy(subdominio = it.lowercase()) }, "Dirección de tu tienda",
            error = errores["subdominio"].takeIf { intentado || f.subdominio.isNotBlank() },
            ayuda = "El nombre de tu tienda en la dirección web: de 3 a 40 letras minúsculas, números o guiones.",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Uri),
            relleno = false,
        )

        SeccionDeMarca("Textos de la portada")
        CampoBT(
            f.titular, { f = f.copy(titular = it) }, "Titular",
            error = errores["titular"],
            ayuda = "${f.titular.trim().length}/$MAXIMO_TITULAR. Vacío: la tienda dice «$TITULAR_POR_OMISION».",
            relleno = false,
        )
        CampoDeTextoLargo(
            f.subtitulo, { f = f.copy(subtitulo = it) }, "Subtítulo",
            error = errores["subtitulo"],
            ayuda = "${f.subtitulo.trim().length}/$MAXIMO_SUBTITULO. Vacío: la tienda usa su texto de siempre.",
            lineasMinimas = 3,
            lineasMaximas = 5,
        )
        CampoBT(
            f.whatsapp, { f = f.copy(whatsapp = it) }, "WhatsApp de atención",
            error = errores["whatsapp"],
            ayuda = "Tu comprador te escribe desde la tienda y la app. Vacío: no sale el botón.",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Phone),
            relleno = false,
        )

        SeccionDeMarca("Datos de la organización")
        CampoBT(f.nombre, { f = f.copy(nombre = it) }, "Nombre", error = errores["nombre"].takeIf { intentado || f.nombre.isBlank() }, relleno = false)
        CampoDeTextoLargo(
            f.descripcion, { f = f.copy(descripcion = it) }, "Descripción",
            error = errores["descripcion"],
            lineasMinimas = 3,
            lineasMaximas = 6,
            maximoDeLetras = 500,
        )
        CampoBT(
            f.sitio, { f = f.copy(sitio = it) }, "Sitio web",
            error = errores["sitio"],
            teclado = KeyboardOptions(keyboardType = KeyboardType.Uri),
            relleno = false,
        )
        CampoBT(
            f.correo, { f = f.copy(correo = it) }, "Correo de contacto",
            error = errores["correo"],
            teclado = KeyboardOptions(keyboardType = KeyboardType.Email),
            relleno = false,
        )
        CampoBT(
            f.telefono, { f = f.copy(telefono = it) }, "Teléfono",
            error = errores["telefono"],
            teclado = KeyboardOptions(keyboardType = KeyboardType.Phone),
            relleno = false,
        )
        Texto("Las comisiones y los cobros los fija Black Ticket: no se cambian desde aquí.", tam = 14.sp, color = piel.tintaSuave)
        Spacer(Modifier.height(Esp.S))
    }

    if (confirmaDireccion) {
        ConfirmacionBT(
            titulo = "¿Cambiar la dirección de tu tienda?",
            mensaje = "Los enlaces que ya compartiste con la dirección anterior dejan de funcionar. Los boletos ya vendidos no cambian.",
            textoAccion = "Sí, cambiar la dirección",
            peligro = true,
            onConfirmar = { confirmaDireccion = false; guardar(m, f) },
            onCancelar = { confirmaDireccion = false },
        )
    }
}

@Composable
private fun SeccionDeMarca(titulo: String) {
    val piel = LocalPiel.current
    Texto(titulo, tam = 20.sp, peso = FontWeight.SemiBold, color = piel.tinta, modifier = Modifier.padding(top = Esp.S))
}

/** El color de la marca como `Color`; si no es un `#RRGGBB` válido, el negro de la casa. */
internal fun colorDeMarca(hex: String): Color = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(Color.Black)

/** Negro o blanco, el que más contraste dé sobre `fondo`. */
internal fun textoSobre(fondo: Color): Color = if (contrasteRelativo(Color.White, fondo) >= contrasteRelativo(Color.Black, fondo)) Color.White else Color.Black

/** Los colores sugeridos, de cuatro en cuatro; el elegido lleva una palomita. */
@Composable
private fun PaletaDeColores(actual: String?, onElegir: (String) -> Unit) {
    val piel = LocalPiel.current
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        COLORES_SUGERIDOS.chunked(4).forEach { fila ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                fila.forEach { (nombre, hex) ->
                    val color = remember(hex) { colorDeMarca(hex) }
                    val elegido = actual == hex
                    Box(
                        Modifier
                            .weight(1f)
                            .heightIn(min = 56.dp)
                            .clip(RoundedCornerShape(Radio.Campo))
                            .background(color)
                            .border(BorderStroke(if (elegido) 3.dp else 1.dp, if (elegido) piel.tinta else piel.borde), RoundedCornerShape(Radio.Campo))
                            .semantics { contentDescription = if (elegido) "$nombre, elegido" else nombre }
                            .clickable(role = Role.RadioButton, onClickLabel = "Elegir $nombre") { onElegir(hex) },
                        contentAlignment = Alignment.Center,
                    ) {
                        if (elegido) Icon(Ph.Check, contentDescription = null, tint = textoSobre(color), modifier = Modifier.size(24.dp))
                        else Texto(nombre, tam = 14.sp, color = textoSobre(color), maxLineas = 1)
                    }
                }
            }
        }
    }
}

/**
 * La tienda a escala de teléfono: barra con logo y nombre, portada con titular, subtítulo y botón del color elegido, y el WhatsApp si hay.
 * Se arma con lo escrito (no con lo guardado), así que cambia al teclear. Es una vista aproximada: no carga la tienda de verdad.
 */
@Composable
internal fun VistaPreviaDeTiendaUi(v: VistaPreviaDeTienda) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val color = remember(v.color) { colorDeMarca(v.color) }
    val sobreColor = remember(color) { textoSobre(color) }
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val urlLogo = remember(v.logo) { urlImagen(v.logo, BuildConfig.WEB_BASE_URL, 96) }
    val urlFoto = remember(v.foto) { urlImagen(v.foto, BuildConfig.WEB_BASE_URL, 720) }

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Texto("Así se ve tu tienda", tam = 14.sp, color = piel.tintaSuave)
        Column(
            Modifier
                .fillMaxWidth()
                .clip(forma)
                .border(1.dp, piel.borde, forma)
                .background(Color.White)
                .semantics { contentDescription = "Vista previa de la tienda: ${v.titular}. ${v.subtitulo}" },
        ) {
            // Barra: logo y nombre.
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = Esp.M),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                Box(Modifier.size(32.dp).clip(CircleShape).background(color), contentAlignment = Alignment.Center) {
                    Texto(v.nombre.take(1).uppercase(), tam = 14.sp, peso = FontWeight.Bold, color = sobreColor)
                    if (urlLogo != null) {
                        AsyncImage(
                            model = remember(urlLogo) { ImageRequest.Builder(contexto).data(urlLogo).crossfade(150).build() },
                            contentDescription = null,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize().background(Color.White),
                        )
                    }
                }
                Texto(v.nombre, Modifier.weight(1f), peso = FontWeight.SemiBold, color = Color.Black, maxLineas = 1)
                Texto("Entrar", tam = 14.sp, peso = FontWeight.SemiBold, color = color)
            }
            // Portada.
            Box(Modifier.fillMaxWidth().heightIn(min = 208.dp).background(Color.Black.copy(alpha = 0.88f))) {
                if (urlFoto != null) {
                    AsyncImage(
                        model = remember(urlFoto) { ImageRequest.Builder(contexto).data(urlFoto).crossfade(150).build() },
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.matchParentSize(),
                    )
                }
                Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.30f), Color.Black.copy(alpha = 0.82f)))))
                Column(Modifier.padding(Esp.M).align(Alignment.BottomStart), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    Texto(v.titular, tam = 24.sp, peso = FontWeight.Bold, color = Color.White, maxLineas = 3)
                    Texto(v.subtitulo, tam = 14.sp, color = Color.White.copy(alpha = 0.92f), maxLineas = 3)
                    Box(
                        Modifier.clip(RoundedCornerShape(50)).background(color).heightIn(min = 44.dp).padding(horizontal = Esp.L),
                        contentAlignment = Alignment.Center,
                    ) {
                        Texto("Ver eventos", peso = FontWeight.Bold, color = sobreColor, maxLineas = 1)
                    }
                }
            }
            if (v.whatsapp != null) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = Esp.M),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    Icon(Ph.ChatCircle, contentDescription = null, tint = Color.Black, modifier = Modifier.size(20.dp))
                    Texto("Atención por WhatsApp · ${v.whatsapp}", tam = 14.sp, color = Color.Black, maxLineas = 1)
                }
            }
        }
        Texto(
            "Vista aproximada. Hoy el comprador ve el color, el titular, el subtítulo y el WhatsApp; el correo y el PDF de boletos llevan la marca de Black Ticket.",
            tam = 14.sp,
            color = piel.tintaSuave,
        )
    }
}
