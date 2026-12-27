package mx.boletera.mobile.ui.v4

import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.ui.comprador.escalaDeLetra
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.ZonaDelEvento
import mx.boletera.mobile.ui.comprador.EventoCard
import mx.boletera.mobile.ui.comprador.lugarDeTarjeta
import mx.boletera.mobile.ui.comprador.textoCantidadBoletos
import mx.boletera.mobile.ui.mapa.rememberMovimientoReducido

/*
 * Inicio con boleto (maqueta 47, Grupo 5): la tarjeta de «Tu próximo evento» con la foto, la cuenta regresiva y «Abrir QR»; debajo,
 * los cuatro accesos (Mis boletos, Cómo llegar, Agregar al calendario, Transferir) y «Destacado». Solo sale cuando hay un boleto
 * que sirve; sin boleto el Inicio sigue con la cartelera. La cuenta se calcula en el teléfono con la hora de inicio de la función.
 */

/**
 * La hora de ahora, viva: se actualiza una vez por minuto, justo cuando cambia el minuto, y SOLO mientras la pantalla está a la
 * vista (en segundo plano se detiene: no gasta batería). Al volver, lee la hora al instante.
 */
@Composable
fun rememberAhoraViva(activo: Boolean = true): State<Long> {
    val ciclo = LocalLifecycleOwner.current.lifecycle
    val ahora = remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(ciclo, activo) {
        if (!activo) return@LaunchedEffect
        ciclo.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                ahora.longValue = System.currentTimeMillis()
                delay(V4InicioBoletoLogica.msHastaElSiguienteMinuto(ahora.longValue))
            }
        }
    }
    return ahora
}

private fun cuentaDe(p: V4ProximoEvento, ahora: Long): V4CuentaRegresiva? =
    p.inicioMs?.let { V4InicioBoletoLogica.cuenta(it, ahora, V4InicioBoletoLogica.zonaDe(p.zonaHoraria)) }

private fun momentoDe(p: V4ProximoEvento, cuenta: V4CuentaRegresiva?): V4Momento =
    cuenta?.momento ?: if (p.esHoy) V4Momento.HOY else V4Momento.ANTES

/** La parte de arriba cuando hay un evento principal: tarjeta, «Más tarde hoy» (si hay otro el mismo día) y los cuatro accesos. */
@Composable
internal fun V4InicioConBoleto(
    principal: V4ProximoEvento,
    eventos: List<EventoCard>,
    otro: V4ProximoEvento?,
    masHoy: Int,
    ahora: Long,
    onAbrirQr: () -> Unit,
    onAcceso: (V4Acceso) -> Unit,
    onIntercambiar: () -> Unit,
    onVerHoy: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val reducido = rememberMovimientoReducido()
    val cuenta = cuentaDe(principal, ahora)
    val momento = momentoDe(principal, cuenta)
    val duracion = if (reducido) 0 else 220
    Column(modifier, verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec)) {
        AnimatedContent(
            targetState = principal,
            transitionSpec = {
                fadeIn(tween(duracion)) togetherWith fadeOut(tween(duracion)) using SizeTransform(clip = false) { _, _ -> tween(duracion) }
            },
            contentKey = { it.eventoId },
            label = "v4-principal",
        ) { p ->
            val delEvento = eventos.firstOrNull { it.id == p.eventoId }
            val cuentaDeP = cuentaDe(p, ahora)
            V4HeroBoleto(
                p = p,
                cuenta = cuentaDeP,
                momento = momentoDe(p, cuentaDeP),
                imagen = delEvento?.imagen ?: p.imagen,
                arte = delEvento?.arte ?: p.arte,
                categoria = delEvento?.categoria,
                onAbrirQr = onAbrirQr,
                modifier = Modifier.padding(horizontal = V4Dim.Pad),
            )
        }
        if (otro != null) V4OtroDelDia(principal, otro, eventos, masHoy, ahora, onIntercambiar, onVerHoy, Modifier.padding(horizontal = V4Dim.Pad))
        val delPrincipal = eventos.firstOrNull { it.id == principal.eventoId }
        val hayLugar = !principal.recinto.isNullOrBlank() || !delPrincipal?.recinto.isNullOrBlank() || !delPrincipal?.ciudad.isNullOrBlank()
        val transferible = principal.transferible && (principal.inicioMs == null || principal.inicioMs > ahora)
        V4Accesos(V4InicioBoletoLogica.accesos(momento, transferible, hayLugar), onAcceso)
    }
}

/* ── La tarjeta ── */

@Composable
private fun V4HeroBoleto(
    p: V4ProximoEvento,
    cuenta: V4CuentaRegresiva?,
    momento: V4Momento,
    imagen: String?,
    arte: ArteEvento?,
    categoria: String?,
    onAbrirQr: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val forma = RoundedCornerShape(V4Dim.RXl)
    val modoDeLaFoto = remember(arte, imagen) { V4InicioBoletoLogica.modoDeImagen(arte, imagen) }
    // Letra grande del sistema (1,3× o más): la foto pasa a banda arriba y el texto va debajo, a todo lo ancho (entrega 9a).
    val letraGrande = letraGrande()
    val modo = if (letraGrande && modoDeLaFoto != V4ModoDeImagen.TILE) V4ModoDeImagen.BANDA else modoDeLaFoto
    // Teléfono acostado: el alto es poco; la tarjeta entera (con «Abrir QR») tiene que caber sin desplazar la columna.
    val compacto = v4Forma() == V4Forma.TELEFONO_H
    val altoMinimo = if (compacto) 112.dp else 224.dp
    // En tableta el cartel crece hasta llenar el alto de la cabecera: con el de teléfono quedaba un hueco debajo.
    val anchoCartel = if (compacto) 64.dp else if (v4Forma().esTableta) 141.dp else 92.dp
    val altoCartel = if (compacto) 86.dp else if (v4Forma().esTableta) 188.dp else 123.dp
    Column(modifier.fillMaxWidth()) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val anchoTarjeta = maxWidth
            Column(
                Modifier
                    .fillMaxWidth()
                    .v4Pulsable(onAbrirQr, "Abrir el QR de ${p.titulo}")
                    .shadow(18.dp, forma, clip = false, ambientColor = tinte.evGlow, spotColor = tinte.evGlow)
                    .clip(forma)
                    .background(tinte.evDeep)
                    .then(if (c.oscuro) Modifier.border(1.dp, Color.White.copy(alpha = 0.08f), forma) else Modifier)
                    .drawBehind {
                        drawRect(
                            Brush.radialGradient(
                                colors = listOf(Color.hsl(tinte.matiz, 0.70f, 0.38f, 0.55f), Color.Transparent),
                                center = Offset(size.width, 0f),
                                radius = size.width * 0.95f,
                            ),
                        )
                    },
            ) {
                // Arriba: foto y título, según el arte que haya. Los cuatro arreglos dejan el título fuera de cualquier cara.
                when (modo) {
                    V4ModoDeImagen.RETRATO -> Box(Modifier.fillMaxWidth().heightIn(min = altoMinimo)) {
                        Box(Modifier.matchParentSize()) {
                            Box(
                                Modifier
                                    .align(Alignment.TopEnd)
                                    .offset(x = 36.dp)
                                    .width(252.dp)
                                    .fillMaxHeight()
                                    .desvanecerALaIzquierdaYAbajo(),
                            ) {
                                V4ImagenEvento(
                                    url = imagen,
                                    titulo = p.titulo,
                                    modifier = Modifier.matchParentSize(),
                                    arte = arte,
                                    uso = UsoArte.CARTEL,
                                    anchoPx = 720,
                                    tituloDeRespaldo = false,
                                )
                            }
                        }
                        Box(Modifier.fillMaxWidth(0.55f).padding(start = 20.dp, top = 20.dp, end = 8.dp, bottom = 16.dp)) {
                            V4TextosDelHero(p, momento, anchoTarjeta * 0.55f - 28.dp)
                        }
                    }

                    V4ModoDeImagen.CARTEL, V4ModoDeImagen.TILE -> {
                        val lado = if (modo == V4ModoDeImagen.CARTEL) anchoCartel else if (compacto) 64.dp else 88.dp
                        if (letraGrande) {
                            // Con letra grande y sin foto (la foto ya pasó a banda), el ícono de la categoría va arriba y el texto debajo.
                            Column(
                                Modifier.fillMaxWidth().padding(start = 20.dp, top = 20.dp, end = 20.dp, bottom = 16.dp),
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                V4IconoCategoria(categoria, tam = lado)
                                V4TextosDelHero(p, momento, anchoTarjeta - 40.dp)
                            }
                        } else Row(
                            Modifier.fillMaxWidth().heightIn(min = altoMinimo).padding(start = 20.dp, top = if (compacto) 14.dp else 20.dp, end = 20.dp, bottom = if (compacto) 8.dp else 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            if (modo == V4ModoDeImagen.CARTEL) {
                                val formaCartel = RoundedCornerShape(16.dp)
                                V4ImagenEvento(
                                    url = imagen,
                                    titulo = p.titulo,
                                    modifier = Modifier.size(anchoCartel, altoCartel).clip(formaCartel).border(1.dp, Color.White.copy(alpha = 0.16f), formaCartel),
                                    arte = arte,
                                    uso = UsoArte.CARTEL,
                                    anchoPx = 480,
                                    tituloDeRespaldo = false,
                                )
                            } else {
                                V4IconoCategoria(categoria, tam = lado)
                            }
                            Box(Modifier.weight(1f)) {
                                V4TextosDelHero(p, momento, anchoTarjeta - 40.dp - 16.dp - lado)
                            }
                        }
                    }

                    V4ModoDeImagen.BANDA -> Column(Modifier.fillMaxWidth()) {
                        Box(Modifier.fillMaxWidth().height(190.dp)) {
                            V4ImagenEvento(
                                url = imagen,
                                titulo = p.titulo,
                                modifier = Modifier.matchParentSize(),
                                arte = arte,
                                uso = UsoArte.WEB,
                                anchoPx = 900,
                                tituloDeRespaldo = false,
                            )
                            Box(
                                Modifier.matchParentSize().background(
                                    Brush.verticalGradient(0.55f to Color.Transparent, 1f to tinte.evDeep),
                                ),
                            )
                        }
                        Box(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 6.dp, bottom = 16.dp)) {
                            V4TextosDelHero(p, momento, anchoTarjeta - 40.dp)
                        }
                    }
                }

                // La cuenta regresiva.
                if (cuenta != null) V4CuentaEnCeldas(cuenta, Modifier.padding(horizontal = 20.dp))

                // Renglón perforado: dos muescas (del color de la pantalla) y una línea punteada champaña.
                val fondo = c.bg
                Canvas(Modifier.fillMaxWidth().padding(top = if (compacto) 6.dp else 14.dp).height(22.dp)) {
                    val y = size.height / 2f
                    drawLine(
                        color = V4Oro.C300.copy(alpha = 0.45f),
                        start = Offset(22.dp.toPx(), y),
                        end = Offset(size.width - 22.dp.toPx(), y),
                        strokeWidth = 1.5.dp.toPx(),
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx())),
                    )
                    drawCircle(fondo, radius = 11.dp.toPx(), center = Offset(0f, y))
                    drawCircle(fondo, radius = 11.dp.toPx(), center = Offset(size.width, y))
                }

                // Abajo: cuántos boletos y dónde, y «Abrir QR» (al lado antes del día; a todo lo ancho hoy y en curso).
                Column(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = if (compacto) 2.dp else 8.dp, bottom = if (compacto) 12.dp else 18.dp)) {
                    // Con letra grande, «Abrir QR» baja a su propio renglón a todo lo ancho (al lado no cabría).
                    if (momento == V4Momento.ANTES && !letraGrande) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Box(Modifier.weight(1f)) { V4PieDelBoleto(p) }
                            V4Boton("Abrir QR", onAbrirQr, estilo = V4EstiloBoton.Champana, icono = V4Gl.QrCodeFill, anchoCompleto = false, alto = if (compacto) 48.dp else 52.dp)
                        }
                    } else {
                        V4PieDelBoleto(p)
                        Spacer(Modifier.height(12.dp))
                        V4Boton("Abrir QR", onAbrirQr, estilo = V4EstiloBoton.Champana, icono = V4Gl.QrCodeFill, alto = 52.dp)
                    }
                }
            }
        }
        // El crédito de la foto (licencias que lo exigen): 13 sp, y lleva a la página de la foto si el API la manda.
        if (arte != null && arte.tieneCredito && modo != V4ModoDeImagen.TILE) {
            val contexto = LocalContext.current
            V4CreditoDeFoto(arte, "Foto", Modifier.align(Alignment.End).padding(top = 8.dp, end = 4.dp))
        }
    }
}

/** La foto se desvanece hacia la izquierda y hacia abajo, para que el título y la cuenta queden sobre color liso. */
internal fun Modifier.desvanecerALaIzquierdaYAbajo(): Modifier = this
    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        drawRect(Brush.horizontalGradient(0f to Color.Transparent, 0.42f to Color.Black), blendMode = BlendMode.DstIn)
        drawRect(Brush.verticalGradient(0.60f to Color.Black, 1f to Color.Transparent), blendMode = BlendMode.DstIn)
    }

/** Sobretítulo, título, fecha y recinto. El título baja de 27 a 24 sp antes de partir una palabra y nunca pasa de tres renglones. */
@Composable
private fun V4TextosDelHero(p: V4ProximoEvento, momento: V4Momento, ancho: Dp) {
    val titulo = rememberTituloQueCabe(p.titulo, ancho)
    Column {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (momento == V4Momento.EN_CURSO) Box(Modifier.size(8.dp).clip(CircleShape).background(V4Modulos.Esmeralda))
            Text(
                V4InicioBoletoLogica.sobretitulo(momento),
                color = V4Oro.C300,
                style = V4Letra.MetaStrong,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Text(
            p.titulo,
            color = Color.White,
            style = titulo,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 8.dp).semantics { heading() },
        )
        Spacer(Modifier.height(14.dp))
        val cuando = V4InicioBoletoLogica.fechaYHoraEn(p.inicioMs, p.zonaHoraria).ifEmpty { V4InicioLogica.fechaDelEvento(p.inicio, p.zonaHoraria) }
        if (cuando.isNotEmpty()) V4LineaConGlifo(V4Gl.CalendarFill, cuando, Color.White.copy(alpha = 0.92f))
        if (!p.recinto.isNullOrBlank()) V4LineaConGlifo(V4Gl.MapPinFill, p.recinto, Color.White.copy(alpha = 0.70f))
        if (p.reprogramado) V4LineaConGlifo(V4Gl.WarningCircleFill, "Cambió de fecha", V4Modulos.Ambar)
    }
}

@Composable
private fun V4LineaConGlifo(@DrawableRes glifo: Int, texto: String, color: Color) {
    Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        V4Icono(glifo, color, modifier = Modifier.padding(top = 1.dp), tam = 18.dp)
        Text(texto, color = color, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
    }
}

/**
 * El estilo del título: 27 sp; si una palabra no cabe en el ancho que hay hasta la foto, baja de uno en uno hasta 24 sp. Con 24 sp
 * una palabra aún más larga se parte, pero nunca se mueve la foto debajo del texto.
 */
@Composable
internal fun rememberTituloQueCabe(titulo: String, ancho: Dp): TextStyle {
    val medidor = rememberTextMeasurer()
    val densidad = LocalDensity.current
    val anchoPx = with(densidad) { ancho.roundToPx() }
    val base = V4Letra.Title
    return remember(titulo, anchoPx, densidad.fontScale, medidor) {
        val palabras = titulo.split(' ', '-', '/', '\n').filter { it.isNotBlank() }
        var elegido = 24
        for (tam in 27 downTo 24) {
            val estilo = base.copy(fontSize = tam.sp, lineHeight = (tam + 3).sp)
            val cabe = palabras.all { w -> medidor.measure(w, estilo, softWrap = false, maxLines = 1).size.width <= anchoPx }
            if (cabe) {
                elegido = tam
                break
            }
        }
        base.copy(fontSize = elegido.sp, lineHeight = (elegido + 3).sp)
    }
}

@Composable
private fun V4PieDelBoleto(p: V4ProximoEvento) {
    Column {
        Text(
            textoCantidadBoletos(p.boletos),
            color = Color.White,
            style = V4Letra.Strong.copy(fontSize = 17.sp, lineHeight = 21.sp),
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        if (p.detalleDelPie.isNotEmpty()) {
            Text(
                p.detalleDelPie,
                color = Color.White.copy(alpha = 0.66f),
                style = V4Letra.Label.copy(fontWeight = FontWeight.Normal),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 1.dp),
            )
        }
    }
}

/** Tres, dos o una celda de cuenta regresiva; ya empezada la función, una celda ancha con «Empezó hace …». */
@Composable
internal fun V4CuentaEnCeldas(cuenta: V4CuentaRegresiva, modifier: Modifier = Modifier) {
    val forma = RoundedCornerShape(18.dp)
    val celda = Modifier
        .heightIn(min = 68.dp)
        .clip(forma)
        .background(Color.White.copy(alpha = 0.07f))
        .border(1.dp, Color.White.copy(alpha = 0.12f), forma)
    Box(modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = cuenta.descripcion }) {
        val enCurso = cuenta.enCurso
        if (enCurso != null) {
            Box(celda.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), contentAlignment = Alignment.Center) {
                Text(enCurso, color = Color.White, style = V4Letra.FigM, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                cuenta.celdas.forEach { dato ->
                    Column(
                        celda.weight(1f).padding(vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Text(dato.valor, color = Color.White, style = V4Letra.FigL, maxLines = 1)
                        Text(dato.rotulo, color = Color.White.copy(alpha = 0.66f), style = V4Letra.Label, maxLines = 1)
                    }
                }
            }
        }
    }
}

/* ── Accesos ── */

/** Mis boletos, Cómo llegar, Agregar al calendario y Transferir: un mosaico de 64 dp con su glifo y el nombre debajo. */
@Composable
private fun V4Accesos(accesos: List<V4Acceso>, onAcceso: (V4Acceso) -> Unit) {
    // Letra normal: los cuatro en un renglón (glifo arriba, nombre debajo). Con letra grande (1,3×) pasan a 2×2 con el glifo a la
    // izquierda del nombre, y con el tope de Android (1,6× o más) a una columna: los nombres no se parten ni se cortan (entrega 9a).
    val escala = escalaDeLetra()
    val columnas = when {
        escala >= 1.6f -> 1
        letraGrande() -> 2
        else -> accesos.size.coerceAtLeast(1)
    }
    if (columnas == accesos.size.coerceAtLeast(1) && !letraGrande()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            accesos.forEach { a -> V4Mosaico(a, Modifier.weight(1f), alLado = false, onAcceso) }
        }
    } else {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            accesos.chunked(columnas).forEach { renglon ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    renglon.forEach { a -> V4Mosaico(a, Modifier.weight(1f), alLado = true, onAcceso) }
                    repeat(columnas - renglon.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

/** Un acceso: el glifo 3D del módulo y su nombre, debajo (`alLado = false`) o a su derecha (letra grande). */
@Composable
private fun V4Mosaico(a: V4Acceso, modifier: Modifier, alLado: Boolean, onAcceso: (V4Acceso) -> Unit) {
    val nombre = when (a) {
        V4Acceso.MIS_BOLETOS -> "Mis boletos"
        V4Acceso.COMO_LLEGAR -> "Cómo llegar"
        V4Acceso.CALENDARIO -> "Agregar al calendario"
        V4Acceso.TRANSFERIR -> "Transferir"
    }
    val clave = when (a) {
        V4Acceso.MIS_BOLETOS -> "boletos"
        V4Acceso.COMO_LLEGAR -> "como_llegar"
        V4Acceso.CALENDARIO -> "agregar_calendario"
        V4Acceso.TRANSFERIR -> "transferencias"
    }
    V4MosaicoDeAccion(nombre, clave, modifier, alLado) { onAcceso(a) }
}

/** Un acceso con su ícono 3D: el nombre debajo o, con letra grande, al lado. Lo comparten Inicio y el boleto. */
@Composable
internal fun V4MosaicoDeAccion(
    nombre: String,
    clave: String,
    modifier: Modifier,
    alLado: Boolean,
    descripcion: String = nombre,
    habilitado: Boolean = true,
    onClick: () -> Unit,
) {
    // Íconos 3D de módulo (claro y oscuro): el cuadro ocupa ~83 % del lienzo, así que un lienzo de 77 dp da un cuadro de 64 dp
    // (y uno de 63 dp, de 52 dp, el de los mosaicos de letra grande).
    val glifo: @Composable () -> Unit = {
        val cuadro = if (alLado) 52.dp else 64.dp
        val lienzo = if (alLado) 63.dp else 77.dp
        Box(Modifier.size(cuadro), contentAlignment = Alignment.Center) {
            V4IconoModulo(clave, modifier = Modifier.requiredSize(lienzo), tam = lienzo)
        }
    }
    if (alLado) {
        Row(
            modifier
                .heightIn(min = 64.dp)
                .alpha(if (habilitado) 1f else 0.4f)
                .clip(RoundedCornerShape(18.dp))
                .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick)
                .padding(horizontal = 6.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            glifo()
            // Una sola palabra se encoge: con letra al doble salía «Transfer / ir».
            if (' ' !in nombre) mx.boletera.mobile.ui.comun.TextoQueSeEncoge(nombre, V4Letra.LabelStrong, LocalV4.current.tx, Modifier.weight(1f))
            else Text(nombre, color = LocalV4.current.tx, style = V4Letra.LabelStrong, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        }
    } else {
        Column(
            modifier
                .alpha(if (habilitado) 1f else 0.4f)
                .clip(RoundedCornerShape(18.dp))
                .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick)
                .padding(horizontal = 2.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            glifo()
            Text(
                nombre,
                color = LocalV4.current.tx,
                style = V4Letra.LabelStrong,
                textAlign = TextAlign.Center,
                maxLines = 3,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
    }
}

/* ── Otro evento el mismo día ── */

/** El otro evento del mismo día y, si hay más, «+2 más hoy». */
@Composable
internal fun V4OtroDelDia(
    principal: V4ProximoEvento,
    otro: V4ProximoEvento,
    eventos: List<EventoCard>,
    masHoy: Int,
    ahora: Long,
    onIntercambiar: () -> Unit,
    onVerHoy: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val delOtro = eventos.firstOrNull { it.id == otro.eventoId }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        V4OtroHoy(
            rotulo = V4InicioBoletoLogica.rotuloDelOtro(principal, otro, ahora, V4InicioBoletoLogica.zonaDe(principal.zonaHoraria)),
            otro = otro,
            imagen = delOtro?.imagen ?: otro.imagen,
            arte = delOtro?.arte ?: otro.arte,
            onClick = onIntercambiar,
        )
        if (masHoy > 0) V4Chip("+$masHoy más hoy", seleccionado = false, onClick = onVerHoy, modifier = Modifier.heightIn(min = 48.dp))
    }
}

/** «Más tarde hoy · Gala de Ballet · 18:00 · 2 boletos»: tarjeta compacta de 76 dp; al tocarla intercambia lugar con la principal. */
@Composable
private fun V4OtroHoy(
    rotulo: String,
    otro: V4ProximoEvento,
    imagen: String?,
    arte: ArteEvento?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val hora = V4InicioBoletoLogica.fechaYHora(otro.inicioMs, V4InicioBoletoLogica.zonaDe(otro.zonaHoraria)).substringAfterLast(" · ", "")
    val zonaDelOtro = otro.inicioMs?.let { ZonaDelEvento.etiqueta(otro.zonaHoraria, it) }.orEmpty()
    val linea = listOf(otro.titulo, hora, zonaDelOtro, textoCantidadBoletos(otro.boletos)).filter { it.isNotEmpty() }.joinToString(" · ")
    V4Tarjeta(
        modifier = modifier,
        radio = V4Dim.RLg,
        onClick = onClick,
        etiquetaDeToque = "$rotulo: $linea. Ponerlo como principal",
        relleno = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
    ) {
        Row(Modifier.heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            V4ImagenEvento(
                url = imagen,
                titulo = otro.titulo,
                modifier = Modifier.size(52.dp).clip(RoundedCornerShape(14.dp)),
                arte = arte,
                uso = UsoArte.ICONO,
                anchoPx = 160,
                tituloDeRespaldo = false,
            )
            Column(Modifier.weight(1f)) {
                Text(rotulo, color = c.goldText, style = V4Letra.MetaStrong, maxLines = 1)
                Text(linea, color = c.tx, style = V4Letra.LabelStrong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
            }
            V4Icono(V4Gl.CaretRight, c.goldText, tam = 20.dp)
        }
    }
}

/* ── Destacado ── */

/** Con boleto, «Destacado» baja justo debajo de los accesos: una tarjeta con el evento más destacado de la cartelera. */
@Composable
internal fun V4Destacado(e: EventoCard, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
        V4Seccion("Destacado")
        V4Tarjeta(
            radio = V4Dim.RLg,
            onClick = onClick,
            etiquetaDeToque = "Ver ${e.titulo}",
            relleno = PaddingValues(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                V4ImagenEvento(
                    url = e.imagen,
                    titulo = e.titulo,
                    modifier = Modifier.size(84.dp).clip(RoundedCornerShape(16.dp)),
                    arte = e.arte,
                    uso = UsoArte.TARJETA,
                    anchoPx = 320,
                    tituloDeRespaldo = false,
                )
                Column(Modifier.weight(1f)) {
                    Text(e.titulo, color = c.tx, style = V4Letra.Section, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val meta = listOfNotNull(
                        V4InicioBoletoLogica.fechaYHoraEn(e.inicio, e.zonaHoraria).takeIf { it.isNotEmpty() },
                        lugarDeTarjeta(e),
                    ).joinToString(" · ")
                    if (meta.isNotEmpty()) {
                        Text(meta, color = c.tx3, style = V4Letra.Label.copy(fontWeight = FontWeight.Normal), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                    }
                }
            }
        }
    }
}
