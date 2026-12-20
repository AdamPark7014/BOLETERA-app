package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel

/** Con tantas zonas o menos no hace falta agrupar: se ven todas juntas. */
private const val ZONAS_SIN_AGRUPAR = 6

/**
 * Elegir la zona sin recorrer 70 tarjetas: búsqueda por número de sección arriba, después los NIVELES como
 * chips («Cielo $780 · 6 secciones») y debajo solo las secciones del nivel elegido. La zona elegida lleva
 * ✓ además del color, para que se vea desde lejos y sin depender del tono.
 */
@Composable
internal fun SelectorDeZonas(
    vm: TaquillaViewModel,
    ofertas: List<PosOferta>,
    columnas: Int,
    modifier: Modifier = Modifier,
    /** Teléfono vertical (v2 §4.7): una fila de ancho completo por zona, con la cantidad dentro de la elegida. */
    enFilas: Boolean = false,
) {
    val piel = LocalPiel.current
    var consulta by rememberSaveable { mutableStateOf("") }
    val niveles = remember(ofertas) { agruparPorNivel(ofertas) }
    val agrupar = ofertas.size > ZONAS_SIN_AGRUPAR && niveles.size > 1
    val elegidaId = vm.zonaId
    val nivelDeLaElegida = niveles.firstOrNull { n -> n.zonas.any { it.id == elegidaId } }?.clave
    var nivelClave by rememberSaveable { mutableStateOf<String?>(null) }
    val nivelActivo = niveles.firstOrNull { it.clave == (nivelClave ?: nivelDeLaElegida) } ?: niveles.firstOrNull()

    Column(modifier) {
        if (ofertas.size > ZONAS_SIN_AGRUPAR) {
            BuscadorDeZona(consulta) { consulta = it }
            Spacer(Modifier.height(10.dp))
        }

        val resultados = if (consulta.isBlank()) emptyList() else buscarZonas(ofertas, consulta)
        when {
            consulta.isNotBlank() -> {
                if (resultados.isEmpty()) {
                    Texto("No hay una zona con «${consulta.trim()}».", color = piel.aviso, peso = FontWeight.SemiBold)
                } else {
                    CuadriculaDeZonas(vm, resultados, columnas, nombreCompleto = true, enFilas = enFilas)
                }
            }
            agrupar -> {
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    niveles.forEach { n ->
                        val activo = n.clave == nivelActivo?.clave
                        FichaDeNivel(n, activo) {
                            nivelClave = n.clave
                            if (n.esUnaZona && !n.zonas[0].agotada) vm.elegirZona(n.zonas[0].id)
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                if (nivelActivo != null) {
                    if (nivelActivo.esUnaZona) {
                        CuadriculaDeZonas(vm, nivelActivo.zonas, columnas, nombreCompleto = true, enFilas = enFilas)
                    } else {
                        CuadriculaDeZonas(vm, nivelActivo.zonas, columnas, nombreCompleto = false, enFilas = enFilas)
                    }
                }
            }
            else -> CuadriculaDeZonas(vm, ofertas, columnas, nombreCompleto = true, enFilas = enFilas)
        }
    }
}

@Composable
private fun BuscadorDeZona(valor: String, onCambio: (String) -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .background(piel.superficie, forma)
            .border(1.dp, piel.borde, forma)
            .padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.Search, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(26.dp))
        Spacer(Modifier.width(10.dp))
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (valor.isEmpty()) {
                Text("Buscar sección (ej. 305)", color = piel.tintaSuave, fontSize = 16.sp, fontFamily = Fuentes.Texto, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            BasicTextField(
                value = valor,
                onValueChange = { onCambio(it.take(30)) },
                singleLine = true,
                textStyle = TextStyle(color = piel.tinta, fontSize = 18.sp, fontFamily = Fuentes.Texto),
                cursorBrush = SolidColor(piel.acento),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (valor.isNotEmpty()) {
            Box(
                Modifier.size(48.dp).clickable(role = Role.Button, onClickLabel = "Borrar la búsqueda") { onCambio("") },
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Close, contentDescription = "Borrar la búsqueda", tint = piel.tinta)
            }
        }
    }
}

@Composable
private fun FichaDeNivel(nivel: NivelDeZonas, activo: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    val apagada = nivel.agotado
    Row(
        Modifier
            .heightIn(min = 56.dp)
            .background(if (activo) piel.acento else piel.superficie, forma)
            .border(1.dp, if (activo) piel.acento else piel.borde, forma)
            .semantics { selected = activo }
            .clickable(role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (activo) {
            Icon(Icons.Outlined.Check, contentDescription = null, tint = piel.sobreAcento, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(6.dp))
        }
        Column {
            Text(
                nivel.nombre,
                color = if (activo) piel.sobreAcento else if (apagada) piel.tintaSuave else piel.tinta,
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = Fuentes.Texto,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOf(dinero(nivel.precio).removeSuffix(".00"), if (nivel.esUnaZona) null else "${nivel.zonas.size} secciones")
                    .filterNotNull().joinToString(" · "),
                color = if (activo) piel.sobreAcento else piel.tintaSuave,
                fontSize = 16.sp,
                fontFamily = Fuentes.Texto,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun CuadriculaDeZonas(vm: TaquillaViewModel, zonas: List<PosOferta>, columnas: Int, nombreCompleto: Boolean, enFilas: Boolean = false) {
    if (enFilas) {
        zonas.forEach { o -> FilaDeZona(vm, o, if (nombreCompleto) o.nombre else (partirZona(o.nombre).seccion ?: o.nombre)) }
        return
    }
    zonas.chunked(columnas.coerceAtLeast(1)).forEach { fila ->
        Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            fila.forEach { o ->
                TarjetaDeZona(
                    oferta = o,
                    titulo = if (nombreCompleto) o.nombre else (partirZona(o.nombre).seccion ?: o.nombre),
                    elegida = o.id == vm.zonaId,
                    modifier = Modifier.weight(1f),
                ) { vm.elegirZona(o.id) }
            }
            repeat(columnas.coerceAtLeast(1) - fila.size) { Spacer(Modifier.weight(1f)) }
        }
    }
}

/**
 * Una zona en una fila de ancho completo (v2 §4.7): a la izquierda el nombre y cuántos quedan; a la derecha el PRECIO, grande y
 * en la tinta normal (el dinero va en blanco; el dorado es solo de la acción y de lo elegido). La elegida lleva ✓, borde de 3 dp y
 * adentro la cantidad (− N +); tocar otra vez la fila suma un boleto. Agotada: apagada y sin tocar, pero legible.
 */
@Composable
private fun FilaDeZona(vm: TaquillaViewModel, oferta: PosOferta, titulo: String) {
    val piel = LocalPiel.current
    val elegida = oferta.id == vm.zonaId
    val agotada = oferta.agotada
    val forma = RoundedCornerShape(16.dp)
    val libres = oferta.libres
    val estado = when {
        agotada -> "Agotado"
        libres != null -> "Quedan $libres"
        else -> "Disponible"
    }
    val colorEstado = when {
        agotada -> piel.peligro
        libres != null && libres <= 20 -> piel.aviso
        else -> piel.tintaSuave
    }
    Column(
        Modifier
            .fillMaxWidth()
            .padding(bottom = 10.dp)
            .heightIn(min = 76.dp)
            .background(if (elegida) piel.destacado else piel.superficie, forma)
            .border(if (elegida) 3.dp else 1.dp, if (elegida) piel.acento else piel.borde, forma)
            .semantics { selected = elegida }
            .clickable(enabled = !agotada, role = Role.RadioButton) { if (elegida) vm.cambiarCantidad(1) else vm.elegirZona(oferta.id) }
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Texto(
                        titulo,
                        peso = FontWeight.SemiBold,
                        tamano = 20.sp,
                        maxLineas = 2,
                        color = if (agotada) piel.tintaSuave else piel.tinta,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (elegida) {
                        Spacer(Modifier.width(6.dp))
                        Icon(Icons.Outlined.Check, contentDescription = "Zona elegida", tint = piel.acento, modifier = Modifier.size(26.dp))
                    }
                }
                Texto(estado, color = colorEstado, maxLineas = 1)
            }
            Spacer(Modifier.width(10.dp))
            Monto(dinero(oferta.precio).removeSuffix(".00"), tamano = 30.sp, color = if (agotada) piel.tintaSuave else piel.tinta)
        }
        if (elegida) {
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Texto("Boletos", color = piel.tintaSuave, peso = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Contador(
                    valor = vm.cantidad,
                    onMenos = { vm.cambiarCantidad(-1) },
                    onMas = { vm.cambiarCantidad(1) },
                    puedeBajar = vm.cantidad > 1,
                    puedeSubir = vm.zonaActual() != null && vm.cantidad < vm.maximoDeBoletos(),
                    compacto = true,
                )
            }
        }
    }
}

/** Tarjeta con nombre, precio y libres. Elegida = ✓ y borde grueso. Agotada = apagada y sin tocar, pero legible. */
@Composable
private fun TarjetaDeZona(oferta: PosOferta, titulo: String, elegida: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val agotada = oferta.agotada
    val forma = RoundedCornerShape(16.dp)
    // Tableta (quiosco): tarjeta más alta y letra más grande, para que la lista de zonas llene el panel en lugar de un puñado
    // de tarjetas chicas arriba y la mitad de la pantalla vacía (A6-TAQUILLA-08).
    val tableta = mx.boletera.mobile.ui.comun.ventana().esTableta
    Column(
        modifier
            .heightIn(min = if (tableta) 124.dp else 84.dp)
            .background(if (elegida) piel.destacado else piel.superficie, forma)
            .border(if (elegida) 3.dp else 1.dp, if (elegida) piel.acento else piel.borde, forma)
            .semantics { selected = elegida }
            .clickable(enabled = !agotada, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Texto(
                titulo,
                peso = FontWeight.Bold,
                tamano = if (tableta) 22.sp else 18.sp,
                maxLineas = 2,
                color = if (agotada) piel.tintaSuave else piel.tinta,
                modifier = Modifier.weight(1f),
            )
            if (elegida) {
                Spacer(Modifier.width(6.dp))
                Icon(Icons.Outlined.Check, contentDescription = "Zona elegida", tint = piel.acento, modifier = Modifier.size(26.dp))
            }
        }
        Spacer(Modifier.height(4.dp))
        val precio = dinero(oferta.precio).removeSuffix(".00")
        val estado = if (agotada) "Agotado" else oferta.libres?.let { "$it libres" } ?: "Disponible"
        val colorEstado = if (agotada) piel.peligro else piel.tintaSuave
        // Si el precio y los libres no caben en una línea (tarjeta angosta o letra grande), los libres bajan: nunca se encimen.
        BoxWithConstraints {
            // El texto crece con la letra: el umbral de «caben lado a lado» también (200 dp a 1.0; 300 a 1.5).
            if (maxWidth < 200.dp * LocalDensity.current.fontScale.coerceAtLeast(1f)) {
                Column {
                    Monto(precio, tamano = if (tableta) 34.sp else 26.sp, color = if (agotada) piel.tintaSuave else piel.tinta)
                    Texto(estado, color = colorEstado, maxLineas = 1)
                }
            } else {
                Row(verticalAlignment = Alignment.Bottom) {
                    Monto(precio, tamano = if (tableta) 34.sp else 26.sp, color = if (agotada) piel.tintaSuave else piel.tinta)
                    Spacer(Modifier.weight(1f))
                    Texto(estado, color = colorEstado, maxLineas = 1)
                }
            }
        }
    }
}
