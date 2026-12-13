package mx.boletera.mobile.ui.comprador

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.Marca

/** Lo que enseña la pantalla Buscar: lo escrito, lo que entendió el buscador y lo que encontró. */
data class BuscarState(
    val consulta: String = "",
    val cargando: Boolean = false,
    /** Ya se corrió alguna búsqueda con el texto actual (para distinguir «aún no» de «nada»). */
    val buscado: Boolean = false,
    val entendido: String? = null,
    val chips: List<String> = emptyList(),
    val inteligente: Boolean = false,
    val resultados: List<EventoCard> = emptyList(),
    val parecidos: List<EventoCard> = emptyList(),
    val error: String? = null,
)

private val FondoCampo = Color(0xFF141414)

/**
 * Buscar (maqueta «Buscar»): campo con foco y dictado. Al escribir se muestran resultados
 * sencillos; al mandar (teclado o micrófono) el buscador inteligente entiende frases como
 * «rock este sábado, menos de $800».
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BuscarScreen(
    estado: BuscarState,
    proximos: List<EventoCard>,
    onTexto: (String) -> Unit,
    onEnviar: () -> Unit,
    onDictado: (String) -> Unit,
    onSugerencia: (String) -> Unit,
    onLimpiar: () -> Unit,
    onAbrir: (EventoCard) -> Unit,
    onReintentar: () -> Unit,
) {
    val ctx = LocalContext.current
    val teclado = LocalSoftwareKeyboardController.current
    val foco = remember { FocusRequester() }
    // Foco al entrar solo si no hay nada escrito: al volver de un evento no se abre el teclado.
    LaunchedEffect(Unit) { if (estado.consulta.isBlank()) foco.requestFocus() }

    val dictar = rememberDictado(
        onTexto = { teclado?.hide(); onDictado(it) },
        noDisponible = {
            Toast.makeText(ctx, "Este teléfono no tiene dictado por voz. Escribe lo que buscas.", Toast.LENGTH_LONG).show()
        },
    )

    // imePadding: con el teclado abierto, los resultados quedan por encima de él, no debajo.
    Column(Modifier.fillMaxSize().background(Marca.Fondo).imePadding()) {
        Text(
            "Buscar",
            modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 16.dp).semantics { heading() },
            color = Marca.Tinta,
            fontFamily = Fuentes.Titulos,
            fontWeight = FontWeight.Bold,
            fontSize = 28.sp,
        )
        OutlinedTextField(
            value = estado.consulta,
            onValueChange = onTexto,
            modifier = Modifier
                .padding(horizontal = 20.dp, vertical = 10.dp)
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .focusRequester(foco),
            singleLine = true,
            shape = RoundedCornerShape(14.dp),
            placeholder = { Text("Artista, evento, ciudad o «rock este sábado»", color = Marca.TintaSuave, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null, tint = Marca.TintaSuave) },
            trailingIcon = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (estado.consulta.isNotEmpty()) {
                        IconButton(onClick = onLimpiar, modifier = Modifier.size(48.dp)) {
                            Icon(Icons.Filled.Close, contentDescription = "Borrar lo escrito", tint = Marca.TintaSuave)
                        }
                    }
                    IconButton(onClick = dictar, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.Outlined.Mic, contentDescription = "Buscar con la voz", tint = Marca.DoradoSuave)
                    }
                }
            },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { teclado?.hide(); onEnviar() }),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = FondoCampo,
                unfocusedContainerColor = FondoCampo,
                focusedTextColor = Marca.Tinta,
                unfocusedTextColor = Marca.Tinta,
                focusedBorderColor = Marca.Dorado,
                unfocusedBorderColor = Color(0xFF2A2A2A),
                cursorColor = Marca.Dorado,
            ),
        )
        if (estado.cargando) {
            LinearProgressIndicator(
                modifier = Modifier.padding(horizontal = 20.dp).fillMaxWidth(),
                color = Marca.Dorado,
                trackColor = Marca.Borde,
            )
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (estado.entendido != null && estado.inteligente && estado.chips.isNotEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Entendí", color = Marca.TintaSuave, fontSize = 13.sp)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            estado.chips.forEach { chip ->
                                Surface(shape = RoundedCornerShape(16.dp), color = Marca.Dorado.copy(alpha = 0.18f)) {
                                    Text(
                                        chip,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                        color = Marca.DoradoSuave,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        style = Tnum,
                                    )
                                }
                            }
                        }
                    }
                }
            }

            when {
                estado.error != null && estado.resultados.isEmpty() && estado.parecidos.isEmpty() -> item {
                    Mensaje(
                        titulo = "No pudimos buscar",
                        detalle = estado.error,
                        boton = "Reintentar",
                        onBoton = onReintentar,
                    )
                }
                estado.consulta.isBlank() -> {
                    item { Encabezado("Prueba con") }
                    item {
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(0.dp)) {
                            SUGERENCIAS_BUSQUEDA.forEach { s -> ChipSugerencia(s) { onSugerencia(s) } }
                        }
                    }
                    if (proximos.isNotEmpty()) {
                        item { Encabezado("Próximos eventos") }
                        items(proximos.take(8), key = { "p-" + it.id }) { e -> FilaResultado(e) { onAbrir(e) } }
                    }
                }
                estado.resultados.isNotEmpty() -> {
                    item {
                        Encabezado(if (estado.resultados.size == 1) "1 resultado" else "${estado.resultados.size} resultados")
                    }
                    items(estado.resultados, key = { "r-" + it.id }) { e -> FilaResultado(e) { onAbrir(e) } }
                }
                estado.parecidos.isNotEmpty() -> {
                    item {
                        Mensaje(
                            titulo = "Nada exacto para «${estado.consulta}»",
                            detalle = "Quizá te interesen estos.",
                        )
                    }
                    items(estado.parecidos, key = { "a-" + it.id }) { e -> FilaResultado(e) { onAbrir(e) } }
                }
                estado.buscado && !estado.cargando -> item {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Mensaje(
                            titulo = "No encontramos «${estado.consulta}»",
                            detalle = "Revisa cómo está escrito o prueba con la ciudad o el tipo de evento.",
                        )
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SUGERENCIAS_BUSQUEDA.forEach { s -> ChipSugerencia(s) { onSugerencia(s) } }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Encabezado(texto: String) {
    Text(
        texto,
        modifier = Modifier.padding(top = 6.dp).semantics { heading() },
        color = Marca.Tinta,
        fontFamily = Fuentes.Titulos,
        fontSize = 18.sp,
        fontWeight = FontWeight.Bold,
    )
}

@Composable
private fun ChipSugerencia(texto: String, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 48.dp).clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = Color.Transparent,
            border = BorderStroke(1.dp, Color(0xFF3A3A3A)),
        ) {
            Text(
                texto,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                color = Marca.Tinta,
                fontSize = 14.sp,
            )
        }
    }
}

@Composable
private fun FilaResultado(e: EventoCard, onClick: () -> Unit) {
    val tinta = remember(e.id, e.categoria) { tintaDeEvento(e.categoria, e.id) }
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(FondoCampo)
            .clickable(role = Role.Button, onClickLabel = "Ver ${e.titulo}", onClick = onClick)
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CartelEvento(
            e.imagen, tinta,
            Modifier.size(80.dp).clip(RoundedCornerShape(12.dp)),
            anchoPx = 320,
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                e.titulo,
                color = Marca.Tinta,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOfNotNull(diaYHora(e.inicio).takeIf { it.isNotEmpty() }, e.ciudad).joinToString(" · "),
                color = Marca.TintaSuave,
                fontSize = 13.sp,
                style = Tnum,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            e.recinto?.let {
                Text(it, color = Marca.TintaSuave, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (e.agotado) {
                Text("Agotado", color = Marca.Aviso, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            } else e.precioDesde?.let {
                Text(
                    "desde ${FormatoEquipo.pesos(it)}",
                    color = Marca.DoradoSuave,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    style = Tnum,
                )
            }
        }
    }
}

@Composable
private fun Mensaje(titulo: String, detalle: String, boton: String? = null, onBoton: () -> Unit = {}) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(FondoCampo).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(titulo, color = Marca.Tinta, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Text(detalle, color = Marca.TintaSuave, fontSize = 14.sp)
        if (boton != null) {
            OutlinedButton(
                onClick = onBoton,
                modifier = Modifier.heightIn(min = 48.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = Marca.DoradoSuave),
                border = BorderStroke(1.dp, Marca.Dorado),
            ) { Text(boton) }
        }
    }
}
