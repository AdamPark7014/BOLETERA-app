package mx.boletera.mobile.ui.admin.organizacion

import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.ui.v4.LocalV4
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.DestinoDeOrganizacion
import mx.boletera.mobile.data.OrganizacionElegible
import mx.boletera.mobile.data.destinosDeOrganizacion
import mx.boletera.mobile.data.organizacionDeTrabajo
import mx.boletera.mobile.data.puedeElegirOrganizacion
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.ANCHO_MAXIMO_CONTENIDO_DP
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.SelectorDeOrganizacion
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.barrasYTeclado
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.v4Desplazable
import mx.boletera.mobile.ui.v4.V4BarraAdmin

/**
 * Las pantallas de «Mi organización» (M-ADMIN-3: marca y tienda, artistas, promotores, abonos y membresías) a pantalla completa, encima
 * del Admin. Se abre desde una fila de Perfil › Mi organización y vuelve ahí. Solo se abre lo que el rol puede usar; el API vuelve a revisar.
 *
 * La plataforma (SUPER_ADMIN) puede mirar otra organización en marca y abonos (siguen a `?organizationId=` o a la ruta); artistas y promotores
 * se resuelven con la organización del token y por eso no la siguen: ahí el selector no sale.
 */
@Composable
internal fun OrganizacionEnAdmin(
    admin: AdminApi,
    destino: DestinoDeOrganizacion,
    rol: String?,
    propiaId: String?,
    propiaNombre: String?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    var orgElegida by rememberSaveable { mutableStateOf<String?>(null) }
    val sigueLaElegida = destino == DestinoDeOrganizacion.MARCA || destino == DestinoDeOrganizacion.ABONOS
    val puedeOrg = puedeElegirOrganizacion(rol) && sigueLaElegida
    val organizaciones = rememberCarga("organizaciones", 0L, alSinSesion, activa = puedeOrg, recordar = true) { admin.negocio.organizaciones() }
    val lista: List<OrganizacionElegible> = (organizaciones.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    // Elegir la propia equivale a no elegir nada: el API ya la usa.
    val orgApi = orgElegida?.takeIf { it != propiaId && sigueLaElegida }
    val orgTrabajo = organizacionDeTrabajo(propiaId, orgApi)
    val orgNombre = if (orgApi != null) lista.firstOrNull { it.id == orgApi }?.nombre else propiaNombre
    val permitido = remember(rol, propiaId, orgApi) { destino in destinosDeOrganizacion(rol, propiaId, orgApi) }

    // Un `pointerInput` vacío para que los toques no se cuelen a la pantalla que queda debajo.
    Box(Modifier.fillMaxSize().v4FondoDeModulo(LocalV4.current.bg).pointerInput(Unit) {}.barrasYTeclado()) {
        BackHandler { onCerrar() }
        if (!permitido || orgTrabajo == null) {
            PantallaDeOrganizacion(destino.titulo, orgNombre, onCerrar) {
                Texto("Tu cuenta no puede usar esta pantalla.", color = piel.tintaSuave)
            }
        } else {
            val selector: (@Composable () -> Unit)? = if (puedeOrg) {
                {
                    FilaDeChips {
                        SelectorDeOrganizacion(
                            organizaciones = lista,
                            elegidaId = orgElegida,
                            propiaId = propiaId,
                            propiaNombre = propiaNombre,
                            onElegir = { orgElegida = it },
                            subtituloDeLaHoja = "Lo que verás y cambiarás es de la organización que elijas",
                        )
                    }
                }
            } else null
            when (destino) {
                DestinoDeOrganizacion.MARCA -> MarcaPantalla(
                    api = admin.organizacion,
                    orgId = orgTrabajo,
                    propiaId = propiaId,
                    orgNombre = orgNombre,
                    selector = selector,
                    alSinSesion = alSinSesion,
                    onCerrar = onCerrar,
                )
                DestinoDeOrganizacion.ARTISTAS -> ArtistasPantalla(
                    api = admin.organizacion,
                    rol = rol,
                    orgNombre = orgNombre,
                    alSinSesion = alSinSesion,
                    onCerrar = onCerrar,
                )
                DestinoDeOrganizacion.PROMOTORES -> PromotoresPantalla(
                    admin = admin,
                    orgNombre = orgNombre,
                    alSinSesion = alSinSesion,
                    onCerrar = onCerrar,
                )
                DestinoDeOrganizacion.ABONOS -> AbonosPantalla(
                    admin = admin,
                    rol = rol,
                    orgId = orgTrabajo,
                    propiaId = propiaId,
                    orgNombre = orgNombre,
                    selector = selector,
                    alSinSesion = alSinSesion,
                    onCerrar = onCerrar,
                )
            }
        }
    }
}

/** El ícono de la fila de Perfil de cada destino (cada uno con el suyo, no todos iguales). */
@Composable
internal fun iconoDeDestino(d: DestinoDeOrganizacion) = when (d) {
    DestinoDeOrganizacion.MARCA -> Ph.Palette
    DestinoDeOrganizacion.ARTISTAS -> Ph.MicrophoneStage
    DestinoDeOrganizacion.PROMOTORES -> Ph.UserGear
    DestinoDeOrganizacion.ABONOS -> Ph.Ticket
}

/**
 * El marco común: título con flecha, y debajo el contenido que se desplaza, centrado y con ancho máximo (en una tableta no queda
 * una sola columna de 1,400 px). `pie` queda fijo abajo, a la vista aunque el contenido se desplace (el «Guardar»).
 */
@Composable
internal fun PantallaDeOrganizacion(
    titulo: String,
    subtitulo: String?,
    onAtras: () -> Unit,
    pie: (@Composable () -> Unit)? = null,
    contenido: @Composable () -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        // El título va en la misma columna centrada que el contenido: en tableta quedaba solo en la orilla izquierda.
        V4BarraAdmin(titulo, Modifier.widthIn(max = ANCHO_MAXIMO_CONTENIDO_DP.dp).align(Alignment.CenterHorizontally), subtitulo = subtitulo, onAtras = onAtras)
        // El aire va fuera de lo que se desliza: al bajar, el contenido ya no se pega al subtítulo.
        Box(Modifier.weight(1f).fillMaxWidth().padding(top = Esp.S), contentAlignment = Alignment.TopCenter) {
            Column(
                Modifier
                    .widthIn(max = ANCHO_MAXIMO_CONTENIDO_DP.dp)
                    .fillMaxSize()
                    .v4Desplazable()
                    .padding(horizontal = V4Dim.Pad)
                    .padding(bottom = Esp.S),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                contenido()
            }
        }
        if (pie != null) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                Column(
                    Modifier.widthIn(max = ANCHO_MAXIMO_CONTENIDO_DP.dp).fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.S),
                    verticalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    pie()
                }
            }
        }
    }
}
