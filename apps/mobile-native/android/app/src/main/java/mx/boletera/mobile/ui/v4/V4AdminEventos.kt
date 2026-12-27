package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.agruparProximos
import mx.boletera.mobile.ui.admin.cuantos
import mx.boletera.mobile.ui.admin.eventosDeLista

/*
 * Eventos, diseño v4 (maqueta 30-eventos): título con «Calendario» y «+ Crear»; buscador en pastilla; Todos · Próximos · Atrasados ·
 * Pasados; y una tarjeta por evento con su cartel, su estado y el anillo de avance contra lo que pide la fecha. La búsqueda, el
 * orden y los grupos son los de siempre (`v4FiltrarEventos`, `agruparProximos`).
 */
@Composable
internal fun EventosV4(
    eventos: Carga<List<EventoLista>>,
    ritmo: List<RitmoEvento>,
    lista: LazyListState,
    onAbrir: (String) -> Unit,
    elegido: String?,
    soloAtrasados: Boolean,
    alMostrarAtrasados: () -> Unit,
    onCrear: (() -> Unit)?,
    onCalendario: (() -> Unit)?,
) {
    V4Tema(columna = false) {
        val scope = rememberCoroutineScope()
        var texto by rememberSaveable { mutableStateOf("") }
        var vistaIdx by rememberSaveable { mutableIntStateOf(0) }
        LaunchedEffect(soloAtrasados) {
            if (soloAtrasados) {
                vistaIdx = V4VistaDeEventos.ATRASADOS.ordinal
                alMostrarAtrasados()
            }
        }
        val vista = V4VistaDeEventos.entries[vistaIdx]
        val margen = Modifier.padding(horizontal = V4Dim.Pad)
        // Con cientos de eventos, juntarlos con sus ventas y ordenarlos en cada pintada se notaba al desplazar.
        val leidos = (eventos.estado as? EstadoCarga.Listo)?.dato
        val todos = remember(leidos, ritmo) { eventosDeLista(leidos.orEmpty(), ritmo) }
        val ahora = System.currentTimeMillis()
        val filtrados = remember(todos, texto, vista, ahora / 60_000) { v4FiltrarEventos(todos, texto, vista, ahora) }

        PullTodo(
            refrescando = eventos.refrescando,
            alJalar = { scope.launch { eventos.cargar(conIndicador = true) } },
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                state = lista,
                modifier = Modifier.fillMaxSize().v4OrillasDeLista(lista),
                contentPadding = PaddingValues(top = 8.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item(key = "cabecera") {
                    V4AdminCabecera("Eventos", margen) {
                        if (onCalendario != null) V4BotonIcono(V4AdminGl.Calendario, "Ver el calendario", onCalendario, tam = 48.dp)
                        if (onCrear != null) V4BotonCrear("Crear", onCrear)
                    }
                }
                when (val e = eventos.estado) {
                    EstadoCarga.Cargando -> items(4) {
                        V4Esqueleto(margen.fillMaxWidth().height(142.dp), V4Dim.RLg)
                    }
                    is EstadoCarga.Fallo -> item(key = "error") {
                        V4ErrorAdmin(e.error, { scope.launch { eventos.cargar(conIndicador = true) } }, margen)
                    }
                    is EstadoCarga.Listo -> {
                        if (e.aviso != null) {
                            item(key = "aviso") { V4AvisoDeActualizacion(e.aviso, e.actualizadoMs, margen) }
                        }
                        if (e.dato.isEmpty()) {
                            item(key = "vacio") {
                                V4Tarjeta(margen) {
                                    V4Estado(
                                        glifo = V4AdminGl.EventosLinea,
                                        titulo = "Aún no hay eventos",
                                        detalle = if (onCrear != null) "Crea el primero y aquí verás su venta en vivo." else "Cuando se cree el primero, aquí verás su venta en vivo.",
                                        boton = if (onCrear != null) "Crear evento" else null,
                                        onBoton = onCrear,
                                    )
                                }
                            }
                        } else {
                            item(key = "buscar") {
                                V4CampoBusqueda(texto, { texto = it }, "Buscar evento o sede", margen)
                            }
                            item(key = "filtros") {
                                V4FilaDeFiltros {
                                    items(V4VistaDeEventos.entries.toList(), key = { it.name }) { v ->
                                        V4ChipFiltro(v.etiqueta, activo = v == vista, onClick = { vistaIdx = v.ordinal })
                                    }
                                }
                            }
                            if (filtrados.vacia) {
                                item(key = "sin-resultados") {
                                    V4Tarjeta(margen) {
                                        V4Estado(
                                            glifo = V4Gl.Lupa,
                                            titulo = "No hay eventos así",
                                            detalle = if (texto.isNotBlank()) "Nada coincide con «${texto.trim()}». Prueba con otra palabra."
                                            else "Con este filtro no hay eventos. Prueba con «Todos».",
                                        )
                                    }
                                }
                            }
                            // Con muchos eventos, un encabezado por «próximos 7 días» y por mes: 32 tarjetas seguidas no se leen.
                            agruparProximos(filtrados.proximos, ahora).forEach { g ->
                                item(key = "t-${g.titulo}") {
                                    V4SeccionConCuenta(g.titulo, cuantos(g.eventos.size, "evento", "eventos"), margen.padding(top = 16.dp))
                                }
                                items(g.eventos, key = { it.id }) { ev ->
                                    V4TarjetaEventoAdmin(ev, ahora, onClick = { onAbrir(ev.id) }, modifier = margen, resaltada = ev.id == elegido)
                                }
                            }
                            if (filtrados.borradores.isNotEmpty()) {
                                item(key = "t-borradores") {
                                    V4SeccionConCuenta("Borradores", cuantos(filtrados.borradores.size, "evento", "eventos"), margen.padding(top = 16.dp))
                                }
                                items(filtrados.borradores, key = { it.id }) { ev ->
                                    V4TarjetaEventoAdmin(ev, ahora, onClick = { onAbrir(ev.id) }, modifier = margen, resaltada = ev.id == elegido)
                                }
                            }
                            if (filtrados.pasados.isNotEmpty()) {
                                item(key = "t-pasados") {
                                    V4SeccionConCuenta("Pasados", cuantos(filtrados.pasados.size, "evento", "eventos"), margen.padding(top = 16.dp))
                                }
                                val aLaVista = v4PasadosALaVista(filtrados.pasados, vista, texto)
                                items(aLaVista, key = { it.id }) { ev ->
                                    V4TarjetaEventoAdmin(ev, ahora, onClick = { onAbrir(ev.id) }, modifier = margen, resaltada = ev.id == elegido)
                                }
                                if (aLaVista.size < filtrados.pasados.size) {
                                    item(key = "ver-pasados") {
                                        V4Boton(
                                            "Ver los ${FormatoEquipo.entero(filtrados.pasados.size)} pasados",
                                            onClick = { vistaIdx = V4VistaDeEventos.PASADOS.ordinal },
                                            modifier = margen,
                                            estilo = V4EstiloBoton.Secundario,
                                            alto = 48.dp,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
