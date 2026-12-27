package mx.boletera.mobile.data

/*
 * Cuando el recinto en 3D no abre (sin WebGL, el sistema mata el WebView, la página no contesta o la escena tarda), la ficha pasa
 * sola al plano y lo dice en una frase. Nunca queda un rectángulo negro esperando. Aquí vive la decisión, sin pantalla, para probarla.
 */

/**
 * Segundos que el 3D puede tardar en dibujar su primer cuadro antes de dejarle el plano a la persona (el visor aguanta 30 y es mucho).
 * Seis, por orden del 21-12-2026: contados solo con la pantalla a la vista; mientras tanto se ve el plano, nunca un hueco negro.
 */
const val SEGUNDOS_MAXIMOS_DE_CARGA_3D = 6

data class AvisoDeCaida3D(
    val titulo: String,
    val detalle: String,
    /** `false` cuando volver a intentarlo no sirve (el teléfono no puede dibujar el 3D). */
    val puedeReintentar: Boolean,
)

/**
 * El mensaje de cada causa. `codigo` es el del visor: `sin-webgl`, `tiempo`, `sin-puente`, `proceso-perdido`, `contexto-perdido`,
 * `render`, `datos`, `json`, o `carga-lenta` (el tope de arriba, que cuenta la ficha y no el visor).
 */
fun avisoDeCaida3D(codigo: String?): AvisoDeCaida3D = when (codigo) {
    "sin-webgl" -> AvisoDeCaida3D(
        "Este ${Aparato.nombre} no abre el 3D",
        "No puede dibujar el recinto en 3D. Te dejamos el plano, que funciona igual.",
        puedeReintentar = false,
    )
    "tiempo", "sin-puente", "carga-lenta" -> AvisoDeCaida3D(
        "El 3D tardó demasiado",
        "Te dejamos el plano para que no esperes. Puedes probar el 3D otra vez.",
        puedeReintentar = true,
    )
    "proceso-perdido", "contexto-perdido" -> AvisoDeCaida3D(
        "El ${Aparato.nombre} cerró el 3D",
        "Lo hizo para liberar memoria. Te dejamos el plano; puedes probar el 3D otra vez.",
        puedeReintentar = true,
    )
    else -> AvisoDeCaida3D(
        "No pudimos abrir el 3D",
        "Te dejamos el plano, que funciona igual. Puedes probar el 3D otra vez.",
        puedeReintentar = true,
    )
}

/** ¿Ya pasó el tope sin que el 3D dibujara su primer cuadro? (`cargando` = el visor sigue en fase de carga, y la escena no está pausada.) */
fun cargaDel3DSeAlargo(segundosCargando: Long, cargando: Boolean, pausado: Boolean): Boolean =
    cargando && !pausado && segundosCargando >= SEGUNDOS_MAXIMOS_DE_CARGA_3D
