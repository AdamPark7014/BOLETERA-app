package mx.boletera.mobile.data

import org.json.JSONObject

/*
 * Renovar la sesión sin sacar a la persona (API 6ca7af58): `auth/login`, `auth/code/verify` y las demás entradas traen además del
 * `accessToken` (2 h) un `refreshToken` de 30 días y de UN solo uso. Al recibir un 401, `ApiClient` lo cambia por un par nuevo
 * (`POST auth/refresh`) y repite lo que estaba haciendo; solo si el servidor lo rechaza la persona vuelve a Entrar.
 */

/** Lo que devuelve `auth/refresh`: la misma forma que el inicio de sesión. `refreshToken` puede faltar en servidores viejos. */
data class SesionRenovada(val accessToken: String, val refreshToken: String?)

/** Lee la respuesta de `auth/refresh`; null si no trae un token de acceso utilizable. */
fun parseSesionRenovada(raw: String): SesionRenovada? {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return null
    val acceso = o.optString("accessToken").takeIf { it.isNotBlank() } ?: return null
    val renovacion = o.optString("refreshToken").takeIf { it.isNotBlank() }
    return SesionRenovada(acceso, renovacion)
}
