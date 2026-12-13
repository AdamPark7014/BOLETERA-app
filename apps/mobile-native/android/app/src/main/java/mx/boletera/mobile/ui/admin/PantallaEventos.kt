package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.separarPorFecha
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TopBarBT
import java.text.Normalizer

internal val MoradoEventos = Color(0xFF7A4FD0)

@Composable
internal fun colorDeEstado(estado: String): Color {
    val piel = LocalPiel.current
    return when (estado) {
        "LIVE", "SCHEDULED" -> piel.exito
        "CANCELLED" -> piel.peligro
        "RESCHEDULED" -> piel.aviso
        else -> piel.tintaSuave
    }
}

private enum class VistaEventos(val etiqueta: String) {
    TODOS("Todos"),
    PROXIMOS("Próximos"),
    ATRASADOS("Atrasados"),
    PASADOS("Pasados"),
}

private fun sinAcentosEquipo(s: String): String =
    Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()

/**
 * Lista de eventos. Con 25 o más eventos hacía falta buscar y filtrar: hay un campo de búsqueda y cuatro
 * filtros. Cada evento es una tarjeta con su foto, su avance a todo el ancho y el semáforo en palabras
 * (el mismo código que en Hoy).
 */
@Composable
internal fun EventosPantalla(
    eventos: Carga<List<EventoLista>>,
    ritmo: List<RitmoEvento>,
    lista: LazyListState,
    onAbrir: (String) -> Unit,
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    var texto by rememberSaveable { mutableStateOf("") }
    var vistaIdx by rememberSaveable { mutableIntStateOf(0) }
    val vista = VistaEventos.entries[vistaIdx]

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        TopBarBT("Eventos")
        Spacer(Modifier.height(Esp.S))
        PullTodo(
            refrescando = eventos.refrescando,
            alJalar = { scope.launch { eventos.cargar(conIndicador = true) } },
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            LazyColumn(
                state = lista,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = Esp.Margen, vertical = Esp.S),
                verticalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                when (val e = eventos.estado) {
                    EstadoCarga.Cargando -> items(4) {
                        Esqueleto(Modifier.fillMaxWidth().height(128.dp), RoundedCornerShape(Radio.Tarjeta))
                    }
                    is EstadoCarga.Fallo -> item {
                        EstadoError(e.error, alReintentar = { scope.launch { eventos.cargar(conIndicador = true) } })
                    }
                    is EstadoCarga.Listo -> {
                        val ahora = System.currentTimeMillis()
                        val todos = eventosDeLista(e.dato, ritmo)
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                                e.aviso?.let { AvisoDeActualizacion(it, e.actualizadoMs) }
                                if (e.dato.isNotEmpty()) {
                                    CampoBT(
                                        valor = texto,
                                        onCambio = { texto = it },
                                        etiqueta = "Buscar evento o sede",
                                        teclado = KeyboardOptions(imeAction = ImeAction.Search),
                                        acciones = KeyboardActions(onSearch = {}),
                                    )
                                    Row(
                                        Modifier.horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(Esp.S),
                                    ) {
                                        VistaEventos.entries.forEachIndexed { i, v ->
                                            ChipFiltro(v.etiqueta, activo = i == vistaIdx, onClick = { vistaIdx = i })
                                        }
                                    }
                                }
                            }
                        }
                        if (e.dato.isEmpty()) {
                            item {
                                Carta {
                                    EstadoVacio(
                                        icono = Icons.Outlined.Event,
                                        titulo = "Aún no hay eventos",
                                        frase = "Crea tu primer evento desde el panel web y aquí verás su venta en vivo.",
                                        color = MoradoEventos,
                                    )
                                }
                            }
                        } else {
                            val q = sinAcentosEquipo(texto.trim())
                            val buscados = if (q.isEmpty()) todos else todos.filter {
                                sinAcentosEquipo(it.titulo).contains(q) || sinAcentosEquipo(it.lugar).contains(q)
                            }
                            val (proximos, pasados) = separarPorFecha(buscados, ahora, { it.empieza }, { it.terminado })
                            val verProximos = when (vista) {
                                VistaEventos.TODOS, VistaEventos.PROXIMOS -> proximos
                                VistaEventos.ATRASADOS -> proximos.filter {
                                    it.riesgo == Riesgo.EN_RIESGO || it.riesgo == Riesgo.CRITICO
                                }
                                VistaEventos.PASADOS -> emptyList()
                            }
                            val verPasados = if (vista == VistaEventos.TODOS || vista == VistaEventos.PASADOS) pasados else emptyList()
                            if (verProximos.isEmpty() && verPasados.isEmpty()) {
                                item {
                                    Carta {
                                        EstadoVacio(
                                            icono = Icons.Outlined.SearchOff,
                                            titulo = "No hay eventos así",
                                            frase = if (q.isNotEmpty()) "Nada coincide con «${texto.trim()}». Prueba con otra palabra."
                                            else "Con este filtro no hay eventos. Prueba con «Todos».",
                                            color = MoradoEventos,
                                        )
                                    }
                                }
                            }
                            if (verProximos.isNotEmpty()) {
                                item(key = "t-proximos") { Encabezado("Próximos · ${verProximos.size}") }
                                items(verProximos, key = { it.id }) { ev ->
                                    TarjetaEvento(ev, ahora, mostrarLugar = true) { onAbrir(ev.id) }
                                }
                            }
                            if (verPasados.isNotEmpty()) {
                                item(key = "t-pasados") { Encabezado("Pasados · ${verPasados.size}") }
                                items(verPasados, key = { it.id }) { ev ->
                                    TarjetaEvento(ev, ahora, mostrarLugar = true) { onAbrir(ev.id) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Encabezado(texto: String) {
    Texto(
        texto,
        color = LocalPiel.current.tintaSuave,
        peso = FontWeight.SemiBold,
        tam = 14.sp,
        modifier = Modifier.padding(top = Esp.S),
    )
}

/** Hora y cuándo empieza, para otras pantallas que lo necesiten igual que la tarjeta. */
internal fun cuandoDeEvento(empieza: String?, ahora: Long): String =
    listOf(FormatoEquipo.fechaEvento(empieza), FormatoEquipo.cuandoEmpieza(empieza, ahora))
        .filter { it.isNotBlank() }.joinToString(" · ")
