package mx.boletera.mobile.ui.admin

import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.ui.v4.LocalV4
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.CalendarioDelMes
import mx.boletera.mobile.data.EventoDeCalendario
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.casillasDelMes
import mx.boletera.mobile.data.etiquetaDeDia
import mx.boletera.mobile.data.etiquetaDeEstadoDeEvento
import mx.boletera.mobile.data.mesActualMx
import mx.boletera.mobile.data.mesVecino
import mx.boletera.mobile.data.nombreDeMes
import mx.boletera.mobile.data.tituloDeMes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.v4Desplazable
import mx.boletera.mobile.ui.v4.V4BarraAdmin

/**
 * Calendario de eventos del mes (Admin, Eventos › Calendario): la cuadrícula con un punto por evento, el día elegido con sus
 * eventos y, sin día elegido, la agenda de todo el mes. Tocar un evento abre su detalle. Solo se ve para quien el API deja.
 */
@Composable
internal fun CalendarioPantalla(
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
    onAbrirEvento: (String) -> Unit,
    onVolver: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val ahora = System.currentTimeMillis()
    val (anioHoy, mesHoy) = remember { mesActualMx(ahora) }
    var anio by rememberSaveable { mutableIntStateOf(anioHoy) }
    var mes by rememberSaveable { mutableIntStateOf(mesHoy) }
    var dia by rememberSaveable(anio, mes) { mutableStateOf<String?>(null) }
    val hoy = remember { FormatoEquipo.fechaIsoDelDiaMx(ahora) }
    val carga = rememberCarga("calendario|$anio|$mes", 0L, alSinSesion, recordar = true) { negocio.calendario(anio, mes) }

    Column(Modifier.fillMaxSize().v4FondoDeModulo(LocalV4.current.bg)) {
        V4BarraAdmin("Calendario", onAtras = onVolver)
        PullTodo(refrescando = carga.refrescando, alJalar = { alcance.launch { carga.cargar(conIndicador = true) } }, modifier = Modifier.fillMaxSize()) {
            Column(
                Modifier.fillMaxSize().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.L),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                EncabezadoDeMes(anio, mes, esElActual = anio == anioHoy && mes == mesHoy, onAntes = {
                    mesVecino(anio, mes, -1).let { anio = it.first; mes = it.second }
                }, onDespues = {
                    mesVecino(anio, mes, 1).let { anio = it.first; mes = it.second }
                }, onHoy = { anio = anioHoy; mes = mesHoy })
                CargaVista(
                    carga = carga,
                    alReintentar = { alcance.launch { carga.cargar() } },
                    esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(300.dp), RoundedCornerShape(Radio.Tarjeta)) },
                ) { c ->
                    Cuadricula(c, hoy = hoy, elegido = dia, onElegir = { d -> dia = if (dia == d) null else d })
                    ContenidoDelMes(c, dia, onQuitarDia = { dia = null }, onAbrirEvento = onAbrirEvento)
                }
            }
        }
    }
}

@Composable
private fun EncabezadoDeMes(anio: Int, mes: Int, esElActual: Boolean, onAntes: () -> Unit, onDespues: () -> Unit, onHoy: () -> Unit) {
    val piel = LocalPiel.current
    val titulo = tituloDeMes(anio, mes).replaceFirstChar { it.uppercase() }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        BotonDeIcono(Ph.CaretLeft, "Mes anterior", onAntes)
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.weight(1f)) {
            Cifra(titulo, 24.sp, piel.tinta, peso = FontWeight.SemiBold)
            if (!esElActual) {
                Texto("Volver a este mes", tam = 14.sp, color = piel.acento, peso = FontWeight.SemiBold, modifier = Modifier.clickable(role = Role.Button, onClick = onHoy).heightIn(min = 32.dp).padding(horizontal = Esp.S))
            }
        }
        BotonDeIcono(Ph.CaretRight, "Mes siguiente", onDespues)
    }
}

private val INICIALES_DE_SEMANA = listOf("L", "M", "M", "J", "V", "S", "D")

@Composable
private fun Cuadricula(c: CalendarioDelMes, hoy: String, elegido: String?, onElegir: (String) -> Unit) {
    val piel = LocalPiel.current
    val casillas = remember(c.anio, c.mes) { casillasDelMes(c.anio, c.mes) }
    Carta(relleno = androidx.compose.foundation.layout.PaddingValues(Esp.S)) {
        Row(Modifier.fillMaxWidth()) {
            INICIALES_DE_SEMANA.forEach { l ->
                Texto(l, Modifier.weight(1f), tam = 12.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
            }
        }
        casillas.chunked(7).forEach { semana ->
            Row(Modifier.fillMaxWidth()) {
                semana.forEach { fecha ->
                    if (fecha == null) {
                        Spacer(Modifier.weight(1f).height(48.dp))
                    } else {
                        val n = c.porDia[fecha]?.size ?: 0
                        CasillaDeDia(fecha, n, esHoy = fecha == hoy, elegida = fecha == elegido, modifier = Modifier.weight(1f), onClick = { onElegir(fecha) })
                    }
                }
            }
        }
    }
}

@Composable
private fun CasillaDeDia(fecha: String, eventos: Int, esHoy: Boolean, elegida: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val numero = fecha.takeLast(2).toInt()
    val descripcion = etiquetaDeDia(fecha) + when (eventos) {
        0 -> ", sin eventos"
        1 -> ", 1 evento"
        else -> ", $eventos eventos"
    }
    Column(
        modifier
            .heightIn(min = 48.dp)
            .semantics(mergeDescendants = true) { contentDescription = descripcion }
            .clickable(role = Role.Button, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            Modifier
                .size(34.dp)
                .background(if (elegida) piel.tinta else androidx.compose.ui.graphics.Color.Transparent, CircleShape)
                .let { if (esHoy && !elegida) it.border(1.5.dp, piel.acento, CircleShape) else it },
            contentAlignment = Alignment.Center,
        ) {
            Texto(
                "$numero",
                tam = 14.sp,
                peso = if (eventos > 0 || esHoy) FontWeight.Bold else FontWeight.Normal,
                color = if (elegida) piel.fondo else piel.tinta,
                tabular = true,
            )
        }
        Row(Modifier.height(8.dp), horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
            repeat(minOf(eventos, 3)) { Box(Modifier.size(5.dp).background(piel.acento, CircleShape)) }
        }
    }
}

@Composable
private fun ContenidoDelMes(c: CalendarioDelMes, dia: String?, onQuitarDia: () -> Unit, onAbrirEvento: (String) -> Unit) {
    val piel = LocalPiel.current
    if (dia != null) {
        val eventos = c.porDia[dia].orEmpty().sortedBy { it.hora }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Cifra(etiquetaDeDia(dia), 20.sp, piel.tinta, Modifier.weight(1f))
            Texto("Ver todo el mes", tam = 14.sp, color = piel.acento, peso = FontWeight.SemiBold, modifier = Modifier.clickable(role = Role.Button, onClick = onQuitarDia).heightIn(min = 40.dp).padding(horizontal = Esp.S))
        }
        if (eventos.isEmpty()) {
            Carta { Texto("No hay eventos este día.", color = piel.tintaSuave) }
        } else {
            eventos.forEach { FilaDeEventoDeCalendario(it, onAbrirEvento) }
        }
        return
    }
    if (c.total == 0) {
        EstadoVacio(
            icono = Icons.Outlined.EventBusy,
            titulo = "Sin eventos en ${nombreDeMes(c.mes)}",
            frase = "Cuando programes un evento este mes aparecerá aquí.",
            modulo = "calendario",
        )
        return
    }
    Texto(
        "${cuantos(c.total, "evento", "eventos")} en ${nombreDeMes(c.mes)}. Toca un día para verlo solo.",
        tam = 14.sp,
        color = piel.tintaSuave,
    )
    c.agenda.forEach { (fecha, eventos) ->
        Cifra(etiquetaDeDia(fecha), 18.sp, piel.tinta, Modifier.padding(top = Esp.S))
        eventos.forEach { FilaDeEventoDeCalendario(it, onAbrirEvento) }
    }
}

@Composable
private fun FilaDeEventoDeCalendario(e: EventoDeCalendario, onAbrir: (String) -> Unit) {
    val piel = LocalPiel.current
    Carta(Modifier.clickable(role = Role.Button, onClick = { onAbrir(e.id) })) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f).padding(end = Esp.S)) {
                Texto(e.titulo, peso = FontWeight.SemiBold, maxLineas = 2)
                val partes = listOfNotNull(e.hora.takeIf { it.isNotBlank() }, e.recinto, if (e.aforo > 0) "${FormatoEquipo.entero(e.aforo)} de aforo" else null)
                if (partes.isNotEmpty()) Texto(partes.joinToString(" · "), tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
            }
            Etiquetita(etiquetaDeEstadoDeEvento(e.estado), colorDeEstado(e.estado))
        }
        if (e.tipo == "series") Texto("Evento con varias fechas", tam = 12.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.Mini))
    }
}
