package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AlertaOperativa
import mx.boletera.mobile.data.CanalDeVenta
import mx.boletera.mobile.data.DestinoAtencion
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Gravedad
import mx.boletera.mobile.data.HoyAdmin
import mx.boletera.mobile.data.ItemPorAtender
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.SentidoDelta
import mx.boletera.mobile.data.TableroHoy
import mx.boletera.mobile.data.acumulado
import mx.boletera.mobile.data.deltaDeHoy
import mx.boletera.mobile.data.eventosEnAlerta
import mx.boletera.mobile.data.itemsPorAtender
import mx.boletera.mobile.data.porcionesDeCanales
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/**
 * El oro de la tarjeta negra. Se lee del tema vivo cada vez (nunca se guarda en un `val` de arriba: se quedaba con el tema
 * del primer arranque). La tarjeta es oscura en Noche y en Marfil, así que va el oro de relleno, no el «gold-ink» de texto.
 */
private val OroHoy: Color
    @Composable get() = Marca.Dorado

/** Si una línea de comparación es buena noticia, mala o solo un dato. */
internal enum class Tono { SUBE, BAJA, NEUTRO }

internal data class LineaComparacion(val texto: String, val tono: Tono)

/**
 * Lo que dice la tarjeta negra debajo de la cifra, siempre contra otro día A ESTA MISMA HORA y rotulado así.
 * Sin porcentaje cuando no hay con qué comparar o cuando hoy va en $0 de madrugada.
 * (Hoy el tablero usa `deltaDeHoy`, que además dice pesos en vez de porcentaje con pocas órdenes; esta función sigue
 * siendo la regla para la semana pasada y la que cubren sus pruebas.)
 */
internal fun lineasDeComparacion(d: HoyAdmin): List<LineaComparacion> {
    val l = mutableListOf<LineaComparacion>()
    val ayer = d.ayer
    if (ayer != null) {
        val v = ayer.variacionVentas
        when {
            v != null -> {
                l += LineaComparacion("${FormatoEquipo.variacion(v)} vs. ayer a esta hora", if (v >= 0) Tono.SUBE else Tono.BAJA)
                l += LineaComparacion("Ayer a esta hora: ${FormatoEquipo.pesos(ayer.ventas)}", Tono.NEUTRO)
            }
            ayer.ventas > 0.0 ->
                l += LineaComparacion("Ayer a esta hora llevaba ${FormatoEquipo.pesos(ayer.ventas)}", Tono.NEUTRO)
            // Con hoy también en cero «ayer no había ventas» solo repite el cero: se calla.
            d.ventasHoy > 0.0 -> l += LineaComparacion("Ayer a esta hora no había ventas", Tono.NEUTRO)
        }
    }
    val semana = d.semanaPasada
    if (semana != null) {
        val v = semana.variacionVentas
        if (v != null) {
            l += LineaComparacion("${FormatoEquipo.variacion(v)} vs. ${semana.nombre} a esta hora", if (v >= 0) Tono.SUBE else Tono.BAJA)
        } else if (semana.ventas > 0.0) {
            l += LineaComparacion("${semana.nombre.replaceFirstChar { it.uppercase() }} a esta hora: ${FormatoEquipo.pesos(semana.ventas)}", Tono.NEUTRO)
        }
    }
    return l
}

/** ¿Todavía no se vende nada hoy? Entonces la tarjeta no repite ceros ni dibuja una curva vacía. */
internal fun sinVentasHoy(d: HoyAdmin): Boolean = d.ventasHoy <= 0.0 && d.ordenesHoy == 0 && !d.hayVentasEnLaGrafica

/** Lo que dice la alerta: sin «va en 67 %.» huérfano (los números se quedan pegados a su palabra). */
internal fun textoDeAlerta(real: Int, esperado: Int, otras: Int): String =
    "Lleva $real\u00A0% vendido y por la fecha debería ir en\u00A0$esperado\u00A0%." +
        if (otras > 0) " Y $otras\u00A0más van igual." else ""

/** A dónde mandan los números de Hoy: cada uno abre su lista ya filtrada. */
internal class SalidasDeHoy(
    val onAbrirEvento: (String) -> Unit,
    val onVerEventos: () -> Unit,
    val onVerAtrasados: () -> Unit,
    val onAbrirOrdenes: (FiltroOrdenes) -> Unit,
    val onBuscar: () -> Unit,
    /** Abre Órdenes › Reembolsos; null si el rol no ve esa sección (la fila no promete lo que no puede abrir). */
    val onAbrirReembolsos: (() -> Unit)? = null,
)

/**
 * Hoy: lo primero que ve el admin, en el orden en que se decide.
 *  1. Lo vendido hoy en grande, contra ayer a la misma hora (toca para ver esas órdenes).
 *  2. «Por atender»: lo que alguien tiene que mover, cada fila a su lista filtrada; sin pendientes dice «Todo al corriente».
 *  3. Cuatro cifras que también abren su lista.
 *  4. Los eventos que van atrasados (o los próximos, si ninguno lo está).
 * Se refresca solo cada 30 s.
 */
@Composable
internal fun HoyPantalla(
    tablero: Carga<TableroHoy>,
    alertas: List<AlertaOperativa>,
    ritmo: Carga<List<RitmoEvento>>,
    eventos: List<EventoLista>,
    scroll: ScrollState,
    nombre: String?,
    organizacion: String?,
    salidas: SalidasDeHoy,
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    PullTodo(
        refrescando = tablero.refrescando || ritmo.refrescando,
        alJalar = {
            scope.launch {
                coroutineScope {
                    launch { tablero.cargar(conIndicador = true) }
                    launch { ritmo.cargar(conIndicador = true) }
                }
            }
        },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .background(piel.fondo)
                .verticalScroll(scroll)
                .padding(horizontal = Esp.Margen)
                .padding(top = Esp.S, bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            BarraDeHoy(tablero, nombre, organizacion, salidas.onBuscar)

            val falloTablero = tablero.estado as? EstadoCarga.Fallo
            val falloRitmo = ritmo.estado as? EstadoCarga.Fallo
            if (falloTablero != null && falloRitmo != null) {
                // Si todo falló por lo mismo, un solo aviso y un solo «Reintentar».
                EstadoError(
                    error = falloTablero.error,
                    alReintentar = {
                        scope.launch {
                            coroutineScope {
                                launch { tablero.cargar(conIndicador = true) }
                                launch { ritmo.cargar(conIndicador = true) }
                            }
                        }
                    },
                )
            } else {
                val listaRitmo = (ritmo.estado as? EstadoCarga.Listo)?.dato.orEmpty()
                val atrasados = eventosEnAlerta(listaRitmo)
                CargaVista(
                    carga = tablero,
                    alReintentar = { scope.launch { tablero.cargar(conIndicador = true) } },
                    esqueleto = { EsqueletoHero() },
                ) { t ->
                    HeroDeHoy(t) { salidas.onAbrirOrdenes(FiltroOrdenes(estado = "COMPLETED", desdeMs = FormatoEquipo.inicioDelDiaMxMs(System.currentTimeMillis()))) }
                    PorAtenderHoy(
                        items = itemsPorAtender(t.pendientes, alertas, atrasados),
                        atrasados = atrasados,
                        eventos = eventos,
                        salidas = salidas,
                    )
                    MosaicoDeCifras(t, salidas.onAbrirOrdenes)
                    PorCanalHoy(t.canales, salidas.onAbrirOrdenes)
                }

                CargaVista(
                    carga = ritmo,
                    alReintentar = { scope.launch { ritmo.cargar(conIndicador = true) } },
                    esqueleto = { EsqueletoProximos() },
                ) { lista ->
                    val ahora = System.currentTimeMillis()
                    val vistos = eventosDeRitmo(lista.filter { !it.terminado }, eventos)
                    val enRiesgo = eventosEnAlerta(lista)
                    SeccionDeEventos(
                        vistos = vistos,
                        enRiesgo = vistos.filter { v -> enRiesgo.any { it.id == v.id } },
                        ahora = ahora,
                        onAbrir = salidas.onAbrirEvento,
                        onVerTodos = if (enRiesgo.isNotEmpty()) salidas.onVerAtrasados else salidas.onVerEventos,
                        totalEnRiesgo = enRiesgo.size,
                    )
                }
            }
        }
    }
}

/**
 * La barra compacta de arriba: la organización y la fecha, la buscadora y cuándo se actualizó. Se va con el
 * desplazamiento: Hoy no gasta una pantalla en saludar.
 */
@Composable
private fun BarraDeHoy(tablero: Carga<TableroHoy>, nombre: String?, organizacion: String?, onBuscar: () -> Unit) {
    val piel = LocalPiel.current
    val primerNombre = nombre?.trim()?.substringBefore(' ')?.takeIf { it.isNotBlank() }
    val fecha = FormatoEquipo.fechaLargaMx(System.currentTimeMillis()).replaceFirstChar { it.uppercase() }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Cifra(
                organizacion ?: if (primerNombre != null) "Hola, $primerNombre" else "Hoy",
                BtLetra.Headline.estilo.fontSize,
                piel.tinta,
                maxLineas = 2,
                peso = FontWeight.SemiBold,
            )
            Texto(
                listOfNotNull(if (organizacion != null && primerNombre != null) "Hola, $primerNombre" else null, fecha).joinToString(" · "),
                color = piel.tintaSuave,
                tam = 14.sp,
                maxLineas = 2,
            )
        }
        BotonDeIcono(Icons.Outlined.Search, "Buscar una orden, boleto o persona", onBuscar)
    }
    val e = tablero.estado
    if (e is EstadoCarga.Listo) {
        val sinSenal = e.aviso != null
        val color = if (sinSenal) piel.aviso else piel.exito
        Row(
            Modifier.background(color.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = Esp.S + 4.dp, vertical = Esp.Mini),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            androidx.compose.foundation.layout.Box(Modifier.size(8.dp).background(color, CircleShape))
            Spacer(Modifier.width(Esp.S - 2.dp))
            Texto(
                if (sinSenal) "Sin señal · ${FormatoEquipo.horaLocal(e.actualizadoMs)}"
                else "Actualizado ${FormatoEquipo.horaLocal(e.actualizadoMs)}",
                tam = 12.sp,
                color = colorDeTextoSobreTinte(color, piel.oscura),
                peso = FontWeight.SemiBold,
                tabular = true,
            )
        }
    }
}

/**
 * La tarjeta negra: lo vendido hoy sin centavos en 56 sp, boletos y órdenes en la etiqueta, el cambio contra ayer a esta
 * misma hora (en pesos con pocas órdenes, en porcentaje con diez o más) y la curva acumulada de hoy contra la de ayer.
 */
@Composable
private fun HeroDeHoy(t: TableroHoy, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val apagado = piel.sobreDestacado.copy(alpha = 0.72f)
    val etiqueta = if (t.sinVentas) "Vendido hoy"
    else "Vendido hoy · ${FormatoEquipo.boletos(t.boletosHoy)} · ${cuantos(t.ordenesHoy, "orden", "órdenes")}"
    val delta = remember(t) { deltaDeHoy(t) }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(forma)
            .background(piel.destacado, forma)
            .clickable(role = Role.Button, onClickLabel = "Ver las órdenes de hoy", onClick = onClick)
            .padding(Esp.L),
    ) {
        Texto(etiqueta, color = OroHoy, tam = 14.sp, peso = FontWeight.SemiBold, tabular = true, maxLineas = 2)
        TextoQueSeEncoge(FormatoEquipo.pesos(t.ventasHoy, 0), BtLetra.MoneyXL.estilo, Color.White, Modifier.padding(top = Esp.Mini))
        if (t.sinVentas) {
            // Una frase en lugar de «0 boletos · 0 órdenes» y una curva vacía.
            Texto(
                "Todavía no hay ventas hoy. En cuanto entre la primera orden la verás aquí.",
                color = piel.sobreDestacado,
                modifier = Modifier.padding(top = Esp.Mini),
            )
            t.ayerALaHora?.takeIf { it > 0.0 }?.let {
                Texto("Ayer a esta hora llevaba ${FormatoEquipo.pesos(it, 0)}.", tam = 14.sp, color = apagado, tabular = true, modifier = Modifier.padding(top = Esp.Mini))
            }
        } else {
            if (delta != null) {
                val color = when (delta.sentido) {
                    SentidoDelta.SUBE -> Marca.Exito
                    SentidoDelta.BAJA -> Marca.Peligro
                    SentidoDelta.IGUAL -> apagado
                }
                Row(Modifier.padding(top = Esp.S), verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        when (delta.sentido) {
                            SentidoDelta.SUBE -> Ph.ArrowUpRight
                            SentidoDelta.BAJA -> Ph.ArrowDownRight
                            SentidoDelta.IGUAL -> Ph.Minus
                        },
                        contentDescription = null,
                        tint = color,
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(Modifier.width(Esp.Mini))
                    Texto("${delta.valor} ${delta.contexto}", color = color, tam = 14.sp, peso = FontWeight.SemiBold, tabular = true, maxLineas = 2)
                }
            }
            Spacer(Modifier.height(Esp.M))
            CurvaDeHoy(t, Modifier.fillMaxWidth().height(96.dp))
            Spacer(Modifier.height(Esp.S))
            // El eje es fijo: 24 horas, de la medianoche a las 11 de la noche.
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                listOf("12 a. m.", "6 a. m.", "12 p. m.", "6 p. m.", "11 p. m.").forEach {
                    Texto(it, color = apagado, tam = 12.sp, maxLineas = 1)
                }
            }
            if (t.ayerPorHora != null) {
                Row(Modifier.padding(top = Esp.S), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(width = 16.dp, height = 3.dp).background(OroHoy, RoundedCornerShape(50)))
                    Spacer(Modifier.width(Esp.Mini + 2.dp))
                    Texto("Hoy", color = apagado, tam = 12.sp)
                    Spacer(Modifier.width(Esp.M))
                    Box(Modifier.size(width = 16.dp, height = 2.dp).background(apagado, RoundedCornerShape(50)))
                    Spacer(Modifier.width(Esp.Mini + 2.dp))
                    Texto("Ayer", color = apagado, tam = 12.sp)
                }
            }
        }
    }
}

/**
 * Lo vendido hora por hora, acumulado: una línea que solo sube. Hoy en dorado hasta la hora de ahora (con su punto),
 * ayer punteado todo el día para ver el paso que hay que alcanzar. El dibujo no dice nada a un lector de pantalla:
 * lleva su descripción con las dos cifras.
 */
@Composable
private fun CurvaDeHoy(t: TableroHoy, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    val oro = OroHoy
    val tenue = piel.sobreDestacado.copy(alpha = 0.55f)
    val base = piel.sobreDestacado.copy(alpha = 0.20f)
    val hoy = remember(t) { acumulado(t.hoyPorHora.take(t.horaActual + 1)) }
    val ayer = remember(t) { t.ayerPorHora?.let { acumulado(it) } }
    val maximo = maxOf(hoy.lastOrNull() ?: 0.0, ayer?.lastOrNull() ?: 0.0, 1.0)
    val descripcion = "Ventas acumuladas de hoy: ${FormatoEquipo.pesos(hoy.lastOrNull() ?: 0.0, 0)}" +
        (t.ayerALaHora?.let { ". Ayer a esta hora: ${FormatoEquipo.pesos(it, 0)}" } ?: "")
    Canvas(modifier.clearAndSetSemantics { contentDescription = descripcion }) {
        val margen = 6.dp.toPx()
        val ancho = size.width - 2 * margen
        val alto = size.height - 2 * margen
        fun x(i: Int) = margen + ancho * i / 23f
        fun y(v: Double) = margen + alto - (alto * (v / maximo)).toFloat()
        drawLine(base, Offset(margen, y(0.0)), Offset(margen + ancho, y(0.0)), strokeWidth = 1.dp.toPx())
        fun trazo(valores: List<Double>): Path = Path().apply {
            valores.forEachIndexed { i, v -> if (i == 0) moveTo(x(i), y(v)) else lineTo(x(i), y(v)) }
        }
        ayer?.let {
            drawPath(
                trazo(it), tenue,
                style = Stroke(
                    width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round,
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 6.dp.toPx())),
                ),
            )
        }
        if (hoy.size > 1) {
            drawPath(trazo(hoy), oro, style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
        val ahora = Offset(x(hoy.lastIndex.coerceAtLeast(0)), y(hoy.lastOrNull() ?: 0.0))
        drawCircle(oro.copy(alpha = 0.28f), radius = 9.dp.toPx(), center = ahora)
        drawCircle(oro, radius = 5.dp.toPx(), center = ahora)
    }
}

// ───────────────────────── Por atender ─────────────────────────

/**
 * Lo que alguien del equipo tiene que mover. Cada fila abre la lista ya filtrada; una que no se resuelve desde el teléfono
 * (una disputa) lo dice y no promete un toque. Sin pendientes: «Todo al corriente», y no una alerta de relleno.
 */
@Composable
private fun PorAtenderHoy(
    items: List<ItemPorAtender>,
    atrasados: List<RitmoEvento>,
    eventos: List<EventoLista>,
    salidas: SalidasDeHoy,
) {
    val piel = LocalPiel.current
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Cifra("Por atender", BtLetra.Headline.estilo.fontSize, piel.tinta, peso = FontWeight.SemiBold)
        if (items.isEmpty()) {
            GrupoBT(
                filas = listOf(
                    DatosFila(
                        "Todo al corriente",
                        icono = Ph.CheckCircle,
                        subtitulo = "No hay reembolsos, pagos ni eventos que atender.",
                        chevron = false,
                        colorIcono = piel.exito,
                    ),
                ),
            )
        } else {
            GrupoBT(
                filas = items.map { item ->
                    val peor = atrasados.firstOrNull()
                    val detalle = if (item.clave == "atrasados" && peor != null) {
                        val real = eventos.firstOrNull { it.id == peor.id }?.porcentaje ?: FormatoEquipo.porcentaje(peor.ritmoReal * 100.0)
                        peor.titulo + ": " + textoDeAlerta(real, FormatoEquipo.porcentaje(peor.ritmoEsperado * 100.0), 0)
                    } else item.detalle
                    val sale: (() -> Unit)? = when (val d = item.destino) {
                        is DestinoAtencion.Ordenes -> ({ salidas.onAbrirOrdenes(FiltroOrdenes(estado = d.estado)) })
                        DestinoAtencion.Reembolsos -> salidas.onAbrirReembolsos
                        DestinoAtencion.EventosAtrasados -> salidas.onVerAtrasados
                        DestinoAtencion.Eventos -> salidas.onVerEventos
                        is DestinoAtencion.Evento -> ({ salidas.onAbrirEvento(d.id) })
                        DestinoAtencion.Ninguno -> null
                    }
                    DatosFila(
                        titulo = item.titulo,
                        icono = iconoDeAtencion(item.clave),
                        subtitulo = detalle,
                        chevron = sale != null,
                        colorIcono = if (item.gravedad == Gravedad.CRITICA) piel.peligro else piel.aviso,
                        onClick = sale,
                    )
                },
            )
        }
    }
}

@Composable
private fun iconoDeAtencion(clave: String) = when (clave) {
    "sin-emitir" -> Ph.WarningCircle
    "disputas" -> Ph.WarningOctagon
    "reembolsos" -> Ph.ArrowCounterClockwise
    "trabados" -> Ph.Hourglass
    "atrasados" -> Ph.ChartLineUp
    else -> Ph.Ticket
}

// ───────────────────────── Cifras ─────────────────────────

/** Cuatro cifras de a dos, cada una a su lista: boletos, órdenes, ticket promedio y lo de ayer completo. */
@Composable
private fun MosaicoDeCifras(t: TableroHoy, abrir: (FiltroOrdenes) -> Unit) {
    if (t.sinVentas && t.ayerTodoElDia == null && t.neto == null) return
    val ahora = System.currentTimeMillis()
    val hoy0 = FormatoEquipo.inicioDelDiaMxMs(ahora)
    val ayer0 = FormatoEquipo.inicioDelDiaMxMs(ahora, 1)
    val cobradasHoy = FiltroOrdenes(estado = "COMPLETED", desdeMs = hoy0)
    val cifras = buildList {
        add(CifraDelMosaico("Boletos", FormatoEquipo.entero(t.boletosHoy), cobradasHoy))
        add(CifraDelMosaico("Órdenes", FormatoEquipo.entero(t.ordenesHoy), FiltroOrdenes(desdeMs = hoy0)))
        add(CifraDelMosaico("Ticket promedio", if (t.ordenesHoy > 0) FormatoEquipo.pesos(t.ticketPromedio, 0) else "–", cobradasHoy))
        // Neto = ventas − comisión − reembolsos de hoy. Con un servidor que aún no lo calcula, lo de ayer completo.
        if (t.neto != null) {
            add(CifraDelMosaico("Neto", FormatoEquipo.pesos(t.neto, 0), cobradasHoy, "Sin comisión ni reembolsos"))
        } else {
            t.ayerTodoElDia?.let {
                add(CifraDelMosaico("Ayer, todo el día", FormatoEquipo.pesos(it, 0), FiltroOrdenes(estado = "COMPLETED", desdeMs = ayer0, hastaMs = hoy0 - 1)))
            }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        cifras.chunked(2).forEach { par ->
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                par.forEach { c ->
                    CifraDeHoy(c.etiqueta, c.valor, { abrir(c.filtro) }, Modifier.weight(1f).fillMaxHeight(), c.nota)
                }
                if (par.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

private data class CifraDelMosaico(val etiqueta: String, val valor: String, val filtro: FiltroOrdenes, val nota: String? = null)

@Composable
private fun CifraDeHoy(etiqueta: String, valor: String, onClick: () -> Unit, modifier: Modifier = Modifier, nota: String? = null) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Column(
        modifier
            .clip(forma)
            .background(piel.superficie, forma)
            .border(1.dp, piel.borde, forma)
            .clickable(role = Role.Button, onClickLabel = "Ver las órdenes: $etiqueta", onClick = onClick)
            .heightIn(min = 88.dp)
            .padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.Mini),
    ) {
        Texto(etiqueta, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
        TextoQueSeEncoge(valor, BtLetra.Figure.estilo, piel.tinta)
        if (nota != null) Texto(nota, tam = 14.sp, color = piel.tintaSuave, maxLineas = 3)
    }
}

// ───────────────────────── Por canal ─────────────────────────

/** El canal de la orden que corresponde a cada grupo de la app; «otros» junta varios y no abre una lista sola. */
private fun canalDeOrden(clave: String): String? = when (clave) {
    "web" -> "WEB"
    "app" -> "MOBILE"
    "taquilla" -> "TAQUILLA"
    else -> null
}

/**
 * Cómo se reparte lo vendido hoy: una barra apilada y, debajo, una fila por canal con su importe y su porcentaje. El
 * color nunca va solo: el orden (el que más deja, primero) y los números dicen lo mismo. Con un solo canal no hay nada
 * que repartir y no se pinta.
 */
@Composable
private fun PorCanalHoy(canales: List<CanalDeVenta>, abrir: (FiltroOrdenes) -> Unit) {
    if (canales.size < 2) return
    val piel = LocalPiel.current
    val porciones = porcionesDeCanales(canales)
    if (porciones.isEmpty()) return
    val hoy0 = FormatoEquipo.inicioDelDiaMxMs(System.currentTimeMillis())
    val tonos = listOf(1f, 0.7f, 0.45f, 0.25f).map { piel.acento.copy(alpha = it) }
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val resumen = canales.indices.joinToString(", ") { i ->
        "${canales[i].etiqueta} ${FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(porciones[i] * 100.0))}"
    }
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Cifra("Por canal", BtLetra.Headline.estilo.fontSize, piel.tinta, peso = FontWeight.SemiBold)
        Column(
            Modifier.fillMaxWidth().clip(forma).background(piel.superficie, forma).border(1.dp, piel.borde, forma).padding(Esp.M),
            verticalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .height(12.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .clearAndSetSemantics { contentDescription = "Ventas de hoy por canal: $resumen" },
                horizontalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                porciones.forEachIndexed { i, p ->
                    Box(Modifier.weight(p.coerceAtLeast(0.03f)).fillMaxHeight().background(tonos[i.coerceAtMost(tonos.lastIndex)]))
                }
            }
            canales.forEachIndexed { i, c ->
                val canal = canalDeOrden(c.clave)
                val pct = FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(porciones[i] * 100.0))
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = Alto.Fila)
                        .then(
                            if (canal != null) Modifier.clickable(
                                role = Role.Button,
                                onClickLabel = "Ver las órdenes de ${c.etiqueta}",
                                onClick = { abrir(FiltroOrdenes(estado = "COMPLETED", desdeMs = hoy0, canal = canal)) },
                            ) else Modifier,
                        ),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    androidx.compose.foundation.layout.Box(Modifier.size(12.dp).background(tonos[i.coerceAtMost(tonos.lastIndex)], CircleShape))
                    Spacer(Modifier.width(Esp.S + 4.dp))
                    Column(Modifier.weight(1f)) {
                        Texto(c.etiqueta, color = piel.tinta, maxLineas = 2)
                        Texto("${FormatoEquipo.boletos(c.boletos)} · $pct", tam = 14.sp, color = piel.tintaSuave, tabular = true, maxLineas = 2)
                    }
                    Spacer(Modifier.width(Esp.S))
                    Cifra(FormatoEquipo.pesos(c.importe, 0), 16.sp, piel.tinta, peso = FontWeight.SemiBold, maxLineas = 1)
                }
            }
        }
    }
}

// ───────────────────────── Eventos ─────────────────────────

/** Los eventos que van atrasados (hasta 3) o, si ninguno lo está, los próximos; con un enlace a la lista completa. */
@Composable
private fun SeccionDeEventos(
    vistos: List<EventoVista>,
    enRiesgo: List<EventoVista>,
    ahora: Long,
    onAbrir: (String) -> Unit,
    onVerTodos: () -> Unit,
    totalEnRiesgo: Int,
) {
    val piel = LocalPiel.current
    val mostrar = if (enRiesgo.isNotEmpty()) enRiesgo else vistos
    val titulo = if (enRiesgo.isNotEmpty()) "Eventos en riesgo" else "Próximos eventos"
    val total = if (enRiesgo.isNotEmpty()) totalEnRiesgo else vistos.size
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Cifra(titulo, BtLetra.Headline.estilo.fontSize, piel.tinta, peso = FontWeight.SemiBold)
        if (mostrar.isEmpty()) {
            Carta {
                EstadoVacio(
                    icono = Icons.Outlined.Event,
                    titulo = "Sin eventos próximos",
                    frase = "Cuando publiques uno, aquí verás cómo va su venta.",
                    color = MoradoEventos,
                )
            }
        } else {
            mostrar.take(3).forEach { e ->
                TarjetaEvento(e, ahora, mostrarLugar = false, sinEtiqueta = false) { onAbrir(e.id) }
            }
            if (total > 3) {
                Texto(
                    "Ver los $total",
                    color = piel.tinta,
                    peso = FontWeight.SemiBold,
                    modifier = Modifier
                        .clickable(role = Role.Button, onClick = onVerTodos)
                        .heightIn(min = Alto.Toque)
                        .wrapContentHeight(Alignment.CenterVertically)
                        .padding(horizontal = Esp.Mini),
                )
            }
        }
    }
}

@Composable
private fun EsqueletoHero() {
    Esqueleto(Modifier.fillMaxWidth().height(256.dp), RoundedCornerShape(Radio.Tarjeta), oscuro = true)
}

@Composable
private fun EsqueletoProximos() {
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Esqueleto(Modifier.width(184.dp).height(24.dp))
        repeat(3) { Esqueleto(Modifier.fillMaxWidth().height(128.dp), RoundedCornerShape(Radio.Tarjeta)) }
    }
}
