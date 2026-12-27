package mx.boletera.mobile.data

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialInterruptedException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.CancellationException

/**
 * El selector de cuentas de Google (Credential Manager). Es lo único de esta app que habla con el SDK de Google.
 *
 * El `nonce` que manda el servidor (`POST /auth/social/nonce`) se le entrega al SDK TAL CUAL, sin hashear:
 * el servidor lo compara con el que viene dentro del ID token. (Solo Apple, en iOS, pide el hash.)
 *
 * `contexto` debe ser una Activity: el selector se dibuja encima de ella.
 * El `serverClientId` es el ID de cliente de tipo WEB (BuildConfig.GOOGLE_WEB_CLIENT_ID), no el de Android.
 *
 * Nunca lanza: cerrar el selector es `Cancelado` (no se avisa nada) y lo demás sale como `Falla` en palabras.
 * El ID token es una credencial: no se escribe en ningún registro.
 */
suspend fun pedirTokenDeGoogle(contexto: Context, serverClientId: String, nonce: String): ResultadoGoogle {
    // El selector necesita la Activity; el contexto de Compose puede venir envuelto en un tema.
    val actividad = contexto.buscarActividad() ?: contexto
    return try {
        val opcion = GetSignInWithGoogleOption.Builder(serverClientId)
            .setNonce(nonce)
            .build()
        val pedido = GetCredentialRequest.Builder().addCredentialOption(opcion).build()
        val respuesta = CredentialManager.create(actividad).getCredential(actividad, pedido)
        val credencial = respuesta.credential
        if (credencial is CustomCredential && credencial.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            val token = GoogleIdTokenCredential.createFrom(credencial.data).idToken
            ResultadoGoogle.Listo(token, nonce)
        } else {
            ResultadoGoogle.Falla("Google respondió algo que no esperábamos. Inténtalo de nuevo.")
        }
    } catch (e: CancellationException) {
        throw e
    } catch (_: GetCredentialCancellationException) {
        ResultadoGoogle.Cancelado
    } catch (e: GetCredentialException) {
        ResultadoGoogle.Falla(mensajeDeErrorDeGoogle(e))
    } catch (_: GoogleIdTokenParsingException) {
        ResultadoGoogle.Falla("No pudimos leer la respuesta de Google. Inténtalo de nuevo.")
    } catch (_: Exception) {
        ResultadoGoogle.Falla("No pudimos abrir Google. Inténtalo de nuevo.")
    }
}

private fun Context.buscarActividad(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}

/** Palabras para lo que puede fallar al abrir el selector (sin mostrar nada técnico). */
internal fun mensajeDeErrorDeGoogle(e: GetCredentialException): String = when (e) {
    is NoCredentialException ->
        "No encontramos una cuenta de Google en este ${Aparato.nombre}. Agrégala en Ajustes y vuelve a intentarlo."
    is GetCredentialProviderConfigurationException, is GetCredentialUnsupportedException ->
        "Este ${Aparato.nombre} no puede usar Google para entrar. Entra con tu correo: te mandamos un código."
    is GetCredentialInterruptedException ->
        "Se interrumpió la conexión con Google. Inténtalo de nuevo."
    else -> "No pudimos abrir Google. Inténtalo de nuevo."
}
