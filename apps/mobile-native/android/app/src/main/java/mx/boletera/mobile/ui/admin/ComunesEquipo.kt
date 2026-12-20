package mx.boletera.mobile.ui.admin

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comprador.urlImagen
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio

/*
 * Piezas comunes de las interfaces del equipo (admin y promotor): estados de carga,
 * texto con cifras tabulares, tarjetas, barras y gráficas pequeñas. Todo es `internal`
 * y toma sus colores de `LocalPiel`, así cada perfil se ve con su propia piel.
 * Medidas: espaciado de `Esp`, esquinas de `Radio` y táctil de `Alto` (ui/comun/Escala.kt);
 * letra de la escala de siete tamaños (12, 14, 16, 20, 24, 28 y 48).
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
 * Con `activa = false` no pide nada (la pantalla no se ve) y al volver a activarse carga de nuevo.
 * Cambiar `clave` empieza de cero (otro evento, otra búsqueda).
 */
@Composable
internal fun <T> rememberCarga(
    clave: Any?,
    refrescoMs: Long,
    alSinSesion: () -> Unit,
    activa: Boolean = true,
    traer: suspend () -> T,
): Carga<T> {
    val traerActual by rememberUpdatedState(traer)
    val sinSesionActual by rememberUpdatedState(alSinSesion)
    val carga = remember(clave) { Carga({ traerActual() }, { sinSesionActual() }) }
    val dueno = LocalLifecycleOwner.current
    LaunchedEffect(carga, refrescoMs, activa) {
        if (!activa) return@LaunchedEffect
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
        is EstadoCarga.Listo -> Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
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
    maxLineas: Int = 1,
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
        maxLines = maxLineas,
        overflow = TextOverflow.Ellipsis,
    )
}

/** Texto normal con la letra de la marca. `tabular` para montos y conteos que se alinean. */
@Composable
internal fun Texto(
    texto: String,
    modifier: Modifier = Modifier,
    tam: TextUnit = 16.sp,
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
        lineHeight = tam * 1.4f,
        fontWeight = peso,
        fontFamily = Fuentes.Texto,
        style = if (tabular) TextStyle(fontFeatureSettings = "tnum") else TextStyle.Default,
        maxLines = maxLineas,
        overflow = TextOverflow.Ellipsis,
        textAlign = alineacion,
    )
}

/**
 * El color del texto de una píldora cuyo fondo es `color` al 14 %: más oscuro (o más claro, en piel
 * oscura) que el color para llegar a 4.5:1 de contraste. El verde #2F9E6B pelón daba 2.6:1.
 */
internal fun colorDeTextoSobreTinte(color: Color, pielOscura: Boolean): Color =
    if (pielOscura) lerp(color, Color.White, 0.30f) else lerp(color, Color.Black, 0.45f)

/** Píldora pequeña con el estado de algo («En venta», «Completada»). Texto de 12 sp con contraste de 4.5:1. */
@Composable
internal fun Etiquetita(texto: String, color: Color, modifier: Modifier = Modifier, sobreOscuro: Boolean = false) {
    val piel = LocalPiel.current
    // `sobreOscuro`: la píldora va dentro de una tarjeta negra (aunque la piel sea clara): tinte más fuerte y texto claro.
    Text(
        texto,
        modifier = modifier
            .background(color.copy(alpha = if (sobreOscuro) 0.30f else 0.14f), RoundedCornerShape(50))
            .padding(horizontal = Esp.S + 4.dp, vertical = Esp.Mini),
        color = colorDeTextoSobreTinte(color, piel.oscura || sobreOscuro),
        fontSize = 12.sp,
        lineHeight = 16.sp,
        fontWeight = FontWeight.SemiBold,
        fontFamily = Fuentes.Texto,
        maxLines = 1,
    )
}

/** El semáforo del ritmo de venta en palabras: «Al corriente», «Vigilar», «Atrasado». Mismo código en todas las pestañas. */
@Composable
internal fun colorDeRiesgo(riesgo: Riesgo): Color {
    val piel = LocalPiel.current
    return when (riesgo) {
        Riesgo.AL_CORRIENTE -> piel.exito
        Riesgo.VIGILAR -> piel.aviso
        Riesgo.EN_RIESGO, Riesgo.CRITICO -> piel.peligro
    }
}

@Composable
internal fun EtiquetaDeRiesgo(riesgo: Riesgo, modifier: Modifier = Modifier, sobreOscuro: Boolean = false) =
    Etiquetita(riesgo.etiqueta, colorDeRiesgo(riesgo), modifier, sobreOscuro)

// ───────────────────────── Contenedores ─────────────────────────

@Composable
internal fun Carta(
    modifier: Modifier = Modifier,
    relleno: PaddingValues = PaddingValues(Esp.M),
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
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

/** Título de sección sobre el fondo («Próximos eventos»). Un solo estilo en todas las pantallas. */
@Composable
internal fun TituloSeccion(texto: String, modifier: Modifier = Modifier, derecha: (@Composable () -> Unit)? = null) {
    Row(
        modifier.fillMaxWidth().padding(top = Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Cifra(texto, 24.sp, LocalPiel.current.tinta, Modifier.weight(1f, fill = false), peso = FontWeight.SemiBold)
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
            Modifier.weight(1f).padding(end = Esp.M),
            color = if (fuerte) LocalPiel.current.tinta else LocalPiel.current.tintaSuave,
            peso = if (fuerte) FontWeight.SemiBold else FontWeight.Normal,
        )
        Texto(
            valor,
            color = colorValor,
            peso = if (fuerte) FontWeight.Bold else FontWeight.Medium,
            maxLineas = 1,
            tabular = true,
        )
    }
}

/** «Ver ›» al final de una tarjeta o fila tocable: dice que se puede entrar. */
@Composable
internal fun Verlo(texto: String, color: Color, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Texto(texto, tam = 14.sp, color = color, peso = FontWeight.SemiBold)
        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = color, modifier = Modifier.size(20.dp))
    }
}

// ───────────────────────── Miniaturas ─────────────────────────

/** La foto del evento en cuadrito; si no hay o no carga, el cuadrito morado con su inicial. */
@Composable
internal fun MiniaturaEvento(
    url: String?,
    titulo: String,
    modifier: Modifier = Modifier,
    tam: Dp = 56.dp,
    color: Color = MoradoEventos,
) {
    val final = remember(url) { urlImagen(url, BuildConfig.WEB_BASE_URL, 240) }
    Box(
        modifier
            .size(tam)
            .clip(RoundedCornerShape(12.dp))
            .background(color.copy(alpha = 0.14f)),
        contentAlignment = Alignment.Center,
    ) {
        // Mientras la foto carga, el boleto de la marca (no una inicial que luego «salta» a foto); si no llega o no hay, la
        // inicial del evento. Así el mismo evento se ve igual en teléfono y tableta (ADM-A4-10).
        var estado by remember(final) { mutableStateOf<AsyncImagePainter.State?>(null) }
        val tinta = colorDeTextoSobreTinte(color, LocalPiel.current.oscura)
        if (estado !is AsyncImagePainter.State.Success) {
            if (final != null && estado !is AsyncImagePainter.State.Error) {
                Icon(Icons.Outlined.ConfirmationNumber, contentDescription = null, tint = tinta.copy(alpha = 0.55f), modifier = Modifier.size(tam / 2))
            } else {
                Cifra(titulo.trim().take(1).uppercase().ifBlank { "·" }, 24.sp, tinta)
            }
        }
        if (final != null) {
            AsyncImage(
                model = final,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onState = { estado = it },
                modifier = Modifier.fillMaxSize(),
            )
        }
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

/**
 * La barra de avance de un evento a todo el ancho, con una marca donde «debería ir» por la fecha.
 * El ancho de la pista no depende de ningún texto: todas las filas miden igual y se pueden comparar.
 */
@Composable
internal fun BarraRitmo(
    avance: Float,
    esperado: Float?,
    color: Color,
    modifier: Modifier = Modifier,
    alto: Dp = 8.dp,
) {
    val piel = LocalPiel.current
    val marca = piel.tinta
    Box(modifier.fillMaxWidth().height(alto + 8.dp), contentAlignment = Alignment.CenterStart) {
        BarraAvance(avance, color, alto = alto)
        if (esperado != null && esperado > 0f && esperado < 1f) {
            Canvas(Modifier.matchParentSize()) {
                val x = size.width * esperado.coerceIn(0f, 1f)
                drawLine(
                    color = marca,
                    start = Offset(x, 0f),
                    end = Offset(x, size.height),
                    strokeWidth = 2.dp.toPx(),
                    cap = StrokeCap.Round,
                )
            }
        }
    }
}

/** Barras verticales pequeñas (ventas por día). El valor más alto llena el alto. */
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

/**
 * Las ventas de hoy hora por hora en un eje fijo de 24 horas: cada hora tiene su lugar desde las 12 a. m.
 * hasta las 11 p. m., así a la 1 a. m. se ven dos barras chicas a la izquierda y no dos barras gigantes que
 * parecen una barra de progreso partida. Las horas que faltan por llegar van como puntos tenues.
 */
@Composable
internal fun BarrasPorHora(
    valores: List<Double>,
    horaActual: Int,
    color: Color,
    pista: Color,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier.fillMaxWidth()) {
        val horas = 24
        val espacio = 3.dp.toPx()
        val ancho = ((size.width - espacio * (horas - 1)) / horas).coerceAtLeast(1f)
        val tope = valores.take(horaActual + 1).maxOrNull()?.coerceAtLeast(0.0) ?: 0.0
        val minimo = 4.dp.toPx()
        for (h in 0 until horas) {
            val x = h * (ancho + espacio)
            val v = valores.getOrElse(h) { 0.0 }
            val futura = h > horaActual
            val alto = when {
                futura -> minimo
                tope > 0.0 && v > 0.0 -> (size.height * (v / tope)).toFloat().coerceAtLeast(minimo * 2)
                else -> minimo
            }
            drawRoundRect(
                color = when {
                    // Las horas que faltan van más tenues que las pasadas sin venta, nunca más claras.
                    futura -> pista.copy(alpha = pista.alpha * 0.45f)
                    v > 0.0 -> color
                    else -> pista
                },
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

// ───────────────────────── Filtros ─────────────────────────

/**
 * Deja que un hijo se salga `margen` por cada lado del contenedor que lo acolcha: así una fila que se desplaza
 * llega a la orilla de la pantalla (los chips no quedan cortados contra el margen) y arranca alineada al margen.
 */
internal fun Modifier.sangrarHorizontal(margen: Dp): Modifier = layout { medible, restricciones ->
    val extra = (margen * 2).roundToPx()
    val colocable = medible.measure(
        restricciones.copy(
            minWidth = restricciones.minWidth + extra,
            maxWidth = if (restricciones.hasBoundedWidth) restricciones.maxWidth + extra else restricciones.maxWidth,
        ),
    )
    layout(restricciones.maxWidth.coerceAtMost(colocable.width - extra), colocable.height) {
        colocable.place(-extra / 2, 0)
    }
}

/** Una fila de chips que se desplaza de lado y llega a la orilla de la pantalla. */
@Composable
@OptIn(ExperimentalLayoutApi::class)
internal fun FilaDeChips(
    modifier: Modifier = Modifier,
    /** En un panel angosto (lista junto al detalle) los chips pasan al renglón de abajo en vez de quedar cortados por el borde. */
    envolver: Boolean = false,
    contenido: @Composable () -> Unit,
) {
    if (envolver) {
        FlowRow(
            modifier,
            horizontalArrangement = Arrangement.spacedBy(Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.S),
        ) { contenido() }
        return
    }
    Row(
        modifier
            .sangrarHorizontal(Esp.Margen)
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = Esp.Margen),
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
        verticalAlignment = Alignment.CenterVertically,
    ) { contenido() }
}

/** Chip de filtro de 48 dp de alto: apagado dice qué se puede filtrar; prendido dice el valor elegido. */
@Composable
internal fun ChipFiltro(
    texto: String,
    activo: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    color: Color = LocalPiel.current.tinta,
    desplegable: Boolean = false,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Chip)
    Row(
        modifier
            .heightIn(min = Alto.Toque)
            .clip(forma)
            .background(if (activo) color else piel.superficie, forma)
            .border(1.dp, if (activo) color else piel.borde, forma)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = Esp.M),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Texto(
            texto,
            tam = 14.sp,
            peso = FontWeight.SemiBold,
            color = if (activo) (if (piel.oscura) piel.fondo else Color.White) else piel.tinta,
            maxLineas = 1,
        )
        if (desplegable) {
            Icon(
                Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = if (activo) (if (piel.oscura) piel.fondo else Color.White) else piel.tintaSuave,
                modifier = Modifier.size(20.dp).padding(start = Esp.Mini),
            )
        }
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
    // El esqueleto de la tarjeta negra va solo unos tonos más oscuro que los demás: antes era un bloque casi negro y pesado
    // sobre el fondo claro (ADM-A4-17).
    val piel = LocalPiel.current
    val base = if (oscuro) androidx.compose.ui.graphics.lerp(piel.borde, piel.destacado, 0.22f) else piel.borde
    Box(modifier.background(base.copy(alpha = alfa), forma))
}

/**
 * Pantalla o sección vacía con una frase que dice qué hacer. Con `acciones` lleva botones debajo
 * (nada de callejón sin salida: «Actualizar», «Escribir a Black Ticket»).
 */
@Composable
internal fun EstadoVacio(
    icono: ImageVector,
    titulo: String,
    frase: String,
    modifier: Modifier = Modifier,
    color: Color = LocalPiel.current.acento,
    acciones: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val piel = LocalPiel.current
    Column(
        modifier.fillMaxWidth().padding(horizontal = Esp.L, vertical = Esp.XL),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
    ) {
        Box(
            Modifier.size(64.dp).background(color.copy(alpha = 0.12f), RoundedCornerShape(Radio.Tarjeta)),
            contentAlignment = Alignment.Center,
        ) { Icon(icono, contentDescription = null, tint = color, modifier = Modifier.size(32.dp)) }
        Texto(titulo, tam = 20.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
        Texto(frase, color = piel.tintaSuave, alineacion = TextAlign.Center)
        if (acciones != null) {
            Spacer(Modifier.height(Esp.Mini))
            acciones()
        }
    }
}

/** Error con su frase y «Reintentar» (el 403 no tiene qué reintentar: solo se explica). */
@Composable
internal fun EstadoError(error: ErrorEquipo, alReintentar: (() -> Unit)?, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    val sinPermiso = error is ErrorEquipo.SinPermiso
    Column(
        modifier.fillMaxWidth().padding(horizontal = Esp.L, vertical = Esp.XL),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
    ) {
        Box(
            Modifier.size(64.dp).background(piel.aviso.copy(alpha = 0.14f), RoundedCornerShape(Radio.Tarjeta)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                // Un ícono por causa: candado sin permiso, antena tachada sin señal, aviso si fue el servidor (ADM-A4-17).
                when {
                    sinPermiso -> Icons.Outlined.Lock
                    error is ErrorEquipo.SinSenal -> Icons.Outlined.CloudOff
                    else -> Icons.Outlined.ErrorOutline
                },
                contentDescription = null,
                tint = piel.aviso,
                modifier = Modifier.size(32.dp),
            )
        }
        Texto(error.mensaje, tam = 16.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
        if (sinPermiso) {
            Texto(
                "Si crees que es un error, avisa a quien administra tu cuenta.",
                color = piel.tintaSuave,
                alineacion = TextAlign.Center,
            )
        }
        if (!sinPermiso && alReintentar != null) {
            BotonBT("Reintentar", alReintentar, anchoCompleto = false)
        }
    }
}

/** Franja ámbar: el último refresco falló y lo que se ve es de antes. */
@Composable
internal fun AvisoDeActualizacion(error: ErrorEquipo, actualizadoMs: Long) {
    val hora = FormatoEquipo.horaLocal(actualizadoMs)
    val texto = when (error) {
        is ErrorEquipo.SinSenal -> "Sin señal. Mostrando lo último de las $hora."
        is ErrorEquipo.SinPermiso, is ErrorEquipo.SinSesion -> error.mensaje
        else -> "No se pudo actualizar. Mostrando lo último de las $hora."
    }
    AvisoAmbar(texto)
}

/** La franja ámbar con nube tachada y un texto: lo usan el aviso de actualización y el Perfil sin cifras. */
@Composable
internal fun AvisoAmbar(texto: String, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    Row(
        modifier
            .fillMaxWidth()
            .background(piel.aviso.copy(alpha = 0.14f), RoundedCornerShape(Radio.Campo))
            .padding(horizontal = Esp.M, vertical = Esp.S + 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.CloudOff, contentDescription = null, tint = piel.aviso, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(Esp.S + 2.dp))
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
    /** Color del ícono cuando la pestaña no está abierta. */
    val iconoInactivo: Color = color,
)

/** Hasta cuánto crece la letra de la barra de abajo (el patrón de Material): más grande ya no cabe en una línea. */
internal const val TOPE_LETRA_BARRA = 1.3f

/** La escala de letra que usa la barra de navegación: la del sistema, con tope. */
internal fun escalaDeLetraEnBarra(fontScale: Float): Float = fontScale.coerceAtMost(TOPE_LETRA_BARRA)

/** Pone la letra del contenido con el tope de la barra, sin tocar las medidas en dp. */
@Composable
private fun conLetraAcotada(contenido: @Composable () -> Unit) {
    val densidad = LocalDensity.current
    val acotada = remember(densidad.density, densidad.fontScale) {
        Density(densidad.density, escalaDeLetraEnBarra(densidad.fontScale))
    }
    CompositionLocalProvider(LocalDensity provides acotada, content = contenido)
}

@Composable
private fun IconoDeDestino(d: DestinoEquipo, activo: Boolean) {
    Box(
        Modifier
            .size(width = 64.dp, height = 32.dp)
            .background(if (activo) d.color else Color.Transparent, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            d.icono,
            contentDescription = null,
            tint = if (activo) d.sobreColor else d.iconoInactivo,
        )
    }
}

@Composable
private fun EtiquetaDeDestino(d: DestinoEquipo, activo: Boolean) {
    // Una sola línea: con letra grande se acorta con «…» y nunca se parte a media palabra («Órdene / s»).
    Text(
        d.etiqueta,
        fontSize = 12.sp,
        fontFamily = Fuentes.Texto,
        fontWeight = if (activo) FontWeight.Bold else FontWeight.Medium,
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Ellipsis,
    )
}

/**
 * Barra de abajo: cada módulo con su color. Solo la pestaña abierta lleva la pastilla de su color con el
 * ícono blanco; las demás son el ícono a color sin fondo, para no competir con el contenido.
 * La letra tiene tope de 1.3 y las etiquetas van en una línea.
 */
@Composable
internal fun BarraEquipo(destinos: List<DestinoEquipo>, seleccionado: Int, alElegir: (Int) -> Unit) {
    val piel = LocalPiel.current
    conLetraAcotada {
        NavigationBar(containerColor = piel.superficie, tonalElevation = 0.dp) {
            destinos.forEachIndexed { i, d ->
                val activo = i == seleccionado
                NavigationBarItem(
                    selected = activo,
                    onClick = { alElegir(i) },
                    icon = { IconoDeDestino(d, activo) },
                    label = { EtiquetaDeDestino(d, activo) },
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
}

/**
 * La misma navegación en tableta y en teléfono acostado: un riel a la izquierda en lugar de la barra de abajo,
 * que en horizontal se comía una cuarta parte de la altura. Los márgenes del sistema los pone quien lo coloca.
 */
@Composable
internal fun RielEquipo(destinos: List<DestinoEquipo>, seleccionado: Int, alElegir: (Int) -> Unit, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    conLetraAcotada {
        NavigationRail(
            modifier = modifier,
            containerColor = piel.superficie,
            windowInsets = WindowInsets(0, 0, 0, 0),
        ) {
            Spacer(Modifier.height(Esp.S))
            destinos.forEachIndexed { i, d ->
                val activo = i == seleccionado
                NavigationRailItem(
                    selected = activo,
                    onClick = { alElegir(i) },
                    icon = { IconoDeDestino(d, activo) },
                    label = { EtiquetaDeDestino(d, activo) },
                    alwaysShowLabel = true,
                    colors = NavigationRailItemDefaults.colors(
                        indicatorColor = Color.Transparent,
                        selectedTextColor = piel.tinta,
                        unselectedTextColor = piel.tintaSuave,
                    ),
                )
            }
        }
    }
}

/**
 * Pantalla de «tu sesión venció»: se queda a la vista (en lugar de sacarte de golpe) y dice qué hacer.
 * El botón cierra la sesión local y lleva a Entrar.
 */
@Composable
internal fun SesionVencida(onEntrar: () -> Unit, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    Box(modifier.fillMaxSize().background(piel.fondo), contentAlignment = Alignment.Center) {
        EstadoVacio(
            icono = Icons.Outlined.Lock,
            titulo = "Tu sesión venció",
            frase = "Por seguridad hay que volver a entrar con tu correo y tu contraseña.",
            color = piel.aviso,
            acciones = { BotonBT("Entrar de nuevo", onEntrar, anchoCompleto = false) },
        )
    }
}

/** Plural sencillo: «1 evento», «3 eventos». */
internal fun cuantos(n: Int, uno: String, varios: String): String = if (n == 1) "1 $uno" else "$n $varios"

/** Un botón de ícono a 48 dp con su descripción (la descripción es lo que lee el lector de pantalla). */
@Composable
internal fun BotonDeIcono(icono: ImageVector, descripcion: String, onClick: () -> Unit, color: Color = LocalPiel.current.tinta) {
    IconButton(onClick = onClick, modifier = Modifier.size(Alto.Toque).semantics { contentDescription = descripcion }) {
        Icon(icono, contentDescription = null, tint = color)
    }
}

/** Compone la píldora sobre su fondo para medir contraste en las pruebas. */
internal fun tintaCompuesta(color: Color, fondo: Color, alfa: Float = 0.14f): Color = color.copy(alpha = alfa).compositeOver(fondo)

/** Botón de acción secundaria con ícono que usan Hoy y las hojas. Atajo de [BotonBT]. */
@Composable
internal fun BotonSecundario(texto: String, icono: ImageVector, onClick: () -> Unit, modifier: Modifier = Modifier, peligro: Boolean = false) =
    BotonBT(texto, onClick, modifier, estilo = EstiloBoton.Secundario, icono = icono, peligro = peligro)
