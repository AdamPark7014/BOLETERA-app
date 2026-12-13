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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel

/*
 * Piezas de la taquilla. Vara de quiosco: letra mínima de 16 sp y botones de 64 dp o más,
 * para usarlas de pie, con una mano y con prisa.
 */

internal val AlturaBoton: Dp = 64.dp
internal val AlturaBotonPrincipal: Dp = 72.dp

/** Cifras con ancho fijo: los montos no «bailan» al cambiar. */
private val NumerosTabulares = TextStyle(fontFeatureSettings = "tnum")

/** Zona tocable con rol de botón y descripción para lector de pantalla. */
internal fun Modifier.tocable(descripcion: String, habilitado: Boolean = true, onClick: () -> Unit): Modifier =
    this.clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick)

/** Monto o número grande (Bebas Neue) con cifras tabulares. */
@Composable
internal fun Monto(
    texto: String,
    modifier: Modifier = Modifier,
    color: Color = LocalPiel.current.tinta,
    tamano: TextUnit = 28.sp,
    peso: FontWeight = FontWeight.Bold,
    alineacion: TextAlign? = null,
) {
    Text(
        texto,
        modifier = modifier,
        color = color,
        fontSize = tamano,
        fontWeight = peso,
        fontFamily = Fuentes.Titulos,
        textAlign = alineacion,
        style = NumerosTabulares,
        maxLines = 1,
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
) {
    Text(
        texto,
        modifier = modifier,
        color = color,
        fontSize = if (tamano.value < 16f) 16.sp else tamano,
        fontWeight = peso,
        fontFamily = Fuentes.Texto,
        textAlign = alineacion,
        maxLines = maxLineas,
    )
}

/** Botón de acción: ≥ 64 dp de alto, esquinas redondas, letra grande. */
@Composable
internal fun BotonGrande(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    fondo: Color = LocalPiel.current.acento,
    tinta: Color = LocalPiel.current.sobreAcento,
    alto: Dp = AlturaBoton,
    cargando: Boolean = false,
    icono: ImageVector? = null,
) {
    val activo = habilitado && !cargando
    Box(
        modifier
            .fillMaxWidth()
            .heightIn(min = alto)
            .background(if (habilitado) fondo else fondo.copy(alpha = 0.35f), RoundedCornerShape(18.dp))
            .clickable(enabled = activo, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (cargando) {
            CircularProgressIndicator(color = tinta, strokeWidth = 3.dp, modifier = Modifier.size(28.dp))
        } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
                if (icono != null) {
                    Icon(icono, contentDescription = null, tint = tinta, modifier = Modifier.size(28.dp))
                    Spacer(Modifier.width(10.dp))
                }
                Text(
                    texto,
                    color = if (habilitado) tinta else tinta.copy(alpha = 0.6f),
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = Fuentes.Texto,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
        }
    }
}

/** Botón con contorno, para lo secundario (Cancelar, Cambiar…). */
@Composable
internal fun BotonContorno(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    color: Color = LocalPiel.current.tinta,
    icono: ImageVector? = null,
) {
    Box(
        modifier
            .fillMaxWidth()
            .heightIn(min = AlturaBoton)
            .border(BorderStroke(2.dp, if (habilitado) color.copy(alpha = 0.6f) else color.copy(alpha = 0.25f)), RoundedCornerShape(18.dp))
            .clickable(enabled = habilitado, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            if (icono != null) {
                Icon(icono, contentDescription = null, tint = color, modifier = Modifier.size(26.dp))
                Spacer(Modifier.width(10.dp))
            }
            Text(
                texto,
                color = color,
                fontSize = 18.sp,
                fontWeight = FontWeight.SemiBold,
                fontFamily = Fuentes.Texto,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
    }
}

/** Botón redondo de − y + de los contadores. */
@Composable
internal fun BotonRedondo(
    simbolo: String,
    descripcion: String,
    onClick: () -> Unit,
    habilitado: Boolean = true,
    color: Color = LocalPiel.current.acento,
) {
    Box(
        Modifier
            .size(AlturaBoton)
            .background(if (habilitado) color.copy(alpha = 0.18f) else Color.Transparent, CircleShape)
            .border(2.dp, if (habilitado) color else color.copy(alpha = 0.3f), CircleShape)
            .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            simbolo,
            color = if (habilitado) color else color.copy(alpha = 0.4f),
            fontSize = 32.sp,
            fontWeight = FontWeight.Bold,
        )
    }
}

/** Contador − número + (cantidad de boletos, boletos con descuento). */
@Composable
internal fun Contador(
    valor: Int,
    onMenos: () -> Unit,
    onMas: () -> Unit,
    puedeBajar: Boolean,
    puedeSubir: Boolean,
    modifier: Modifier = Modifier,
    color: Color = LocalPiel.current.acento,
    tamanoNumero: TextUnit = 44.sp,
) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        BotonRedondo("−", "Quitar uno", onMenos, puedeBajar, color)
        Monto(valor.toString(), color = LocalPiel.current.tinta, tamano = tamanoNumero, alineacion = TextAlign.Center, modifier = Modifier.widthIn(min = 72.dp))
        BotonRedondo("+", "Agregar uno", onMas, puedeSubir, color)
    }
}

/** Teclado numérico grande (fondo de caja, efectivo contado). Teclas: 0-9, punto y borrar. */
@Composable
internal fun TecladoNumerico(onTecla: (String) -> Unit, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    val filas = listOf(
        listOf("1", "2", "3"),
        listOf("4", "5", "6"),
        listOf("7", "8", "9"),
        listOf(".", "0", "⌫"),
    )
    Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        filas.forEach { fila ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                fila.forEach { tecla ->
                    Box(
                        Modifier
                            .weight(1f)
                            .height(AlturaBoton)
                            .background(piel.superficie, RoundedCornerShape(16.dp))
                            .border(1.dp, piel.borde, RoundedCornerShape(16.dp))
                            .clickable(role = Role.Button, onClickLabel = if (tecla == "⌫") "Borrar" else tecla) { onTecla(tecla) },
                        contentAlignment = Alignment.Center,
                    ) {
                        Monto(tecla, tamano = 30.sp, color = piel.tinta)
                    }
                }
            }
        }
    }
}

/** Etiqueta pequeña con color (En línea, Entregada, Agotado…). */
@Composable
internal fun Pastilla(texto: String, color: Color, modifier: Modifier = Modifier, conPunto: Boolean = false) {
    Row(
        modifier
            .background(color.copy(alpha = 0.16f), RoundedCornerShape(50))
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (conPunto) {
            Box(Modifier.size(10.dp).background(color, CircleShape))
            Spacer(Modifier.width(8.dp))
        }
        Text(texto, color = color, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, fontFamily = Fuentes.Texto, maxLines = 1)
    }
}

@Composable
internal fun EstadoCargando(modifier: Modifier = Modifier, texto: String = "Cargando…") {
    val piel = LocalPiel.current
    Column(modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        CircularProgressIndicator(color = piel.acento, strokeWidth = 4.dp, modifier = Modifier.size(44.dp))
        Spacer(Modifier.height(16.dp))
        Texto(texto, color = piel.tintaSuave)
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
    Column(
        modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icono, contentDescription = null, tint = color, modifier = Modifier.size(56.dp))
        Spacer(Modifier.height(16.dp))
        Texto(titulo, tamano = 20.sp, peso = FontWeight.Bold, alineacion = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Texto(detalle, color = piel.tintaSuave, alineacion = TextAlign.Center)
    }
}

/** Hoja inferior: todos los diálogos de la taquilla son así (no ventanas flotantes). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun HojaInferior(onCerrar: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onCerrar,
        sheetState = estado,
        containerColor = piel.superficie,
        contentColor = piel.tinta,
        dragHandle = { BottomSheetDefaults.DragHandle(color = piel.borde) },
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 20.dp),
            content = content,
        )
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
) {
    Row(modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Texto(etiqueta, modifier = Modifier.weight(1f), color = LocalPiel.current.tintaSuave, tamano = if (grande) 18.sp else 16.sp)
        Monto(monto, color = color, tamano = if (grande) 30.sp else 22.sp)
    }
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
