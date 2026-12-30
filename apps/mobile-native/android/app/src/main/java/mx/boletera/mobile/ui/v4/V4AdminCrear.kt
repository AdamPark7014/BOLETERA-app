package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.material3.Icon

/*
 * Piezas de formulario de «Crear evento» en el sistema v4 (maquetas 110 a 121 y 136): tarjetas blancas de 28 dp, campos grises con
 * anillo del color del evento al enfocarlos, segmentos champaña del paso a paso, avisos de IA en ámbar y el botón negro fijo abajo.
 * Son genéricas: las pantallas de ui/admin/eventos las arman con el borrador.
 */

/** Tarjeta de formulario: título de sección arriba (con algo opcional a la derecha) y los campos separados por 16 dp. */
@Composable
internal fun V4TarjetaDeFormulario(
    titulo: String?,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    derecha: (@Composable () -> Unit)? = null,
    separacion: Dp = 16.dp,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val c = LocalV4.current
    V4Tarjeta(modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        if (titulo != null) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(titulo, color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                    if (!subtitulo.isNullOrBlank()) Text(subtitulo, color = c.tx2, style = V4Letra.Label, modifier = Modifier.padding(top = 2.dp))
                }
                derecha?.invoke()
            }
            Spacer(Modifier.height(16.dp))
        }
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(separacion), content = contenido)
    }
}

/**
 * Campo de texto de formulario: la etiqueta siempre arriba, el cuerpo gris de 56 dp (o de varias líneas) con borde fino, y al enfocarlo
 * el anillo del color del evento. `error` lo pone en rojo; `aviso` en ámbar (un dato que la IA dejó en duda); `ayuda` es la frase
 * de apoyo. `sobreHueco`: va dentro de un panel gris (una zona abierta), así que el cuerpo se rellena de blanco.
 */
@Composable
internal fun V4CampoForm(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    modifier: Modifier = Modifier,
    marcador: String? = null,
    error: String? = null,
    aviso: String? = null,
    ayuda: String? = null,
    lineas: Int = 1,
    lineasMax: Int = lineas,
    teclado: KeyboardOptions = KeyboardOptions.Default,
    acciones: KeyboardActions = KeyboardActions.Default,
    habilitado: Boolean = true,
    sobreHueco: Boolean = false,
    enfoque: FocusRequester? = null,
    derechaDeEtiqueta: (@Composable () -> Unit)? = null,
    /** Falso cuando el nombre del campo ya se lee al lado (una fila de precio): TalkBack lo sigue diciendo. */
    etiquetaVisible: Boolean = true,
    prefijo: String? = null,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    var enfocado by remember { mutableStateOf(false) }
    val forma = RoundedCornerShape(V4Dim.RMd)
    Column(modifier) {
        if (etiquetaVisible) Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                etiqueta,
                color = if (error != null) c.bad else c.tx2,
                style = V4Letra.LabelStrong,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            derechaDeEtiqueta?.invoke()
        }
        BasicTextField(
            value = valor,
            onValueChange = onCambio,
            enabled = habilitado,
            singleLine = lineas == 1,
            minLines = lineas,
            maxLines = lineasMax,
            textStyle = V4Letra.Body.copy(color = if (habilitado) c.tx else c.tx3),
            cursorBrush = SolidColor(tinte.ev),
            keyboardOptions = teclado,
            keyboardActions = acciones,
            modifier = Modifier
                .fillMaxWidth()
                .then(if (etiquetaVisible) Modifier else Modifier.semantics { contentDescription = etiqueta })
                .then(if (enfoque != null) Modifier.focusRequester(enfoque) else Modifier)
                .onFocusChanged { enfocado = it.isFocused },
            decorationBox = { interno ->
                val borde = when {
                    error != null -> c.bad
                    aviso != null -> c.warn
                    enfocado -> tinte.ev
                    else -> c.line2
                }
                val grueso = error != null || aviso != null || enfocado
                Box(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = V4Dim.Boton)
                        .clip(forma)
                        .background(if (sobreHueco) c.card else c.bg)
                        .border(if (grueso) 2.dp else 1.dp, borde, forma)
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    contentAlignment = if (lineas == 1) Alignment.CenterStart else Alignment.TopStart,
                ) {
                    if (prefijo != null) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(prefijo, color = c.tx2, style = V4Letra.Body)
                            Spacer(Modifier.width(4.dp))
                            Box(Modifier.weight(1f)) { interno() }
                        }
                    } else {
                        if (valor.isEmpty() && marcador != null) Text(marcador, color = c.tx3, style = V4Letra.Body, maxLines = 1)
                        interno()
                    }
                }
            },
        )
        PieDeCampo(error, aviso, ayuda)
    }
}

/** El texto bajo un campo: el error (rojo) manda sobre el aviso (ámbar) y este sobre la ayuda (gris). */
@Composable
private fun PieDeCampo(error: String?, aviso: String?, ayuda: String?) {
    val c = LocalV4.current
    val (texto, color) = when {
        error != null -> error to c.bad
        aviso != null -> aviso to c.warn
        ayuda != null -> ayuda to c.tx3
        else -> return
    }
    Text(texto, color = color, style = V4Letra.Meta, modifier = Modifier.padding(top = 6.dp))
}

/**
 * Un campo que se toca para elegir (fecha, hora): mismo cuerpo que [V4CampoForm] pero con el valor, o el marcador en gris, y un
 * glifo al final. Con `alQuitar` el glifo se cambia por una X que lo vacía.
 */
@Composable
internal fun V4CampoQueSeToca(
    etiqueta: String,
    texto: String,
    marcador: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    @DrawableRes glifo: Int = V4Gl.CalendarDots,
    error: String? = null,
    aviso: String? = null,
    ayuda: String? = null,
    habilitado: Boolean = true,
    sobreHueco: Boolean = false,
    alQuitar: (() -> Unit)? = null,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    Column(modifier) {
        Text(
            etiqueta,
            color = if (error != null) c.bad else c.tx2,
            style = V4Letra.LabelStrong,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(bottom = 8.dp),
        )
        val borde = when {
            error != null -> c.bad
            aviso != null -> c.warn
            else -> c.line2
        }
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = V4Dim.Boton)
                .clip(forma)
                .background(if (sobreHueco) c.card else c.bg)
                .border(if (error != null || aviso != null) 2.dp else 1.dp, borde, forma)
                .clickable(enabled = habilitado, role = Role.Button, onClickLabel = etiqueta, onClick = onClick)
                .padding(start = 16.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                texto.ifBlank { marcador },
                color = if (texto.isBlank()) c.tx3 else c.tx,
                style = V4Letra.Body,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(vertical = 10.dp),
            )
            if (alQuitar != null && texto.isNotBlank() && habilitado) {
                Box(
                    Modifier
                        .size(V4Dim.Tap)
                        .clip(CircleShape)
                        .clickable(role = Role.Button, onClick = alQuitar)
                        .semantics { contentDescription = "Quitar $etiqueta" },
                    contentAlignment = Alignment.Center,
                ) { V4Icono(V4Gl.X, c.tx2, tam = 18.dp) }
            } else {
                Box(Modifier.size(V4Dim.Tap), contentAlignment = Alignment.Center) { V4Icono(glifo, c.tx2, tam = 22.dp) }
            }
        }
        PieDeCampo(error, aviso, ayuda)
    }
}

/** Los segmentos del paso a paso: los hechos y el actual en el color del módulo, los que faltan en gris. Dicen «Paso N de M» a TalkBack. */
@Composable
internal fun V4ProgresoDePasos(actual: Int, total: Int, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val lleno = v4AcentoDelModulo()
    Row(
        modifier
            .fillMaxWidth()
            .semantics { contentDescription = "Paso ${actual + 1} de $total" },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        repeat(total) { i ->
            Box(
                Modifier
                    .weight(1f)
                    .height(6.dp)
                    .clip(RoundedCornerShape(3.dp))
                    .background(if (i <= actual) lleno else c.line2),
            )
        }
    }
}

/**
 * El pie fijo de una pantalla: una nota corta y el botón negro, flotando sobre el contenido que se desvanece detrás. Sube con el
 * teclado. Con `enFila` (tableta o teléfono acostado) la nota va a la izquierda y el botón a la derecha, de 340 dp.
 */
@Composable
internal fun V4PieDeCrear(
    modifier: Modifier = Modifier,
    nota: String? = null,
    enFila: Boolean = false,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val c = LocalV4.current
    // Con el teclado abierto la nota sobra: el botón se queda y la pantalla respira.
    val tecladoAbierto = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val nota = if (tecladoAbierto) null else nota
    Column(modifier.fillMaxWidth()) {
        // Un borde que se desvanece (24 dp) y debajo fondo liso: lo que sube por detrás del pie nunca se lee a través de la nota ni del botón.
        Box(Modifier.fillMaxWidth().height(24.dp).background(Brush.verticalGradient(listOf(Color.Transparent, c.bg))))
        Box(Modifier.fillMaxWidth().background(c.bg).imePadding().navigationBarsPadding()) {
            if (enFila) {
                Row(
                    Modifier.fillMaxWidth().padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 4.dp, bottom = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    if (nota != null) Text(nota, color = c.tx2, style = V4Letra.Label, modifier = Modifier.weight(1f))
                    else Spacer(Modifier.weight(1f))
                    Column(Modifier.width(340.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = contenido)
                }
            } else {
                Column(
                    Modifier.fillMaxWidth().padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 4.dp, bottom = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (nota != null) Text(nota, color = c.tx2, style = V4Letra.Label)
                    contenido()
                }
            }
        }
    }
}

/**
 * Una tarjeta de aviso: ámbar para lo que la IA dejó en duda, roja para lo que falta antes de crear. Cada línea con su glifo al
 * principio del bloque y la letra del tono; nunca solo el color (siempre lleva el texto).
 */
@Composable
internal fun V4AvisoDeCrear(
    lineas: List<String>,
    modifier: Modifier = Modifier,
    tono: V4Tono = V4Tono.Atencion,
    titulo: String? = null,
) {
    if (lineas.isEmpty() && titulo == null) return
    val c = LocalV4.current
    val (fondo, letra, glifo) = when (tono) {
        V4Tono.Error -> Triple(c.badBg, c.bad, V4Gl.WarningCircleFill)
        V4Tono.Info -> Triple(c.infoBg, c.info, V4Gl.InfoFill)
        V4Tono.Ok -> Triple(c.okBg, c.ok, V4Gl.CheckCircleFill)
        else -> Triple(c.warnBg, c.warn, V4Gl.WarningFill)
    }
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RXl)).background(fondo).padding(horizontal = 20.dp, vertical = 18.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        V4Icono(glifo, letra, tam = 22.dp, modifier = Modifier.padding(top = 1.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (titulo != null) Text(titulo, color = letra, style = V4Letra.Strong)
            lineas.forEach { Text(it, color = letra, style = V4Letra.Body) }
        }
    }
}

/** La pastillita de «de dónde salió este dato»: verde si viene del texto o del cartel, ámbar si la IA lo dedujo o no venía. */
@Composable
internal fun V4PildoraDeOrigen(texto: String, enDuda: Boolean, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val fondo = if (enDuda) c.warnBg else c.okBg
    val letra = if (enDuda) c.warn else c.ok
    Row(
        modifier.clip(RoundedCornerShape(50)).background(fondo).padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(if (enDuda) V4Gl.SparkleFill else V4Gl.CheckCircleFill, letra, tam = 14.dp)
        Spacer(Modifier.width(6.dp))
        Text(texto, color = letra, style = V4Letra.MetaStrong, maxLines = 1)
    }
}

/** Un glifo de Phosphor (ImageVector) con el tamaño y el tinte de v4: los pocos que el sistema v4 todavía no trae en su set. */
@Composable
internal fun V4IconoVector(vector: ImageVector, tinte: Color, tam: Dp = 24.dp, modifier: Modifier = Modifier) {
    Icon(vector, contentDescription = null, tint = tinte, modifier = modifier.size(tam))
}

/** Botón de texto con glifo (el «Ver o editar el mapa del recinto» y el «Cambiar» de las tarjetas): letra de oro, 48 dp de alto. */
@Composable
internal fun V4EnlaceConGlifo(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    @DrawableRes glifo: Int? = null,
) {
    val c = LocalV4.current
    Row(
        modifier
            .heightIn(min = V4Dim.Tap)
            // Esquina chica: con letra grande el texto va en dos renglones y la píldora le recortaba las puntas.
            .clip(RoundedCornerShape(12.dp))
            .clickable(role = Role.Button, onClick = onClick),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (glifo != null) {
            V4Icono(glifo, c.goldText, tam = 20.dp)
            Spacer(Modifier.width(8.dp))
        }
        Text(texto, color = c.goldText, style = V4Letra.Strong.copy(fontSize = 15.sp), maxLines = 2)
    }
}

/** Botón de píldora blanca con un glifo de Phosphor (Dictar, Subir cartel): 48 dp de alto, borde fino. */
@Composable
internal fun V4BotonConVector(
    texto: String,
    vector: ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val letra = if (habilitado) c.tx else c.tx3
    Row(
        modifier
            .heightIn(min = V4Dim.Tap)
            .clip(forma)
            .background(c.card)
            .border(1.dp, c.line2, forma)
            .clickable(enabled = habilitado, role = Role.Button, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        V4IconoVector(vector, letra, tam = 20.dp)
        Spacer(Modifier.width(8.dp))
        TextoQueSeEncoge(texto, V4Letra.LabelStrong.copy(fontSize = 15.sp), letra)
    }
}
