package mx.boletera.mobile.ui.comprador

import mx.boletera.mobile.data.Aparato
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.avisos.BloqueoDeBoletos
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo

/**
 * Lo que se ve antes de un boleto cuando está encendido «Abrir mis boletos con huella» (Ajustes). Pide el desbloqueo solo al
 * entrar; si la persona cancela, se queda aquí con un botón para intentarlo otra vez y otro para volver.
 */
@Composable
fun BloqueoDeBoletoScreen(onVolver: () -> Unit, onDesbloqueado: () -> Unit) {
    val piel = LocalPiel.current
    val actividad = LocalActivity.current
    var mensaje by remember { mutableStateOf<String?>(null) }
    var pidiendo by remember { mutableStateOf(false) }

    fun pedir() {
        val a = actividad ?: return
        if (pidiendo) return
        pidiendo = true
        mensaje = null
        BloqueoDeBoletos.pedir(
            a, "Abrir mi boleto", "Confirma que eres tú",
            alOk = { pidiendo = false; onDesbloqueado() },
            alFallar = { texto -> pidiendo = false; mensaje = texto },
        )
    }
    LaunchedEffect(Unit) { pedir() }

    Column(
        Modifier.fillMaxSize().background(Marca.Fondo).padding(horizontal = Adaptable.Margen),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(Modifier.size(96.dp).background(piel.acento.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(Ph.LockFill, null, tint = piel.acento, modifier = Modifier.size(44.dp))
        }
        Spacer(Modifier.height(Esp.L))
        Text("Tus boletos están protegidos", style = Tipo.Grande, color = piel.tinta, textAlign = TextAlign.Center)
        Text(
            "Usa tu huella, tu rostro o el PIN del ${Aparato.nombre} para ver el código.",
            style = Tipo.Cuerpo,
            color = piel.tintaSuave,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = Esp.S),
        )
        mensaje?.let { Text(it, style = Tipo.Secundario, color = piel.peligro, textAlign = TextAlign.Center, modifier = Modifier.padding(top = Esp.S)) }
        Spacer(Modifier.height(Esp.L))
        BotonBT("Desbloquear", onClick = ::pedir, cargando = pidiendo, icono = Ph.LockOpen, anchoCompleto = false)
        Spacer(Modifier.height(Esp.S))
        BotonBT("Volver", onClick = onVolver, estilo = EstiloBoton.Texto, anchoCompleto = false)
    }
}
