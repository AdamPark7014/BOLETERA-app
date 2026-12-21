package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.CargaPersonal
import mx.boletera.mobile.data.ResultadoDeCambio
import mx.boletera.mobile.data.SentidoDeDiferencia
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.data.etiquetaDeDiferencia
import mx.boletera.mobile.data.funcionDeLaVenta
import mx.boletera.mobile.data.maximoParaCambio
import mx.boletera.mobile.data.puedeCambiar
import mx.boletera.mobile.data.sentidoDeDiferencia
import mx.boletera.mobile.data.zonasParaCambio
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Ph

// Cambio de boletos (paridad con la taquilla web): de «Últimas ventas» → una venta → «Cambiar boletos». Se elige la zona y la
// cantidad nuevas, se escribe el PIN del gerente y el servidor anula la venta y emite otra. Al final se dice, en grande,
// cuánto se cobra o se devuelve en efectivo.

/** Hoja «Cambiar boletos»: zona nueva, cantidad, cuánto saldría de diferencia (cotización) y PIN del gerente. */
@Composable
internal fun HojaCambiarBoletos(vm: TaquillaViewModel, c: CambioPendiente) {
    val piel = LocalPiel.current
    val funcion = (vm.funciones as? CargaPersonal.Listo)?.datos?.let { funcionDeLaVenta(it, c.funcion) }
    val zonas = zonasParaCambio(funcion)
    var ofertaId by rememberSaveable(c.orderId) { mutableStateOf<String?>(null) }
    var cantidad by rememberSaveable(c.orderId) { mutableStateOf(c.boletos.coerceAtLeast(1)) }
    var pin by rememberSaveable(c.orderId) { mutableStateOf("") }
    val zonaElegida = zonas.firstOrNull { it.id == ofertaId }
    val tope = maximoParaCambio(zonaElegida)

    // Al cambiar de zona o de cantidad se cotiza de nuevo; si la zona nueva tiene menos lugares, la cantidad baja al tope.
    LaunchedEffect(ofertaId, cantidad) {
        if (cantidad > tope) cantidad = tope
        vm.estimarCambio(ofertaId, cantidad)
    }

    HojaInferior(
        onCerrar = vm::cancelarCambio,
        pie = {
            PieDeAccion(
                textoPrincipal = "Cambiar boletos",
                onPrincipal = { vm.confirmarCambio(ofertaId, cantidad, pin) },
                onCancelar = vm::cancelarCambio,
                habilitado = puedeCambiar(pin, cantidad),
                cargando = vm.cambiando,
                error = vm.errorCambio,
            )
        },
    ) {
        Texto("Cambiar boletos", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        if (c.folio.isNotBlank()) Folio(c.folio, Modifier.fillMaxWidth(), color = piel.tintaSuave, peso = FontWeight.Normal)
        Texto(c.funcion, color = piel.tintaSuave, maxLineas = 2)
        Spacer(Modifier.height(6.dp))
        FilaMonto("Venta actual", dinero(c.total), grande = true)
        Texto(
            "Se anula esta venta y se emite una nueva. La diferencia se cobra o se devuelve en efectivo.",
            color = piel.tintaSuave,
        )
        if (!c.efectivo) {
            Texto(
                "Esta venta no se pagó solo en efectivo: si hay que devolver dinero, el gerente decide cómo.",
                color = piel.aviso,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        Spacer(Modifier.height(14.dp))
        Texto("Zona", peso = FontWeight.SemiBold)
        FilaDeZonaDeCambio("La misma zona", detalle = null, elegida = ofertaId == null) { ofertaId = null }
        zonas.forEach { z -> FilaDeZonaDeCambio(z.nombre, detalle = dinero(z.precio).removeSuffix(".00"), elegida = ofertaId == z.id) { ofertaId = z.id } }
        if (funcion == null) {
            Texto(
                "No encontramos las zonas de esta función en la caja: solo se puede cambiar dentro de la misma zona.",
                color = piel.aviso,
                modifier = Modifier.padding(top = 8.dp),
            )
        }

        Spacer(Modifier.height(14.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Texto("Boletos", peso = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Contador(
                valor = cantidad,
                onMenos = { cantidad = (cantidad - 1).coerceAtLeast(1) },
                onMas = { cantidad = (cantidad + 1).coerceAtMost(tope) },
                puedeBajar = cantidad > 1,
                puedeSubir = cantidad < tope,
                compacto = true,
            )
        }
        if (cantidad != c.boletos) {
            Texto("La venta actual tiene ${c.boletos} ${if (c.boletos == 1) "boleto" else "boletos"}.", color = piel.tintaSuave, modifier = Modifier.padding(top = 4.dp))
        }

        Spacer(Modifier.height(12.dp))
        EstimadoDelCambio(vm.estimadoDeCambio, mismaZona = ofertaId == null)

        Spacer(Modifier.height(12.dp))
        CampoDeAutorizacion(
            valor = pin,
            onCambio = { pin = it.filter(Char::isDigit).take(8) },
            etiqueta = "PIN de gerente",
            teclado = KeyboardType.NumberPassword,
            oculto = true,
        )
    }
}

/** Una zona del cambio: nombre a la izquierda, precio a la derecha; la elegida lleva ✓, borde grueso y rol de opción. */
@Composable
private fun FilaDeZonaDeCambio(nombre: String, detalle: String?, elegida: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(14.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(top = 6.dp)
            .heightIn(min = 56.dp)
            .background(if (elegida) piel.destacado else piel.fondo, forma)
            .border(if (elegida) 3.dp else 1.dp, if (elegida) piel.acento else piel.borde, forma)
            .clickable(role = Role.RadioButton, onClickLabel = nombre, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Texto(
            nombre,
            peso = if (elegida) FontWeight.Bold else FontWeight.Normal,
            color = if (elegida) piel.sobreDestacado else piel.tinta,
            maxLineas = 2,
            modifier = Modifier.weight(1f),
        )
        if (detalle != null) {
            Spacer(Modifier.width(8.dp))
            Monto(detalle, tamano = 24.sp, color = if (elegida) piel.sobreDestacado else piel.tinta)
        }
        if (elegida) {
            Spacer(Modifier.width(8.dp))
            Icon(Ph.Check, contentDescription = "Elegida", tint = piel.acento, modifier = Modifier.size(24.dp))
        }
    }
}

/** La diferencia que saldría con lo elegido, en grande; con «la misma zona» solo se dice que sale al hacerlo. */
@Composable
private fun EstimadoDelCambio(estimado: EstimadoDeCambio, mismaZona: Boolean) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    Column(Modifier.fillMaxWidth().background(piel.fondo, forma).border(1.dp, piel.borde, forma).padding(14.dp)) {
        when {
            mismaZona -> Texto("La diferencia exacta sale al hacer el cambio.", color = piel.tintaSuave)
            estimado is EstimadoDeCambio.Calculando || estimado is EstimadoDeCambio.Nada ->
                Texto("Calculando la diferencia…", color = piel.tintaSuave)
            estimado is EstimadoDeCambio.Falla ->
                Texto("No se pudo calcular la diferencia antes del cambio. La exacta sale al hacerlo.", color = piel.aviso)
            estimado is EstimadoDeCambio.Listo -> {
                FilaMonto("Venta nueva (aprox.)", dinero(estimado.totalNuevo))
                FilaDiferenciaGrande(estimado.diferencia)
            }
        }
    }
}

/** «Cobra al cliente $120.00» / «Devuelve al cliente $80.00» / «Sin diferencia»: la cifra que importa, grande. */
@Composable
private fun FilaDiferenciaGrande(diferencia: Double) {
    val piel = LocalPiel.current
    val sentido = sentidoDeDiferencia(diferencia)
    val color = when (sentido) {
        SentidoDeDiferencia.COBRAR -> piel.exito
        SentidoDeDiferencia.DEVOLVER -> piel.aviso
        SentidoDeDiferencia.IGUAL -> piel.tinta
    }
    if (sentido == SentidoDeDiferencia.IGUAL) {
        Texto(etiquetaDeDiferencia(diferencia), peso = FontWeight.SemiBold, modifier = Modifier.padding(top = 4.dp))
    } else {
        Texto(etiquetaDeDiferencia(diferencia), color = piel.tintaSuave, modifier = Modifier.padding(top = 4.dp))
        Monto(dinero(kotlin.math.abs(diferencia)), tamano = 44.sp, color = color)
    }
}

/**
 * Terminó el cambio: lo primero que se lee es cuánto se cobra o se devuelve (en efectivo), en grande; después el folio nuevo,
 * que es el que vale en la puerta. De aquí se mandan los boletos nuevos al cliente.
 */
@Composable
internal fun HojaCambioHecho(vm: TaquillaViewModel, r: ResultadoDeCambio) {
    val piel = LocalPiel.current
    val sentido = sentidoDeDiferencia(r.diferencia)
    val color = when (sentido) {
        SentidoDeDiferencia.COBRAR -> piel.exito
        SentidoDeDiferencia.DEVOLVER -> piel.aviso
        SentidoDeDiferencia.IGUAL -> piel.tinta
    }
    HojaInferior(
        onCerrar = vm::cerrarCambioHecho,
        pie = {
            BotonGrande("Enviar boletos nuevos", onClick = vm::enviarBoletosDelCambio, icono = Ph.Export, alto = AlturaBotonPrincipal)
            Spacer(Modifier.height(8.dp))
            BotonContorno("Listo", vm::cerrarCambioHecho)
        },
    ) {
        Texto("Cambio hecho", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Texto(etiquetaDeDiferencia(r.diferencia), color = piel.tintaSuave, tamano = 20.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
            if (sentido != SentidoDeDiferencia.IGUAL) {
                Monto(dinero(kotlin.math.abs(r.diferencia)), tamano = 64.sp, color = color, alineacion = TextAlign.Center)
                Texto("En efectivo", color = piel.tintaSuave, alineacion = TextAlign.Center)
            }
        }
        Spacer(Modifier.height(12.dp))
        Column(Modifier.fillMaxWidth().background(piel.fondo, RoundedCornerShape(16.dp)).padding(14.dp)) {
            FilaMonto("Venta anterior (anulada)", dinero(r.totalAnterior))
            FilaMonto("Venta nueva", dinero(r.totalNuevo), grande = true)
            Texto("Folio nuevo", color = piel.tintaSuave, modifier = Modifier.padding(top = 4.dp))
            Folio(r.folioNuevo, Modifier.fillMaxWidth().padding(top = 2.dp), tamano = 22.sp, peso = FontWeight.Bold)
        }
        Spacer(Modifier.height(8.dp))
        Texto("Los boletos de la venta anterior ya no valen. Entrega los nuevos.", color = piel.aviso, peso = FontWeight.SemiBold)
    }
}
