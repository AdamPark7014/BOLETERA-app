package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita

/*
 * Título grande que se pliega (SISTEMA-V2 «Boletos»): el título de 32 va como primer renglón de la lista y se desplaza con
 * ella; al subir, entra en la barra un título chico de 17 con un filete debajo. La barra solo guarda el estado de la lista:
 * no hay animaciones propias, el movimiento es el del dedo.
 */

/** Cuánto desplazamiento, en dp, tarda el título grande en esconderse del todo. */
private const val DESPLAZAMIENTO_PARA_PLEGAR_DP = 44

/** 0 = título grande a la vista; 1 = plegado (ya salió del todo). Se relee solo al desplazar. */
@Composable
fun fraccionDePliegue(lista: LazyListState): State<Float> {
    val umbralPx = with(LocalDensity.current) { DESPLAZAMIENTO_PARA_PLEGAR_DP.dp.toPx() }
    return remember(lista, umbralPx) {
        derivedStateOf {
            if (lista.firstVisibleItemIndex > 0) 1f else (lista.firstVisibleItemScrollOffset / umbralPx).coerceIn(0f, 1f)
        }
    }
}

/**
 * La barra de arriba: acciones a la derecha y, a la izquierda, el título chico que aparece al plegarse el grande.
 * `compacto` (pantalla baja, teléfono acostado) la achica a 48 dp.
 */
@Composable
fun BarraPlegable(
    titulo: String,
    pliegue: State<Float>,
    modifier: Modifier = Modifier,
    compacto: Boolean = false,
    acciones: @Composable RowScope.() -> Unit = {},
) {
    Box(modifier.fillMaxWidth().background(Marca.Fondo).statusBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().height(if (compacto) 48.dp else 56.dp).padding(start = Adaptable.Margen, end = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                titulo,
                style = Tipo.Subtitulo.seminegrita(),
                color = Marca.Tinta,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).alpha(pliegue.value).semantics { heading() },
            )
            acciones()
        }
        Spacer(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .height(1.dp)
                .alpha(pliegue.value)
                .background(Marca.Borde),
        )
    }
}

/** El título grande: primer renglón de la lista; se desvanece mientras sube a la barra. */
@Composable
fun TituloGrande(titulo: String, pliegue: State<Float>, modifier: Modifier = Modifier) {
    Text(
        titulo,
        style = Tipo.Titulo,
        color = Marca.Tinta,
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = Adaptable.Margen)
            .alpha(1f - pliegue.value)
            .semantics { heading() },
    )
}
