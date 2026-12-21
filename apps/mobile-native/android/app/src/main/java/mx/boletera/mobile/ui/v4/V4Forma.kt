package mx.boletera.mobile.ui.v4

import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.comun.Ventana
import mx.boletera.mobile.ui.comun.ventana

/**
 * Las cuatro formas de pantalla del diseño v4 (SISTEMA.md «Tablet y teléfono acostado»): el corte de tableta es el de siempre
 * (lado menor ≥ 600 dp, `ReglasVentana`), y el teléfono acostado es la pantalla con ancho > alto que no es tableta.
 * Teléfono vertical = lo de siempre; las otras tres cambian el reparto de la pantalla, no los textos ni las reglas.
 */
enum class V4Forma {
    TELEFONO,

    /** 844 × 390: la isla queda a la izquierda (60 dp de hueco) y el riel se aparta. */
    TELEFONO_H,

    /** 820 × 1180: una sola columna, centrada, a 704 dp como máximo. */
    TABLET_V,

    /** 1180 × 820: dos paneles, el plano o el QR mandan. */
    TABLET_H;

    /** ¿Va el riel lateral en lugar de la barra de abajo? */
    val conRiel: Boolean get() = this != TELEFONO

    /** ¿Se reparte en columnas (el ancho sobra y el alto no)? */
    val acostada: Boolean get() = this == TELEFONO_H || this == TABLET_H

    val esTableta: Boolean get() = this == TABLET_V || this == TABLET_H

    companion object {
        /** La forma de una ventana dada (se prueba en la JVM sin Compose). */
        fun de(v: Ventana): V4Forma = when {
            v.esTableta && v.apaisado -> TABLET_H
            v.esTableta -> TABLET_V
            v.apaisado && v.anchoDp >= 560 -> TELEFONO_H
            else -> TELEFONO
        }

        /** Máximo de la columna única en tableta vertical (SISTEMA.md §2). */
        val ANCHO_TABLET_V: Dp = 704.dp

        /** Máximo del contenido en cualquier pantalla ancha (`Adaptable.AnchoContenido`). */
        val ANCHO_CONTENIDO: Dp = 1040.dp
    }
}

/** La forma de la pantalla en la que se está dibujando. */
@Composable
fun v4Forma(): V4Forma = V4Forma.de(ventana())

/** El ancho de la columna de lectura: 560 dp en teléfono y 704 en tableta (SISTEMA.md §2). Para `V4Tema(ancho = …)`. */
@Composable
/** «este teléfono» en un teléfono y «este aparato» en una tableta: el texto no se equivoca de aparato. */
@Composable
fun v4EsteAparato(): String = if (v4Forma().esTableta) "este aparato" else "este teléfono"

fun v4AnchoDeLectura(): Dp = if (v4Forma().esTableta) V4Forma.ANCHO_TABLET_V else V4Dim.AnchoLectura
