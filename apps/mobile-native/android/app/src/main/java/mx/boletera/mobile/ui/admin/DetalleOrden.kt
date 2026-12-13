package mx.boletera.mobile.ui.admin

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Mail
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.Replay
import androidx.compose.material.icons.outlined.Send
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OrdenAdmin
import mx.boletera.mobile.data.OrdenDetalle
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.etiquetaCanal
import mx.boletera.mobile.data.etiquetaEstadoBoleto
import mx.boletera.mobile.data.etiquetaEstadoOrden
import mx.boletera.mobile.data.etiquetaMetodoPago
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.escribirCorreo

/** Quién puede registrar un reembolso desde la app; el API vuelve a revisarlo con su permiso `orders.refund`. */
internal val ROLES_QUE_REEMBOLSAN = setOf("ADMIN", "SUPER_ADMIN", "FINANCE")

/** Quién puede reenviar los boletos (los mismos que en el API). */
internal val ROLES_QUE_REENVIAN = setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "PROMOTER")

internal fun puedeReembolsar(rol: String?, estado: String): Boolean =
    rol?.uppercase() in ROLES_QUE_REEMBOLSAN && (estado == "COMPLETED" || estado == "PARTIALLY_REFUNDED")

private sealed interface EstadoDetalleOrden {
    data object Cargando : EstadoDetalleOrden
    data class Listo(val orden: OrdenDetalle) : EstadoDetalleOrden
    data class Fallo(val error: ErrorEquipo) : EstadoDetalleOrden
}

/**
 * El detalle de una orden en una hoja: estado, fecha, método de pago, folio que se copia con un toque,
 * cómo escribirle o llamarle al comprador, reenviar los boletos y, solo con el rol y con confirmación,
 * pedir el reembolso. Las acciones que el API no deja a este rol ni se enseñan.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DetalleOrden(
    orden: OrdenAdmin,
    admin: AdminApi,
    rol: String?,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val portapapeles = LocalClipboardManager.current
    val alcance = rememberCoroutineScope()
    val hoja = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var estado by remember(orden.id) { mutableStateOf<EstadoDetalleOrden>(EstadoDetalleOrden.Cargando) }
    var recarga by remember(orden.id) { mutableIntStateOf(0) }
    var copiado by remember(orden.id) { mutableStateOf(false) }
    var mensaje by remember(orden.id) { mutableStateOf<String?>(null) }
    var errorAccion by remember(orden.id) { mutableStateOf<String?>(null) }
    var trabajando by remember(orden.id) { mutableStateOf(false) }
    var confirmarReembolso by remember(orden.id) { mutableStateOf(false) }

    LaunchedEffect(orden.id, recarga) {
        if (estado !is EstadoDetalleOrden.Listo) estado = EstadoDetalleOrden.Cargando
        try {
            estado = EstadoDetalleOrden.Listo(admin.orden(orden.id))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSinSesion()
            if (estado !is EstadoDetalleOrden.Listo) estado = EstadoDetalleOrden.Fallo(error)
        }
    }

    suspend fun accion(trabajo: suspend () -> Unit, listo: String, recargar: Boolean) {
        trabajando = true
        mensaje = null
        errorAccion = null
        try {
            trabajo()
            mensaje = listo
            if (recargar) {
                recarga++
                alCambiar()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSinSesion()
            errorAccion = error.mensaje
        } finally {
            trabajando = false
        }
    }

    ModalBottomSheet(
        onDismissRequest = onCerrar,
        sheetState = hoja,
        containerColor = piel.superficie,
        contentColor = piel.tinta,
        shape = RoundedCornerShape(topStart = Radio.Hoja, topEnd = Radio.Hoja),
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Esp.Margen)
                .navigationBarsPadding()
                .padding(bottom = Esp.M),
            verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
        ) {
            // Cabecera con lo que ya se sabe de la fila: sale al instante mientras llega el resto.
            Column(verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                Cifra(orden.titulo, 28.sp, piel.tinta, maxLineas = 2, peso = FontWeight.SemiBold)
                if (orden.evento.isNotBlank()) Texto(orden.evento, color = piel.tintaSuave, maxLineas = 2)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Texto(orden.folio, peso = FontWeight.SemiBold, tabular = true, maxLineas = 1, modifier = Modifier.weight(1f, fill = false))
                Spacer(Modifier.width(Esp.S))
                Row(
                    Modifier
                        .heightIn(min = 48.dp)
                        .clickable(role = Role.Button, onClickLabel = "Copiar el folio") {
                            portapapeles.setText(AnnotatedString(orden.folio))
                            copiado = true
                        }
                        .padding(horizontal = Esp.S),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    androidx.compose.material3.Icon(Icons.Outlined.ContentCopy, contentDescription = null, tint = piel.acento, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(Esp.Mini))
                    Texto(if (copiado) "Copiado" else "Copiar", tam = 14.sp, color = piel.acento, peso = FontWeight.SemiBold)
                }
            }

            when (val e = estado) {
                EstadoDetalleOrden.Cargando -> {
                    Esqueleto(Modifier.fillMaxWidth().height(120.dp), RoundedCornerShape(Radio.Tarjeta))
                    Esqueleto(Modifier.fillMaxWidth().height(96.dp), RoundedCornerShape(Radio.Tarjeta))
                }
                is EstadoDetalleOrden.Fallo -> EstadoError(e.error, alReintentar = { recarga++ })
                is EstadoDetalleOrden.Listo -> {
                    val d = e.orden
                    Carta {
                        Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                            Texto("Estado", color = piel.tintaSuave)
                            Etiquetita(etiquetaEstadoOrden(d.estado), colorDeEstadoOrden(d.estado))
                        }
                        FilaDato("Fecha", FormatoEquipo.fechaHora(d.creada).ifBlank { "Sin dato" })
                        FilaDato("Método de pago", etiquetaMetodoPago(d.metodo))
                        FilaDato("Canal", etiquetaCanal(d.canal).ifBlank { "Sin dato" })
                        FilaDato("Boletos", d.boletosComprados.toString())
                    }
                    Carta {
                        FilaDato("Subtotal", FormatoEquipo.pesos(d.subtotal))
                        if (d.cargos > 0.0) FilaDato("Cargos por servicio", FormatoEquipo.pesos(d.cargos))
                        if (d.descuento > 0.0) FilaDato("Descuento", "−" + FormatoEquipo.pesos(d.descuento))
                        Divisor()
                        FilaDato("Total", FormatoEquipo.pesos(d.total), fuerte = true)
                        if (d.reembolsado > 0.0) FilaDato("Reembolsado", FormatoEquipo.pesos(d.reembolsado), colorValor = piel.aviso)
                    }
                    if (d.boletos.isNotEmpty()) {
                        Carta {
                            Texto("Boletos de la orden", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                            d.boletos.take(8).forEach { b ->
                                Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Texto(b.codigo, tam = 14.sp, peso = FontWeight.Medium, tabular = true, maxLineas = 1)
                                        Texto(b.lugar, tam = 12.sp, color = piel.tintaSuave, maxLineas = 1)
                                    }
                                    Texto(etiquetaEstadoBoleto(b.estado), tam = 14.sp, color = piel.tintaSuave, maxLineas = 1)
                                }
                            }
                            if (d.boletos.size > 8) Texto("y ${d.boletos.size - 8} más", tam = 14.sp, color = piel.tintaSuave)
                        }
                    }

                    // Hablar con el comprador.
                    val correo = d.correo?.takeIf { it.isNotBlank() }
                    val telefono = d.telefono?.takeIf { it.isNotBlank() }
                    if (correo != null || telefono != null) {
                        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                            if (correo != null) {
                                BotonBT(
                                    "Escribir",
                                    { escribirCorreo(contexto, correo, "Tu orden ${d.folio}", "") },
                                    Modifier.weight(1f),
                                    estilo = EstiloBoton.Secundario,
                                    icono = Icons.Outlined.Mail,
                                )
                            }
                            if (telefono != null) {
                                BotonBT(
                                    "Llamar",
                                    { llamar(contexto, telefono) },
                                    Modifier.weight(1f),
                                    estilo = EstiloBoton.Secundario,
                                    icono = Icons.Outlined.Phone,
                                )
                            }
                        }
                    }
                    if (rol?.uppercase() in ROLES_QUE_REENVIAN && correo != null && d.estado == "COMPLETED") {
                        BotonBT(
                            "Reenviar boletos",
                            {
                                alcance.launch {
                                    accion({ admin.reenviarBoletos(d.id) }, "Mandamos otra vez los boletos a $correo.", recargar = false)
                                }
                            },
                            cargando = trabajando,
                            estilo = EstiloBoton.Secundario,
                            icono = Icons.Outlined.Send,
                        )
                    }
                    if (puedeReembolsar(rol, d.estado)) {
                        BotonBT(
                            "Solicitar reembolso",
                            { confirmarReembolso = true },
                            estilo = EstiloBoton.Texto,
                            icono = Icons.Outlined.Replay,
                            peligro = true,
                            habilitado = !trabajando,
                        )
                    }
                    mensaje?.let { Texto(it, color = piel.exito, peso = FontWeight.SemiBold) }
                    errorAccion?.let { Texto(it, color = piel.peligro, peso = FontWeight.SemiBold) }

                    if (confirmarReembolso) {
                        ConfirmacionBT(
                            titulo = "¿Pedir el reembolso de ${FormatoEquipo.pesos(d.total)}?",
                            mensaje = "Se registra la solicitud de la orden ${d.folio}. El dinero se devuelve después desde el portal de pagos; " +
                                "aquí solo queda la solicitud y no se puede deshacer.",
                            textoAccion = "Sí, pedir reembolso",
                            peligro = true,
                            onConfirmar = {
                                confirmarReembolso = false
                                alcance.launch {
                                    accion({ admin.solicitarReembolso(d.id) }, "Solicitud de reembolso registrada.", recargar = true)
                                }
                            },
                            onCancelar = { confirmarReembolso = false },
                        )
                    }
                }
            }
        }
    }
}

private fun llamar(contexto: Context, telefono: String) {
    val numero = telefono.filter { it.isDigit() || it == '+' }
    try {
        contexto.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$numero")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        android.widget.Toast.makeText(contexto, "Este teléfono no puede hacer llamadas. El número es $telefono", android.widget.Toast.LENGTH_LONG).show()
    }
}
