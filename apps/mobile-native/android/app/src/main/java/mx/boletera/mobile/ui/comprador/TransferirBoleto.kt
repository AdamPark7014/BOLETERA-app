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
 * Transferir un boleto (Mi boleto → Transferir). Con un solo boleto: correo y mensaje. Con varios de la misma compra: «Repartir»,
 * un correo por boleto (el que se deja en blanco se queda contigo), todo en un paso. El correo del destinatario recibe un código;
 * hasta que lo acepte el boleto sigue siendo tuyo y se puede cancelar desde Perfil → Transferencias.
 */

@Composable
fun HojaDeTransferencia(
    cuenta: CuentaApi,
    boleto: WalletTicket,
    /** Los boletos de la misma compra que aún valen (incluye el actual). */
    hermanos: List<WalletTicket>,
    onCerrar: () -> Unit,
    /** Se mandó (todo o parte): la cartera debe volver a leerse y se dice qué pasó. */
    onEnviado: (String) -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val puedeRepartir = hermanos.size > 1
    var repartir by rememberSaveable { mutableStateOf(false) }
    var correo by rememberSaveable { mutableStateOf("") }
    var mensaje by rememberSaveable { mutableStateOf("") }
    val correos = remember { mutableStateMapOf<String, String>() }
    var errorCorreo by remember { mutableStateOf<String?>(null) }
    val erroresReparto = remember { mutableStateMapOf<String, String>() }
    var error by remember { mutableStateOf<String?>(null) }
    var enviando by remember { mutableStateOf(false) }

    HojaDeFormulario(
        titulo = if (repartir) "Repartir mis boletos" else "Transferir boleto",
        explicacion = if (repartir) {
            "Escribe el correo de cada persona. El boleto que dejes en blanco se queda contigo."
        } else {
            "${boleto.ubicacion}. Le mandamos un correo con un código. Hasta que lo acepte, el boleto sigue siendo tuyo."
        },
        textoAccion = if (repartir) "Mandar boletos" else "Mandar boleto",
        error = error,
        enviando = enviando,
        onCerrar = onCerrar,
        onEnviar = {
            if (enviando) return@HojaDeFormulario
            error = null
            if (!repartir) {
                if (!correoPlausible(correo)) {
                    errorCorreo = "Escribe un correo completo, como ana@correo.com."
                    return@HojaDeFormulario
                }
                enviando = true
                alcance.launch {
                    runCatching { cuenta.transferirUno(boleto.id, correo, mensaje) }
                        .onSuccess { enviando = false; onEnviado("Mandamos el boleto a ${correo.trim()}. Le mandamos un correo con el código.") }
                        .onFailure { enviando = false; error = textoDeFalla(it, "mandar el boleto") }
                }
                return@HojaDeFormulario
            }
            val revisados = correosDeReparto(hermanos.associate { it.id to correos[it.id].orEmpty() })
            erroresReparto.clear()
            revisados.forEach { (id, e) -> if (e != null) erroresReparto[id] = e }
            when {
                revisados.isEmpty() -> error = "Escribe al menos un correo."
                revisados.size > MAXIMO_DE_REPARTO -> error = "Caben $MAXIMO_DE_REPARTO boletos por envío."
                erroresReparto.isNotEmpty() -> Unit
                else -> {
                    enviando = true
                    alcance.launch {
                        runCatching { cuenta.repartir(revisados.keys.map { EnvioDeBoleto(it, correos[it].orEmpty(), mensaje) }) }
                            .onSuccess { r ->
                                enviando = false
                                if (r.fallidos == 0) onEnviado(r.resumen)
                                else {
                                    // Los que salieron se quitan de la lista para no repetirlos; los demás se quedan para corregir.
                                    r.resultados.filter { it.ok }.forEach { correos.remove(it.ticketId) }
                                    r.resultados.filter { !it.ok }.forEach { erroresReparto[it.ticketId] = it.error ?: "No salió." }
                                    error = r.resumen
                                }
                            }
                            .onFailure { enviando = false; error = textoDeFalla(it, "repartir los boletos") }
                    }
                }
            }
        },
    ) {
        if (puedeRepartir) {
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                ChipBT("Este boleto", activo = !repartir, onClick = { repartir = false; error = null })
                ChipBT("Repartir ${hermanos.size}", activo = repartir, onClick = { repartir = true; error = null })
            }
            Spacer(Modifier.height(Esp.S))
        }
        if (!repartir) {
            CampoBT(
                valor = correo,
                onCambio = { correo = it.trim().take(160); errorCorreo = null },
                etiqueta = "Correo de quien lo recibe",
                error = errorCorreo,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Email, capitalization = KeyboardCapitalization.None),
            )
        } else {
            hermanos.forEachIndexed { i, h ->
                Column(Modifier.padding(bottom = Esp.S)) {
                    Text(
                        "Boleto ${i + 1} · ${h.ubicacion}",
                        style = Tipo.Secundario.seminegrita(),
                        color = piel.tintaSuave,
                        modifier = Modifier.padding(bottom = Esp.Mini),
                    )
                    CampoBT(
                        valor = correos[h.id].orEmpty(),
                        onCambio = { correos[h.id] = it.trim().take(160); erroresReparto.remove(h.id) },
                        etiqueta = "Correo (vacío = me lo quedo)",
                        error = erroresReparto[h.id],
                        teclado = KeyboardOptions(keyboardType = KeyboardType.Email, capitalization = KeyboardCapitalization.None),
                    )
                }
            }
        }
        Spacer(Modifier.height(Esp.S))
        CampoBT(
            valor = mensaje,
            onCambio = { mensaje = it.take(280) },
            etiqueta = "Mensaje (opcional)",
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
    }
}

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
