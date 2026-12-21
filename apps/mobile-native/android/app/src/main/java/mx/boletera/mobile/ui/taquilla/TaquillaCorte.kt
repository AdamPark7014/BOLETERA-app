package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Savings
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Ph

/** Corte: lo que lleva el turno y el cierre con el efectivo contado. */
@Composable
internal fun CorteScreen(vm: TaquillaViewModel, enLinea: Boolean = true) {
    // Al entrar y cada 30 s mientras se ve: el corte tiene que reflejar las ventas de ahora.
    LaunchedEffect(vm.turno?.sessionId) {
        while (true) {
            vm.cargarResumen()
            delay(30_000)
        }
    }
    when (val r = vm.resumen) {
        CargaPersonal.Cargando -> EstadoCargando(texto = "Calculando el corte…", onReintentar = vm::cargarResumen)
        is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::cargarResumen)
        is CargaPersonal.Listo -> ResumenDelTurno(vm, r.datos, enLinea)
    }
    if (vm.hojaCierre) (vm.resumen as? CargaPersonal.Listo)?.datos?.let { HojaDeCierre(vm, it) }
    if (vm.hojaRetiro) HojaDeRetiro(vm)
}

@Composable
private fun ResumenDelTurno(vm: TaquillaViewModel, r: PosResumen, enLinea: Boolean) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val inicio = r.inicio ?: vm.turno?.inicio
    val duracion = duracionDeTurnoLargo(inicio)
    val largo = duracion != null
    // En tablet el corte no se estira de lado a lado: ancho máximo y centrado; en dos paneles (tableta o teléfono acostado)
    // las cifras y las acciones van a la izquierda y las últimas ventas a la derecha.
    // En dos paneles (tableta o teléfono acostado) cada columna se desplaza por su cuenta bajo la cabecera fija: antes, al bajar la
    // lista de ventas de la derecha, la izquierda se quedaba en blanco (A6-TAQUILLA-28).
    val desplazamiento = rememberScrollState()
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
    Column(
        Modifier
            .widthIn(max = if (disp.dosPaneles) 1100.dp else 720.dp)
            .fillMaxHeight()
            .then(if (disp.dosPaneles) Modifier else Modifier.verticalScroll(desplazamiento))
            .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            // «Turno desde las 11:22» si es de hoy; con fecha y la duración real si no (ámbar desde las 12 horas).
            Texto(
                etiquetaDeTurno(inicio) + if (duracion != null) " · lleva $duracion" else "",
                color = if (largo || !esDeHoyEnMexico(inicio)) piel.aviso else piel.tintaSuave,
                peso = if (largo) FontWeight.SemiBold else FontWeight.Normal,
                modifier = Modifier.weight(1f),
            )
            Box(
                Modifier
                    .size(AlturaBoton)
                    .background(piel.superficie, RoundedCornerShape(16.dp))
                    .tocable("Actualizar el corte", true, vm::cargarResumen),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Refresh, contentDescription = "Actualizar", tint = piel.tinta, modifier = Modifier.size(30.dp))
            }
        }
        // Sin señal: se ve el último dato, con su sello (TQ-A4-19).
        if (!enLinea) {
            Spacer(Modifier.height(6.dp))
            Texto(
                "Sin señal: es el último dato${vm.resumenCargadoMs?.let { " (de las " + horaDeMs(it) + ")" } ?: ""}. Se actualiza al volver la señal.",
                color = piel.aviso,
                peso = FontWeight.SemiBold,
            )
        }
        Spacer(Modifier.height(8.dp))

        val cifras: @Composable ColumnScope.() -> Unit = {
            // Lo más importante: cuánto efectivo debe haber en la caja.
            Column(
                Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(18.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Texto("Efectivo que debe haber en caja", color = piel.tintaSuave, alineacion = TextAlign.Center)
                // v2: la cifra que importa va en la tinta normal y más grande (56 sp); el color de la pestaña no la tiñe.
                Monto(dinero(r.efectivoEsperado), tamano = 56.sp, color = piel.tinta)
            }
            Spacer(Modifier.height(14.dp))
            // Las acciones del corte van arriba, sin desplazar (TQ-A4-12): «Cerrar turno» es lo principal.
            // Verde sólido y con letra oscura: es una acción principal, no se debe ver apagada.
            BotonGrande(
                "Cerrar turno",
                onClick = vm::abrirCierre,
                // Con ventas sin enviar el efectivo no cuadra con el servidor: primero se envían (T5).
                habilitado = vm.pendientes == 0,
                // v2 §4.11: «Cerrar turno» es la acción final, en neutro: ni dorado de acción ni verde de dinero.
                fondo = piel.destacado,
                tinta = piel.sobreDestacado,
                alto = AlturaBotonPrincipal,
            )
            if (vm.pendientes > 0) {
                Spacer(Modifier.height(8.dp))
                Texto(VentaSinSenal.textoNoCerrar(vm.pendientes), color = piel.aviso, peso = FontWeight.SemiBold)
                if (vm.rechazadas > 0) {
                    Texto(
                        "${vm.rechazadas} ${if (vm.rechazadas == 1) "no la aceptó" else "no las aceptó"} el servidor: avisa a tu supervisor.",
                        color = piel.peligro,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
                Spacer(Modifier.height(8.dp))
                BotonContorno("Enviar ahora", onClick = { vm.enviarPendientes(incluirRechazadas = true) }, habilitado = !vm.enviandoPendientes, color = piel.aviso, icono = Ph.ArrowsClockwise)
            }
            Spacer(Modifier.height(10.dp))
            // «Retirar efectivo» saca dinero de la caja a media jornada (pide el PIN del gerente).
            BotonContorno("Retirar efectivo de la caja", onClick = vm::abrirRetiro, icono = Icons.Outlined.Savings)
            Spacer(Modifier.height(14.dp))
            Column(Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp)) {
                FilaMonto("Fondo inicial", dinero(r.fondo))
                FilaMonto("Ventas en efectivo", dinero(r.efectivo))
                if (r.retiros > 0.004) FilaMonto("Retiros", "−" + dinero(r.retiros), color = piel.aviso)
                FilaMonto("Ventas con tarjeta", dinero(r.tarjeta))
                FilaMonto("Total vendido", dinero(r.ventaTotal), grande = true)
                FilaMonto("Ventas", r.transacciones.toString())
                if (r.cortesias > 0) FilaMonto("Cortesías", r.cortesias.toString())
                if (vm.pendientes > 0) FilaMonto("Por enviar (sin señal)", vm.pendientes.toString(), color = piel.aviso)
            }
        }
        val ventas: @Composable ColumnScope.() -> Unit = {
            Texto("Últimas ventas", tamano = 20.sp, peso = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            if (r.recientes.isEmpty()) {
                Texto("Todavía no hay ventas en este turno.", color = piel.tintaSuave)
            } else {
                r.recientes.forEach { v -> FilaDeVentaReciente(vm, v) }
            }
        }
        if (disp.dosPaneles) {
            Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), content = cifras)
                Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), content = ventas)
            }
        } else {
            cifras()
            Spacer(Modifier.height(16.dp))
            ventas()
        }
        Spacer(Modifier.height(12.dp))
    }
    }
}

/**
 * Una venta del turno: folio y detalle a la izquierda y el importe a la derecha. Con letra grande el importe baja
 * debajo del folio en vez de encimarlo (TQ-A4-18). El folio nunca se corta: parte en dos líneas si hace falta.
 */
@Composable
private fun FilaDeVentaReciente(vm: TaquillaViewModel, v: PosVentaReciente) {
    val piel = LocalPiel.current
    val detalle = listOfNotNull(
        horaCorta(v.creada).takeIf { it.isNotBlank() },
        "${v.boletos} ${if (v.boletos == 1) "boleto" else "boletos"}",
        etiquetaDeMetodoDeVenta(v, vm.mixtoDe(v.orderId)),
        vm.referenciaDe(v.orderId)?.let { "ref. $it" },
    ).joinToString(" · ")
    // T3/T4: tocar una venta abre qué hacer con ella (reenviar sus boletos o anularla con el PIN del gerente).
    val alTocar = Modifier
        .fillMaxWidth()
        .heightIn(min = 56.dp)
        .clickable(role = Role.Button, onClickLabel = "Ver la venta ${v.folio}") { vm.elegirVenta(v) }
        .padding(vertical = 8.dp)
    if (LocalDensity.current.fontScale > 1.3f) {
        Column(alTocar) {
            Folio(v.folio, Modifier.fillMaxWidth())
            Texto(detalle, color = piel.tintaSuave)
            Monto(dinero(v.total), tamano = 22.sp)
        }
    } else {
        Row(alTocar, verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Folio(v.folio, Modifier.fillMaxWidth())
                Texto(detalle, color = piel.tintaSuave)
            }
            Spacer(Modifier.width(10.dp))
            Monto(dinero(v.total), tamano = 22.sp)
        }
    }
}

/** Cierre: cuenta el efectivo (en un total o por billetes y monedas), ve la diferencia y, si es grande, el PIN del gerente. */
@Composable
private fun HojaDeCierre(vm: TaquillaViewModel, r: PosResumen) {
    val piel = LocalPiel.current
    var contadoTexto by rememberSaveable { mutableStateOf("") }
    var pin by rememberSaveable { mutableStateOf("") }
    var porBilletes by rememberSaveable { mutableStateOf(false) }
    val conteo = remember { mutableStateMapOf<Double, Int>() }
    val contado = if (porBilletes) totalDeDenominaciones(conteo).takeIf { conteo.values.any { it > 0 } } else montoDeTexto(contadoTexto)
    val diferencia = if (contado == null) 0.0 else redondear2(contado - r.efectivoEsperado)
    val pidePin = contado != null && vm.cierreNecesitaPin(contado)
    val listo = contado != null && (!pidePin || pin.isNotBlank())

    val disp = rememberDisposicion()
    HojaInferior(
        onCerrar = vm::cancelarCierre,
        // «Cerrar turno» y «Cancelar» siempre a la vista, también con el teléfono acostado o con el PIN pedido (TQ-A4-06, 13).
        pie = {
            // Con letra grande el teclado queda debajo del desplazamiento: la cifra que se va tecleando (y si cuadra) viaja en el
            // pie, junto a los botones, para verla mientras se teclea (A6-TAQUILLA-06).
            if (disp.letraGrande && !disp.apaisado) {
                CifraVivaEnPie(
                    etiqueta = "Contado",
                    valor = if (porBilletes) dinero(contado ?: 0.0) else montoTecleado(contadoTexto),
                    detalle = when {
                        contado == null -> null
                        Math.abs(diferencia) < 0.005 -> "Cuadra" to piel.exito
                        diferencia > 0 -> "Sobran ${dinero(diferencia)}" to piel.aviso
                        else -> "Faltan ${dinero(-diferencia)}" to piel.peligro
                    },
                )
            }
            PieDeAccion(
                textoPrincipal = "Cerrar turno",
                onPrincipal = { contado?.let { vm.cerrarTurno(it, if (pidePin) pin else "") } },
                onCancelar = vm::cancelarCierre,
                habilitado = listo,
                cargando = vm.cerrando,
                error = vm.errorCierre,
            )
        },
    ) {
        val resumen: @Composable ColumnScope.() -> Unit = {
            Texto("Cerrar turno", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            FilaMonto("Debe haber en caja", dinero(r.efectivoEsperado))
            FilaMonto(
                "Efectivo contado",
                if (porBilletes) dinero(contado ?: 0.0) else montoTecleado(contadoTexto),
                color = piel.acento,
                grande = true,
            )
            Spacer(Modifier.height(6.dp))
            BotonContorno(
                if (porBilletes) "Teclear el total" else "Contar por billetes y monedas",
                onClick = { porBilletes = !porBilletes },
            )
            if (contado != null) {
                Spacer(Modifier.height(12.dp))
                when {
                    Math.abs(diferencia) < 0.005 -> FilaMonto("Diferencia", "Cuadra", color = piel.exito, grande = true)
                    diferencia > 0 -> FilaMonto("Sobran", dinero(diferencia), color = piel.aviso, grande = true)
                    else -> FilaMonto("Faltan", dinero(-diferencia), color = piel.peligro, grande = true)
                }
            }
            if (pidePin) {
                Spacer(Modifier.height(8.dp))
                Texto("Con esta diferencia el cierre pide el PIN de tu gerente.", color = piel.aviso)
                Spacer(Modifier.height(8.dp))
                CampoPin(pin) { pin = it }
            }
        }
        val conteoUi: @Composable ColumnScope.() -> Unit = {
            if (porBilletes) {
                DENOMINACIONES.forEach { valor ->
                    val n = conteo[valor] ?: 0
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Monto(billete(valor), tamano = 26.sp, color = piel.tinta, modifier = Modifier.weight(1f))
                        Contador(
                            valor = n,
                            onMenos = { conteo[valor] = maxOf(0, n - 1) },
                            onMas = { conteo[valor] = n + 1 },
                            puedeBajar = n > 0,
                            puedeSubir = n < 999,
                            compacto = true,
                            color = piel.acento,
                            modifier = Modifier.width(190.dp),
                        )
                    }
                }
            } else {
                TecladoNumerico(onTecla = { contadoTexto = teclear(contadoTexto, it) }, alturaTecla = 56.dp)
            }
        }
        DosColumnasSiApaisado(disp.apaisado, resumen, conteoUi)
    }
}

/** Una línea fija sobre los botones del pie: «Contado ........ $1,250.00» y, debajo, «Cuadra» / «Faltan $50.00». */
@Composable
private fun CifraVivaEnPie(etiqueta: String, valor: String, detalle: Pair<String, androidx.compose.ui.graphics.Color>?) {
    val piel = LocalPiel.current
    Row(Modifier.fillMaxWidth().padding(bottom = if (detalle == null) 8.dp else 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Texto(etiqueta, color = piel.tintaSuave, modifier = Modifier.weight(1f), maxLineas = 1)
        Monto(valor, tamano = 30.sp, color = piel.tinta)
    }
    if (detalle != null) {
        Texto(detalle.first, color = detalle.second, peso = FontWeight.SemiBold, alineacion = TextAlign.End, modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp), maxLineas = 1)
    }
}

@Composable
private fun CampoPin(pin: String, onCambio: (String) -> Unit) {
    val piel = LocalPiel.current
    OutlinedTextField(
        value = pin,
        onValueChange = { onCambio(it.filter(Char::isDigit).take(8)) },
        modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
        placeholder = { Texto("PIN de gerente", color = piel.tintaSuave) },
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
        textStyle = TextStyle(color = piel.tinta, fontSize = 22.sp),
        shape = RoundedCornerShape(16.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = piel.acento,
            unfocusedBorderColor = piel.borde,
            cursorColor = piel.acento,
        ),
    )
}

/** Retiro de efectivo a media jornada (por ejemplo, llevar billetes grandes a resguardo). Siempre con PIN. */
@Composable
private fun HojaDeRetiro(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    var montoTexto by rememberSaveable { mutableStateOf("") }
    var nota by rememberSaveable { mutableStateOf("") }
    var pin by rememberSaveable { mutableStateOf("") }
    val monto = montoDeTexto(montoTexto)
    val esperado = (vm.resumen as? CargaPersonal.Listo)?.datos?.efectivoEsperado
    val excede = errorDeRetiro(monto, esperado)
    val listo = monto != null && monto > 0 && pin.isNotBlank() && excede == null

    val disp = rememberDisposicion()
    HojaInferior(
        onCerrar = vm::cancelarRetiro,
        pie = {
            if (disp.letraGrande && !disp.apaisado) {
                CifraVivaEnPie(etiqueta = "Retirar", valor = montoTecleado(montoTexto), detalle = null)
            }
            PieDeAccion(
                textoPrincipal = "Registrar retiro",
                onPrincipal = { monto?.let { vm.retirar(it, nota, pin) } },
                onCancelar = vm::cancelarRetiro,
                habilitado = listo,
                cargando = vm.retirando,
                error = excede ?: vm.errorRetiro,
            )
        },
    ) {
        val datos: @Composable ColumnScope.() -> Unit = {
            Texto("Retirar efectivo", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            Texto("Queda en el corte del turno y baja el efectivo que debe haber en caja.", color = piel.tintaSuave)
            Spacer(Modifier.height(8.dp))
            FilaMonto("Monto a retirar", montoTecleado(montoTexto), grande = true)
            if (!disp.apaisado) TecladoNumerico(onTecla = { montoTexto = teclear(montoTexto, it) }, alturaTecla = 56.dp)
            Spacer(Modifier.height(10.dp))
            CampoDeAutorizacion(nota, { nota = it.take(80) }, "Nota (opcional)", KeyboardType.Text)
            Spacer(Modifier.height(10.dp))
            CampoPin(pin) { pin = it }
        }
        if (disp.apaisado) {
            // Acostado: datos a la izquierda y el teclado entero a la derecha, sin tapar el PIN ni los botones.
            DosColumnasSiApaisado(
                true,
                datos,
                { TecladoNumerico(onTecla = { montoTexto = teclear(montoTexto, it) }, alturaTecla = 56.dp) },
            )
        } else {
            datos()
        }
    }
}
