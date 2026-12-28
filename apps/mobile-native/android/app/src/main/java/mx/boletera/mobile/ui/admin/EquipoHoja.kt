package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminOperacionApi
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.EQUIPO_SOLO_LECTURA
import mx.boletera.mobile.data.InvitacionEquipo
import mx.boletera.mobile.data.MiembroEquipo
import mx.boletera.mobile.data.correoDeInvitacionValido
import mx.boletera.mobile.data.etiquetaRolDeEquipo
import mx.boletera.mobile.data.mensajeDeInvitacion
import mx.boletera.mobile.data.motivoSinCambiarMiembro
import mx.boletera.mobile.data.puedeGestionarEquipo
import mx.boletera.mobile.data.rolesQueSePuedenInvitar
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.v4.v4MatizDeRol
import mx.boletera.mobile.ui.v4.v4ModuloDeRol
import mx.boletera.mobile.ui.comun.Ph

private sealed interface VistaDeEquipo {
    data object Lista : VistaDeEquipo
    data object Invitar : VistaDeEquipo
    data class Persona(val id: String) : VistaDeEquipo
}

/**
 * El equipo de la organización (M9): quién está, quién está invitado y quién está dado de baja. Se invita con correo y
 * rol (sin contraseña: la persona crea la suya al registrarse con ese correo). Dar de baja no borra a nadie: la persona
 * ya no entra y se puede dar de alta otra vez. Las mismas reglas del API dicen a quién se puede tocar.
 */
@Composable
internal fun HojaEquipo(
    ops: AdminOperacionApi,
    organizacion: String?,
    rolActor: String?,
    idActor: String?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val org = organizacion.orEmpty()
    val carga = rememberCarga("equipo-$org", 0L, alSinSesion, recordar = true) { ops.equipo(org) to ops.invitaciones(org) }
    val accion = rememberAccionEnHoja(alSinSesion, org)
    var vista by remember { mutableStateOf<VistaDeEquipo>(VistaDeEquipo.Lista) }
    // Quien solo mira (gerente de recinto) no ve acciones que el API le negaría con 403.
    val gestiona = puedeGestionarEquipo(rolActor)
    // El correo escrito vive aquí arriba para que cerrar la hoja a medias pregunte antes de tirarlo.
    var correoNuevo by remember { mutableStateOf("") }

    val conPie = gestiona && organizacion != null && vista == VistaDeEquipo.Lista
    HojaDeGestion(
        "Equipo", null, onCerrar,
        conCambios = vista == VistaDeEquipo.Invitar && correoNuevo.isNotBlank(),
        // Fijo abajo: con un equipo largo no hay que llegar al final para invitar.
        fija = if (!conPie) null else ({
            BotonBT("Invitar a una persona", { accion.limpiar(); vista = VistaDeEquipo.Invitar }, icono = Ph.Plus)
        }),
    ) {
        if (organizacion == null) {
            Texto("Tu cuenta no tiene una organización: no hay equipo que mostrar.", color = piel.tintaSuave)
            return@HojaDeGestion
        }
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(220.dp), RoundedCornerShape(16.dp)) },
        ) { (equipo, invitaciones) ->
            when (val v = vista) {
                VistaDeEquipo.Lista -> ListaDeEquipo(
                    equipo, invitaciones, accion, gestiona,
                    onPersona = { accion.limpiar(); vista = VistaDeEquipo.Persona(it) },
                    onRevocar = { id ->
                        alcance.launch { if (accion.correr("Invitación cancelada.") { ops.revocarInvitacion(id) }) carga.cargar() }
                    },
                )
                VistaDeEquipo.Invitar -> FormularioDeInvitacion(
                    rolActor = rolActor,
                    accion = accion,
                    correo = correoNuevo,
                    alCambiarCorreo = { correoNuevo = it },
                    onVolver = { accion.limpiar(); correoNuevo = ""; vista = VistaDeEquipo.Lista },
                    onInvitar = { correo, rol ->
                        alcance.launch {
                            var enviada = false
                            val bien = accion.correr { enviada = ops.invitar(org, correo, rol) }
                            if (bien) {
                                accion.aviso = mensajeDeInvitacion(correo, rol, enviada)
                                correoNuevo = ""
                                carga.cargar()
                                vista = VistaDeEquipo.Lista
                            }
                        }
                    },
                )
                is VistaDeEquipo.Persona -> {
                    val m = equipo.firstOrNull { it.id == v.id }
                    if (m == null) {
                        ListaDeEquipo(equipo, invitaciones, accion, gestiona, { vista = VistaDeEquipo.Persona(it) }, {})
                    } else {
                        DetalleDePersona(
                            m = m,
                            motivo = if (gestiona) motivoSinCambiarMiembro(rolActor, idActor, m) else EQUIPO_SOLO_LECTURA,
                            accion = accion,
                            onVolver = { accion.limpiar(); vista = VistaDeEquipo.Lista },
                            onCambiar = { activo ->
                                alcance.launch {
                                    val listo = if (activo) "${m.nombre} está dado de alta." else "${m.nombre} ya no puede entrar."
                                    if (accion.correr(listo) { ops.cambiarActivo(org, m.id, activo) }) carga.cargar()
                                }
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ListaDeEquipo(
    equipo: List<MiembroEquipo>,
    invitaciones: List<InvitacionEquipo>,
    accion: AccionEnHoja,
    gestiona: Boolean,
    onPersona: (String) -> Unit,
    onRevocar: (String) -> Unit,
) {
    val piel = LocalPiel.current
    var revocando by remember { mutableStateOf<InvitacionEquipo?>(null) }
    val activos = equipo.filter { it.activo }
    val baja = equipo.filter { !it.activo }
    if (equipo.isEmpty()) Texto("Todavía no hay nadie en el equipo.", color = piel.tintaSuave)
    V4GrupoAdmin(
        titulo = if (activos.isEmpty()) null else "Activos · ${activos.size}",
        filas = activos.map { filaDePersona(it, onPersona) },
    )
    V4GrupoAdmin(
        titulo = if (invitaciones.isEmpty()) null else "Invitaciones pendientes · ${invitaciones.size}",
        filas = invitaciones.map { inv ->
            DatosFila(
                titulo = inv.correo,
                icono = Ph.EnvelopeSimple,
                subtitulo = etiquetaRolDeEquipo(inv.rol) + (inv.vence?.let { " · vence ${FormatoEquipo.fechaEvento24(it)}" } ?: ""),
                // Solo quien gestiona puede cancelar una invitación: a quien solo mira, la fila no le abre nada.
                chevron = gestiona,
                onClick = if (gestiona) ({ revocando = inv }) else null,
            )
        },
    )
    V4GrupoAdmin(
        titulo = if (baja.isEmpty()) null else "Dados de baja · ${baja.size}",
        filas = baja.map { filaDePersona(it, onPersona) },
    )
    MensajesDeAccion(accion)
    if (!gestiona) Texto(EQUIPO_SOLO_LECTURA, tam = 14.sp, color = piel.tintaSuave)
    revocando?.let { inv ->
        ConfirmacionBT(
            titulo = "¿Cancelar la invitación de ${inv.correo}?",
            mensaje = "Esa persona ya no podrá entrar con ese correo al equipo. Si te equivocaste, la invitas otra vez.",
            textoAccion = "Sí, cancelar la invitación",
            peligro = true,
            onConfirmar = { revocando = null; onRevocar(inv.id) },
            onCancelar = { revocando = null },
        )
    }
}

@Composable
private fun filaDePersona(m: MiembroEquipo, onPersona: (String) -> Unit) = DatosFila(
    titulo = m.nombre,
    // Las iniciales en un círculo del color de su rol: cinco personas ya no comparten el mismo dibujo.
    iniciales = inicialesDe(m.nombre, m.correo),
    matiz = v4MatizDeRol(m.rol),
    moduloDeIniciales = v4ModuloDeRol(m.rol).takeIf { m.activo },
    subtitulo = etiquetaRolDeEquipo(m.rol),
    valor = if (!m.activo) "Baja" else null,
    onClick = { onPersona(m.id) },
)

@Composable
private fun DetalleDePersona(
    m: MiembroEquipo,
    motivo: String?,
    accion: AccionEnHoja,
    onVolver: () -> Unit,
    onCambiar: (Boolean) -> Unit,
) {
    val piel = LocalPiel.current
    var confirmando by remember(m.id) { mutableStateOf(false) }
    Cifra(m.nombre, 24.sp, piel.tinta, maxLineas = 2, peso = FontWeight.SemiBold)
    Carta {
        FilaDato("Rol", etiquetaRolDeEquipo(m.rol))
        FilaDato("Correo", m.correo)
        FilaDato("Estado", if (m.activo) "Activo" else "Dado de baja", colorValor = if (m.activo) piel.exito else piel.tintaSuave)
        FilaDato("Último acceso", m.ultimoAcceso?.let { FormatoEquipo.fechaHora24(it) } ?: "Nunca ha entrado")
    }
    MensajesDeAccion(accion)
    if (motivo != null) {
        Texto(motivo, tam = 14.sp, color = piel.tintaSuave)
    } else if (m.activo) {
        BotonBT("Dar de baja", { confirmando = true }, peligro = true, icono = Ph.Prohibit, habilitado = !accion.trabajando, cargando = accion.trabajando)
    } else {
        BotonBT("Dar de alta otra vez", { onCambiar(true) }, habilitado = !accion.trabajando, cargando = accion.trabajando)
    }
    BotonBT("Volver al equipo", onVolver, estilo = EstiloBoton.Texto)
    if (confirmando) {
        ConfirmacionBT(
            titulo = "¿Dar de baja a ${m.nombre}?",
            mensaje = "Ya no podrá entrar a la app ni a la web. Su historial se conserva y puedes darla de alta otra vez cuando quieras.",
            textoAccion = "Sí, dar de baja",
            peligro = true,
            onConfirmar = { confirmando = false; onCambiar(false) },
            onCancelar = { confirmando = false },
        )
    }
}

@Composable
private fun FormularioDeInvitacion(
    rolActor: String?,
    accion: AccionEnHoja,
    correo: String,
    alCambiarCorreo: (String) -> Unit,
    onVolver: () -> Unit,
    onInvitar: (String, String) -> Unit,
) {
    val piel = LocalPiel.current
    val roles = rolesQueSePuedenInvitar(rolActor)
    var rol by remember { mutableStateOf(roles.firstOrNull().orEmpty()) }
    var intentado by remember { mutableStateOf(false) }
    Cifra("Invitar a una persona", 24.sp, piel.tinta, peso = FontWeight.SemiBold)
    CampoBT(
        correo, alCambiarCorreo, "Correo",
        error = if (intentado && !correoDeInvitacionValido(correo)) "Escribe un correo completo, como nombre@empresa.com." else null,
        ayuda = "Sin contraseña: la persona crea la suya al registrarse con este correo.",
        teclado = KeyboardOptions(keyboardType = KeyboardType.Email),
        relleno = false,
    )
    Texto("Puede hacer", tam = 14.sp, color = piel.tintaSuave)
    FilaDeChips(envolver = true) {
        roles.forEach { r -> ChipFiltro(etiquetaRolDeEquipo(r), activo = rol == r, onClick = { rol = r }) }
    }
    MensajesDeAccion(accion)
    BotonBT(
        "Guardar invitación",
        {
            intentado = true
            if (correoDeInvitacionValido(correo) && rol.isNotBlank()) onInvitar(correo.trim().lowercase(), rol)
        },
        habilitado = rol.isNotBlank() && !accion.trabajando,
        cargando = accion.trabajando,
    )
    BotonBT("Cancelar", onVolver, estilo = EstiloBoton.Texto)
}
