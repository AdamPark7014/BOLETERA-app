package mx.boletera.mobile.data

import mx.boletera.mobile.BuildConfig
import okhttp3.Interceptor
import okhttp3.Response
import java.net.URI

/**
 * Host de la tienda (p. ej. `boletos.blackticketapp.com`) para decirle al API de qué organización es la cartelera.
 *
 * El API saca la organización del host de la petición (`pickTenantHost`: `x-tenant-host`, luego `x-forwarded-host`, luego
 * `host`). Con el API en su propio host (`api.…`, sin organización), `discovery/events` y todo lo público contesta
 * 404 «Tenant not found» a CUALQUIER cuenta, también la de comprador: la cartelera sale en error. La tienda sí tiene
 * organización, así que su host viaja en `X-Tenant-Host`. Es la misma regla que iOS (`Configuracion.hostDeLaTienda`).
 */
object HostDeTienda {
    const val CABECERA = "X-Tenant-Host"

    /**
     * `null` = sin cabecera: la tienda y el API comparten host (el servidor ya lo sabe), o es el servidor local
     * (`localhost`, `*.localhost` o una IP como `10.0.2.2`), donde el API escoge solo la organización de demostración.
     */
    fun deLaTienda(api: String, web: String): String? {
        val tienda = hostDe(web) ?: return null
        if (tienda == hostDe(api)) return null
        val soloNumeros = tienda.all { it.isDigit() || it == '.' || it == ':' }
        val ipv6 = tienda.startsWith("[")
        if (tienda == "localhost" || tienda.endsWith(".localhost") || soloNumeros || ipv6) return null
        return tienda
    }

    private fun hostDe(url: String): String? =
        runCatching { URI(url.trim()).host }.getOrNull()?.lowercase()?.takeIf { it.isNotEmpty() }

    /** El de esta compilación (`API_BASE_URL` y `WEB_BASE_URL`). */
    val actual: String? by lazy { deLaTienda(BuildConfig.API_BASE_URL, BuildConfig.WEB_BASE_URL) }

    /** Agrega `X-Tenant-Host` a cada petición que no lo traiga; con `host == null` no toca nada. */
    class Interceptor(private val host: String? = actual) : okhttp3.Interceptor {
        override fun intercept(chain: okhttp3.Interceptor.Chain): Response {
            val peticion = chain.request()
            if (host == null || peticion.header(CABECERA) != null) return chain.proceed(peticion)
            return chain.proceed(peticion.newBuilder().header(CABECERA, host).build())
        }
    }
}
