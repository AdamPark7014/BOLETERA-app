package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.MedidasEquipo

/**
 * Cobro: efectivo con cambio, tarjeta con referencia opcional, mixto (parte en efectivo, el resto con tarjeta)
 * y cortesía autorizada. El total y su desglose vienen del servidor; aquí solo se leen.
 */
@Composable
internal fun HojaDeCobro(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val cot = vm.cotizacion as? Cotizacion.Lista ?: return
    val total = cot.total
    val venta = vm.ventaActual() ?: return
    var recibidoTexto by rememberSaveable { mutableStateOf("") }
    var otroMonto by rememberSaveable { mutableStateOf(false) }

    HojaInferior(onCerrar = vm::cerrarCobro) {
        when {
            venta.cortesia -> {
                Texto("Cortesía", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
                FilaMonto("Valor de los boletos", dinero(total), grande = true)
                FilaMonto("Se cobra", dinero(0.0), color = piel.exito, grande = true)
                Texto("Motivo: ${venta.motivoCortesia}. Queda registrada con tu nombre y el PIN del gerente.", color = piel.tintaSuave)
                ErrorDeCobro(vm)
                Spacer(Modifier.height(16.dp))
                BotonGrande("Registrar cortesía", onClick = { vm.confirmarCobro("") }, cargando = vm.cobrando, alto = AlturaBotonPrincipal)
            }
            venta.metodo == MetodoPago.EFECTIVO -> {
                val cambio = calcularCambio(total, recibidoTexto)
                Texto("Cobro en efectivo", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
                FilaMonto("Total", dinero(total), grande = true)
                Texto(cot.desglose(), color = piel.tintaSuave, maxLineas = 2)
                FilaMonto(
                    "Recibido",
                    dinero(cambio.recibido),
                    color = if (recibidoTexto.isBlank()) piel.tintaSuave else piel.acento,
                    grande = true,
                )
                if (recibidoTexto.isBlank()) Texto("Si pagó exacto, no toques nada.", color = piel.tintaSuave)

                Spacer(Modifier.height(10.dp))
                val fichas = opcionesEfectivoRapido(total).map { monto ->
                    val esExacto = Math.abs(monto - total) < 0.005
                    val recibidoActual = if (recibidoTexto.isBlank()) total else (montoDeTexto(recibidoTexto) ?: -1.0)
                    Ficha(if (esExacto) "Exacto" else billete(monto), Math.abs(recibidoActual - monto) < 0.005) {
                        recibidoTexto = if (esExacto) "" else monto.toString().removeSuffix(".0")
                        otroMonto = false
                    }
                } + Ficha("Otro monto", otroMonto) { otroMonto = !otroMonto }
                // Las fichas llenan todo el ancho, de tres en tres (no dejan un hueco a la derecha).
                fichas.chunked(3).forEach { fila ->
                    Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        fila.forEach { f -> FichaDeBillete(f.texto, f.elegida, Modifier.weight(1f), f.accion) }
                        repeat(3 - fila.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
                if (otroMonto) {
                    Spacer(Modifier.height(4.dp))
                    TecladoNumerico(onTecla = { recibidoTexto = teclear(recibidoTexto, it) })
                }

                Spacer(Modifier.height(10.dp))
                if (cambio.suficiente) {
                    FilaMonto("Cambio", dinero(cambio.cambio), color = piel.exito, grande = true)
                } else {
                    FilaMonto("Faltan", dinero(cambio.falta), color = piel.peligro, grande = true)
                }
                ErrorDeCobro(vm)
                Spacer(Modifier.height(8.dp))
                BotonGrande(
                    texto = "Confirmar cobro ${dinero(total)}",
                    onClick = { vm.confirmarCobro(recibidoTexto) },
                    habilitado = cambio.suficiente,
                    cargando = vm.cobrando,
                    alto = AlturaBotonPrincipal,
                )
            }
            venta.metodo == MetodoPago.MIXTO -> {
                val efectivo = venta.efectivoMixto ?: 0.0
                val tarjeta = redondear2(total - efectivo)
                val falta = vm.faltaParaCobrar()
                Texto("Pago mixto", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
                FilaMonto("Total", dinero(total), grande = true)
                Texto("Teclea cuánto paga en efectivo; el resto va a la tarjeta.", color = piel.tintaSuave)
                Spacer(Modifier.height(6.dp))
                FilaMonto("Efectivo", montoTecleado(vm.efectivoMixtoTexto), color = piel.acento, grande = true)
                FilaMonto("Tarjeta (el resto)", dinero(maxOf(0.0, tarjeta)), color = piel.tinta, grande = true)
                Spacer(Modifier.height(8.dp))
                TecladoNumerico(onTecla = { vm.cambiarEfectivoMixto(teclear(vm.efectivoMixtoTexto, it)) })
                falta?.let { Texto(it, color = piel.aviso, modifier = Modifier.padding(top = 8.dp)) }
                Spacer(Modifier.height(8.dp))
                CampoReferenciaTarjeta(vm)
                ErrorDeCobro(vm)
                Spacer(Modifier.height(10.dp))
                Texto(
                    "Cobra ${dinero(maxOf(0.0, tarjeta))} en la terminal bancaria y toca el botón solo cuando diga «Aprobada».",
                    color = piel.tintaSuave,
                )
                Spacer(Modifier.height(10.dp))
                BotonGrande(
                    "Aprobada: registrar venta mixta",
                    onClick = { vm.confirmarCobro("") },
                    habilitado = falta == null,
                    cargando = vm.cobrando,
                    alto = AlturaBotonPrincipal,
                )
            }
            else -> {
                Texto("Cobro con tarjeta", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
                FilaMonto("Total a cobrar", dinero(total), grande = true)
                Texto(cot.desglose(), color = piel.tintaSuave, maxLineas = 2)
                Spacer(Modifier.height(8.dp))
                Texto(
                    "Cobra ${dinero(total)} en la terminal bancaria. Toca el botón de abajo solo cuando la terminal diga «Aprobada».",
                    color = piel.tintaSuave,
                    tamano = 17.sp,
                )
                Spacer(Modifier.height(10.dp))
                CampoReferenciaTarjeta(vm)
                ErrorDeCobro(vm)
                Spacer(Modifier.height(16.dp))
                BotonGrande(
                    texto = "Aprobada: registrar venta",
                    onClick = { vm.confirmarCobro("") },
                    cargando = vm.cobrando,
                    alto = AlturaBotonPrincipal,
                )
            }
        }
        Spacer(Modifier.height(10.dp))
        BotonContorno("Cancelar", vm::cerrarCobro, habilitado = !vm.cobrando)
    }
}

private class Ficha(val texto: String, val elegida: Boolean, val accion: () -> Unit)

@Composable
private fun ErrorDeCobro(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    vm.errorCobro?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(vertical = 6.dp)) }
}

/**
 * Últimos 4 dígitos o número de autorización de la terminal. Opcional. El API de cobro todavía no tiene un campo para
 * guardarlo, así que queda solo en este teléfono (se ve en el comprobante de aquí y en el Corte).
 */
@Composable
private fun CampoReferenciaTarjeta(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    OutlinedTextField(
        value = vm.referenciaTarjeta,
        onValueChange = { vm.referenciaTarjeta = it.filter { c -> c.isLetterOrDigit() }.take(12) },
        modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
        label = { Texto("Referencia de la terminal (opcional)", color = piel.tintaSuave, tamano = 16.sp) },
        placeholder = { Texto("Últimos 4 o autorización", color = piel.tintaSuave) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
        textStyle = TextStyle(color = piel.tinta, fontSize = 20.sp),
        shape = RoundedCornerShape(16.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = piel.acento,
            unfocusedBorderColor = piel.borde,
            cursorColor = piel.acento,
        ),
    )
}

@Composable
private fun FichaDeBillete(texto: String, elegida: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    Box(
        modifier
            .heightIn(min = AlturaBoton)
            .background(if (elegida) piel.destacado else piel.fondo, forma)
            .border(if (elegida) 3.dp else 1.dp, if (elegida) piel.acento else piel.borde, forma)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Monto(texto, tamano = 22.sp, color = if (elegida) piel.acento else piel.tinta, alineacion = TextAlign.Center)
    }
}

/**
 * PIN del gerente para una cortesía (con motivo) o un código de descuento (con el código). El PIN se comprueba en el
 * servidor antes de aplicarlo: nunca se guarda en el teléfono.
 */
@Composable
internal fun HojaAutorizar(vm: TaquillaViewModel, tipo: TipoAutorizacion) {
    val piel = LocalPiel.current
    var pin by rememberSaveable { mutableStateOf("") }
    var texto by rememberSaveable { mutableStateOf("") }

    HojaInferior(onCerrar = vm::cancelarAutorizacion) {
        Texto(
            if (tipo == TipoAutorizacion.CORTESIA) "Cortesía" else "Código de descuento",
            tamano = 22.sp,
            peso = FontWeight.Bold,
            modifier = Modifier.padding(vertical = 8.dp),
        )
        Texto(
            if (tipo == TipoAutorizacion.CORTESIA) "Los boletos salen sin cobro. Pide el PIN del gerente y un motivo."
            else "Pide el PIN del gerente y escribe el código.",
            color = piel.tintaSuave,
        )
        Spacer(Modifier.height(12.dp))
        CampoDeAutorizacion(
            valor = texto,
            onCambio = { texto = if (tipo == TipoAutorizacion.CODIGO) it.uppercase().take(24) else it.take(60) },
            etiqueta = if (tipo == TipoAutorizacion.CORTESIA) "Motivo (ej. invitado del cliente)" else "Código",
            teclado = KeyboardType.Ascii,
        )
        Spacer(Modifier.height(10.dp))
        CampoDeAutorizacion(
            valor = pin,
            onCambio = { pin = it.filter(Char::isDigit).take(8) },
            etiqueta = "PIN de gerente",
            teclado = KeyboardType.NumberPassword,
            oculto = true,
        )
        vm.errorAutorizar?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(top = 10.dp)) }
        Spacer(Modifier.height(14.dp))
        BotonGrande(
            if (tipo == TipoAutorizacion.CORTESIA) "Autorizar cortesía" else "Aplicar código",
            onClick = {
                if (tipo == TipoAutorizacion.CORTESIA) vm.autorizarCortesia(pin, texto) else vm.autorizarCodigo(pin, texto)
            },
            cargando = vm.verificandoPin,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(10.dp))
        BotonContorno("Cancelar", vm::cancelarAutorizacion, habilitado = !vm.verificandoPin)
    }
}

@Composable
internal fun CampoDeAutorizacion(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    teclado: KeyboardType,
    oculto: Boolean = false,
) {
    val piel = LocalPiel.current
    OutlinedTextField(
        value = valor,
        onValueChange = onCambio,
        modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
        label = { Texto(etiqueta, color = piel.tintaSuave, tamano = 16.sp) },
        singleLine = true,
        visualTransformation = if (oculto) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = teclado),
        textStyle = TextStyle(color = piel.tinta, fontSize = 20.sp),
        shape = RoundedCornerShape(16.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = piel.acento,
            unfocusedBorderColor = piel.borde,
            cursorColor = piel.acento,
        ),
    )
}

/** Éxito: folio grande, cambio a la vista y «Nueva venta». */
@Composable
internal fun VentaCobradaScreen(exito: ExitoVenta, onNueva: () -> Unit) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val cobro = exito.cobro
    // Las cifras grandes ya son enormes: con la letra del teléfono al 200 % no crecen más (no caben en una línea).
    val escala = LocalDensity.current.fontScale.coerceAtLeast(1f)
    fun cifra(sp: Float) = (sp / escala).sp
    val encabezado: @Composable ColumnScope.() -> Unit = {
        Icon(Icons.Outlined.CheckCircle, contentDescription = null, tint = piel.exito, modifier = Modifier.size(if (disp.apaisado) 64.dp else 96.dp))
        Spacer(Modifier.height(4.dp))
        Monto(if (exito.cortesia) "CORTESÍA" else "COBRADO", tamano = cifra(if (disp.apaisado) 36f else 48f), color = piel.exito)
        Texto("Folio", color = piel.tintaSuave)
        Monto(cobro.folio.ifBlank { "—" }, tamano = cifra(36f), color = piel.tinta)
    }
    val detalle: @Composable ColumnScope.() -> Unit = {
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp),
        ) {
            FilaMonto("Total", dinero(cobro.total), grande = true)
            if (cobro.boletos > 0) FilaMonto("Boletos", cobro.boletos.toString())
            FilaMonto("Pago", if (exito.cortesia) "Cortesía" else exito.metodo.etiqueta)
            if (exito.metodo == MetodoPago.MIXTO && exito.efectivoMixto != null && !exito.cortesia) {
                FilaMonto("En efectivo", dinero(exito.efectivoMixto))
                FilaMonto("Con tarjeta", dinero(maxOf(0.0, redondear2(cobro.total - exito.efectivoMixto))))
            } else if (exito.metodo == MetodoPago.EFECTIVO && exito.recibido != null) {
                FilaMonto("Recibido", dinero(exito.recibido))
            }
            exito.referencia?.let { FilaMonto("Referencia", it) }
        }
        if (exito.metodo == MetodoPago.EFECTIVO && exito.cambio != null && !exito.cortesia) {
            Spacer(Modifier.height(16.dp))
            Texto("Entrega de cambio", color = piel.tintaSuave)
            Monto(dinero(exito.cambio), tamano = cifra(56f), color = if (exito.cambio > 0) piel.acento else piel.tintaSuave)
        }
        if (exito.totalCambioDistinto) {
            Spacer(Modifier.height(12.dp))
            Texto(
                "El total final fue ${dinero(cobro.total)}. Revisa el cambio antes de entregarlo.",
                color = piel.aviso,
                alineacion = TextAlign.Center,
            )
        }
    }

    if (disp.dosPaneles) {
        Row(Modifier.fillMaxSize().padding(20.dp), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            Column(
                Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
                content = encabezado,
            )
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.SpaceBetween) {
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), content = detalle)
                Spacer(Modifier.height(10.dp))
                BotonGrande("Nueva venta", onClick = onNueva, alto = AlturaBotonPrincipal)
            }
        }
    } else {
        ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) {
            Column(Modifier.fillMaxSize()) {
                Column(
                    Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    encabezado()
                    Spacer(Modifier.height(16.dp))
                    detalle()
                }
                Column(Modifier.fillMaxWidth().background(piel.superficie).padding(horizontal = 20.dp, vertical = 12.dp)) {
                    BotonGrande("Nueva venta", onClick = onNueva, alto = AlturaBotonPrincipal)
                }
            }
        }
    }
}
