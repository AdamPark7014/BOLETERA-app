package mx.boletera.mobile.ui.admin

import mx.boletera.mobile.data.Aparato
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Mail
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.esCorreoInterno
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.OrdenAdmin
import mx.boletera.mobile.data.OrdenDetalle
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.confirmacionDeCancelarOrden
import mx.boletera.mobile.data.mensajeDeOrdenCancelada
import mx.boletera.mobile.data.puedeCancelarOrden
import mx.boletera.mobile.data.etiquetaCanal
import mx.boletera.mobile.data.etiquetaEstadoBoleto
import mx.boletera.mobile.data.etiquetaDeOrden
import mx.boletera.mobile.data.fraseDevolucionDelPersonal
import mx.boletera.mobile.data.etiquetaMetodoPago
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.escribirCorreo
import mx.boletera.mobile.ui.v4.V4AdminGl
import mx.boletera.mobile.ui.v4.v4CodigoAlPintar
import mx.boletera.mobile.ui.v4.v4CorreoAlPintar
import mx.boletera.mobile.ui.v4.v4Desplazable
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4HojaAlta
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra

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
 * Abre una orden desde un aviso de Hoy: busca su fila por el folio y enseña el detalle. Si no la puede leer, manda a Órdenes
 * con el folio ya escrito (allí se ve el error y se puede reintentar).
 */
@Composable
internal fun OrdenDeAviso(
    id: String,
    folio: String,
    admin: AdminApi,
    rol: String?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
    onBuscarEnLista: () -> Unit,
) {
    var fila by remember(id) { mutableStateOf<OrdenAdmin?>(null) }
    LaunchedEffect(id) {
        val encontrada = try {
            admin.ordenes(FiltroOrdenes(texto = folio)).ordenes.firstOrNull { it.id == id }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            null
        }
        if (encontrada != null) fila = encontrada else onBuscarEnLista()
    }
    fila?.let { DetalleOrden(orden = it, admin = admin, rol = rol, alSinSesion = alSinSesion, alCambiar = {}, onCerrar = onCerrar) }
}

/**
 * El detalle de una orden en una hoja: estado, fecha, método de pago, folio que se copia con un toque,
 * cómo escribirle o llamarle al comprador, reenviar los boletos y, solo con el rol y con confirmación,
 * pedir el reembolso. Las acciones que el API no deja a este rol ni se enseñan.
 */
@Composable
internal fun DetalleOrden(
    orden: OrdenAdmin,
    admin: AdminApi,
    rol: String?,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
    /** Tableta: la orden va como panel al lado de la lista y no como hoja que tapa (capataz r3, A3-G2). */
    enPanel: Boolean = false,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val portapapeles = LocalClipboardManager.current
    val alcance = rememberCoroutineScope()
    var estado by remember(orden.id) { mutableStateOf<EstadoDetalleOrden>(EstadoDetalleOrden.Cargando) }
    var recarga by remember(orden.id) { mutableIntStateOf(0) }
    var copiado by remember(orden.id) { mutableStateOf(false) }
    var mensaje by remember(orden.id) { mutableStateOf<String?>(null) }
    var errorAccion by remember(orden.id) { mutableStateOf<String?>(null) }
    var trabajando by remember(orden.id) { mutableStateOf(false) }
    var confirmarReembolso by remember(orden.id) { mutableStateOf(false) }
    // Hay un reembolso en vuelo (aunque la hoja ya se haya cerrado): no se ofrece pedir otro hasta que el servidor conteste.
    var reembolsando by remember(orden.id) { mutableStateOf(false) }
    var confirmarCancelar by remember(orden.id) { mutableStateOf(false) }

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

    // El cuerpo de la orden (sin título: lo pone la hoja o el panel). Lo que ya se sabe de la fila sale al instante mientras llega el resto.
    val cuerpo: @Composable ColumnScope.() -> Unit = {
        val letraGrande = LocalDensity.current.fontScale > LETRA_GRANDE
        run {
            Row(verticalAlignment = Alignment.CenterVertically) {
                // Con letra grande el folio baja a un segundo renglón en lugar de cortarse con «…».
                Texto(orden.folio, peso = FontWeight.SemiBold, tabular = true, maxLineas = 2, modifier = Modifier.weight(1f))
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
                    V4Icono(V4AdminGl.Copiar, piel.acento, tam = 20.dp)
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
                    // El correo técnico de Taquilla («taquilla+…@pos.boletera.local») no es de nadie: ni se pinta ni se ofrece «Escribir» (A6-ADM-10).
                    val correo = (d.correo ?: orden.correo)?.takeIf { it.isNotBlank() && !esCorreoInterno(it) && !orden.sinCorreoReal }
                    val telefono = d.telefono?.takeIf { it.isNotBlank() }

                    // Con quién se habla: el dato a la vista arriba; escribir, llamar y reenviar van debajo de los datos de la orden.
                    if (correo == null && orden.sinCorreoReal) {
                        // Una venta de taquilla no pide correo: se dice, en vez de dejar un hueco o pintar el correo de relleno.
                        Texto("Sin correo del comprador: es una venta de taquilla.", tam = 14.sp, color = piel.tintaSuave, maxLineas = 3)
                    }
                    if (correo != null || telefono != null) {
                        Column(verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                            if (correo != null) {
                                DatoDeContacto(Icons.Outlined.Mail, correo.v4CorreoAlPintar())
                            }
                            if (telefono != null) {
                                DatoDeContacto(Icons.Outlined.Phone, telefono)
                            }
                        }
                    }

                    Carta {
                        Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                            Texto("Estado", color = piel.tintaSuave)
                            Etiquetita(etiquetaDeOrden(d.estado, d.devolucion), colorDeEstadoOrden(d.estado, d.devolucion != null), Modifier.padding(start = Esp.S), lineas = 2)
                        }
                        d.devolucion?.let { dev ->
                            Texto(
                                fraseDevolucionDelPersonal(FormatoEquipo.pesos(dev.monto, 2), FormatoEquipo.fechaHora24(dev.fecha), dev.por),
                                tam = 14.sp,
                                color = piel.tintaSuave,
                                maxLineas = 3,
                            )
                        }
                        FilaDato("Fecha", FormatoEquipo.fechaHora24(d.creada).ifBlank { "Sin dato" })
                        FilaDato("Método de pago", etiquetaMetodoPago(d.metodo))
                        FilaDato("Canal", etiquetaCanal(d.canal).ifBlank { "Sin dato" })
                        // Una orden cobrada sin partidas (órdenes sembradas o importadas) no dice «0 boletos»: la fila se calla.
                        textoBoletosDeOrden(d.boletosComprados)?.let { FilaDato("Boletos", it) }
                    }
                    Carta {
                        FilaDato("Subtotal", FormatoEquipo.pesos(d.subtotal))
                        if (d.cargos > 0.0) FilaDato("Cargos por servicio", FormatoEquipo.pesos(d.cargos))
                        // Sin este renglón el Total no sumaba a la vista: $1,920,000 + $192,000 ≠ $2,419,200 (A6-ADM-02).
                        if (d.impuestos > 0.0) FilaDato("Impuestos", FormatoEquipo.pesos(d.impuestos))
                        if (d.descuento > 0.0) FilaDato("Descuento", "−" + FormatoEquipo.pesos(d.descuento))
                        Divisor()
                        FilaDato("Total", FormatoEquipo.pesos(d.total), fuerte = true)
                        if (d.reembolsado > 0.0) FilaDato("Reembolsado", FormatoEquipo.pesos(d.reembolsado), colorValor = piel.aviso)
                        // Pedidos y sin cerrar: el dinero todavía no sale del portal de pagos (se cierran en Órdenes › Reembolsos).
                        d.reembolsosAbiertos.takeIf { it.isNotEmpty() }?.let { abiertos ->
                            FilaDato("Reembolsos por cerrar", FormatoEquipo.pesos(abiertos.sumOf { it.importe }), colorValor = piel.aviso)
                        }
                    }
                    if (d.boletos.isNotEmpty()) {
                        Carta {
                            Texto("Boletos de la orden", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                            d.boletos.take(8).forEach { b ->
                                if (letraGrande) {
                                    // Con letra grande el estado baja debajo del código: ya no se pegan entre sí.
                                    Column(Modifier.fillMaxWidth().heightIn(min = 40.dp).padding(vertical = Esp.Mini)) {
                                        Texto(b.codigo?.v4CodigoAlPintar() ?: b.lugar, tam = 14.sp, peso = FontWeight.Medium, tabular = true, maxLineas = 2)
                                        if (b.codigo != null) Texto(b.lugar, tam = 12.sp, color = piel.tintaSuave, maxLineas = 2)
                                        Texto(etiquetaEstadoBoleto(b.estado), tam = 14.sp, color = piel.tintaSuave, maxLineas = 1)
                                    }
                                } else {
                                    Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Column(Modifier.weight(1f).padding(end = Esp.S)) {
                                            Texto(b.codigo?.v4CodigoAlPintar() ?: b.lugar, tam = 14.sp, peso = FontWeight.Medium, tabular = true, maxLineas = 2)
                                            if (b.codigo != null) Texto(b.lugar, tam = 12.sp, color = piel.tintaSuave, maxLineas = 2)
                                        }
                                        Texto(etiquetaEstadoBoleto(b.estado), tam = 14.sp, color = piel.tintaSuave, maxLineas = 1)
                                    }
                                }
                            }
                            if (d.boletos.size > 8) Texto("y ${d.boletos.size - 8} más", tam = 14.sp, color = piel.tintaSuave)
                        }
                    }

                    // Los datos primero (estado, total, boletos); las acciones, debajo (capturas reales de Android: dos botones de ancho
                    // completo iban antes del estado y del total).
                    val escribir: (@Composable (Modifier) -> Unit)? = correo?.let { c ->
                        { m ->
                            V4Boton(
                                "Escribir",
                                { escribirCorreo(contexto, c, "Tu orden ${d.folio}", "") },
                                m,
                                estilo = V4EstiloBoton.Secundario,
                                icono = V4AdminGl.SobreRelleno,
                            )
                        }
                    }
                    val llamarBoton: (@Composable (Modifier) -> Unit)? = telefono?.let { t ->
                        { m ->
                            V4Boton(
                                "Llamar",
                                { llamar(contexto, t) },
                                m,
                                estilo = V4EstiloBoton.Secundario,
                                icono = V4AdminGl.TelefonoRelleno,
                            )
                        }
                    }
                    if (escribir != null || llamarBoton != null) {
                        if (letraGrande) {
                            Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                                escribir?.invoke(Modifier.fillMaxWidth())
                                llamarBoton?.invoke(Modifier.fillMaxWidth())
                            }
                        } else {
                            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                                escribir?.invoke(Modifier.weight(1f))
                                llamarBoton?.invoke(Modifier.weight(1f))
                            }
                        }
                    }
                    if (rol?.uppercase() in ROLES_QUE_REENVIAN && correo != null && d.estado == "COMPLETED") {
                        V4Boton(
                            "Reenviar boletos",
                            {
                                alcance.launch {
                                    accion({ admin.reenviarBoletos(d.id) }, "Mandamos otra vez los boletos a $correo.", recargar = false)
                                }
                            },
                            cargando = trabajando,
                            estilo = V4EstiloBoton.Secundario,
                            icono = V4Gl.PaperPlaneTiltFill,
                        )
                    }
                    val conReembolso = puedeReembolsar(rol, d.estado) && d.porDevolver > 0.004
                    val conCancelar = puedeCancelarOrden(rol, d.estado)
                    if (conReembolso || conCancelar) {
                        // Dinero y cancelaciones aparte de «Escribir / Llamar / Reenviar»: no se rozan con un dedo (capturas reales de iPhone).
                        Spacer(Modifier.height(Esp.S))
                        Divisor()
                        Texto("Dinero y cancelaciones", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                    }
                    if (conReembolso) {
                        V4Boton(
                            "Reembolsar",
                            { confirmarReembolso = true },
                            // Rojo suave: no se confunde con «Cancelar orden» (solo texto), que es lo menos frecuente y lo más drástico.
                            estilo = V4EstiloBoton.Peligro,
                            icono = V4AdminGl.ReembolsoNegrita,
                            habilitado = !trabajando && !reembolsando,
                            cargando = reembolsando,
                        )
                    }
                    if (conCancelar) {
                        V4Boton(
                            "Cancelar orden",
                            { confirmarCancelar = true },
                            estilo = V4EstiloBoton.Texto,
                            icono = V4AdminGl.ProhibirNegrita,
                            habilitado = !trabajando,
                        )
                    }
                    mensaje?.let { Texto(it, color = piel.exito, peso = FontWeight.SemiBold) }
                    errorAccion?.let { Texto(it, color = piel.peligro, peso = FontWeight.SemiBold) }

                    if (confirmarCancelar) {
                        val c = confirmacionDeCancelarOrden(d.folio, d.estado)
                        ConfirmacionBT(
                            titulo = c.titulo,
                            mensaje = c.mensaje,
                            textoAccion = c.boton,
                            peligro = c.peligro,
                            onConfirmar = {
                                confirmarCancelar = false
                                alcance.launch {
                                    var liberados = 0
                                    accion({ liberados = admin.operaciones.cancelarOrden(d.id) }, "Orden cancelada.", recargar = true)
                                    if (errorAccion == null) mensaje = mensajeDeOrdenCancelada(liberados)
                                }
                            },
                            onCancelar = { confirmarCancelar = false },
                        )
                    }
                    if (confirmarReembolso) {
                        // Total o una parte, con el importe validado y una confirmación fuerte (M-ADMIN-2).
                        HojaDeReembolso(
                            d = d,
                            negocio = admin.negocio,
                            releer = { admin.orden(d.id) },
                            alcance = alcance,
                            alSinSesion = alSinSesion,
                            onCerrar = { confirmarReembolso = false },
                            alTerminar = { texto, bien ->
                                if (bien) {
                                    mensaje = texto
                                    errorAccion = null
                                } else {
                                    errorAccion = texto
                                    mensaje = null
                                }
                                recarga++
                                alCambiar()
                            },
                            alActualizar = { recarga++ },
                            enCurso = { reembolsando = it },
                        )
                    }
                }
            }
        }
    }
    if (enPanel) {
        Column(Modifier.fillMaxSize().background(piel.superficie)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = Esp.S), horizontalArrangement = Arrangement.End) {
                androidx.compose.material3.IconButton(onClick = onCerrar, modifier = Modifier.size(48.dp)) {
                    androidx.compose.material3.Icon(Icons.Outlined.Close, contentDescription = "Cerrar la orden", tint = piel.tintaSuave)
                }
            }
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .v4Desplazable()
                    .padding(horizontal = Esp.Margen)
                    .padding(bottom = Esp.M),
                verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                    Text(orden.titulo, style = V4Letra.Title, color = piel.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (orden.evento.isNotBlank()) Texto(orden.evento, color = piel.tintaSuave, maxLineas = 4)
                }
                cuerpo()
            }
        }
    } else {
        // El diseño v4: fondo gris, el comprador como título, el evento debajo y las tarjetas blancas encima.
        V4HojaAlta(
            titulo = orden.titulo,
            subtitulo = orden.evento.takeIf { it.isNotBlank() },
            onCerrar = onCerrar,
            contenido = cuerpo,
        )
    }
}

/**
 * Lo que la hoja de reembolso promete. Una venta en efectivo de Taquilla no tiene portal de pagos: el efectivo se devuelve en la
 * caja y aquí solo queda el registro; decir «desde el portal de pagos» era falso (A6-ADM-09).
 */
fun textoDeReembolso(folio: String, metodo: String?, deTaquilla: Boolean): String =
    if (deTaquilla || metodo.equals("CASH", ignoreCase = true)) {
        "Se registra el reembolso de la orden $folio. Devuelve el efectivo en taquilla; aquí solo queda el registro y no se puede deshacer."
    } else {
        "Se registra la solicitud de la orden $folio. El dinero se devuelve después desde el portal de pagos; " +
            "aquí solo queda la solicitud y no se puede deshacer."
    }

/** Un dato de contacto del comprador con su ícono: el correo o el teléfono a donde van los botones de más abajo. */
@Composable
private fun DatoDeContacto(icono: androidx.compose.ui.graphics.vector.ImageVector, texto: String) {
    val piel = LocalPiel.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        androidx.compose.material3.Icon(icono, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(Esp.S))
        Texto(texto, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2, modifier = Modifier.weight(1f))
    }
}

private fun llamar(contexto: Context, telefono: String) {
    val numero = telefono.filter { it.isDigit() || it == '+' }
    try {
        contexto.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$numero")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        android.widget.Toast.makeText(contexto, "Este ${Aparato.nombre} no puede hacer llamadas. El número es $telefono", android.widget.Toast.LENGTH_LONG).show()
    }
}
