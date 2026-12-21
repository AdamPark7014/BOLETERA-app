package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.BuyerApi
import mx.boletera.mobile.data.ResultadoDeCodigo
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp

/**
 * «¿Tienes un código?»: valida el cupón con el servidor (`POST campaigns/validate-code`) y avisa a quien lo usa con
 * [onCambio]: el código aplicado, o null cuando se quita. Un 200 con `valid:false` (código falso o vencido) NO se aplica;
 * se dice el motivo. Sin señal, se dice y se puede volver a intentar.
 */
@Composable
fun CampoDeCodigo(
    eventId: String,
    correo: String,
    aplicado: String?,
    onCambio: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    val contexto = LocalContext.current
    val buyer = remember { SessionStore(contexto).let { BuyerApi(ApiClient(it), it) } }
    val alcance = rememberCoroutineScope()
    var texto by remember { mutableStateOf("") }
    var validando by remember { mutableStateOf(false) }
    var mensaje by remember { mutableStateOf<String?>(null) }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        if (aplicado != null) {
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Código $aplicado aplicado. El total ya lo incluye.",
                    color = bt.goldText,
                    style = BtLetra.Callout.estilo,
                    modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
                )
                BotonBT(
                    "Quitar",
                    onClick = {
                        mensaje = null
                        texto = ""
                        onCambio(null)
                    },
                    estilo = EstiloBoton.Texto,
                    anchoCompleto = false,
                )
            }
        } else {
            CampoBT(
                valor = texto,
                onCambio = { texto = it.uppercase(); mensaje = null },
                etiqueta = "Código de descuento (opcional)",
                error = mensaje,
                habilitado = !validando,
                teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done),
            )
            BotonBT(
                if (validando) "Validando…" else "Aplicar código",
                onClick = {
                    val codigo = texto.trim()
                    if (codigo.isEmpty()) return@BotonBT
                    alcance.launch {
                        validando = true
                        mensaje = null
                        try {
                            when (val r = buyer.validarCodigo(codigo, eventId, correo)) {
                                is ResultadoDeCodigo.Aplicado -> onCambio(r.codigo)
                                is ResultadoDeCodigo.NoAplica -> mensaje = r.motivo
                            }
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            mensaje = textoDeFalla(e, "validar el código")
                        }
                        validando = false
                    }
                },
                estilo = EstiloBoton.Secundario,
                cargando = validando,
                habilitado = !validando && texto.isNotBlank(),
                anchoCompleto = false,
                modifier = Modifier.padding(top = Esp.Mini),
            )
        }
    }
}
