package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.ArregloDePublicacion
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.v4.V4EditarEventoPantalla
import mx.boletera.mobile.ui.v4.V4FechasPantalla
import mx.boletera.mobile.ui.comun.AvisoBT

/** Cada hoja que se puede abrir de un evento. El detalle abre esta pantalla directo en la que toca (publicar, duplicar, cancelar). */
internal enum class SeccionDeEdicion { DATOS, FECHAS, HORARIOS, POLITICAS, ZONAS, FASES, TIPOS, ARTISTAS, CANALES, POSTER, PUBLICAR, DUPLICAR, CANCELAR }

/**
 * Editar un evento por secciones, a pantalla completa. Arriba, quién es y en qué estado está; luego lo que falta para publicarlo;
 * y las secciones en filas de 56 dp, cada una con su hoja. Un evento cancelado o terminado solo se consulta; uno con compras no deja
 * mover el recinto ni el día de inicio. Todo lo que se guarda vuelve a leer el evento del servidor.
 */
@Composable
internal fun EditarEventoPantalla(
    api: AdminEventosApi,
    eventoId: String,
    abrirAlInicio: SeccionDeEdicion?,
    alSinSesion: () -> Unit,
    alCerrar: () -> Unit,
    alCambiar: () -> Unit,
    /** Abre otro evento aquí mismo (la copia recién hecha, otra fecha de la serie), directo en una sección si se pide. */
    alAbrirOtro: (String, SeccionDeEdicion?) -> Unit,
    onAbrirRecintos: (() -> Unit)? = null,
    /** Sube cada vez que se vuelve de Recintos: se lee otra vez el evento, su revisión de publicación y la lista de recintos. */
    refrescoDeRecintos: Int = 0,
) {
    val alcance = rememberCoroutineScope()
    var hoja by rememberSaveable { mutableStateOf(abrirAlInicio) }
    var sinPantallaDeMapas by remember { mutableStateOf(false) }
    val evento = rememberCarga("editar-$eventoId", 0L, alSinSesion) { api.evento(eventoId) }
    val publicacion = rememberCarga("estado-publicacion-$eventoId", 0L, alSinSesion) { api.listaDePublicacion(eventoId) }
    val recintos = rememberCarga("recintos", 0L, alSinSesion) { api.recintos() }

    LaunchedEffect(refrescoDeRecintos) {
        if (refrescoDeRecintos > 0) {
            recintos.cargar()
            evento.cargar()
            publicacion.cargar()
        }
    }

    val refrescar: () -> Unit = {
        alcance.launch { evento.cargar(); publicacion.cargar() }
        alCambiar()
    }
    val cerrarHoja = { hoja = null }
    val guardado = { hoja = null; refrescar() }

    val ev = (evento.estado as? EstadoCarga.Listo)?.dato
    // «Fechas» no es una hoja: ocupa toda la pantalla y «atrás» regresa a la edición.
    if (ev != null && hoja == SeccionDeEdicion.FECHAS) {
        V4FechasPantalla(
            api = api,
            ev = ev,
            alSinSesion = alSinSesion,
            onVolver = cerrarHoja,
            alCambiar = refrescar,
            alQuitarEsteEvento = alCerrar,
            onEditarFecha = { id, seccion -> if (id == ev.id) hoja = seccion else alAbrirOtro(id, seccion) },
        )
        return
    }

    // El diseño v4 (barra, tarjeta del evento, publicación y filas de colores) vive en `ui/v4/V4AdminEditar.kt`.
    V4EditarEventoPantalla(
        evento = evento,
        publicacion = publicacion,
        onAbrir = { hoja = it },
        onAbrirMapa = onAbrirRecintos,
        alCerrar = alCerrar,
    )

    if (ev != null) {
        when (hoja) {
            SeccionDeEdicion.DATOS -> HojaDatosDelEvento(api, ev, recintos, onAbrirRecintos, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.HORARIOS -> HojaHorariosDelEvento(api, ev, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.POLITICAS -> HojaPoliticasDelEvento(api, ev, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.ZONAS -> HojaZonasDelEvento(api, ev, alSinSesion, alGuardado = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.FASES -> HojaFasesDeVenta(api, ev, alSinSesion, alCambiar = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.TIPOS -> HojaTiposDeComprador(api, ev, alSinSesion, alCambiar = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.ARTISTAS -> HojaArtistasDelEvento(api, ev, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.CANALES -> HojaCanalesDeVenta(api, ev, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.POSTER -> HojaDePoster(api, ev.id, alSinSesion, alCambiar = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.PUBLICAR -> HojaPublicarEvento(
                api = api,
                ev = ev,
                alSinSesion = alSinSesion,
                alCambiar = refrescar,
                alArreglar = { arreglo ->
                    when (arreglo) {
                        ArregloDePublicacion.HORARIOS -> hoja = SeccionDeEdicion.HORARIOS
                        ArregloDePublicacion.CANALES -> hoja = SeccionDeEdicion.CANALES
                        ArregloDePublicacion.POSTER -> hoja = SeccionDeEdicion.POSTER
                        ArregloDePublicacion.ZONAS -> hoja = SeccionDeEdicion.ZONAS
                        ArregloDePublicacion.DATOS -> hoja = SeccionDeEdicion.DATOS
                        ArregloDePublicacion.MAPA -> if (onAbrirRecintos != null) { hoja = null; onAbrirRecintos() } else sinPantallaDeMapas = true
                        ArregloDePublicacion.IGUALAR_AFORO, ArregloDePublicacion.NINGUNO -> Unit
                    }
                },
                onCerrar = cerrarHoja,
            )
            SeccionDeEdicion.DUPLICAR -> HojaDuplicarEvento(api, ev, alSinSesion, alDuplicado = { nuevo -> hoja = null; alCambiar(); alAbrirOtro(nuevo, null) }, onCerrar = cerrarHoja)
            SeccionDeEdicion.CANCELAR -> HojaCancelarEvento(api, ev, alSinSesion, alCambiar = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.FECHAS, null -> Unit
        }
    }
    if (sinPantallaDeMapas) {
        AvisoBT(
            titulo = "El mapa del recinto",
            mensaje = "El mapa se crea y se publica en Recintos. Tu cuenta no tiene ese permiso: pídeselo a un administrador.",
            onEntendido = { sinPantallaDeMapas = false },
        )
    }
}
