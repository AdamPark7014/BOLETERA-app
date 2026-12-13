package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel

/** Vender en tres pasos en una sola pantalla: zona, cantidad y cobro. */
@Composable
internal fun VenderScreen(vm: TaquillaViewModel, enLinea: Boolean) {
    val exito = vm.exito
    if (exito != null) {
        VentaCobradaScreen(exito, onNueva = vm::nuevaVenta)
        return
    }
    when (val f = vm.funciones) {
        CargaPersonal.Cargando -> EstadoCargando(texto = "Cargando funciones…")
        is CargaPersonal.Falla -> EstadoError(f.error.mensaje, f.error.sinSenal, vm::cargarFunciones)
        is CargaPersonal.Listo -> {
            if (f.datos.isEmpty()) {
                SinFunciones(vm::cargarFunciones)
            } else {
                VentaArmada(vm, f.datos, enLinea)
            }
        }
    }
    if (vm.hojaCobro) HojaDeCobro(vm)
}

@Composable
private fun SinFunciones(onActualizar: () -> Unit) {
    val piel = LocalPiel.current
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        EstadoVacio(
            Icons.Outlined.ConfirmationNumber,
            "No hay funciones a la venta",
            "Cuando tu organización publique una función, aparece aquí.",
            piel.acento,
        )
        BotonContorno("Actualizar", onActualizar)
    }
}

@Composable
private fun VentaArmada(vm: TaquillaViewModel, funciones: List<PosFuncion>, enLinea: Boolean) {
    val piel = LocalPiel.current
    val funcion = vm.funcionActual() ?: return
    val zona = vm.zonaActual()
    var eligiendoFuncion by rememberSaveable { mutableStateOf(false) }
    val tiposDeZona = if (zona == null) emptyList() else funcion.tipos.filter { it.appliesTo(zona.id) }
    val aviso = vm.avisoDeTipos()

    Column(Modifier.fillMaxSize()) {
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            // Función
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(piel.superficie, RoundedCornerShape(16.dp))
                    .clickable(enabled = funciones.size > 1, role = Role.Button) { eligiendoFuncion = true }
                    .heightIn(min = AlturaBoton)
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Texto(funcion.titulo, tamano = 20.sp, peso = FontWeight.Bold, maxLineas = 2)
                    val detalle = listOfNotNull(fechaCorta(funcion.inicio).takeIf { it.isNotBlank() }, funcion.recinto).joinToString(" · ")
                    if (detalle.isNotBlank()) Texto(detalle, color = piel.tintaSuave, maxLineas = 1)
                }
                if (funciones.size > 1) {
                    Spacer(Modifier.width(8.dp))
                    Icon(Icons.Outlined.ExpandMore, contentDescription = "Cambiar de función", tint = piel.acento, modifier = Modifier.size(32.dp))
                }
            }

            // Paso 1: zona
            Spacer(Modifier.height(16.dp))
            TituloDePaso("1", "Zona")
            if (funcion.ofertas.isEmpty()) {
                Texto("Esta función no tiene zonas a la venta.", color = piel.aviso)
            } else {
                funcion.ofertas.chunked(2).forEach { fila ->
                    Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        fila.forEach { o ->
                            TarjetaDeZona(o, o.id == vm.zonaId, Modifier.weight(1f)) { vm.elegirZona(o.id) }
                        }
                        if (fila.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }

            // Tipos de comprador (INAPAM, Niño…) de la zona elegida
            if (tiposDeZona.isNotEmpty()) {
                Spacer(Modifier.height(4.dp))
                Texto("Descuentos", color = piel.tintaSuave, peso = FontWeight.SemiBold)
                Spacer(Modifier.height(6.dp))
                tiposDeZona.forEach { tipo -> FilaDeTipo(vm, tipo) }
                val generales = (vm.cantidad - vm.tipos.values.sum()).coerceAtLeast(0)
                Texto("$generales de ${vm.cantidad} boletos a precio general", color = piel.tintaSuave)
                aviso?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(top = 4.dp)) }
            }

            // Paso 2: cantidad
            Spacer(Modifier.height(16.dp))
            TituloDePaso("2", "Cantidad")
            Contador(
                valor = vm.cantidad,
                onMenos = { vm.cambiarCantidad(-1) },
                onMas = { vm.cambiarCantidad(1) },
                puedeBajar = vm.cantidad > 1,
                puedeSubir = zona != null && vm.cantidad < vm.maximoDeBoletos(),
                modifier = Modifier.fillMaxWidth(),
            )
            val libres = zona?.libres
            if (zona != null && libres != null && libres in 1..20) {
                Texto("Quedan $libres en esta zona", color = piel.aviso, modifier = Modifier.padding(top = 6.dp))
            }

            // Paso 3: cobro
            Spacer(Modifier.height(16.dp))
            TituloDePaso("3", "Cobro")
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OpcionDePago(MetodoPago.EFECTIVO, Icons.Outlined.Payments, vm.metodo == MetodoPago.EFECTIVO, Modifier.weight(1f)) {
                    vm.elegirMetodo(MetodoPago.EFECTIVO)
                }
                OpcionDePago(MetodoPago.TARJETA, Icons.Outlined.CreditCard, vm.metodo == MetodoPago.TARJETA, Modifier.weight(1f)) {
                    vm.elegirMetodo(MetodoPago.TARJETA)
                }
            }
            Spacer(Modifier.height(8.dp))
        }

        BarraDeCobro(vm, enLinea)
    }

    if (eligiendoFuncion) {
        HojaInferior(onCerrar = { eligiendoFuncion = false }) {
            Texto("¿Qué función vendes?", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            funciones.forEach { f ->
                val activa = f.id == vm.funcionId
                Column(
                    Modifier
                        .fillMaxWidth()
                        .padding(bottom = 10.dp)
                        .background(piel.fondo, RoundedCornerShape(16.dp))
                        .border(if (activa) 3.dp else 1.dp, if (activa) piel.acento else piel.borde, RoundedCornerShape(16.dp))
                        .clickable(role = Role.Button) {
                            vm.elegirFuncion(f.id)
                            eligiendoFuncion = false
                        }
                        .heightIn(min = AlturaBoton)
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                ) {
                    Texto(f.titulo, tamano = 19.sp, peso = FontWeight.Bold, maxLineas = 2)
                    val detalle = listOfNotNull(fechaCorta(f.inicio).takeIf { it.isNotBlank() }, f.recinto).joinToString(" · ")
                    if (detalle.isNotBlank()) Texto(detalle, color = piel.tintaSuave)
                }
            }
        }
    }
}

@Composable
private fun TituloDePaso(numero: String, titulo: String) {
    val piel = LocalPiel.current
    Row(Modifier.padding(bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(32.dp).background(piel.acento, CircleShape), contentAlignment = Alignment.Center) {
            Text(numero, color = piel.sobreAcento, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.width(10.dp))
        Texto(titulo, tamano = 20.sp, peso = FontWeight.Bold)
    }
}

/** Tarjeta de 84 dp con nombre, precio y libres. Agotado = apagada y sin tocar. */
@Composable
private fun TarjetaDeZona(oferta: PosOferta, elegida: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val agotada = oferta.agotada
    val forma = RoundedCornerShape(16.dp)
    Column(
        modifier
            .height(84.dp)
            .background(if (elegida) piel.destacado else piel.superficie, forma)
            .border(if (elegida) 3.dp else 1.dp, if (elegida) piel.acento else piel.borde, forma)
            .clickable(enabled = !agotada, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Texto(
            oferta.nombre,
            peso = FontWeight.Bold,
            tamano = 18.sp,
            maxLineas = 1,
            color = if (agotada) piel.tintaSuave.copy(alpha = 0.5f) else piel.tinta,
        )
        Row(verticalAlignment = Alignment.Bottom) {
            Monto(
                dinero(oferta.precio).removeSuffix(".00"),
                tamano = 26.sp,
                color = if (agotada) piel.tintaSuave.copy(alpha = 0.5f) else piel.acento,
            )
            Spacer(Modifier.weight(1f))
            Texto(
                if (agotada) "Agotado" else oferta.libres?.let { "$it libres" } ?: "Disponible",
                color = if (agotada) piel.peligro else piel.tintaSuave,
                maxLineas = 1,
            )
        }
    }
}

@Composable
private fun FilaDeTipo(vm: TaquillaViewModel, tipo: BuyerType) {
    val piel = LocalPiel.current
    val actual = vm.tipos[tipo.id] ?: 0
    val tope = maximoParaTipo(vm.cantidad, tipo, vm.tipos)
    Column(
        Modifier
            .fillMaxWidth()
            .padding(bottom = 8.dp)
            .background(piel.superficie, RoundedCornerShape(16.dp))
            .padding(horizontal = 14.dp, vertical = 10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Texto(tipo.name, tamano = 18.sp, peso = FontWeight.Bold)
                Texto("${tipo.discountPercent}% de descuento", color = piel.aviso)
            }
            Contador(
                valor = actual,
                onMenos = { vm.cambiarTipo(tipo, -1) },
                onMas = { vm.cambiarTipo(tipo, 1) },
                puedeBajar = actual > 0,
                puedeSubir = actual < tope,
                modifier = Modifier.width(210.dp),
                tamanoNumero = 32.sp,
            )
        }
        if (actual > 0 && !tipo.doorNote.isNullOrBlank()) {
            Texto("Pide: ${tipo.doorNote}", color = piel.aviso, modifier = Modifier.padding(top = 4.dp))
        }
    }
}

@Composable
private fun OpcionDePago(metodo: MetodoPago, icono: androidx.compose.ui.graphics.vector.ImageVector, elegida: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    Row(
        modifier
            .heightIn(min = AlturaBoton)
            .background(if (elegida) piel.destacado else piel.superficie, forma)
            .border(if (elegida) 3.dp else 1.dp, if (elegida) piel.acento else piel.borde, forma)
            .clickable(role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        Icon(icono, contentDescription = null, tint = if (elegida) piel.acento else piel.tintaSuave, modifier = Modifier.size(28.dp))
        Spacer(Modifier.width(8.dp))
        Texto(metodo.etiqueta, tamano = 19.sp, peso = FontWeight.Bold, color = if (elegida) piel.tinta else piel.tintaSuave)
    }
}

/** Botón grande de abajo: «Cobrar $total», con lo que falta cuando todavía no se puede. */
@Composable
private fun BarraDeCobro(vm: TaquillaViewModel, enLinea: Boolean) {
    val piel = LocalPiel.current
    val cot = vm.cotizacion
    val total = vm.totalVenta()
    val zona = vm.zonaActual()
    val texto = when {
        zona == null -> "Elige una zona"
        vm.avisoDeTipos() != null -> "Revisa los descuentos"
        cot is Cotizacion.Calculando -> "Calculando…"
        cot is Cotizacion.Falla -> "Calcular el total otra vez"
        total != null -> "Cobrar ${dinero(total)}"
        else -> "Cobrar"
    }
    Column(
        Modifier
            .fillMaxWidth()
            .background(piel.superficie)
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        if (cot is Cotizacion.Falla) {
            Texto(cot.mensaje, color = piel.aviso, modifier = Modifier.padding(bottom = 8.dp))
        } else if (!enLinea) {
            Texto("Sin señal: no se puede cobrar hasta que vuelva.", color = piel.aviso, modifier = Modifier.padding(bottom = 8.dp))
        } else if (cot is Cotizacion.Lista && cot.descuento > 0.004) {
            Texto("Incluye descuento de ${dinero(cot.descuento)}", color = piel.exito, modifier = Modifier.padding(bottom = 8.dp))
        }
        BotonGrande(
            texto = texto,
            onClick = if (cot is Cotizacion.Falla) vm::cotizar else vm::abrirCobro,
            habilitado = cot is Cotizacion.Falla || (total != null && enLinea),
            alto = AlturaBotonPrincipal,
        )
    }
}

/** Efectivo: recibido y cambio. Tarjeta: se cobra en la terminal bancaria y se confirma. */
@Composable
private fun HojaDeCobro(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val total = vm.totalVenta() ?: return
    val venta = vm.ventaActual() ?: return
    var recibidoTexto by rememberSaveable { mutableStateOf("") }
    var otroMonto by rememberSaveable { mutableStateOf(false) }

    HojaInferior(onCerrar = vm::cerrarCobro) {
        if (venta.metodo == MetodoPago.EFECTIVO) {
            val cambio = calcularCambio(total, recibidoTexto)
            Texto("Cobro en efectivo", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            FilaMonto("Total", dinero(total), grande = true)
            FilaMonto(
                "Recibido",
                dinero(cambio.recibido),
                color = if (recibidoTexto.isBlank()) piel.tintaSuave else piel.acento,
                grande = true,
            )
            if (recibidoTexto.isBlank()) Texto("Si pagó exacto, no toques nada.", color = piel.tintaSuave)

            Spacer(Modifier.height(10.dp))
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                opcionesEfectivoRapido(total).forEach { monto ->
                    val esExacto = Math.abs(monto - total) < 0.005
                    val recibidoActual = if (recibidoTexto.isBlank()) total else (montoDeTexto(recibidoTexto) ?: -1.0)
                    val elegido = Math.abs(recibidoActual - monto) < 0.005
                    FichaDeBillete(
                        texto = if (esExacto) "Exacto" else billete(monto),
                        elegida = elegido,
                    ) {
                        recibidoTexto = if (esExacto) "" else monto.toString().removeSuffix(".0")
                        otroMonto = false
                    }
                }
                FichaDeBillete(texto = "Otro monto", elegida = otroMonto) { otroMonto = !otroMonto }
            }
            if (otroMonto) {
                Spacer(Modifier.height(12.dp))
                TecladoNumerico(onTecla = { recibidoTexto = teclear(recibidoTexto, it) })
            }

            Spacer(Modifier.height(14.dp))
            if (cambio.suficiente) {
                FilaMonto("Cambio", dinero(cambio.cambio), color = piel.exito, grande = true)
            } else {
                FilaMonto("Faltan", dinero(cambio.falta), color = piel.peligro, grande = true)
            }
            vm.errorCobro?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(vertical = 6.dp)) }
            Spacer(Modifier.height(8.dp))
            BotonGrande(
                texto = "Confirmar cobro ${dinero(total)}",
                onClick = { vm.confirmarCobro(recibidoTexto) },
                habilitado = cambio.suficiente,
                cargando = vm.cobrando,
                alto = AlturaBotonPrincipal,
            )
            Spacer(Modifier.height(10.dp))
            BotonContorno("Cancelar", vm::cerrarCobro, habilitado = !vm.cobrando)
        } else {
            Texto("Cobro con tarjeta", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            FilaMonto("Total a cobrar", dinero(total), grande = true)
            Spacer(Modifier.height(8.dp))
            Texto(
                "Cobra ${dinero(total)} en la terminal bancaria. Toca el botón de abajo solo cuando la terminal diga «Aprobada».",
                color = piel.tintaSuave,
                tamano = 17.sp,
            )
            vm.errorCobro?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(vertical = 6.dp)) }
            Spacer(Modifier.height(16.dp))
            BotonGrande(
                texto = "Aprobada: registrar venta",
                onClick = { vm.confirmarCobro("") },
                cargando = vm.cobrando,
                alto = AlturaBotonPrincipal,
            )
            Spacer(Modifier.height(10.dp))
            BotonContorno("Cancelar", vm::cerrarCobro, habilitado = !vm.cobrando)
        }
    }
}

@Composable
private fun FichaDeBillete(texto: String, elegida: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    Box(
        Modifier
            .heightIn(min = AlturaBoton)
            .background(if (elegida) piel.destacado else piel.fondo, forma)
            .border(if (elegida) 3.dp else 1.dp, if (elegida) piel.acento else piel.borde, forma)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 20.dp),
        contentAlignment = Alignment.Center,
    ) {
        Monto(texto, tamano = 24.sp, color = if (elegida) piel.acento else piel.tinta)
    }
}

/** Éxito: folio grande, cambio a la vista y «Nueva venta». */
@Composable
private fun VentaCobradaScreen(exito: ExitoVenta, onNueva: () -> Unit) {
    val piel = LocalPiel.current
    val cobro = exito.cobro
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(12.dp))
        Icon(Icons.Outlined.CheckCircle, contentDescription = null, tint = piel.exito, modifier = Modifier.size(96.dp))
        Spacer(Modifier.height(8.dp))
        Monto("COBRADO", tamano = 48.sp, color = piel.exito)
        Spacer(Modifier.height(4.dp))
        Texto("Folio", color = piel.tintaSuave)
        Monto(cobro.folio.ifBlank { "—" }, tamano = 36.sp, color = piel.tinta)
        Spacer(Modifier.height(16.dp))

        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp),
        ) {
            FilaMonto("Total", dinero(cobro.total), grande = true)
            if (cobro.boletos > 0) FilaMonto("Boletos", cobro.boletos.toString())
            FilaMonto("Pago", exito.metodo.etiqueta)
            if (exito.metodo == MetodoPago.EFECTIVO && exito.recibido != null) {
                FilaMonto("Recibido", dinero(exito.recibido))
            }
        }
        if (exito.metodo == MetodoPago.EFECTIVO && exito.cambio != null) {
            Spacer(Modifier.height(16.dp))
            Texto("Entrega de cambio", color = piel.tintaSuave)
            Monto(dinero(exito.cambio), tamano = 56.sp, color = if (exito.cambio > 0) piel.acento else piel.tintaSuave)
        }
        if (exito.totalCambioDistinto) {
            Spacer(Modifier.height(12.dp))
            Texto(
                "El total final fue ${dinero(cobro.total)}. Revisa el cambio antes de entregarlo.",
                color = piel.aviso,
                alineacion = TextAlign.Center,
            )
        }
        Spacer(Modifier.height(24.dp))
        BotonGrande("Nueva venta", onClick = onNueva, alto = AlturaBotonPrincipal)
    }
}
