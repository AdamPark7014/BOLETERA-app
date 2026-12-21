package mx.boletera.mobile.ui.recintos

import android.content.Context
import android.content.ContextWrapper
import android.net.ConnectivityManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.RecintosApi
import mx.boletera.mobile.data.RecintosHttp
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.ui.comun.barrasYTeclado
import mx.boletera.mobile.ui.comun.ventana
import mx.boletera.mobile.ui.v4.V4Tema
import java.io.File
import java.util.UUID

/**
 * Recintos y mapas, para el administrador y el super administrador: lista, crear recinto, armar el mapa (plantilla, IA o plano),
 * editarlo con la IA, publicarlo y bloquear lugares. Es pantalla completa y maneja SUS PROPIOS márgenes del sistema
 * (barra de estado, de navegación y teclado): no la metas dentro de otro Scaffold con padding. Va dentro de `TemaDePerfil(Perfil.ADMIN)`.
 *
 * @param onCerrar sale de Recintos (flecha de la lista). `null` = la lista no lleva flecha (cuando es una pestaña).
 * @param onSesionVencida un 401 que no se pudo renovar: el anfitrión cierra la sesión.
 * @param onVer3D abre el visor 3D con el mapa que se ve en pantalla (`mapaJson` ya incluye lo que aún no se guarda).
 *   `null` = todavía no está conectado y la opción «Ver en 3D» no se muestra.
 */
@Composable
fun RecintosRaiz(
    api: ApiClient,
    session: SessionStore,
    onCerrar: (() -> Unit)?,
    onSesionVencida: () -> Unit,
    modifier: Modifier = Modifier,
    onVer3D: ((recintoId: String, nombre: String, mapaJson: String) -> Unit)? = null,
) {
    val ctx = LocalContext.current
    val app = remember(ctx) { ctx.applicationContext }
    val svc = remember(api, session) { RecintosApi(RecintosHttp(api, session)) }
    val cache = remember(app) { SiluetasCache(File(app.cacheDir, "recintos")) }
    // La última lista que se vio, guardada por cuenta: sin señal, Recintos abre con ella y lo dice (maqueta 130).
    val usuario = remember(session) { session.userId().orEmpty() }
    val guardada = remember(app, usuario) { ListaGuardada(File(File(app.cacheDir, "recintos"), "lista-${usuario.hashCode().toUInt()}.json")) }
    val sinCosto = remember(app) { { redSinCosto(app) } }

    // Cada visita a Recintos y cada apertura de un editor tienen su propio ViewModel: nada queda pegado de otra cuenta ni de otro mapa.
    val visita = rememberSaveable { UUID.randomUUID().toString() }
    var apertura by rememberSaveable { mutableIntStateOf(0) }
    var editorId by rememberSaveable { mutableStateOf<String?>(null) }
    var editorNombre by rememberSaveable { mutableStateOf("") }
    var creando by rememberSaveable { mutableStateOf(false) }
    // La ficha del recinto abierta y por dónde entró el editor (mapa, 3D o bloquear lugares).
    var fichaId by rememberSaveable { mutableStateOf<String?>(null) }
    var inicioEditor by rememberSaveable { mutableStateOf(InicioDelEditor.MAPA.name) }
    val v = ventana()
    val ancha = v.dosPaneles || v.telefonoApaisado

    val lista: RecintosVM = viewModel(key = "recintos-lista-$visita", factory = viewModelFactory { initializer { RecintosVM(svc, cache, sinCosto, guardada) } })
    val actividad = remember(ctx) { ctx.buscarActividad() }
    val editorVivo = remember { arrayOfNulls<EditorVM>(1) }
    DisposableEffect(Unit) {
        onDispose {
            // Al girar la pantalla la actividad se recrea y el editor debe seguir intacto; al salir de verdad, se suelta el mapa.
            if (actividad?.isChangingConfigurations != true) editorVivo[0]?.liberar()
        }
    }

    BackHandler(enabled = creando && editorId == null) { creando = false }
    // En el teléfono de pie la ficha es una pantalla: «atrás» vuelve a la lista. En pantalla ancha no es un nivel aparte.
    BackHandler(enabled = !ancha && fichaId != null && editorId == null && !creando) { fichaId = null }

    V4Tema(modifier.fillMaxSize(), columna = false) {
      Box(Modifier.fillMaxSize().barrasYTeclado()) {
        val id = editorId
        when {
            id != null -> {
                val editor: EditorVM = viewModel(
                    key = "recinto-editor-$visita-$apertura",
                    factory = viewModelFactory { initializer { EditorVM(svc, cache, id, editorNombre, lista::siluetaNueva) } },
                )
                editorVivo[0] = editor
                EditorMapa(
                    vm = editor,
                    onAtras = {
                        editor.liberar()
                        editorVivo[0] = null
                        editorId = null
                        lista.cargar()
                    },
                    onVer3D = onVer3D,
                    onSesionVencida = onSesionVencida,
                    inicio = InicioDelEditor.valueOf(inicioEditor),
                )
            }
            creando -> CrearRecinto(
                vm = lista,
                onAtras = { creando = false },
                onCreado = { nuevoId, nombre ->
                    creando = false
                    editorNombre = nombre
                    apertura += 1
                    fichaId = nuevoId
                    inicioEditor = InicioDelEditor.MAPA.name
                    editorId = nuevoId
                },
            )
            else -> ListaRecintos(
                vm = lista,
                fichaId = fichaId,
                onFicha = { fichaId = it },
                onEditar = { r, inicio ->
                    editorNombre = r.nombre
                    apertura += 1
                    fichaId = r.id
                    inicioEditor = inicio.name
                    editorId = r.id
                },
                onCrear = { creando = true },
                onCerrar = onCerrar,
                onSesionVencida = onSesionVencida,
                con3D = onVer3D != null,
            )
        }
      }
    }
}

/** ¿Hay una red que no cobra por dato (Wi-Fi, ethernet)? Solo con ella se bajan solas las miniaturas (cada mapa pesa hasta 7 MB). */
private fun redSinCosto(ctx: Context): Boolean {
    val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return false
    return cm.activeNetwork != null && !cm.isActiveNetworkMetered
}

private fun Context.buscarActividad(): android.app.Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is android.app.Activity) return c
        c = c.baseContext
    }
    return null
}
