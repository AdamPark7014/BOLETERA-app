package mx.boletera.mobile.ui.comprador

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ConfirmationNumber
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.Tipo

/* ── Cartel del evento: imagen del API sobre su tinta ── */

/** Lo que hace falta para pintar el cartel de un evento: la imagen (si hay) y su tinta. */
data class VisualEvento(val imagen: String?, val tinta: Pair<Color, Color>)

/**
 * Cartel a pantalla del contenedor. Debajo va siempre la tinta del evento (degradado), así que
 * mientras la imagen baja, si no hay imagen o si falla, la tarjeta se ve completa y nunca vacía.
 */
@Composable
fun CartelEvento(
    url: String?,
    tinta: Pair<Color, Color>,
    modifier: Modifier = Modifier,
    anchoPx: Int = 800,
    descripcion: String? = null,
) {
    val final = remember(url, anchoPx) { urlImagen(url, BuildConfig.WEB_BASE_URL, anchoPx) }
    Box(
        modifier
            .background(Brush.linearGradient(listOf(tinta.first, tinta.second)))
            .then(if (descripcion != null) Modifier.semantics { contentDescription = descripcion } else Modifier),
    ) {
        if (final != null) {
            AsyncImage(
                model = final,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

/* ── Dictado por voz ── */

/**
 * Abre el dictado del teléfono en español de México y devuelve el texto. Si el teléfono no
 * trae reconocimiento de voz, llama a `noDisponible` en vez de fallar. Devuelve la función
 * que se llama al tocar el micrófono.
 */
@Composable
fun rememberDictado(onTexto: (String) -> Unit, noDisponible: () -> Unit): () -> Unit {
    val ctx = LocalContext.current
    val lanzador = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK) {
            val texto = r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                ?.firstOrNull()?.trim().orEmpty()
            if (texto.isNotEmpty()) onTexto(texto)
        }
    }
    return {
        val intento = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-MX")
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "es-MX")
            putExtra(RecognizerIntent.EXTRA_PROMPT, "Dime qué buscas")
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        try {
            lanzador.launch(intento)
        } catch (_: ActivityNotFoundException) {
            noDisponible()
        } catch (_: SecurityException) {
            noDisponible()
        }
    }
}

/* ── Barra inferior: Inicio · Buscar · Boletos · Perfil, toda en dorado ── */

/**
 * Colores de la barra (ronda 2 del capataz, n.º 23): activo dorado claro con indicador dorado y los
 * inactivos en gris cálido. Sin colores por módulo: la jerarquía es activo contra inactivo.
 */
object TintasBarra {
    val Fondo = Color(0xFF0D0D0D)
    val Activo = Marca.DoradoSuave          // #C4A882
    val Inactivo = Color(0xFF8A8378)
    val Indicador = Activo.copy(alpha = 0.16f)
}

class ItemBarra(
    val ruta: String,
    val etiqueta: String,
    val icono: ImageVector,
    val iconoActivo: ImageVector,
    val insignia: Int = 0,
)

fun itemsBarra(boletosProximos: Int): List<ItemBarra> = listOf(
    ItemBarra("inicio", "Inicio", Icons.Outlined.Home, Icons.Filled.Home),
    ItemBarra("buscar", "Buscar", Icons.Outlined.Search, Icons.Filled.Search),
    ItemBarra("boletos", "Boletos", Icons.Outlined.ConfirmationNumber, Icons.Filled.ConfirmationNumber, boletosProximos),
    ItemBarra("perfil", "Perfil", Icons.Outlined.Person, Icons.Filled.Person),
)

@Composable
private fun IconoDeBarra(item: ItemBarra, activo: Boolean) {
    BadgedBox(
        badge = {
            if (item.insignia > 0) {
                // Crema con aro del color de la barra: se distingue del ícono dorado que tapa.
                Badge(
                    containerColor = Marca.Tinta,
                    contentColor = Marca.Negro,
                    modifier = Modifier
                        .offset(x = 2.dp)
                        .border(1.5.dp, TintasBarra.Fondo, CircleShape),
                ) {
                    Text(
                        if (item.insignia > 9) "9+" else item.insignia.toString(),
                        style = Tipo.Etiqueta.tnum().negrita(),
                    )
                }
            }
        },
    ) {
        Icon(
            if (activo) item.iconoActivo else item.icono,
            contentDescription = if (item.insignia > 0) "${item.etiqueta}, ${item.insignia} próximos" else item.etiqueta,
        )
    }
}

@Composable
private fun coloresDeBarra() = NavigationBarItemDefaults.colors(
    selectedIconColor = TintasBarra.Activo,
    selectedTextColor = TintasBarra.Activo,
    unselectedIconColor = TintasBarra.Inactivo,
    unselectedTextColor = TintasBarra.Inactivo,
    indicatorColor = TintasBarra.Indicador,
)

/** Etiqueta de la navegación: una sola línea de 12 sp; con letra enorme se acorta con «…» y nunca se parte («Mis / ventas»). */
@Composable
private fun EtiquetaDeBarra(texto: String, activo: Boolean) {
    Text(
        texto,
        style = if (activo) Tipo.Etiqueta.seminegrita() else Tipo.Etiqueta,
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Ellipsis,
    )
}

@Composable
fun BarraComprador(items: List<ItemBarra>, rutaActual: String, onIr: (String) -> Unit) {
    // La letra de la barra no pasa de 1.3 (capataz r3, B-03): con 2.0 las etiquetas se tocaban y la barra se comía la pantalla.
    ConLetraAcotada {
        NavigationBar(containerColor = TintasBarra.Fondo, contentColor = Marca.Tinta, tonalElevation = 0.dp) {
            items.forEach { item ->
                val activo = rutaActual == item.ruta
                NavigationBarItem(
                    selected = activo,
                    onClick = { onIr(item.ruta) },
                    icon = { IconoDeBarra(item, activo) },
                    label = { EtiquetaDeBarra(item.etiqueta, activo) },
                    alwaysShowLabel = true,
                    colors = coloresDeBarra(),
                )
            }
        }
    }
}

/** Con el teléfono horizontal la barra pasa a un riel de 80 dp a la izquierda: no se come el alto. */
@Composable
fun RielComprador(items: List<ItemBarra>, rutaActual: String, onIr: (String) -> Unit) {
    ConLetraAcotada { RielCompradorInterno(items, rutaActual, onIr) }
}

@Composable
private fun RielCompradorInterno(items: List<ItemBarra>, rutaActual: String, onIr: (String) -> Unit) {
    NavigationRail(
        modifier = Modifier.width(80.dp),
        containerColor = TintasBarra.Fondo,
        contentColor = Marca.Tinta,
        header = {},
    ) {
        Spacer(Modifier.weight(1f))
        items.forEach { item ->
            val activo = rutaActual == item.ruta
            NavigationRailItem(
                selected = activo,
                onClick = { onIr(item.ruta) },
                icon = { IconoDeBarra(item, activo) },
                label = { EtiquetaDeBarra(item.etiqueta, activo) },
                alwaysShowLabel = true,
                colors = NavigationRailItemDefaults.colors(
                    selectedIconColor = TintasBarra.Activo,
                    selectedTextColor = TintasBarra.Activo,
                    unselectedIconColor = TintasBarra.Inactivo,
                    unselectedTextColor = TintasBarra.Inactivo,
                    indicatorColor = TintasBarra.Indicador,
                ),
            )
        }
        Spacer(Modifier.weight(1f))
    }
}
