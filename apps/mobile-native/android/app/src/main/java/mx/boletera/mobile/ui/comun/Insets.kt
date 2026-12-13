package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

/*
 * La app dibuja de borde a borde (enableEdgeToEdge en MainActivity): el contenido pasa por
 * debajo de la barra de estado y de la de navegación, y cada pantalla decide qué respetar.
 *
 *  1. Pantalla dentro de un Scaffold (admin, promotor, taquilla, comprador):
 *     el Scaffold ya reparte las barras en `pad`. Usa
 *         Modifier.padding(pad).consumeWindowInsets(pad)
 *     y, si la pantalla tiene campos de texto, agrega `.soloTeclado()` al final.
 *  2. Pantalla a pantalla completa SIN Scaffold (formularios, cámara, hojas): `.barrasDelSistema()`
 *     en la raíz, o `.barrasYTeclado()` si tiene campos de texto.
 *  3. Una imagen o héroe que debe llegar hasta arriba: no pongas nada en esa pieza y
 *     deja que el título use `.statusBarsPadding()` por su cuenta.
 *
 * El orden importa: primero las barras y al final el teclado. Compose descuenta lo que ya
 * se respetó, así el teclado no suma la barra de navegación dos veces.
 */

/** Barra de estado arriba y barra de navegación abajo. Para raíces sin Scaffold. */
fun Modifier.barrasDelSistema(): Modifier = this.statusBarsPadding().navigationBarsPadding()

/** Igual que `barrasDelSistema()` y además sube con el teclado. Para formularios. */
fun Modifier.barrasYTeclado(): Modifier = this.statusBarsPadding().navigationBarsPadding().imePadding()

/** Solo el teclado. Para el contenido de un Scaffold después de `consumeWindowInsets(pad)`. */
fun Modifier.soloTeclado(): Modifier = this.imePadding()

/** `true` mientras el teclado está abierto. Sirve para compactar encabezados. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun tecladoVisible(): Boolean = WindowInsets.isImeVisible
