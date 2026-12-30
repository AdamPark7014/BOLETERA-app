package mx.boletera.mobile.data

import org.json.JSONObject
import java.net.URLEncoder

/**
 * Las llamadas de M-EVENTOS: crear, editar, publicar, duplicar y cancelar eventos. El API decide qué roles pasan
 * (el Promotor no entra por aquí: su cuenta solo usa las rutas de «promoter»); un 403 se explica en pantalla.
 * Las tres rutas de IA tardan más que el resto (leer un cartel, redactar, dibujar un póster): llevan plazo largo.
 */
class AdminEventosApi(private val api: ApiClient) {

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    // ── Recintos ──

    suspend fun recintos(): List<RecintoOpcion> = parseRecintosParaElegir(api.get("admin/venues"))

    /** Las zonas del plano con sus lugares, sin las butacas (la vista corta). */
    suspend fun planoParaPrecios(recintoId: String): PlanoParaPrecios =
        parsePlanoParaPrecios(api.get("venues/${enc(recintoId)}/layout?view=summary"), recintoId)

    // ── Crear ──

    /** La IA lee el texto (y el cartel) y arma el borrador. No guarda nada. */
    suspend fun borradorConIa(texto: String, cartel: ImagenEnBase64?): BorradorDeEvento =
        parseBorrador(api.post("events/ai/draft", cuerpoDeBorradorIa(texto, cartel), tiempoLargo = true))

    /** Crea el evento en BORRADOR con todas sus zonas (nunca a la venta). Con `cartel`, ese cartel es el arte. */
    suspend fun crear(borrador: BorradorDeEvento, cartel: ImagenEnBase64? = null): EventoCreado =
        parseCreacion(api.post("events/ai/create", cuerpoParaCrear(borrador, cartel), tiempoLargo = true, reintentar503 = false, sinReintentoDeRed = true))

    /** Rehace el arte (póster 3:4 y portada). Sin imagen lo dibuja con la tipografía de la marca. */
    suspend fun rehacerPoster(eventoId: String, cartel: ImagenEnBase64? = null, foto: ImagenEnBase64? = null): ResultadoDePoster =
        parseResultadoDePoster(api.post("events/ai/${enc(eventoId)}/poster", cuerpoDePoster(cartel, foto), tiempoLargo = true, reintentar503 = false, sinReintentoDeRed = true))

    /** El arte que quedó armado (siete tamaños, crédito y punto focal). Null si el evento todavía no lo tiene. */
    suspend fun arteDelEvento(eventoId: String): ArteEvento? = parseArteDeEventoAdmin(api.get("events/${enc(eventoId)}/artwork"))

    // ── Editar ──

    suspend fun evento(id: String): EventoEditable = parseEventoEditable(api.get("events/manage/${enc(id)}/hub"))

    /** Guarda solo lo que viene en `cuerpo` (una sección). */
    suspend fun guardar(id: String, cuerpo: JSONObject) {
        api.patch("events/manage/${enc(id)}", cuerpo)
    }

    suspend fun guardarZona(eventoId: String, zonaId: String, cuerpo: JSONObject) {
        api.put("events/manage/${enc(eventoId)}/offers/${enc(zonaId)}", cuerpo)
    }

    // ── Fases de venta ──

    suspend fun fases(eventoId: String): FasesDeVenta = parseFases(api.get("events/manage/${enc(eventoId)}/sale-phases"))

    suspend fun crearFase(eventoId: String, cuerpo: JSONObject) {
        api.post("events/manage/${enc(eventoId)}/sale-phases", cuerpo, reintentar503 = false, sinReintentoDeRed = true)
    }

    suspend fun cambiarFase(eventoId: String, faseId: String, cuerpo: JSONObject) {
        api.put("events/manage/${enc(eventoId)}/sale-phases/${enc(faseId)}", cuerpo)
    }

    suspend fun quitarFase(eventoId: String, faseId: String) {
        api.delete("events/manage/${enc(eventoId)}/sale-phases/${enc(faseId)}")
    }

    // ── Publicar ──

    suspend fun listaDePublicacion(eventoId: String): ListaDePublicacion =
        parseListaDePublicacion(api.get("events/manage/${enc(eventoId)}/publish-validation"))

    /** Iguala el cupo del evento a las butacas del mapa. */
    suspend fun igualarAforo(eventoId: String) {
        api.post("events/manage/${enc(eventoId)}/sync-capacity", JSONObject())
    }

    suspend fun guardarCanales(eventoId: String, canales: CanalesDeVenta) {
        api.put("events/manage/${enc(eventoId)}/channels", cuerpoDeCanales(canales))
    }

    /** Publica el evento. Si falta algo el servidor responde 400 y su cuerpo trae `blockers` (ver [bloqueosDeUnRechazo]). */
    suspend fun publicar(eventoId: String): EventoPublicado = parseEventoPublicado(api.post("events/${enc(eventoId)}/publish"))

    // ── Varias fechas (ver FechasDeEvento.kt) ──

    suspend fun serie(serieId: String): SerieDeFechas = parseSerieDeFechas(api.get("events/schedule/series/${enc(serieId)}"))

    /** Convierte un evento suelto en uno con varias fechas; si ya lo era, devuelve la misma serie. */
    suspend fun serieDesdeEvento(eventoId: String): String =
        parseIdDeSerie(api.post("events/schedule/series/from-event", JSONObject().put("eventId", eventoId)))

    suspend fun agregarFechas(serieId: String, cuerpo: JSONObject): SerieDeFechas =
        parseFechasAgregadas(api.post("events/schedule/series/${enc(serieId)}/dates", cuerpo, tiempoLargo = true, reintentar503 = false, sinReintentoDeRed = true))

    suspend fun guardarFecha(serieId: String, eventoId: String, cuerpo: JSONObject) {
        api.patch("events/schedule/series/${enc(serieId)}/dates/${enc(eventoId)}", cuerpo)
    }

    suspend fun separarFecha(serieId: String, eventoId: String) {
        api.post("events/schedule/series/${enc(serieId)}/dates/${enc(eventoId)}/detach", JSONObject())
    }

    suspend fun quitarFecha(serieId: String, eventoId: String) {
        api.delete("events/schedule/series/${enc(serieId)}/dates/${enc(eventoId)}")
    }

    /** Mueve una fecha con compras y avisa por correo a cada comprador; devuelve a cuántos. No se reintenta: repetirlo avisa dos veces. */
    suspend fun reprogramar(eventoId: String, cuerpo: JSONObject): Int =
        parseAvisados(api.post("payments/events/${enc(eventoId)}/reschedule", cuerpo, reintentar503 = false, sinReintentoDeRed = true))

    // ── Duplicar y cancelar ──

    // Crear, duplicar, cancelar y crear fases/tipos NO se reintentan solos si se corta la conexión: el servidor pudo haberlos hecho y
    // repetirlos crearía otro evento, otra copia o cobraría dos veces (el aviso manda a revisar la lista antes de repetir).

    /** Copia el evento a un borrador con fecha nueva; devuelve el id de la copia. */
    suspend fun duplicar(eventoId: String, cuerpo: JSONObject): String =
        parseIdDeRespuesta(api.post("events/manage/${enc(eventoId)}/duplicate", cuerpo, reintentar503 = false, sinReintentoDeRed = true))

    /** Calcula el impacto de cancelar (`dryRun`): no mueve dinero. */
    suspend fun proyectarCancelacion(eventoId: String, motivo: String, imputable: Boolean, justificacion: String): ProyeccionDeCancelacion =
        parseProyeccionDeCancelacion(api.post("payments/events/${enc(eventoId)}/cancel", cuerpoDeCancelacion(motivo, imputable, justificacion, dryRun = true)))

    /** Cancela de verdad y reembolsa cada orden pagada. Irreversible: solo después de la confirmación fuerte. */
    suspend fun cancelar(eventoId: String, motivo: String, imputable: Boolean, justificacion: String): ResultadoDeCancelacion =
        parseResultadoDeCancelacion(api.post("payments/events/${enc(eventoId)}/cancel", cuerpoDeCancelacion(motivo, imputable, justificacion, dryRun = false), reintentar503 = false, sinReintentoDeRed = true))

    // ── Artistas ──

    suspend fun catalogoDeArtistas(): List<ArtistaDeCatalogo> = parseArtistas(api.get("artists"))

    suspend fun artistasDelEvento(eventoId: String): List<ArtistaDelEvento> =
        parseArtistasDelEvento(api.get("events/manage/${enc(eventoId)}/artists"))

    suspend fun fijarArtistas(eventoId: String, lista: List<ArtistaDelEvento>): List<ArtistaDelEvento> =
        parseArtistasDelEvento(api.put("events/manage/${enc(eventoId)}/artists", cuerpoDeArtistas(lista)))

    // ── Tipos de comprador ──

    suspend fun tiposDeComprador(eventoId: String): List<TipoDeComprador> =
        parseTiposDeComprador(api.get("events/manage/${enc(eventoId)}/buyer-types"))

    suspend fun crearTipo(eventoId: String, t: TipoParaGuardar) {
        api.post("events/manage/${enc(eventoId)}/buyer-types", cuerpoDeTipo(t), reintentar503 = false, sinReintentoDeRed = true)
    }

    suspend fun cambiarTipo(eventoId: String, tipoId: String, t: TipoParaGuardar) {
        api.patch("events/manage/${enc(eventoId)}/buyer-types/${enc(tipoId)}", cuerpoDeTipo(t))
    }

    suspend fun borrarTipo(eventoId: String, tipoId: String) {
        api.delete("events/manage/${enc(eventoId)}/buyer-types/${enc(tipoId)}")
    }
}
