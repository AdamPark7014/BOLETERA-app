package mx.boletera.mobile.ui.v4

import androidx.annotation.DrawableRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.comun.animacionesActivas

/*
 * Componentes del diseño v4. Mismos nombres que en iPhone cuando se pudo (V4Boton, V4BotonIcono, V4Tarjeta, V4Chip,
 * V4Segmentado, V4Pastilla, V4Insignia, V4Fila, V4Seccion, V4Estado, V4Esqueleto, V4BarraInferior, V4HojaModal,
 * V4PanelInferior, V4ImagenEvento, V4IconoModulo). Todos leen `LocalV4`/`LocalV4Tinte`: se usan dentro de `V4Tema`.
 *
 * Reglas del sistema: un solo botón principal por pantalla (negro con letra champaña; en Noche, champaña con letra negra);
 * objetivos de 48 dp (mínimo 44); 8 dp entre objetivos; una sola capa de tarjeta; sin mayúsculas forzadas.
 */

/** Cómo se ve un botón. */
enum class V4EstiloBoton {
    /** Negro con letra champaña (Noche: champaña con letra negra). Uno por pantalla: comprar, continuar, confirmar. */
    Primario,

    /** Champaña claro con letra negra: «Ver boleto» sobre una tarjeta oscura. */
    Champana,

    /** Blanco con filo: Compartir, acciones al lado de otra principal. */
    Secundario,

    /** Gris tonal: Cancelar, Sin lugares. */
    Suave,

    /** Rojo suave: Anular venta. */
    Peligro,

    /** Solo texto: «Listo, volver al mapa». */
    Texto,
}

private class V4Pintura(val fondo: Color, val letra: Color, val filo: Color)

@Composable
fun V4Boton(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    estilo: V4EstiloBoton = V4EstiloBoton.Primario,
    @DrawableRes icono: Int? = null,
    habilitado: Boolean = true,
    cargando: Boolean = false,
    anchoCompleto: Boolean = true,
    alto: Dp = V4Dim.Boton,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val fuente = remember { MutableInteractionSource() }
    val presionado by fuente.collectIsPressedAsState()
    val escala by animateFloatAsState(if (presionado && habilitado) 0.97f else 1f, tween(120), label = "v4-boton")
    val activo = habilitado && !cargando
    val pintura = if (!habilitado) {
        V4Pintura(c.bg2, c.tx3, Color.Transparent)
    } else {
        when (estilo) {
            V4EstiloBoton.Primario -> V4Pintura(c.ink, c.onInk, if (c.oscuro) Color.Transparent else V4Oro.C500.copy(alpha = 0.45f))
            V4EstiloBoton.Champana -> V4Pintura(if (c.oscuro) V4Oro.C300 else V4Oro.C200, V4Negro, Color.Transparent)
            V4EstiloBoton.Secundario -> V4Pintura(c.card, c.tx, c.line2)
            V4EstiloBoton.Suave -> V4Pintura(c.bg2, c.tx2, Color.Transparent)
            V4EstiloBoton.Peligro -> V4Pintura(c.badBg, c.bad, Color.Transparent)
            V4EstiloBoton.Texto -> V4Pintura(Color.Transparent, c.tx2, Color.Transparent)
        }
    }
    val fondo = pintura.fondo
    val letra = pintura.letra
    val filo = pintura.filo
    val conSombra = habilitado && (estilo == V4EstiloBoton.Primario || estilo == V4EstiloBoton.Champana)
    Row(
        modifier
            .then(if (anchoCompleto) Modifier.fillMaxWidth() else Modifier.widthIn(min = 120.dp))
            .heightIn(min = alto)
            .scale(escala)
            .then(if (conSombra) Modifier.v4Sombra(2, forma) else Modifier)
            .clip(forma)
            .background(fondo)
            .then(if (filo != Color.Transparent) Modifier.border(1.dp, filo, forma) else Modifier)
            .clickable(
                interactionSource = fuente,
                indication = null,
                enabled = activo,
                role = Role.Button,
                onClick = onClick,
            )
            .padding(horizontal = 24.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (cargando) {
            CircularProgressIndicator(Modifier.size(20.dp), color = letra, strokeWidth = 2.dp)
            Spacer(Modifier.width(10.dp))
        } else if (icono != null) {
            V4Icono(icono, letra, tam = 20.dp)
            Spacer(Modifier.width(8.dp))
        }
        // Hasta cuatro renglones: con letra grande «Comprar · 2 boletos · $1,562.40» crece de alto y el precio no se corta.
        V4TextoCenido(texto, letra, V4Letra.Strong)
    }
}

/**
 * Texto centrado que mide lo que ocupa su renglón más largo: al partirse en dos, un texto normal se queda con todo el ancho y el ícono
 * de al lado sale lejos, pegado a la orilla del botón.
 */
@Composable
internal fun V4TextoCenido(texto: String, color: Color, estilo: TextStyle, modifier: Modifier = Modifier) {
    val renglon = remember { intArrayOf(0) }
    Text(
        texto,
        color = color,
        style = estilo,
        maxLines = 4,
        overflow = TextOverflow.Ellipsis,
        textAlign = TextAlign.Center,
        onTextLayout = { r ->
            renglon[0] = kotlin.math.ceil((0 until r.lineCount).maxOf { r.getLineRight(it) - r.getLineLeft(it) }).toInt()
        },
        modifier = modifier.layout { medible, limites ->
            val m = medible.measure(limites)
            val ancho = if (renglon[0] in 1 until m.width) renglon[0].coerceAtLeast(limites.minWidth) else m.width
            layout(ancho, m.height) { m.place((ancho - m.width) / 2, 0) }
        },
    )
}

/** Letra con tope para lo que vive en un cuadro de medida fija (la fecha sobre un cartel, la cifra dentro de un anillo). */
@Composable
internal fun V4LetraTopada(tope: Float = 1.2f, contenido: @Composable () -> Unit) {
    val d = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(d.density, d.fontScale.coerceAtMost(tope)), content = contenido)
}

/**
 * Botón redondo con un glifo: atrás, buscar, compartir, guardar, campana. `sobreArte`: va encima de una foto (vidrio oscuro con
 * filo claro). Mide 44 dp y reserva 48 dp de zona táctil.
 */
@Composable
fun V4BotonIcono(
    @DrawableRes glifo: Int,
    descripcion: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    sobreArte: Boolean = false,
    tinte: Color? = null,
    tam: Dp = 44.dp,
) {
    val c = LocalV4.current
    val fuente = remember { MutableInteractionSource() }
    val presionado by fuente.collectIsPressedAsState()
    val escala by animateFloatAsState(if (presionado) 0.94f else 1f, tween(120), label = "v4-icono")
    Box(
        modifier
            .size(maxOf(tam, V4Dim.Tap))
            .scale(escala)
            .clip(CircleShape)
            .clickable(interactionSource = fuente, indication = null, role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        val fondo = if (sobreArte) Color.Black.copy(alpha = 0.46f) else c.card
        val filo = if (sobreArte) Color.White.copy(alpha = 0.16f) else if (c.oscuro) c.line2 else Color.Transparent
        Box(
            Modifier
                .size(tam)
                .then(if (sobreArte) Modifier else Modifier.v4Sombra(1, CircleShape))
                .clip(CircleShape)
                .background(fondo)
                .border(1.dp, filo, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            V4Icono(glifo, tinte ?: if (sobreArte) Color.White else c.tx, tam = 22.dp)
        }
    }
}

/** Tarjeta de una sola capa (nada de cajas dentro de cajas: dentro van filas con línea de 1 px). */
@Composable
fun V4Tarjeta(
    modifier: Modifier = Modifier,
    radio: Dp = V4Dim.RLg,
    onClick: (() -> Unit)? = null,
    etiquetaDeToque: String? = null,
    relleno: PaddingValues = PaddingValues(0.dp),
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(radio)
    Column(
        modifier
            .v4Sombra(1, forma)
            .clip(forma)
            .then(if (c.tarjeta != null) Modifier.background(c.tarjeta) else Modifier.background(c.card))
            .then(if (c.oscuro) Modifier.border(1.dp, c.filoDeTarjeta ?: c.line, forma) else Modifier)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClickLabel = etiquetaDeToque, onClick = onClick) else Modifier)
            .padding(relleno),
        content = contenido,
    )
}

/** Línea de 1 px entre filas de una tarjeta. */
@Composable
fun V4Linea(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(1.dp).background(LocalV4.current.line))
}

/** Ficha de filtro (Todo, Esta semana, Música): activa = negro con letra champaña. */
@Composable
fun V4Chip(
    texto: String,
    seleccionado: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    @DrawableRes icono: Int? = null,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val fondo by animateColorAsState(if (seleccionado) c.ink else c.card, tween(220), label = "v4-chip")
    // Dentro de un módulo la elegida va en su color, como los filtros y el selector.
    val pintada = if (seleccionado) v4ModuloQuePinta() else null
    val letra = if (pintada != null) Color.White else if (seleccionado) c.onInk else c.tx
    Row(
        modifier
            .heightIn(min = 40.dp)
            .clip(forma)
            .then(if (pintada != null) Modifier.background(v4Degradado(pintada)) else Modifier.background(fondo))
            .border(1.dp, if (seleccionado) Color.Transparent else c.line2, forma)
            .selectable(selected = seleccionado, role = Role.Tab, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (icono != null) {
            V4Icono(icono, letra, tam = 18.dp)
            Spacer(Modifier.width(6.dp))
        }
        Text(texto, color = letra, style = V4Letra.LabelStrong, maxLines = 1)
    }
}

/** Pastilla que solo informa («Música», «Todo público», «Platea baja · F 11 y 12»). `modulo` = clave del ícono de módulo. */
@Composable
fun V4Pastilla(
    texto: String,
    modifier: Modifier = Modifier,
    fondo: Color = LocalV4.current.card,
    letra: Color = LocalV4.current.tx,
    modulo: String? = null,
    filo: Color? = null,
    maxLineas: Int = 1,
) {
    val forma = RoundedCornerShape(50)
    Row(
        modifier
            .clip(forma)
            .background(fondo)
            .then(if (filo != null) Modifier.border(1.dp, filo, forma) else Modifier)
            .padding(start = if (modulo != null) 6.dp else 14.dp, end = 14.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (modulo != null) {
            V4IconoModulo(modulo, tam = 24.dp)
            Spacer(Modifier.width(8.dp))
        }
        Text(texto, color = letra, style = V4Letra.LabelStrong, maxLines = maxLineas, overflow = TextOverflow.Ellipsis)
    }
}

/** Para qué sirve el color de una insignia: nunca decoración. */
enum class V4Tono { Ok, Atencion, Error, Info, Neutro }

/** Estado corto con punto: Pagado, Por vencer, Vencido, En vivo. */
@Composable
fun V4Insignia(texto: String, tono: V4Tono, modifier: Modifier = Modifier, lineas: Int = 1) {
    val c = LocalV4.current
    val (fondo, letra) = when (tono) {
        V4Tono.Ok -> c.okBg to c.ok
        V4Tono.Atencion -> c.warnBg to c.warn
        V4Tono.Error -> c.badBg to c.bad
        V4Tono.Info -> c.infoBg to c.info
        V4Tono.Neutro -> c.bg2 to c.tx2
    }
    Row(
        modifier.clip(RoundedCornerShape(50)).background(fondo).padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(6.dp).clip(CircleShape).background(letra))
        Spacer(Modifier.width(6.dp))
        Text(texto, color = letra, style = V4Letra.MetaStrong, maxLines = lineas)
    }
}

/** Dos o tres opciones en una cápsula (Plano · 3D, Precio · Ocupación, Hoy · 7 días · 30 días). */
@Composable
fun V4Segmentado(
    opciones: List<String>,
    indice: Int,
    onElegir: (Int) -> Unit,
    modifier: Modifier = Modifier,
    alto: Dp = 44.dp,
    sobreArte: Boolean = false,
) {
    val c = LocalV4.current
    val pintada = v4ModuloQuePinta()?.takeIf { !sobreArte }
    val forma = RoundedCornerShape(50)
    // Con letra al tope (2,0×) tres opciones lado a lado ya no caben sin partir una palabra («Compra / r»): van una bajo otra.
    if (opciones.size >= 3 && LocalDensity.current.fontScale >= 1.6f) {
        val formaApilada = RoundedCornerShape(26.dp)
        Column(
            modifier
                .clip(formaApilada)
                .background(if (sobreArte) Color.Black.copy(alpha = 0.40f) else c.bg2)
                .padding(3.dp)
                .selectableGroup(),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            opciones.forEachIndexed { i, texto ->
                val activo = i == indice
                val fondo by animateColorAsState(if (!activo) Color.Transparent else if (c.oscuro) c.tx.copy(alpha = 0.18f) else c.card, tween(220), label = "v4-seg-apilado")
                Box(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = alto)
                        .then(if (activo && !c.oscuro) Modifier.v4Sombra(1, formaApilada) else Modifier)
                        .clip(RoundedCornerShape(23.dp))
                        .then(if (activo && pintada != null) Modifier.background(v4Degradado(pintada)) else Modifier.background(fondo))
                        .selectable(selected = activo, role = Role.Tab, onClick = { onElegir(i) })
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        texto,
                        color = if (activo) (if (pintada != null) Color.White else c.tx) else if (sobreArte) Color.White.copy(alpha = 0.86f) else c.tx3,
                        style = if (activo) V4Letra.LabelStrong else V4Letra.Label,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
        return
    }
    Row(
        modifier
            .clip(forma)
            .background(if (sobreArte) Color.Black.copy(alpha = 0.40f) else c.bg2)
            .padding(3.dp)
            // Con letra grande una opción puede partirse en dos o tres renglones: todas igualan su alto y ninguna se corta.
            .height(IntrinsicSize.Min)
            .selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        opciones.forEachIndexed { i, texto ->
            val activo = i == indice
            // De noche la pastilla se aclara: con el tono de tarjeta quedaba más oscura que la pista y no se veía cuál va.
            val fondo by animateColorAsState(if (!activo) Color.Transparent else if (c.oscuro) c.tx.copy(alpha = 0.18f) else c.card, tween(220), label = "v4-seg")
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .heightIn(min = alto - 6.dp)
                    .then(if (activo && !c.oscuro) Modifier.v4Sombra(1, forma) else Modifier)
                    .clip(forma)
                    .then(if (activo && pintada != null) Modifier.background(v4Degradado(pintada)) else Modifier.background(fondo))
                    .selectable(selected = activo, role = Role.Tab, onClick = { onElegir(i) })
                    .padding(horizontal = if (opciones.size >= 4) 6.dp else 10.dp, vertical = 6.dp),
                contentAlignment = Alignment.Center,
            ) {
                val tinta = if (activo) (if (pintada != null) Color.White else c.tx) else if (sobreArte) Color.White.copy(alpha = 0.86f) else c.tx3
                val letra = if (activo) V4Letra.LabelStrong else V4Letra.Label
                // Una sola palabra se encoge un poco antes que partirse («Reembolso / s»); con varias, baja de renglón.
                if (' ' in texto) Text(texto, color = tinta, style = letra, textAlign = TextAlign.Center, maxLines = 3)
                else mx.boletera.mobile.ui.comun.TextoQueSeEncoge(texto, letra, tinta)
            }
        }
    }
}

/**
 * Título de sección (20 sp) con una acción a la derecha. Por omisión va en el color del evento («Mapa completo» dentro del evento);
 * las pestañas (Inicio, Buscar) pasan `colorAccion` y todos sus enlaces llevan un solo color, no el del último evento que se vio.
 */
@Composable
fun V4Seccion(
    titulo: String,
    modifier: Modifier = Modifier,
    accion: String? = null,
    @DrawableRes glifoAccion: Int? = null,
    onAccion: (() -> Unit)? = null,
    colorAccion: Color? = null,
) {
    val c = LocalV4.current
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            titulo,
            color = c.tx,
            style = V4Letra.Section,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        if (accion != null && onAccion != null) {
            Row(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .clip(RoundedCornerShape(50))
                    .clickable(role = Role.Button, onClick = onAccion)
                    .padding(start = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val colorDeLaAccion = colorAccion ?: LocalV4.current.goldText
                if (glifoAccion != null) {
                    V4Icono(glifoAccion, colorDeLaAccion, tam = 16.dp)
                    Spacer(Modifier.width(6.dp))
                }
                Text(accion, color = colorDeLaAccion, style = V4Letra.LabelStrong, maxLines = 1)
            }
        }
    }
}

/**
 * Fila de una lista dentro de una tarjeta: ícono de módulo a la izquierda (`modulo` = su clave), título y subtítulo, y lo que
 * haga falta a la derecha (cifra, insignia, flecha). `conLinea` pone la línea de 1 px arriba, alineada con el texto.
 */
@Composable
fun V4Fila(
    titulo: String,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    modulo: String? = null,
    tamIcono: Dp = 40.dp,
    onClick: (() -> Unit)? = null,
    conLinea: Boolean = false,
    fin: (@Composable RowScope.() -> Unit)? = null,
    /** Una acción pequeña pegada bajo el texto (p. ej. «Seguir»), dentro de la misma fila y no colgando debajo de ella. */
    abajo: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val c = LocalV4.current
    Column(
        modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier),
    ) {
        if (conLinea) V4Linea(Modifier.padding(start = if (modulo != null) tamIcono + 12.dp + 16.dp else 16.dp))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (modulo != null) {
                V4IconoModulo(modulo, tam = tamIcono)
                Spacer(Modifier.width(12.dp))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (subtitulo != null) Text(subtitulo, color = c.tx3, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (abajo != null) abajo()
            }
            if (fin != null) {
                Spacer(Modifier.width(12.dp))
                fin()
            }
        }
    }
}

/** Estado vacío, error o sin señal: glifo, título, una frase y hasta dos botones. Nada de pantallas en blanco. */
@Composable
fun V4Estado(
    @DrawableRes glifo: Int,
    titulo: String,
    detalle: String,
    modifier: Modifier = Modifier,
    boton: String? = null,
    onBoton: (() -> Unit)? = null,
    botonExtra: String? = null,
    onBotonExtra: (() -> Unit)? = null,
    tono: V4Tono = V4Tono.Neutro,
    /** Glifo del botón principal; «Reintentar» lleva la flecha circular (maqueta 46) sin que quien llama lo pida. */
    @DrawableRes iconoBoton: Int? = if (boton == "Reintentar") V4Gl.ArrowClockwise else null,
    /** Clave del ícono 3D de la sección: un vacío lleva el mismo dibujo que su acceso en Perfil. Sin clave, el glifo en su círculo. */
    modulo: String? = null,
) {
    val c = LocalV4.current
    val (fondo, tinte) = when (tono) {
        V4Tono.Error -> c.badBg to c.bad
        V4Tono.Atencion -> c.warnBg to c.warn
        V4Tono.Ok -> c.okBg to c.ok
        V4Tono.Info -> c.infoBg to c.info
        V4Tono.Neutro -> c.bg2 to c.tx2
    }
    // Teléfono acostado: dibujo chico y menos aire, para que el botón quede a la vista.
    val bajo = LocalConfiguration.current.screenHeightDp < 480
    Column(
        modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = if (bajo) 12.dp else 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(if (bajo) 6.dp else 12.dp),
    ) {
        if (modulo != null) {
            V4IconoModulo(modulo, tam = if (bajo) 56.dp else 88.dp)
        } else {
            Box(Modifier.size(64.dp).clip(CircleShape).background(fondo), contentAlignment = Alignment.Center) {
                V4Icono(glifo, tinte, tam = 28.dp)
            }
        }
        Text(titulo, color = c.tx, style = V4Letra.Section.equilibrada(), textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
        Text(detalle, color = c.tx2, style = V4Letra.Body.equilibrada(), textAlign = TextAlign.Center)
        if (boton != null && onBoton != null) {
            V4Boton(boton, onBoton, Modifier.padding(top = 8.dp), icono = iconoBoton, anchoCompleto = false)
        }
        if (botonExtra != null && onBotonExtra != null) {
            V4Boton(botonExtra, onBotonExtra, estilo = V4EstiloBoton.Texto, anchoCompleto = false)
        }
    }
}

/** Marcador de lugar mientras llegan los datos: un bloque gris que respira (quieto si el sistema quitó las animaciones). */
@Composable
fun V4Esqueleto(modifier: Modifier = Modifier, radio: Dp = V4Dim.RSm) {
    val c = LocalV4.current
    val animar = animacionesActivas()
    val alfa = if (animar) {
        val t = rememberInfiniteTransition(label = "v4-esqueleto")
        val a by t.animateFloat(0.55f, 1f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "alfa")
        a
    } else {
        0.8f
    }
    Box(modifier.alpha(alfa).clip(RoundedCornerShape(radio)).background(c.bg2))
}

/**
 * Anillo de días de «Tu próximo evento»: pista tenue, arco champaña con punta redonda y la cifra al centro. `progreso` va de 0 a 1
 * y empieza arriba. Un rótulo chico de más de 5 letras («9:00 p. m.») no cabe en el aro: se deja solo la cifra grande.
 */
@Composable
fun V4AnilloDias(
    progreso: Float,
    grande: String,
    chico: String,
    modifier: Modifier = Modifier,
    tam: Dp = 54.dp,
    pista: Color = Color.White.copy(alpha = 0.14f),
    arco: Color = V4Oro.C300,
    letra: Color = Color.White,
) {
    Box(
        modifier.size(tam).semantics { contentDescription = if (chico.isNotEmpty()) "$grande $chico" else grande },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val trazo = 5.dp.toPx()
            val lado = size.minDimension - trazo
            val esquina = Offset(trazo / 2f, trazo / 2f)
            val caja = Size(lado, lado)
            drawArc(pista, 0f, 360f, false, esquina, caja, style = Stroke(width = trazo))
            drawArc(arco, -90f, 360f * progreso.coerceIn(0f, 1f), false, esquina, caja, style = Stroke(width = trazo, cap = StrokeCap.Round))
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(grande, color = letra, style = V4Letra.FigS, maxLines = 1, softWrap = false)
            if (chico.isNotEmpty() && chico.length <= 5) {
                Text(chico, color = letra.copy(alpha = 0.7f), style = V4Letra.Tab, maxLines = 1, softWrap = false)
            }
        }
    }
}

/**
 * Toque con retroalimentación del sistema v4: la pieza se encoge a 98 % mientras se presiona (120 ms) y no pinta onda. Para
 * tarjetas y cartel; los botones y chips ya traen la suya. `etiqueta` es lo que anuncia TalkBack («Ver el evento»).
 */
@Composable
fun Modifier.v4Pulsable(onClick: () -> Unit, etiqueta: String? = null, escalaPulsada: Float = 0.98f): Modifier {
    val fuente = remember { MutableInteractionSource() }
    val presionado by fuente.collectIsPressedAsState()
    val escala by animateFloatAsState(if (presionado) escalaPulsada else 1f, tween(120), label = "v4-pulso")
    return this
        .scale(escala)
        .clickable(interactionSource = fuente, indication = null, role = Role.Button, onClickLabel = etiqueta, onClick = onClick)
}
