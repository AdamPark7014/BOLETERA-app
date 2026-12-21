package mx.boletera.mobile.data

import org.json.JSONObject
import java.io.IOException

/*
 * Entrar con Google (contrato en apps/api/src/modules/auth: auth.controller, social-auth.service,
 * social-proof.service y social-token.verifier). Aquí no hay pantallas ni el SDK: solo lo que se puede
 * probar en la JVM: leer las respuestas, traducir cada código de error a palabras y el orden del flujo
 * (nonce → SDK → servidor, con UN reintento si el servidor pide pruebas nuevas).
 *
 * Apple NO va en Android: la tienda de Apple solo lo exige en iOS.
 */

/** Respuesta de `POST /auth/google`: la sesión (que lee `SessionStore`) más dos avisos. */
data class AccesoSocial(
    /** La cuenta se creó ahora mismo con este Google. */
    val cuentaNueva: Boolean,
    /**
     * El Google se ligó a una cuenta cuyo correo NO estaba verificado: por seguridad el servidor le quitó la
     * contraseña y cerró sus otras sesiones. Hay que avisarlo una vez.
     */
    val contrasenaQuitada: Boolean,
)

internal fun parseAccesoSocial(raw: String): AccesoSocial {
    val o = JSONObject(raw)
    return AccesoSocial(
        cuentaNueva = o.optBoolean("isNewAccount", false),
        contrasenaQuitada = o.optBoolean("passwordRemoved", false),
    )
}

/** `POST /auth/social/nonce` → `{ nonce, expiresInSeconds }`. El nonce se usa TAL CUAL, sin hashear. */
internal fun parseNonce(raw: String): String {
    val n = JSONObject(raw).optString("nonce")
    if (n.isBlank()) throw IllegalStateException("El servidor no mandó el código de seguridad.")
    return n
}

/**
 * Lo que dejó el SDK de Google: el ID token y el nonce con el que se pidió (o por qué no hubo token).
 * El ID token es una credencial: `toString` no lo imprime, así no acaba en un registro por descuido.
 */
sealed interface ResultadoGoogle {
    data class Listo(val idToken: String, val nonce: String) : ResultadoGoogle {
        override fun toString() = "Listo(idToken=•••, nonce=•••)"
    }

    /** La persona cerró el selector. No es un error: no se muestra nada. */
    data object Cancelado : ResultadoGoogle

    /** `noAtendido`: el servidor contestó 503 `SOCIAL_LOGIN_NOT_CONFIGURED` (no atiende a Google): el botón se esconde. */
    data class Falla(val mensaje: String, val noAtendido: Boolean = false) : ResultadoGoogle
}

/**
 * Los dos primeros pasos de cualquier uso de Google (entrar o reconfirmar la cuenta): pide el nonce al servidor y
 * se lo pasa al SDK TAL CUAL, sin hashear. Nunca lanza: una falla de red o del servidor sale como `Falla` con
 * su mensaje en palabras. El `nonce` devuelto es el mismo que se le dio al SDK.
 */
suspend fun obtenerPruebaDeGoogle(
    pedirNonce: suspend () -> String,
    pedirToken: suspend (nonce: String) -> ResultadoGoogle,
): ResultadoGoogle {
    val nonce = try {
        pedirNonce()
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (e: Exception) {
        val error = ErroresSociales.deFalla(e)
        return ResultadoGoogle.Falla(error.mensaje, noAtendido = error.ocultarBoton)
    }
    return when (val t = pedirToken(nonce)) {
        is ResultadoGoogle.Listo -> ResultadoGoogle.Listo(t.idToken, nonce)
        else -> t
    }
}

/** Qué hacer con un error de Entrar con Google (o de reconfirmar con Google). */
data class ErrorSocial(
    val mensaje: String,
    /** Pedir nonce y token nuevos y probar otra vez (una sola vez). */
    val reintentable: Boolean = false,
    /** 503: el API no tiene Google configurado. El botón se esconde. */
    val ocultarBoton: Boolean = false,
)

const val MENSAJE_SIN_CONEXION = "No hay conexión. Revisa tu señal e inténtalo de nuevo."

/** Cuando el servidor no atiende a Google (503): con la salida, que es el correo (le mandamos un código; no hace falta contraseña). */
const val MENSAJE_GOOGLE_NO_DISPONIBLE =
    "Entrar con Google no está disponible por ahora. Entra con tu correo: te mandamos un código."

object ErroresSociales {

    /**
     * ¿Sirve pedir un nonce y un token nuevos? Sí con `NONCE_*` (falta, no existe, ya se usó, caducó o no
     * coincide), `INVALID_NONCE`, `ID_TOKEN_REUSED` e `ID_TOKEN_EXPIRED`. El código vale con cualquier
     * estado HTTP: al reconfirmar la cuenta el servidor manda los mismos códigos con 403.
     */
    fun esReintentable(codigo: String?): Boolean {
        val c = codigo?.uppercase() ?: return false
        return c.startsWith("NONCE_") || c == "INVALID_NONCE" || c == "ID_TOKEN_REUSED" || c == "ID_TOKEN_EXPIRED"
    }

    fun deApi(e: ApiException): ErrorSocial {
        val codigo = e.errorCode?.uppercase()
        val reintentable = esReintentable(codigo)
        return when {
            // El API no tiene Google configurado (503): el botón no debe volver a salir.
            codigo == "SOCIAL_LOGIN_NOT_CONFIGURED" -> ErrorSocial(MENSAJE_GOOGLE_NO_DISPONIBLE, ocultarBoton = true)

            reintentable -> ErrorSocial(
                "No pudimos confirmar tu cuenta de Google. Inténtalo de nuevo.",
                reintentable = true,
            )

            codigo == "INVALID_ID_TOKEN" -> ErrorSocial("No pudimos verificar tu cuenta de Google. Inténtalo de nuevo.")
            codigo == "EMAIL_NOT_VERIFIED" -> ErrorSocial(
                "Tu correo de Google no está verificado. Verifícalo con Google e inténtalo de nuevo.",
            )
            codigo == "EMAIL_REQUIRED" -> ErrorSocial("Google no nos compartió un correo verificado. Usa otra cuenta de Google.")
            codigo == "LINK_REQUIRES_PASSWORD" -> ErrorSocial(
                "Esta cuenta es del equipo de tu organización. Entra con tu correo y contraseña.",
            )
            codigo == "AMBIGUOUS_EMAIL" -> ErrorSocial(
                "Hay más de una cuenta con ese correo. Entra con tu contraseña o escribe a soporte.",
            )
            codigo == "IDENTITY_CONFLICT" -> ErrorSocial(
                "Ese correo ya está ligado a otra cuenta de Google. Entra con esa cuenta o con tu contraseña.",
            )
            codigo == "IDENTITY_TAKEN" -> ErrorSocial("Esa cuenta de Google ya está ligada a otro usuario.")
            codigo == "ACCOUNT_INACTIVE" -> ErrorSocial("Esta cuenta ya no está activa.")
            e.code == 429 -> ErrorSocial("Demasiados intentos. Espera un minuto e inténtalo de nuevo.")
            e.code == 0 -> ErrorSocial(MENSAJE_SIN_CONEXION)
            e.code in 500..599 -> ErrorSocial("El servidor no responde. Inténtalo en un momento.")
            // Un código que no conocemos: el texto del servidor ya viene en español.
            e.message.isNotBlank() -> ErrorSocial(e.message)
            else -> ErrorSocial("No pudimos entrar con Google. Inténtalo de nuevo.")
        }
    }

    fun deFalla(e: Throwable): ErrorSocial = when (e) {
        is ApiException -> deApi(e)
        is IOException -> ErrorSocial(MENSAJE_SIN_CONEXION)
        else -> ErrorSocial("No pudimos entrar con Google. Inténtalo de nuevo.")
    }
}

/** Cómo terminó un intento de Entrar con Google. */
sealed interface ResultadoEntradaGoogle {
    data class Exito(val acceso: AccesoSocial) : ResultadoEntradaGoogle

    /** Cerró el selector: la pantalla no dice nada. */
    data object Cancelado : ResultadoEntradaGoogle

    data class Falla(val error: ErrorSocial) : ResultadoEntradaGoogle
}

/**
 * El orden de Entrar con Google, con cada paso inyectado para probarlo sin red ni SDK:
 *  1. `POST /auth/social/nonce`;
 *  2. el SDK de Google con ese nonce, sin hashear;
 *  3. `POST /auth/google` con `{ idToken, nonce }`.
 * Si el servidor dice que el nonce o el token ya no sirven (`NONCE_*`, `ID_TOKEN_REUSED`…), se repite TODO desde
 * el paso 1 una sola vez: un nonce y un token usados no se vuelven a mandar.
 */
class EntradaGoogle(
    /** Pasos 1 y 2 juntos: ver `obtenerPruebaDeGoogle`. */
    private val obtener: suspend () -> ResultadoGoogle,
    private val entrar: suspend (idToken: String, nonce: String) -> AccesoSocial,
) {
    suspend fun ejecutar(): ResultadoEntradaGoogle {
        var ultimo: ErrorSocial? = null
        for (intento in 1..MAX_INTENTOS) {
            when (val t = obtener()) {
                ResultadoGoogle.Cancelado -> return ResultadoEntradaGoogle.Cancelado
                is ResultadoGoogle.Falla -> return ResultadoEntradaGoogle.Falla(ErrorSocial(t.mensaje, ocultarBoton = t.noAtendido))
                is ResultadoGoogle.Listo -> try {
                    return ResultadoEntradaGoogle.Exito(entrar(t.idToken, t.nonce))
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    val error = ErroresSociales.deFalla(e)
                    if (!error.reintentable) return ResultadoEntradaGoogle.Falla(error)
                    ultimo = error
                }
            }
        }
        return ResultadoEntradaGoogle.Falla(ultimo ?: ErrorSocial("No pudimos entrar con Google. Inténtalo de nuevo."))
    }

    private companion object {
        /** El intento original más UN reintento. */
        const val MAX_INTENTOS = 2
    }
}
