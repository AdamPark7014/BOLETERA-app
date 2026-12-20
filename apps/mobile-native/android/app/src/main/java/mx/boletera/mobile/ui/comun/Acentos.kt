package mx.boletera.mobile.ui.comun

import androidx.compose.ui.graphics.Color
import mx.boletera.mobile.ui.BtModulos

/**
 * Los seis acentos de los círculos de ícono del comprador (filas de Perfil, Ajustes, Mis compras, Transferencias, Datos y
 * seguridad): salen de `BtModulos` (fuente: `bt-mobile.tokens.json`), no de colores escritos a mano. Se toma la variante
 * Marfil de cada matiz en los DOS temas porque es la que aguanta el glifo blanco (≥ 4.5:1); la de Noche es pastel y se
 * deja para los avatares, donde la inicial va en tinta oscura.
 */
object AcentoBT {
    val Dorado: Color = BtModulos.Oro.marfil
    val Azul: Color = BtModulos.Azul.marfil
    val Verde: Color = BtModulos.Verde.marfil
    val Violeta: Color = BtModulos.Violeta.marfil
    val Coral: Color = BtModulos.Coral.marfil
    val Turquesa: Color = BtModulos.Turquesa.marfil

    /** Seis tonos sobrios para el avatar; `AvatarBT` elige tinta clara u oscura según el fondo. */
    val Avatares: List<Color> = listOf(
        BtModulos.Oro, BtModulos.Azul, BtModulos.Verde, BtModulos.Violeta, BtModulos.Coral, BtModulos.Turquesa,
    ).map { it.noche }
}

/** Color estable de avatar: `semilla` es un entero cualquiera (hash del nombre o del correo). */
fun colorDeAvatar(semilla: Int): Color = AcentoBT.Avatares[(semilla and Int.MAX_VALUE) % AcentoBT.Avatares.size]
