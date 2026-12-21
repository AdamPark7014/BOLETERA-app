package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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

private enum class Seccion(val etiqueta: String) { RESUMEN("Resumen"), ZONAS("Zonas"), DIAS("Días"), DINERO("Dinero"), GESTIONAR("Gestionar") }

/** Hasta dónde sube una sección para contar como «la que estás viendo»: casi pegada al borde de arriba. */
private val UMBRAL_SECCION = 24.dp

/**
 * Qué chip se prende: la última sección cuyo inicio ya llegó arriba (o ya pasó). `indices` son los lugares de las
 * secciones en la lista, en orden; `visibles` son los (índice, desfase en px) de lo que se ve; `umbralPx` es la tolerancia.
 * Arriba del todo (solo la cabecera) se prende la primera.
 */
internal fun seccionActiva(indices: List<Int>, visibles: List<Pair<Int, Int>>, umbralPx: Int): Int {
    val primero = visibles.minOfOrNull { it.first } ?: return 0
    for (i in indices.lastIndex downTo 0) {
        val lugar = indices[i]
        val desfase = visibles.firstOrNull { it.first == lugar }?.second
        if (desfase != null && desfase <= umbralPx) return i
        if (lugar < primero) return i
    }
    return 0
}

/**
 * Cuánto hueco se deja al final para que hasta la última sección pueda subir al borde de arriba: sin él, las
 * secciones cortas del final nunca llegaban arriba y los saltos de «Días» y «Dinero» no se notaban.
 */
internal fun huecoFinalPx(alturaVista: Int, alturaUltima: Int, relleno: Int): Int =
    (alturaVista - alturaUltima - relleno).coerceAtLeast(0)

/**
 * Detalle de un evento. Una sola fuente por cifra: los boletos vendidos y el aforo salen de `totales`
 * (los mismos que en Hoy y Eventos); lo cobrado por órdenes va aparte con su explicación. Arriba va una sola fila
 * fija (volver y chips para saltar) y el resto se desplaza: resumen, zonas, días y dinero. Los chips marcan en
 * cuál sección estás. Si el evento no tiene órdenes no se dibujan secciones vacías: se junta todo en una frase.
 * `mostrarVolver` es falso cuando el detalle va en un panel al lado de la lista (tableta).
 */
@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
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
    mostrarVolver: Boolean = true,
    /** Operación de venta, meta, cupones, lista de espera, estado de cuenta y exportar; sin esto la pestaña «Gestionar» no sale. */
    gestion: GestionDeEvento? = null,
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    val lista = rememberLazyListState()
    val densidad = LocalDensity.current
    val ahora = System.currentTimeMillis()
    val dato = (resumen.estado as? EstadoCarga.Listo)?.dato
    val titulo = dato?.titulo ?: base?.titulo ?: ritmo?.titulo ?: "Evento"
    val empieza = dato?.empieza ?: base?.empieza ?: ritmo?.empieza
    val lugar = dato?.lugar ?: base?.lugar.orEmpty()
    val cuando = listOf(FormatoEquipo.fechaEvento(empieza), FormatoEquipo.cuandoEmpieza(empieza, ahora))
        .filter { it.isNotBlank() }.joinToString(" · ")
    val sinOrdenes = dato != null && dato.totales.ordenes == 0
    val secciones = remember(dato != null, sinOrdenes, puedeVerDinero, dato?.interno != null, gestion != null) {
        if (dato == null) emptyList() else seccionesDelEvento(sinOrdenes, puedeVerDinero && dato.interno != null, gestion != null)
    }
    // Pestañas de verdad: cada una enseña SOLO su contenido (antes eran anclas del mismo desplazamiento y «Días» mostraba
    // también «Dinero del evento», ADM-A4-18).
    var elegida by rememberSaveable { mutableIntStateOf(0) }
    val activa = elegida.coerceIn(0, (secciones.size - 1).coerceAtLeast(0))
    // Con letra 2.0 los cuatro chips no caben en una fila junto a la flecha: pasan a su propio renglón, en dos filas.
    val letraGrande = densidad.fontScale > 1.3f
    // Con cinco secciones (Resumen, Zonas, Días, Dinero, Gestionar) en un teléfono angosto la última quedaba fuera de la pantalla sin
    // pista de que existía: los chips pasan a su propio renglón y se parten en dos filas, todos a la vista.
    val chipsEnSuRenglon = letraGrande || (secciones.size >= 5 && LocalConfiguration.current.screenWidthDp < 600)
    val chips: @Composable () -> Unit = {
        secciones.forEachIndexed { i, sec ->
            ChipFiltro(sec.etiqueta, activo = i == activa, onClick = {
                elegida = i
                scope.launch { lista.scrollToItem(0) }
            })
        }
    }

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        // Una sola fila fija de 56 dp: volver y los saltos. Antes eran dos filas (casi el 20 % de la pantalla).
        // Si los chips van en su renglón y no hay flecha de volver (panel de tableta), la fila de arriba no se dibuja vacía.
        if (mostrarVolver || !chipsEnSuRenglon) Row(
            Modifier.fillMaxWidth().heightIn(min = Alto.Fila),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (mostrarVolver) {
                Box(
                    Modifier
                        .padding(start = Esp.S)
                        .size(Alto.Toque)
                        .clip(CircleShape)
                        .clickable(role = Role.Button, onClickLabel = "Volver a $volverA", onClick = onVolver),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver a $volverA", tint = piel.tinta, modifier = Modifier.size(24.dp))
                }
            } else {
                Spacer(Modifier.width(Esp.Margen))
            }
            if (secciones.isNotEmpty() && !chipsEnSuRenglon) {
                Row(
                    Modifier.weight(1f).horizontalScroll(rememberScrollState()).padding(horizontal = Esp.S),
                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                    verticalAlignment = Alignment.CenterVertically,
                ) { chips() }
            }
        }
        if (secciones.isNotEmpty() && chipsEnSuRenglon) {
            FlowRow(
                Modifier.fillMaxWidth().padding(horizontal = Esp.Margen),
                horizontalArrangement = Arrangement.spacedBy(Esp.S),
                verticalArrangement = Arrangement.spacedBy(Esp.S),
            ) { chips() }
        }

        LazyColumn(
            state = lista,
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            item(key = "cabecera") {
                val imagen = dato?.imagen ?: base?.imagen
                val textos: @Composable (Modifier) -> Unit = { modificador ->
                    Column(modificador, verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                        Cifra(titulo, 28.sp, piel.tinta, maxLineas = if (letraGrande) 4 else 3, peso = FontWeight.SemiBold)
                        if (cuando.isNotBlank()) Texto(cuando, tam = 14.sp, color = piel.tintaSuave, maxLineas = 3)
                        if (lugar.isNotBlank()) Texto(lugar, tam = 14.sp, color = piel.tintaSuave, maxLineas = 3)
                    }
                }
                // El póster del evento a la izquierda; con letra grande arriba, para que el título tenga todo el ancho.
                if (letraGrande) {
                    Column(Modifier.padding(horizontal = Esp.Margen), verticalArrangement = Arrangement.spacedBy(Esp.M)) {
                        PosterDeEvento(imagen, titulo, empieza, ancho = 96.dp)
                        textos(Modifier.fillMaxWidth())
                    }
                } else {
                    Row(Modifier.padding(horizontal = Esp.Margen), horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
                        PosterDeEvento(imagen, titulo, empieza, ancho = 96.dp)
                        textos(Modifier.weight(1f))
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
                    secciones.getOrNull(activa)?.let { sec ->
                        item(key = sec.name) {
                            Column(
                                Modifier.padding(horizontal = Esp.Margen),
                                verticalArrangement = if (sec == Seccion.RESUMEN) Arrangement.spacedBy(Esp.S) else Arrangement.Top,
                            ) {
                                when (sec) {
                                    Seccion.RESUMEN -> {
                                        e.aviso?.let { AvisoDeActualizacion(it, e.actualizadoMs) }
                                        TarjetaResumen(r, ritmo, onVerOrdenes = { onVerOrdenes(r) })
                                    }
                                    Seccion.ZONAS -> SeccionZonas(r, onZona = { z -> onVerOrdenesDeZona(r, z) })
                                    Seccion.DIAS -> SeccionDias(r)
                                    Seccion.DINERO -> r.interno?.let { SeccionDinero(it, sinOrdenes) }
                                    Seccion.GESTIONAR -> if (gestion != null) {
                                        AccionesDeEvento(gestion, r.id, r.titulo, r.totales.vendidos, r.totales.ingresoBoletos)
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

/** Las secciones que se dibujan: sin órdenes no hay «Días» (no hay nada que contar) y «Dinero» es una sola frase. */
private fun seccionesDelEvento(sinOrdenes: Boolean, conDinero: Boolean, conGestion: Boolean): List<Seccion> = buildList {
    add(Seccion.RESUMEN)
    add(Seccion.ZONAS)
    if (!sinOrdenes) add(Seccion.DIAS)
    if (conDinero) add(Seccion.DINERO)
    if (conGestion) add(Seccion.GESTIONAR)
}

/** La tarjeta negra del evento: boletos vendidos del aforo, avance contra lo esperado y lo cobrado explicado. */
@OptIn(ExperimentalLayoutApi::class)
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
        // Con letra 2.0 el chip no cabe junto al rótulo: pasa a su propio renglón entero (antes quedaba «Atrasad», ADM-A4-05).
        FlowRow(
            Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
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
        // El camino a las órdenes de este evento va arriba, junto al avance: no hay que bajar hasta el final de la tarjeta.
        if (t.ordenes > 0) {
            Spacer(Modifier.height(Esp.M))
            BotonSobreOscuro("Ver ${cuantos(t.ordenes, "orden", "órdenes")}", onVerOrdenes)
        }
        Spacer(Modifier.height(Esp.M))
        Box(Modifier.fillMaxWidth().height(1.dp).background(piel.sobreDestacado.copy(alpha = 0.18f)))
        Spacer(Modifier.height(Esp.S))
        DatoOscuro("Disponibles", FormatoEquipo.entero(t.disponibles))
        if (t.retenidos > 0) DatoOscuro("Apartados (en compra)", FormatoEquipo.entero(t.retenidos))
        DatoOscuro("Ya entraron", FormatoEquipo.entero(t.adentro))
        // Sin órdenes no hay cifra que poner en «Cobrado»: solo la frase de abajo, una vez.
        if (t.ordenes > 0) DatoOscuro("Cobrado por órdenes", FormatoEquipo.pesos(t.ingresoBoletos))
        val nota = notaDeDinero(r)
        if (nota != null) Texto(nota, tam = 14.sp, color = apagado, modifier = Modifier.padding(top = Esp.Mini))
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
 * Lo que se sabe del dinero, sin adivinar por qué. Si hay boletos vendidos y ninguna orden ligada, se dice eso:
 * la app no sabe si son cortesías, importados o un dato que falta, así que no lo afirma. Con órdenes, si lo vendido
 * a precio de lista pasa de lo cobrado, se ponen las dos cifras y el lector decide.
 */
internal fun notaDeDinero(r: ResumenEvento): String? {
    val t = r.totales
    return when {
        t.vendidos > 0 && t.ordenes == 0 ->
            "Los ${FormatoEquipo.boletos(t.vendidos)} vendidos no tienen una orden ligada, así que aquí no hay cobro que mostrar."
        t.ordenes > 0 && t.valorVendido - t.ingresoBoletos > 0.5 && t.valorVendido > 0.0 ->
            "A precio de lista lo vendido vale ${FormatoEquipo.pesos(t.valorVendido)}; por órdenes se cobró ${FormatoEquipo.pesos(t.ingresoBoletos)}."
        else -> null
    }
}

/**
 * Lo que dice la tarjeta del dinero de un evento (capataz r3, P3-G2): la etiqueta, la cifra grande y, si hace falta,
 * una segunda línea. Cuando lo cobrado por órdenes es menos de la mitad de lo vendido a precio de lista, la cifra grande se llama
 * «Cobrado por órdenes» (lo que de verdad se midió) y el valor de lista pasa a segunda línea; antes la cifra de $20,220
 * se leía como «ingreso» junto a 10,874 boletos vendidos.
 */
internal class TextoIngreso(val etiqueta: String, val cifra: String, val segunda: String?)

internal fun textoIngresoDelHero(r: ResumenEvento): TextoIngreso {
    val t = r.totales
    return when {
        t.ordenes == 0 -> TextoIngreso("Ingreso de boletos", "Sin órdenes", notaDeDinero(r))
        t.valorVendido > 0.0 && t.ingresoBoletos < t.valorVendido * 0.5 ->
            TextoIngreso(
                "Cobrado por órdenes",
                FormatoEquipo.pesos(t.ingresoBoletos),
                "A precio de lista lo vendido vale ${FormatoEquipo.pesos(t.valorVendido)}.",
            )
        else -> TextoIngreso("Ingreso de boletos", FormatoEquipo.pesos(t.ingresoBoletos), notaDeDinero(r))
    }
}

/** Lo que va a la derecha de cada zona: nada cuando el monto no se puede mostrar (un solo aviso por sección lo explica). */
internal fun ingresoDeZonaEnFila(z: ZonaResumen): String? = when {
    z.vendidos == 0 -> "–"
    z.ingreso <= 0.0 -> null
    else -> FormatoEquipo.pesos(z.ingreso)
}

/** Una sola frase para todas las zonas con boletos vendidos y sin orden ligada, en lugar de repetir «Sin órdenes» en cada fila. */
internal fun avisoZonasSinOrden(zonas: List<ZonaResumen>): String? {
    val n = zonas.count { it.vendidos > 0 && it.ingreso <= 0.0 }
    if (n == 0) return null
    return if (n == 1) "1 zona con boletos vendidos no tiene orden ligada, por eso no muestra monto."
    else "$n zonas con boletos vendidos no tienen orden ligada, por eso no muestran monto."
}

/** El oro de la tarjeta negra del resumen: del tema vivo, no de un `val` que se queda con el del primer arranque. */
private val Marca_Dorado: Color
    @Composable get() = mx.boletera.mobile.ui.Marca.Dorado

@Composable
private fun DatoOscuro(etiqueta: String, valor: String) {
    val piel = LocalPiel.current
    Row(Modifier.fillMaxWidth().heightIn(min = 32.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Texto(etiqueta, color = piel.sobreDestacado.copy(alpha = 0.72f), modifier = Modifier.weight(1f).padding(end = Esp.M))
        Texto(valor, color = androidx.compose.ui.graphics.Color.White, peso = FontWeight.SemiBold, tabular = true, maxLineas = 1)
    }
}

// ───────────────────────── Zonas ─────────────────────────

/** Lo cobrado en una zona, o null si el evento no tiene órdenes (ahí no se pone cifra en cada fila). */
internal fun textoDeIngreso(z: ZonaResumen, mostrarIngreso: Boolean): String? = when {
    !mostrarIngreso -> null
    z.vendidos == 0 -> "–"
    else -> FormatoEquipo.pesos(z.ingreso)
}

/** Las zonas del ranking de «Zonas»: las que más y las que menos se vendieron, solo entre las que tienen ventas. */
internal data class RankingDeZonas(val masVendidas: List<ZonaResumen>, val menosVendidas: List<ZonaResumen>)

internal fun rankingDeZonas(zonas: List<ZonaResumen>): RankingDeZonas {
    val conVentas = zonas.filter { it.capacidad > 0 && it.vendidos > 0 }
        .sortedWith(compareByDescending<ZonaResumen> { it.porcentaje }.thenByDescending { it.vendidos })
    // Con una sola zona vendida no hay ranking que decir.
    if (conVentas.size < 2) return RankingDeZonas(emptyList(), emptyList())
    val mas = conVentas.take(3)
    val menos = conVentas.drop(mas.size).takeLast(3).reversed()
    return RankingDeZonas(mas, menos)
}

@Composable
private fun SeccionZonas(r: ResumenEvento, onZona: (ZonaResumen) -> Unit) {
    val piel = LocalPiel.current
    val conIngreso = r.totales.ordenes > 0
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
    // El ranking solo cuenta zonas con ventas y no repite una zona en las dos listas (ADM-A4-06): con 0 vendidos no dice nada.
    val ranking = if (conAforo.size > 6) rankingDeZonas(conAforo) else RankingDeZonas(emptyList(), emptyList())
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S), modifier = Modifier.padding(top = Esp.S)) {
        if (ranking.masVendidas.isNotEmpty()) {
            Carta {
                Texto("Las más vendidas", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                ranking.masVendidas.forEach { z -> FilaResumenZona(z) { onZona(z) } }
                if (ranking.menosVendidas.isNotEmpty()) {
                    Spacer(Modifier.height(Esp.S))
                    Divisor()
                    Spacer(Modifier.height(Esp.S))
                    Texto("Las menos vendidas", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                    ranking.menosVendidas.forEach { z -> FilaResumenZona(z) { onZona(z) } }
                }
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
                    FilaZona(zs.first(), conIngreso, Modifier.clickable(role = Role.Button) { onZona(zs.first()) })
                } else {
                    val abierto = nombre in abiertasSet
                    FilaGrupo(nombre, zs, abierto, conIngreso) { alternar(nombre) }
                    if (abierto) {
                        zs.forEach { z ->
                            FilaZona(z, conIngreso, Modifier.clickable(role = Role.Button) { onZona(z) }, sangria = true)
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
        // Dos renglones para el nombre: a letra grande «Nivel 300 · 301» y «Nivel 300 · 302» no se confunden (ADM-A4-05).
        Texto(z.nombre, Modifier.weight(1f).padding(end = Esp.S), maxLineas = 2)
        Texto("${FormatoEquipo.entero(z.vendidos)} de ${FormatoEquipo.entero(z.capacidad)}", tam = 14.sp, color = piel.tintaSuave, tabular = true, maxLineas = 1)
        Spacer(Modifier.width(Esp.S))
        Texto(FormatoEquipo.pctSuave(z.vendidos, z.capacidad), peso = FontWeight.Bold, tabular = true, maxLineas = 1, modifier = Modifier.widthIn(min = 56.dp), alineacion = androidx.compose.ui.text.style.TextAlign.End)
    }
}

/** Un grupo de zonas («Cielo»): suma de sus zonas y un toque para abrirlo o cerrarlo. */
@Composable
private fun FilaGrupo(nombre: String, zonas: List<ZonaResumen>, abierto: Boolean, conIngreso: Boolean, alternar: () -> Unit) {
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
                Texto(nombre, peso = FontWeight.SemiBold, maxLineas = 2)
                Texto("${zonas.size} zonas · ${FormatoEquipo.entero(vendidos)} de ${FormatoEquipo.entero(capacidad)}", tam = 14.sp, color = piel.tintaSuave, maxLineas = 1, tabular = true)
            }
            Column(horizontalAlignment = Alignment.End) {
                Texto(FormatoEquipo.pctTexto(pct), peso = FontWeight.Bold, tabular = true)
                if (conIngreso) {
                    Texto(if (vendidos == 0) "–" else FormatoEquipo.pesos(ingreso), tam = 14.sp, color = piel.tintaSuave, tabular = true, maxLineas = 1)
                }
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
private fun FilaZona(z: ZonaResumen, conIngreso: Boolean, modifier: Modifier = Modifier, sangria: Boolean = false) {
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
                Texto(FormatoEquipo.pctSuave(z.vendidos, z.capacidad), peso = FontWeight.Bold, tabular = true)
                textoDeIngreso(z, conIngreso)?.let { Texto(it, tam = 14.sp, color = piel.tintaSuave, tabular = true, maxLineas = 1) }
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
                // Con uno o dos días de venta una gráfica es relleno (un bloque lleno y la misma fecha en los dos extremos): solo
                // las filas con el número (capataz r3, P3-G3). Desde tres días, la gráfica.
                if (usaBarrasPorDia(conVenta.size)) {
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
                }
                // Con letra grande el día va solo en su renglón y las dos cifras debajo: «dom 13 dic» no se parte en tres líneas.
                val apilado = LocalDensity.current.fontScale >= 1.3f
                // Mismo sentido que las barras de arriba (del más viejo al más nuevo): antes la lista iba al revés (PR-A4-16).
                conVenta.takeLast(7).forEach { d ->
                    if (apilado) {
                        Column(Modifier.fillMaxWidth().padding(vertical = Esp.S)) {
                            Texto(FormatoEquipo.diaCorto(d.dia), color = piel.tintaSuave, maxLineas = 1)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Texto(FormatoEquipo.boletos(d.boletos), tam = 14.sp, color = piel.tintaSuave, tabular = true)
                                Texto(FormatoEquipo.pesos(d.ingreso), peso = FontWeight.SemiBold, tabular = true, alineacion = androidx.compose.ui.text.style.TextAlign.End)
                            }
                        }
                    } else {
                        Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
                            Texto(FormatoEquipo.diaCorto(d.dia), Modifier.weight(1f), color = piel.tintaSuave, maxLineas = 1)
                            Texto(FormatoEquipo.boletos(d.boletos), tam = 14.sp, color = piel.tintaSuave, tabular = true)
                            Spacer(Modifier.width(Esp.M))
                            Texto(FormatoEquipo.pesos(d.ingreso), peso = FontWeight.SemiBold, tabular = true, modifier = Modifier.widthIn(min = 88.dp), alineacion = androidx.compose.ui.text.style.TextAlign.End)
                        }
                    }
                }
            }
        }
    }
}

/** ¿Hay suficientes días de venta para dibujar barras? Con uno o dos, la gráfica es un bloque sin información (P3-G3). */
internal fun usaBarrasPorDia(diasConVenta: Int): Boolean = diasConVenta >= 3

@Composable
private fun SeccionDinero(i: InternoEvento, sinOrdenes: Boolean) {
    TituloSeccion("Dinero del evento")
    val sinCobros = i.cobrado == 0.0 && i.ingresoBoletos == 0.0 && i.cargosPorServicio == 0.0 && i.comision == 0.0 &&
        i.margenNuestro == 0.0 && i.netoPromotor == 0.0
    Column(Modifier.padding(top = Esp.S)) {
        if (sinOrdenes || sinCobros) {
            // Ocho renglones en $0 no ayudan a decidir nada: una sola frase, sin adivinar el motivo.
            Carta {
                Texto(
                    if (sinOrdenes) "No hay órdenes ligadas a este evento, así que no hay cobros ni ventas por día que mostrar."
                    else "Todavía no se cobra nada por órdenes de este evento.",
                    color = LocalPiel.current.tintaSuave,
                )
            }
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
