package mx.boletera.mobile.ui.comprador

import mx.boletera.mobile.data.Aparato
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.colorDePerfil
import mx.boletera.mobile.ui.descripcionDePerfil
import mx.boletera.mobile.ui.iconoDePerfil
import mx.boletera.mobile.ui.comun.AcentoBT
import mx.boletera.mobile.ui.comun.Apariencia
import mx.boletera.mobile.ui.comun.AvatarBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.abrirLegal
import mx.boletera.mobile.ui.comun.abrirWhatsApp
import mx.boletera.mobile.ui.comun.escribirCorreo
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.peligroLegible
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.formatoCelular

/*
 * Perfil del comprador (SISTEMA-V2): identidad primero. Un avatar con aro dorado, el nombre a 24 Bold, el correo y
 * «Miembro desde»; luego tres accesos con su cifra (Boletos, Abonos, Reventa) y, debajo, lo demás en grupos chicos.
 * «Cerrar sesión» es un texto al final y «Eliminar mi cuenta» un enlace discreto: ninguno compite con lo de todos los días.
 * Es solo del comprador; los otros cuatro perfiles siguen con `PerfilEquipoScreen`.
 */

/** Los colores de los círculos de ícono de las filas: cada grupo tiene el suyo, ninguno es gris. */
private object Acentos {
    val Dorado = AcentoBT.Dorado
    val Azul = AcentoBT.Azul
    val Verde = AcentoBT.Verde
    val Violeta = AcentoBT.Violeta
    val Coral = AcentoBT.Coral
    val Cian = AcentoBT.Turquesa
}

/** Seis colores sobrios para el avatar; el de cada persona sale de su nombre (`semillaDeAvatar`). */
private val COLORES_DE_AVATAR = AcentoBT.Avatares

/** Un acceso rápido del Perfil: ícono, cifra (si se conoce) y nombre. */
private data class Acceso(val icono: ImageVector, val color: Color, val cifra: Int?, val nombre: String, val descripcion: String, val onClick: () -> Unit)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PerfilCompradorScreen(
    nombre: String?,
    correo: String?,
    creadaIso: String?,
    celular: String?,
    metodoDeAcceso: String?,
    boletosProximos: Int,
    abonos: Int?,
    /** Eventos guardados con el corazón; null = todavía no llega la cuenta (la fila no pone cifra). */
    guardados: Int?,
    ventasActivas: Int,
    hayPuntosDeVenta: Boolean,
    onBoletos: () -> Unit,
    onAbonos: () -> Unit,
    onReventa: () -> Unit,
    onGuardados: () -> Unit,
    onMisCompras: () -> Unit,
    onTransferencias: () -> Unit,
    onDatos: () -> Unit,
    onPuntosDeVenta: () -> Unit,
    onAjustes: () -> Unit,
    onAcercaDe: () -> Unit,
    onSalir: () -> Unit,
    onEliminar: () -> Unit,
    /**
     * Las demás interfaces a las que esta cuenta puede entrar (equipo: Admin, Taquilla, Puerta…). Vacía en una cuenta
     * de comprador. Una cuenta del equipo que entra a Comprador necesita aquí la salida de vuelta a su trabajo.
     */
    perfilesDeTrabajo: List<Perfil> = emptyList(),
    onCambiarPerfil: (Perfil) -> Unit = {},
    /** Falso en cuentas del equipo: no se borran solas desde aquí (las gobierna el administrador). */
    puedeEliminarCuenta: Boolean = true,
    /** Abre un evento por su slug (desde «De quienes sigues» y «Tus avisos de venta»). Sin esto las tarjetas se ven pero no abren. */
    onAbrirEvento: ((slug: String) -> Unit)? = null,
    onMembresia: () -> Unit = {},
    onPagoDeMembresia: (publicId: String) -> Unit = {},
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    var verSalir by rememberSaveable { mutableStateOf(false) }
    // Ayuda y Legal viven en el pie y se abren con un toque; cerradas no ocupan la pantalla.
    var verAyuda by rememberSaveable { mutableStateOf(false) }
    var verLegal by rememberSaveable { mutableStateOf(false) }
    val lista = rememberLazyListState()
    val pliegue = fraccionDePliegue(lista)
    val colorAvatar = COLORES_DE_AVATAR[semillaDeAvatar(nombre, correo)]
    val desde = remember(creadaIso) { miembroDesde(creadaIso) }
    val margen = Adaptable.Margen

    Column(Modifier.fillMaxSize().background(Marca.Fondo), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = Adaptable.AnchoForma).fillMaxSize()) {
            BarraPlegable("Perfil", pliegue) {
                IconButton(onClick = onAjustes) {
                    Icon(Ph.Gear, contentDescription = "Ajustes", tint = Marca.DoradoSuave)
                }
            }
            LazyColumn(state = lista, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = Esp.XL)) {
                item(key = "titulo") { TituloGrande("Perfil", pliegue) }
                item(key = "identidad") {
                    Identidad(nombre, correo, desde, colorAvatar, Modifier.padding(horizontal = margen).padding(top = Esp.M))
                }
                if (perfilesDeTrabajo.isNotEmpty()) {
                    item(key = "modos") {
                        GrupoBT(
                            titulo = "Cambiar de perfil",
                            modifier = Modifier.padding(horizontal = margen).padding(top = Esp.L),
                            filas = (perfilesDeTrabajo + Perfil.COMPRADOR).map { p ->
                                val activo = p == Perfil.COMPRADOR
                                DatosFila(
                                    titulo = p.etiqueta,
                                    subtitulo = descripcionDePerfil(p),
                                    icono = iconoDePerfil(p),
                                    colorIcono = colorDePerfil(p, piel.oscura),
                                    marcada = activo,
                                    chevron = !activo,
                                    onClick = if (activo) null else ({ onCambiarPerfil(p) }),
                                )
                            },
                        )
                    }
                }
                item(key = "accesos") {
                    Column(Modifier.padding(horizontal = margen).padding(top = Esp.L)) {
                        Accesos(
                            listOf(
                                Acceso(Ph.Ticket, Acentos.Dorado, boletosProximos, "Boletos próximos", "Boletos próximos: $boletosProximos", onBoletos),
                                Acceso(Ph.IdentificationCard, Acentos.Azul, abonos, "Abonos", "Abonos: ${abonos ?: "ver"}", onAbonos),
                                Acceso(Ph.Tag, Acentos.Verde, ventasActivas, if (ventasActivas == 1) "Venta activa" else "Ventas activas", "Ventas activas: $ventasActivas", onReventa),
                            ),
                        )
                    }
                }
                item(key = "siguiendo") {
                    // Próximas fechas de lo que sigues y avisos de venta (me/follows, me/sale-alerts). No ocupa lugar si no hay nada.
                    SeccionSiguiendo(Modifier.padding(horizontal = margen).padding(top = Esp.L), onAbrirEvento)
                }
                item(key = "membresias") {
                    // Planes que la persona compró y su vigencia (memberships/mine). No ocupa lugar si no tiene ninguno.
                    SeccionMembresias(Modifier.padding(horizontal = margen).padding(top = Esp.L), onPagoDeMembresia, onMembresia)
                }
                item(key = "compras") {
                    val filas = buildList {
                        add(DatosFila("Mis compras", Ph.Receipt, subtitulo = "Recibos, reembolsos y facturas", chevron = true, colorIcono = Acentos.Azul, onClick = onMisCompras))
                        add(DatosFila("Transferencias", Ph.ArrowsLeftRight, subtitulo = "Aceptar un boleto o ver lo que mandaste", chevron = true, colorIcono = Acentos.Violeta, onClick = onTransferencias))
                        add(DatosFila("Guardados", Ph.Heart, valor = guardados?.takeIf { it > 0 }?.toString(), chevron = true, colorIcono = Acentos.Coral, onClick = onGuardados))
                        add(DatosFila("Mis ventas en reventa", Ph.Tag, valor = ventasActivas.takeIf { it > 0 }?.toString(), chevron = true, colorIcono = Acentos.Verde, onClick = onReventa))
                        add(DatosFila("Abonos de temporada", Ph.IdentificationCard, valor = abonos?.takeIf { it > 0 }?.toString(), chevron = true, colorIcono = Acentos.Dorado, onClick = onAbonos))
                    }
                    GrupoBT(titulo = "Compras", filas = filas, modifier = Modifier.padding(horizontal = margen).padding(top = Esp.L))
                }
                item(key = "cuenta") {
                    val filas = buildList {
                        add(
                            DatosFila(
                                "Datos y seguridad", Ph.ShieldCheck,
                                subtitulo = listOfNotNull("Acceso: ${descripcionDeAcceso(metodoDeAcceso)}", celular?.let { formatoCelular(it) }).joinToString(" · ").ifBlank { "Nombre, celular y contraseña" },
                                chevron = true, colorIcono = Acentos.Verde, onClick = onDatos,
                            ),
                        )
                        add(DatosFila("Recordatorios y avisos", Ph.Bell, subtitulo = "Un día y dos horas antes del evento", chevron = true, colorIcono = Acentos.Dorado, onClick = onAjustes))
                        add(DatosFila("Apariencia", Ph.Gear, valor = Apariencia.modoVisible(claroPorOmision = false, automaticoPorOmision = true).etiqueta, chevron = true, colorIcono = Acentos.Violeta, onClick = onAjustes))
                    }
                    GrupoBT(titulo = "Cuenta", filas = filas, modifier = Modifier.padding(horizontal = margen).padding(top = Esp.L))
                }
                if (verAyuda) {
                    item(key = "ayuda") {
                        val filas = buildList {
                            if (BuildConfig.SOPORTE_WHATSAPP.isNotBlank()) {
                                add(
                                    DatosFila(
                                        "Escribir por WhatsApp", Ph.ChatCircle, subtitulo = "Te respondemos en el día", colorIcono = Acentos.Verde,
                                        onClick = {
                                            abrirWhatsApp(
                                                contexto, BuildConfig.SOPORTE_WHATSAPP,
                                                "Hola, necesito ayuda con mi cuenta de Black Ticket${correo?.let { " ($it)" }.orEmpty()}.",
                                            )
                                        },
                                    ),
                                )
                            }
                            add(
                                DatosFila(
                                    "Escribir a soporte", Ph.EnvelopeSimple, subtitulo = "Te respondemos por correo", colorIcono = Acentos.Azul,
                                    onClick = {
                                        escribirCorreo(
                                            contexto, BuildConfig.SOPORTE_EMAIL, "Ayuda con Black Ticket",
                                            "Hola, necesito ayuda con mi cuenta${correo?.let { " ($it)" }.orEmpty()}.\n\n",
                                        )
                                    },
                                ),
                            )
                            if (hayPuntosDeVenta) {
                                add(DatosFila("Puntos de venta", Ph.MapPin, subtitulo = "Dónde comprar en persona", colorIcono = Acentos.Coral, onClick = onPuntosDeVenta))
                            }
                        }
                        GrupoBT(titulo = "Ayuda", filas = filas, modifier = Modifier.padding(horizontal = margen).padding(top = Esp.L))
                    }
                }
                if (verLegal) {
                    item(key = "legal") {
                        GrupoBT(
                            titulo = "Legal",
                            modifier = Modifier.padding(horizontal = margen).padding(top = Esp.L),
                            filas = listOf(
                                DatosFila("Términos de uso", Ph.FileText, colorIcono = Acentos.Cian, onClick = { abrirLegal(contexto, Legal.RUTA_TERMINOS) }),
                                DatosFila("Aviso de privacidad", Ph.ShieldCheck, colorIcono = Acentos.Verde, onClick = { abrirLegal(contexto, Legal.RUTA_PRIVACIDAD) }),
                                DatosFila("Acerca de Black Ticket", Ph.Info, colorIcono = Acentos.Dorado, onClick = onAcercaDe),
                            ),
                        )
                    }
                }
                item(key = "pie") {
                    Column(Modifier.fillMaxWidth().padding(horizontal = margen).padding(top = Esp.L), horizontalAlignment = Alignment.CenterHorizontally) {
                        // «Ayuda · Legal · Cerrar sesión» (maqueta 08): texto, ninguno compite con lo de todos los días. Ayuda y Legal abren su lista debajo.
                        FlowRow(horizontalArrangement = Arrangement.Center, verticalArrangement = Arrangement.Center) {
                            EnlaceDePie("Ayuda", abierto = verAyuda) { verAyuda = !verAyuda }
                            EnlaceDePie("Legal", abierto = verLegal) { verLegal = !verLegal }
                            EnlaceDePie("Cerrar sesión", abierto = null, peligro = true) { verSalir = true }
                        }
                        Spacer(Modifier.height(Esp.S))
                        Text(
                            "Black Ticket · versión ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
                            style = Tipo.Etiqueta.copy(fontSize = 12.sp),
                            color = piel.tintaSuave,
                            textAlign = TextAlign.Center,
                        )
                        if (puedeEliminarCuenta) {
                            // Borrar la cuenta no se toca por error al ir a «Cerrar sesión»: va aparte, debajo de la versión, con un
                            // hueco grande y sin icono ni relleno. Sigue a la vista (la tienda lo exige) pero lejos de lo cotidiano.
                            Spacer(Modifier.height(Esp.XXL))
                            Text(
                                "Eliminar mi cuenta",
                                style = Tipo.Secundario,
                                color = peligroLegible(),
                                modifier = Modifier
                                    .heightIn(min = 48.dp)
                                    .clip(RoundedCornerShape(Radio.Boton))
                                    .clickable(role = Role.Button, onClick = onEliminar)
                                    .padding(horizontal = Esp.M, vertical = 14.dp),
                            )
                        }
                    }
                }
            }
        }
    }

    if (verSalir) {
        ConfirmacionBT(
            titulo = "¿Cerrar sesión?",
            mensaje = "Saldrás de tu cuenta en este ${Aparato.nombre}. Para volver a entrar te mandamos un código a tu correo.",
            textoAccion = "Cerrar sesión",
            onConfirmar = { verSalir = false; onSalir() },
            onCancelar = { verSalir = false },
        )
    }
}

@Composable
private fun Etiqueta(texto: String) {
    Text(
        texto.uppercase(),
        style = Tipo.Etiqueta,
        color = LocalPiel.current.tintaSuave,
        modifier = Modifier.padding(start = Esp.M, bottom = Esp.S),
    )
}

/** Un enlace de texto del pie («Ayuda», «Legal», «Cerrar sesión»): 48 dp de alto, el rojo de peligro solo en «Cerrar sesión». */
@Composable
private fun EnlaceDePie(texto: String, abierto: Boolean?, peligro: Boolean = false, alTocar: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(Radio.Boton))
            .clickable(role = Role.Button, onClick = alTocar)
            .semantics { if (abierto != null) contentDescription = if (abierto) "$texto, abierto" else "$texto, cerrado" }
            .padding(horizontal = Esp.M),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(texto, style = Tipo.Cuerpo.seminegrita(), color = if (peligro) peligroLegible() else if (abierto == true) Marca.DoradoSuave else piel.tinta)
    }
}

/** Avatar de 72 con aro dorado, nombre a 24 Bold, correo y el chip «Miembro desde». Con letra muy grande se apila. */
@Composable
private fun Identidad(nombre: String?, correo: String?, desde: String?, color: Color, modifier: Modifier) {
    val piel = LocalPiel.current
    val apilado = LocalDensity.current.fontScale > 1.3f
    val avatar: @Composable () -> Unit = {
        Box(Modifier.size(84.dp).border(2.dp, Marca.Dorado, CircleShape).padding(5.dp)) {
            AvatarBT(inicialesDe(nombre, correo), color, Modifier.fillMaxSize(), tamano = 72.dp, tamanoLetra = 26.sp)
        }
    }
    val datos: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            Text(
                nombre?.takeIf { it.isNotBlank() } ?: "Tu cuenta",
                style = Tipo.Titulo.copy(fontSize = 24.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold),
                color = piel.tinta,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            correo?.let {
                Text(it, style = Tipo.Secundario, color = piel.tintaSuave, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = Esp.Mini))
            }
            desde?.let {
                Text(
                    "Miembro desde $it",
                    style = Tipo.Etiqueta.seminegrita(),
                    color = Marca.DoradoSuave,
                    modifier = Modifier
                        .padding(top = Esp.S + Esp.Mini)
                        .clip(RoundedCornerShape(Radio.Chip))
                        .background(Marca.Dorado.copy(alpha = 0.14f))
                        .border(BorderStroke(1.dp, Marca.Dorado.copy(alpha = 0.45f)), RoundedCornerShape(Radio.Chip))
                        .padding(horizontal = Esp.S + Esp.Mini, vertical = Esp.Mini + 2.dp),
                )
            }
        }
    }
    if (apilado) {
        Column(modifier) {
            avatar()
            Spacer(Modifier.height(Esp.S))
            datos(Modifier.fillMaxWidth())
        }
    } else {
        Row(modifier, verticalAlignment = Alignment.CenterVertically) {
            avatar()
            Spacer(Modifier.width(Esp.M))
            datos(Modifier.weight(1f))
        }
    }
}

/** Tres mosaicos con su cifra: cada uno con su color; con letra muy grande pasan a filas de ancho completo. */
@Composable
private fun Accesos(accesos: List<Acceso>) {
    val apilado = LocalDensity.current.fontScale > 1.3f
    if (apilado) {
        Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            accesos.forEach { Mosaico(it, Modifier.fillMaxWidth(), horizontal = true) }
        }
    } else {
        // Tres cifras en UNA tarjeta con filetes, no tres mosaicos de 150 dp: son atajos, y no deben pesar más que «Mi cuenta».
        val piel = LocalPiel.current
        val forma = RoundedCornerShape(Radio.Tarjeta)
        Row(
            Modifier.fillMaxWidth().height(IntrinsicSize.Min).clip(forma).background(piel.superficie).border(1.dp, piel.borde, forma),
        ) {
            accesos.forEachIndexed { i, a ->
                if (i > 0) Box(Modifier.width(1.dp).fillMaxHeight().background(piel.borde))
                CeldaDeAcceso(a, Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun CeldaDeAcceso(a: Acceso, modifier: Modifier) {
    val piel = LocalPiel.current
    Column(
        modifier
            .heightIn(min = 72.dp)
            .clickable(role = Role.Button, onClick = a.onClick)
            .semantics(mergeDescendants = true) { contentDescription = "${a.nombre}. ${a.descripcion}" }
            .padding(horizontal = Esp.S, vertical = Esp.S + Esp.Mini),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        // Sin cifra conocida (Abonos aún no se pide) va una flecha, no un hueco.
        if (a.cifra != null) {
            Text(a.cifra.toString(), style = Tipo.Titulo.tnum().negrita(), color = piel.tinta, maxLines = 1)
        } else {
            Icon(Ph.CaretRight, null, tint = piel.tintaSuave, modifier = Modifier.size(22.dp))
        }
        Text(a.nombre, style = Tipo.Etiqueta, color = piel.tintaSuave, maxLines = 2, textAlign = TextAlign.Center, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Mosaico(a: Acceso, modifier: Modifier, horizontal: Boolean) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val circulo: @Composable () -> Unit = {
        Box(Modifier.size(40.dp).background(a.color.copy(alpha = if (piel.oscura) 0.26f else 0.16f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(a.icono, contentDescription = null, tint = if (piel.oscura) Color.White.copy(alpha = 0.92f) else a.color, modifier = Modifier.size(22.dp))
        }
    }
    val cifra: @Composable () -> Unit = {
        Text(
            a.cifra?.toString() ?: "",
            style = Tipo.Grande.tnum().negrita(),
            color = piel.tinta,
            maxLines = 1,
        )
    }
    Box(
        modifier
            .clip(forma)
            .background(piel.superficie)
            .border(1.dp, piel.borde, forma)
            .clickable(role = Role.Button, onClick = a.onClick)
            .semantics(mergeDescendants = true) { contentDescription = "${a.nombre}. ${a.descripcion}" },
    ) {
        if (horizontal) {
            Row(Modifier.padding(Esp.M), verticalAlignment = Alignment.CenterVertically) {
                circulo()
                Spacer(Modifier.width(Esp.M))
                Text(a.nombre, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, modifier = Modifier.weight(1f))
                if (a.cifra != null) cifra() else Icon(Ph.CaretRight, null, tint = piel.tintaSuave, modifier = Modifier.size(20.dp))
            }
        } else {
            Column(Modifier.fillMaxWidth().padding(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                circulo()
                // Con la cifra desconocida (Abonos aún no se pide) el renglón de la cifra lleva una flecha, no un hueco.
                if (a.cifra != null) cifra() else Box(Modifier.height(32.dp), contentAlignment = Alignment.CenterStart) { Icon(Ph.CaretRight, null, tint = piel.tintaSuave, modifier = Modifier.size(20.dp)) }
                Text(a.nombre, style = Tipo.Secundario, color = piel.tintaSuave, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
