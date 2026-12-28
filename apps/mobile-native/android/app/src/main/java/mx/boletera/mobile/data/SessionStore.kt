package mx.boletera.mobile.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONObject
import java.time.Instant

/** Quién era la persona del equipo cuya sesión venció: con esto la pantalla de Entrar dice «Tu sesión venció». */
data class SesionVencidaInfo(
    val perfil: Perfil,
    /** Su correo, para no volver a escribirlo; null si no se sabe. */
    val correo: String?,
    /** Entró con Google: en la pantalla de Entrar se le ofrece Google. */
    val conGoogle: Boolean = false,
)

/** Lo que se le dice a quien venció en cada interfaz: qué se quedó guardado en el teléfono. Sin jerga. */
fun textoDeSesionVencida(perfil: Perfil): String = when (perfil) {
    Perfil.TAQUILLA -> "Entra de nuevo para seguir. Tu turno y tus ventas siguen guardados en este ${Aparato.nombre}."
    Perfil.PUERTA -> "Entra de nuevo para seguir. Lo que escaneaste sin señal sigue guardado y se envía al entrar."
    Perfil.COMPRADOR -> "Entra de nuevo para ver tus boletos. Los que guardaste siguen en este ${Aparato.nombre}."
    else -> "Entra de nuevo para seguir donde te quedaste."
}

/** Solo las pruebas: en la JVM no hay AndroidKeyStore para cifrar. En la app siempre es null. */
internal var preferenciasDeSesionDePrueba: ((Context) -> SharedPreferences)? = null

/**
 * Sesión del comprador (JWT), identidad de invitado y pase de fila por evento.
 * Todo cifrado: el token abre la cartera completa.
 */
class SessionStore(context: Context) {

    private val app = context.applicationContext

    private val prefs: SharedPreferences by lazy {
        (preferenciasDeSesionDePrueba?.invoke(app) ?: preferenciasCifradas())
            .also { ModulosDelServidor.poner(it.getString(KEY_ROLE, null), it.getString(KEY_MODULOS, null)?.split(',')) }
    }

    private fun preferenciasCifradas(): SharedPreferences {
        val master = MasterKey.Builder(app)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        return EncryptedSharedPreferences.create(
            app,
            "boletera_session",
            master,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    fun accessToken(): String? = prefs.getString(KEY_ACCESS, null)?.takeIf { it.isNotBlank() }

    /** Token de renovación (de un solo uso): cambia un 401 por una sesión nueva sin volver a entrar. Null en sesiones viejas. */
    fun refreshToken(): String? = prefs.getString(KEY_REFRESH, null)?.takeIf { it.isNotBlank() }

    /** El servidor rechazó el token de renovación (ya usado, vencido o revocado): no se vuelve a intentar con él. */
    fun limpiarRenovacion() {
        prefs.edit().remove(KEY_REFRESH).apply()
    }

    /** Guarda el par nuevo de `auth/refresh`. false si la respuesta no trae un token utilizable (no se toca nada). */
    fun guardarSesionRenovada(raw: String): Boolean {
        val r = parseSesionRenovada(raw) ?: return false
        prefs.edit().putString(KEY_ACCESS, r.accessToken).also { ed ->
            if (r.refreshToken != null) ed.putString(KEY_REFRESH, r.refreshToken) else ed.remove(KEY_REFRESH)
        }.apply()
        return true
    }
    fun userEmail(): String? = prefs.getString(KEY_EMAIL, null)
    fun userName(): String? = prefs.getString(KEY_NAME, null)
    fun userId(): String? = prefs.getString(KEY_USER_ID, null)
    fun isLoggedIn(): Boolean = !accessToken().isNullOrBlank()
    fun userRole(): String? = prefs.getString(KEY_ROLE, null)
    fun organizationId(): String? = prefs.getString(KEY_ORG_ID, null)?.takeIf { it.isNotBlank() }
    fun organizationName(): String? = prefs.getString(KEY_ORG_NAME, null)?.takeIf { it.isNotBlank() }
    fun userPhone(): String? = prefs.getString(KEY_PHONE, null)?.takeIf { it.isNotBlank() }

    /** Cuándo se creó la cuenta (ISO), si el API ya lo dijo: alimenta «Miembro desde» del Perfil. */
    fun userCreatedAt(): String? = prefs.getString(KEY_CREADA, null)?.takeIf { it.isNotBlank() }

    /** Interfaz abierta ahora: la del rol, o la que la cuenta eligió en su perfil. */
    fun perfilActivo(): Perfil {
        val role = userRole()
        val elegido = prefs.getString(KEY_PERFIL, null)
            ?.let { runCatching { Perfil.valueOf(it) }.getOrNull() }
        return elegido?.takeIf { it in perfilesDisponibles(role) } ?: perfilDe(role)
    }

    /** ¿Hay que preguntar con qué perfil entra? (ver [debeElegirPerfil]). */
    fun debeElegirPerfil(): Boolean = isLoggedIn() && debeElegirPerfil(
        userRole(),
        prefs.getString(KEY_PERFIL, null)?.let { runCatching { Perfil.valueOf(it) }.getOrNull() },
    )

    fun elegirPerfil(perfil: Perfil) {
        prefs.edit().putString(KEY_PERFIL, perfil.name).apply()
    }

    fun guestSessionId(): String? = prefs.getString(KEY_GUEST, null)?.takeIf { it.isNotBlank() }

    fun saveLogin(accessToken: String, userId: String, email: String, name: String?) {
        prefs.edit()
            .putString(KEY_ACCESS, accessToken)
            .putString(KEY_USER_ID, userId)
            .putString(KEY_EMAIL, email)
            .putString(KEY_NAME, name)
            .remove(KEY_VENCIDA_PERFIL).remove(KEY_VENCIDA_CORREO).remove(KEY_VENCIDA_GOOGLE)
            .apply()
    }

    /**
     * El servidor dijo que la sesión ya no vale (401). Si era del equipo (taquilla, puerta, promotor, admin) se anota quién
     * era (correo y perfil, nada secreto) ANTES de cerrar la sesión, para que la pantalla de Entrar diga «Tu sesión
     * venció» y no «Cerraste sesión». El turno y la cola sin señal NO se tocan: viven aparte y siguen en el teléfono.
     * La del comprador también se anota (AUTH-A4-02): antes lo regresaba a Entrar sin decir por qué, idéntica a la pantalla
     * vacía, mientras el resto de los perfiles sí decía «Tu sesión venció».
     */
    fun marcarSesionVencida() {
        val perfil = perfilActivo()
        if (!isLoggedIn()) return
        prefs.edit()
            .putString(KEY_VENCIDA_PERFIL, perfil.name)
            .putString(KEY_VENCIDA_CORREO, userEmail().orEmpty())
            .putBoolean(KEY_VENCIDA_GOOGLE, entroConGoogle())
            .apply()
    }

    /** Quién era la persona del equipo cuya sesión venció; null si no hay nada que decir. */
    fun sesionVencida(): SesionVencidaInfo? {
        val perfil = prefs.getString(KEY_VENCIDA_PERFIL, null)
            ?.let { runCatching { Perfil.valueOf(it) }.getOrNull() } ?: return null
        return SesionVencidaInfo(
            perfil = perfil,
            correo = prefs.getString(KEY_VENCIDA_CORREO, null)?.takeIf { it.isNotBlank() },
            conGoogle = prefs.getBoolean(KEY_VENCIDA_GOOGLE, false),
        )
    }

    fun limpiarSesionVencida() {
        prefs.edit().remove(KEY_VENCIDA_PERFIL).remove(KEY_VENCIDA_CORREO).remove(KEY_VENCIDA_GOOGLE).apply()
    }

    fun logout() {
        // Todo cierre de sesión (el botón, un 401, «volver a entrar») borra la lista y las claves de la puerta de esta
        // persona. La cola sin subir sí se queda: sigue ahí hasta que llegue al servidor. Va ANTES de quitar el id.
        runCatching { BorradoPuerta.cerrarSesion(BorradoPuerta.raiz(app.noBackupFilesDir), userId()) }
        prefs.edit()
            .remove(KEY_ROLE)
            .remove(KEY_MODULOS)
            .remove(KEY_ORG_ID)
            .remove(KEY_ORG_NAME)
            .remove(KEY_PHONE)
            .remove(KEY_PERFIL)
            .remove(KEY_ACCESS)
            .remove(KEY_REFRESH)
            .remove(KEY_CREADA)
            .remove(KEY_USER_ID)
            .remove(KEY_EMAIL)
            .remove(KEY_NAME)
            .remove(KEY_METODO)
            .remove(KEY_CODIGO_PENDIENTE)
            .apply()
    }

    /**
     * Con cómo entró esta sesión: `google` o `password`. Al eliminar la cuenta decide si se pide la
     * contraseña o se reconfirma con Google. Una sesión vieja (de antes de esta versión) no lo trae.
     */
    fun metodoDeAcceso(): String? = prefs.getString(KEY_METODO, null)

    /** Esta sesión empezó con «Continuar con Google» (y no con correo y contraseña). */
    fun entroConGoogle(): Boolean = metodoDeAcceso() == METODO_GOOGLE

    /**
     * Baja de cuenta ya hecha en el servidor: borra TODO lo guardado de esta sesión (tokens, pase de fila,
     * identidad de invitado…) y deja anotado que la siguiente pantalla de Entrar diga «Tu cuenta se eliminó».
     */
    fun borrarTodoPorBaja() {
        prefs.edit().clear().putBoolean(KEY_BAJA, true).apply()
    }

    /** ¿Se acaba de eliminar la cuenta? Se lee una sola vez: después vuelve a falso. */
    fun tomarCuentaEliminada(): Boolean {
        val si = prefs.getBoolean(KEY_BAJA, false)
        if (si) prefs.edit().remove(KEY_BAJA).apply()
        return si
    }

    /** Pase de sala de espera atado a la sesión (y al evento). */
    fun queuePass(eventId: String): String? =
        prefs.getString(queueKey(eventId), null)?.takeIf { it.isNotBlank() }

    fun saveQueuePass(eventId: String, pass: String) {
        prefs.edit().putString(queueKey(eventId), pass).apply()
    }

    fun clearQueuePass(eventId: String) {
        prefs.edit().remove(queueKey(eventId)).apply()
    }

    /**
     * Garantiza un `sessionId` de invitado vigente para holds.
     * POST /inventory/session → { sessionId, expiresAt }.
     */
    suspend fun ensureGuestSession(api: ApiClient): String {
        val current = guestSessionId()
        val exp = prefs.getString(KEY_GUEST_EXP, null)
        if (!current.isNullOrBlank() && !exp.isNullOrBlank()) {
            val until = runCatching { Instant.parse(exp) }.getOrNull()
            if (until != null && until.isAfter(Instant.now().plusSeconds(60))) {
                return current
            }
        }
        val raw = api.post("inventory/session", auth = false)
        val o = JSONObject(raw)
        val id = o.getString("sessionId")
        val expires = o.optString("expiresAt").takeIf { it.isNotBlank() }
        prefs.edit()
            .putString(KEY_GUEST, id)
            .putString(KEY_GUEST_EXP, expires)
            .apply()
        return id
    }

    suspend fun login(api: ApiClient, email: String, password: String) {
        val body = JSONObject()
            .put("email", email.trim())
            .put("password", password)
        guardarRespuestaDeAcceso(api.post("auth/login", body, auth = false), METODO_CONTRASENA)
    }

    /**
     * Entrar con Google: el ID token que entregó el SDK y el nonce (sin hashear) con el que se pidió.
     * Devuelve si la cuenta es nueva y si se le quitó la contraseña. No guarda nada si el servidor rechaza.
     */
    suspend fun loginConGoogle(api: ApiClient, idToken: String, nonce: String): AccesoSocial {
        val body = JSONObject().put("idToken", idToken).put("nonce", nonce)
        // Un 503 aquí es «Google no está configurado», no saturación: se contesta ya, sin cuatro reintentos.
        val raw = api.post("auth/google", body, auth = false, reintentar503 = false)
        val acceso = parseAccesoSocial(raw)
        guardarRespuestaDeAcceso(raw, METODO_GOOGLE)
        return acceso
    }

    /** Alta de comprador. Responde igual que login: la cuenta queda abierta. */
    suspend fun register(
        api: ApiClient,
        firstName: String,
        lastName: String,
        email: String,
        phone: String,
        password: String,
        marketingOptIn: Boolean,
    ) {
        val body = JSONObject()
            .put("firstName", firstName.trim())
            .put("lastName", lastName.trim())
            .put("email", email.trim())
            .put("phone", phone.filter { it.isDigit() })
            .put("password", password)
            .put("acceptTerms", true)
            .put("marketingOptIn", marketingOptIn)
        guardarRespuestaDeAcceso(api.post("auth/register", body, auth = false), METODO_CONTRASENA)
    }

    /**
     * Pide un código de 6 dígitos al correo (`auth/code/request`). La respuesta es la misma exista o no la cuenta; devuelve
     * cuánto vive el código en segundos. Un 503 aquí es «no se pueden mandar códigos», no saturación: no se reintenta.
     */
    suspend fun pedirCodigo(api: ApiClient, email: String): Int {
        val body = JSONObject().put("email", email.trim())
        return parseVigenciaDeCodigo(api.post("auth/code/request", body, auth = false, reintentar503 = false))
    }

    /** Cambia el código por la sesión (la misma respuesta que `auth/login`). Uso único: no se guarda nada si el servidor rechaza. */
    suspend fun verificarCodigo(api: ApiClient, email: String, codigo: String) {
        val body = JSONObject().put("email", email.trim()).put("code", ReglasCodigo.soloDigitos(codigo))
        guardarRespuestaDeAcceso(api.post("auth/code/verify", body, auth = false, reintentar503 = false), METODO_CODIGO)
        limpiarCodigoPendiente()
    }

    /**
     * Alta con dos campos: nombre completo y correo. No abre sesión: el servidor crea la cuenta (si falta) y manda el código,
     * que se cambia por la sesión con [verificarCodigo]. Devuelve cuánto vive el código.
     */
    suspend fun registrarSinContrasena(api: ApiClient, nombreCompleto: String, email: String, marketingOptIn: Boolean): Int {
        val body = JSONObject()
            .put("fullName", ReglasAlta.nombreLimpio(nombreCompleto))
            .put("email", email.trim())
            .put("acceptTerms", true)
            .put("marketingOptIn", marketingOptIn)
        return parseVigenciaDeCodigo(api.post("auth/register", body, auth = false, reintentar503 = false))
    }

    /** El código que se mandó y todavía no se usó (cifrado con la sesión); null si no hay o ya venció. */
    fun codigoPendiente(ahoraMs: Long = System.currentTimeMillis()): CodigoPendiente? =
        CodigoPendiente.leer(prefs.getString(KEY_CODIGO_PENDIENTE, null), ahoraMs)

    fun guardarCodigoPendiente(p: CodigoPendiente) {
        prefs.edit().putString(KEY_CODIGO_PENDIENTE, p.toJson()).apply()
    }

    fun limpiarCodigoPendiente() {
        prefs.edit().remove(KEY_CODIGO_PENDIENTE).apply()
    }

    /** Esta sesión empezó con un código al correo (y no con contraseña ni con Google). */
    fun entroConCodigo(): Boolean = metodoDeAcceso() == METODO_CODIGO

    /**
     * Relee la cuenta: si un admin cambió el rol, la app abre la interfaz nueva
     * sin cerrar sesión. 401 = el token ya no vale (rol cambiado o baja): fuera.
     */
    suspend fun refrescarCuenta(api: ApiClient) {
        val raw = try {
            api.get("auth/me")
        } catch (e: ApiException) {
            if (e.code == 401) {
                marcarSesionVencida()
                logout()
            }
            throw e
        }
        val u = JSONObject(raw)
        guardarUsuario(u)
    }

    private fun guardarRespuestaDeAcceso(raw: String, metodo: String) {
        val o = JSONObject(raw)
        val token = o.getString("accessToken")
        val user = o.getJSONObject("user")
        val renovacion = o.optString("refreshToken").takeIf { it.isNotBlank() }
        prefs.edit().putString(KEY_ACCESS, token).putString(KEY_METODO, metodo).remove(KEY_PERFIL)
            .also { ed -> if (renovacion != null) ed.putString(KEY_REFRESH, renovacion) else ed.remove(KEY_REFRESH) }
            .remove(KEY_VENCIDA_PERFIL).remove(KEY_VENCIDA_CORREO).remove(KEY_VENCIDA_GOOGLE)
            .apply()
        guardarUsuario(user)
    }

    /**
     * Guarda la sesión nueva que devuelve `auth/me/password`: el servidor cierra las demás y este teléfono sigue con
     * este par de tokens. Conserva cómo entró la persona. false si la respuesta no trae un token utilizable.
     */
    fun guardarSesionNueva(raw: String): Boolean {
        val o = runCatching { JSONObject(raw) }.getOrNull() ?: return false
        val token = o.optString("accessToken").takeIf { it.isNotBlank() } ?: return false
        val renovacion = o.optString("refreshToken").takeIf { it.isNotBlank() }
        prefs.edit().putString(KEY_ACCESS, token)
            .also { ed -> if (renovacion != null) ed.putString(KEY_REFRESH, renovacion) else ed.remove(KEY_REFRESH) }
            .apply()
        o.optJSONObject("user")?.let { runCatching { guardarUsuario(it) } }
        return true
    }

    /** Después de editar nombre y celular en «Datos y seguridad»: lo que enseñan Perfil y el resto de la app. */
    fun guardarPerfilEditado(p: PerfilCuenta) {
        prefs.edit()
            .putString(KEY_NAME, p.nombreCompleto.ifBlank { null })
            .putString(KEY_PHONE, p.celular)
            .apply()
    }

    private fun guardarUsuario(user: JSONObject) {
        // `modules` solo viene en `auth/me`: Entrar no lo trae y hasta esa primera lectura vale la copia de la app.
        val rol = user.optString("role").ifBlank { "CUSTOMER" }
        val modulos = user.optJSONArray("modules")?.let { a -> (0 until a.length()).map { a.getString(it) } }
        if (modulos != null || rol != userRole()) ModulosDelServidor.poner(rol, modulos)
        val first = user.optString("firstName").orEmpty()
        val last = user.optString("lastName").orEmpty()
        val name = listOf(first, last).filter { it.isNotBlank() }.joinToString(" ").ifBlank { null }
        prefs.edit()
            .putString(KEY_USER_ID, user.getString("id"))
            .putString(KEY_EMAIL, user.getString("email"))
            .putString(KEY_NAME, name)
            .also { ed ->
                if (!modulos.isNullOrEmpty()) ed.putString(KEY_MODULOS, modulos.joinToString(","))
                else if (rol != userRole()) ed.remove(KEY_MODULOS)
            }
            .putString(KEY_ROLE, rol)
            .putString(KEY_ORG_ID, user.optString("organizationId").takeUnless { user.isNull("organizationId") })
            .putString(KEY_ORG_NAME, user.optString("organizationName").takeUnless { user.isNull("organizationName") })
            .putString(KEY_PHONE, user.optString("phone").takeUnless { user.isNull("phone") })
            .also { ed -> if (!user.isNull("createdAt") && user.optString("createdAt").isNotBlank()) ed.putString(KEY_CREADA, user.optString("createdAt")) }
            .apply()
    }

    private fun queueKey(eventId: String) = "queuePass:$eventId"

    private companion object {
        const val KEY_ACCESS = "accessToken"
        const val KEY_REFRESH = "refreshToken"
        const val KEY_USER_ID = "userId"
        const val KEY_EMAIL = "userEmail"
        const val KEY_NAME = "userName"
        const val KEY_GUEST = "guestSessionId"
        const val KEY_GUEST_EXP = "guestExpiresAt"
        const val KEY_ROLE = "userRole"
        const val KEY_MODULOS = "userModules"
        const val KEY_ORG_ID = "organizationId"
        const val KEY_ORG_NAME = "organizationName"
        const val KEY_PHONE = "userPhone"
        const val KEY_CREADA = "userCreatedAt"
        const val KEY_PERFIL = "perfilElegido"
        const val KEY_METODO = "metodoDeAcceso"
        const val KEY_BAJA = "cuentaEliminada"
        const val KEY_VENCIDA_PERFIL = "sesionVencidaPerfil"
        const val KEY_VENCIDA_CORREO = "sesionVencidaCorreo"
        const val KEY_VENCIDA_GOOGLE = "sesionVencidaGoogle"
        const val KEY_CODIGO_PENDIENTE = "codigoPendiente"
        const val METODO_CODIGO = "code"
        const val METODO_CONTRASENA = "password"
        const val METODO_GOOGLE = "google"
    }
}
