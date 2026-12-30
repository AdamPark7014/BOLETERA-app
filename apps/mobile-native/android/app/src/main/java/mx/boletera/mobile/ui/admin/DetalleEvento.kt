package mx.boletera.mobile.ui.admin

import androidx.compose.ui.zIndex
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.drawBehind
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.InternoEvento
import mx.boletera.mobile.data.PuntoDeSerie
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.ZonaResumen
import mx.boletera.mobile.data.etiquetaEstadoEvento
import mx.boletera.mobile.data.ritmoSeDice
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Negro
import mx.boletera.mobile.ui.v4.v4AcentoDelModulo
import mx.boletera.mobile.ui.v4.V4AvisoDeActualizacion
import mx.boletera.mobile.ui.v4.V4BarraPlegadaDeEvento
import mx.boletera.mobile.ui.v4.V4BarrasDeDias
import mx.boletera.mobile.ui.v4.ultimosDiasDeVentas
import mx.boletera.mobile.ui.v4.V4BotonIcono
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4CabeceraDeEvento
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4ErrorAdmin
import mx.boletera.mobile.ui.v4.V4Esqueleto
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4PestanasDeEvento
import mx.boletera.mobile.ui.v4.V4Renglones
import mx.boletera.mobile.ui.v4.V4ResumenDeEvento
import mx.boletera.mobile.ui.v4.V4Tema
import mx.boletera.mobile.ui.v4.rememberMatizDeArte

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
    /** Null para quien no ve órdenes (gerente de recinto): no sale «Ver N órdenes» y las zonas no se tocan. */
    onVerOrdenes: ((ResumenEvento) -> Unit)?,
    onVerOrdenesDeZona: ((ResumenEvento, ZonaResumen) -> Unit)?,
    /** Abre el mapa del recinto en 3D; null = la tarjeta «Mapa en 3D» no sale. */
    onVer3D: ((ResumenEvento) -> Unit)? = null,
    mostrarVolver: Boolean = true,
    /** Operación de venta, meta, cupones, lista de espera, estado de cuenta y exportar; sin esto la pestaña «Gestionar» no sale. */
    gestion: GestionDeEvento? = null,
    /**
     * Teléfono: la cabecera sube a sangre bajo la barra de estado y, al desplazar, se pliega a una barra con el nombre del evento.
     * Quien llama (`AdminApp`) deja entonces que el contenido llegue hasta arriba. Falso en tableta, donde el evento va en un panel.
     */
    sangrado: Boolean = false,
) {
    val scope = rememberCoroutineScope()
    val lista = rememberLazyListState()
    val ahora = System.currentTimeMillis()
    val dato = (resumen.estado as? EstadoCarga.Listo)?.dato
    val titulo = dato?.titulo ?: base?.titulo ?: ritmo?.titulo ?: "Evento"
    val empieza = dato?.empieza ?: base?.empieza ?: ritmo?.empieza
    val lugar = dato?.lugar ?: base?.lugar.orEmpty()
    val imagen = dato?.imagen ?: base?.imagen
    val estadoDelEvento = dato?.estado ?: base?.estado ?: ritmo?.estado
    val zonaDelEvento = dato?.zona ?: base?.zona
    val cuando = listOf(AdminFechaZona.fechaConNota(empieza, zonaDelEvento), AdminFechaZona.cuandoEs(empieza, ahora, zonaDelEvento))
        .filter { it.isNotBlank() }.joinToString(" · ")
    val sinOrdenes = dato != null && dato.totales.ordenes == 0
    val secciones = remember(dato != null, sinOrdenes, puedeVerDinero, dato?.interno != null, gestion != null) {
        if (dato == null) emptyList() else seccionesDelEvento(sinOrdenes, puedeVerDinero && dato.interno != null, gestion != null)
    }
    // Pestañas de verdad: cada una enseña SOLO su contenido (antes eran anclas del mismo desplazamiento y «Días» mostraba
    // también «Dinero del evento», ADM-A4-18).
    var elegida by rememberSaveable { mutableIntStateOf(0) }
    val activa = elegida.coerceIn(0, (secciones.size - 1).coerceAtLeast(0))
    // El color del evento sale de su arte: la cabecera, el anillo y los acentos lo llevan.
    val matiz = rememberMatizDeArte(imagen)

    // El plegado de la cabecera: cuánto de la foto queda a la vista (px) y de ahí cuánta barra se ve (0 a 1).
    val densidad = LocalDensity.current
    val gapPx = with(densidad) { 16.dp.toPx() }
    val barraPx = with(densidad) { WindowInsets.statusBars.getTop(densidad) + 56.dp.toPx() }
    var cabeceraAltoPx by remember { mutableIntStateOf(0) }
    val cabeceraAbajoPx by remember {
        derivedStateOf { if (lista.firstVisibleItemIndex == 0) (cabeceraAltoPx - lista.firstVisibleItemScrollOffset).toFloat() else 0f }
    }
    // La barra aparece cuando la foto ya casi sube del todo: con la cabecera a la vista no hay barra.
    val conBarra by remember(sangrado, barraPx) {
        derivedStateOf { sangrado && (lista.firstVisibleItemIndex > 0 || (cabeceraAltoPx > 0 && cabeceraAbajoPx <= 1.7f * barraPx)) }
    }
    // Entra o sale completa: ligada al dedo se quedaba a medias, gris y con el nombre ilegible, si la lista se detenía ahí.
    val fraccionDeBarra by animateFloatAsState(if (conBarra) 1f else 0f, tween(180), label = "barra-del-evento")

    // Diseño v4 (`ui/v4/V4AdminEvento.kt`): cabecera de arte, pestañas en pastilla y la tarjeta oscura del Resumen.
    // Los íconos de la barra de estado van claros mientras la foto oscura está debajo y oscuros cuando ya hay fondo de pantalla.
    V4Tema(matiz = matiz, barrasClaras = sangrado && fraccionDeBarra < 0.5f, columna = false) {
        val c = LocalV4.current
        Box(Modifier.fillMaxSize()) {
        LazyColumn(
            state = lista,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(top = if (sangrado) 0.dp else 4.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item(key = "cabecera") {
                V4CabeceraDeEvento(
                    titulo = titulo,
                    cuando = cuando,
                    lugar = lugar,
                    imagen = imagen,
                    estado = estadoDelEvento,
                    mostrarVolver = mostrarVolver,
                    volverFijo = sangrado,
                    volverA = volverA,
                    onVolver = onVolver,
                    modifier = (if (sangrado) Modifier else Modifier.padding(horizontal = V4Dim.Pad))
                        .onSizeChanged { cabeceraAltoPx = it.height },
                    sangrado = sangrado,
                )
            }
            if (secciones.isNotEmpty()) {
                // Las pestañas se quedan pegadas arriba al bajar; corren de lado cuando no caben. Con la barra plegada encima,
                // se detienen debajo de ella (sin cambiar su lugar en la lista, para que el contenido no salte).
                stickyHeader(key = "pestanas") {
                    Box(
                        Modifier
                            // Encima de las tarjetas mientras se pega: la primera se dibujaba sobre las pestañas.
                            .zIndex(1f)
                            .fillMaxWidth()
                            .graphicsLayer {
                                translationY = if (sangrado) {
                                    val natural = if (lista.firstVisibleItemIndex == 0) cabeceraAbajoPx + gapPx else 0f
                                    (barraPx - natural).coerceIn(0f, barraPx)
                                } else 0f
                            }
                            .drawBehind {
                                drawRect(c.bg)
                                // Pegadas arriba: lo que sube se desvanece debajo de las pestañas, sin corte en seco.
                                if (lista.firstVisibleItemIndex > 0) {
                                    val alto = 20.dp.toPx()
                                    drawRect(
                                        Brush.verticalGradient(listOf(c.bg, c.bg.copy(alpha = 0f)), startY = size.height, endY = size.height + alto),
                                        topLeft = Offset(0f, size.height),
                                        size = Size(size.width, alto),
                                    )
                                }
                            }
                            .padding(vertical = 4.dp),
                    ) {
                        V4PestanasDeEvento(
                            etiquetas = secciones.map { it.etiqueta },
                            activa = activa,
                            onElegir = {
                                elegida = it
                                // Con la cabecera ya plegada, la pestaña nueva empieza justo debajo de la barra; si no, desde arriba.
                                scope.launch {
                                    if (sangrado && lista.firstVisibleItemIndex > 0) lista.scrollToItem(1, -barraPx.toInt()) else lista.scrollToItem(0)
                                }
                            },
                        )
                    }
                }
            }
            when (val e = resumen.estado) {
                EstadoCarga.Cargando -> {
                    item(key = "cargando-1") { V4Esqueleto(Modifier.padding(horizontal = V4Dim.Pad).fillMaxWidth().height(280.dp), V4Dim.RXl) }
                    item(key = "cargando-2") { V4Esqueleto(Modifier.padding(horizontal = V4Dim.Pad).fillMaxWidth().height(120.dp), V4Dim.RLg) }
                }
                is EstadoCarga.Fallo -> item(key = "error") {
                    V4ErrorAdmin(e.error, { scope.launch { resumen.cargar(conIndicador = true) } }, Modifier.padding(horizontal = V4Dim.Pad))
                }
                is EstadoCarga.Listo -> {
                    val r = e.dato
                    secciones.getOrNull(activa)?.let { sec ->
                        item(key = sec.name) {
                            Column(
                                Modifier.padding(horizontal = V4Dim.Pad),
                                verticalArrangement = if (sec == Seccion.RESUMEN) Arrangement.spacedBy(12.dp) else Arrangement.Top,
                            ) {
                                when (sec) {
                                    Seccion.RESUMEN -> {
                                        e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                                        V4ResumenDeEvento(
                                            r, ritmo,
                                            onVerOrdenes = onVerOrdenes?.let { ver -> { ver(r) } },
                                            onVer3D = onVer3D?.let { ver -> { ver(r) } },
                                        )
                                    }
                                    Seccion.ZONAS -> SeccionZonas(r, onZona = onVerOrdenesDeZona?.let { ver -> { z -> ver(r, z) } })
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
        if (sangrado) {
            // Al bajar, el estado y el título pasan por debajo de la hora: un velo negro la deja leer hasta que aparece la barra.
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(with(densidad) { barraPx.toDp() } + 16.dp)
                    .graphicsLayer {
                        val bajado = if (lista.firstVisibleItemIndex == 0) lista.firstVisibleItemScrollOffset / 48.dp.toPx() else 0f
                        alpha = bajado.coerceIn(0f, 1f) * (1f - fraccionDeBarra)
                    }
                    .background(Brush.verticalGradient(0f to V4Negro, 0.75f to V4Negro, 1f to Color.Transparent)),
            )
            V4BarraPlegadaDeEvento(titulo, fraccionDeBarra, mostrarVolver, Modifier.align(Alignment.TopCenter))
            // Volver no se va con la foto: a medio desplazar la ficha se quedaba sin salida a la vista.
            if (mostrarVolver) {
                V4BotonIcono(
                    V4Gl.CaretLeft, "Volver a $volverA", onVolver,
                    modifier = Modifier.align(Alignment.TopStart).statusBarsPadding().padding(start = 12.dp, top = 4.dp),
                    sobreArte = fraccionDeBarra < 0.5f, tam = 48.dp,
                )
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
private fun SeccionZonas(r: ResumenEvento, onZona: ((ZonaResumen) -> Unit)?) {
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
                ranking.masVendidas.forEach { z -> FilaResumenZona(z, onZona) }
                if (ranking.menosVendidas.isNotEmpty()) {
                    Spacer(Modifier.height(Esp.S))
                    Divisor()
                    Spacer(Modifier.height(Esp.S))
                    Texto("Las menos vendidas", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                    ranking.menosVendidas.forEach { z -> FilaResumenZona(z, onZona) }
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
                    FilaZona(zs.first(), conIngreso, Modifier.tocarZona(zs.first(), onZona))
                } else {
                    val abierto = nombre in abiertasSet
                    FilaGrupo(nombre, zs, abierto, conIngreso) { alternar(nombre) }
                    if (abierto) {
                        zs.forEach { z ->
                            FilaZona(z, conIngreso, Modifier.tocarZona(z, onZona), sangria = true)
                        }
                    }
                }
            }
        }
    }
}

private fun Modifier.tocarZona(z: ZonaResumen, onZona: ((ZonaResumen) -> Unit)?): Modifier =
    if (onZona == null) this else clickable(role = Role.Button) { onZona(z) }

@Composable
private fun FilaResumenZona(z: ZonaResumen, onZona: ((ZonaResumen) -> Unit)?) {
    val piel = LocalPiel.current
    Row(
        Modifier.fillMaxWidth().heightIn(min = Alto.Toque).tocarZona(z, onZona),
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
        BarraAvance(if (capacidad <= 0) 0f else vendidos.toFloat() / capacidad, v4AcentoDelModulo())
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
                V4Renglones(
                    "${FormatoEquipo.entero(z.vendidos)} de ${FormatoEquipo.entero(z.capacidad)} · ${FormatoEquipo.pesos(z.precio)}\u00A0c/\u2060u",
                    color = piel.tintaSuave,
                    style = V4Letra.Label.copy(fontWeight = FontWeight.Normal, fontFeatureSettings = "tnum"),
                )
            }
            Spacer(Modifier.width(Esp.S))
            Column(horizontalAlignment = Alignment.End) {
                Texto(FormatoEquipo.pctSuave(z.vendidos, z.capacidad), peso = FontWeight.Bold, tabular = true)
                textoDeIngreso(z, conIngreso)?.let { Texto(it, tam = 14.sp, color = piel.tintaSuave, tabular = true, maxLineas = 1) }
            }
        }
        Spacer(Modifier.height(Esp.S))
        BarraAvance(z.avance, v4AcentoDelModulo())
    }
}

// ───────────────────────── Días y dinero ─────────────────────────

@Composable
private fun SeccionDias(r: ResumenEvento) {
    TituloSeccion("Ventas por día")
    VentasPorDia(r, Modifier.padding(top = Esp.S))
}

/** Las ventas de los últimos días: barras de dinero por día y la lista de los 7 días más recientes con venta. */
@Composable
internal fun VentasPorDia(r: ResumenEvento, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    Column(modifier) {
        val conVenta = r.dias.filter { it.boletos > 0 || it.ingreso > 0.0 }
        if (conVenta.isEmpty()) {
            Carta { Texto("Todavía no hay ventas por orden en los últimos 60 días.", color = piel.tintaSuave) }
        } else {
            Carta {
                // Con uno o dos días de venta una gráfica es relleno (un bloque lleno y la misma fecha en los dos extremos): solo
                // las filas con el número (capataz r3, P3-G3). Desde tres días, la gráfica.
                // Siete días de calendario: el que no vendió se ve vacío, no se salta (el API solo manda los días con venta).
                val ahora = System.currentTimeMillis()
                val semana = remember(r.dias, ahora / 3_600_000L) { ultimosDiasDeVentas(r.dias, ahora) }
                if (usaBarrasPorDia(semana.count { it.ingreso > 0.0 })) {
                    V4BarrasDeDias(semana.map { PuntoDeSerie(it.dia, it.ingreso, it.boletos) })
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

/** El margen de la boletera solo se muestra aparte cuando difiere de la comisión (es cargos por servicio + comisión). */
internal fun hayMargenAparte(comision: Double, margen: Double): Boolean = kotlin.math.abs(margen - comision) >= 0.005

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
            // El margen es cargos por servicio + comisión: sin cargos es la misma cifra y repetirla confundía; con cargos se explica.
            if (hayMargenAparte(i.comision, i.margenNuestro)) {
                FilaDato("Margen de Black Ticket", FormatoEquipo.pesos(i.margenNuestro))
                Texto(
                    "Cargos por servicio más comisión.",
                    tam = 13.sp,
                    color = LocalPiel.current.tintaSuave,
                    modifier = Modifier.padding(bottom = Esp.Mini),
                )
            }
            FilaDato("Neto del promotor", FormatoEquipo.pesos(i.netoPromotor), fuerte = true)
        }
    }
}
