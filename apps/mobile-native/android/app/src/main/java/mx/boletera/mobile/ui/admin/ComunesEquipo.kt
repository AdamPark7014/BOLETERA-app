package mx.boletera.mobile.ui.admin

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.os.Build
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel

/*
 * Piezas comunes de las interfaces del equipo (admin y promotor): estados de carga,
 * texto con cifras tabulares, tarjetas, barras y gráficas pequeñas. Todo es `internal`
 * y toma sus colores de `LocalPiel`, así cada perfil se ve con su propia piel.
 */

// ───────────────────────── Carga con refresco ─────────────────────────

internal sealed interface EstadoCarga<out T> {
    data object Cargando : EstadoCarga<Nothing>

    /** Datos a la vista. `aviso` != null = el último intento falló y se deja lo anterior. */
    data class Listo<T>(val dato: T, val actualizadoMs: Long, val aviso: ErrorEquipo? = null) : EstadoCarga<T>

    data class Fallo(val error: ErrorEquipo) : EstadoCarga<Nothing>
}

/**
 * Una pantalla que se llena con una llamada al API y se puede refrescar sola o al jalar.
 * Si falla con datos ya en pantalla (sin señal, por ejemplo) deja lo último a la vista.
 */
@Stable
internal class Carga<T>(
    private val traer: suspend () -> T,
    private val alSinSesion: () -> Unit,
) {
    var estado: EstadoCarga<T> by mutableStateOf(EstadoCarga.Cargando)
        private set

    /** Verdadero solo mientras el usuario jala para refrescar. */
    var refrescando: Boolean by mutableStateOf(false)
        private set

    private val candado = Mutex()

    suspend fun cargar(conIndicador: Boolean = false) {
        if (!candado.tryLock()) return
        try {
            if (conIndicador) refrescando = true
            val previo = estado
            // Un «Reintentar» después de un error vuelve a enseñar el esqueleto.
            if (previo is EstadoCarga.Fallo) estado = EstadoCarga.Cargando
            try {
                estado = EstadoCarga.Listo(traer(), System.currentTimeMillis())
            } catch (e: CancellationException) {
                estado = previo
                throw e
            } catch (e: Throwable) {
                val error = clasificarError(e)
                if (error is ErrorEquipo.SinSesion) alSinSesion()
                estado = if (previo is EstadoCarga.Listo<T>) {
                    previo.copy(aviso = error)
                } else {
                    EstadoCarga.Fallo(error)
                }
            }
        } finally {
            refrescando = false
            candado.unlock()
        }
    }
}

/**
 * Crea la [Carga] y la mantiene fresca: carga al abrir, cada `refrescoMs` mientras la app
 * está a la vista (0 = solo al abrir y al volver a la app) y se detiene en segundo plano.
 * Cambiar `clave` empieza de cero (otro evento, otra búsqueda).
 */
@Composable
internal fun <T> rememberCarga(
    clave: Any?,
    refrescoMs: Long,
    alSinSesion: () -> Unit,
    traer: suspend () -> T,
): Carga<T> {
    val traerActual by rememberUpdatedState(traer)
    val sinSesionActual by rememberUpdatedState(alSinSesion)
    val carga = remember(clave) { Carga({ traerActual() }, { sinSesionActual() }) }
    val dueno = LocalLifecycleOwner.current
    LaunchedEffect(carga, refrescoMs) {
        dueno.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                carga.cargar()
                if (refrescoMs <= 0L) break
                delay(refrescoMs)
            }
        }
    }
    return carga
}

/**
 * Enseña lo que toca según el estado: esqueleto, error con «Reintentar» o los datos
 * (con un aviso de «sin señal» arriba si el último refresco falló).
 * Va dentro de una columna con scroll: no ocupa toda la pantalla por su cuenta.
 */
@Composable
internal fun <T> CargaVista(
    carga: Carga<T>,
    alReintentar: () -> Unit,
    esqueleto: @Composable () -> Unit,
    contenido: @Composable (T) -> Unit,
) {
    when (val e = carga.estado) {
        EstadoCarga.Cargando -> esqueleto()
        is EstadoCarga.Fallo -> EstadoError(e.error, alReintentar)
        is EstadoCarga.Listo -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            e.aviso?.let { AvisoDeActualizacion(it, e.actualizadoMs) }
            contenido(e.dato)
        }
    }
}

/** Jalar para refrescar. El contenido debe poder hacer scroll para que el gesto funcione. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PullTodo(
    refrescando: Boolean,
    alJalar: () -> Unit,
    modifier: Modifier = Modifier,
    contenido: @Composable () -> Unit,
) {
    PullToRefreshBox(isRefreshing = refrescando, onRefresh = alJalar, modifier = modifier) {
        contenido()
    }
}

// ───────────────────────── Texto ─────────────────────────

/** Cifra grande: letra de títulos y números tabulares (todos del mismo ancho). */
@Composable
internal fun Cifra(
    texto: String,
    tam: TextUnit,
    color: Color,
    modifier: Modifier = Modifier,
    peso: FontWeight = FontWeight.Bold,
) {
    Text(
        texto,
        modifier = modifier,
        color = color,
        fontSize = tam,
        lineHeight = tam * 1.15f,
        fontWeight = peso,
        fontFamily = Fuentes.Titulos,
        style = TextStyle(fontFeatureSettings = "tnum"),
        maxLines = 1,
        overflow = TextOverflow.Clip,
    )
}

/** Texto normal con la letra de la marca. `tabular` para montos y conteos que se alinean. */
@Composable
internal fun Texto(
    texto: String,
    modifier: Modifier = Modifier,
    tam: TextUnit = 15.sp,
    color: Color = LocalPiel.current.tinta,
    peso: FontWeight = FontWeight.Normal,
    maxLineas: Int = Int.MAX_VALUE,
    alineacion: TextAlign? = null,
    tabular: Boolean = false,
) {
    Text(
        texto,
        modifier = modifier,
        color = color,
        fontSize = tam,
        fontWeight = peso,
        fontFamily = Fuentes.Texto,
        style = if (tabular) TextStyle(fontFeatureSettings = "tnum") else TextStyle.Default,
        maxLines = maxLineas,
        overflow = TextOverflow.Ellipsis,
        textAlign = alineacion,
    )
}

/** Píldora pequeña con el estado de algo («En venta», «Entregada»). */
@Composable
internal fun Etiquetita(texto: String, color: Color, modifier: Modifier = Modifier) {
    Text(
        texto,
        modifier = modifier
            .background(color.copy(alpha = 0.14f), RoundedCornerShape(50))
            .padding(horizontal = 10.dp, vertical = 4.dp),
        color = color,
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        fontFamily = Fuentes.Texto,
        maxLines = 1,
    )
}

// ───────────────────────── Contenedores ─────────────────────────

@Composable
internal fun Carta(
    modifier: Modifier = Modifier,
    relleno: PaddingValues = PaddingValues(16.dp),
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(20.dp)
    Column(
        modifier
            .fillMaxWidth()
            .background(piel.superficie, forma)
            .border(1.dp, piel.borde, forma)
            .padding(relleno),
        content = contenido,
    )
}

@Composable
internal fun Divisor(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(1.dp).background(LocalPiel.current.borde))
}

/** Título de sección sobre el fondo («Próximos eventos»). */
@Composable
internal fun TituloSeccion(texto: String, modifier: Modifier = Modifier, derecha: (@Composable () -> Unit)? = null) {
    Row(
        modifier.fillMaxWidth().padding(top = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Cifra(texto.uppercase(), 22.sp, LocalPiel.current.tinta, peso = FontWeight.SemiBold)
        derecha?.invoke()
    }
}

/** Una línea «etiqueta … valor» de una tarjeta de cifras. */
@Composable
internal fun FilaDato(
    etiqueta: String,
    valor: String,
    modifier: Modifier = Modifier,
    fuerte: Boolean = false,
    colorValor: Color = LocalPiel.current.tinta,
) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 40.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Texto(
            etiqueta,
            Modifier.weight(1f).padding(end = 12.dp),
            tam = if (fuerte) 16.sp else 15.sp,
            color = if (fuerte) LocalPiel.current.tinta else LocalPiel.current.tintaSuave,
            peso = if (fuerte) FontWeight.SemiBold else FontWeight.Normal,
        )
        Texto(
            valor,
            tam = if (fuerte) 17.sp else 15.sp,
            color = colorValor,
            peso = if (fuerte) FontWeight.Bold else FontWeight.Medium,
            maxLineas = 1,
            tabular = true,
        )
    }
}

// ───────────────────────── Barras y gráficas ─────────────────────────

@Composable
internal fun BarraAvance(
    avance: Float,
    color: Color,
    modifier: Modifier = Modifier,
    alto: Dp = 8.dp,
    pista: Color = LocalPiel.current.borde,
) {
    Box(modifier.fillMaxWidth().height(alto).background(pista, RoundedCornerShape(alto))) {
        Box(
            Modifier
                .fillMaxHeight()
                .fillMaxWidth(avance.coerceIn(0f, 1f))
                .background(color, RoundedCornerShape(alto)),
        )
    }
}

/** Barras verticales pequeñas (ventas por hora o por día). El valor más alto llena el alto. */
@Composable
internal fun MiniBarras(
    valores: List<Double>,
    color: Color,
    pista: Color,
    modifier: Modifier = Modifier,
    destacarUltima: Boolean = false,
) {
    Canvas(modifier.fillMaxWidth()) {
        if (valores.isEmpty()) return@Canvas
        val maximo = (valores.maxOrNull() ?: 0.0).coerceAtLeast(0.0)
        val espacio = 3.dp.toPx()
        val ancho = ((size.width - espacio * (valores.size - 1)) / valores.size).coerceAtLeast(1f)
        val minimo = 3.dp.toPx()
        valores.forEachIndexed { i, v ->
            val alto = if (maximo > 0.0) (size.height * (v / maximo)).toFloat().coerceAtLeast(minimo) else minimo
            val x = i * (ancho + espacio)
            val con = v > 0.0
            val tono = when {
                !con -> pista
                destacarUltima && i == valores.lastIndex -> color
                destacarUltima -> color.copy(alpha = 0.55f)
                else -> color
            }
            drawRoundRect(
                color = tono,
                topLeft = Offset(x, size.height - alto),
                size = Size(ancho, alto),
                cornerRadius = CornerRadius(ancho.coerceAtMost(4.dp.toPx()) / 2f),
            )
        }
    }
}

/** Anillo de avance con algo al centro (el %, o la cifra de personas dentro). */
@Composable
internal fun Anillo(
    progreso: Float,
    color: Color,
    pista: Color,
    modifier: Modifier = Modifier,
    grosor: Dp = 12.dp,
    centro: @Composable BoxScope.() -> Unit,
) {
    Box(modifier, contentAlignment = Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            val g = grosor.toPx()
            val lado = size.minDimension - g
            val origen = Offset((size.width - lado) / 2f, (size.height - lado) / 2f)
            drawArc(
                color = pista,
                startAngle = -90f,
                sweepAngle = 360f,
                useCenter = false,
                topLeft = origen,
                size = Size(lado, lado),
                style = Stroke(width = g, cap = StrokeCap.Round),
            )
            val barrido = 360f * progreso.coerceIn(0f, 1f)
            if (barrido > 0f) {
                drawArc(
                    color = color,
                    startAngle = -90f,
                    sweepAngle = barrido,
                    useCenter = false,
                    topLeft = origen,
                    size = Size(lado, lado),
                    style = Stroke(width = g, cap = StrokeCap.Round),
                )
            }
        }
        centro()
    }
}

// ───────────────────────── Estados ─────────────────────────

/** Bloque gris que late mientras llega la información. */
@Composable
internal fun Esqueleto(
    modifier: Modifier = Modifier,
    forma: Shape = RoundedCornerShape(12.dp),
    oscuro: Boolean = false,
) {
    val t = rememberInfiniteTransition(label = "esqueleto")
    val alfa by t.animateFloat(
        initialValue = 0.45f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(900), RepeatMode.Reverse),
        label = "alfa",
    )
    val base = if (oscuro) Color(0xFF2B2B2B) else LocalPiel.current.borde
    Box(modifier.background(base.copy(alpha = alfa), forma))
}

/** Pantalla o sección vacía con una frase que dice qué hacer. */
@Composable
internal fun EstadoVacio(
    icono: ImageVector,
    titulo: String,
    frase: String,
    modifier: Modifier = Modifier,
    color: Color = LocalPiel.current.acento,
) {
    val piel = LocalPiel.current
    Column(
        modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            Modifier.size(64.dp).background(color.copy(alpha = 0.12f), RoundedCornerShape(20.dp)),
            contentAlignment = Alignment.Center,
        ) { Icon(icono, contentDescription = null, tint = color, modifier = Modifier.size(32.dp)) }
        Texto(titulo, tam = 18.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
        Texto(frase, color = piel.tintaSuave, alineacion = TextAlign.Center)
    }
}

/** Error con su frase y «Reintentar» (el 403 no tiene qué reintentar: solo se explica). */
@Composable
internal fun EstadoError(error: ErrorEquipo, alReintentar: (() -> Unit)?, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    val sinPermiso = error is ErrorEquipo.SinPermiso
    Column(
        modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            Modifier.size(64.dp).background(piel.aviso.copy(alpha = 0.14f), RoundedCornerShape(20.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                if (sinPermiso) Icons.Outlined.Lock else Icons.Outlined.CloudOff,
                contentDescription = null,
                tint = piel.aviso,
                modifier = Modifier.size(32.dp),
            )
        }
        Texto(error.mensaje, tam = 17.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
        if (sinPermiso) {
            Texto(
                "Si crees que es un error, avisa a quien administra tu cuenta.",
                color = piel.tintaSuave,
                alineacion = TextAlign.Center,
            )
        }
        if (!sinPermiso && alReintentar != null) {
            Button(
                onClick = alReintentar,
                modifier = Modifier.heightIn(min = 52.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = piel.acento, contentColor = piel.sobreAcento),
            ) {
                Icon(Icons.Outlined.Refresh, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Reintentar", fontSize = 16.sp, fontFamily = Fuentes.Texto)
            }
        }
    }
}

/** Franja ámbar: el último refresco falló y lo que se ve es de antes. */
@Composable
internal fun AvisoDeActualizacion(error: ErrorEquipo, actualizadoMs: Long) {
    val piel = LocalPiel.current
    val hora = FormatoEquipo.horaLocal(actualizadoMs)
    val texto = when (error) {
        is ErrorEquipo.SinSenal -> "Sin señal. Mostrando lo último de las $hora."
        is ErrorEquipo.SinPermiso -> error.mensaje
        else -> "No se pudo actualizar. Mostrando lo último de las $hora."
    }
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.aviso.copy(alpha = 0.14f), RoundedCornerShape(14.dp))
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.CloudOff, contentDescription = null, tint = piel.aviso, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Texto(texto, tam = 14.sp, color = piel.tinta)
    }
}

// ───────────────────────── Barra de abajo ─────────────────────────

/** Una pestaña de abajo con su color propio (nunca gris). */
@Immutable
internal data class DestinoEquipo(
    val etiqueta: String,
    val icono: ImageVector,
    val color: Color,
    val sobreColor: Color = Color.White,
    /** Fondo de la pastilla cuando la pestaña no está abierta. */
    val fondoSuave: Color = color.copy(alpha = 0.12f),
    /** Color del ícono cuando la pestaña no está abierta. */
    val iconoInactivo: Color = color,
)

/**
 * Barra de abajo: cada módulo con su color. La pestaña abierta lleva el color lleno y
 * las demás un fondo suave del mismo color, para que se reconozcan sin leer.
 */
@Composable
internal fun BarraEquipo(destinos: List<DestinoEquipo>, seleccionado: Int, alElegir: (Int) -> Unit) {
    val piel = LocalPiel.current
    NavigationBar(containerColor = piel.superficie, tonalElevation = 0.dp) {
        destinos.forEachIndexed { i, d ->
            val activo = i == seleccionado
            NavigationBarItem(
                selected = activo,
                onClick = { alElegir(i) },
                icon = {
                    Box(
                        Modifier
                            .size(width = 60.dp, height = 34.dp)
                            .background(
                                if (activo) d.color else d.fondoSuave,
                                RoundedCornerShape(17.dp),
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(d.icono, contentDescription = null, tint = if (activo) d.sobreColor else d.iconoInactivo)
                    }
                },
                label = {
                    Text(
                        d.etiqueta,
                        fontSize = 12.sp,
                        fontFamily = Fuentes.Texto,
                        fontWeight = if (activo) FontWeight.Bold else FontWeight.Medium,
                    )
                },
                alwaysShowLabel = true,
                colors = NavigationBarItemDefaults.colors(
                    indicatorColor = Color.Transparent,
                    selectedTextColor = piel.tinta,
                    unselectedTextColor = piel.tintaSuave,
                ),
            )
        }
    }
}

/** Plural sencillo: «1 evento», «3 eventos». */
internal fun cuantos(n: Int, uno: String, varios: String): String = if (n == 1) "1 $uno" else "$n $varios"

private fun Context.actividad(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}

/**
 * Pone oscuros los íconos de la barra de estado y de navegación mientras la interfaz es clara
 * (admin y promotor). Desde Android 15 las barras son transparentes y dejan ver el fondo de la
 * app: sin esto los íconos blancos se pierden sobre el fondo claro. Al salir devuelve lo que había.
 */
@Composable
internal fun IconosDeBarrasOscuros(oscuros: Boolean) {
    val vista = LocalView.current
    if (vista.isInEditMode || Build.VERSION.SDK_INT < 35) return
    DisposableEffect(oscuros) {
        val ventana = vista.context.actividad()?.window
        val control = ventana?.let { WindowCompat.getInsetsController(it, vista) }
        val estadoPrevio = control?.isAppearanceLightStatusBars
        val navegacionPrevia = control?.isAppearanceLightNavigationBars
        control?.isAppearanceLightStatusBars = oscuros
        control?.isAppearanceLightNavigationBars = oscuros
        onDispose {
            if (estadoPrevio != null) control.isAppearanceLightStatusBars = estadoPrevio
            if (navegacionPrevia != null) control.isAppearanceLightNavigationBars = navegacionPrevia
        }
    }
}
