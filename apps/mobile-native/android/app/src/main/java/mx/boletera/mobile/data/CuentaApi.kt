package mx.boletera.mobile.data

import org.json.JSONObject

/** Los datos de la persona tal como los guarda la cuenta (`GET auth/me`). */
data class PerfilCuenta(
    val id: String,
    val correo: String,
    val nombre: String,
    val apellido: String,
    /** Con lada, tal como la guarda el servidor (+52 y 10 dígitos); null si no hay. */
    val celular: String?,
) {
    val nombreCompleto: String get() = listOf(nombre, apellido).filter { it.isNotBlank() }.joinToString(" ")
}

fun parsePerfilCuenta(raw: String): PerfilCuenta? {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return null
    val id = o.optString("id").takeIf { it.isNotBlank() } ?: return null
    return PerfilCuenta(
        id = id,
        correo = o.optString("email"),
        nombre = o.optString("firstName"),
        apellido = o.optString("lastName"),
        celular = o.optStringOrNull("phone"),
    )
}

/** Diez dígitos de un celular de México, sin la lada (+52) ni separadores; null si no son diez. */
fun celularNacional(texto: String?): String? {
    val d = texto.orEmpty().filter { it.isDigit() }
    val n = if (d.length == 12 && d.startsWith("52")) d.substring(2) else d
    return n.takeIf { it.length == 10 }
}

/** «55 1234 5678» para mostrarlo. */
fun celularLegible(texto: String?): String {
    val n = celularNacional(texto) ?: return texto.orEmpty()
    return "${n.substring(0, 2)} ${n.substring(2, 6)} ${n.substring(6)}"
}

/** Resultado de pedir otra venta de tarjeta para una orden rechazada (`POST orders/:id/retry-payment`). */
data class ReintentoDePago(val urlDePago: String?, val apartadoHasta: String?)

fun parseReintentoDePago(raw: String): ReintentoDePago {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return ReintentoDePago(null, null)
    return ReintentoDePago(o.optStringOrNull("redirectUrl"), o.optStringOrNull("holdsUntil"))
}

/** Lo que cambia en la cuenta, en una sola pieza para validar antes de mandar. */
sealed interface ValidacionDePerfil {
    data object Ok : ValidacionDePerfil
    data class Error(val campo: String, val mensaje: String) : ValidacionDePerfil
}

fun validarPerfil(nombreCompleto: String, celular: String): ValidacionDePerfil {
    val n = nombreCompleto.replace(Regex("\\s+"), " ").trim()
    if (n.isEmpty() || n.length > 160) return ValidacionDePerfil.Error("nombre", "Escribe tu nombre completo.")
    if (celular.isNotBlank() && celularNacional(celular) == null) {
        return ValidacionDePerfil.Error("celular", "El celular lleva 10 dígitos.")
    }
    return ValidacionDePerfil.Ok
}

/** Contraseña nueva: lo mismo que pide el servidor (8 a 128), más que no sea igual a la actual. */
fun validarContrasenaNueva(actual: String, nueva: String, repetida: String, conCodigo: Boolean, codigo: String): String? = when {
    !conCodigo && actual.isEmpty() -> "Escribe tu contraseña actual."
    conCodigo && codigo.filter { it.isDigit() }.length != 6 -> "Escribe el código de 6 dígitos que llegó a tu correo."
    nueva.length < 8 -> "La contraseña nueva necesita 8 caracteres o más."
    nueva.length > 128 -> "La contraseña nueva es muy larga."
    !conCodigo && nueva == actual -> "La contraseña nueva es igual a la actual."
    nueva != repetida -> "Las dos contraseñas nuevas no coinciden."
    else -> null
}

/**
 * Llamadas de «Mi cuenta»: compras, facturas, reembolsos, transferencias, perfil y sesiones. Todas pasan por [ApiClient], que ya
 * renueva la sesión sola y devuelve los errores en español.
 */
class CuentaApi(private val api: ApiClient) {
    suspend fun compras(): List<Compra> = parseCompras(api.get("orders/mine"))

    suspend fun pedirFactura(folio: String, rfc: String, nombre: String, usoCfdi: String): FacturaPedida {
        val body = JSONObject()
            .put("receptorRfc", rfc.trim().uppercase())
            .put("receptorNombre", nombre.trim())
            .put("receptorUsoCfdi", usoCfdi)
        return parseFacturaPedida(api.post("orders/$folio/cfdi", body))
    }

    suspend fun guardarCuentaDeReembolso(folio: String, reembolsoId: String, clabe: String, titular: String) {
        val body = JSONObject()
            .put("clabe", clabe.filter { it.isDigit() })
            .put("accountHolder", titular.replace(Regex("\\s+"), " ").trim())
        api.patch("orders/$folio/refunds/$reembolsoId/clabe", body)
    }

    suspend fun reintentarPago(folio: String): ReintentoDePago = parseReintentoDePago(api.post("orders/$folio/retry-payment", JSONObject()))

    suspend fun transferencias(): Transferencias = parseTransferencias(api.get("tickets/transfer/mine"))

    suspend fun cancelarTransferencia(id: String) {
        api.post("tickets/transfer/$id/cancel", JSONObject())
    }

    suspend fun aceptarTransferencia(codigo: String) {
        api.post("tickets/transfer/accept", JSONObject().put("transferCode", codigo))
    }

    suspend fun perfil(): PerfilCuenta? = parsePerfilCuenta(api.get("auth/me"))

    suspend fun guardarPerfil(nombreCompleto: String, celular: String): PerfilCuenta? {
        val body = JSONObject().put("fullName", nombreCompleto.replace(Regex("\\s+"), " ").trim())
        body.put("phone", celularNacional(celular)?.let { "+52$it" } ?: JSONObject.NULL)
        return parsePerfilCuenta(api.patch("auth/me", body))
    }

    /** Pide el código al correo para crear una contraseña en una cuenta que entraba solo con código o con Google. */
    suspend fun pedirCodigoParaContrasena(correo: String) {
        api.post("auth/code/request", JSONObject().put("email", correo), auth = false)
    }

    /** Devuelve la sesión nueva (el servidor cierra las demás): quien llama guarda los tokens. */
    suspend fun cambiarContrasena(actual: String?, nueva: String, codigo: String?): String {
        val body = JSONObject().put("newPassword", nueva)
        if (!actual.isNullOrEmpty()) body.put("currentPassword", actual)
        if (!codigo.isNullOrEmpty()) body.put("code", codigo.filter { it.isDigit() })
        return api.post("auth/me/password", body)
    }

    suspend fun cerrarSesionEnTodosLados() {
        api.post("auth/sessions/revoke-all", JSONObject())
    }

    suspend fun avisarSalida() {
        api.post("auth/logout", JSONObject())
    }
}
