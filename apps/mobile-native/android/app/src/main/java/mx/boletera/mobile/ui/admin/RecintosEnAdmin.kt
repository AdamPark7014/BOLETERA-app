package mx.boletera.mobile.ui.admin

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.ui.recintos.RecintosRaiz
import mx.boletera.mobile.ui.v4.V4BarrasDelSistema
import mx.boletera.mobile.ui.v4.V4Negro
import mx.boletera.mobile.ui.visor3d.DatosVisor3D
import mx.boletera.mobile.ui.visor3d.Visor3D
import mx.boletera.mobile.ui.visor3d.calidadDelTelefono

/**
 * «Recintos y mapas» encima del Admin, a pantalla completa (tapa la barra de abajo), con el visor 3D del mapa que se está viendo.
 * Se abre desde el Perfil, desde crear un evento y desde editarlo; al cerrar, quien lo abrió vuelve justo donde estaba.
 *
 * Sobre «atrás»: el de esta pantalla se registra ANTES de `RecintosRaiz` y del visor; así el editor y el visor, que se registran después,
 * mandan mientras estén abiertos, y cuando no hay ninguno este cierra Recintos. El mapa en JSON puede pesar varios MB: por eso vive en
 * `remember` y no en `rememberSaveable` (un `Bundle` no lo aguantaría).
 */
@Composable
internal fun RecintosEnAdmin(
    api: ApiClient,
    session: SessionStore,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    var visor by remember { mutableStateOf<Pair<String, String>?>(null) }
    // Un `pointerInput` vacío para que los toques no se cuelen a la pantalla que queda debajo.
    Box(Modifier.fillMaxSize().pointerInput(Unit) {}) {
        BackHandler { onCerrar() }
        RecintosRaiz(
            api = api,
            session = session,
            onCerrar = onCerrar,
            onSesionVencida = alSinSesion,
            onVer3D = { _, nombre, mapaJson -> visor = nombre to mapaJson },
        )
        visor?.let { (_, json) ->
            BackHandler { visor = null }
            // El visor pinta de borde a borde: sin esto sus botones de arriba quedaban debajo de la barra de estado y los de
            // abajo debajo de la barra de gestos. La sala es oscura: el margen y los íconos de la barra también, para que no quede una franja clara.
            V4BarrasDelSistema(oscuro = true)
            Box(Modifier.fillMaxSize().background(V4Negro).statusBarsPadding().navigationBarsPadding()) {
                val contexto = LocalContext.current
                Visor3D(
                    // Estilo realista por el interruptor único (`EstiloVisor3D.REALISTA`) y calidad según el teléfono.
                    datos = remember(json) { DatosVisor3D(seatMapJson = json, calidad = calidadDelTelefono(contexto)) },
                    modifier = Modifier.fillMaxSize(),
                    alVerPlano = { visor = null },
                )
            }
        }
    }
}
