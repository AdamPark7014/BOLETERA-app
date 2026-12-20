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
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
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
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.semantics.Role
import mx.boletera.mobile.R
import mx.boletera.mobile.ui.BtColores
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.BtRadio
import mx.boletera.mobile.ui.BtTamano
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.Ph

/* ── Cartel del evento: imagen del API sobre su tinta ── */

/** Lo que hace falta para pintar el cartel de un evento: la imagen (si hay) y su tinta. */
data class VisualEvento(val imagen: String?, val tinta: Pair<Color, Color>)

/**
 * Cartel a pantalla del contenedor. Debajo va siempre la tinta del evento (degradado), así que mientras la imagen baja o
 * si falla, la tarjeta se ve completa. Si el evento NO tiene cartel (o no baja) y se pasa `titulo`, el degradado lleva el
 * nombre en letra condensada y un filete dorado: nunca un rectángulo de color vacío (SISTEMA-V2 §5.1).
 */
@Composable
fun CartelEvento(
    url: String?,
    tinta: Pair<Color, Color>,
    modifier: Modifier = Modifier,
    anchoPx: Int = 800,
    descripcion: String? = null,
    titulo: String? = null,
) {
    val final = remember(url, anchoPx) { urlImagen(url, BuildConfig.WEB_BASE_URL, anchoPx) }
    var fallo by remember(final) { mutableStateOf(false) }
    Box(
        modifier
            .background(Brush.linearGradient(listOf(tinta.first, tinta.second)))
            .then(if (descripcion != null) Modifier.semantics { contentDescription = descripcion } else Modifier),
    ) {
        if (final != null && !fallo) {
            AsyncImage(
                model = final,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
                onError = { fallo = true },
            )
        } else if (titulo != null) {
            TituloDeCartel(titulo)
        }
    }
}

/** El cartel tipográfico de un evento sin imagen: filete dorado a 8 dp y el nombre en condensada, centrado. */
@Composable
private fun TituloDeCartel(titulo: String) {
    Box(Modifier.fillMaxSize().padding(8.dp).border(1.dp, Marca.Dorado.copy(alpha = 0.38f), RoundedCornerShape(3.dp)), contentAlignment = Alignment.Center) {
        Text(
            titulo.uppercase(),
            modifier = Modifier.padding(horizontal = 14.dp),
            color = Color.White.copy(alpha = 0.92f),
            style = BtLetra.Headline.estilo,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            maxLines = 5,
            overflow = TextOverflow.Ellipsis,
        )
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

/* ── Barra de pestañas v2: Inicio · Buscar · Boletos · Perfil ── */

/**
 * Colores de la barra de pestañas, del tema vivo (SISTEMA-V2 §3.4): activa = glifo relleno en oro sobre un lavado
 * dorado de 56×32 y etiqueta gold-soft (en Marfil, el «gold-ink»); inactiva = contorno gris claro. Cero íconos de colores.
 * Son funciones puras del tema para que la prueba compruebe el contraste en Noche y en Marfil.
 */
object TintasBarra {
    fun fondo(c: BtColores): Color = c.surface1
    fun activo(c: BtColores): Color = c.goldText
    fun inactivo(c: BtColores): Color = c.text2
    fun indicador(c: BtColores): Color = c.goldWash
    fun glifoActivo(c: BtColores): Color = if (c.oscuro) c.gold else c.goldText
}

/**
 * Un elemento de la barra. `insignia` es cuántos boletos tocan pronto: la barra solo enseña UN PUNTO (nunca un número)
 * cuando hay al menos uno, y `itemsBarra` ya solo cuenta los de un evento en menos de 24 h.
 */
class ItemBarra(
    val ruta: String,
    val etiqueta: String,
    @DrawableRes val icono: Int,
    @DrawableRes val iconoActivo: Int,
    val insignia: Int = 0,
)

fun itemsBarra(boletosProximos: Int): List<ItemBarra> = listOf(
    ItemBarra("inicio", "Inicio", R.drawable.ph_house, R.drawable.ph_house_fill),
    ItemBarra("buscar", "Buscar", R.drawable.ph_magnifying_glass, R.drawable.ph_magnifying_glass_fill),
    ItemBarra("boletos", "Boletos", R.drawable.ph_ticket, R.drawable.ph_ticket_fill, boletosProximos),
    ItemBarra("perfil", "Perfil", R.drawable.ph_user, R.drawable.ph_user_fill),
)

/** Glifo de 24 dp dentro de la pastilla de 56×32 del activo; con evento próximo lleva un punto dorado arriba a la derecha. */
@Composable
private fun GlifoDeBarra(item: ItemBarra, activo: Boolean) {
    val bt = LocalBt.current
    Box(
        Modifier
            .size(BtTamano.PildoraPestanaAncho, BtTamano.PildoraPestanaAlto)
            .clip(RoundedCornerShape(BtRadio.Pill))
            .background(if (activo) TintasBarra.indicador(bt) else Color.Transparent),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            ImageVector.vectorResource(if (activo) item.iconoActivo else item.icono),
            contentDescription = null,
            tint = if (activo) TintasBarra.glifoActivo(bt) else TintasBarra.inactivo(bt),
            modifier = Modifier.size(BtTamano.IconoAccion),
        )
        if (item.insignia > 0) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 2.dp, end = 13.dp)
                    .size(9.dp)
                    .border(2.dp, TintasBarra.fondo(bt), CircleShape)
                    .background(bt.gold, CircleShape),
            )
        }
    }
}

private fun descripcionDeItem(item: ItemBarra): String =
    if (item.insignia > 0) "${item.etiqueta}, tienes un evento pronto" else item.etiqueta

/** Etiqueta de 12 sp, una sola línea: con letra enorme se acorta con «…» y nunca se parte. */
@Composable
private fun EtiquetaDeBarra(texto: String, activo: Boolean) {
    val bt = LocalBt.current
    Text(
        texto,
        style = if (activo) Tipo.Etiqueta.seminegrita() else Tipo.Etiqueta,
        color = if (activo) TintasBarra.activo(bt) else TintasBarra.inactivo(bt),
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Ellipsis,
    )
}

@Composable
fun BarraComprador(items: List<ItemBarra>, rutaActual: String, onIr: (String) -> Unit) {
    val bt = LocalBt.current
    // La letra de la barra no pasa de 1.3 (capataz r3, B-03): con 2.0 las etiquetas se tocaban y la barra se comía la pantalla.
    ConLetraAcotada {
        Column(Modifier.fillMaxWidth().background(bt.glass)) {
            Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
            Row(
                Modifier
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.navigationBars)
                    .heightIn(min = BtTamano.BarraPestanas)
                    .padding(horizontal = 8.dp, vertical = 6.dp)
                    .selectableGroup(),
            ) {
                items.forEach { item ->
                    val activo = rutaActual == item.ruta
                    Column(
                        Modifier
                            .weight(1f)
                            .heightIn(min = BtTamano.TactilMinimo)
                            .clip(RoundedCornerShape(BtRadio.Md))
                            .selectable(selected = activo, role = Role.Tab, onClick = { onIr(item.ruta) })
                            .semantics { contentDescription = descripcionDeItem(item) },
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        GlifoDeBarra(item, activo)
                        EtiquetaDeBarra(item.etiqueta, activo)
                    }
                }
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
    val bt = LocalBt.current
    Row(Modifier.fillMaxHeight().background(bt.glass)) {
        Column(
            Modifier
                .width(80.dp)
                .fillMaxHeight()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Start + WindowInsetsSides.Vertical))
                .selectableGroup(),
            verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            items.forEach { item ->
                val activo = rutaActual == item.ruta
                Column(
                    Modifier
                        .width(72.dp)
                        .heightIn(min = BtTamano.TactilMinimo)
                        .clip(RoundedCornerShape(BtRadio.Md))
                        .selectable(selected = activo, role = Role.Tab, onClick = { onIr(item.ruta) })
                        .semantics { contentDescription = descripcionDeItem(item) },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    GlifoDeBarra(item, activo)
                    EtiquetaDeBarra(item.etiqueta, activo)
                }
            }
        }
        Box(Modifier.fillMaxHeight().width(1.dp).background(bt.hairline))
    }
}
