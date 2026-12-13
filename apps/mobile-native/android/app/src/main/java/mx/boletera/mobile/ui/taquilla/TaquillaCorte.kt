package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel

/** Corte: lo que lleva el turno y el cierre con el efectivo contado. */
@Composable
internal fun CorteScreen(vm: TaquillaViewModel) {
    // Al entrar y cada 30 s mientras se ve: el corte tiene que reflejar las ventas de ahora.
    LaunchedEffect(vm.turno?.sessionId) {
        while (true) {
            vm.cargarResumen()
            delay(30_000)
        }
    }
    when (val r = vm.resumen) {
        CargaPersonal.Cargando -> EstadoCargando(texto = "Calculando el corte…")
        is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::cargarResumen)
        is CargaPersonal.Listo -> ResumenDelTurno(vm, r.datos)
    }
    if (vm.hojaCierre) (vm.resumen as? CargaPersonal.Listo)?.datos?.let { HojaDeCierre(vm, it) }
}

@Composable
private fun ResumenDelTurno(vm: TaquillaViewModel, r: PosResumen) {
    val piel = LocalPiel.current
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Texto(
                "Turno desde las ${horaCorta(r.inicio).ifBlank { "—" }}",
                color = piel.tintaSuave,
                modifier = Modifier.weight(1f),
            )
            Box(
                Modifier
                    .size(AlturaBoton)
                    .background(piel.superficie, RoundedCornerShape(16.dp))
                    .tocable("Actualizar el corte", true, vm::cargarResumen),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Refresh, contentDescription = "Actualizar", tint = ColorCorte, modifier = Modifier.size(30.dp))
            }
        }
        Spacer(Modifier.height(8.dp))

        // Lo más importante: cuánto efectivo debe haber en la caja.
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Efectivo que debe haber en caja", color = piel.tintaSuave, alineacion = TextAlign.Center)
            Monto(dinero(r.efectivoEsperado), tamano = 52.sp, color = ColorCorte)
        }

        Spacer(Modifier.height(14.dp))
        Column(Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp)) {
            FilaMonto("Fondo inicial", dinero(r.fondo))
            FilaMonto("Ventas en efectivo", dinero(r.efectivo))
            if (r.retiros > 0.004) FilaMonto("Retiros", "−" + dinero(r.retiros), color = piel.aviso)
            FilaMonto("Ventas con tarjeta", dinero(r.tarjeta))
            FilaMonto("Total vendido", dinero(r.ventaTotal), color = ColorCorte, grande = true)
            FilaMonto("Ventas", r.transacciones.toString())
            if (r.cortesias > 0) FilaMonto("Cortesías", r.cortesias.toString())
        }

        Spacer(Modifier.height(16.dp))
        Texto("Últimas ventas", tamano = 20.sp, peso = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        if (r.recientes.isEmpty()) {
            Texto("Todavía no hay ventas en este turno.", color = piel.tintaSuave)
        } else {
            r.recientes.forEach { v ->
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Texto(v.folio, peso = FontWeight.SemiBold)
                        Texto(
                            listOfNotNull(
                                horaCorta(v.creada).takeIf { it.isNotBlank() },
                                "${v.boletos} ${if (v.boletos == 1) "boleto" else "boletos"}",
                                when {
                                    v.cortesia -> "Cortesía"
                                    v.metodo == "CARD" -> "Tarjeta"
                                    v.metodo == "CASH" -> "Efectivo"
                                    else -> null
                                },
                            ).joinToString(" · "),
                            color = piel.tintaSuave,
                            maxLineas = 1,
                        )
                    }
                    Monto(dinero(v.total), tamano = 22.sp)
                }
            }
        }

        Spacer(Modifier.height(20.dp))
        BotonGrande(
            "Cerrar turno",
            onClick = vm::abrirCierre,
            fondo = piel.destacado,
            tinta = piel.acento,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(12.dp))
    }
}

/** Cierre: cuenta el efectivo, ve la diferencia y, si es grande, el PIN del gerente. */
@Composable
private fun HojaDeCierre(vm: TaquillaViewModel, r: PosResumen) {
    val piel = LocalPiel.current
    var contadoTexto by rememberSaveable { mutableStateOf("") }
    var pin by rememberSaveable { mutableStateOf("") }
    val contado = montoDeTexto(contadoTexto)
    val diferencia = if (contado == null) 0.0 else redondear2(contado - r.efectivoEsperado)
    val pidePin = contado != null && vm.cierreNecesitaPin(contado)
    val listo = contado != null && (!pidePin || pin.isNotBlank())

    HojaInferior(onCerrar = vm::cancelarCierre) {
        Texto("Cerrar turno", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        FilaMonto("Debe haber en caja", dinero(r.efectivoEsperado))
        FilaMonto("Efectivo contado", if (contadoTexto.isEmpty()) "$0" else "$" + contadoTexto, color = piel.acento, grande = true)
        Spacer(Modifier.height(8.dp))
        TecladoNumerico(onTecla = { contadoTexto = teclear(contadoTexto, it) })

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
            OutlinedTextField(
                value = pin,
                onValueChange = { pin = it.filter(Char::isDigit).take(8) },
                modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
                placeholder = { Texto("PIN de gerente", color = piel.tintaSuave) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                textStyle = TextStyle(color = piel.tinta, fontSize = 22.sp),
                shape = RoundedCornerShape(16.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = ColorCorte,
                    unfocusedBorderColor = piel.borde,
                    cursorColor = ColorCorte,
                ),
            )
        }
        vm.errorCierre?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(top = 10.dp)) }
        Spacer(Modifier.height(14.dp))
        BotonGrande(
            "Cerrar turno",
            onClick = { contado?.let { vm.cerrarTurno(it, if (pidePin) pin else "") } },
            habilitado = listo,
            cargando = vm.cerrando,
            fondo = ColorCorte,
            tinta = piel.sobreAcento,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(10.dp))
        BotonContorno("Cancelar", vm::cancelarCierre, habilitado = !vm.cerrando)
    }
}
