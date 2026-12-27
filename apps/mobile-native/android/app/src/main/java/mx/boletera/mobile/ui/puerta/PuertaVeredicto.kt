package mx.boletera.mobile.ui.puerta

import androidx.compose.runtime.CompositionLocalProvider
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.DatosVeredicto
import mx.boletera.mobile.data.ReglasVeredicto
import mx.boletera.mobile.data.TipoVeredicto
import mx.boletera.mobile.data.datosDeVeredicto
import mx.boletera.mobile.data.luminanciaRelativa
import mx.boletera.mobile.ui.BtVeredicto
import mx.boletera.mobile.ui.BtVeredictoColor
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.v4.V4Fuentes
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Paleta
import mx.boletera.mobile.ui.v4.nombreEsElFolio
import mx.boletera.mobile.ui.v4.partirEntradaPrevia
import mx.boletera.mobile.ui.v4.rotuloDePuerta

/*
 * Veredicto de la puerta a PANTALLA COMPLETA, con el diseño v4 (`sistema-v4/pantallas/21` a `23`): un degradado del color del
 * veredicto con un brillo arriba, el anillo con el glifo, la palabra al 85–90 % del ancho en Archivo ancho, quién es y dónde va,
 * y UN botón grande abajo, junto al pulgar. Solo cambia la presentación: lo que dice cada veredicto sale de `datosDeVeredicto`
 * (la lógica de validación no se toca).
 * El color manda por LUMINANCIA, no solo por matiz: claro = deja pasar (PASE, PIDE ID), oscuro = no pases (RECHAZO, REPITE);
 * así se distingue también en blanco y negro, con sol y con daltonismo. Los colores salen de `BtVeredicto` (tokens).
 */

/** Verde, ámbar, rojo y pizarra de los tokens. */
internal fun coloresDeVeredicto(tipo: TipoVeredicto): BtVeredictoColor = when (tipo) {
    TipoVeredicto.PASE -> BtVeredicto.Pase
    TipoVeredicto.PIDE_ID -> BtVeredicto.PideId
    TipoVeredicto.RECHAZO -> BtVeredicto.Rechazo
    TipoVeredicto.REPITE -> BtVeredicto.Repite
}

/**
 * El veredicto encima de todo (también de la barra de abajo). Un pase limpio se cierra solo a 1.5 s con un anillo que se vacía;
 * todo lo demás espera un toque en su botón. «Atrás» lo cierra igual que el botón.
 */
@Composable
internal fun VeredictoPuerta(
    visible: VeredictoVisible?,
    onCerrar: (Long) -> Unit,
    onLlamar: () -> Unit,
    onNoPasa: (Long) -> Unit,
    onDejarPasar: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    // Se recuerda el último para que la pantalla se vea mientras se desvanece.
    var ultimo by remember { mutableStateOf<VeredictoVisible?>(null) }
    if (visible != null) ultimo = visible

    LaunchedEffect(visible?.id) {
        val v = visible ?: return@LaunchedEffect
        val ms = ReglasVeredicto.duracionMs(v.resultado) ?: return@LaunchedEffect
        delay(ms)
        onCerrar(v.id)
    }
    BackHandler(enabled = visible != null) { visible?.let { onCerrar(it.id) } }

    AnimatedVisibility(
        visible = visible != null,
        modifier = modifier,
        enter = fadeIn(tween(90)),
        exit = fadeOut(tween(160)),
    ) {
        val v = ultimo ?: return@AnimatedVisibility
        PantallaDeVeredicto(v, onCerrar, onLlamar, onNoPasa, onDejarPasar)
    }
}

/** Degradado de pantalla: el color del veredicto, un poco más vivo arriba y más hondo abajo. El rojo arranca en el rojo de error de la marca. */
private fun brochaDeFondo(tipo: TipoVeredicto, c: BtVeredictoColor): Brush {
    val arriba = when (tipo) {
        TipoVeredicto.RECHAZO -> V4Paleta.Marfil.bad
        else -> lerp(c.fondo, Color.White, 0.08f)
    }
    val abajo = lerp(c.fondo, Color.Black, 0.22f)
    return Brush.verticalGradient(0f to arriba, 0.55f to lerp(arriba, abajo, 0.7f), 1f to abajo)
}

/** El texto que va SOBRE la letra del veredicto (botón principal y píldora): blanco sobre negro, el color del fondo sobre blanco. */
private fun tintaSobreLetra(c: BtVeredictoColor): Color =
    if (luminanciaRelativa(c.letra.toArgb()) < 0.5) Color.White else c.fondo

@Composable
private fun PantallaDeVeredicto(
    v: VeredictoVisible,
    onCerrar: (Long) -> Unit,
    onLlamar: () -> Unit,
    onNoPasa: (Long) -> Unit,
    onDejarPasar: (Long) -> Unit,
) {
    val datos = remember(v.id) { datosDeVeredicto(v.resultado) }
    val alDejarPasar: (() -> Unit)? = if (datos.puedeDejarPasar) ({ onDejarPasar(v.id) }) else null
    val alNoPasar: (() -> Unit)? = if (ReglasVeredicto.puedeNoPasar(v.resultado)) ({ onNoPasa(v.id) }) else null
    val c = coloresDeVeredicto(datos.tipo)
    val brocha = remember(datos.tipo) { brochaDeFondo(datos.tipo, c) }
    val brillo = if (datos.tipo == TipoVeredicto.PASE || datos.tipo == TipoVeredicto.PIDE_ID) 0.34f else 0.16f
    // Fondo claro (PASE, PIDE ID): los íconos de la barra de estado van oscuros para que se lean.
    IconosDeBarraOscuros(luminanciaRelativa(c.fondo.toArgb()) > 0.3)
    ConLetraAcotada(ReglasVeredicto.LETRA_TOPE) {
        Box(
            Modifier
                .fillMaxSize()
                .drawBehind {
                    drawRect(brocha)
                    drawRect(
                        Brush.radialGradient(
                            colors = listOf(Color.White.copy(alpha = brillo), Color.Transparent),
                            center = Offset(size.width / 2f, 0f),
                            radius = size.width * 0.95f,
                        ),
                    )
                }
                // Traga los toques: nada de lo que hay debajo (la cámara, la barra) se toca por error. Un pase limpio se cierra tocando.
                .pointerInput(v.id) { detectTapGestures(onTap = { if (datos.cierraSolo) onCerrar(v.id) }) },
        ) {
            if (datos.conRayas) Rayas(c.letra)
            BoxWithConstraints(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)) {
                // Se copian aquí: dentro de Row/Column/Box el receptor de arriba ya no es accesible por nombre.
                val anchoTotal = maxWidth
                val altoTotal = maxHeight
                val alAncho = anchoTotal > altoTotal
                if (alAncho) {
                    // Acostado hay unos 300 dp de alto: con la franja «revisa» arriba, la fila y el asiento quedaban cortados por el botón.
                    // Todo el lado derecho se dibuja un poco más chico para que quepa sin desplazar.
                    val densidad = LocalDensity.current
                    val escala = if (altoTotal < 420.dp) (if (datos.franja != null || datos.puertaCorrecta != null) 0.74f else 0.84f) else 1f
                    Row(
                        Modifier.fillMaxSize().padding(horizontal = 20.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(24.dp),
                    ) {
                        val ancho = (anchoTotal - 64.dp) / 2
                        // Izquierda: ícono, palabra y lo que dice debajo. Derecha: quién es, dónde va y el botón.
                        Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) {
                            Column(
                                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Encabezado(datos, c, v.id, 72.dp)
                                Palabra(datos, c, ancho, altoTotal * 0.62f)
                                Subtitulo(datos, c)
                            }
                        }
                        Column(Modifier.weight(1f).fillMaxHeight()) {
                            Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                                CompositionLocalProvider(LocalDensity provides Density(densidad.density * escala, densidad.fontScale)) {
                                    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
                                        Detalles(datos, c)
                                    }
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            Pie(datos, c, onSiguiente = { onCerrar(v.id) }, onLlamar = onLlamar, onNoPasa = alNoPasar, onDejarPasar = alDejarPasar)
                        }
                    }
                } else {
                    // Con el alto de la pantalla crece el anillo: en un teléfono alto es la primera cosa que se ve.
                    val anillo = when {
                        altoTotal >= 760.dp -> 120.dp
                        altoTotal >= 600.dp -> 96.dp
                        else -> 72.dp
                    }
                    Column(Modifier.fillMaxSize().padding(horizontal = 20.dp).padding(top = 12.dp, bottom = 12.dp)) {
                        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                            Column(
                                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Encabezado(datos, c, v.id, anillo)
                                Palabra(datos, c, anchoTotal - 40.dp, altoTotal * ReglasVeredicto.FRACCION_ALTO_PALABRA)
                                Subtitulo(datos, c)
                                Detalles(datos, c)
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        Pie(datos, c, onSiguiente = { onCerrar(v.id) }, onLlamar = onLlamar, onNoPasa = alNoPasar, onDejarPasar = alDejarPasar)
                    }
                }
            }
        }
    }
}

// ───────────────────────── Piezas ─────────────────────────

/** El glifo de cada veredicto (en negrita: se lee a un metro). La puerta equivocada lleva su puerta. */
@DrawableRes
private fun glifoDe(datos: DatosVeredicto): Int = when (datos.tipo) {
    TipoVeredicto.PASE -> V4Gl.Check
    TipoVeredicto.PIDE_ID -> V4GlEquipo.IdentificationCardBold
    TipoVeredicto.RECHAZO -> if (datos.puertaCorrecta != null) V4GlEquipo.DoorBold else V4Gl.X
    TipoVeredicto.REPITE -> V4GlEquipo.ArrowClockwiseBold
}

/**
 * «sin señal» y el ícono con su anillo. En un pase limpio el anillo es un arco grueso que se vacía en lo que tarda en cerrarse;
 * en lo demás es un círculo con filo y relleno suave, como en el diseño.
 */
@Composable
private fun Encabezado(datos: DatosVeredicto, c: BtVeredictoColor, idVeredicto: Long, anillo: Dp) {
    datos.pastilla?.let { texto ->
        Text(
            texto.uppercase(),
            color = c.letra,
            style = TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.Bold, fontSize = 16.sp),
            modifier = Modifier
                .border(2.dp, c.letra, RoundedCornerShape(50))
                .padding(horizontal = 14.dp, vertical = 6.dp),
        )
        Spacer(Modifier.height(10.dp))
    }
    val progreso = remember(idVeredicto) { Animatable(1f) }
    LaunchedEffect(idVeredicto) {
        if (datos.cierraSolo) progreso.animateTo(0f, tween(ReglasVeredicto.CIERRE_PASE_LIMPIO_MS.toInt(), easing = LinearEasing))
    }
    val trazo = anillo * 0.065f
    Box(Modifier.size(anillo), contentAlignment = Alignment.Center) {
        if (datos.cierraSolo) {
            Canvas(Modifier.fillMaxSize()) {
                val grosor = trazo.toPx()
                val esquina = Offset(grosor / 2f, grosor / 2f)
                val caja = Size(size.width - grosor, size.height - grosor)
                drawArc(c.letra.copy(alpha = 0.16f), 0f, 360f, false, esquina, caja, style = Stroke(width = grosor))
                drawArc(
                    color = c.letra,
                    startAngle = -90f,
                    sweepAngle = 360f * progreso.value,
                    useCenter = false,
                    topLeft = esquina,
                    size = caja,
                    style = Stroke(width = grosor, cap = StrokeCap.Round),
                )
            }
        } else {
            Box(
                Modifier
                    .fillMaxSize()
                    .clip(CircleShape)
                    .background(c.letra.copy(alpha = 0.16f))
                    .border(trazo * 0.6f, c.letra.copy(alpha = 0.94f), CircleShape),
            )
        }
        Icon(painterResource(glifoDe(datos)), contentDescription = null, tint = c.letra, modifier = Modifier.size(anillo * 0.42f))
    }
    Spacer(Modifier.height(14.dp))
}

/**
 * La palabra grande: ocupa entre el 85 y el 90 % del ancho disponible (la fuente real se mide con `TextMeasurer`), en una
 * línea si es corta o en renglones balanceados («YA / ENTRÓ»), y nunca más alto que `altoMaximo`. Con la letra del teléfono
 * grande no crece: ya es enorme.
 */
@Composable
private fun Palabra(datos: DatosVeredicto, c: BtVeredictoColor, anchoDisponible: Dp, altoMaximo: Dp) {
    val medidor = rememberTextMeasurer()
    val densidad = LocalDensity.current
    // Sin la letra del teléfono: así lo medido son dp reales y el cálculo no depende de la configuración de cada quien.
    val d1 = remember(densidad.density) { Density(densidad.density, 1f) }
    val lineas = remember(datos.palabra) { ReglasVeredicto.lineasDePalabra(datos.palabra) }
    val estilo = remember { TextStyle(fontFamily = V4Fuentes.Ancho, fontWeight = FontWeight.Bold, fontSize = 100.sp, letterSpacing = (-0.02).em) }
    val anchos = remember(lineas, d1) {
        lineas.map { medidor.measure(it, style = estilo, softWrap = false, maxLines = 1, density = d1).size.width / d1.density }
    }
    val tamanoDp = ReglasVeredicto.tamanoDePalabraDp(anchos, anchoDisponible.value, altoMaximo.value)
    val tamano = (tamanoDp / densidad.fontScale).sp
    Column(
        Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                liveRegion = LiveRegionMode.Assertive
                contentDescription = descripcionHablada(datos)
            },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        lineas.forEach { linea ->
            Text(
                linea,
                color = c.letra,
                style = estilo.copy(fontSize = tamano, lineHeight = tamano * ReglasVeredicto.INTERLINEADO_PALABRA),
                textAlign = TextAlign.Center,
                maxLines = 1,
                softWrap = false,
            )
        }
    }
}

/** Lo que lee el lector de pantalla al aparecer: la palabra y quién es. */
private fun descripcionHablada(d: DatosVeredicto): String =
    listOfNotNull(d.palabra, d.nombre, d.seccion, d.filaAsiento, d.subtitulo, d.franja, d.primerEscaneo, d.detalle).joinToString(". ")

private fun estiloTexto(tamano: TextUnit, peso: FontWeight, interlineado: TextUnit = TextUnit.Unspecified): TextStyle =
    TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = peso, fontSize = tamano, lineHeight = interlineado)

private fun estiloAncho(tamano: TextUnit, interlineado: TextUnit, peso: FontWeight = FontWeight.Bold): TextStyle =
    TextStyle(fontFamily = V4Fuentes.Ancho, fontWeight = peso, fontSize = tamano, lineHeight = interlineado, letterSpacing = (-0.025).em)

@Composable
private fun Subtitulo(datos: DatosVeredicto, c: BtVeredictoColor) {
    datos.subtitulo?.let {
        Spacer(Modifier.height(10.dp))
        Linea(it, c, estiloTexto(22.sp, FontWeight.SemiBold, 28.sp))
    }
}

/** Debajo de la palabra: quién es y dónde va (pase), o por qué no pasa y qué hacer (rechazo y sistema). */
@Composable
private fun Detalles(datos: DatosVeredicto, c: BtVeredictoColor) {
    // La franja de «revisa» va primero: es lo que cambia lo que hace la persona de la puerta.
    datos.franja?.let { franja ->
        Spacer(Modifier.height(14.dp))
        Text(
            franja,
            color = BtVeredicto.Franja.letra,
            style = estiloTexto(24.sp, FontWeight.Bold, 30.sp),
            textAlign = TextAlign.Center,
            modifier = Modifier
                .fillMaxWidth()
                .background(BtVeredicto.Franja.fondo, RoundedCornerShape(18.dp))
                .padding(horizontal = 16.dp, vertical = 12.dp),
        )
    }
    datos.primerEscaneo?.let { texto ->
        // «Entró a las 9:37 p. m. · hace 4 min» y, en otro renglón y en negritas, la puerta por la que entró.
        val (cuando, puerta) = partirEntradaPrevia(texto)
        Spacer(Modifier.height(16.dp))
        Linea(cuando, c, estiloTexto(22.sp, FontWeight.Normal, 28.sp), alfa = 0.92f)
        if (puerta != null) Linea(puerta, c, estiloTexto(22.sp, FontWeight.Bold, 28.sp))
    }
    datos.puertaCorrecta?.let { puerta -> CartelDePuerta(puerta, c) }
    // Sin nombre y sin señal el «nombre» es el folio: «Boleto» chico y el folio solo, grande (antes salía dos veces).
    val folioEsElNombre = nombreEsElFolio(datos.nombre, datos.codigo)
    datos.nombre?.let { nombre ->
        Spacer(Modifier.height(18.dp))
        if (folioEsElNombre) {
            Linea("Boleto", c, estiloTexto(22.sp, FontWeight.SemiBold, 28.sp), alfa = 0.78f)
            Linea(datos.codigo.orEmpty(), c, estiloAncho(40.sp, 46.sp), maxLineas = 2)
        } else {
            Linea(nombre, c, estiloAncho(36.sp, 40.sp), maxLineas = 3)
        }
    }
    datos.seccion?.let {
        Spacer(Modifier.height(6.dp))
        Linea(it, c, estiloAncho(28.sp, 32.sp, FontWeight.SemiBold))
    }
    datos.filaAsiento?.let { Linea(it, c, estiloTexto(24.sp, FontWeight.Medium, 30.sp), alfa = 0.82f) }
    datos.tipoDeBoleto?.let {
        Spacer(Modifier.height(12.dp))
        Text(
            it,
            color = tintaSobreLetra(c),
            style = estiloTexto(20.sp, FontWeight.SemiBold, 24.sp),
            textAlign = TextAlign.Center,
            maxLines = 2,
            modifier = Modifier
                .background(c.letra, RoundedCornerShape(50))
                .padding(horizontal = 20.dp, vertical = 8.dp),
        )
    }
    datos.codigo?.takeUnless { folioEsElNombre }?.let {
        Spacer(Modifier.height(12.dp))
        Linea("Boleto $it", c, TextStyle(fontFamily = V4Fuentes.Mono, fontSize = 20.sp, lineHeight = 26.sp), alfa = 0.62f)
    }
    // Rechazo y sistema: el motivo con las palabras de la puerta y qué hacer. Si ya hay cartel de puerta, el cartel dice el motivo.
    if (datos.puertaCorrecta == null) {
        datos.detalle?.let {
            Spacer(Modifier.height(18.dp))
            Linea(it, c, estiloTexto(26.sp, FontWeight.Bold, 32.sp))
        }
    }
    datos.consejo?.let {
        Spacer(Modifier.height(10.dp))
        Linea(it, c, estiloTexto(22.sp, FontWeight.Normal, 29.sp), alfa = 0.88f)
    }
}

/** «Este boleto entra por / Puerta Sur →»: tarjeta blanca con el nombre de la puerta correcta en grande. */
@Composable
private fun CartelDePuerta(puerta: String, c: BtVeredictoColor) {
    Spacer(Modifier.height(16.dp))
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(28.dp))
            .background(c.letra)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Este boleto entra por", color = c.fondo.copy(alpha = 0.78f), style = estiloTexto(15.sp, FontWeight.SemiBold, 20.sp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            Text(
                rotuloDePuerta(puerta),
                color = c.fondo,
                style = estiloAncho(34.sp, 40.sp),
                textAlign = TextAlign.Center,
                maxLines = 2,
                modifier = Modifier.weight(1f, fill = false),
            )
            Spacer(Modifier.width(10.dp))
            Icon(painterResource(V4Gl.ArrowRight), contentDescription = null, tint = c.fondo, modifier = Modifier.size(30.dp))
        }
    }
}

@Composable
private fun Linea(
    texto: String,
    c: BtVeredictoColor,
    estilo: TextStyle,
    alfa: Float = 1f,
    maxLineas: Int = Int.MAX_VALUE,
) {
    Text(
        texto,
        color = c.letra.copy(alpha = alfa),
        style = estilo,
        textAlign = TextAlign.Center,
        maxLines = maxLineas,
        modifier = Modifier.fillMaxWidth(),
    )
}

/** El botón de abajo (64 dp, ancho completo) y, cuando no pasa, «Llamar a supervisión» (56 dp) a un toque. */
@Composable
private fun Pie(
    datos: DatosVeredicto,
    c: BtVeredictoColor,
    onSiguiente: () -> Unit,
    onLlamar: () -> Unit,
    onNoPasa: (() -> Unit)? = null,
    onDejarPasar: (() -> Unit)? = null,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        BotonDeVeredicto(datos.accion, c, principal = true, onClick = onSiguiente)
        if (onDejarPasar != null) BotonDeVeredicto("Dejar pasar a mano", c, principal = false, onClick = onDejarPasar)
        // PIDE ID: si la persona revisa y no pasa, la entrada ya contada se deshace desde aquí, sin ir al historial.
        if (onNoPasa != null) BotonDeVeredicto("No pasa · deshacer entrada", c, principal = false, onClick = onNoPasa, icono = V4Gl.ArrowCounterClockwise)
        if (datos.puedeLlamar) BotonDeVeredicto("Llamar a supervisión", c, principal = false, onClick = onLlamar, icono = V4GlEquipo.PhoneCallBold)
    }
}

@Composable
private fun BotonDeVeredicto(
    texto: String,
    c: BtVeredictoColor,
    principal: Boolean,
    onClick: () -> Unit,
    @DrawableRes icono: Int? = null,
) {
    val forma = RoundedCornerShape(50)
    val tinta = if (principal) tintaSobreLetra(c) else c.letra
    Row(
        Modifier
            .fillMaxWidth()
            // Acostado los botones bajan un poco: lo que dice el boleto se quedaba a medio renglón.
            .heightIn(min = if (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp < 480) 48.dp else if (principal) 64.dp else 56.dp)
            .then(
                if (principal) {
                    Modifier.shadow(10.dp, forma, clip = false, ambientColor = Color.Black.copy(alpha = 0.25f), spotColor = Color.Black.copy(alpha = 0.35f))
                } else {
                    Modifier
                },
            )
            .clip(forma)
            .then(
                if (principal) {
                    Modifier.background(c.letra)
                } else {
                    Modifier.background(c.letra.copy(alpha = 0.14f)).border(1.5.dp, c.letra.copy(alpha = 0.55f), forma)
                },
            )
            .clickable(role = Role.Button, onClickLabel = texto, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = if (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp < 480) 4.dp else 8.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icono != null) {
            Icon(painterResource(icono), contentDescription = null, tint = tinta, modifier = Modifier.size(24.dp))
            Spacer(Modifier.width(10.dp))
        }
        Text(
            texto,
            color = tinta,
            style = if (principal) estiloAncho(22.sp, 28.sp, FontWeight.SemiBold) else estiloTexto(18.sp, FontWeight.Bold),
            textAlign = TextAlign.Center,
        )
    }
}

/** Rayas diagonales suaves: PIDE ID sin señal («sin comprobar») no se confunde con un PASE de un vistazo. */
@Composable
private fun Rayas(color: Color) {
    Canvas(Modifier.fillMaxSize()) {
        val paso = 30.dp.toPx()
        val grosor = 10.dp.toPx()
        var x = -size.height
        while (x < size.width) {
            drawLine(color.copy(alpha = 0.10f), Offset(x, size.height), Offset(x + size.height, 0f), strokeWidth = grosor)
            x += paso
        }
    }
}

// ───────────────────────── Barras del sistema ─────────────────────────

private fun Context.actividad(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}

/** Mientras el veredicto es claro, los íconos de la barra de estado y de navegación van oscuros; al cerrarse vuelven a como estaban. */
@Composable
private fun IconosDeBarraOscuros(oscuros: Boolean) {
    val vista = LocalView.current
    if (vista.isInEditMode) return
    DisposableEffect(oscuros) {
        val ventana = vista.context.actividad()?.window
        val control = ventana?.let { WindowCompat.getInsetsController(it, vista) }
        val estadoAntes = control?.isAppearanceLightStatusBars
        val navegacionAntes = control?.isAppearanceLightNavigationBars
        control?.isAppearanceLightStatusBars = oscuros
        control?.isAppearanceLightNavigationBars = oscuros
        onDispose {
            if (control != null && estadoAntes != null) control.isAppearanceLightStatusBars = estadoAntes
            if (control != null && navegacionAntes != null) control.isAppearanceLightNavigationBars = navegacionAntes
        }
    }
}
