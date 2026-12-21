package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.ui.BtMapa
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel

/*
 * Piezas planas del rediseño de la taquilla (20-12-2026, ENCARGO-REDISENO): renglones sin caja, una línea fina entre uno y otro,
 * contador redondo y UNA acción principal. Todo con los colores del tema (Marfil por omisión en la taquilla, Noche si la persona lo
 * eligió); ningún color escrito a mano.
 */

/** Línea fina de 1 dp entre renglones: separa sin meter una caja dentro de otra. */
@Composable
internal fun Linea(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(1.dp).background(LocalPiel.current.borde))
}

/**
 * Fondo de lo elegido (zona, ficha de billete, opción activa). En Noche, la tarjeta levantada del tema; en Marfil, un lavado de oro
 * con la tinta normal encima: la tarjeta `destacado` de Marfil es negra y la letra de la taquilla es negra, no se leería.
 */
@Composable
internal fun fondoDeElegido(): Color {
    val piel = LocalPiel.current
    return if (piel.oscura) piel.destacado else piel.acento.copy(alpha = 0.14f)
}

/** Alto de los «−» y «+» redondos: 56 dp con espacio; 48 dp (el mínimo táctil) en teléfonos angostos, para que el nombre de la zona respire. */
@Composable
internal fun tamanoDePaso(): Dp = if (LocalConfiguration.current.screenWidthDp >= 400) 56.dp else 48.dp

/**
 * «−» o «+» redondo. `relleno` es el «+» de lo que ya está elegido: el botón principal del tema (en Marfil, tinta con el signo
 * dorado). Apagado queda de contorno y se lee igual (no se vuelve gris sin forma).
 */
@Composable
internal fun BotonPaso(
    mas: Boolean,
    descripcion: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    relleno: Boolean = false,
    tamano: Dp = tamanoDePaso(),
) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    val forma = CircleShape
    val aspecto = if (relleno && habilitado) {
        Modifier.background(bt.primaryFill, forma)
    } else {
        Modifier.border(1.5.dp, if (habilitado) piel.tinta.copy(alpha = 0.55f) else piel.borde, forma)
    }
    Box(
        modifier
            .size(tamano)
            .then(aspecto)
            .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            if (mas) Icons.Outlined.Add else Icons.Outlined.Remove,
            contentDescription = null,
            tint = when {
                relleno && habilitado -> bt.onPrimary
                habilitado -> piel.tinta
                else -> piel.tintaSuave.copy(alpha = 0.5f)
            },
            modifier = Modifier.size(26.dp),
        )
    }
}

/** − N + de una sola línea, plano: el de las zonas elegidas y el de los descuentos. */
@Composable
internal fun ContadorPlano(
    valor: Int,
    onMenos: () -> Unit,
    onMas: () -> Unit,
    puedeBajar: Boolean,
    puedeSubir: Boolean,
    modifier: Modifier = Modifier,
    descripcion: String = "boleto",
) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.End) {
        BotonPaso(mas = false, descripcion = "Quitar un $descripcion", onClick = onMenos, habilitado = puedeBajar)
        Texto(
            valor.toString(),
            peso = FontWeight.Bold,
            tamano = 22.sp,
            alineacion = TextAlign.Center,
            maxLineas = 1,
            modifier = Modifier.widthIn(min = 36.dp),
        )
        BotonPaso(mas = true, descripcion = "Agregar un $descripcion", onClick = onMas, habilitado = puedeSubir, relleno = true)
    }
}

/**
 * Atajo en pastilla de contorno (48 dp o más): «Código o cortesía», «Datos del comprador». `activo` lo marca con el fondo de lo
 * elegido para que no se olvide que hay algo puesto.
 */
@Composable
internal fun PastillaDeAtajo(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    activo: Boolean = false,
    descripcion: String = texto,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(50)
    Box(
        modifier
            .heightIn(min = 52.dp)
            .background(if (activo) fondoDeElegido() else Color.Transparent, forma)
            .border(if (activo) 1.5.dp else 1.dp, if (activo) piel.acento else piel.tinta.copy(alpha = 0.35f), forma)
            .clickable(role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Texto(texto, peso = FontWeight.SemiBold, maxLineas = 2, alineacion = TextAlign.Center)
    }
}

/**
 * Color de la barrita de una zona: la rampa dorada del mapa (BtMapa), de la zona más barata (oscura) a la más cara (clara). Sale del
 * PRECIO real de cada zona, no de un dato inventado; con un solo precio, el tono medio.
 */
internal fun colorDeBarra(todas: List<PosOferta>, oferta: PosOferta): Color {
    val precios = todas.map { it.precio }.distinct().sorted()
    val rampa = BtMapa.Rampa
    if (precios.size <= 1) return rampa[rampa.size / 2]
    val lugar = precios.indexOf(oferta.precio).coerceAtLeast(0)
    return rampa[lugar * (rampa.size - 1) / (precios.size - 1)]
}
