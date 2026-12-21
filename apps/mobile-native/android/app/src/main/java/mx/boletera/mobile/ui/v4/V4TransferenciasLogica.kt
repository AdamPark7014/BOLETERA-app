package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.EstadoDeTransferencia

/** El color con que se pinta una transferencia en la lista. */
enum class V4TonoDeTransferencia { PorAceptar, Enviada, Aceptada, Cancelada, Vencida }

/** Lógica pura de Transferencias v4 (la misma de iPhone, `V4TransferenciasLogica`): se prueba en la JVM. */
object V4TransferenciasLogica {

    /** Una pendiente que mandaste es «enviada» (azul); una pendiente que te mandaron es «por aceptar» (champaña). */
    fun tono(estado: EstadoDeTransferencia, enviada: Boolean): V4TonoDeTransferencia = when (estado) {
        EstadoDeTransferencia.Pendiente -> if (enviada) V4TonoDeTransferencia.Enviada else V4TonoDeTransferencia.PorAceptar
        EstadoDeTransferencia.Aceptada -> V4TonoDeTransferencia.Aceptada
        EstadoDeTransferencia.Cancelada -> V4TonoDeTransferencia.Cancelada
        EstadoDeTransferencia.Vencida -> V4TonoDeTransferencia.Vencida
    }

    /** Evento y lugar en una línea: «sáb 27 feb · 21:00 · Platea baja» (hora de 24 h; sin fecha ni zona no queda nada). */
    fun detalle(inicioIso: String?, zona: String?, zonaHoraria: String? = null): String {
        val partes = mutableListOf<String>()
        val cuando = V4InicioBoletoLogica.fechaYHoraEn(inicioIso, zonaHoraria)
        if (cuando.isNotEmpty()) partes += cuando
        if (!zona.isNullOrBlank()) partes += zona
        return partes.joinToString(" · ")
    }

    /** Lo que se dice al mandar un boleto: a quién le llegó el correo y qué sigue. */
    fun textoDeEnviada(correo: String): String =
        "Le mandamos un correo a ${correo.trim()} con la liga para aceptar el boleto. " +
            "Hasta que lo acepte, el boleto sigue siendo tuyo y su QR funciona. " +
            "Si te arrepientes, puedes cancelar la transferencia desde Perfil, en Transferencias."
}
