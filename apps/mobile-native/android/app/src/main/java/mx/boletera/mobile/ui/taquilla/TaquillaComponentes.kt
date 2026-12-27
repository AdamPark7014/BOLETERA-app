package mx.boletera.mobile.ui.taquilla

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Fuentes
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.v4Sombra

/*
 * Piezas de la taquilla. Vara de quiosco: letra mínima de 16 sp y botones de 64 dp o más,
 * para usarlas de pie, con una mano y con prisa.
 */

internal val AlturaBoton: Dp = 64.dp
internal val AlturaBotonPrincipal: Dp = 72.dp

/** Cifras con ancho fijo: los montos no «bailan» al cambiar. */
private val NumerosTabulares = TextStyle(fontFeatureSettings = "tnum")

/**
 * Pega cada importe a su palabra con un espacio de no separación: «IVA $7.20» ya no se parte en «IVA» / «$7.20» (A6-TAQUILLA-12).
 * Solo el desglose «$780.00 + cargo por servicio $120.00 + IVA $82.80» lo necesita; el texto del API no cambia.
 */
internal fun String.sinCifrasHuerfanas(): String = replace(" $", "\u00A0$").replace("+ ", "+\u00A0").replace("− ", "−\u00A0")

/** Zona tocable con rol de botón y descripción para lector de pantalla. */
internal fun Modifier.tocable(descripcion: String, habilitado: Boolean = true, onClick: () -> Unit): Modifier =
    this.clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick)

/**
 * Monto o número grande (Archivo ancho, diseño v4) con cifras tabulares. Si no cabe a su tamaño, la letra baja de a poco hasta
 * que cabe en una línea: «$30,300.00» a 56 sp en un teléfono angosto ya no se corta con «…».
 */
@Composable
internal fun Monto(
    texto: String,
    modifier: Modifier = Modifier,
    color: Color = LocalPiel.current.tinta,
    tamano: TextUnit = 28.sp,
    peso: FontWeight = FontWeight.Bold,
    alineacion: TextAlign? = null,
) {
    var tam by remember(texto, tamano) { mutableStateOf(tamano) }
    Text(
        texto,
        modifier = modifier,
        color = color,
        fontSize = tam,
        fontWeight = peso,
        fontFamily = V4Fuentes.Ancho,
        letterSpacing = (-0.02).em,
        textAlign = alineacion,
        style = NumerosTabulares,
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Clip,
        onTextLayout = { if (it.hasVisualOverflow && tam.value > 12f) tam = (tam.value * 0.92f).sp },
    )
}

/** Texto de la taquilla: nunca menos de 16 sp. */
@Composable
internal fun Texto(
    texto: String,
    modifier: Modifier = Modifier,
    color: Color = LocalPiel.current.tinta,
    tamano: TextUnit = 16.sp,
    peso: FontWeight = FontWeight.Normal,
    alineacion: TextAlign? = null,
    maxLineas: Int = Int.MAX_VALUE,
    fuente: androidx.compose.ui.text.font.FontFamily = V4Fuentes.Texto,
    /** Tachado u otra decoración (un asiento ya ocupado se tacha: la forma lo dice, no solo el color). */
    decoracion: androidx.compose.ui.text.style.TextDecoration? = null,
) {
    val tam = if (tamano.value < 16f) 16.sp else tamano
    Text(
        texto,
        modifier = modifier,
        textDecoration = decoracion,
        color = color,
        fontSize = tam,
        // Los títulos de dos renglones («¿QUÉ FUNCIÓN ESCANEAS?») se pisaban: interlineado propio desde 22 sp (PU-A4-10).
        lineHeight = interlineadoDeTitulo(tam),
        fontWeight = peso,
        fontFamily = fuente,
        textAlign = alineacion,
        maxLines = maxLineas,
        overflow = if (maxLineas == Int.MAX_VALUE) TextOverflow.Clip else TextOverflow.Ellipsis,
    )
}

/**
 * Folio de una orden (`ORD-7K2M-Q9XB-4TNA`): monoespaciado con cifras de ancho fijo (la O y el 0 se distinguen) y en UNA línea,
 * sin partirse ni cortarse. Si no cabe al tamaño pedido, la letra baja lo justo (A6-TAQUILLA-16; folios nuevos de 18 caracteres).
 */
@Composable
internal fun Folio(
    folio: String,
    modifier: Modifier = Modifier,
    tamano: TextUnit = 16.sp,
    color: Color = LocalPiel.current.tinta,
    peso: FontWeight = FontWeight.SemiBold,
) {
    val texto = folio.ifBlank { "—" }
    BoxWithConstraints(modifier) {
        val escala = LocalDensity.current.fontScale.coerceAtLeast(1f)
        val sp = tamanoDeFolio(texto.length, maxWidth.value, escala, tamano.value)
        Text(
            texto,
            color = color,
            fontSize = sp.sp,
            fontWeight = peso,
            fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
            style = NumerosTabulares,
            maxLines = 1,
            softWrap = false,
        )
    }
}

/** Tamaño (sp) con el que un folio de [caracteres] cabe en [anchoDp] sin partirse; una monoespaciada mide ≈ 0.62 em por carácter. */
internal fun tamanoDeFolio(caracteres: Int, anchoDp: Float, escalaLetra: Float, pedidoSp: Float): Float {
    if (caracteres <= 0 || anchoDp <= 0f) return pedidoSp
    val cabe = anchoDp / (caracteres * 0.62f * escalaLetra.coerceAtLeast(1f))
    return minOf(pedidoSp, cabe).coerceAtLeast(10f)
}

/** Interlineado de las letras grandes: 1.2 veces su tamaño desde 22 sp; el cuerpo usa el de la fuente. */
internal fun interlineadoDeTitulo(tamano: TextUnit): TextUnit =
    if (tamano.isSp && tamano.value >= 22f) (tamano.value * 1.2f).sp else TextUnit.Unspecified

/**
 * Botón de acción (diseño v4): una pastilla de ≥ 64 dp. Sin color propio es el botón principal del tema: negro con letra champaña
 * en Marfil y champaña con letra negra en Noche, con su sombra suave. Apagado no es «transparente»: es un fondo liso con letra clara
 * para que se lea «Elige una zona» desde lejos. Con letra al 200 % el texto baja a dos renglones y el botón crece (heightIn).
 */
@Composable
internal fun BotonGrande(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    /** Sin color propio, el botón principal del tema. */
    fondo: Color? = null,
    tinta: Color? = null,
    alto: Dp = AlturaBoton,
    cargando: Boolean = false,
    icono: ImageVector? = null,
    /** Cuando no se puede tocar, un color propio (rojo para «Ya entró», por ejemplo). Sin él, un gris cálido legible. */
    apagadoFondo: Color? = null,
    apagadoTinta: Color? = null,
) {
    val c = LocalV4.current
    val activo = habilitado && !cargando
    val fondoApagado = apagadoFondo ?: c.bg2
    val tintaApagada = apagadoTinta ?: c.tx3
    val relleno = if (habilitado) (fondo ?: c.ink) else fondoApagado
    val tintaBoton = tinta ?: c.onInk
    val forma = RoundedCornerShape(50)
    val principalDelTema = habilitado && fondo == null
    Box(
        modifier
            .fillMaxWidth()
            .heightIn(min = alto)
            .then(if (principalDelTema) Modifier.v4Sombra(2, forma) else Modifier)
            .clip(forma)
            // Pastilla (diseño v4): la acción principal es una sola y redonda.
            .background(relleno)
            .then(if (principalDelTema && !c.oscuro) Modifier.border(1.dp, V4Oro.C500.copy(alpha = 0.45f), forma) else Modifier)
            .clickable(enabled = activo, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (cargando) {
            CircularProgressIndicator(color = tintaBoton, strokeWidth = 3.dp, modifier = Modifier.size(28.dp))
        } else {
            // El margen va en la fila, no en el texto: con letra grande el ícono quedaba en la orilla de la pastilla.
            Row(
                Modifier.padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                if (icono != null) {
                    Icon(icono, contentDescription = null, tint = if (habilitado) tintaBoton else tintaApagada, modifier = Modifier.size(26.dp))
                    Spacer(Modifier.width(10.dp))
                }
                Text(
                    texto,
                    color = if (habilitado) tintaBoton else tintaApagada,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = V4Fuentes.Ancho,
                    letterSpacing = (-0.01).em,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false).padding(vertical = 8.dp),
                )
            }
        }
    }
}

/** Botón secundario (diseño v4): pastilla blanca con filo, para Cancelar, Cambiar… Con `color` propio, el filo y la letra lo toman. */
@Composable
internal fun BotonContorno(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    color: Color = LocalPiel.current.tinta,
    icono: ImageVector? = null,
    alto: Dp = AlturaBoton,
    /** Secundario de las pantallas de cifras (diseño 54, «Retirar efectivo»): píldora gris rellena, sin filete. */
    relleno: Boolean = false,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val propio = color != LocalPiel.current.tinta
    val letra = if (habilitado) color else color.copy(alpha = 0.4f)
    Box(
        modifier
            .fillMaxWidth()
            .heightIn(min = alto)
            .clip(forma)
            .background(if (relleno) c.bg2 else c.card)
            .then(if (relleno) Modifier else Modifier.border(BorderStroke(if (propio) 1.5.dp else 1.dp, if (propio) color.copy(alpha = if (habilitado) 0.6f else 0.25f) else c.line2), forma))
            .clickable(enabled = habilitado, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier.padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            if (icono != null) {
                Icon(icono, contentDescription = null, tint = letra, modifier = Modifier.size(24.dp))
                Spacer(Modifier.width(10.dp))
            }
            Text(
                texto,
                color = letra,
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
                fontFamily = V4Fuentes.Ancho,
                letterSpacing = (-0.01).em,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                // weight(fill = false): el texto se parte dentro del botón y el icono queda siempre dentro del borde (A6-TAQUILLA-21).
                modifier = Modifier.weight(1f, fill = false).padding(vertical = 8.dp),
            )
        }
    }
}

/**
 * Botón de − y + de los contadores (diseño 94): círculo con el símbolo en tinta. Dentro de la pastilla gris de «Cantidad»
 * (`sobrePastilla`) es blanco y flota con una sombra suave; suelto (descuentos, billetes) es un círculo gris tenue.
 */
@Composable
internal fun BotonRedondo(
    simbolo: String,
    descripcion: String,
    onClick: () -> Unit,
    habilitado: Boolean = true,
    color: Color = LocalV4.current.tx,
    tamano: Dp = AlturaBoton,
    sobrePastilla: Boolean = false,
    /** Filas de la lista (billetes del cierre, diseño 68): cuadrado redondeado blanco con filete y el símbolo en oro. */
    cuadrado: Boolean = false,
) {
    val c = LocalV4.current
    val forma = if (cuadrado) RoundedCornerShape(14.dp) else CircleShape
    Box(
        Modifier
            .size(tamano)
            .then(if (sobrePastilla) Modifier.v4Sombra(1, forma) else Modifier)
            .clip(forma)
            .background(if (sobrePastilla || cuadrado) c.card else c.bg2)
            .then(if (cuadrado) Modifier.border(1.dp, c.line2, forma) else Modifier)
            .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            simbolo,
            color = if (habilitado) color else color.copy(alpha = 0.35f),
            fontSize = if (tamano < AlturaBoton) 26.sp else 30.sp,
            fontWeight = FontWeight.Medium,
            fontFamily = V4Fuentes.Texto,
        )
    }
}

/**
 * Contador − número + (cantidad de boletos, boletos con descuento).
 * `compacto`: botones de 48 dp y número de 32 sp, para la barra de abajo del teléfono y las filas de descuentos.
 */
@Composable
internal fun Contador(
    valor: Int,
    onMenos: () -> Unit,
    onMas: () -> Unit,
    puedeBajar: Boolean,
    puedeSubir: Boolean,
    modifier: Modifier = Modifier,
    color: Color = LocalV4.current.tx,
    tamanoNumero: TextUnit = 44.sp,
    compacto: Boolean = false,
    /** Cantidad de la venta: − número + dentro de una pastilla gris, como el diseño 94. */
    enPastilla: Boolean = false,
    /** Filas de una lista (billetes y monedas): botones cuadrados con filete, de 48 dp. */
    cuadrado: Boolean = false,
) {
    // Quiosco (tableta): − y + de 72 dp, el doble de generoso que el mínimo de 56 (A6-TAQUILLA-08 y 20).
    val tableta = mx.boletera.mobile.ui.comun.ventana().esTableta
    val botonBase = when {
        tableta && !compacto -> 72.dp
        compacto -> 56.dp
        else -> AlturaBoton
    }
    val c = LocalV4.current
    val boton = if ((enPastilla || cuadrado) && compacto) 48.dp else botonBase
    Row(
        modifier.then(if (enPastilla) Modifier.clip(CircleShape).background(c.bg2).padding(if (compacto) 6.dp else 8.dp) else Modifier),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        BotonRedondo("−", "Quitar uno", onMenos, puedeBajar, color, boton, enPastilla, cuadrado)
        Monto(
            valor.toString(),
            color = LocalPiel.current.tinta,
            tamano = if (compacto) 32.sp else tamanoNumero,
            alineacion = TextAlign.Center,
            modifier = Modifier.widthIn(min = if (compacto) 44.dp else 72.dp),
        )
        BotonRedondo("+", "Agregar uno", onMas, puedeSubir, color, boton, enPastilla, cuadrado)
    }
}

/** Teclado numérico grande (fondo de caja, efectivo contado). Teclas: 0-9, punto y borrar. */
@Composable
internal fun TecladoNumerico(
    onTecla: (String) -> Unit,
    modifier: Modifier = Modifier,
    alturaTecla: Dp = AlturaBoton,
    /**
     * `true`: las 4 filas se reparten el alto que da quien lo llama (el teclado nunca se sale de su espacio ni lo corta
     * una barra fija); `alturaTecla` queda como mínimo. `false`: cada tecla mide al menos `alturaTecla`.
     */
    llenarAlto: Boolean = false,
    separacion: Dp = 10.dp,
) {
    val piel = LocalPiel.current
    val filas = listOf(
        listOf("1", "2", "3"),
        listOf("4", "5", "6"),
        listOf("7", "8", "9"),
        listOf(".", "0", "⌫"),
    )
    // La letra de las teclas no pasa de 1.3 de escala: con letra enorme el número se saldría de su tecla de 56 dp.
    val escala = LocalDensity.current.fontScale
    val tamanoTecla = (30f * minOf(escala, MedidasEquipo.LETRA_TOPE) / escala).sp
    Column(modifier, verticalArrangement = Arrangement.spacedBy(separacion)) {
        filas.forEach { fila ->
            Row(
                (if (llenarAlto) Modifier.weight(1f) else Modifier).fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(separacion),
            ) {
                fila.forEach { tecla ->
                    Box(
                        Modifier
                            .weight(1f)
                            .then(if (llenarAlto) Modifier.fillMaxHeight().heightIn(min = alturaTecla) else Modifier.heightIn(min = alturaTecla))
                            .background(piel.superficie, RoundedCornerShape(16.dp))
                            .border(1.dp, piel.borde, RoundedCornerShape(16.dp))
                            .clickable(role = Role.Button, onClickLabel = if (tecla == "⌫") "Borrar" else tecla) { onTecla(tecla) },
                        contentAlignment = Alignment.Center,
                    ) {
                        Monto(tecla, tamano = tamanoTecla, color = piel.tinta)
                    }
                }
            }
        }
    }
}

/** Etiqueta pequeña con color (En línea, Entregada, Agotado…), en el lenguaje de `V4Insignia`: fondo tenue y letra del color. */
@Composable
internal fun Pastilla(texto: String, color: Color, modifier: Modifier = Modifier, conPunto: Boolean = false, maxLineas: Int = 1) {
    Row(
        modifier
            .background(color.copy(alpha = 0.14f), RoundedCornerShape(50))
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (conPunto) {
            Box(Modifier.size(8.dp).background(color, CircleShape))
            Spacer(Modifier.width(8.dp))
        }
        Text(
            texto,
            color = color,
            fontSize = 16.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = V4Fuentes.Texto,
            maxLines = maxLineas,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
internal fun EstadoCargando(modifier: Modifier = Modifier, texto: String = "Cargando…", onReintentar: (() -> Unit)? = null) {
    val piel = LocalPiel.current
    // Tras 8 s sin respuesta se dice con palabras propias (no cambia a un texto de «sin señal» que parece otra pantalla) y, desde
    // los 8 s, se ofrece «Reintentar»: lento no es lo mismo que caído, pero nadie se queda mirando una rueda (A6-TAQUILLA-09).
    var tarda by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        kotlinx.coroutines.delay(8_000)
        tarda = true
    }
    Column(modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        CircularProgressIndicator(color = piel.acento, strokeWidth = 4.dp, modifier = Modifier.size(44.dp))
        Spacer(Modifier.height(16.dp))
        Texto(texto, color = piel.tintaSuave, alineacion = TextAlign.Center)
        if (tarda) {
            Spacer(Modifier.height(6.dp))
            Texto("Está tardando más de lo normal. Sigue intentando…", color = piel.aviso, alineacion = TextAlign.Center, modifier = Modifier.padding(horizontal = 24.dp))
            if (onReintentar != null) {
                Spacer(Modifier.height(16.dp))
                BotonContorno("Reintentar", onReintentar, Modifier.padding(horizontal = 24.dp).widthIn(max = 360.dp))
            }
        }
    }
}

/** Falla con su aviso en español y «Reintentar». Si es de señal, lo dice con su ícono. */
@Composable
internal fun EstadoError(mensaje: String, sinSenal: Boolean, onReintentar: () -> Unit, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    Column(
        modifier.fillMaxSize().padding(24.dp).verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(
            if (sinSenal) Icons.Outlined.WifiOff else Icons.Outlined.ErrorOutline,
            contentDescription = null,
            tint = if (sinSenal) piel.aviso else piel.peligro,
            modifier = Modifier.size(56.dp),
        )
        Spacer(Modifier.height(16.dp))
        Texto(mensaje, tamano = 18.sp, alineacion = TextAlign.Center)
        Spacer(Modifier.height(24.dp))
        BotonGrande("Reintentar", onReintentar)
    }
}

@Composable
internal fun EstadoVacio(icono: ImageVector, titulo: String, detalle: String, color: Color, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    // Acostado (menos de 480 dp de alto) el vacío no gasta 80 dp de aire: el título y el apoyo caben sin recortarse (A6-TAQUILLA-14).
    val acostado = LocalConfiguration.current.screenHeightDp < 480
    Column(
        modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = if (acostado) 12.dp else 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icono, contentDescription = null, tint = color, modifier = Modifier.size(if (acostado) 40.dp else 56.dp))
        Spacer(Modifier.height(if (acostado) 8.dp else 16.dp))
        Texto(titulo, tamano = 20.sp, peso = FontWeight.Bold, alineacion = TextAlign.Center, fuente = V4Fuentes.Ancho)
        Spacer(Modifier.height(6.dp))
        Texto(detalle, color = piel.tintaSuave, alineacion = TextAlign.Center)
    }
}

/**
 * Hoja inferior: todos los diálogos de la taquilla son así (no ventanas flotantes).
 *
 * `pie` es la zona FIJA de abajo (confirmar y cancelar): nunca se desplaza ni queda fuera de pantalla, con el
 * contenido a cualquier tamaño de letra o en horizontal (TQ-G3). El resto se desplaza arriba de ella.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun HojaInferior(
    onCerrar: () -> Unit,
    pie: (@Composable ColumnScope.() -> Unit)? = null,
    /**
     * Con un valor, lo de abajo (el teclado) no se mueve cuando arriba aparece algo a media captura, como el aviso y el PIN del cierre:
     * lo que crece se compensa desplazando. Al cambiar el valor (otro contenido) se empieza de nuevo. `null` = no se ancla.
     */
    anclaAbajo: Any? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    // Teléfono acostado (menos de 480 dp de alto): sin la asa de arrastre y con menos aire, para que el contenido y el pie
    // fijo quepan (TQ-A4-05 y 06). Se cierra con «Cancelar» o tocando fuera.
    val apaisado = LocalConfiguration.current.screenHeightDp < 480
    ModalBottomSheet(
        onDismissRequest = onCerrar,
        sheetState = estado,
        // Aunque sea muy alta, la hoja queda debajo de la barra de estado (diseños 68 y 79): sin esto se encimaba con la hora.
        modifier = Modifier.statusBarsPadding(),
        // Diseño v4: la hoja es del color de la pantalla y las tarjetas blancas van encima; esquinas de 28 dp y asa suave.
        containerColor = piel.fondo,
        contentColor = piel.tinta,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        dragHandle = if (apaisado) null else ({ BottomSheetDefaults.DragHandle(color = piel.borde) }),
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 20.dp),
        ) {
            // Si hay más abajo, un degradado lo dice: la última fila ya no parece «cortada» sin pista de desplazamiento (A6-PUERTA-13).
            val desplazamiento = rememberScrollState()
            if (anclaAbajo != null) {
                LaunchedEffect(anclaAbajo) {
                    // Dos cuadros: el contenido nuevo ya se midió y su tamaño no cuenta como crecimiento.
                    repeat(2) { withFrameNanos { } }
                    var previo = desplazamiento.maxValue
                    snapshotFlow { desplazamiento.maxValue }.collect { maximo ->
                        val crecio = maximo - previo
                        previo = maximo
                        if (crecio > 0) desplazamiento.scrollTo(desplazamiento.value + crecio)
                    }
                }
            }
            Box(Modifier.weight(1f, fill = false).fillMaxWidth()) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .verticalScroll(desplazamiento)
                        // Con pie fijo, 20 dp de aire al final del desplazamiento: el último campo («Referencia de la terminal») nunca queda
                        // pegado ni escondido detrás de los botones (TQ-A4-14).
                        .padding(top = if (apaisado) 12.dp else 0.dp, bottom = 20.dp),
                    content = content,
                )
                if (desplazamiento.canScrollForward) {
                    Box(
                        Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .height(28.dp)
                            .background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Color.Transparent, piel.fondo))),
                    )
                }
            }
            if (pie != null) {
                // El pie fijo no crece con la letra más allá de 1.5: a 2.0 se comía la hoja y el teclado y los campos quedaban
                // detrás de él (A6-TAQUILLA-06). El contenido de arriba sí sigue la letra del sistema y se desplaza.
                Column(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = if (apaisado) 8.dp else 16.dp)) {
                    ConLetraAcotada(LETRA_TOPE_PIE) { Column(Modifier.fillMaxWidth(), content = pie) }
                }
            }
        }
    }
}

/** Letra máxima del pie fijo de las hojas (botones y cifra viva): a 2.0 el pie sería la mitad de la hoja. */
internal const val LETRA_TOPE_PIE = 1.5f

/**
 * Pie fijo de una hoja con una acción: el error (si lo hay), la acción principal y «Cancelar». En vertical van una sobre
 * otra; con el teléfono acostado, lado a lado. Siempre a la vista: el contenido de la hoja se desplaza por encima.
 */
@Composable
internal fun ColumnScope.PieDeAccion(
    textoPrincipal: String,
    onPrincipal: () -> Unit,
    onCancelar: () -> Unit,
    habilitado: Boolean = true,
    cargando: Boolean = false,
    error: String? = null,
    fondo: Color? = null,
    tinta: Color? = null,
) {
    val piel = LocalPiel.current
    error?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(vertical = 6.dp)) }
    // Diseño v4: «Cancelar» (40 %) y la acción principal (60 %) lado a lado; con letra grande, una sobre otra.
    if (LocalDensity.current.fontScale <= 1.15f || LocalConfiguration.current.screenWidthDp > LocalConfiguration.current.screenHeightDp) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            BotonContorno("Cancelar", onCancelar, Modifier.weight(0.4f), habilitado = !cargando)
            BotonGrande(
                textoPrincipal, onPrincipal, Modifier.weight(0.6f), habilitado = habilitado, cargando = cargando,
                fondo = fondo, tinta = tinta, alto = AlturaBotonPrincipal,
            )
        }
    } else {
        // Con letra grande el pie se compacta (principal de 64 dp, «Cancelar» de 56): más hoja para el teclado y los campos.
        val letraGrande = LocalDensity.current.fontScale > 1.15f
        BotonGrande(
            textoPrincipal, onPrincipal, habilitado = habilitado, cargando = cargando,
            fondo = fondo, tinta = tinta, alto = if (letraGrande) AlturaBoton else AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(if (letraGrande) 6.dp else 8.dp))
        BotonContorno("Cancelar", onCancelar, habilitado = !cargando, alto = if (letraGrande) 56.dp else AlturaBoton)
    }
}

/** Fila «etiqueta ........ monto» de los resúmenes. */
@Composable
internal fun FilaMonto(
    etiqueta: String,
    monto: String,
    modifier: Modifier = Modifier,
    color: Color = LocalPiel.current.tinta,
    grande: Boolean = false,
    /** La cifra que la persona tiene que hacer ahora (el cambio que entrega, lo que falta): panel teñido y cifra de 46 sp. */
    destacada: Boolean = false,
) {
    if (destacada) {
        FilaMontoDestacada(etiqueta, monto, color, modifier)
        return
    }
    // Un valor en palabras («Función de Hoy · Demo de Puerta», «Sin señal · 3 por enviar») en la fuente condensada gruesa
    // chocaba con la etiqueta y partía palabras (PU-A4-03/12): se apila, etiqueta arriba y valor abajo en letra normal.
    if (filaMontoApilada(monto, LocalDensity.current.fontScale)) {
        Column(modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Texto(etiqueta, color = LocalPiel.current.tintaSuave, tamano = if (grande) 18.sp else 16.sp, maxLineas = 2)
            Texto(monto, color = color, tamano = if (grande) 22.sp else 18.sp, peso = FontWeight.SemiBold, maxLineas = 4)
        }
        return
    }
    // Con letra 2.0 una etiqueta larga y un importe de cinco cifras no caben lado a lado: la etiqueta sube y el importe queda
    // a la derecha en su propio renglón; ya no se parte «Ventas con / tarjeta» en tres líneas (TQ-A4-18).
    if (filaMontoNumericaApilada(etiqueta, monto, LocalDensity.current.fontScale)) {
        Column(modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Texto(etiqueta, color = LocalPiel.current.tintaSuave, tamano = if (grande) 18.sp else 16.sp, maxLineas = 3)
            Monto(monto, color = color, tamano = if (grande) 30.sp else 22.sp, modifier = Modifier.fillMaxWidth(), alineacion = TextAlign.End)
        }
        return
    }
    Row(modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Texto(etiqueta, modifier = Modifier.weight(1f), color = LocalPiel.current.tintaSuave, tamano = if (grande) 18.sp else 16.sp, maxLineas = 2)
        Spacer(Modifier.width(8.dp))
        Monto(monto, color = color, tamano = if (grande) 30.sp else 22.sp)
    }
}

/**
 * La cifra clave de un resumen («Cambio $120.00», «Faltan $30.00»): un panel con el color de la cifra al 12 %, etiqueta de
 * 20 sp y cifra de 46 sp, bien por encima del Total y del Recibido (30 sp). Con letra grande o un importe largo, la etiqueta
 * sube y la cifra queda debajo, a la derecha.
 */
@Composable
private fun FilaMontoDestacada(etiqueta: String, monto: String, color: Color, modifier: Modifier) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    val apilada = LocalDensity.current.fontScale >= 1.3f || etiqueta.trim().length + monto.trim().length > 16
    Column(
        modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp)
            .background(color.copy(alpha = 0.12f), forma)
            .border(BorderStroke(2.dp, color.copy(alpha = 0.55f)), forma)
            .padding(horizontal = 16.dp, vertical = 10.dp),
    ) {
        if (apilada) {
            Texto(etiqueta, color = piel.tinta, tamano = 20.sp, peso = FontWeight.SemiBold, maxLineas = 2)
            Monto(monto, color = color, tamano = 46.sp, modifier = Modifier.fillMaxWidth(), alineacion = TextAlign.End)
        } else {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Texto(etiqueta, color = piel.tinta, tamano = 20.sp, peso = FontWeight.SemiBold, maxLineas = 2, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Monto(monto, color = color, tamano = 46.sp)
            }
        }
    }
}

/**
 * ¿Un importe va debajo de su etiqueta? Solo con letra grande (1.5 o más) y cuando entre los dos suman más de 18 caracteres:
 * «Ventas con tarjeta» + «$10,714.80» sí; «Ventas» + «12», no. Función pura: se prueba en la JVM.
 */
internal fun filaMontoNumericaApilada(etiqueta: String, valor: String, fontScale: Float): Boolean =
    fontScale >= 1.5f && etiqueta.trim().length + valor.trim().length > 18

/**
 * ¿Este valor va debajo de su etiqueta? Los montos y conteos («$1,234.50», «12») se quedan a la derecha; un valor largo o en
 * palabras sube a su propio renglón. Función pura: se prueba en la JVM.
 */
internal fun filaMontoApilada(valor: String, fontScale: Float): Boolean {
    val v = valor.trim()
    if (v.length > 14) return true
    val primero = v.firstOrNull() ?: return false
    val esNumero = primero.isDigit() || primero in "$-+−<>~"
    return !esNumero && (v.length > 8 || fontScale >= 1.3f)
}

/** ¿Hay red ahora? Se actualiza sola cuando la señal sube o baja. */
@Composable
internal fun rememberEnLinea(): Boolean {
    val ctx = LocalContext.current
    var enLinea by remember { mutableStateOf(hayRed(ctx)) }
    DisposableEffect(ctx) {
        val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { enLinea = true }
            override fun onLost(network: Network) { enLinea = hayRed(ctx) }
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                enLinea = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            }
        }
        val registrado = try {
            cm?.registerDefaultNetworkCallback(callback)
            cm != null
        } catch (_: SecurityException) {
            false
        } catch (_: RuntimeException) {
            false
        }
        onDispose {
            if (registrado) runCatching { cm?.unregisterNetworkCallback(callback) }
        }
    }
    return enLinea
}

private fun hayRed(ctx: Context): Boolean {
    val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
    val red = cm.activeNetwork ?: return false
    val caps = cm.getNetworkCapabilities(red) ?: return false
    return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
}


/**
 * Selector de dos o tres opciones pegadas (Efectivo | Tarjeta | Mixto), en el lenguaje de `V4Segmentado`: pista gris y la opción
 * elegida levantada en blanco con su sombra y la letra en negrita; la forma y el peso la distinguen, no solo el color. Cada opción
 * ≥ 56 dp de alto.
 */
@Composable
internal fun SelectorSegmentado(
    opciones: List<Pair<String, ImageVector>>,
    elegida: Int,
    onElegir: (Int) -> Unit,
    modifier: Modifier = Modifier,
    conIconos: Boolean = true,
    alto: Dp = 56.dp,
) {
    val piel = LocalPiel.current
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    // Las tres opciones comparten el ancho de la hoja: con letra 2.0 «Efectivo» no cabe en un tercio. La letra de las
    // opciones se acota a 1.15 (18 sp, bien legible) y el nombre completo se ve siempre (TQ-A4-11).
    ConLetraAcotada(1.15f) {
    BoxWithConstraints(modifier) {
        // Con poco ancho por opción (teléfono acostado, letra grande) se quitan los íconos: el nombre nunca se corta.
        val iconos = conIconos && maxWidth / opciones.size.coerceAtLeast(1) >= 130.dp && LocalDensity.current.fontScale <= 1.3f
        Row(
            Modifier
                .fillMaxWidth()
                .clip(forma)
                .background(c.bg2)
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            opciones.forEachIndexed { i, (texto, icono) ->
                val activa = i == elegida
                Row(
                    Modifier
                        .weight(1f)
                        .heightIn(min = alto)
                        .then(if (activa) Modifier.v4Sombra(1, forma) else Modifier)
                        .clip(forma)
                        .background(if (activa) c.card else Color.Transparent)
                        .then(if (activa && c.oscuro) Modifier.border(1.dp, c.line2, forma) else Modifier)
                        .semantics { selected = activa }
                        .clickable(role = Role.RadioButton, onClickLabel = texto) { onElegir(i) }
                        .padding(horizontal = 4.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                ) {
                    if (iconos) {
                        Icon(icono, contentDescription = null, tint = if (activa) c.tx else c.tx3, modifier = Modifier.size(22.dp))
                        Spacer(Modifier.width(4.dp))
                    }
                    Text(
                        texto,
                        color = if (activa) c.tx else c.tx2,
                        fontSize = 16.sp,
                        fontWeight = if (activa) FontWeight.Bold else FontWeight.Medium,
                        fontFamily = V4Fuentes.Texto,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
    }
}
