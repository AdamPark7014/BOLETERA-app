package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.MapaRecinto

/** Qué se ve en el lugar del mapa. */
enum class FaseMapa {
    /** Se está leyendo el mapa: esqueleto con la silueta del recinto. */
    CARGANDO,
    LISTO,
    /** El evento no trae mapa: se dice y la lista de zonas sigue sirviendo. */
    SIN_MAPA,
}

/** Estado de los asientos individuales (solo se piden al acercar el mapa). */
enum class FaseAsientos { NINGUNA, CARGANDO, LISTA, SIN_SENAL }

/**
 * Todo lo que el mapa necesita de la pantalla: el mapa leído, y el estado de cada asiento cuando ya se pidió.
 * `asientos` va vacío hasta que el comprador acerca el mapa; no se piden 17,600 asientos por abrir una ficha.
 */
data class MapaUi(
    val eventId: String = "",
    val fase: FaseMapa = FaseMapa.CARGANDO,
    val mapa: MapaRecinto? = null,
    val faseAsientos: FaseAsientos = FaseAsientos.NINGUNA,
    val asientos: Map<String, EstadoAsiento> = emptyMap(),
    /**
     * El `seatMap.snapshotData` tal como llegó del API (texto): el visor 3D lo lee tal cual, sin armarlo otra vez. Null si
     * el evento no trae mapa; entonces no se ofrece el 3D.
     */
    val snapshotJson: String? = null,
) {
    companion object {
        val SinMapa = MapaUi(fase = FaseMapa.SIN_MAPA)
    }
}

/** «Centra esta zona»: se manda al mapa cuando la zona se elige desde la lista. `n` cambia en cada pedido. */
data class EnfoqueMapa(val ofertaId: String, val n: Int, val asientos: Boolean = false)
