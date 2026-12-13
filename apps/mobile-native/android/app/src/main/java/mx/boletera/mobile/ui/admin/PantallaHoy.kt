package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HoyAdmin
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.eventosEnAlerta
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca

private val OroHoy = Marca.Dorado

/**
 * Hoy: lo primero que ve el admin. Lo vendido hoy en grande, una alerta si algún evento
 * va abajo de su meta y los próximos eventos con su avance. Se refresca solo cada 30 s.
 */
@Composable
internal fun HoyPantalla(
    hoy: Carga<HoyAdmin>,
    ritmo: Carga<List<RitmoEvento>>,
    nombre: String?,
    organizacion: String?,
    onAbrirEvento: (String) -> Unit,
    onVerEventos: () -> Unit,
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
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            EncabezadoHoy(hoy, nombre, organizacion)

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
                ) { d -> TarjetaVendidoHoy(d) }

                CargaVista(
                    carga = ritmo,
                    alReintentar = { scope.launch { ritmo.cargar(conIndicador = true) } },
                    esqueleto = { EsqueletoProximos() },
                ) { lista ->
                    val alertas = eventosEnAlerta(lista)
                    if (alertas.isNotEmpty()) AlertaDeRitmo(alertas, onAbrirEvento)
                    ProximosEventos(lista.filter { !it.terminado }, onAbrirEvento, onVerEventos)
                }
            }
        }
    }
}

@Composable
private fun EncabezadoHoy(hoy: Carga<HoyAdmin>, nombre: String?, organizacion: String?) {
    val piel = LocalPiel.current
    val primerNombre = nombre?.trim()?.substringBefore(' ')?.takeIf { it.isNotBlank() }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Cifra(
                if (primerNombre != null) "HOLA, ${primerNombre.uppercase()}" else "HOY",
                28.sp,
                piel.tinta,
                peso = FontWeight.SemiBold,
            )
            organizacion?.let { Texto(it, color = piel.tintaSuave, tam = 14.sp, maxLineas = 1) }
        }
        val e = hoy.estado
        if (e is EstadoCarga.Listo) {
            val sinSenal = e.aviso != null
            val color = if (sinSenal) piel.aviso else piel.exito
            Row(
                Modifier
                    .background(color.copy(alpha = 0.14f), RoundedCornerShape(50))
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(8.dp).background(color, CircleShape))
                Spacer(Modifier.width(6.dp))
                Texto(
                    if (sinSenal) "Sin señal · ${FormatoEquipo.horaLocal(e.actualizadoMs)}"
                    else "En vivo · ${FormatoEquipo.horaLocal(e.actualizadoMs)}",
                    tam = 12.sp,
                    color = color,
                    peso = FontWeight.SemiBold,
                    tabular = true,
                )
            }
        }
    }
}

/** La tarjeta negra: «Vendido hoy», boletos, comparación con ayer y las ventas hora por hora. */
@Composable
private fun TarjetaVendidoHoy(d: HoyAdmin) {
    val piel = LocalPiel.current
    val sube = (d.variacionVentas ?: 0.0) >= 0.0
    val colorVariacion = if (sube) Marca.Exito else Marca.Peligro
    Column(
        Modifier
            .fillMaxWidth()
            .background(piel.destacado, RoundedCornerShape(24.dp))
            .padding(20.dp),
    ) {
        Texto("Vendido hoy", color = OroHoy, tam = 14.sp, peso = FontWeight.SemiBold)
        Cifra(FormatoEquipo.pesos(d.ventasHoy), 46.sp, Color.White, Modifier.padding(top = 2.dp))
        Spacer(Modifier.height(4.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Texto(
                FormatoEquipo.boletos(d.boletosHoy),
                color = piel.sobreDestacado,
                peso = FontWeight.Medium,
                tabular = true,
            )
            Spacer(Modifier.width(10.dp))
            val variacion = FormatoEquipo.variacion(d.variacionVentas)
            if (variacion != null) {
                Texto(
                    "$variacion vs. ayer",
                    color = colorVariacion,
                    peso = FontWeight.SemiBold,
                    tam = 14.sp,
                    tabular = true,
                )
            } else {
                Texto("Ayer sin ventas", color = Marca.TintaSuave, tam = 14.sp)
            }
        }
        if (d.ventasAyer > 0.0) {
            Texto(
                "Ayer, día completo: ${FormatoEquipo.pesos(d.ventasAyer)}",
                color = Marca.TintaSuave,
                tam = 13.sp,
                tabular = true,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
        Spacer(Modifier.height(18.dp))
        val horas = d.ventasPorHora.take((d.horaActual + 1).coerceIn(1, 24))
        Box(Modifier.fillMaxWidth().height(64.dp), contentAlignment = Alignment.Center) {
            MiniBarras(
                valores = horas,
                color = OroHoy,
                pista = Color(0xFF2B2B2B),
                modifier = Modifier.fillMaxSize(),
            )
            if (!d.hayVentasEnLaGrafica) {
                Texto("Todavía no hay ventas hoy", color = Marca.TintaSuave, tam = 13.sp, alineacion = TextAlign.Center)
            }
        }
        Spacer(Modifier.height(6.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Texto("12 a. m.", color = Marca.TintaSuave, tam = 12.sp)
            Texto("ahora", color = Marca.TintaSuave, tam = 12.sp)
        }
    }
}

/** Alerta ámbar: el evento que más se atrasó, y cuántos más van igual. */
@Composable
private fun AlertaDeRitmo(alertas: List<RitmoEvento>, onAbrir: (String) -> Unit) {
    val piel = LocalPiel.current
    val peor = alertas.first()
    val forma = RoundedCornerShape(18.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .background(Color(0xFFFFF1D6), forma)
            .border(1.dp, piel.aviso, forma)
            .clickable(role = Role.Button) { onAbrir(peor.id) }
            .heightIn(min = 72.dp)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = piel.aviso, modifier = Modifier.size(28.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Texto(
                if (peor.riesgo == Riesgo.CRITICO) "${peor.titulo} va muy abajo de su meta"
                else "${peor.titulo} va abajo de su meta",
                peso = FontWeight.Bold,
                color = Color(0xFF3D2A00),
                maxLineas = 2,
            )
            Texto(
                "Lleva ${(peor.ritmoReal * 100).toInt()} % del aforo vendido y por la fecha " +
                    "debería ir en ${(peor.ritmoEsperado * 100).toInt()} %." +
                    if (alertas.size > 1) " Y ${alertas.size - 1} más van igual." else "",
                tam = 14.sp,
                color = Color(0xFF5A4000),
                tabular = true,
            )
        }
    }
}

@Composable
private fun ProximosEventos(
    lista: List<RitmoEvento>,
    onAbrir: (String) -> Unit,
    onVerTodos: () -> Unit,
) {
    val piel = LocalPiel.current
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        TituloSeccion("Próximos eventos") {
            if (lista.isNotEmpty()) {
                Texto(
                    "Ver todos",
                    color = piel.tinta,
                    peso = FontWeight.SemiBold,
                    modifier = Modifier
                        .clickable(role = Role.Button, onClick = onVerTodos)
                        .heightIn(min = 48.dp)
                        .wrapContentHeight(Alignment.CenterVertically)
                        .padding(horizontal = 4.dp),
                )
            }
        }
        if (lista.isEmpty()) {
            Carta {
                EstadoVacio(
                    icono = Icons.Outlined.Event,
                    titulo = "Sin eventos próximos",
                    frase = "Cuando publiques uno, aquí verás cómo va su venta.",
                    color = Color(0xFF7A4FD0),
                )
            }
        } else {
            Carta(relleno = PaddingValues(vertical = 4.dp)) {
                lista.take(5).forEachIndexed { i, e ->
                    if (i > 0) Divisor(Modifier.padding(horizontal = 16.dp))
                    FilaRitmo(e) { onAbrir(e.id) }
                }
            }
        }
    }
}

@Composable
private fun FilaRitmo(e: RitmoEvento, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val color = when (e.riesgo) {
        Riesgo.AL_CORRIENTE -> piel.exito
        Riesgo.VIGILAR -> piel.aviso
        Riesgo.EN_RIESGO, Riesgo.CRITICO -> piel.peligro
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 76.dp)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Texto(e.titulo, tam = 16.sp, peso = FontWeight.SemiBold, maxLineas = 1)
                Texto(
                    listOf(FormatoEquipo.fechaEvento(e.empieza), FormatoEquipo.cuandoEmpieza(e.diasParaEvento))
                        .filter { it.isNotBlank() }.joinToString(" · "),
                    tam = 13.sp,
                    color = piel.tintaSuave,
                    maxLineas = 1,
                )
            }
            Spacer(Modifier.width(12.dp))
            Cifra("${e.ocupacionPct.toInt()} %", 22.sp, color)
        }
        BarraAvance(e.avance, color)
    }
}

@Composable
private fun EsqueletoHero() {
    Esqueleto(Modifier.fillMaxWidth().height(220.dp), RoundedCornerShape(24.dp), oscuro = true)
}

@Composable
private fun EsqueletoProximos() {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Esqueleto(Modifier.width(180.dp).height(24.dp))
        repeat(3) { Esqueleto(Modifier.fillMaxWidth().height(76.dp), RoundedCornerShape(16.dp)) }
    }
}
