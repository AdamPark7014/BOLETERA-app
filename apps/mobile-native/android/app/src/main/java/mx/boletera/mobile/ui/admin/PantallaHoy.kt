package mx.boletera.mobile.ui.admin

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
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HoyAdmin
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.eventosEnAlerta
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio

private val OroHoy = Marca.DoradoSuave

/** Si una línea de comparación es buena noticia, mala o solo un dato. */
internal enum class Tono { SUBE, BAJA, NEUTRO }

internal data class LineaComparacion(val texto: String, val tono: Tono)

/**
 * Lo que dice la tarjeta negra debajo de la cifra, siempre contra otro día A ESTA MISMA HORA y rotulado así.
 * Sin porcentaje cuando no hay con qué comparar o cuando hoy va en $0 de madrugada.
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
            else -> l += LineaComparacion("Ayer a esta hora no había ventas", Tono.NEUTRO)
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

/**
 * Hoy: lo primero que ve el admin. Lo vendido hoy en grande (toca para ver esas órdenes), una alerta si algún
 * evento va atrasado y los próximos eventos con su avance. Se refresca solo cada 30 s.
 */
@Composable
internal fun HoyPantalla(
    hoy: Carga<HoyAdmin>,
    ritmo: Carga<List<RitmoEvento>>,
    eventos: List<EventoLista>,
    scroll: ScrollState,
    nombre: String?,
    organizacion: String?,
    onAbrirEvento: (String) -> Unit,
    onVerEventos: () -> Unit,
    onVerOrdenesDeHoy: () -> Unit,
    onBuscar: () -> Unit,
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    PullTodo(
        refrescando = hoy.refrescando || ritmo.refrescando,
        alJalar = {
            scope.launch {
                coroutineScope {
                    launch { hoy.cargar(conIndicador = true) }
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
                .padding(top = Esp.M, bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            EncabezadoHoy(hoy, nombre, organizacion, onBuscar)

            val falloHoy = hoy.estado as? EstadoCarga.Fallo
            val falloRitmo = ritmo.estado as? EstadoCarga.Fallo
            if (falloHoy != null && falloRitmo != null) {
                // Si todo falló por lo mismo, un solo aviso y un solo «Reintentar».
                EstadoError(
                    error = falloHoy.error,
                    alReintentar = {
                        scope.launch {
                            coroutineScope {
                                launch { hoy.cargar(conIndicador = true) }
                                launch { ritmo.cargar(conIndicador = true) }
                            }
                        }
                    },
                )
            } else {
                CargaVista(
                    carga = hoy,
                    alReintentar = { scope.launch { hoy.cargar(conIndicador = true) } },
                    esqueleto = { EsqueletoHero() },
                ) { d -> TarjetaVendidoHoy(d, onVerOrdenesDeHoy) }

                CargaVista(
                    carga = ritmo,
                    alReintentar = { scope.launch { ritmo.cargar(conIndicador = true) } },
                    esqueleto = { EsqueletoProximos() },
                ) { lista ->
                    val ahora = System.currentTimeMillis()
                    val vistos = eventosDeRitmo(lista.filter { !it.terminado }, eventos)
                    val alertas = eventosEnAlerta(lista)
                    if (alertas.isNotEmpty()) {
                        val peor = alertas.first()
                        AlertaDeRitmo(
                            peor = vistos.firstOrNull { it.id == peor.id },
                            ritmo = peor,
                            otras = alertas.size - 1,
                            onAbrir = onAbrirEvento,
                        )
                    }
                    ProximosEventos(vistos, ahora, onAbrirEvento, onVerEventos)
                }
            }
        }
    }
}

/** El logo de la marca: la B dorada de la pantalla de entrada sobre negro. */
@Composable
private fun LogoMarca() {
    Box(
        Modifier.size(48.dp).background(Color(0xFF000000), RoundedCornerShape(Radio.Campo)),
        contentAlignment = Alignment.Center,
    ) { Cifra("B", 28.sp, Marca.DoradoSuave, peso = FontWeight.ExtraBold) }
}

@Composable
private fun EncabezadoHoy(hoy: Carga<HoyAdmin>, nombre: String?, organizacion: String?, onBuscar: () -> Unit) {
    val piel = LocalPiel.current
    val primerNombre = nombre?.trim()?.substringBefore(' ')?.takeIf { it.isNotBlank() }
    val fecha = FormatoEquipo.fechaLargaMx(System.currentTimeMillis())
    // Con letra grande la fecha y la empresa van en dos renglones: así no queda un «·» colgando al final.
    val letraGrande = LocalDensity.current.fontScale > 1.15f
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        LogoMarca()
        Spacer(Modifier.width(Esp.S + 4.dp))
        Column(Modifier.weight(1f)) {
            Cifra(
                if (primerNombre != null) "Hola, $primerNombre" else "Hoy",
                28.sp,
                piel.tinta,
                peso = FontWeight.SemiBold,
            )
            val partes = listOfNotNull(fecha.replaceFirstChar { it.uppercase() }, organizacion)
            if (letraGrande) {
                partes.forEach { Texto(it, color = piel.tintaSuave, tam = 14.sp, maxLineas = 2) }
            } else {
                Texto(partes.joinToString(" · "), color = piel.tintaSuave, tam = 14.sp, maxLineas = 2)
            }
        }
        BotonDeIcono(Icons.Outlined.Search, "Buscar una orden, boleto o persona", onBuscar)
    }
    val e = hoy.estado
    if (e is EstadoCarga.Listo) {
        val sinSenal = e.aviso != null
        val color = if (sinSenal) piel.aviso else piel.exito
        Row(
            Modifier.background(color.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = Esp.S + 4.dp, vertical = Esp.Mini),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(8.dp).background(color, CircleShape))
            Spacer(Modifier.width(Esp.S - 2.dp))
            Texto(
                if (sinSenal) "Sin señal · ${FormatoEquipo.horaLocal(e.actualizadoMs)}"
                else "En vivo · ${FormatoEquipo.horaLocal(e.actualizadoMs)}",
                tam = 12.sp,
                color = colorDeTextoSobreTinte(color, piel.oscura),
                peso = FontWeight.SemiBold,
                tabular = true,
            )
        }
    }
}

/** La tarjeta negra: «Vendido hoy» (toca para ver esas órdenes), boletos, comparación a la misma hora y las 24 horas. */
@Composable
private fun TarjetaVendidoHoy(d: HoyAdmin, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val apagado = piel.sobreDestacado.copy(alpha = 0.72f)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(forma)
            .background(piel.destacado, forma)
            .clickable(role = Role.Button, onClickLabel = "Ver las órdenes de hoy", onClick = onClick)
            .padding(Esp.L),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Texto("Vendido hoy", color = OroHoy, tam = 14.sp, peso = FontWeight.SemiBold)
            Verlo("Ver órdenes", OroHoy)
        }
        Cifra(FormatoEquipo.pesos(d.ventasHoy), 48.sp, Color.White, Modifier.padding(top = Esp.Mini))
        Texto(
            "${FormatoEquipo.boletos(d.boletosHoy)} · ${cuantos(d.ordenesHoy, "orden", "órdenes")}",
            color = piel.sobreDestacado,
            peso = FontWeight.Medium,
            tabular = true,
            modifier = Modifier.padding(top = Esp.Mini),
        )
        Spacer(Modifier.height(Esp.S))
        if (d.ventasHoy <= 0.0) {
            Texto("Todavía no hay ventas hoy", color = apagado, tam = 14.sp)
        }
        lineasDeComparacion(d).forEachIndexed { i, l ->
            Texto(
                l.texto,
                color = when (l.tono) {
                    Tono.SUBE -> Marca.Exito
                    Tono.BAJA -> Marca.Peligro
                    Tono.NEUTRO -> apagado
                },
                peso = if (l.tono == Tono.NEUTRO) FontWeight.Normal else FontWeight.SemiBold,
                tam = 14.sp,
                tabular = true,
                modifier = Modifier.padding(top = if (i == 0) 0.dp else 2.dp),
            )
        }
        Spacer(Modifier.height(Esp.M))
        BarrasPorHora(
            valores = d.ventasPorHora,
            horaActual = d.horaActual,
            color = OroHoy,
            pista = piel.sobreDestacado.copy(alpha = 0.22f),
            modifier = Modifier.height(64.dp),
        )
        Spacer(Modifier.height(Esp.S))
        // El eje es fijo: 24 horas, de la medianoche a las 11 de la noche.
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            listOf("12 a. m.", "6 a. m.", "12 p. m.", "6 p. m.", "11 p. m.").forEach {
                Texto(it, color = apagado, tam = 12.sp, maxLineas = 1)
            }
        }
    }
}

/** Alerta ámbar: el evento que más se atrasó, y cuántos más van igual. Dice «Ver» para que se sepa que se toca. */
@Composable
private fun AlertaDeRitmo(peor: EventoVista?, ritmo: RitmoEvento, otras: Int, onAbrir: (String) -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val titulo = peor?.titulo ?: ritmo.titulo
    val real = peor?.porcentaje ?: FormatoEquipo.porcentaje(ritmo.ritmoReal * 100.0)
    val esperado = FormatoEquipo.porcentaje(ritmo.ritmoEsperado * 100.0)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(forma)
            .background(piel.aviso.copy(alpha = 0.14f), forma)
            .border(1.dp, piel.aviso, forma)
            .clickable(role = Role.Button) { onAbrir(ritmo.id) }
            .heightIn(min = 72.dp)
            .padding(Esp.M),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = colorDeTextoSobreTinte(piel.aviso, piel.oscura), modifier = Modifier.size(28.dp))
        Spacer(Modifier.width(Esp.S + 4.dp))
        Column(Modifier.weight(1f)) {
            Texto(
                if (ritmo.riesgo == mx.boletera.mobile.data.Riesgo.CRITICO) "$titulo va muy atrasado" else "$titulo va atrasado",
                peso = FontWeight.Bold,
                maxLineas = 2,
            )
            Texto(
                "Lleva ${FormatoEquipo.pctTexto(real)} vendido y por la fecha debería ir en ${FormatoEquipo.pctTexto(esperado)}." +
                    if (otras > 0) " Y $otras más van igual." else "",
                tam = 14.sp,
                tabular = true,
            )
        }
        Spacer(Modifier.width(Esp.S))
        Verlo("Ver", colorDeTextoSobreTinte(piel.aviso, piel.oscura))
    }
}

@Composable
private fun ProximosEventos(
    lista: List<EventoVista>,
    ahora: Long,
    onAbrir: (String) -> Unit,
    onVerTodos: () -> Unit,
) {
    val piel = LocalPiel.current
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        TituloSeccion("Próximos eventos") {
            if (lista.isNotEmpty()) {
                Texto(
                    "Ver todos",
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
        if (lista.isEmpty()) {
            Carta {
                EstadoVacio(
                    icono = Icons.Outlined.Event,
                    titulo = "Sin eventos próximos",
                    frase = "Cuando publiques uno, aquí verás cómo va su venta.",
                    color = MoradoEventos,
                )
            }
        } else {
            Texto(
                "La raya en la barra es hasta dónde debería ir por la fecha.",
                tam = 14.sp,
                color = piel.tintaSuave,
            )
            lista.take(5).forEach { e ->
                TarjetaEvento(e, ahora, mostrarLugar = false) { onAbrir(e.id) }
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
