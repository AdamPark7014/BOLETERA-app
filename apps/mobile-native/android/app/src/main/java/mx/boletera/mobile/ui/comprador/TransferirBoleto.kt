package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.CuentaApi
import mx.boletera.mobile.data.EnvioDeBoleto
import mx.boletera.mobile.data.MAXIMO_DE_REPARTO
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.correoPlausible
import mx.boletera.mobile.data.correosDeReparto
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.validarTitular
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita

/*
 * El nombre del titular de un boleto. La hoja de transferir (y repartir) es `ui/v4/V4Transferencias.kt` (`V4HojaDeTransferencia`).
 */

/** «Poner nombre» al boleto: el que ve la puerta. Mientras el boleto sea tuyo y el evento no haya pasado. */
@Composable
fun HojaDeTitular(
    cuenta: CuentaApi,
    boleto: WalletTicket,
    nombreActual: String?,
    onCerrar: () -> Unit,
    onGuardado: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    var nombre by rememberSaveable { mutableStateOf(nombreActual.orEmpty()) }
    var errorCampo by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var enviando by remember { mutableStateOf(false) }
    HojaDeFormulario(
        titulo = "¿Quién va a entrar?",
        explicacion = "El nombre sale en el boleto (${boleto.ubicacion}) y lo ve quien revisa en la puerta. Puedes cambiarlo mientras el boleto sea tuyo.",
        textoAccion = "Guardar nombre",
        error = error,
        enviando = enviando,
        onCerrar = onCerrar,
        onEnviar = {
            if (enviando) return@HojaDeFormulario
            val problema = validarTitular(nombre)
            if (problema != null) {
                errorCampo = problema
                return@HojaDeFormulario
            }
            enviando = true
            error = null
            alcance.launch {
                runCatching { cuenta.ponerTitular(boleto.id, nombre) }
                    .onSuccess { enviando = false; onGuardado() }
                    .onFailure { enviando = false; error = textoDeFalla(it, "guardar el nombre") }
            }
        },
    ) {
        CampoBT(
            valor = nombre,
            onCambio = { nombre = it.take(120); errorCampo = null },
            etiqueta = "Nombre completo",
            error = errorCampo,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
    }
}
