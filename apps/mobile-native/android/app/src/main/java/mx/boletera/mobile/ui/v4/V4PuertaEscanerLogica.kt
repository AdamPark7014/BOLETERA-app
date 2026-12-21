package mx.boletera.mobile.ui.v4

/**
 * Las cuatro formas del escáner de la Puerta (diseño 95 y SISTEMA.md, «Tablet y teléfono acostado»). Solo decide la presentación:
 * la lectura, el veredicto y el trabajo sin conexión no dependen de esto.
 *
 * - `RETRATO`: teléfono vertical. Cámara a sangre, marco centrado y, abajo, el aviso, Entrada | Salida y los cinco controles.
 * - `TABLET_VERTICAL`: lo mismo con el marco de 440 dp y todo lo de abajo centrado en una columna, DEBAJO del boleto que se lee.
 * - `TABLET_HORIZONTAL`: marco de 360 dp, el aviso y Entrada | Salida justo bajo él y los cinco controles en una columna a la derecha.
 * - `TELEFONO_ACOSTADO`: marco de 190 dp, Entrada | Salida abajo a la izquierda y los cinco controles en una columna a la derecha.
 */
enum class EsquemaDeEscaner { RETRATO, TABLET_VERTICAL, TABLET_HORIZONTAL, TELEFONO_ACOSTADO }

/** Tableta: el lado menor llega a 600 dp. Acostado: más ancho que alto. Un cuadrado cuenta como vertical. */
fun esquemaDeEscaner(anchoDp: Int, altoDp: Int): EsquemaDeEscaner {
    val tableta = minOf(anchoDp, altoDp) >= 600
    return when {
        anchoDp > altoDp -> if (tableta) EsquemaDeEscaner.TABLET_HORIZONTAL else EsquemaDeEscaner.TELEFONO_ACOSTADO
        tableta -> EsquemaDeEscaner.TABLET_VERTICAL
        else -> EsquemaDeEscaner.RETRATO
    }
}

/** El lado máximo (dp) del marco de lectura cuadrado de cada esquema; el retrato lo da el ancho disponible, con este tope. */
fun topeDelMarcoDeLectura(esquema: EsquemaDeEscaner, topeBase: Int = 480): Int = when (esquema) {
    EsquemaDeEscaner.TABLET_VERTICAL -> 440
    EsquemaDeEscaner.TABLET_HORIZONTAL -> 360
    EsquemaDeEscaner.TELEFONO_ACOSTADO -> 190
    EsquemaDeEscaner.RETRATO -> topeBase
}

/** Con el teléfono acostado o en tableta horizontal los controles forman una columna a la derecha. */
val EsquemaDeEscaner.controlesEnColumna: Boolean
    get() = this == EsquemaDeEscaner.TABLET_HORIZONTAL || this == EsquemaDeEscaner.TELEFONO_ACOSTADO
