package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.ResultadoDeReembolso
import mx.boletera.mobile.data.SalidaDeReembolso
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MOTIVOS_DE_REEMBOLSO
import mx.boletera.mobile.data.MontoDeReembolso
import mx.boletera.mobile.data.OrdenDetalle
import mx.boletera.mobile.data.avisoDeReembolsoPedido
import mx.boletera.mobile.data.confirmaElMonto
import mx.boletera.mobile.data.etiquetaDeMotivoDeReembolso
import mx.boletera.mobile.data.huellaDeReembolso
import mx.boletera.mobile.data.interpretarMontoDeReembolso
import mx.boletera.mobile.data.llavesDeReembolso
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp

/**
 * Reembolsar una orden, total o una parte. Lo que se puede devolver sale de lo cobrado menos lo ya devuelto y lo que va en camino
 * (el API también lo revisa; aquí se avisa antes). Antes de mandar nada hay una confirmación fuerte: hay que escribir el importe.
 * En producción el banco no devuelve el dinero por API: el reembolso queda «por cerrar» y se marca como completado en
 * Reembolsos cuando el dinero ya salió del portal de pagos.
 *
 * Cada solicitud lleva una `Idempotency-Key` ([llavesDeReembolso]): si se pierde la señal se repite hasta tres veces con la
 * misma llave y, si aun así no hay respuesta, la llave se queda guardada: volver a pedir lo mismo la reutiliza y el API devuelve
 * el primer reembolso (`replayed`) en vez de devolver dos veces.
 */
@Composable
internal fun HojaDeReembolso(
    d: OrdenDetalle,
    negocio: AdminNegocioApi,
    /** Vuelve a leer la orden (`GET admin/orders/:id`): se hace justo antes de mandar, porque el API no revisa el importe. */
    releer: suspend () -> OrdenDetalle,
    /** El alcance de la pantalla de la orden, no el de la hoja: cerrar la hoja a media petición no debe perder la respuesta. */
    alcance: CoroutineScope,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
    /** Terminó: el texto y si salió bien. Quien llama recarga la orden. */
    alTerminar: (String, Boolean) -> Unit,
    /** La orden cambió mientras se revisaba: que se vuelva a leer. */
    alActualizar: () -> Unit,
    /** Hay un reembolso en vuelo: la orden no ofrece pedir otro hasta que termine. */
    enCurso: (Boolean) -> Unit,
) {
    val piel = LocalPiel.current
    val accion = rememberAccionEnHoja(alSinSesion, d.id)
    var parcial by remember(d.id) { mutableStateOf(false) }
    var texto by remember(d.id) { mutableStateOf("") }
    var motivo by remember(d.id) { mutableStateOf(MOTIVOS_DE_REEMBOLSO.first().first) }
    var nota by remember(d.id) { mutableStateOf("") }
    var confirmando by remember(d.id) { mutableStateOf(false) }
    var escrito by remember(d.id) { mutableStateOf("") }
    // Qué intento va cuando se pierde la señal (1 = el primero): el botón lo dice para que no parezca colgado.
    var intento by remember(d.id) { mutableIntStateOf(1) }

    val restante = d.porDevolver
    val monto = interpretarMontoDeReembolso(if (parcial) texto else "", restante)
    val valido = monto !is MontoDeReembolso.Invalido
    val importe = when (monto) {
        is MontoDeReembolso.Total -> monto.monto
        is MontoDeReembolso.Parcial -> monto.monto
        is MontoDeReembolso.Invalido -> 0.0
    }
    HojaDeGestion(
        titulo = "Reembolsar",
        subtitulo = "Orden ${d.folio} · ${d.titulo}",
        onCerrar = onCerrar,
        textoCerrar = "Cancelar",
        fija = {
            if (restante > 0.004) {
                BotonBT(
                    if (accion.trabajando && intento > 1) "Sin respuesta · intento $intento de 3"
                    else if (valido) "Revisar reembolso de ${FormatoEquipo.pesos(importe, 2)}" else "Revisar reembolso",
                    { escrito = ""; confirmando = true },
                    habilitado = valido && !accion.trabajando,
                    cargando = accion.trabajando,
                    peligro = true,
                )
            }
        },
    ) {
        Carta {
            FilaDato("Cobrado", FormatoEquipo.pesos(d.cobrado ?: 0.0, 2))
            if (d.reembolsado > 0.0) FilaDato("Ya devuelto", FormatoEquipo.pesos(d.reembolsado, 2), colorValor = piel.aviso)
            val enCamino = d.reembolsosAbiertos.sumOf { it.importe }
            if (enCamino > 0.0) FilaDato("En camino, por cerrar", FormatoEquipo.pesos(enCamino, 2), colorValor = piel.aviso)
            Divisor(Modifier)
            FilaDato("Se puede devolver", FormatoEquipo.pesos(restante, 2), fuerte = true)
        }
        if (restante <= 0.004) {
            Texto(
                if (d.cobrado == null) "Esta orden no tiene un cobro registrado: no se puede reembolsar desde aquí." else "Esta orden ya no tiene nada por devolver.",
                color = piel.tintaSuave,
            )
            return@HojaDeGestion
        }
        SelectorDeSecciones(
            opciones = listOf("Todo", "Una parte"),
            elegida = if (parcial) 1 else 0,
            onElegir = { parcial = it == 1; accion.limpiar() },
        )
        if (parcial) {
            CampoBT(
                valor = texto,
                onCambio = { texto = it.filter { c -> c.isDigit() || c == '.' || c == ',' }.take(12); accion.limpiar() },
                etiqueta = "Importe a devolver",
                prefijo = "$",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                error = (monto as? MontoDeReembolso.Invalido)?.motivo?.takeIf { texto.isNotBlank() },
                ayuda = "Máximo ${FormatoEquipo.pesos(restante, 2)}",
            )
        }
        Texto("Motivo", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
        FilaDeChips(envolver = true) {
            MOTIVOS_DE_REEMBOLSO.forEach { (clave, etiqueta) ->
                ChipFiltro(etiqueta, activo = motivo == clave, onClick = { motivo = clave })
            }
        }
        CampoBT(
            valor = nota,
            onCambio = { nota = it.take(200) },
            etiqueta = "Nota interna (opcional)",
        )
        Texto(textoDeReembolso(d.folio, d.metodo, d.esDeTaquilla), tam = 14.sp, color = piel.tintaSuave)
        MensajesDeAccion(accion)
    }

    if (confirmando && valido) {
        ConfirmacionBT(
            titulo = "¿Reembolsar ${FormatoEquipo.pesos(importe, 2)}?",
            mensaje = "Orden ${d.folio} de ${d.titulo}. Motivo: ${etiquetaDeMotivoDeReembolso(motivo)}. " +
                "No se puede deshacer. Para confirmar, escribe el importe.",
            textoAccion = "Reembolsar ${FormatoEquipo.pesos(importe, 2)}",
            peligro = true,
            accionHabilitada = confirmaElMonto(escrito, importe),
            onConfirmar = {
                confirmando = false
                alcance.launch {
                    // Sin cancelar: aunque se cierre la hoja, la respuesta del servidor no se pierde y la orden se recarga.
                    withContext(NonCancellable) {
                        enCurso(true)
                        var resultado: ResultadoDeReembolso? = null
                        var dudoso = false
                        val bien = try {
                            accion.correr(null) {
                                // El importe se revisó con lo que se cargó al abrir la orden. Otra persona (web, otro teléfono) pudo
                                // devolver algo desde entonces y el API no lo revisa: se vuelve a leer y se compara antes de mandar.
                                val fresca = releer()
                                val restanteFresco = fresca.porDevolver
                                val fresco = interpretarMontoDeReembolso(if (parcial) texto else "", restanteFresco)
                                val importeFresco = when (fresco) {
                                    is MontoDeReembolso.Total -> fresco.monto
                                    is MontoDeReembolso.Parcial -> fresco.monto
                                    is MontoDeReembolso.Invalido -> -1.0
                                }
                                if (fresco is MontoDeReembolso.Invalido || Math.abs(importeFresco - importe) > 0.004) {
                                    alActualizar()
                                    throw ApiException(
                                        409,
                                        "La orden cambió mientras la revisabas: ahora se pueden devolver ${FormatoEquipo.pesos(restanteFresco, 2)}. Revisa y vuelve a intentarlo.",
                                    )
                                }
                                // La llave sale del importe: pedir LO MISMO la reutiliza, aunque la hoja se haya cerrado a media petición,
                                // y el API devuelve el primero si ya existe. Otro importe es otra solicitud. Un envío por orden a la vez.
                                intento = 1
                                when (
                                    val salida = llavesDeReembolso.pedir(d.id, huellaDeReembolso(fresco)) { llave ->
                                        negocio.reembolsar(d.id, fresco, motivo, nota, fresca.cobrado, llave, alReintentar = { intento = it })
                                    }
                                ) {
                                    is SalidaDeReembolso.Registrado -> resultado = salida.resultado
                                    SalidaDeReembolso.YaEnCamino -> throw ApiException(
                                        409,
                                        "Ya hay un reembolso de esta orden en camino. Espera a que termine y revisa la orden.",
                                    )
                                    // Un rechazo claro (400 a 499) no registró nada. El API rechaza lo que ya no cabe (400) y lo que cambió
                                    // (404, 409): que la orden se vuelva a leer.
                                    is SalidaDeReembolso.Rechazado -> {
                                        val e = salida.error
                                        if (e is ApiException && e.code in listOf(400, 404, 409)) alActualizar()
                                        throw e
                                    }
                                    // Sin señal, tiempo agotado o 5xx tras los reintentos: pudo registrarse; la llave se quedó guardada.
                                    is SalidaDeReembolso.SinCerteza -> {
                                        dudoso = true
                                        throw salida.error
                                    }
                                }
                            }
                        } finally {
                            enCurso(false)
                        }
                        val r = resultado
                        if (bien && r != null) {
                            alTerminar(avisoDeReembolsoPedido(r), true)
                            onCerrar()
                        } else if (dudoso) {
                            alTerminar(
                                "No supimos si el reembolso quedó registrado (se intentó tres veces). Mira los reembolsos de esta orden: " +
                                    "si ya aparece, no hace falta pedirlo. Si no, puedes pedirlo otra vez con el mismo importe: " +
                                    "no se devolverá dos veces.",
                                false,
                            )
                            onCerrar()
                        }
                    }
                }
            },
            onCancelar = { confirmando = false },
        ) {
            CampoBT(
                valor = escrito,
                onCambio = { escrito = it.take(14) },
                etiqueta = "Escribe ${FormatoEquipo.pesos(importe, 2)}",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                error = if (escrito.isNotBlank() && !confirmaElMonto(escrito, importe)) "No es el importe" else null,
            )
        }
    }
}
