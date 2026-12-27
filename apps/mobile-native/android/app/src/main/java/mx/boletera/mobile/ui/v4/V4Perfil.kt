package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.avisos.Recordatorios
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.ui.CifraPerfil
import mx.boletera.mobile.ui.colorDePerfil
import mx.boletera.mobile.ui.comprador.SeccionMembresias
import mx.boletera.mobile.ui.comprador.SeccionSiguiendo
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.abrirLegal
import mx.boletera.mobile.ui.comun.abrirWhatsApp
import mx.boletera.mobile.ui.comun.escribirCorreo
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.descripcionDePerfil
import mx.boletera.mobile.ui.iconoDePerfil

/*
 * Perfil del comprador, sistema v4 (maquetas 13 y 14). Las iniciales con el nombre y el correo; los accesos en tarjetas con su
 * ícono 3D (compras, guardados, transferencias, reventa, abonos y recordatorios); luego Mi cuenta, Ayuda y Legal en tarjetas de filas con su ícono 3D, «Cerrar sesión» y «Eliminar mi
 * cuenta». Solo la presentación: cada fila hace lo mismo que antes y las hojas (cerrar sesión, eliminar la cuenta, Ajustes, abonos,
 * reventa…) son las de siempre. Mismos nombres y orden que en iPhone.
 */

/** Una fila de una tarjeta del Perfil: su ícono (el 3D por clave o, para «Cambiar de modo», un tile de color con el glifo del modo). */
@Immutable
class V4PerfilFila(
    val titulo: String,
    val subtitulo: String? = null,
    /** El dato de la fila (un celular, la apariencia): va a la derecha. */
    val valor: String? = null,
    val modulo: String? = null,
    val tile: ImageVector? = null,
    val colorTile: Color? = null,
    val chevron: Boolean = true,
    val marcada: Boolean = false,
    val onClick: (() -> Unit)? = null,
)

/** Un cartel de la cabecera: la imagen del evento (con su `artwork` del API si lo trae). */
@Immutable
class V4PerfilCartel(val titulo: String, val url: String?, val arte: ArteEvento?)

/** `cifras`, `carteles` y `onBoletos` ya no se dibujan (los boletos tienen su pestaña); siguen en la firma porque `MainActivity` los manda. */
@Suppress("UNUSED_PARAMETER")
@Composable
fun V4PerfilScreen(
    nombre: String?,
    correo: String?,
    celular: String?,
    cifras: List<CifraPerfil>,
    carteles: List<V4PerfilCartel>,
    /** Eventos guardados con el corazón; null = todavía no llega la cuenta. */
    guardados: Int?,
    ventasActivas: Int,
    hayPuntosDeVenta: Boolean,
    /** Las demás interfaces a las que esta cuenta puede entrar (equipo). Vacía en una cuenta de comprador. */
    perfilesDeTrabajo: List<Perfil>,
    /** Falso en cuentas del equipo: no se borran solas desde aquí (las gobierna el administrador). */
    puedeEliminarCuenta: Boolean,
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
    onCambiarPerfil: (Perfil) -> Unit,
    onAbrirEvento: ((slug: String) -> Unit)? = null,
    onMisGustos: () -> Unit = {},
    onMembresia: () -> Unit = {},
    onPagoDeMembresia: (publicId: String) -> Unit = {},
) {
    val contexto = LocalContext.current
    var verSalir by rememberSaveable { mutableStateOf(false) }
    val lista = rememberLazyListState()

    V4Tema(ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        val iniciales = remember(nombre, correo) { inicialesDe(nombre, correo) }
        val oscuro = c.oscuro
        val accesos = listOf(
            V4PerfilAcceso("Mis compras", "compras", onClick = onMisCompras),
            V4PerfilAcceso("Guardados", "guardados", guardados?.takeIf { it > 0 }?.toString(), onGuardados),
            V4PerfilAcceso("Transferencias", "transferencias", onClick = onTransferencias),
            V4PerfilAcceso("Reventa", "reventa", V4PerfilLogica.anuncios(ventasActivas), onReventa),
            V4PerfilAcceso("Abonos", "abonos", onClick = onAbonos),
            V4PerfilAcceso("Recordatorios", "recordatorios", if (Recordatorios.activos(contexto)) "Encendidos" else "Apagados", onAjustes),
        )
        val cuenta = buildList {
            add(V4PerfilFila("Membresía", modulo = "cupones", onClick = onMembresia))
            add(V4PerfilFila("Mis gustos", modulo = "musica", onClick = onMisGustos))
            add(V4PerfilFila("Datos y seguridad", V4PerfilLogica.celular(celular), modulo = "seguridad", onClick = onDatos))
            add(V4PerfilFila("Apariencia", valor = "Automática", modulo = "apariencia", onClick = onAjustes))
        }
        val ayuda = buildList {
            if (BuildConfig.SOPORTE_WHATSAPP.isNotBlank()) {
                add(
                    V4PerfilFila("Escribir por WhatsApp", modulo = "ayuda") {
                        abrirWhatsApp(
                            contexto, BuildConfig.SOPORTE_WHATSAPP,
                            "Hola, necesito ayuda con mi cuenta de Black Ticket${correo?.let { " ($it)" }.orEmpty()}.",
                        )
                    },
                )
            }
            add(
                V4PerfilFila("Escribir a soporte", modulo = "soporte") {
                    escribirCorreo(
                        contexto, BuildConfig.SOPORTE_EMAIL, "Ayuda con Black Ticket",
                        "Hola, necesito ayuda con mi cuenta${correo?.let { " ($it)" }.orEmpty()}.\n\n",
                    )
                },
            )
            if (hayPuntosDeVenta) add(V4PerfilFila("Puntos de venta", modulo = "como_llegar", onClick = onPuntosDeVenta))
        }
        val legal = listOf(
            V4PerfilFila("Términos de uso") { abrirLegal(contexto, Legal.RUTA_TERMINOS) },
            V4PerfilFila("Aviso de privacidad") { abrirLegal(contexto, Legal.RUTA_PRIVACIDAD) },
            V4PerfilFila("Acerca de Black Ticket", onClick = onAcercaDe),
        )

        LazyColumn(Modifier.fillMaxSize().v4OrillaDeAbajo(lista).v4VeloDeBarraDeEstado(lista), state = lista, contentPadding = PaddingValues(bottom = 32.dp)) {
            item(key = "cabecera") { V4PerfilCabecera(nombre, correo, iniciales) }
            item(key = "accesos") { V4PerfilAccesos(accesos, Modifier.padding(horizontal = V4Dim.Pad).padding(top = 24.dp)) }
            if (perfilesDeTrabajo.isNotEmpty()) {
                item(key = "modos") {
                    val filasDeModo = (perfilesDeTrabajo + Perfil.COMPRADOR).map { p ->
                        val activo = p == Perfil.COMPRADOR
                        V4PerfilFila(
                            titulo = p.etiqueta,
                            subtitulo = descripcionDePerfil(p),
                            tile = iconoDePerfil(p),
                            colorTile = colorDePerfil(p, oscuro),
                            chevron = !activo,
                            marcada = activo,
                            onClick = if (activo) null else ({ onCambiarPerfil(p) }),
                        )
                    }
                    V4PerfilGrupo("Cambiar de perfil", filasDeModo, Modifier.padding(horizontal = V4Dim.Pad).padding(top = V4Dim.GapSec))
                }
            }
            item(key = "siguiendo") {
                // Próximas fechas de lo que sigues y avisos de venta; planes comprados y su vigencia. Ninguno ocupa lugar si no hay nada.
                Column(Modifier.padding(horizontal = V4Dim.Pad)) {
                    SeccionSiguiendo(Modifier.padding(top = V4Dim.GapSec), onAbrirEvento)
                    SeccionMembresias(Modifier.padding(top = V4Dim.GapSec), onPagoDeMembresia, onMembresia)
                }
            }
            item(key = "cuenta") { V4PerfilGrupo("Mi cuenta", cuenta, Modifier.padding(horizontal = V4Dim.Pad).padding(top = V4Dim.GapSec)) }
            item(key = "ayuda") { V4PerfilGrupo("Ayuda", ayuda, Modifier.padding(horizontal = V4Dim.Pad).padding(top = V4Dim.GapSec)) }
            item(key = "legal") { V4PerfilGrupo("Legal", legal, Modifier.padding(horizontal = V4Dim.Pad).padding(top = V4Dim.GapSec)) }
            item(key = "pie") {
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(top = V4Dim.GapSec),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    V4Boton("Cerrar sesión", onClick = { verSalir = true }, estilo = V4EstiloBoton.Suave, icono = V4Gl.SignOut)
                    if (puedeEliminarCuenta) {
                        // Borrar la cuenta no se toca por error al ir a «Cerrar sesión»: va aparte, sin relleno ni ícono. Sigue a la
                        // vista (la tienda lo exige) pero lejos de lo cotidiano.
                        Text(
                            "Eliminar mi cuenta",
                            color = c.bad,
                            style = V4Letra.Strong,
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = V4Dim.Tap)
                                .clip(RoundedCornerShape(V4Dim.RSm))
                                .clickable(role = Role.Button, onClick = onEliminar)
                                .padding(vertical = 12.dp),
                        )
                    }
                    Text(
                        "Black Ticket · versión ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
                        color = c.tx2,
                        style = V4Letra.Meta,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
    }

    if (verSalir) {
        ConfirmacionBT(
            titulo = "¿Cerrar sesión?",
            mensaje = "Saldrás de tu cuenta en ${v4EsteAparato()}. Para volver a entrar te mandamos un código a tu correo.",
            textoAccion = "Cerrar sesión",
            onConfirmar = { verSalir = false; onSalir() },
            onCancelar = { verSalir = false },
        )
    }
}

/* ── Cabecera ── */

/** Las iniciales en su círculo negro con filo champaña, el nombre grande y el correo. */
@Composable
private fun V4PerfilCabecera(nombre: String?, correo: String?, iniciales: String) {
    val c = LocalV4.current
    Row(
        Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = V4Dim.Pad).padding(top = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Box(
            Modifier.size(68.dp).clip(CircleShape).background(V4Negro).border(1.5.dp, V4Oro.C300, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            // Las iniciales no crecen con la letra del sistema: son un dibujo y el círculo no cambia de tamaño.
            val fijo = with(LocalDensity.current) { 24.dp.toSp() }
            Text(iniciales, color = V4Oro.C200, style = V4Letra.Title.copy(fontSize = fijo, lineHeight = fijo), maxLines = 1, softWrap = false)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                nombre?.takeIf { it.isNotBlank() } ?: "Tu cuenta",
                color = c.tx,
                style = V4Letra.Title.copy(fontSize = 28.sp, lineHeight = 32.sp),
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            if (!correo.isNullOrBlank()) Text(correo, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Un acceso del Perfil: su ícono, su nombre y, si lo hay, cuántos o cómo está. */
@Immutable
private class V4PerfilAcceso(val titulo: String, val modulo: String, val dato: String? = null, val onClick: () -> Unit)

/** Los accesos en tarjetas de dos en dos (tres en tableta; uno por renglón con la letra más grande), todas las de un renglón del mismo alto. */
@Composable
private fun V4PerfilAccesos(accesos: List<V4PerfilAcceso>, modifier: Modifier) {
    val c = LocalV4.current
    val porRenglon = v4CartelesPorRenglon()
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        accesos.chunked(porRenglon).forEach { renglon ->
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                renglon.forEach { a ->
                    V4Tarjeta(Modifier.weight(1f).fillMaxHeight(), radio = V4Dim.RXl, onClick = a.onClick, etiquetaDeToque = "Abrir ${a.titulo}") {
                        // Uno por renglón (letra muy grande): el ícono va al lado y cabe el doble de accesos en la pantalla.
                        if (porRenglon == 1) Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            V4IconoModulo(a.modulo, tam = 52.dp)
                            Spacer(Modifier.width(14.dp))
                            Column(Modifier.weight(1f)) {
                                Text(a.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                if (a.dato != null) Text(a.dato, color = c.tx2, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        } else Column(Modifier.fillMaxWidth().padding(16.dp)) {
                            V4IconoModulo(a.modulo, tam = 56.dp)
                            Spacer(Modifier.height(14.dp))
                            Text(a.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            if (a.dato != null) Text(a.dato, color = c.tx2, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                repeat(porRenglon - renglon.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

/* ── Grupos y filas ── */

/** Un título de sección y su tarjeta de filas. */
@Composable
private fun V4PerfilGrupo(titulo: String, filas: List<V4PerfilFila>, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(titulo, color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
        V4Tarjeta {
            filas.forEachIndexed { i, fila -> V4PerfilFilaVista(fila, ultima = i == filas.lastIndex) }
        }
    }
}

@Composable
private fun V4PerfilFilaVista(fila: V4PerfilFila, ultima: Boolean) {
    val c = LocalV4.current
    val conIcono = fila.modulo != null || fila.tile != null
    val valorAbajo = LocalDensity.current.fontScale >= 1.3f
    Column(
        Modifier
            .fillMaxWidth()
            .then(if (fila.onClick != null) Modifier.clickable(role = Role.Button, onClick = fila.onClick) else Modifier)
            .semantics(mergeDescendants = true) { if (fila.marcada) selected = true },
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = if (conIcono) 72.dp else 64.dp).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            when {
                fila.modulo != null -> V4IconoModulo(fila.modulo, tam = 48.dp)
                fila.tile != null -> V4PerfilTile(fila.tile, fila.colorTile ?: c.tx2)
            }
            if (conIcono) Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(fila.titulo, color = c.tx, style = V4Letra.Strong)
                if (fila.subtitulo != null) Text(fila.subtitulo, color = c.tx2, style = V4Letra.Body)
                // Con letra grande el valor baja debajo del título: a un lado partía las palabras («Aparie-ncia»).
                if (valorAbajo && fila.valor != null) Text(fila.valor, color = c.tx2, style = V4Letra.Body)
            }
            if (!valorAbajo && fila.valor != null) {
                Spacer(Modifier.width(12.dp))
                Text(fila.valor, color = c.tx2, style = V4Letra.Body, textAlign = TextAlign.End)
            }
            if (fila.marcada) {
                Spacer(Modifier.width(12.dp))
                V4Icono(V4Gl.Check, c.tx, tam = 18.dp)
            } else if (fila.chevron && fila.onClick != null) {
                Spacer(Modifier.width(12.dp))
                V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp)
            }
        }
        if (!ultima) V4Linea(Modifier.padding(start = if (conIcono) 16.dp + 48.dp + 16.dp else 16.dp, end = 16.dp))
    }
}

/** El tile de color de «Cambiar de modo»: un degradado corto del color del modo con su glifo en blanco. */
@Composable
private fun V4PerfilTile(glifo: ImageVector, color: Color) {
    Box(
        Modifier
            .size(48.dp)
            .clip(RoundedCornerShape(48.dp * 0.24f))
            .background(Brush.verticalGradient(listOf(color.copy(alpha = 0.86f), color))),
        contentAlignment = Alignment.Center,
    ) {
        Icon(glifo, contentDescription = null, tint = Color.White, modifier = Modifier.size(22.dp))
    }
}
