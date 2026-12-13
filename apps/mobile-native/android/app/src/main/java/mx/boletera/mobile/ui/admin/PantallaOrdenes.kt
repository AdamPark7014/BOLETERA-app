package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OrdenBuscada
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.etiquetaCanal
import mx.boletera.mobile.data.etiquetaEstadoBoleto
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel

internal val AzulOrdenes = Color(0xFF1F7FD1)

/** Lo que enseña la pestaña de órdenes. */
internal sealed interface EstadoBusqueda {
    data object Inicial : EstadoBusqueda
    data object Buscando : EstadoBusqueda

    /** `aviso` != null: el último intento falló y se dejan los resultados de antes. */
    data class Resultados(val q: String, val lista: List<OrdenBuscada>, val aviso: ErrorEquipo? = null) : EstadoBusqueda

    data class Fallo(val error: ErrorEquipo) : EstadoBusqueda
}

/** Guarda la búsqueda al cambiar de pestaña: lo escrito y lo encontrado siguen ahí al volver. */
@Stable
internal class BuscadorOrdenes(
    private val api: AdminApi,
    private val alSinSesion: () -> Unit,
) {
    var texto: String by mutableStateOf("")
    var estado: EstadoBusqueda by mutableStateOf(EstadoBusqueda.Inicial)
        private set

    fun limpiar() {
        texto = ""
        estado = EstadoBusqueda.Inicial
    }

    suspend fun buscar(forzar: Boolean = false) {
        val q = texto.trim()
        if (q.isEmpty()) {
            estado = EstadoBusqueda.Inicial
            return
        }
        val actual = estado
        if (!forzar && actual is EstadoBusqueda.Resultados && actual.q == q && actual.aviso == null) return
        val previo = actual as? EstadoBusqueda.Resultados
        if (previo == null || previo.q != q) estado = EstadoBusqueda.Buscando
        try {
            estado = EstadoBusqueda.Resultados(q, api.buscarOrdenes(q))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSinSesion()
            estado = if (previo != null && previo.q == q) previo.copy(aviso = error) else EstadoBusqueda.Fallo(error)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun OrdenesPantalla(buscador: BuscadorOrdenes) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    val teclado = LocalSoftwareKeyboardController.current
    var abierta by remember { mutableStateOf<OrdenBuscada?>(null) }

    // Busca solo cuando dejas de escribir (con 3 letras o más); Enter busca de inmediato.
    LaunchedEffect(buscador.texto) {
        if (buscador.texto.isBlank()) {
            buscador.limpiar()
        } else if (buscador.texto.trim().length >= 3) {
            delay(500)
            buscador.buscar()
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(piel.fondo)
            .imePadding()
            .padding(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Cifra("ÓRDENES", 28.sp, piel.tinta, peso = FontWeight.SemiBold)
        OutlinedTextField(
            value = buscador.texto,
            onValueChange = { buscador.texto = it },
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            placeholder = { Text("Correo, folio o nombre", fontFamily = Fuentes.Texto) },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null, tint = AzulOrdenes) },
            trailingIcon = {
                if (buscador.texto.isNotEmpty()) {
                    IconButton(onClick = { buscador.limpiar() }, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.Outlined.Close, contentDescription = "Borrar búsqueda", tint = piel.tintaSuave)
                    }
                }
            },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = {
                teclado?.hide()
                scope.launch { buscador.buscar(forzar = true) }
            }),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = piel.superficie,
                unfocusedContainerColor = piel.superficie,
                focusedBorderColor = AzulOrdenes,
                unfocusedBorderColor = piel.borde,
                cursorColor = AzulOrdenes,
                focusedTextColor = piel.tinta,
                unfocusedTextColor = piel.tinta,
            ),
        )

        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            when (val e = buscador.estado) {
                EstadoBusqueda.Inicial -> EstadoVacio(
                    icono = Icons.AutoMirrored.Outlined.ReceiptLong,
                    titulo = "Busca una orden",
                    frase = "Escribe el correo del comprador, el folio (RCP-…) o su nombre.",
                    color = AzulOrdenes,
                )
                EstadoBusqueda.Buscando -> repeat(4) {
                    Esqueleto(Modifier.fillMaxWidth().height(72.dp), RoundedCornerShape(16.dp))
                }
                is EstadoBusqueda.Fallo -> EstadoError(e.error, alReintentar = { scope.launch { buscador.buscar(forzar = true) } })
                is EstadoBusqueda.Resultados -> {
                    e.aviso?.let { AvisoDeActualizacion(it, System.currentTimeMillis()) }
                    if (e.lista.isEmpty()) {
                        EstadoVacio(
                            icono = Icons.Outlined.SearchOff,
                            titulo = "No encontramos órdenes",
                            frase = "Nada coincide con «${e.q}». Prueba con el correo completo o el folio exacto.",
                            color = AzulOrdenes,
                        )
                    } else {
                        Texto(
                            cuantos(e.lista.size, "orden", "órdenes") +
                                if (e.lista.size >= 20) " (las 20 más recientes)" else "",
                            color = piel.tintaSuave,
                            tam = 13.sp,
                        )
                        Carta(relleno = PaddingValues(vertical = 4.dp)) {
                            e.lista.forEachIndexed { i, o ->
                                if (i > 0) Divisor(Modifier.padding(horizontal = 16.dp))
                                FilaOrden(o) { abierta = o }
                            }
                        }
                    }
                }
            }
        }
    }

    abierta?.let { o ->
        ModalBottomSheet(
            onDismissRequest = { abierta = null },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = piel.superficie,
        ) { DetalleOrden(o) }
    }
}

private fun iniciales(texto: String): String =
    texto.split(' ', '@', '.').filter { it.isNotBlank() }.take(2).joinToString("") { it.first().uppercase() }.ifBlank { "?" }

@Composable
private fun FilaOrden(o: OrdenBuscada, onClick: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 72.dp)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(44.dp).background(AzulOrdenes.copy(alpha = 0.12f), CircleShape),
            contentAlignment = Alignment.Center,
        ) { Texto(iniciales(o.titulo), color = AzulOrdenes, peso = FontWeight.Bold, tam = 16.sp) }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Texto(o.titulo, tam = 16.sp, peso = FontWeight.SemiBold, maxLineas = 1)
            Texto("${o.folio} · ${o.evento}", tam = 13.sp, color = piel.tintaSuave, maxLineas = 1)
        }
        Spacer(Modifier.width(10.dp))
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Texto(FormatoEquipo.pesos(o.total), peso = FontWeight.Bold, tabular = true, maxLineas = 1)
            if (o.entregadaEn != null) Etiquetita("Entregada", piel.exito)
        }
    }
}

@Composable
private fun DetalleOrden(o: OrdenBuscada) {
    val piel = LocalPiel.current
    Column(
        Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Cifra(o.folio, 28.sp, piel.tinta)
        Texto(o.evento, peso = FontWeight.SemiBold, tam = 17.sp)
        Texto(FormatoEquipo.fechaEvento(o.empieza), color = piel.tintaSuave, tam = 14.sp)
        Spacer(Modifier.height(8.dp))
        Carta {
            FilaDato("Comprador", o.comprador ?: "Sin nombre")
            o.correo?.let { FilaDato("Correo", it) }
            FilaDato("Total", FormatoEquipo.pesos(o.total, 2), fuerte = true)
            if (o.canal != null) FilaDato("Se compró por", etiquetaCanal(o.canal))
            FilaDato(
                "Entrega en taquilla",
                if (o.entregadaEn != null) "Entregada" else "Sin entregar",
                colorValor = if (o.entregadaEn != null) piel.exito else piel.tintaSuave,
            )
        }
        Spacer(Modifier.height(8.dp))
        Texto(cuantos(o.boletos.size, "boleto", "boletos"), peso = FontWeight.SemiBold, tam = 17.sp)
        if (o.boletos.isEmpty()) {
            Texto("Esta orden no trae boletos con código.", color = piel.tintaSuave)
        } else {
            Carta(relleno = PaddingValues(vertical = 4.dp)) {
                o.boletos.forEachIndexed { i, t ->
                    if (i > 0) Divisor(Modifier.padding(horizontal = 16.dp))
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Texto(t.codigo, peso = FontWeight.SemiBold, tabular = true, maxLineas = 1)
                            Texto(
                                if (t.lugar == "GA") "Entrada general" else "Lugar ${t.lugar}",
                                color = piel.tintaSuave,
                                tam = 13.sp,
                            )
                        }
                        val color = when (t.estado) {
                            "SOLD" -> piel.exito
                            "USED" -> AzulOrdenes
                            "REFUNDED", "EXPIRED", "BLOCKED" -> piel.peligro
                            else -> piel.aviso
                        }
                        Etiquetita(etiquetaEstadoBoleto(t.estado), color)
                    }
                }
            }
        }
    }
}
