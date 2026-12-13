package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel

/** Sin turno no se vende: se abre con el efectivo con el que empieza la caja. */
@Composable
internal fun AbrirTurnoScreen(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    var fondoTexto by rememberSaveable { mutableStateOf("") }
    val fondo = montoDeTexto(fondoTexto) ?: 0.0

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Monto("ABRIR TURNO", tamano = 40.sp, color = piel.acento)
        Spacer(Modifier.height(4.dp))
        Texto("¿Con cuánto efectivo empieza tu caja?", color = piel.tintaSuave, tamano = 18.sp, alineacion = TextAlign.Center)
        Spacer(Modifier.height(16.dp))

        // Pantalla del monto: grande y legible desde lejos.
        Column(
            Modifier
                .fillMaxWidth()
                .background(piel.superficie, RoundedCornerShape(20.dp))
                .padding(vertical = 18.dp, horizontal = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Fondo de caja inicial", color = piel.tintaSuave)
            Monto(
                if (fondoTexto.isEmpty()) "$0" else "$" + fondoTexto,
                tamano = 56.sp,
                color = piel.acento,
                alineacion = TextAlign.Center,
            )
        }
        Spacer(Modifier.height(14.dp))
        TecladoNumerico(onTecla = { fondoTexto = teclear(fondoTexto, it); vm.limpiarErrorAbrir() })
        Spacer(Modifier.height(16.dp))

        vm.errorAbrir?.let {
            Texto(it, color = piel.peligro, alineacion = TextAlign.Center, modifier = Modifier.padding(bottom = 12.dp))
        }
        BotonGrande(
            texto = if (vm.errorAbrir != null) "Reintentar" else "Abrir turno",
            onClick = { vm.abrirTurno(fondo) },
            alto = AlturaBotonPrincipal,
            cargando = vm.abriendoTurno,
        )
        Spacer(Modifier.height(8.dp))
        Texto(
            "Si ya tenías un turno abierto en esta caja, lo retomamos.",
            color = piel.tintaSuave,
            alineacion = TextAlign.Center,
        )
    }
}

/** Resumen del turno que se acaba de cerrar. «Listo» regresa a abrir turno. */
@Composable
internal fun TurnoCerradoScreen(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val c = vm.cierreMostrado ?: return
    val cuadra = Math.abs(c.diferencia) < 0.005
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        androidx.compose.material3.Icon(
            Icons.Outlined.CheckCircle,
            contentDescription = null,
            tint = piel.exito,
            modifier = Modifier.size(72.dp),
        )
        Spacer(Modifier.height(8.dp))
        Monto("TURNO CERRADO", tamano = 40.sp, color = piel.exito)
        Spacer(Modifier.height(16.dp))
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp),
        ) {
            FilaMonto("Vendido en el turno", dinero(c.ventaTotal))
            FilaMonto("Ventas", c.transacciones.toString())
            FilaMonto("Efectivo esperado", dinero(c.esperado))
            FilaMonto("Efectivo contado", dinero(c.contado))
            FilaMonto(
                when {
                    cuadra -> "Diferencia"
                    c.diferencia > 0 -> "Sobran"
                    else -> "Faltan"
                },
                if (cuadra) "Cuadra" else dinero(Math.abs(c.diferencia)),
                color = if (cuadra) piel.exito else piel.aviso,
                grande = true,
            )
        }
        Spacer(Modifier.height(24.dp))
        BotonGrande("Listo", onClick = vm::descartarCierre, alto = AlturaBotonPrincipal)
        Spacer(Modifier.height(8.dp))
        Texto("Entrega el efectivo y el corte a tu supervisor.", color = piel.tintaSuave, alineacion = TextAlign.Center, tamano = 16.sp)
    }
}
