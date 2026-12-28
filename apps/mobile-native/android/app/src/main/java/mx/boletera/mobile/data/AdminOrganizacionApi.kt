package mx.boletera.mobile.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.json.JSONObject
import java.net.URLEncoder

/**
 * Las llamadas de «Mi organización» (M-ADMIN-3): marca y tienda, artistas, promotores de un evento, abonos y membresías. Una clase para
 * el Admin; el API decide qué roles pasan (un 403 se explica en pantalla, nunca se esconde) y la pantalla ni ofrece lo que daría 403.
 * Todo lo que cambia dinero, cuentas o accesos pide confirmación en la pantalla, no aquí. Nada se escribe sin que alguien lo toque.
 */
class AdminOrganizacionApi(private val api: ApiClient) {

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    // ── Marca y tienda ──

    /** Las tres lecturas a la vez. `propiaId` es la organización de quien entra: elegir otra manda `?organizationId=` (solo la plataforma). */
    suspend fun marca(orgId: String, propiaId: String?): MarcaLeida = coroutineScope {
        val q = consultaDeOrganizacion(propiaId, orgId)
        val tema = async { parseTemaDeMarca(api.get("admin/branding$q")) }
        val contenido = async { parseContenidoDeTienda(api.get("admin/site-content$q")) }
        val ficha = async { parseFichaDeOrganizacion(api.get("organization/${enc(orgId)}")) }
        MarcaLeida(tema.await(), contenido.await(), ficha.await())
    }

    /**
     * Guarda solo lo que cambió, cada parte en su ruta. Si una falla después de que otra ya se guardó, el mensaje dice qué quedó guardado
     * (la pantalla vuelve a leer todo). Los textos de la tienda se mandan sobre el contenido más reciente del servidor, no sobre el que se
     * leyó al abrir: esa ruta REEMPLAZA todo y así no se pisa un cambio hecho desde el panel mientras tanto.
     */
    suspend fun guardarMarca(orgId: String, propiaId: String?, original: MarcaLeida, forma: FormaDeMarca): CambiosDeMarca {
        val q = consultaDeOrganizacion(propiaId, orgId)
        val cambios = cambiosDeMarca(original, forma)
        val hechos = mutableListOf<String>()
        try {
            cuerpoDeFicha(original.ficha, forma)?.let {
                api.patch("organization/${enc(orgId)}", it)
                hechos += "los datos de la organización"
            }
            cuerpoDeTema(original.tema, forma)?.let {
                api.post("admin/branding$q", it)
                hechos += "la marca"
            }
            if (cambios.contenido) {
                val fresco = parseContenidoDeTienda(api.get("admin/site-content$q"))
                api.post("admin/site-content$q", cuerpoDeContenido(fresco, forma))
                hechos += "los textos de la tienda"
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (hechos.isEmpty()) throw e
            throw ApiException(e.code, "Se guardó ${hechos.joinToString(" y ")}, pero lo demás no: ${e.message}")
        }
        return cambios
    }

    // ── Artistas (siempre los de la organización del token) ──

    suspend fun artistas(): List<ArtistaAdmin> = parseArtistasAdmin(api.get("artists"))

    /** Sube la foto de un artista o el logo y devuelve la ruta que se guarda en su ficha. `uso`: «artista» o «logo». */
    suspend fun subirImagen(uso: String, imagen: ImagenEnBase64): String =
        JSONObject(api.post("admin/media/images", imagen.aJson().put("use", uso))).getString("url")

    /** Devuelve el id del artista nuevo. Sin reintento de red: repetir el alta crearía dos. */
    suspend fun crearArtista(forma: FormaDeArtista): String =
        JSONObject(api.post("artists", cuerpoDeArtistaNuevo(forma), sinReintentoDeRed = true)).optString("id")

    suspend fun editarArtista(original: ArtistaAdmin, forma: FormaDeArtista) {
        val cuerpo = cuerpoDeArtistaEditado(original, forma) ?: return
        api.patch("artists/${enc(original.id)}", cuerpo)
    }

    /** Solo uno sin eventos; con eventos el servidor responde 409 con quién lo tiene. */
    suspend fun borrarArtista(id: String) {
        api.delete("artists/${enc(id)}")
    }

    // ── Promotores de un evento ──

    suspend fun promotores(eventoId: String): List<PromotorDeEvento> =
        parsePromotoresDeEvento(api.get("events/${enc(eventoId)}/promoters"))

    /**
     * Da el acceso (y crea la cuenta si no existía). La contraseña vuelve UNA vez: una segunda llamada ya no la trae, por eso nada de
     * reintentos automáticos de red ni de 503. Con un fallo dudoso hay que mirar la lista y, si ya está, pedir una contraseña nueva.
     */
    suspend fun darAcceso(eventoId: String, forma: FormaDePromotor): AccesoDePromotor =
        parseAccesoDePromotor(
            api.post("events/${enc(eventoId)}/promoters", cuerpoDePromotor(forma), reintentar503 = false, sinReintentoDeRed = true),
        )

    /** Contraseña nueva (la vieja deja de servir). Sale una sola vez; mismo cuidado que `darAcceso`. */
    suspend fun contrasenaNueva(eventoId: String, userId: String): AccesoDePromotor =
        parseAccesoDePromotor(
            api.post("events/${enc(eventoId)}/promoters/${enc(userId)}/password", JSONObject(), reintentar503 = false, sinReintentoDeRed = true),
        )

    /** Le quita este evento; sin más eventos su cuenta se apaga (y vuelve a encenderse si le dan otro). */
    suspend fun quitarAcceso(eventoId: String, userId: String) {
        api.delete("events/${enc(eventoId)}/promoters/${enc(userId)}")
    }

    // ── Abonos ──

    suspend fun abonos(orgId: String): List<AbonoAdmin> = parseAbonosAdmin(api.get(rutaDeAbonos(orgId)))

    /** Sin reintento de red: repetir el alta con el mismo enlace falla en el servidor con un error feo. */
    suspend fun crearAbono(orgId: String, forma: FormaDeAbono) {
        api.post(rutaDeAbonos(orgId), cuerpoDeAbonoNuevo(forma), sinReintentoDeRed = true)
    }

    suspend fun editarAbono(orgId: String, original: AbonoAdmin, forma: FormaDeAbono) {
        val cuerpo = cuerpoDeAbonoEditado(original, forma) ?: return
        api.patch("${rutaDeAbonos(orgId)}/${enc(original.id)}", cuerpo)
    }

    /** Pausar o reanudar la venta de un abono; lo ya vendido no cambia. */
    suspend fun ponerAbonoActivo(orgId: String, id: String, activo: Boolean) {
        api.patch("${rutaDeAbonos(orgId)}/${enc(id)}", cuerpoDeAbonoActivo(activo))
    }

    // ── Membresías ──

    suspend fun planes(orgId: String): List<PlanDeMembresia> = parsePlanesDeMembresia(api.get("${rutaDeMembresias(orgId)}/plans"))

    suspend fun metricasDeMembresias(orgId: String): MetricasDeMembresias =
        parseMetricasDeMembresias(api.get("${rutaDeMembresias(orgId)}/metrics"))

    suspend fun crearPlan(orgId: String, forma: FormaDePlan) {
        api.post("${rutaDeMembresias(orgId)}/plans", cuerpoDePlan(forma), sinReintentoDeRed = true)
    }

    /** Registra el alta de un socio con cuenta existente; NO cobra (deja constancia de un cobro hecho por fuera). */
    suspend fun darDeAltaSocio(orgId: String, forma: FormaDeSocio) {
        api.post("${rutaDeMembresias(orgId)}/members", cuerpoDeSocio(forma), sinReintentoDeRed = true)
    }
}
