package mx.boletera.mobile.ui.admin

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminOperacionApi
import mx.boletera.mobile.data.EstadoDeCuenta
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.nombreArchivoAnalitica
import mx.boletera.mobile.data.nombreArchivoEstadoDeCuenta
import mx.boletera.mobile.data.nombreArchivoVentas
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.promotor.compartirCsv
import mx.boletera.mobile.ui.promotor.guardarCsv

/**
 * Baja un archivo y abre la hoja de compartir. Devuelve un aviso si no hay a dónde mandarlo (el archivo queda en el
 * teléfono y se dice dónde); si el servidor falla, la excepción sube a [AccionEnHoja] y se explica en pantalla.
 */
internal suspend fun bajarYCompartir(contexto: Context, nombre: String, traer: suspend () -> ByteArray): String? {
    val archivo = guardarCsv(contexto, nombre, traer())
    return if (compartirCsv(contexto, archivo)) null else "No hay una app para mandar el archivo. Quedó en ${archivo.dondeQuedo}."
}

// ───────────────────────── M5 · Estado de cuenta del promotor ─────────────────────────

/**
 * El estado de cuenta de un evento: lo que le toca al promotor, de dónde sale y cuándo se libera la reserva. El
 * botón de abajo baja el CSV y abre «Compartir», para mandarlo por correo o WhatsApp sin pasar por una computadora.
 */
@Composable
internal fun HojaEstadoDeCuenta(
    ops: AdminOperacionApi,
    eventoId: String,
    eventoTitulo: String,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("cuenta-$eventoId", 0L, alSinSesion) { ops.estadoDeCuenta(eventoId) }
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    var nota by remember { mutableStateOf<String?>(null) }
    val listo = carga.estado is EstadoCarga.Listo

    HojaDeGestion(
        titulo = "Estado de cuenta",
        subtitulo = eventoTitulo,
        onCerrar = onCerrar,
        fija = if (listo) {
            {
                MensajesDeAccion(accion)
                nota?.let { Texto(it, tam = 14.sp, color = LocalPiel.current.aviso, modifier = Modifier.padding(bottom = Esp.S)) }
                BotonBT(
                    "Compartir el estado de cuenta",
                    {
                        nota = null
                        alcance.launch {
                            accion.correr(null) {
                                nota = bajarYCompartir(contexto, nombreArchivoEstadoDeCuenta(eventoTitulo, System.currentTimeMillis())) {
                                    ops.estadoDeCuentaCsv(eventoId)
                                }
                            }
                        }
                    },
                    icono = Ph.Export,
                    cargando = accion.trabajando,
                    habilitado = !accion.trabajando,
                )
            }
        } else null,
    ) {
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = {
                Esqueleto(Modifier.fillMaxWidth().height(160.dp), RoundedCornerShape(Radio.Tarjeta), oscuro = true)
                Esqueleto(Modifier.fillMaxWidth().height(200.dp), RoundedCornerShape(Radio.Tarjeta))
            },
        ) { e -> ContenidoDeEstadoDeCuenta(e) }
    }
}

@Composable
private fun ContenidoDeEstadoDeCuenta(e: EstadoDeCuenta) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Column(Modifier.fillMaxWidth().background(piel.destacado, forma).padding(Esp.L)) {
        Texto("Neto del promotor", tam = 14.sp, color = Marca.DoradoSuave, peso = FontWeight.SemiBold)
        Cifra(FormatoEquipo.pesos(e.neto, 0), 40.sp, Color.White, Modifier.padding(top = Esp.Mini))
        Texto(
            "Cobrado ${FormatoEquipo.pesos(e.bruto, 0)} · ${FormatoEquipo.boletos(e.boletosVendidos)}",
            tam = 14.sp,
            color = piel.sobreDestacado,
            tabular = true,
            modifier = Modifier.padding(top = Esp.Mini),
        )
    }
    val renglones = e.queSuman
    if (renglones.isNotEmpty()) {
        Carta {
            Texto("De dónde sale", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold, modifier = Modifier.padding(bottom = Esp.Mini))
            renglones.forEachIndexed { i, r ->
                if (i > 0) Divisor()
                FilaDato(
                    r.etiqueta + (r.cantidad?.let { " ($it)" } ?: ""),
                    FormatoEquipo.pesos(r.importe),
                    fuerte = i == renglones.lastIndex,
                )
            }
        }
    }
    if (e.zonas.isNotEmpty()) {
        Carta {
            Texto("Por zona", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold, modifier = Modifier.padding(bottom = Esp.Mini))
            e.zonas.take(6).forEach { z ->
                FilaDato("${z.zona} · ${FormatoEquipo.boletos(z.boletos)}", FormatoEquipo.pesos(z.importe))
            }
            if (e.zonas.size > 6) Texto("y ${e.zonas.size - 6} más en el archivo", tam = 14.sp, color = piel.tintaSuave)
        }
    }
    if (e.reserva > 0.0) {
        val libera = FormatoEquipo.fechaEvento24(e.reservaSeLibera)
        Texto(
            "Reserva retenida: ${FormatoEquipo.pesos(e.reserva)}" + if (libera.isNotBlank()) ". Se libera el $libera." else ".",
            tam = 14.sp,
            color = piel.tintaSuave,
        )
    }
    if (e.cortesias > 0) Texto("Cortesías: ${FormatoEquipo.entero(e.cortesias)}. No suman al neto.", tam = 14.sp, color = piel.tintaSuave)
    Spacer(Modifier.height(Esp.Mini))
}

// ───────────────────────── M8 · Exportar ─────────────────────────

/** Tres archivos del evento para bajar y compartir: ventas, estado de cuenta y analítica. Una fila, un archivo. */
@Composable
internal fun HojaExportar(
    ops: AdminOperacionApi,
    eventoId: String,
    eventoTitulo: String,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
    /** La analítica es de «metrics» (Admin): al Promotor no se le ofrece. */
    conAnalitica: Boolean = true,
) {
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    var bajando by remember { mutableStateOf<String?>(null) }
    var nota by remember { mutableStateOf<String?>(null) }

    fun bajar(clave: String, nombre: String, traer: suspend () -> ByteArray) {
        if (accion.trabajando) return
        nota = null
        bajando = clave
        alcance.launch {
            accion.correr(null) { nota = bajarYCompartir(contexto, nombre, traer) }
            bajando = null
        }
    }

    HojaDeGestion("Exportar", eventoTitulo, onCerrar) {
        val ahora = System.currentTimeMillis()
        V4GrupoAdmin(
            filas = listOf(
                DatosFila(
                    "Ventas",
                    icono = Ph.Receipt,
                    subtitulo = "Una fila por orden, para Excel",
                    valor = if (bajando == "ventas") "Bajando…" else null,
                    chevron = bajando != "ventas",
                    onClick = { bajar("ventas", nombreArchivoVentas(eventoTitulo, ahora)) { ops.ventasCsv(eventoId) } },
                ),
                DatosFila(
                    "Estado de cuenta",
                    icono = Ph.FileText,
                    subtitulo = "Lo que le toca al promotor",
                    valor = if (bajando == "cuenta") "Bajando…" else null,
                    chevron = bajando != "cuenta",
                    onClick = { bajar("cuenta", nombreArchivoEstadoDeCuenta(eventoTitulo, ahora)) { ops.estadoDeCuentaCsv(eventoId) } },
                ),
            ) + if (conAnalitica) listOf(
                DatosFila(
                    "Analítica",
                    icono = Ph.ChartLineUp,
                    subtitulo = "Ventas por día y por canal",
                    valor = if (bajando == "analitica") "Bajando…" else null,
                    chevron = bajando != "analitica",
                    onClick = { bajar("analitica", nombreArchivoAnalitica(eventoTitulo, ahora)) { ops.analiticaCsv(eventoId) } },
                ),
            ) else emptyList(),
        )
        MensajesDeAccion(accion)
        nota?.let { Texto(it, tam = 14.sp, color = LocalPiel.current.aviso) }
    }
}
