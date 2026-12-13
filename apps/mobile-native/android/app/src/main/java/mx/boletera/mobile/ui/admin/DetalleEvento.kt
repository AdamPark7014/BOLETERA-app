package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.InternoEvento
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.ZonaResumen
import mx.boletera.mobile.data.etiquetaEstadoEvento
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio

private enum class Seccion(val etiqueta: String) { RESUMEN("Resumen"), ZONAS("Zonas"), DIAS("Días"), DINERO("Dinero") }

/**
 * Detalle de un evento. Una sola fuente por cifra: los boletos vendidos y el aforo salen de `totales`
 * (los mismos que en Hoy y Eventos); lo cobrado por órdenes va aparte con su explicación. Abre con un
 * resumen, chips para saltar (Resumen, Zonas, Días, Dinero), las zonas más y menos vendidas, y las zonas
 * agrupadas y plegables para no pasar 25 zonas del mismo color.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun EventoDetalle(
    resumen: Carga<ResumenEvento>,
    base: EventoLista?,
    ritmo: RitmoEvento?,
    volverA: String,
    puedeVerDinero: Boolean,
    onVolver: () -> Unit,
    onVerOrdenes: (ResumenEvento) -> Unit,
    onVerOrdenesDeZona: (ResumenEvento, ZonaResumen) -> Unit,
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    val lista = rememberLazyListState()
    // Alto real de la fila de saltos (se mide: depende del tamaño de letra); mientras no se mide, el cálculo base.
    val alturaBase = with(LocalDensity.current) { (Alto.Toque + Esp.S * 2).roundToPx() }
    var alturaChips by remember { mutableIntStateOf(alturaBase) }
    val ahora = System.currentTimeMillis()
    val dato = (resumen.estado as? EstadoCarga.Listo)?.dato
    val titulo = dato?.titulo ?: base?.titulo ?: ritmo?.titulo ?: "Evento"
    val empieza = dato?.empieza ?: base?.empieza ?: ritmo?.empieza
    val lugar = dato?.lugar ?: base?.lugar.orEmpty()
    val cuando = listOf(FormatoEquipo.fechaEvento(empieza), FormatoEquipo.cuandoEmpieza(empieza, ahora))
        .filter { it.isNotBlank() }.joinToString(" · ")
    val secciones = Seccion.entries.filter { it != Seccion.DINERO || (puedeVerDinero && dato?.interno != null) }

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        // Volver: toda la fila se toca y dice a dónde lleva.
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = Alto.Toque)
                .clickable(role = Role.Button, onClickLabel = "Volver a $volverA", onClick = onVolver)
                .padding(horizontal = Esp.Margen),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = null, tint = piel.tinta, modifier = Modifier.size(24.dp))
            Spacer(Modifier.width(Esp.S))
            Texto(volverA, peso = FontWeight.SemiBold)
        }

        LazyColumn(
            state = lista,
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            item(key = "cabecera") {
                Column(Modifier.padding(horizontal = Esp.Margen), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                    Cifra(titulo, 28.sp, piel.tinta, maxLineas = 2, peso = FontWeight.SemiBold)
                    if (cuando.isNotBlank()) Texto(cuando, tam = 14.sp, color = piel.tintaSuave)
                    if (lugar.isNotBlank()) Texto(lugar, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
                }
            }
            stickyHeader(key = "saltos") {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(piel.fondo)
                        .onSizeChanged { if (it.height > 0) alturaChips = it.height }
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = Esp.Margen, vertical = Esp.S),
                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    secciones.forEachIndexed { i, s ->
                        ChipFiltro(s.etiqueta, activo = false, onClick = {
                            // La cabecera es el elemento 0 y los saltos el 1: las secciones empiezan en el 2.
                            // Primero se lleva la sección arriba y luego se baja lo que tape la fila de saltos
                            // (un `scrollOffset` negativo no deja el título bien puesto).
                            scope.launch {
                                lista.animateScrollToItem(index = 2 + i)
                                // La lista actualiza sus medidas un poco después de llegar: se mide, se baja lo que
                                // tape la fila de saltos y se vuelve a medir (hasta 3 veces), así el título queda a la vista.
                                repeat(3) {
                                    delay(90)
                                    val y = lista.layoutInfo.visibleItemsInfo.firstOrNull { it.index == 2 + i }?.offset
                                    if (y != null && y < alturaChips - 1) lista.scrollBy((y - alturaChips).toFloat())
                                }
                            }
                        })
                    }
                }
            }
            when (val e = resumen.estado) {
                EstadoCarga.Cargando -> {
                    item { Esqueleto(Modifier.padding(horizontal = Esp.Margen).fillMaxWidth().height(192.dp), RoundedCornerShape(Radio.Tarjeta), oscuro = true) }
                    item { Esqueleto(Modifier.padding(horizontal = Esp.Margen).fillMaxWidth().height(256.dp), RoundedCornerShape(Radio.Tarjeta)) }
                }
                is EstadoCarga.Fallo -> item {
                    EstadoError(e.error, alReintentar = { scope.launch { resumen.cargar(conIndicador = true) } })
                }
                is EstadoCarga.Listo -> {
                    val r = e.dato
                    item(key = "resumen") {
                        Column(Modifier.padding(horizontal = Esp.Margen), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                            e.aviso?.let { AvisoDeActualizacion(it, e.actualizadoMs) }
                            TarjetaResumen(r, ritmo, onVerOrdenes = { onVerOrdenes(r) })
                        }
                    }
                    item(key = "zonas") {
                        Column(Modifier.padding(horizontal = Esp.Margen)) {
                            SeccionZonas(r, onZona = { z -> onVerOrdenesDeZona(r, z) })
                        }
                    }
                    item(key = "dias") {
                        Column(Modifier.padding(horizontal = Esp.Margen)) { SeccionDias(r) }
                    }
                    if (secciones.contains(Seccion.DINERO)) {
                        r.interno?.let { interno ->
                            item(key = "dinero") {
                                Column(Modifier.padding(horizontal = Esp.Margen)) { SeccionDinero(interno) }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** La tarjeta negra del evento: boletos vendidos del aforo, avance contra lo esperado y lo cobrado explicado. */
@Composable
private fun TarjetaResumen(r: ResumenEvento, ritmo: RitmoEvento?, onVerOrdenes: () -> Unit) {
    val piel = LocalPiel.current
    val t = r.totales
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val color = ritmo?.let { colorDeRiesgo(it.riesgo) } ?: MoradoEventos
    val esperado = ritmo?.ritmoEsperado?.toFloat()
    val apagado = piel.sobreDestacado.copy(alpha = 0.72f)
    val avance = if (t.capacidad <= 0) 0f else (t.vendidos.toFloat() / t.capacidad).coerceIn(0f, 1f)
    Column(Modifier.fillMaxWidth().background(piel.destacado, forma).padding(Esp.L)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Texto("Boletos vendidos", tam = 14.sp, color = Marca_Dorado, peso = FontWeight.SemiBold)
            if (ritmo != null && !ritmo.terminado) EtiquetaDeRiesgo(ritmo.riesgo, sobreOscuro = true)
            else Etiquetita(etiquetaEstadoEvento(r.estado), colorDeEstado(r.estado), sobreOscuro = true)
        }
        Row(Modifier.padding(top = Esp.Mini), verticalAlignment = Alignment.Bottom) {
            Cifra(FormatoEquipo.entero(t.vendidos), 48.sp, androidx.compose.ui.graphics.Color.White)
            Spacer(Modifier.width(Esp.S))
            Texto(
                "de ${FormatoEquipo.entero(t.capacidad)} del aforo",
                color = piel.sobreDestacado,
                modifier = Modifier.padding(bottom = Esp.S),
                tabular = true,
            )
        }
        Spacer(Modifier.height(Esp.S))
        BarraRitmo(avance, if (ritmo?.terminado == true) null else esperado, color)
        Spacer(Modifier.height(Esp.Mini))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Texto("${FormatoEquipo.pctTexto(t.porcentajeVendido)} vendido", tam = 14.sp, color = piel.sobreDestacado, tabular = true)
            if (ritmo != null && !ritmo.terminado) {
                Texto("Esperado ${FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(ritmo.ritmoEsperado * 100.0))}", tam = 14.sp, color = apagado, tabular = true)
            }
        }
        if (ritmo != null && ritmo.enAlerta && ritmo.puntosDeAtraso > 0) {
            Texto(
                "Va ${ritmo.puntosDeAtraso} puntos abajo del ritmo esperado por la fecha.",
                tam = 14.sp,
                color = androidx.compose.ui.graphics.Color.White,
                modifier = Modifier.padding(top = Esp.S),
            )
        } else if (ritmo != null && ritmo.riesgo == Riesgo.AL_CORRIENTE && !ritmo.terminado) {
            Texto("Va al ritmo que pide la fecha.", tam = 14.sp, color = apagado, modifier = Modifier.padding(top = Esp.S))
        }
        Spacer(Modifier.height(Esp.M))
        Box(Modifier.fillMaxWidth().height(1.dp).background(piel.sobreDestacado.copy(alpha = 0.18f)))
        Spacer(Modifier.height(Esp.S))
        DatoOscuro("Disponibles", FormatoEquipo.entero(t.disponibles))
        if (t.retenidos > 0) DatoOscuro("Apartados (en compra)", FormatoEquipo.entero(t.retenidos))
        DatoOscuro("Ya entraron", FormatoEquipo.entero(t.adentro))
        DatoOscuro("Cobrado por órdenes", if (t.ordenes == 0) "Sin órdenes" else FormatoEquipo.pesos(t.ingresoBoletos))
        val nota = notaDeDinero(r)
        if (nota != null) Texto(nota, tam = 14.sp, color = apagado, modifier = Modifier.padding(top = Esp.Mini))
        if (t.ordenes > 0) {
            Spacer(Modifier.height(Esp.S))
            BotonSobreOscuro("Ver ${cuantos(t.ordenes, "orden", "órdenes")}", onVerOrdenes)
        }
    }
}

/**
 * Botón de contorno para la tarjeta negra: el secundario de siempre usa tinta oscura y ahí no se lee.
 * Mismo alto de toque y forma que `BotonBT`; el texto va en blanco y el borde en el tono apagado de la tarjeta.
 */
@Composable
private fun BotonSobreOscuro(texto: String, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Boton)
    Box(
        Modifier
            .fillMaxWidth()
            .heightIn(min = Alto.Toque)
            .clip(forma)
            .border(1.dp, piel.sobreDestacado.copy(alpha = 0.55f), forma)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = Esp.L, vertical = Esp.S),
        contentAlignment = Alignment.Center,
    ) {
        Texto(texto, color = Color.White, peso = FontWeight.SemiBold)
    }
}

/**
 * Por qué lo cobrado no es lo vendido: los boletos sin orden son cortesías, taquilla o importados.
 * Antes la pantalla decía «7,466 vendidos» y «$0» sin explicar nada.
 */
internal fun notaDeDinero(r: ResumenEvento): String? {
    val t = r.totales
    return when {
        t.vendidos > 0 && t.ordenes == 0 ->
            "${FormatoEquipo.boletos(t.vendidos)} sin orden en el sistema: son cortesías o boletos importados, por eso no hay cobro."
        t.valorVendido - t.ingresoBoletos > 0.5 && t.valorVendido > 0.0 ->
            "A precio de lista lo vendido vale ${FormatoEquipo.pesos(t.valorVendido)}; la diferencia con lo cobrado son cortesías, taquilla o descuentos."
        else -> null
    }
}

private val Marca_Dorado = mx.boletera.mobile.ui.Marca.DoradoSuave

@Composable
private fun DatoOscuro(etiqueta: String, valor: String) {
    val piel = LocalPiel.current
    Row(Modifier.fillMaxWidth().heightIn(min = 32.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Texto(etiqueta, color = piel.sobreDestacado.copy(alpha = 0.72f), modifier = Modifier.weight(1f).padding(end = Esp.M))
        Texto(valor, color = androidx.compose.ui.graphics.Color.White, peso = FontWeight.SemiBold, tabular = true, maxLineas = 1)
    }
}

// ───────────────────────── Zonas ─────────────────────────

private fun textoDeIngreso(z: ZonaResumen): String = when {
    z.vendidos > 0 && z.ingreso <= 0.0 -> "Sin órdenes"
    z.vendidos == 0 -> "–"
    else -> FormatoEquipo.pesos(z.ingreso)
}

@Composable
private fun SeccionZonas(r: ResumenEvento, onZona: (ZonaResumen) -> Unit) {
    val piel = LocalPiel.current
    var abiertas by rememberSaveable(r.id) { mutableStateOf("") }
    val abiertasSet = remember(abiertas) { abiertas.split('|').filter { it.isNotEmpty() }.toSet() }
    fun alternar(grupo: String) {
        abiertas = (if (grupo in abiertasSet) abiertasSet - grupo else abiertasSet + grupo).joinToString("|")
    }

    TituloSeccion("Zonas")
    if (r.zonas.isEmpty()) {
        Carta { Texto("Este evento no tiene zonas con boletos.", color = piel.tintaSuave) }
        return
    }
    val conAforo = r.zonas.filter { it.capacidad > 0 }
    val ordenadas = conAforo.sortedWith(compareByDescending<ZonaResumen> { it.porcentaje }.thenByDescending { it.vendidos })
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S), modifier = Modifier.padding(top = Esp.S)) {
        if (conAforo.size > 6) {
            Carta {
                Texto("Las más vendidas", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                ordenadas.take(3).forEach { z -> FilaResumenZona(z) { onZona(z) } }
                Spacer(Modifier.height(Esp.S))
                Divisor()
                Spacer(Modifier.height(Esp.S))
                Texto("Las menos vendidas", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                ordenadas.takeLast(3).reversed().forEach { z -> FilaResumenZona(z) { onZona(z) } }
            }
        }
        val grupos = r.zonas.groupBy { it.grupo }
            .map { (nombre, zs) -> nombre to zs.sortedWith(compareByDescending<ZonaResumen> { it.ingreso }.thenByDescending { it.vendidos }) }
            .sortedWith(compareByDescending<Pair<String, List<ZonaResumen>>> { (_, zs) -> zs.sumOf { it.ingreso } }
                .thenByDescending { (_, zs) -> zs.sumOf { it.vendidos } })
        Carta(relleno = PaddingValues(vertical = Esp.S)) {
            grupos.forEachIndexed { i, (nombre, zs) ->
                if (i > 0) Divisor(Modifier.padding(horizontal = Esp.M))
                if (zs.size == 1) {
                    FilaZona(zs.first(), Modifier.clickable(role = Role.Button) { onZona(zs.first()) })
                } else {
                    val abierto = nombre in abiertasSet
                    FilaGrupo(nombre, zs, abierto) { alternar(nombre) }
                    if (abierto) {
                        zs.forEach { z ->
                            FilaZona(z, Modifier.clickable(role = Role.Button) { onZona(z) }, sangria = true)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FilaResumenZona(z: ZonaResumen, onClick: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier.fillMaxWidth().heightIn(min = Alto.Toque).clickable(role = Role.Button, onClick = onClick),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Texto(z.nombre, Modifier.weight(1f).padding(end = Esp.S), maxLineas = 1)
        Texto("${FormatoEquipo.entero(z.vendidos)} / ${FormatoEquipo.entero(z.capacidad)}", tam = 14.sp, color = piel.tintaSuave, tabular = true, maxLineas = 1)
        Spacer(Modifier.width(Esp.S))
        Texto(FormatoEquipo.pctTexto(z.porcentaje), peso = FontWeight.Bold, tabular = true, maxLineas = 1, modifier = Modifier.widthIn(min = 56.dp), alineacion = androidx.compose.ui.text.style.TextAlign.End)
    }
}

/** Un grupo de zonas («Cielo»): suma de sus zonas y un toque para abrirlo o cerrarlo. */
@Composable
private fun FilaGrupo(nombre: String, zonas: List<ZonaResumen>, abierto: Boolean, alternar: () -> Unit) {
    val piel = LocalPiel.current
    val vendidos = zonas.sumOf { it.vendidos }
    val capacidad = zonas.sumOf { it.capacidad }
    val ingreso = zonas.sumOf { it.ingreso }
    val pct = FormatoEquipo.porcentaje(vendidos, capacidad)
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClickLabel = if (abierto) "Cerrar $nombre" else "Abrir $nombre", onClick = alternar)
            .padding(horizontal = Esp.M, vertical = Esp.S + 4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Texto(nombre, peso = FontWeight.SemiBold, maxLineas = 1)
                Texto("${zonas.size} zonas · ${FormatoEquipo.entero(vendidos)} de ${FormatoEquipo.entero(capacidad)}", tam = 14.sp, color = piel.tintaSuave, maxLineas = 1, tabular = true)
            }
            Column(horizontalAlignment = Alignment.End) {
                Texto(FormatoEquipo.pctTexto(pct), peso = FontWeight.Bold, tabular = true)
                Texto(if (vendidos > 0 && ingreso <= 0.0) "Sin órdenes" else if (vendidos == 0) "–" else FormatoEquipo.pesos(ingreso), tam = 14.sp, color = piel.tintaSuave, tabular = true, maxLineas = 1)
            }
            Spacer(Modifier.width(Esp.S))
            Icon(
                if (abierto) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
                contentDescription = null,
                tint = piel.tintaSuave,
                modifier = Modifier.size(24.dp),
            )
        }
        Spacer(Modifier.height(Esp.S))
        BarraAvance(if (capacidad <= 0) 0f else vendidos.toFloat() / capacidad, MoradoEventos)
    }
}

/** Una zona: nombre, vendidos de aforo, % y barra del mismo ancho en todas las filas. */
@Composable
private fun FilaZona(z: ZonaResumen, modifier: Modifier = Modifier, sangria: Boolean = false) {
    val piel = LocalPiel.current
    Column(
        modifier
            .fillMaxWidth()
            .padding(start = if (sangria) Esp.L else Esp.M, end = Esp.M, top = Esp.S + 2.dp, bottom = Esp.S + 2.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Texto(z.nombre, peso = FontWeight.Medium, maxLineas = 2)
                Texto(
                    "${FormatoEquipo.entero(z.vendidos)} de ${FormatoEquipo.entero(z.capacidad)} · ${FormatoEquipo.pesos(z.precio)} c/u",
                    tam = 14.sp,
                    color = piel.tintaSuave,
                    maxLineas = 1,
                    tabular = true,
                )
            }
            Spacer(Modifier.width(Esp.S))
            Column(horizontalAlignment = Alignment.End) {
                Texto(FormatoEquipo.pctTexto(z.porcentaje), peso = FontWeight.Bold, tabular = true)
                Texto(textoDeIngreso(z), tam = 14.sp, color = piel.tintaSuave, tabular = true, maxLineas = 1)
            }
        }
        Spacer(Modifier.height(Esp.S))
        BarraAvance(z.avance, MoradoEventos)
    }
}

// ───────────────────────── Días y dinero ─────────────────────────

@Composable
private fun SeccionDias(r: ResumenEvento) {
    TituloSeccion("Ventas por día")
    VentasPorDia(r, MoradoEventos, Modifier.padding(top = Esp.S))
}

/** Las ventas de los últimos días: barras de dinero por día y la lista de los 7 días más recientes con venta. */
@Composable
internal fun VentasPorDia(r: ResumenEvento, color: Color, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    Column(modifier) {
        val conVenta = r.dias.filter { it.boletos > 0 || it.ingreso > 0.0 }
        if (conVenta.isEmpty()) {
            Carta { Texto("Todavía no hay ventas por orden en los últimos 60 días.", color = piel.tintaSuave) }
        } else {
            Carta {
                val ultimos = r.dias.takeLast(30)
                MiniBarras(
                    valores = ultimos.map { it.ingreso },
                    color = color,
                    pista = piel.borde,
                    modifier = Modifier.height(64.dp),
                    destacarUltima = true,
                )
                Spacer(Modifier.height(Esp.S))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Texto(FormatoEquipo.diaCorto(ultimos.first().dia), tam = 12.sp, color = piel.tintaSuave, tabular = true)
                    Texto(FormatoEquipo.diaCorto(ultimos.last().dia), tam = 12.sp, color = piel.tintaSuave, tabular = true)
                }
                Spacer(Modifier.height(Esp.S))
                Divisor()
                conVenta.takeLast(7).reversed().forEach { d ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
                        Texto(FormatoEquipo.diaCorto(d.dia), Modifier.weight(1f), color = piel.tintaSuave)
                        Texto(FormatoEquipo.boletos(d.boletos), tam = 14.sp, color = piel.tintaSuave, tabular = true)
                        Spacer(Modifier.width(Esp.M))
                        Texto(FormatoEquipo.pesos(d.ingreso), peso = FontWeight.SemiBold, tabular = true, modifier = Modifier.widthIn(min = 88.dp), alineacion = androidx.compose.ui.text.style.TextAlign.End)
                    }
                }
            }
        }
    }
}

@Composable
private fun SeccionDinero(i: InternoEvento) {
    TituloSeccion("Dinero del evento")
    val sinCobros = i.cobrado == 0.0 && i.ingresoBoletos == 0.0 && i.cargosPorServicio == 0.0 && i.comision == 0.0 &&
        i.margenNuestro == 0.0 && i.netoPromotor == 0.0
    Column(Modifier.padding(top = Esp.S)) {
        if (sinCobros) {
            // Ocho renglones en $0 no ayudan a decidir nada: una sola línea que dice por qué.
            Carta { Texto("Todavía no se cobra nada por órdenes de este evento.", color = LocalPiel.current.tintaSuave) }
            return@Column
        }
        Carta {
            FilaDato("Cobrado a compradores", FormatoEquipo.pesos(i.cobrado), fuerte = true)
            Divisor()
            FilaDato("Boletos", FormatoEquipo.pesos(i.ingresoBoletos))
            FilaDato("Cargos por servicio", FormatoEquipo.pesos(i.cargosPorServicio))
            FilaDato("Impuestos", FormatoEquipo.pesos(i.impuestos))
            FilaDato("Descuentos", FormatoEquipo.pesos(i.descuentos))
            Divisor()
            FilaDato("Comisión", FormatoEquipo.pesos(i.comision))
            FilaDato("Margen de Black Ticket", FormatoEquipo.pesos(i.margenNuestro))
            FilaDato("Neto del promotor", FormatoEquipo.pesos(i.netoPromotor), fuerte = true)
        }
    }
}
