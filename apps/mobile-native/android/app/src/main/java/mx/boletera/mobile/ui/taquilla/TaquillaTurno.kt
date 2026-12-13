package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel

/** Texto del monto tecleado con comas de millar: «1234.5» → «$1,234.5». Vacío = «$0». */
internal fun montoTecleado(texto: String): String {
    if (texto.isEmpty()) return "$0"
    val entero = texto.substringBefore('.')
    val resto = if (texto.contains('.')) "." + texto.substringAfter('.') else ""
    val conComas = entero.reversed().chunked(3).joinToString(",").reversed()
    return "$" + conComas.ifEmpty { "0" } + resto
}

/**
 * Sin turno no se vende: se abre con el efectivo con el que empieza la caja.
 * El botón de abrir vive FIJO abajo (no dentro del scroll) y se ve completo con el teclado y en horizontal.
 * Atajos de $0, $500 y $1,000: lo más común se abre con dos toques.
 */
@Composable
internal fun AbrirTurnoScreen(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    var fondoTexto by rememberSaveable { mutableStateOf("") }
    val fondo = montoDeTexto(fondoTexto) ?: 0.0
    val dosColumnas = disp.dosPaneles

    val encabezado: @Composable ColumnScope.() -> Unit = {
        Monto("ABRIR TURNO", tamano = 36.sp, color = piel.acento)
        Texto("¿Con cuánto efectivo empieza tu caja?", color = piel.tintaSuave, tamano = 18.sp, alineacion = TextAlign.Center)
        Spacer(Modifier.height(12.dp))
        Column(
            Modifier
                .fillMaxWidth()
                .background(piel.superficie, RoundedCornerShape(20.dp))
                .padding(vertical = 14.dp, horizontal = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Fondo de caja inicial", color = piel.tintaSuave)
            Monto(montoTecleado(fondoTexto), tamano = 52.sp, color = piel.acento, alineacion = TextAlign.Center)
        }
        Spacer(Modifier.height(10.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("0" to "$0", "500" to "$500", "1000" to "$1,000").forEach { (valor, etiqueta) ->
                val elegido = fondoTexto == valor
                Box(
                    Modifier
                        .weight(1f)
                        .heightIn(min = 56.dp)
                        .background(if (elegido) piel.acento else piel.superficie, RoundedCornerShape(14.dp))
                        .border(1.dp, if (elegido) piel.acento else piel.borde, RoundedCornerShape(14.dp))
                        .clickable(role = Role.Button, onClickLabel = "Fondo de $etiqueta") {
                            fondoTexto = valor
                            vm.limpiarErrorAbrir()
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Monto(etiqueta, tamano = 24.sp, color = if (elegido) piel.sobreAcento else piel.tinta)
                }
            }
        }
    }

    val teclado: @Composable () -> Unit = {
        TecladoNumerico(
            onTecla = { fondoTexto = teclear(fondoTexto, it); vm.limpiarErrorAbrir() },
            alturaTecla = 56.dp,
        )
    }

    val pie: @Composable ColumnScope.() -> Unit = {
        vm.errorAbrir?.let {
            Texto(it, color = piel.peligro, alineacion = TextAlign.Center, modifier = Modifier.padding(bottom = 8.dp).fillMaxWidth())
        }
        BotonGrande(
            texto = if (vm.errorAbrir != null) "Reintentar" else "Abrir turno con ${billete(fondo)}",
            onClick = { vm.abrirTurno(fondo) },
            alto = AlturaBotonPrincipal,
            cargando = vm.abriendoTurno,
        )
    }

    if (dosColumnas) {
        Row(Modifier.fillMaxSize().padding(horizontal = 20.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Column(
                Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
                content = encabezado,
            )
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.SpaceBetween) {
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) { teclado() }
                Spacer(Modifier.height(10.dp))
                Column(content = pie)
            }
        }
    } else {
        Column(Modifier.fillMaxSize()) {
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                encabezado()
                Spacer(Modifier.height(10.dp))
                teclado()
            }
            Column(Modifier.fillMaxWidth().background(piel.superficie).padding(horizontal = 20.dp, vertical = 12.dp), content = pie)
        }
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
