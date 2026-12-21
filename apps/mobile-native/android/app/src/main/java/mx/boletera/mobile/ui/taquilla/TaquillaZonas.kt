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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalBt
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
    /**
     * Tableta: si caben en una sola fila (pocas zonas), las tarjetas crecen y llevan el arte del evento (`arte`) en vez de dejar
     * media pantalla vacía debajo. Con más zonas, o con `altas = false`, se ven como siempre.
     */
    altas: Boolean = false,
    arte: String? = null,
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
                    CuadriculaDeZonas(vm, resultados, columnas, nombreCompleto = true, enFilas = enFilas, todas = ofertas, altas = altas, arte = arte)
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
                        CuadriculaDeZonas(vm, nivelActivo.zonas, columnas, nombreCompleto = true, enFilas = enFilas, todas = ofertas, altas = altas, arte = arte)
                    } else {
                        CuadriculaDeZonas(vm, nivelActivo.zonas, columnas, nombreCompleto = false, enFilas = enFilas, todas = ofertas, altas = altas, arte = arte)
                    }
                }
            }
            else -> CuadriculaDeZonas(vm, ofertas, columnas, nombreCompleto = true, enFilas = enFilas, todas = ofertas, altas = altas, arte = arte)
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
    val bt = LocalBt.current
    val forma = RoundedCornerShape(24.dp)
    val apagada = nivel.agotado
    Row(
        Modifier
            .heightIn(min = 56.dp)
            .then(if (activo) Modifier.background(bt.primaryFill, forma) else Modifier.background(piel.superficie, forma).border(1.dp, piel.borde, forma))
            .semantics { selected = activo }
            .clickable(role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (activo) {
            Icon(Icons.Outlined.Check, contentDescription = null, tint = bt.onPrimary, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(6.dp))
        }
        Column {
            Text(
                nivel.nombre,
                color = if (activo) bt.onPrimary else if (apagada) piel.tintaSuave else piel.tinta,
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = Fuentes.Texto,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOf(dinero(nivel.precio).removeSuffix(".00"), if (nivel.esUnaZona) null else "${nivel.zonas.size} secciones")
                    .filterNotNull().joinToString(" · "),
                color = if (activo) bt.onPrimary else piel.tintaSuave,
                fontSize = 16.sp,
                fontFamily = Fuentes.Texto,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun CuadriculaDeZonas(
    vm: TaquillaViewModel,
    zonas: List<PosOferta>,
    columnas: Int,
    nombreCompleto: Boolean,
    enFilas: Boolean = false,
    /** Todas las zonas de la función: de ahí sale el color de cada una (por precio, igual que en el plano) y su barra. */
    todas: List<PosOferta> = zonas,
    altas: Boolean = false,
    arte: String? = null,
) {
    fun titulo(o: PosOferta) = if (nombreCompleto) o.nombre else (partirZona(o.nombre).seccion ?: o.nombre)
    if (enFilas || columnas <= 1) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            zonas.forEach { o -> TarjetaDeZonaV4(vm, o, titulo(o), todas) }
        }
        return
    }
    // Tableta y teléfono acostado (diseño 94): tarjetas altas de dos en dos; la cantidad se cambia en el panel «Venta».
    val compacta = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp < 480
    // Una sola fila en tableta: más altas y con el arte del evento (no queda media pantalla vacía bajo las zonas).
    val alta = altas && !compacta && zonas.size <= columnas.coerceAtLeast(1)
    zonas.chunked(columnas.coerceAtLeast(1)).forEach { fila ->
        // Las dos tarjetas de una fila miden lo mismo aunque un nombre baje a dos renglones.
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max).padding(bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            fila.forEach { o -> TarjetaDeZonaGrande(vm, o, titulo(o), todas, Modifier.weight(1f), compacta = compacta, alta = alta, arte = arte) }
            repeat(columnas.coerceAtLeast(1) - fila.size) { Spacer(Modifier.weight(1f)) }
        }
    }
}
