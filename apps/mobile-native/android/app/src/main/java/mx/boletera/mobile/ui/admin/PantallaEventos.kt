package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.etiquetaEstadoEvento
import mx.boletera.mobile.data.separarProximos
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca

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

// ───────────────────────── Lista de eventos ─────────────────────────

@Composable
internal fun EventosPantalla(eventos: Carga<List<EventoLista>>, onAbrir: (String) -> Unit) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    PullTodo(
        refrescando = eventos.refrescando,
        alJalar = { scope.launch { eventos.cargar(conIndicador = true) } },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .background(piel.fondo)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Cifra("EVENTOS", 28.sp, piel.tinta, peso = FontWeight.SemiBold)
            CargaVista(
                carga = eventos,
                alReintentar = { scope.launch { eventos.cargar(conIndicador = true) } },
                esqueleto = { EsqueletoLista() },
            ) { lista ->
                if (lista.isEmpty()) {
                    Carta {
                        EstadoVacio(
                            icono = Icons.Outlined.Event,
                            titulo = "Aún no hay eventos",
                            frase = "Crea tu primer evento desde el panel web y aquí verás su venta en vivo.",
                            color = MoradoEventos,
                        )
                    }
                } else {
                    val (proximos, pasados) = remember(lista) { separarProximos(lista, System.currentTimeMillis()) }
                    if (proximos.isNotEmpty()) {
                        Texto("Próximos", color = piel.tintaSuave, peso = FontWeight.SemiBold)
                        Carta(relleno = PaddingValues(vertical = 4.dp)) {
                            proximos.forEachIndexed { i, e ->
                                if (i > 0) Divisor(Modifier.padding(horizontal = 16.dp))
                                FilaEvento(e) { onAbrir(e.id) }
                            }
                        }
                    }
                    if (pasados.isNotEmpty()) {
                        Texto(
                            "Pasados",
                            color = piel.tintaSuave,
                            peso = FontWeight.SemiBold,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                        Carta(relleno = PaddingValues(vertical = 4.dp)) {
                            pasados.forEachIndexed { i, e ->
                                if (i > 0) Divisor(Modifier.padding(horizontal = 16.dp))
                                FilaEvento(e) { onAbrir(e.id) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FilaEvento(e: EventoLista, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val diaMes = FormatoEquipo.diaYMes(e.empieza)
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 88.dp)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(
            Modifier
                .size(56.dp)
                .background(MoradoEventos.copy(alpha = 0.12f), RoundedCornerShape(14.dp)),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Cifra(diaMes?.first ?: "–", 22.sp, MoradoEventos)
            Texto(diaMes?.second ?: "", tam = 11.sp, color = MoradoEventos, peso = FontWeight.Bold)
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Texto(e.titulo, tam = 16.sp, peso = FontWeight.SemiBold, maxLineas = 1)
            Texto(
                e.lugar.ifBlank { "Sin sede" },
                tam = 13.sp,
                color = piel.tintaSuave,
                maxLineas = 1,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                BarraAvance(e.avance, MoradoEventos, Modifier.weight(1f), alto = 6.dp)
                Spacer(Modifier.width(10.dp))
                Texto(
                    "${FormatoEquipo.entero(e.vendidos)} / ${FormatoEquipo.entero(e.capacidad)} · ${e.porcentaje} %",
                    tam = 12.sp,
                    color = piel.tintaSuave,
                    maxLineas = 1,
                    tabular = true,
                )
            }
        }
        if (e.estado != "SCHEDULED") {
            Spacer(Modifier.width(10.dp))
            Etiquetita(etiquetaEstadoEvento(e.estado), colorDeEstado(e.estado))
        }
    }
}

@Composable
private fun EsqueletoLista() {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        repeat(4) { Esqueleto(Modifier.fillMaxWidth().height(88.dp), RoundedCornerShape(16.dp)) }
    }
}

// ───────────────────────── Detalle de un evento ─────────────────────────

/**
 * Detalle: lo cobrado, zonas, ventas por día y el bloque interno (cargos y comisión).
 * Se refresca solo cada 30 s mientras está abierto.
 */
@Composable
internal fun EventoDetalle(resumen: Carga<ResumenEvento>, tituloMientrasCarga: String?, onVolver: () -> Unit) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    PullTodo(
        refrescando = resumen.refrescando,
        alJalar = { scope.launch { resumen.cargar(conIndicador = true) } },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .background(piel.fondo)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onVolver, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver a eventos", tint = piel.tinta)
                }
                Texto("Eventos", color = piel.tintaSuave, peso = FontWeight.Medium)
            }
            CargaVista(
                carga = resumen,
                alReintentar = { scope.launch { resumen.cargar(conIndicador = true) } },
                esqueleto = {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        if (tituloMientrasCarga != null) {
                            Cifra(tituloMientrasCarga.uppercase(), 30.sp, piel.tinta, peso = FontWeight.SemiBold)
                        }
                        Esqueleto(Modifier.fillMaxWidth().height(180.dp), RoundedCornerShape(24.dp), oscuro = true)
                        Esqueleto(Modifier.fillMaxWidth().height(160.dp), RoundedCornerShape(20.dp))
                        Esqueleto(Modifier.fillMaxWidth().height(160.dp), RoundedCornerShape(20.dp))
                    }
                },
            ) { r -> ContenidoDetalle(r) }
        }
    }
}

@Composable
private fun ContenidoDetalle(r: ResumenEvento) {
    val piel = LocalPiel.current
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        // Encabezado
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Cifra(r.titulo.uppercase(), 30.sp, piel.tinta, peso = FontWeight.SemiBold)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Etiquetita(etiquetaEstadoEvento(r.estado), colorDeEstado(r.estado))
                Spacer(Modifier.width(10.dp))
                Texto(FormatoEquipo.fechaEvento(r.empieza), color = piel.tintaSuave, tam = 14.sp, maxLineas = 1)
            }
            if (r.lugar.isNotBlank()) Texto(r.lugar, color = piel.tintaSuave, tam = 14.sp)
        }

        // Tarjeta negra con lo cobrado por los boletos
        val t = r.totales
        Column(
            Modifier
                .fillMaxWidth()
                .background(piel.destacado, RoundedCornerShape(24.dp))
                .padding(20.dp),
        ) {
            Texto("Ingreso de boletos", color = Marca.Dorado, tam = 14.sp, peso = FontWeight.SemiBold)
            Cifra(FormatoEquipo.pesos(t.ingresoBoletos), 40.sp, Color.White)
            Spacer(Modifier.height(10.dp))
            BarraAvance(
                avance = if (t.capacidad > 0) t.vendidos.toFloat() / t.capacidad else 0f,
                color = Marca.Dorado,
                pista = Color(0xFF2B2B2B),
                alto = 10.dp,
            )
            Spacer(Modifier.height(8.dp))
            Texto(
                "${FormatoEquipo.entero(t.vendidos)} de ${FormatoEquipo.entero(t.capacidad)} boletos · ${t.porcentajeVendido} %",
                color = Marca.Tinta,
                peso = FontWeight.Medium,
                tabular = true,
            )
            Texto(
                "Disponibles ${FormatoEquipo.entero(t.disponibles)} · Apartados ${FormatoEquipo.entero(t.retenidos)} · " +
                    "Órdenes ${FormatoEquipo.entero(t.ordenes)}",
                color = Marca.TintaSuave,
                tam = 13.sp,
                tabular = true,
            )
        }

        // Zonas
        Texto("Zonas", peso = FontWeight.SemiBold, tam = 17.sp)
        if (r.zonas.isEmpty()) {
            Carta {
                Texto("Este evento todavía no tiene zonas a la venta.", color = piel.tintaSuave)
            }
        } else {
            Carta {
                r.zonas.forEachIndexed { i, z ->
                    if (i > 0) Divisor(Modifier.padding(vertical = 12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Texto(z.nombre, peso = FontWeight.SemiBold, tam = 16.sp, maxLineas = 1)
                            Texto(
                                "${FormatoEquipo.pesos(z.precio)} c/u · ${FormatoEquipo.entero(z.disponibles)} libres",
                                color = piel.tintaSuave,
                                tam = 13.sp,
                                tabular = true,
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Texto(
                            FormatoEquipo.pesos(z.ingreso),
                            peso = FontWeight.Bold,
                            tabular = true,
                            maxLineas = 1,
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    BarraAvance(z.avance, MoradoEventos)
                    Spacer(Modifier.height(4.dp))
                    Texto(
                        "${FormatoEquipo.entero(z.vendidos)} de ${FormatoEquipo.entero(z.capacidad)} vendidos",
                        color = piel.tintaSuave,
                        tam = 12.sp,
                        tabular = true,
                    )
                }
            }
        }

        // Ventas por día
        Texto("Ventas por día", peso = FontWeight.SemiBold, tam = 17.sp)
        VentasPorDia(r, MoradoEventos)

        // Lo que solo ve el equipo
        r.interno?.let { i ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.Lock, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Texto("Solo para el equipo", peso = FontWeight.SemiBold, tam = 17.sp)
            }
            Carta {
                FilaDato("Cobrado al público", FormatoEquipo.pesos(i.cobrado, 2))
                FilaDato("Ingreso de boletos", FormatoEquipo.pesos(i.ingresoBoletos, 2))
                FilaDato("Cargos por servicio", FormatoEquipo.pesos(i.cargosPorServicio, 2))
                FilaDato("Comisión", FormatoEquipo.pesos(i.comision, 2))
                FilaDato("Impuestos", FormatoEquipo.pesos(i.impuestos, 2))
                FilaDato("Descuentos", FormatoEquipo.pesos(i.descuentos, 2))
                Divisor(Modifier.padding(vertical = 6.dp))
                FilaDato("Nuestro margen", FormatoEquipo.pesos(i.margenNuestro, 2), fuerte = true)
                FilaDato("Neto del promotor", FormatoEquipo.pesos(i.netoPromotor, 2), fuerte = true)
            }
        }
        Spacer(Modifier.height(8.dp))
    }
}

/** Barritas de los últimos 14 días y el detalle de los últimos 7. Lo usan admin y promotor. */
@Composable
internal fun VentasPorDia(r: ResumenEvento, colorBarras: Color) {
    val piel = LocalPiel.current
    if (r.dias.isEmpty()) {
        Carta { Texto("Aún no hay ventas en los últimos 60 días.", color = piel.tintaSuave) }
        return
    }
    val ultimos = r.dias.takeLast(14)
    Carta {
        MiniBarras(
            valores = ultimos.map { it.ingreso },
            color = colorBarras,
            pista = piel.borde,
            modifier = Modifier.height(72.dp),
            destacarUltima = true,
        )
        Spacer(Modifier.height(6.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Texto(FormatoEquipo.diaCorto(ultimos.first().dia), color = piel.tintaSuave, tam = 12.sp)
            Texto(FormatoEquipo.diaCorto(ultimos.last().dia), color = piel.tintaSuave, tam = 12.sp)
        }
        Spacer(Modifier.height(8.dp))
        r.dias.takeLast(7).reversed().forEach { d ->
            Row(
                Modifier.fillMaxWidth().heightIn(min = 44.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Texto(FormatoEquipo.diaCorto(d.dia), peso = FontWeight.Medium)
                    Texto(FormatoEquipo.boletos(d.boletos), color = piel.tintaSuave, tam = 12.sp, tabular = true)
                }
                Texto(FormatoEquipo.pesos(d.ingreso), peso = FontWeight.Bold, tabular = true, maxLineas = 1)
            }
        }
    }
}
