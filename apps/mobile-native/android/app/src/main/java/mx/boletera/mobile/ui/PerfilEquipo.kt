package mx.boletera.mobile.ui

import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.data.Aparato
import mx.boletera.mobile.ui.v4.v4Desplazable
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.data.nombreDeRol
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.ui.comun.Apariencia
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.EleccionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.ModoApariencia
import mx.boletera.mobile.ui.comun.OpcionHoja
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.TopBarBT
import mx.boletera.mobile.ui.comun.abrirLegal
import mx.boletera.mobile.ui.comun.abrirWhatsApp
import mx.boletera.mobile.ui.comun.escribirCorreo
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.comun.Ph

/** Ícono y color propios de cada interfaz: el mismo en el menú, el perfil y el cambio de interfaz. */
@Composable
fun iconoDePerfil(p: Perfil): ImageVector = when (p) {
    Perfil.COMPRADOR -> Ph.Ticket
    Perfil.ADMIN -> Ph.ChartLineUp
    Perfil.PROMOTOR -> Ph.ChartLine
    Perfil.TAQUILLA -> Ph.CashRegister
    Perfil.PUERTA -> Ph.Scan
}

/**
 * Matiz del perfil: SOLO el anillo del avatar, el mosaico del cambiador y la serie 1 de las gráficas (`BtPerfiles`).
 * `oscuro = true` pide el tono para fondo oscuro (Noche).
 */
fun colorDePerfil(p: Perfil, oscuro: Boolean = false): Color = when (p) {
    Perfil.COMPRADOR -> BtPerfiles.Comprador.de(oscuro)
    Perfil.ADMIN -> BtPerfiles.Admin.de(oscuro)
    Perfil.PROMOTOR -> BtPerfiles.Promotor.de(oscuro)
    Perfil.TAQUILLA -> BtPerfiles.Taquilla.de(oscuro)
    Perfil.PUERTA -> BtPerfiles.Puerta.de(oscuro)
}

fun descripcionDePerfil(p: Perfil): String = when (p) {
    Perfil.COMPRADOR -> "Cartelera y tus boletos"
    Perfil.ADMIN -> "Eventos, ventas y reportes"
    Perfil.PROMOTOR -> "Las ventas de tus eventos"
    Perfil.TAQUILLA -> "Vender y cobrar en ventanilla"
    Perfil.PUERTA -> "Escanear boletos en el acceso"
}

/** Ancho máximo del perfil: la columna de filas no pasa de aquí y se centra. */
private val ANCHO_MAXIMO_PERFIL = 640.dp

/** Una cifra del encabezado del perfil: «12» / «Boletos vendidos». Cada perfil pasa las suyas (hasta tres). */
data class CifraPerfil(val valor: String, val etiqueta: String)

/** Grupo de filas propio de un perfil (por ejemplo «Compras» en el comprador). Va después de «Cambiar de perfil». */
data class GrupoPerfil(val titulo: String?, val filas: List<DatosFila>)

/**
 * Perfil: lo comparten los cinco perfiles para que se vea y se sienta igual.
 *
 * De arriba abajo: título «Perfil», encabezado alineado a la izquierda (avatar con iniciales del
 * NOMBRE, nombre a 24 sp, correo; el equipo ve además su rol en español, el comprador no), las
 * tres cifras del perfil, «Cambiar de perfil», los grupos propios del perfil, Mi cuenta
 * (celular, Apariencia y «Eliminar mi cuenta»), Ayuda, Legal, «Cerrar sesión» y la versión.
 *
 * Qué pasa con cada acción:
 *  - Cerrar sesión pide confirmación en una hoja inferior.
 *  - Eliminar mi cuenta son dos pasos: la explicación y luego `EliminarCuentaHoja` (contraseña, o Google si la
 *    cuenta no tiene contraseña; lista de boletos que se pierden si hay). Llama a `DELETE /auth/me` y, al
 *    terminar, borra lo del teléfono y sale con `onSalir` (la app lo lee como «Tu cuenta se eliminó»).
 *  - Apariencia (Automática / Clara / Oscura) solo cambia algo en el Admin, que es el único con piel
 *    clara y oscura; en los demás perfiles la fila lo dice («Siempre oscura» / «Siempre clara»).
 *
 * Compatibilidad: los parámetros nuevos traen valor por omisión; las llamadas viejas siguen compilando.
 * `extra` se dibuja entre los grupos propios y Mi cuenta (úsalo solo para casos raros; prefiere `gruposExtra`).
 */
@Suppress("UNUSED_PARAMETER") // `onCambiar` ya no se llama desde aquí: el cambio lo hace «Elige tu perfil».
@Composable
fun PerfilEquipoScreen(
    nombre: String?,
    correo: String?,
    rol: String,
    organizacion: String?,
    perfilActual: Perfil,
    disponibles: List<Perfil>,
    onCambiar: (Perfil) -> Unit,
    onSalir: () -> Unit,
    cifras: List<CifraPerfil> = emptyList(),
    gruposExtra: List<GrupoPerfil> = emptyList(),
    conTitulo: Boolean = true,
    extra: @Composable ColumnScope.() -> Unit = {},
    /** Franja bajo las cifras: «Sin señal: son las de las 6:25 p. m.» (A6-PROMOTOR-04). */
    avisoDeCifras: (@Composable () -> Unit)? = null,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val celular = remember { runCatching { SessionStore(contexto.applicationContext).userPhone() }.getOrNull() }
    val elegirPerfil = LocalElegirPerfil.current
    var verSalir by rememberSaveable { mutableStateOf(false) }
    var verApariencia by rememberSaveable { mutableStateOf(false) }
    var pasoEliminar by rememberSaveable { mutableIntStateOf(0) }

    val esComprador = perfilActual == Perfil.COMPRADOR
    // La Puerta es un quiosco siempre Noche: sus grupos heredan esa piel y no la apariencia de la app.
    val heredarPiel = perfilActual == Perfil.PUERTA
    val variantes = Pieles.tieneVariantes(perfilActual)

    val cfgRaiz = LocalConfiguration.current
    val raizEnDosColumnas = perfilEnDosColumnas(cfgRaiz.screenWidthDp, cfgRaiz.screenHeightDp)
    Column(
        Modifier
            .fillMaxSize()
            .then(if (heredarPiel) Modifier.background(piel.fondo) else Modifier.v4FondoDeModulo(piel.fondo))
            .then(if (raizEnDosColumnas) Modifier else Modifier.v4Desplazable(fondo = piel.fondo)),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (conTitulo) {
            // Acostado el título ocupa una sola fila de 48 dp; lo que sube por debajo se desvanece (`v4Desplazable`).
            // El título en la letra de títulos v4 (Archivo ancho), no en el condensado viejo del TopBarBT.
            mx.boletera.mobile.ui.v4.V4TituloDePantalla("Perfil", compacto = raizEnDosColumnas, margen = Esp.Margen)
        } else {
            Spacer(Modifier.height(Esp.M))
        }

        // En tableta y horizontal las filas no se estiran a 1,450 px: una columna centrada de ~640 dp (G1, G16).
        // Con el teléfono acostado van dos columnas: lo de la persona y «Cerrar sesión» a la izquierda, siempre a la vista,
        // y los grupos a la derecha; el perfil horizontal ya no termina en «Aviso de privacidad» sin llegar a salir (TQ-G7).
        val cfg = LocalConfiguration.current
        val dosColumnas = perfilEnDosColumnas(cfg.screenWidthDp, cfg.screenHeightDp)
        val bloqueA: @Composable ColumnScope.() -> Unit = {
            /* Encabezado, alineado a la izquierda. */
            Spacer(Modifier.height(Esp.M))
            // Avatar a la izquierda y los datos a su lado: el espacio de la derecha ya no queda vacío.
            // Con letra grande los datos suman cuatro renglones: el avatar se alinea con el primero, no con el centro (PR-A4-06).
            // Con letra muy grande (más de 1.3) el avatar va arriba y los datos usan todo el ancho: el nombre, el correo y el rol ya no
            // se parten en la columna angosta que dejaba el avatar (A6-PROMOTOR-08, A6-PUERTA-06, A6-TAQUILLA-23).
            // En la columna angosta de la tableta acostada también: el nombre se partía en dos renglones habiendo alto de sobra.
            val columnaDeTableta = dosColumnas && cfg.screenHeightDp >= 600
            val apilado = LocalDensity.current.fontScale > 1.3f || columnaDeTableta
            val datos: @Composable ColumnScope.() -> Unit = {
                Text(
                    nombre?.takeIf { it.isNotBlank() } ?: "Tu cuenta",
                    style = Tipo.Grande,
                    color = piel.tinta,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                correo?.let { CorreoDelPerfil(it) }
                // El comprador no ve su rol ni la organización (eso es del equipo).
                if (!esComprador) {
                    val linea = listOfNotNull(rol.takeIf { it.isNotBlank() }, organizacion?.takeIf { it.isNotBlank() }).joinToString(" · ")
                    if (linea.isNotEmpty()) {
                        Text(
                            linea,
                            style = Tipo.Secundario,
                            color = piel.tintaSuave,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = Esp.Mini),
                        )
                    }
                }
            }
            // El mismo círculo que en «Más» de Administración, en todos los perfiles del equipo.
            val avatar: @Composable () -> Unit = { mx.boletera.mobile.ui.v4.V4CirculoDeCuenta(inicialesDe(nombre, correo)) }
            if (apilado) {
                Column(Modifier.fillMaxWidth()) {
                    avatar()
                    Spacer(Modifier.height(Esp.S))
                    datos()
                }
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    avatar()
                    Spacer(Modifier.width(Esp.M))
                    Column(Modifier.weight(1f), content = datos)
                }
            }

            /* Tres cifras que llena cada perfil. */
            if (cifras.isNotEmpty()) {
                Spacer(Modifier.height(Esp.L))
                CifrasDelPerfil(cifras.take(3), unaPorFila = columnaDeTableta)
                if (avisoDeCifras != null) {
                    Spacer(Modifier.height(Esp.S))
                    avisoDeCifras()
                }
            }

        }
        val bloqueB: @Composable ColumnScope.() -> Unit = {
            // Los perfiles van por separado: aquí solo la puerta a «Elige tu perfil». En el admin esa fila está en «Más».
            if (disponibles.size > 1 && perfilActual != Perfil.ADMIN) {
                Spacer(Modifier.height(Esp.L))
                V4GrupoAdmin(
                    heredarPiel = heredarPiel,
                    filas = listOf(
                        DatosFila(
                            titulo = "Cambiar de perfil",
                            icono = iconoDePerfil(perfilActual),
                            colorIcono = colorDePerfil(perfilActual, piel.oscura),
                            chevron = true,
                            onClick = elegirPerfil,
                        ),
                    ),
                )
            }

            gruposExtra.forEach { g ->
                Spacer(Modifier.height(Esp.L))
                V4GrupoAdmin(heredarPiel = heredarPiel, titulo = g.titulo, filas = g.filas)
            }
            Column { extra() }

            /* Mi cuenta (con Apariencia). */
            Spacer(Modifier.height(Esp.L))
            V4GrupoAdmin(
                heredarPiel = heredarPiel,
                titulo = "Mi cuenta",
                filas = buildList {
                    celular?.let { add(DatosFila("Celular", Ph.DeviceMobile, valor = formatoCelular(it), chevron = false)) }
                    // Solo donde la persona puede elegir (Admin). En los demás perfiles la fila no hacía nada: se quita (r2 G-05).
                    if (variantes) {
                        add(
                            DatosFila(
                                titulo = "Apariencia",
                                icono = Ph.Moon,
                                valor = Apariencia.modoVisible(Pieles.claroPorOmision(perfilActual)).etiqueta,
                                chevron = true,
                                onClick = { verApariencia = true },
                            ),
                        )
                    }
                    if (esComprador) {
                        // Avisos de tus boletos: el permiso vive en los ajustes del teléfono, un toque (A6-COMP-04).
                        add(
                            DatosFila(
                                "Notificaciones", Ph.Bell,
                                subtitulo = "Avisos de tus boletos y eventos",
                                chevron = true,
                                onClick = { abrirAjustesDeNotificaciones(contexto) },
                            ),
                        )
                        // Es de la cuenta, no de lo legal: va con ella y al final, aparte de lo que se usa a diario.
                        add(
                            DatosFila(
                                "Eliminar mi cuenta", Ph.Trash, peligro = true, chevron = false,
                                onClick = { pasoEliminar = 1 },
                            ),
                        )
                    } else if (rol != nombreDeRol("SUPER_ADMIN")) {
                        // Las cuentas del equipo las crea y gobierna el administrador (TQ-G7, PU-G6): borrarla a mitad de
                        // un turno dejaría dinero o puertas sin responsable. Aquí se dice a quién pedirla; nada que tocar.
                        // El Súper admin no tiene a quién pedírsela: la fila contradecía su rol y se quita (A6-ADM-11).
                        add(
                            DatosFila(
                                "Baja de esta cuenta", Ph.UserGear,
                                subtitulo = "La da de baja el administrador de tu cuenta. Pídesela a esa persona.",
                                chevron = false,
                            ),
                        )
                    }
                },
            )

            /* Ayuda. */
            Spacer(Modifier.height(Esp.L))
            V4GrupoAdmin(
                heredarPiel = heredarPiel,
                titulo = "Ayuda",
                filas = buildList {
                    if (BuildConfig.SOPORTE_WHATSAPP.isNotBlank()) {
                        add(
                            DatosFila(
                                "Escribir por WhatsApp", Ph.ChatCircle, subtitulo = "Te respondemos en el día",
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
                            "Escribir a soporte", Ph.EnvelopeSimple, subtitulo = "Te respondemos por correo",
                            onClick = {
                                escribirCorreo(
                                    contexto, BuildConfig.SOPORTE_EMAIL, "Ayuda con Black Ticket",
                                    "Hola, necesito ayuda con mi cuenta${correo?.let { " ($it)" }.orEmpty()}.\n\n",
                                )
                            },
                        ),
                    )
                },
            )

            /* Legal. */
            Spacer(Modifier.height(Esp.L))
            V4GrupoAdmin(
                heredarPiel = heredarPiel,
                titulo = "Legal",
                filas = listOf(
                    DatosFila(
                        "Términos de uso", Ph.FileText,
                        onClick = { abrirLegal(contexto, Legal.RUTA_TERMINOS) },
                    ),
                    DatosFila(
                        "Aviso de privacidad", Ph.ShieldCheck,
                        onClick = { abrirLegal(contexto, Legal.RUTA_PRIVACIDAD) },
                    ),
                ),
            )

        }
        val bloqueC: @Composable ColumnScope.() -> Unit = {
            Spacer(Modifier.height(Esp.L))
            BotonBT(
                texto = "Cerrar sesión",
                onClick = { verSalir = true },
                estilo = EstiloBoton.Secundario,
                icono = Ph.SignOut,
            )
            Spacer(Modifier.height(Esp.M))
            Text(
                "Black Ticket · versión ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
                style = Tipo.Etiqueta,
                color = piel.tintaSuave,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(Esp.L))
        }
        if (dosColumnas) {
            Row(
                Modifier.fillMaxWidth().weight(1f).padding(horizontal = Esp.Margen),
                horizontalArrangement = Arrangement.spacedBy(Esp.L),
            ) {
                Column(Modifier.weight(0.9f).v4Desplazable(fondo = piel.fondo)) {
                    bloqueA()
                    Spacer(Modifier.height(Esp.L))
                    bloqueC()
                }
                Column(Modifier.weight(1.1f).v4Desplazable(fondo = piel.fondo)) {
                    Spacer(Modifier.height(Esp.M))
                    bloqueB()
                    Spacer(Modifier.height(Esp.L))
                }
            }
        } else {
            Column(Modifier.widthIn(max = ANCHO_MAXIMO_PERFIL).fillMaxWidth().padding(horizontal = Esp.Margen)) {
                bloqueA()
                bloqueB()
                bloqueC()
            }
        }
    }

    if (verSalir) {
        ConfirmacionBT(
            titulo = "¿Cerrar sesión?",
            mensaje = "Saldrás de tu cuenta en este ${Aparato.nombre}. Para volver a entrar necesitas tu correo y tu contraseña.",
            textoAccion = "Cerrar sesión",
            onConfirmar = { verSalir = false; onSalir() },
            onCancelar = { verSalir = false },
        )
    }

    if (verApariencia) {
        EleccionBT(
            titulo = "Apariencia",
            opciones = ModoApariencia.entries.map {
                OpcionHoja(
                    titulo = it.etiqueta,
                    detalle = when (it) {
                        ModoApariencia.AUTOMATICO -> "Sigue el modo de tu ${Aparato.nombre}"
                        ModoApariencia.CLARO -> "Fondo claro, como de día"
                        ModoApariencia.OSCURO -> "Fondo oscuro, para el evento de noche"
                    },
                    elegida = it == Apariencia.modoVisible(Pieles.claroPorOmision(perfilActual)),
                    clave = it.clave,
                )
            },
            onElegir = { Apariencia.elegir(contexto, ModoApariencia.deClave(it.clave)) },
            onCerrar = { verApariencia = false },
        )
    }

    when (pasoEliminar) {
        1 -> ConfirmacionBT(
            titulo = "¿Eliminar tu cuenta?",
            mensaje = "Pierdes el acceso a tus boletos, tu historial y tus datos. No se puede deshacer.",
            // El botón destructivo dice lo que hace: «Continuar» escondía una baja definitiva (A6-COMP-11).
            textoAccion = "Sí, eliminar mi cuenta",
            peligro = true,
            onConfirmar = { pasoEliminar = 2 },
            onCancelar = { pasoEliminar = 0 },
        )

        2 -> EliminarCuentaHoja(
            onCerrar = { pasoEliminar = 0 },
            // Ya se eliminó en el servidor y se borró lo del teléfono: se sale de la sesión.
            onEliminada = { pasoEliminar = 0; onSalir() },
            onSoporte = { pedirBajaPorCorreo(contexto, nombre, correo) },
        )
    }
}

/**
 * Salida cuando la app no puede confirmar la identidad (la cuenta entra con algo que esta versión no tiene, por
 * ejemplo Apple, o Google no está configurado): un correo ya escrito a soporte, que elimina la cuenta a mano.
 */
/** Abre los ajustes de notificaciones de esta app (o los de la app, si el teléfono no tiene la pantalla). */
private fun abrirAjustesDeNotificaciones(contexto: android.content.Context) {
    val intento = android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, contexto.packageName)
        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { contexto.startActivity(intento) }.onFailure {
        runCatching {
            contexto.startActivity(
                android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                    .setData(android.net.Uri.parse("package:${contexto.packageName}"))
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
    }
}

internal fun pedirBajaPorCorreo(contexto: android.content.Context, nombre: String?, correo: String?) {
    escribirCorreo(
        contexto,
        BuildConfig.SOPORTE_EMAIL,
        "Baja de mi cuenta de Black Ticket",
        buildString {
            append("Quiero eliminar mi cuenta de Black Ticket y mis datos.\n\n")
            append("Correo de la cuenta: ").append(correo ?: "(sin correo)").append('\n')
            nombre?.takeIf { it.isNotBlank() }?.let { append("Nombre: ").append(it).append('\n') }
            append("\nEntiendo que no se puede deshacer.")
        },
    )
}

/** «+525512345678» → «+52 551 234 5678». Si no tiene 10 dígitos al final, se deja tal cual. */
internal fun formatoCelular(crudo: String): String {
    val d = crudo.filter { it.isDigit() }
    val nacional = if (d.length >= 10) d.takeLast(10) else return crudo
    return "+52 ${nacional.substring(0, 3)} ${nacional.substring(3, 6)} ${nacional.substring(6)}"
}

/**
 * El correo en un renglón; si no cabe (letra grande, columna angosta) se parte en la «@» («promotor» / «@demo.boletera.com»),
 * no en un punto del dominio ni con puntos suspensivos. Se mide de verdad: `hasVisualOverflow` decide, no una regla a ojo.
 */
@Composable
private fun CorreoDelPerfil(correo: String) {
    val piel = LocalPiel.current
    var partido by remember(correo) { mutableStateOf(false) }
    Text(
        if (partido) correo.replaceFirst("@", "\n@") else correo,
        style = Tipo.Secundario,
        color = piel.tintaSuave,
        maxLines = if (partido) 2 else 1,
        overflow = TextOverflow.Ellipsis,
        onTextLayout = { if (!partido && it.hasVisualOverflow && correo.contains('@')) partido = true },
        modifier = Modifier.semantics { contentDescription = correo },
    )
}

/** Con el teléfono acostado (o una pantalla ancha y baja) el perfil va en dos columnas; vertical y tableta alta, en una. */
fun perfilEnDosColumnas(anchoDp: Int, altoDp: Int): Boolean = anchoDp >= 560 && anchoDp > altoDp

/**
 * ¿Las cifras del perfil van apiladas (una por fila, valor y etiqueta lado a lado) en vez de las tres en columnas?
 * Sí con letra grande (más de 1.15) o cuando un valor largo no cabe en su tercio: «10,933» a 2.0 se recortaba y se leía
 * «10,93», diez veces menos (capataz r3, P3-G5). Un número NUNCA se recorta en silencio: o se apila o crece su fila.
 */
fun cifrasApiladas(fontScale: Float, valores: List<String>): Boolean =
    fontScale > 1.15f || valores.any { it.length * fontScale > 6.5f }

/** Hasta tres cifras en una tarjeta, con filetes entre ellas (verticales, o horizontales si van apiladas). */
@Composable
private fun CifrasDelPerfil(cifras: List<CifraPerfil>, unaPorFila: Boolean = false) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val apiladas = unaPorFila || cifrasApiladas(LocalDensity.current.fontScale, cifras.map { it.valor })
    if (apiladas) {
        Column(
            Modifier
                .fillMaxWidth()
                .clip(forma)
                .background(piel.superficie)
                .border(BorderStroke(1.dp, piel.borde), forma),
        ) {
            cifras.forEachIndexed { i, c ->
                if (i > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(piel.borde))
                Row(
                    Modifier.fillMaxWidth().padding(vertical = Esp.M, horizontal = Esp.M),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // La cifra no se corta: si no cabe, sale de la caja de la etiqueta, no de su propio texto.
                    Text(c.valor, style = Tipo.Grande.tnum(), color = piel.tinta, maxLines = 1, softWrap = false, overflow = TextOverflow.Visible)
                    Spacer(Modifier.width(Esp.M))
                    Text(c.etiqueta, style = Tipo.Secundario, color = piel.tintaSuave, maxLines = 2, modifier = Modifier.weight(1f))
                }
            }
        }
        return
    }
    Row(
        Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .clip(forma)
            .background(piel.superficie)
            .border(BorderStroke(1.dp, piel.borde), forma),
    ) {
        cifras.forEachIndexed { i, c ->
            if (i > 0) {
                Box(Modifier.width(1.dp).fillMaxSize().background(piel.borde))
            }
            Column(
                Modifier.weight(1f).padding(vertical = Esp.M, horizontal = Esp.S),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(Esp.Mini),
            ) {
                Text(c.valor, style = Tipo.Grande.tnum(), color = piel.tinta, maxLines = 1, softWrap = false, overflow = TextOverflow.Visible)
                Text(
                    c.etiqueta,
                    style = Tipo.Etiqueta,
                    color = piel.tintaSuave,
                    textAlign = TextAlign.Center,
                    // «Del aforo de todos tus eventos» pide tres renglones en columnas de 90 dp; con dos se quedaba sin «eventos».
                    maxLines = 4,
                )
            }
        }
    }
}
