package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Ph

// Ola 2 de la taquilla Android: las hojas de comprador (T2), enviar boletos (T1/T4), anular (T3) y el detalle de una venta
// del corte, más las líneas de lugares apartados (T8) y de ventas por enviar (T5). Mismas piezas y piel que el resto de la caja.

@Composable
internal fun CampoDeHoja(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    teclado: KeyboardType,
    error: String? = null,
    capitalizar: KeyboardCapitalization = KeyboardCapitalization.None,
    oculto: Boolean = false,
) {
    val piel = LocalPiel.current
    OutlinedTextField(
        value = valor,
        onValueChange = onCambio,
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
        label = { Texto(etiqueta, color = piel.tintaSuave, tamano = 16.sp) },
        isError = error != null,
        supportingText = error?.let { { Texto(it, color = piel.peligro) } },
        singleLine = true,
        visualTransformation = if (oculto) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = teclado, capitalization = capitalizar),
        textStyle = TextStyle(color = piel.tinta, fontSize = 20.sp),
        shape = RoundedCornerShape(16.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = piel.acento,
            unfocusedBorderColor = piel.borde,
            errorBorderColor = piel.peligro,
            cursorColor = piel.acento,
        ),
    )
}

// ───────────────────────── T2: comprador ─────────────────────────

/** Nombre, correo y celular del comprador. Todo opcional: sin datos la orden sale como «Taquilla». */
@Composable
internal fun HojaComprador(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    var nombre by rememberSaveable { mutableStateOf(vm.comprador.nombre) }
    var correo by rememberSaveable { mutableStateOf(vm.comprador.correo) }
    var celular by rememberSaveable { mutableStateOf(vm.comprador.celular) }
    val actual = PosComprador(nombre, correo, celular)
    HojaInferior(
        onCerrar = vm::cerrarComprador,
        pie = {
            PieDeAccion(
                textoPrincipal = if (actual.vacio) "Sin datos" else "Guardar datos",
                onPrincipal = { vm.guardarComprador(actual) },
                onCancelar = vm::cerrarComprador,
                habilitado = actual.valido,
            )
        },
    ) {
        Texto("Datos del comprador", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        Texto("Opcional. Con su celular o correo le mandas sus boletos y encuentras la orden en «Entregar».", color = piel.tintaSuave)
        Spacer(Modifier.height(12.dp))
        CampoDeHoja(nombre, { nombre = it.take(80) }, "Nombre", KeyboardType.Text, capitalizar = KeyboardCapitalization.Words)
        Spacer(Modifier.height(10.dp))
        CampoDeHoja(celular, { celular = it.take(20) }, "Celular (WhatsApp)", KeyboardType.Phone, error = actual.errorCelular)
        Spacer(Modifier.height(10.dp))
        CampoDeHoja(correo, { correo = it.take(120) }, "Correo", KeyboardType.Email, error = actual.errorCorreo)
        Texto(AYUDA_CORREO_DEL_COBRO, color = piel.tintaSuave, modifier = Modifier.padding(top = 6.dp))
    }
}

/**
 * «Datos del comprador», un renglón plano entre dos líneas (rediseño 20-12-2026): vacío dice «Opcional»; con datos enseña el resumen
 * para confirmarlos de un vistazo. Toda la fila se toca (≥ 64 dp); la flecha avisa que abre una hoja.
 */
@Composable
internal fun FilaDeComprador(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val c = vm.comprador
    Column(Modifier.fillMaxWidth()) {
        Linea()
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = AlturaBoton)
                .clickable(role = Role.Button, onClickLabel = "Datos del comprador", enabled = !vm.cobrando, onClick = vm::abrirComprador)
                .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Ph.UserCircle, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(28.dp))
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Texto("Datos del comprador", peso = FontWeight.SemiBold, maxLineas = 1)
                Texto(
                    if (c.vacio) "Opcional · para mandarle sus boletos" else c.resumen(),
                    color = if (c.vacio) piel.tintaSuave else piel.tinta,
                    maxLineas = 2,
                )
            }
            Icon(Icons.Outlined.ChevronRight, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(28.dp))
        }
        Linea()
    }
}

// ───────────────────────── T1 / T4: enviar los boletos ─────────────────────────

/**
 * Manda los boletos de una orden: WhatsApp al celular del cliente, correo o la app que elija. Sirve igual para la venta que se
 * acaba de cobrar (T1) que para reenviar desde «Entregar» o del corte (T4). «Imprimir» los saca en la impresora del Wi-Fi.
 */
@Composable
internal fun HojaEnviarBoletos(vm: TaquillaViewModel, envio: EnvioDeBoletos) {
    val piel = LocalPiel.current
    val ctx = LocalContext.current
    var celular by rememberSaveable(envio.orderId) { mutableStateOf(envio.comprador.celularDigitos()) }
    var correo by rememberSaveable(envio.orderId) { mutableStateOf(envio.comprador.correoLimpio()) }
    var fallo by remember(envio.orderId) { mutableStateOf<String?>(null) }
    val quien = PosComprador(envio.comprador.nombre, correo, celular)
    // El enlace de la compra solo va si la ORDEN tiene el correo real del cliente (ahí le llega el código de 6 dígitos para el QR).
    val correoDeLaOrden = envio.comprador.correoLimpio()
    val tieneCorreo = tieneCorreoReal(correoDeLaOrden)
    val enlace = enlaceParaMensaje(envio.enlace, correoDeLaOrden)
    val guardando = vm.guardandoCorreoEnvio
    var imprimir by rememberSaveable(envio.orderId) { mutableStateOf(false) }
    if (imprimir) {
        HojaImprimir(vm.impresion, vm.rol, onCerrar = { imprimir = false })
        return
    }
    HojaInferior(
        onCerrar = vm::cerrarEnvio,
        pie = { BotonContorno("Cerrar", vm::cerrarEnvio) },
    ) {
        Texto("Enviar o imprimir", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        if (envio.folio.isNotBlank()) Folio(envio.folio, Modifier.fillMaxWidth(), color = piel.tintaSuave, peso = FontWeight.Normal)
        Spacer(Modifier.height(10.dp))
        when (val r = envio.recibo) {
            CargaPersonal.Cargando -> EstadoCargando(texto = "Preparando los boletos…")
            is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::reintentarEnvio)
            is CargaPersonal.Listo -> {
                val recibo = r.datos
                if (!recibo.tieneBoletos) {
                    Texto("Esta orden no tiene boletos para enviar.", color = piel.aviso)
                } else {
                    Texto(
                        "${recibo.boletos.size} ${if (recibo.boletos.size == 1) "boleto" else "boletos"}" +
                            recibo.evento.takeIf { it.isNotBlank() }?.let { " · $it" }.orEmpty(),
                        color = piel.tintaSuave,
                        maxLineas = 2,
                    )
                    Spacer(Modifier.height(12.dp))
                    BotonContorno(
                        "Imprimir",
                        onClick = {
                            vm.impresion.abrir(OrdenParaImprimir(envio.orderId, recibo.boletos.size))
                            imprimir = true
                        },
                        icono = Ph.Ticket,
                    )
                    Spacer(Modifier.height(16.dp))
                    // Una línea que dice qué lleva el mensaje y por qué (el código de 6 dígitos va al correo de la venta).
                    Texto(notaDelEnlace(correoDeLaOrden, enlace != null), color = piel.tintaSuave)
                    if (!tieneCorreo) {
                        // Falta el correo del cliente: se escribe y se guarda en la venta ANTES de mandar, y el mensaje ya lleva el enlace.
                        Spacer(Modifier.height(12.dp))
                        CampoDeHoja(
                            correo,
                            { correo = it.take(120); fallo = null; vm.olvidarErrorCorreoEnvio() },
                            "Correo del cliente",
                            KeyboardType.Email,
                            error = quien.errorCorreo,
                        )
                        Spacer(Modifier.height(8.dp))
                        BotonContorno(
                            if (guardando) "Guardando…" else TEXTO_GUARDAR_CORREO,
                            onClick = { vm.guardarCorreoDelEnvio(correo) },
                            habilitado = correoValido(correo) && !guardando,
                            icono = Ph.EnvelopeSimple,
                        )
                        vm.errorCorreoEnvio?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(top = 6.dp)) }
                    } else if (enlace == null) {
                        // La venta ya tiene correo pero el enlace no se pudo crear: se pide otra vez sin tocar la venta.
                        Spacer(Modifier.height(8.dp))
                        BotonContorno(
                            if (guardando) "Creando el enlace…" else TEXTO_CREAR_ENLACE,
                            onClick = { vm.guardarCorreoDelEnvio(correoDeLaOrden) },
                            habilitado = !guardando,
                            icono = Ph.ArrowsClockwise,
                        )
                        vm.errorCorreoEnvio?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(top = 6.dp)) }
                    }
                    Spacer(Modifier.height(12.dp))
                    CampoDeHoja(celular, { celular = it.take(20); fallo = null }, "Celular (WhatsApp)", KeyboardType.Phone, error = quien.errorCelular)
                    Spacer(Modifier.height(8.dp))
                    BotonGrande(
                        "Enviar por WhatsApp",
                        onClick = {
                            val ok = CompartirBoletos.porWhatsApp(ctx, recibo, quien, celular, enlace, correoDeLaOrden)
                            fallo = if (ok) null else "No pudimos abrir WhatsApp. Prueba con «Otra app»."
                        },
                        habilitado = celularParaWhatsApp(celular) != null,
                        icono = Ph.ChatCircle,
                        alto = AlturaBotonPrincipal,
                    )
                    Spacer(Modifier.height(14.dp))
                    if (tieneCorreo) {
                        CampoDeHoja(correo, { correo = it.take(120); fallo = null }, "Correo", KeyboardType.Email, error = quien.errorCorreo)
                        Spacer(Modifier.height(8.dp))
                    }
                    BotonContorno(
                        "Enviar por correo",
                        onClick = {
                            val ok = CompartirBoletos.porCorreo(ctx, recibo, quien, correo, enlace, correoDeLaOrden)
                            fallo = if (ok) null else "No pudimos abrir el correo. Prueba con «Otra app»."
                        },
                        habilitado = correoValido(correo),
                        icono = Ph.EnvelopeSimple,
                    )
                    Spacer(Modifier.height(8.dp))
                    BotonContorno(
                        "Otra app…",
                        onClick = {
                            val ok = CompartirBoletos.otraApp(ctx, recibo, quien, enlace, correoDeLaOrden)
                            fallo = if (ok) null else "No hay una app para compartir."
                        },
                        icono = Ph.Export,
                    )
                    fallo?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(top = 10.dp)) }
                }
            }
        }
    }
}

// ───────────────────────── T3: anular ─────────────────────────

/** Anular una venta del turno: motivo, PIN del gerente y confirmación. El PIN se comprueba en el servidor y nunca se guarda. */
@Composable
internal fun HojaAnular(vm: TaquillaViewModel, anulacion: AnulacionPendiente) {
    val piel = LocalPiel.current
    var motivo by rememberSaveable { mutableStateOf(MOTIVOS_DE_ANULACION.first()) }
    var pin by rememberSaveable { mutableStateOf("") }
    HojaInferior(
        onCerrar = vm::cancelarAnulacion,
        pie = {
            PieDeAccion(
                textoPrincipal = "Anular venta",
                onPrincipal = { vm.confirmarAnulacion(motivo, pin) },
                onCancelar = vm::cancelarAnulacion,
                habilitado = puedeAnular(pin),
                cargando = vm.anulando,
                error = vm.errorAnular,
                fondo = piel.peligro,
                tinta = piel.fondo,
            )
        },
    ) {
        Texto("Anular venta", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        if (anulacion.folio.isNotBlank()) Folio(anulacion.folio, Modifier.fillMaxWidth(), color = piel.tintaSuave, peso = FontWeight.Normal)
        FilaMonto("Total de la venta", dinero(anulacion.total), grande = true)
        Texto(
            if (anulacion.efectivo) "Los boletos se cancelan y los lugares vuelven a la venta. Devuelve ${dinero(anulacion.total)} al cliente."
            else "Los boletos se cancelan y los lugares vuelven a la venta. El reembolso lo hace el servidor.",
            color = piel.tintaSuave,
        )
        Spacer(Modifier.height(12.dp))
        Texto("Motivo", peso = FontWeight.SemiBold)
        MOTIVOS_DE_ANULACION.forEach { m -> FilaDeMotivo(m, m == motivo) { motivo = m } }
        Spacer(Modifier.height(10.dp))
        CampoDeHoja(pin, { pin = it.filter(Char::isDigit).take(8) }, "PIN de gerente", KeyboardType.NumberPassword, oculto = true)
    }
}

@Composable
private fun FilaDeMotivo(texto: String, elegido: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(14.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(top = 6.dp)
            .heightIn(min = 56.dp)
            .background(if (elegido) piel.destacado else piel.superficie, forma)
            .border(if (elegido) 2.dp else 1.dp, if (elegido) piel.acento else piel.borde, forma)
            .clickable(role = Role.RadioButton, onClickLabel = texto, onClick = onClick)
            .padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Texto(texto, peso = if (elegido) FontWeight.SemiBold else FontWeight.Normal, modifier = Modifier.weight(1f), color = if (elegido) piel.sobreDestacado else piel.tinta)
        if (elegido) Icon(Ph.Check, contentDescription = "Elegido", tint = piel.acento, modifier = Modifier.size(24.dp))
    }
}

/** El servidor no pudo devolver unos lugares apartados. Se queda hasta que la persona lo cierra. */
@Composable
internal fun AvisoSinSoltar(texto: String, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.aviso.copy(alpha = 0.16f))
            .heightIn(min = 56.dp)
            .padding(start = 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Ph.WarningCircle, contentDescription = null, tint = piel.aviso, modifier = Modifier.size(24.dp))
        Spacer(Modifier.width(10.dp))
        Texto(texto, peso = FontWeight.SemiBold, modifier = Modifier.weight(1f).padding(vertical = 8.dp))
        Box(
            Modifier.size(56.dp).clickable(role = Role.Button, onClickLabel = "Cerrar aviso", onClick = onCerrar),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Ph.X, contentDescription = "Cerrar aviso", tint = piel.tintaSuave, modifier = Modifier.size(22.dp))
        }
    }
}

/** Avisa que la venta quedó anulada y qué hacer con el dinero. Se queda hasta que la persona lo cierra. */
@Composable
internal fun AvisoAnulado(texto: String, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.exito.copy(alpha = 0.16f))
            .heightIn(min = 56.dp)
            .padding(start = 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Ph.CheckCircle, contentDescription = null, tint = piel.exito, modifier = Modifier.size(24.dp))
        Spacer(Modifier.width(10.dp))
        Texto(texto, peso = FontWeight.SemiBold, modifier = Modifier.weight(1f).padding(vertical = 8.dp))
        Box(
            Modifier.size(56.dp).clickable(role = Role.Button, onClickLabel = "Cerrar aviso", onClick = onCerrar),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Ph.X, contentDescription = "Cerrar aviso", tint = piel.tintaSuave, modifier = Modifier.size(22.dp))
        }
    }
}

/** Una venta de «Últimas ventas»: de ahí se reenvían sus boletos o se anula (con el PIN del gerente). */
@Composable
internal fun HojaVentaReciente(vm: TaquillaViewModel, v: PosVentaReciente) {
    val piel = LocalPiel.current
    val metodo = etiquetaDeMetodoDeVenta(v, vm.mixtoDe(v.orderId)) ?: "—"
    // Mixta o no, la decide el servidor (`paymentParts`); la marca de este teléfono solo cuando no manda partes.
    val efectivo = v.metodo == "CASH" && !v.cortesia && mixtoDeVenta(v, vm.mixtoDe(v.orderId)) == null
    HojaInferior(onCerrar = { vm.elegirVenta(null) }, pie = { BotonContorno("Cerrar", { vm.elegirVenta(null) }) }) {
        Texto("Venta", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        Folio(v.folio, Modifier.fillMaxWidth(), color = piel.tintaSuave, peso = FontWeight.Normal)
        Spacer(Modifier.height(6.dp))
        FilaMonto("Total", dinero(v.total), grande = true)
        FilaMonto("Pago", metodo)
        FilaMonto("Boletos", v.boletos.toString())
        Texto(v.funcion, color = piel.tintaSuave, maxLineas = 2, modifier = Modifier.padding(top = 4.dp))
        Texto(v.correo?.let { "Correo: $it" } ?: "Sin correo en la venta", color = piel.tintaSuave, maxLineas = 1)
        Spacer(Modifier.height(16.dp))
        BotonGrande(
            "Reenviar boletos",
            onClick = {
                vm.elegirVenta(null)
                // El correo real de la venta (`buyerEmail`) prellena la hoja y decide si el mensaje lleva el enlace.
                vm.pedirEnvio(v.orderId, v.folio, PosComprador(correo = v.correo.orEmpty()))
            },
            icono = Ph.Export,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(10.dp))
        BotonContorno(
            "Cambiar boletos",
            onClick = {
                vm.elegirVenta(null)
                vm.pedirCambio(v, efectivo)
            },
            color = piel.acento,
            icono = Ph.ArrowsLeftRight,
        )
        Spacer(Modifier.height(10.dp))
        BotonContorno(
            "Anular esta venta",
            onClick = {
                vm.elegirVenta(null)
                vm.pedirAnulacion(v.orderId, v.folio, v.total, efectivo)
            },
            color = piel.peligro,
            icono = Ph.Prohibit,
        )
    }
}

// ───────────────────────── T8 y T5: líneas de estado ─────────────────────────

/** «Lugares apartados · 4:32» (ámbar el último minuto), o por qué no se pudo apartar. Va dentro de la hoja de cobro. */
@Composable
internal fun LineaDeApartado(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    when (val a = vm.apartado) {
        EstadoApartado.Ninguno -> Unit
        EstadoApartado.Apartando -> LineaDeEstado(Ph.Hourglass, TaquillaApartados.APARTANDO, piel.tintaSuave)
        is EstadoApartado.Listo -> {
            val s = a.apartado.segundosRestantes(vm.relojApartadoMs)
            val ultimo = TaquillaApartados.enUltimoMinuto(s)
            LineaDeEstado(Ph.Timer, TaquillaApartados.etiqueta(s), if (ultimo) piel.aviso else piel.tintaSuave)
        }
        is EstadoApartado.Ocupado -> {
            LineaDeEstado(Ph.WarningCircle, a.mensaje, piel.peligro)
            // Lugar exacto: otro aparato ganó un asiento; se vuelve al plano con los demás ya elegidos.
            if (vm.asientos.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                BotonContorno("Elegir otro asiento", { vm.volverAElegirLugar() }, icono = Ph.MapTrifold)
            }
        }
        is EstadoApartado.SinApartar -> LineaDeEstado(Ph.WarningCircle, a.mensaje, piel.aviso)
    }
}

@Composable
private fun LineaDeEstado(icono: androidx.compose.ui.graphics.vector.ImageVector, texto: String, color: androidx.compose.ui.graphics.Color) {
    val piel = LocalPiel.current
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icono, contentDescription = null, tint = color, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(8.dp))
        // El color solo acompaña: el texto dice lo mismo en la tinta normal.
        Texto(texto, color = if (color == piel.tintaSuave) piel.tintaSuave else piel.tinta, modifier = Modifier.weight(1f), tamano = 16.sp)
    }
}

/** «3 por enviar» (ámbar) y, si el servidor rechazó alguna, «1 por revisar» (rojo): la cabecera no deja olvidar lo guardado. */
@Composable
internal fun PastillasDeCola(pendientes: Int, porRevisar: Int) {
    val piel = LocalPiel.current
    if (pendientes > 0) {
        Pastilla(VentaSinSenal.textoPendientes(pendientes), piel.aviso, conPunto = true)
    }
    if (porRevisar > 0) {
        if (pendientes > 0) Spacer(Modifier.width(6.dp))
        Pastilla(VentaSinSenal.textoPorRevisar(porRevisar), piel.peligro, conPunto = true)
    }
}
