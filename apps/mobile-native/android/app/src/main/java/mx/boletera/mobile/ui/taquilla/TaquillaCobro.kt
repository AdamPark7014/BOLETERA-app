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
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.focus.onFocusEvent
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Ph

/** Lo que hace el botón fijo de abajo de la hoja de cobro, según el método. */
private class AccionDeCobro(val texto: String, val habilitada: Boolean, val onClick: () -> Unit)

/**
 * Cobro: efectivo con cambio, tarjeta con referencia opcional, mixto (parte en efectivo, el resto con tarjeta)
 * y cortesía autorizada. El total y su desglose vienen del servidor; aquí solo se leen.
 *
 * El método se elige aquí arriba, siempre a la vista, y cada venta nueva parte de Efectivo (TQ-B2): así no se cobra
 * con el método de la venta anterior ni queda inalcanzable con letra grande u horizontal. Confirmar y Cancelar viven
 * en el pie fijo (TQ-G3): no se pierden al desplazar el teclado.
 *
 * Con tarjeta o mixto la cifra que se teclea en la terminal del banco no se enseña hasta que el servidor la confirma
 * para esta venta y esta forma de pago (TQ-A4-01/02): el botón queda apagado y dice por qué.
 *
 * Teléfono acostado (TQ-A4-05): dos columnas, para que las fichas de efectivo y «Cambio» no queden bajo el pie fijo.
 */
@Composable
internal fun HojaDeCobro(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val cot = vm.cotizacion as? Cotizacion.Lista ?: return
    val total = cot.total
    val venta = vm.ventaActual() ?: return
    var recibidoTexto by rememberSaveable { mutableStateOf("") }
    var otroMonto by rememberSaveable { mutableStateOf(false) }
    var otroMixto by rememberSaveable { mutableStateOf(false) }
    val cambio = calcularCambio(total, recibidoTexto)
    val faltaMixto = vm.faltaParaCobrar()
    val confirmado = vm.totalConfirmado
    val textoEspera = if (vm.verificando) TotalConfirmado.BOTON_CONFIRMANDO else TotalConfirmado.BOTON_SIN_CONFIRMAR
    val sinSenalEstimado = cot.estimado
    // T8: con los lugares ocupados por otro aparato, o mientras se apartan, el botón dice por qué no cobra.
    val apartadoActual = vm.apartado
    val accion = when {
        apartadoActual is EstadoApartado.Ocupado -> AccionDeCobro("Lugares ocupados", false) {}
        apartadoActual == EstadoApartado.Apartando -> AccionDeCobro("Apartando lugares…", false) {}
        venta.cortesia -> AccionDeCobro("Registrar cortesía", true) { vm.confirmarCobro("") }
        !confirmado -> AccionDeCobro(textoEspera, false) {}
        // Un solo texto a cualquier tamaño de letra (A6-TAQUILLA-05): «Cobrar $450.00» cabe en un renglón también a 2.0.
        venta.metodo == MetodoPago.EFECTIVO && sinSenalEstimado ->
            AccionDeCobro("Cobrar ${dinero(total)} · sin señal", cambio.suficiente) { vm.confirmarCobro(recibidoTexto) }
        venta.metodo == MetodoPago.EFECTIVO -> AccionDeCobro("Cobrar ${dinero(total)}", cambio.suficiente) { vm.confirmarCobro(recibidoTexto) }
        venta.metodo == MetodoPago.MIXTO -> AccionDeCobro("Aprobada: registrar venta mixta", faltaMixto == null) { vm.confirmarCobro("", total) }
        else -> AccionDeCobro("Aprobada: registrar venta", true) { vm.confirmarCobro("", total) }
    }
    val enCurso = vm.cobrando

    // El cambio (o lo que falta) es la cifra que el cajero necesita al cobrar en efectivo: vive en el pie fijo, encima del botón,
    // para que a letra 2.0 no quede a medias detrás de él (A6-TAQUILLA-05).
    val filaCambio: (@Composable () -> Unit)? = if (venta.metodo == MetodoPago.EFECTIVO && !venta.cortesia) {
        {
            if (cambio.suficiente) FilaMonto("Cambio", dinero(cambio.cambio), color = piel.exito, grande = true, destacada = true)
            else FilaMonto("Faltan", dinero(cambio.falta), color = piel.peligro, grande = true, destacada = true)
        }
    } else null

    HojaInferior(onCerrar = vm::cerrarCobro, pie = { PieDeCobro(vm, accion, filaCambio) }) {
        if (vm.terminalYaCobro) {
            Texto(
                "La terminal del banco ya cobró esta venta; solo falta registrarla. No la cobres otra vez.",
                color = piel.aviso,
                peso = FontWeight.SemiBold,
                modifier = Modifier.padding(bottom = 8.dp),
            )
        }
        // T8: lugares apartados con su cuenta regresiva (o por qué no se pudo apartar).
        LineaDeApartado(vm)
        when {
            venta.cortesia -> {
                Texto("Cortesía", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
                FilaMonto("Valor de los boletos", dinero(total), grande = true)
                FilaMonto("Se cobra", dinero(0.0), color = piel.exito, grande = true)
                Texto("Motivo: ${venta.motivoCortesia}. Queda registrada con tu nombre y el PIN del gerente.", color = piel.tintaSuave)
            }
            venta.metodo == MetodoPago.EFECTIVO -> {
                val izquierda: @Composable ColumnScope.() -> Unit = {
                    EncabezadoDeCobro(vm, compacto = disp.apaisado)
                    FilaMonto("Total", dinero(total), grande = true)
                    cot.desgloseSiAporta()?.let { Texto(it.sinCifrasHuerfanas(), color = piel.tintaSuave, maxLineas = 2) }
                    EstadoDelTotal(vm)
                    FilaMonto(
                        "Recibido",
                        dinero(cambio.recibido),
                        color = if (recibidoTexto.isBlank()) piel.tintaSuave else piel.acento,
                        grande = true,
                    )
                }
                val derecha: @Composable ColumnScope.() -> Unit = {
                    val fichas = opcionesEfectivoRapido(total).map { monto ->
                        val esExacto = Math.abs(monto - total) < 0.005
                        val recibidoActual = if (recibidoTexto.isBlank()) total else (montoDeTexto(recibidoTexto) ?: -1.0)
                        Ficha(if (esExacto) "Exacto" else billete(monto), Math.abs(recibidoActual - monto) < 0.005) {
                            recibidoTexto = if (esExacto) "" else monto.toString().removeSuffix(".0")
                            otroMonto = false
                        }
                    } + Ficha("Otro", otroMonto) { otroMonto = !otroMonto }
                    FilasDeFichas(fichas)
                    if (otroMonto) {
                        Spacer(Modifier.height(4.dp))
                        TecladoNumerico(onTecla = { recibidoTexto = teclear(recibidoTexto, it) })
                    }
                }
                DosColumnasSiApaisado(disp.apaisado, izquierda, derecha)
            }
            venta.metodo == MetodoPago.MIXTO -> {
                val efectivo = venta.efectivoMixto ?: 0.0
                val tarjeta = redondear2(total - efectivo)
                val izquierda: @Composable ColumnScope.() -> Unit = {
                    EncabezadoDeCobro(vm, compacto = disp.apaisado)
                    FilaMonto("Total", if (confirmado) dinero(total) else "…", grande = true)
                    EstadoDelTotal(vm)
                    Texto("¿Cuánto paga en efectivo? El resto va a la tarjeta.", color = piel.tintaSuave)
                    Spacer(Modifier.height(6.dp))
                    FilaMonto("Efectivo", montoTecleado(vm.efectivoMixtoTexto), grande = true)
                    FilaMonto(
                        "Tarjeta (el resto)",
                        if (confirmado) dinero(maxOf(0.0, tarjeta)) else "…",
                        color = piel.tinta,
                        grande = true,
                    )
                }
                val derecha: @Composable ColumnScope.() -> Unit = {
                    // Atajos de efectivo y «Otro monto»: el teclado solo se abre si hace falta (TQ-G3).
                    val actual = montoDeTexto(vm.efectivoMixtoTexto)
                    val fichas = opcionesEfectivoMixto(total).map { monto ->
                        Ficha(billete(monto), actual != null && Math.abs(actual - monto) < 0.005) {
                            vm.cambiarEfectivoMixto(monto.toString().removeSuffix(".0"))
                            otroMixto = false
                        }
                    } + Ficha("Otro", otroMixto) { otroMixto = !otroMixto }
                    FilasDeFichas(fichas)
                    if (otroMixto) {
                        Spacer(Modifier.height(4.dp))
                        TecladoNumerico(onTecla = { vm.cambiarEfectivoMixto(teclear(vm.efectivoMixtoTexto, it)) })
                    }
                    faltaMixto?.let { Texto(it, color = piel.aviso, modifier = Modifier.padding(top = 8.dp)) }
                    Spacer(Modifier.height(8.dp))
                    CampoReferenciaTarjeta(vm)
                    Spacer(Modifier.height(8.dp))
                    if (confirmado) {
                        // Una línea: si el total de la orden cambia, el aviso de arriba (avisoDeTotal) dice cuánto ajustar.
                        Texto("Cobra ${dinero(maxOf(0.0, tarjeta))} en la terminal y toca cuando diga «Aprobada».", color = piel.tintaSuave)
                    }
                }
                DosColumnasSiApaisado(disp.apaisado, izquierda, derecha)
            }
            else -> {
                val izquierda: @Composable ColumnScope.() -> Unit = {
                    EncabezadoDeCobro(vm, compacto = disp.apaisado)
                    FilaMonto("Total a cobrar", if (confirmado) dinero(total) else "…", grande = true)
                    if (confirmado) cot.desgloseSiAporta()?.let { Texto(it.sinCifrasHuerfanas(), color = piel.tintaSuave, maxLineas = 2) }
                    EstadoDelTotal(vm)
                }
                val derecha: @Composable ColumnScope.() -> Unit = {
                    if (confirmado) {
                        Texto("Cobra ${dinero(total)} en la terminal y toca cuando diga «Aprobada».", color = piel.tintaSuave, tamano = 17.sp)
                    } else if (!enCurso) {
                        Texto(TotalConfirmado.ESPERA, color = piel.tintaSuave, tamano = 17.sp)
                    }
                    Spacer(Modifier.height(10.dp))
                    CampoReferenciaTarjeta(vm)
                }
                DosColumnasSiApaisado(disp.apaisado, izquierda, derecha)
            }
        }
        // T2: nombre, correo y celular del comprador (opcional): con ellos se le mandan sus boletos.
        FilaDeComprador(vm)
    }
    if (vm.hojaComprador) HojaComprador(vm)
}

/** «Cobro» y el selector de método: lo primero de la hoja (en horizontal, sin el título para ganar alto). */
@Composable
private fun EncabezadoDeCobro(vm: TaquillaViewModel, compacto: Boolean) {
    // El mismo título en vertical y acostado; acostado, más chico para no gastar alto (A6-TAQUILLA-17).
    if (!compacto) {
        Texto("Cobro", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(top = 4.dp, bottom = 8.dp))
    } else {
        Texto("Cobro", tamano = 20.sp, peso = FontWeight.Bold, modifier = Modifier.padding(bottom = 4.dp))
    }
    SelectorDeMetodo(vm, conIconos = true)
    Spacer(Modifier.height(6.dp))
}

/** Teléfono acostado: lo del lado izquierdo y lo del derecho van lado a lado; si no, una columna. */
@Composable
internal fun DosColumnasSiApaisado(
    apaisado: Boolean,
    izquierda: @Composable ColumnScope.() -> Unit,
    derecha: @Composable ColumnScope.() -> Unit,
) {
    if (apaisado) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Column(Modifier.weight(1f), content = izquierda)
            Column(Modifier.weight(1f), content = derecha)
        }
    } else {
        Column(Modifier.fillMaxWidth()) {
            izquierda()
            Spacer(Modifier.height(6.dp))
            derecha()
        }
    }
}

/**
 * Qué pasa con el total: confirmándose con el servidor (con su progreso), sin poder confirmarse (con «Reintentar») o
 * confirmado (y, si cambió, cuánto cobrar). Nunca una cifra de terminal sin confirmar.
 */
@Composable
private fun EstadoDelTotal(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val estimado = (vm.cotizacion as? Cotizacion.Lista)?.estimado == true
    when {
        // Sin señal en efectivo se cobra con un total estimado: se dice, y se dice que el servidor lo confirma al enviar.
        estimado -> Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Texto("Sin señal · reintentando…", color = piel.aviso, peso = FontWeight.SemiBold)
            Texto(VentaSinSenal.TOTAL_ESTIMADO + " " + VentaSinSenal.SE_ENVIA_SOLA, color = piel.tintaSuave)
        }
        vm.verificando -> Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(color = piel.acento, strokeWidth = 3.dp, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(10.dp))
            Texto(TotalConfirmado.CONFIRMANDO, color = piel.tintaSuave, modifier = Modifier.weight(1f))
        }
        vm.errorVerificacion != null -> Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Texto(vm.errorVerificacion.orEmpty(), color = piel.peligro, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            BotonContorno("Reintentar", vm::verificarTotal)
        }
        vm.avisoDeTotal != null -> Texto(
            vm.avisoDeTotal.orEmpty(),
            color = piel.aviso,
            peso = FontWeight.SemiBold,
            modifier = Modifier.padding(vertical = 6.dp),
        )
        // «Total calculado por el servidor…» se quitó: era jerga. Si la orden fija otra cifra, `avisoDeTotal` (arriba) dice cuánto ajustar.
    }
}

/** Pie fijo de la hoja: el error del cobro, el botón de confirmar y «Cancelar» (lado a lado si el teléfono está acostado). */
@Composable
private fun ColumnScope.PieDeCobro(vm: TaquillaViewModel, accion: AccionDeCobro, filaCambio: (@Composable () -> Unit)? = null) {
    val cfg = LocalConfiguration.current
    // Botones del pie: la letra se acota a 1.5 para que «Cobrar $450.00» no pase a dos renglones ni se corte.
    mx.boletera.mobile.ui.comun.ConLetraAcotada(1.5f) {
    Column {
    filaCambio?.invoke()
    ErrorDeCobro(vm)
    if (cfg.screenWidthDp > cfg.screenHeightDp) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            BotonContorno("Cancelar", vm::cerrarCobro, Modifier.weight(0.4f), habilitado = !vm.cobrando)
            BotonGrande(
                accion.texto, accion.onClick, Modifier.weight(0.6f), habilitado = accion.habilitada,
                cargando = vm.cobrando, alto = AlturaBotonPrincipal,
            )
        }
    } else {
        BotonGrande(accion.texto, accion.onClick, habilitado = accion.habilitada, cargando = vm.cobrando, alto = AlturaBotonPrincipal)
        Spacer(Modifier.height(8.dp))
        BotonContorno("Cancelar", vm::cerrarCobro, habilitado = !vm.cobrando)
    }
    }
    }
}

/** Las fichas llenan todo el ancho, de tres en tres (no dejan un hueco a la derecha). */
@Composable
private fun FilasDeFichas(fichas: List<Ficha>) {
    fichas.chunked(3).forEach { fila ->
        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            fila.forEach { f -> FichaDeBillete(f.texto, f.elegida, Modifier.weight(1f), f.accion) }
            repeat(3 - fila.size) { Spacer(Modifier.weight(1f)) }
        }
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
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun CampoReferenciaTarjeta(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    // Al tocar el campo se desplaza hasta quedar a la vista, sobre el pie fijo y el teclado (TQ-A4-14).
    val aVista = remember { androidx.compose.foundation.relocation.BringIntoViewRequester() }
    val alcance = rememberCoroutineScope()
    OutlinedTextField(
        value = vm.referenciaTarjeta,
        onValueChange = { vm.referenciaTarjeta = it.filter { c -> c.isLetterOrDigit() }.take(12) },
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = AlturaBoton)
            .padding(top = 6.dp)
            .bringIntoViewRequester(aVista)
            .onFocusEvent { if (it.isFocused) alcance.launch { aVista.bringIntoView() } },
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
        // Los billetes («$500», «Exacto», «Otro») no pasan de 1.3: en un tercio del ancho no caben a 2.0 y se cortaban (TQ-A4-11).
        mx.boletera.mobile.ui.comun.ConLetraAcotada {
            Monto(texto, tamano = 22.sp, color = if (elegida) piel.acento else piel.tinta, alineacion = TextAlign.Center)
        }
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

/**
 * Éxito de la venta, UN solo componente para efectivo, tarjeta, mixto y cortesía (TQ-B1). Lo primero que se lee, bajo
 * «COBRADO», es lo que el cajero necesita hacer ahora: en efectivo, el cambio a entregar en grande y en verde; en
 * tarjeta, el total cobrado. El folio y el resto del detalle van debajo, y «Nueva venta» queda fija abajo sin tapar nada.
 */
@Composable
internal fun VentaCobradaScreen(
    exito: ExitoVenta,
    onNueva: () -> Unit,
    onEntregar: (() -> Unit)? = null,
    /** T1: mandar los boletos al cliente (WhatsApp, correo u otra app). Null si la venta aún no llega al servidor. */
    onEnviar: (() -> Unit)? = null,
    /** T3: anular esta venta con el PIN del gerente. Null si aún no hay orden. */
    onAnular: (() -> Unit)? = null,
    /** T5: ventas guardadas sin señal que esperan enviarse (con esta incluida). */
    pendientes: Int = 0,
) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val cobro = exito.cobro
    val hero = heroDeExito(exito.metodo, exito.cortesia, exito.cambio, cobro.total)
    // Las cifras grandes ya son enormes: con la letra del teléfono al 200 % no crecen más (no caben en una línea).
    val escala = LocalDensity.current.fontScale.coerceAtLeast(1f)
    fun cifra(sp: Float) = (sp / escala).sp
    val encabezado: @Composable ColumnScope.() -> Unit = {
        // Si la terminal del banco quedó con otra cifra que la orden, eso se lee ANTES que el total (A6-TAQUILLA-03).
        if (exito.incidente && exito.aviso != null) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(bottom = 12.dp)
                    .background(piel.aviso.copy(alpha = 0.16f), RoundedCornerShape(16.dp))
                    .border(2.dp, piel.aviso, RoundedCornerShape(16.dp))
                    .padding(14.dp),
            ) {
                Texto("Revisa la terminal", peso = FontWeight.Bold, tamano = 20.sp, color = piel.aviso)
                Texto(exito.aviso, peso = FontWeight.SemiBold)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            Icon(Icons.Outlined.CheckCircle, contentDescription = null, tint = piel.exito, modifier = Modifier.size(if (disp.apaisado) 40.dp else 56.dp))
            Spacer(Modifier.width(12.dp))
            Monto(if (exito.cortesia) "CORTESÍA" else "COBRADO", tamano = cifra(if (disp.apaisado) 32f else 40f), color = piel.exito)
        }
        Spacer(Modifier.height(if (disp.apaisado) 8.dp else 16.dp))
        Texto(hero.etiqueta, color = piel.tintaSuave, alineacion = TextAlign.Center, tamano = 20.sp, peso = FontWeight.SemiBold)
        Monto(
            dinero(hero.monto),
            tamano = cifra(if (hero.esCambio) (if (disp.apaisado) 64f else 80f) else 56f),
            color = if (hero.esCambio) piel.exito else piel.tinta,
            alineacion = TextAlign.Center,
        )
        if (exito.sinEnviar) {
            Spacer(Modifier.height(10.dp))
            Pastilla(VentaSinSenal.textoPendientes(maxOf(1, pendientes)) + " · sin señal", piel.aviso, conPunto = true)
        }
    }
    val detalle: @Composable ColumnScope.() -> Unit = {
        exito.aviso?.takeIf { !exito.incidente }?.let {
            Texto(
                it,
                color = piel.aviso,
                peso = FontWeight.SemiBold,
                alineacion = TextAlign.Center,
                modifier = Modifier.padding(bottom = 12.dp),
            )
        }
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp),
        ) {
            // El total solo aparte cuando la cifra grande de arriba es OTRA (el cambio, o la cortesía): si no, saldría dos veces.
            if (hero.esCambio || exito.cortesia) FilaMonto("Total", dinero(cobro.total), grande = true)
            if (cobro.boletos > 0) FilaMonto("Boletos", cobro.boletos.toString())
            FilaMonto("Pago", if (exito.cortesia) "Cortesía" else exito.metodo.etiqueta)
            if (exito.metodo == MetodoPago.MIXTO && exito.efectivoMixto != null && !exito.cortesia) {
                FilaMonto("En efectivo", dinero(exito.efectivoMixto))
                FilaMonto("Con tarjeta", dinero(maxOf(0.0, redondear2(cobro.total - exito.efectivoMixto))))
            } else if (exito.metodo == MetodoPago.EFECTIVO && exito.recibido != null) {
                FilaMonto("Recibido", dinero(exito.recibido))
            }
            exito.referencia?.let { FilaMonto("Referencia", it) }
            Spacer(Modifier.height(6.dp))
            if (exito.sinEnviar) {
                // Todavía no hay orden en el servidor: ni folio ni recibo. Se dice qué sigue, sin alarmar.
                Texto("Venta guardada en este teléfono", peso = FontWeight.SemiBold)
                Texto(
                    "Entrega los boletos como siempre. " + VentaSinSenal.SE_ENVIA_SOLA +
                        " El total final lo fija el servidor al recibirla.",
                    color = piel.tintaSuave,
                )
            } else {
                Texto("Folio", color = piel.tintaSuave)
                // Monoespaciado y en una línea: la O y el 0 se distinguen y el folio nuevo (ORD-XXXX-XXXX-XXXX) no se parte.
                Folio(cobro.folio, Modifier.fillMaxWidth().padding(top = 2.dp), tamano = cifra(26f), peso = FontWeight.Bold)
            }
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
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.Center, content = detalle)
                Spacer(Modifier.height(10.dp))
                AccionesDeExito(onNueva, onEntregar, onEnviar, onAnular)
            }
        }
    } else {
        ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) {
            Column(Modifier.fillMaxSize()) {
                Column(
                    Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    encabezado()
                    Spacer(Modifier.height(16.dp))
                    detalle()
                    // Aire igual a la barra de abajo: lo último nunca queda debajo de «Nueva venta».
                    Spacer(Modifier.height(24.dp))
                }
                Column(Modifier.fillMaxWidth().background(piel.superficie).padding(horizontal = 20.dp, vertical = 12.dp)) {
                    AccionesDeExito(onNueva, onEntregar, onEnviar, onAnular)
                }
            }
        }
    }
}

/**
 * Lo que sigue después de cobrar: «Nueva venta» (lo más común) y, aparte, mandar los boletos al cliente (T1), «Entregar» de esta
 * misma orden sin volver a buscar el folio (TQ-A4-21) y «Anular» (T3, con el PIN del gerente). Lo menos común, más chico.
 */
@Composable
private fun AccionesDeExito(onNueva: () -> Unit, onEntregar: (() -> Unit)?, onEnviar: (() -> Unit)?, onAnular: (() -> Unit)?) {
    val piel = LocalPiel.current
    BotonGrande("Nueva venta", onClick = onNueva, alto = AlturaBotonPrincipal)
    if (onEnviar != null) {
        Spacer(Modifier.height(8.dp))
        BotonContorno("Enviar boletos al cliente", onEnviar, color = piel.acento, icono = Ph.Export)
    }
    if (onEntregar != null || onAnular != null) {
        Spacer(Modifier.height(8.dp))
        // «Marcar entregada» es el estado de la orden (no se confunde con «Enviar boletos»); «Anular» es lo menos común y va como
        // texto, no como otro botón de contorno: tres cajas iguales debajo de «Nueva venta» eran ruido (capturas reales de Android).
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (onEntregar != null) BotonContorno("Marcar entregada", onEntregar, Modifier.weight(1f), color = piel.tinta, alto = 56.dp)
            if (onAnular != null) {
                Box(
                    Modifier
                        .weight(if (onEntregar != null) 0.8f else 1f)
                        .heightIn(min = 56.dp)
                        .clickable(role = Role.Button, onClickLabel = "Anular esta venta", onClick = onAnular),
                    contentAlignment = Alignment.Center,
                ) {
                    Texto("Anular venta", color = piel.peligro, peso = FontWeight.SemiBold, tamano = 17.sp, alineacion = TextAlign.Center)
                }
            }
        }
    }
}
