package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.CuentaDeAcceso
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HiloAbierto
import mx.boletera.mobile.data.HiloDeSala
import mx.boletera.mobile.data.MensajeDeHilo
import mx.boletera.mobile.data.PromotorSalaApi
import mx.boletera.mobile.data.SalaDelEvento
import mx.boletera.mobile.data.SalaLogica
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.ChipFiltro
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.Etiquetita
import mx.boletera.mobile.ui.admin.EstadoVacio
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.eventos.CampoDeTextoLargo
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Renglones
import mx.boletera.mobile.ui.v4.V4Tarjeta

/*
 * «Sala» y «Accesos» del promotor en el teléfono: vista mínima con los tokens de hoy y la lógica fuera (`data/PromotorSala.kt`).
 * Lo que se porta y lo que no está en el encabezado de ese archivo. Quedan en hojas (Perfil › Con Black Ticket), no en pestañas:
 * el promotor en la puerta usa Ventas y Entradas; esto es para escribirle al equipo y cortar un acceso perdido.
 */

private const val REFRESCO_SALA_MS = 20_000L
private const val REFRESCO_HILO_MS = 12_000L

private sealed interface VistaDeSala {
    data object Lista : VistaDeSala
    data object Nuevo : VistaDeSala
    data class Hilo(val id: String) : VistaDeSala
}

/** Los hilos de soporte de un evento. Con un solo evento abre directo; con varios, primero se elige cuál. */
@Composable
internal fun HojaSala(
    api: PromotorSalaApi,
    eventos: List<EventoLista>,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    var eventoId by rememberSaveable { mutableStateOf(eventos.singleOrNull()?.id) }
    val evento = eventos.firstOrNull { it.id == eventoId }
    var vista by remember(eventoId) { mutableStateOf<VistaDeSala>(VistaDeSala.Lista) }
    var textoNuevo by remember(eventoId) { mutableStateOf("") }
    HojaDeGestion(
        titulo = "Sala",
        subtitulo = evento?.titulo,
        onCerrar = onCerrar,
        conCambios = vista is VistaDeSala.Nuevo && textoNuevo.isNotBlank(),
    ) {
        if (evento == null) {
            ElegirEventoDeSala(eventos) { eventoId = it }
        } else {
            SalaDeEvento(
                api = api,
                evento = evento,
                vista = vista,
                alCambiarVista = { vista = it },
                textoNuevo = textoNuevo,
                alCambiarTextoNuevo = { textoNuevo = it },
                alCambiarEvento = if (eventos.size > 1) ({ eventoId = null }) else null,
                alSinSesion = alSinSesion,
            )
        }
    }
}

@Composable
private fun ElegirEventoDeSala(eventos: List<EventoLista>, alElegir: (String) -> Unit) {
    val piel = LocalPiel.current
    if (eventos.isEmpty()) {
        Texto("Todavía no tienes eventos: la sala se abre por evento.", color = piel.tintaSuave)
        return
    }
    Texto("¿De qué evento es la conversación?", tam = 14.sp, color = piel.tintaSuave)
    // Con su arte, igual que «Elige un evento» de Ventas: se reconoce de un vistazo.
    eventos.forEach { e ->
        val detalle = listOfNotNull(FormatoEquipo.fechaEvento24ConZona(e.empieza, e.zona).takeIf { it.isNotBlank() }, e.sede).joinToString(" · ")
        V4Tarjeta(
            Modifier.fillMaxWidth(),
            onClick = { alElegir(e.id) },
            etiquetaDeToque = "Abrir la sala de este evento",
            relleno = PaddingValues(12.dp),
        ) {
            Row(Modifier.heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                PosterDeEvento(e.imagen, e.titulo, e.empieza, ancho = 48.dp, conFecha = false, zona = e.zona)
                Spacer(Modifier.width(Esp.M))
                Column(Modifier.weight(1f)) {
                    Texto(e.titulo, peso = FontWeight.SemiBold, maxLineas = 2)
                    if (detalle.isNotBlank()) V4Renglones(detalle, color = piel.tintaSuave, style = V4Letra.Label.copy(fontWeight = FontWeight.Normal))
                }
            }
        }
    }
}

@Composable
private fun SalaDeEvento(
    api: PromotorSalaApi,
    evento: EventoLista,
    vista: VistaDeSala,
    alCambiarVista: (VistaDeSala) -> Unit,
    textoNuevo: String,
    alCambiarTextoNuevo: (String) -> Unit,
    alCambiarEvento: (() -> Unit)?,
    alSinSesion: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("sala-${evento.id}", REFRESCO_SALA_MS, alSinSesion) { api.sala(evento.id) }
    val accion = rememberAccionEnHoja(alSinSesion, evento.id)
    CargaVista(
        carga = carga,
        alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
        esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(180.dp), RoundedCornerShape(Radio.Tarjeta)) },
    ) { sala ->
        when (val v = vista) {
            VistaDeSala.Lista -> ListaDeHilos(
                sala = sala,
                alAbrir = { alCambiarVista(VistaDeSala.Hilo(it)) },
                alNuevo = { accion.limpiar(); alCambiarVista(VistaDeSala.Nuevo) },
                alCambiarEvento = alCambiarEvento,
            )
            VistaDeSala.Nuevo -> NuevoHilo(
                texto = textoNuevo,
                alCambiarTexto = alCambiarTextoNuevo,
                accion = accion,
                alVolver = { accion.limpiar(); alCambiarVista(VistaDeSala.Lista) },
                alAbrir = {
                    alcance.launch {
                        var creado: HiloAbierto? = null
                        val bien = accion.correr { creado = api.abrirHilo(sala.eventoId.ifBlank { evento.id }, textoNuevo, sala.comparticiones) }
                        val hilo = creado
                        if (bien && hilo != null) {
                            alCambiarTextoNuevo("")
                            carga.cargar()
                            alCambiarVista(VistaDeSala.Hilo(hilo.hilo.id))
                        }
                    }
                },
            )
            is VistaDeSala.Hilo -> ConversacionDeHilo(
                api = api,
                hiloId = v.id,
                alVolver = { alcance.launch { carga.cargar() }; alCambiarVista(VistaDeSala.Lista) },
                alSinSesion = alSinSesion,
            )
        }
    }
}

@Composable
private fun ListaDeHilos(
    sala: SalaDelEvento,
    alAbrir: (String) -> Unit,
    alNuevo: () -> Unit,
    alCambiarEvento: (() -> Unit)?,
) {
    val piel = LocalPiel.current
    var resueltas by rememberSaveable { mutableStateOf(false) }
    val hilos = SalaLogica.hilosVisibles(sala.hilos, resueltas)
    Texto(SalaLogica.resumenDeSala(sala.resumen), tam = 14.sp, color = piel.tintaSuave)
    FilaDeChips(envolver = true) {
        ChipFiltro("Abiertas", activo = !resueltas, onClick = { resueltas = false })
        ChipFiltro("Resueltas", activo = resueltas, onClick = { resueltas = true })
    }
    if (hilos.isEmpty()) {
        EstadoVacio(
            icono = Ph.ChatCircle,
            titulo = if (resueltas) SalaLogica.SIN_RESUELTOS else SalaLogica.SIN_HILOS,
            frase = if (resueltas) "Las que se cierren aparecen aquí." else SalaLogica.SIN_HILOS_TEXTO,
            modulo = "soporte",
        )
    } else {
        GrupoBT(filas = hilos.map { h -> filaDeHilo(h, alAbrir) })
    }
    if (sala.puedeAbrirHilos) BotonBT("Nueva conversación", alNuevo, icono = Ph.Plus)
    if (alCambiarEvento != null) BotonBT("Otro evento", alCambiarEvento, estilo = EstiloBoton.Texto)
}

@Composable
private fun filaDeHilo(h: HiloDeSala, alAbrir: (String) -> Unit): DatosFila {
    val detalle = listOf(
        SalaLogica.etiquetaDeTema(h.tema),
        SalaLogica.etiquetaDePrioridad(h.prioridad),
        h.responsable?.let { "Con $it" }.orEmpty(),
        FormatoEquipo.fechaHora24(h.ultimoMensaje),
    ).filter { it.isNotBlank() }.joinToString(" · ")
    return DatosFila(
        titulo = h.titulo.ifBlank { "Conversación" },
        icono = Ph.ChatCircle,
        subtitulo = detalle.ifBlank { null },
        valor = if (h.teToca) "Te toca" else null,
        onClick = { alAbrir(h.id) },
    )
}

@Composable
private fun NuevoHilo(
    texto: String,
    alCambiarTexto: (String) -> Unit,
    accion: mx.boletera.mobile.ui.admin.AccionEnHoja,
    alVolver: () -> Unit,
    alAbrir: () -> Unit,
) {
    val piel = LocalPiel.current
    Texto("Cuéntanos qué necesitas. El equipo de Black Ticket te contesta en esta misma conversación.", tam = 14.sp, color = piel.tintaSuave)
    CampoDeTextoLargo(
        valor = texto,
        onCambio = alCambiarTexto,
        etiqueta = "¿Qué necesitas?",
        lineasMinimas = 4,
        maximoDeLetras = SalaLogica.TEXTO_MAXIMO,
    )
    MensajesDeAccion(accion)
    BotonBT(
        "Abrir conversación",
        alAbrir,
        habilitado = SalaLogica.puedeEnviar(texto) && !accion.trabajando,
        cargando = accion.trabajando,
    )
    BotonBT("Volver a la lista", alVolver, estilo = EstiloBoton.Texto)
}

@Composable
private fun ConversacionDeHilo(
    api: PromotorSalaApi,
    hiloId: String,
    alVolver: () -> Unit,
    alSinSesion: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("hilo-$hiloId", REFRESCO_HILO_MS, alSinSesion) { api.hilo(hiloId) }
    val accion = rememberAccionEnHoja(alSinSesion, hiloId)
    var respuesta by remember(hiloId) { mutableStateOf("") }
    CargaVista(
        carga = carga,
        alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
        esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(220.dp), RoundedCornerShape(Radio.Tarjeta)) },
    ) { abierto ->
        val h = abierto.hilo
        Texto(h.titulo.ifBlank { "Conversación" }, tam = 20.sp, peso = FontWeight.SemiBold)
        FilaDeChips(envolver = true) {
            Etiquetita(if (h.resuelto) "Resuelto" else if (h.estado == "EN_ATENCION") "En atención" else "Abierto", if (h.resuelto) piel.exito else piel.acento)
            SalaLogica.etiquetaDePrioridad(h.prioridad).takeIf { it.isNotBlank() }?.let { Etiquetita(it, piel.aviso) }
            SalaLogica.etiquetaDeTema(h.tema).takeIf { it.isNotBlank() }?.let { Etiquetita(it, piel.tintaSuave) }
        }
        abierto.mensajes.filter { !it.interno }.forEach { m -> BurbujaDeMensaje(m) }
        MensajesDeAccion(accion)
        if (abierto.puedeResponder) {
            CampoDeTextoLargo(
                valor = respuesta,
                onCambio = { respuesta = it },
                etiqueta = "Tu respuesta",
                lineasMinimas = 2,
                lineasMaximas = 6,
                maximoDeLetras = SalaLogica.TEXTO_MAXIMO,
            )
            BotonBT(
                "Enviar",
                {
                    alcance.launch {
                        if (accion.correr { api.responder(hiloId, respuesta) }) {
                            respuesta = ""
                            carga.cargar()
                        }
                    }
                },
                habilitado = SalaLogica.puedeEnviar(respuesta) && !accion.trabajando,
                cargando = accion.trabajando,
            )
        } else {
            Texto("Esta conversación ya no admite respuestas.", tam = 14.sp, color = piel.tintaSuave)
        }
        if (abierto.puedeCambiarEstado) {
            BotonBT(
                if (h.resuelto) "Reabrir" else "Marcar resuelto",
                {
                    alcance.launch {
                        if (accion.correr { api.marcarResuelto(hiloId, !h.resuelto) }) carga.cargar()
                    }
                },
                estilo = EstiloBoton.Secundario,
                habilitado = !accion.trabajando,
            )
        }
        BotonBT("Volver a la lista", alVolver, estilo = EstiloBoton.Texto)
    }
}

@Composable
private fun BurbujaDeMensaje(m: MensajeDeHilo) {
    val piel = LocalPiel.current
    val cuando = m.creado.takeIf { it.isNotBlank() }?.let { FormatoEquipo.fechaHora24(it) }.orEmpty()
    if (!SalaLogica.esMensajeDePersona(m)) {
        // Avisos del sistema o de la IA: una línea gris, no un globo de conversación.
        Texto(listOf(m.texto, cuando).filter { it.isNotBlank() }.joinToString(" · "), tam = 13.sp, color = piel.tintaSuave)
        return
    }
    // Como en cualquier chat: lo tuyo a la derecha y lo de Black Ticket a la izquierda, cada globo del ancho de su texto.
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Box(
        Modifier.fillMaxWidth().padding(start = if (m.mio) 48.dp else 0.dp, end = if (m.mio) 0.dp else 48.dp),
        contentAlignment = if (m.mio) Alignment.CenterEnd else Alignment.CenterStart,
    ) {
        Column(
            Modifier
                .background(if (m.mio) piel.acento.copy(alpha = 0.12f) else piel.superficie, forma)
                .padding(Esp.M),
            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
        ) {
            V4Renglones(
                listOf(SalaLogica.autorDe(m), cuando).filter { it.isNotBlank() }.joinToString(" · "),
                color = piel.tintaSuave,
                style = V4Letra.Label.copy(fontWeight = FontWeight.Normal),
            )
            Texto(m.texto)
        }
    }
}

// ───────────────────────── Accesos ─────────────────────────

/** Las cuentas de la organización por sucursal: deshabilitar o habilitar y pedir contraseña nueva. Sin ver contraseñas ni crear. */
@Composable
internal fun HojaAccesos(
    api: PromotorSalaApi,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("accesos-mios", 0L, alSinSesion) { api.cuentas() }
    val accion = rememberAccionEnHoja(alSinSesion)
    var consulta by remember { mutableStateOf("") }
    var apagando by remember { mutableStateOf<CuentaDeAcceso?>(null) }
    var reiniciando by remember { mutableStateOf<CuentaDeAcceso?>(null) }

    HojaDeGestion("Accesos", "Sucursales y contraseñas", onCerrar) {
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(220.dp), RoundedCornerShape(Radio.Tarjeta)) },
        ) { cuentas ->
            if (cuentas.isEmpty()) {
                EstadoVacio(icono = Ph.Key, titulo = SalaLogica.SIN_CUENTAS, frase = SalaLogica.SIN_CUENTAS_TEXTO, modulo = "equipo")
                return@CargaVista
            }
            val apagadas = cuentas.count { !it.activa }
            Texto(
                "${cuentas.size} ${if (cuentas.size == 1) "cuenta" else "cuentas"}" + if (apagadas > 0) " · $apagadas deshabilitada${if (apagadas == 1) "" else "s"}" else "",
                tam = 14.sp,
                color = piel.tintaSuave,
            )
            CampoBT(consulta, { consulta = it }, "Buscar sucursal o usuario", relleno = false, iconoInicial = Ph.MagnifyingGlass)
            MensajesDeAccion(accion)
            val grupos = SalaLogica.cuentasPorSucursal(cuentas, consulta)
            if (grupos.isEmpty()) Texto("Ninguna cuenta coincide con esa búsqueda.", color = piel.tintaSuave)
            grupos.forEach { (sucursal, filas) ->
                Texto(sucursal, peso = FontWeight.SemiBold, color = piel.tintaSuave)
                filas.forEach { c ->
                    TarjetaDeCuenta(
                        c = c,
                        trabajando = accion.trabajando,
                        alContrasena = { reiniciando = c },
                        alActivar = {
                            if (c.activa) apagando = c
                            else alcance.launch {
                                if (accion.correr(SalaLogica.avisoDeActiva(c, true)) { api.cambiarActiva(c.id, true) }) carga.cargar()
                            }
                        },
                    )
                }
            }
        }
    }

    apagando?.let { c ->
        ConfirmacionBT(
            titulo = "¿Deshabilitar a ${c.nombre}?",
            mensaje = "Ya no podrá entrar a la app ni a la web. Su historial se conserva y la puedes habilitar otra vez.",
            textoAccion = "Sí, deshabilitar",
            peligro = true,
            onConfirmar = {
                apagando = null
                alcance.launch {
                    if (accion.correr(SalaLogica.avisoDeActiva(c, false)) { api.cambiarActiva(c.id, false) }) carga.cargar()
                }
            },
            onCancelar = { apagando = null },
        )
    }
    reiniciando?.let { c ->
        ConfirmacionBT(
            titulo = SalaLogica.preguntaDeContrasena(c),
            mensaje = SalaLogica.detalleDeContrasena(c),
            textoAccion = SalaLogica.textoDeContrasena(c),
            peligro = c.clase == "PUNTO",
            onConfirmar = {
                reiniciando = null
                alcance.launch {
                    var respuesta: mx.boletera.mobile.data.ContrasenaNueva? = null
                    val bien = accion.correr { respuesta = api.contrasenaNueva(c.id) }
                    val r = respuesta
                    if (bien && r != null) {
                        accion.aviso = SalaLogica.avisoDeContrasena(c, r)
                        carga.cargar()
                    }
                }
            },
            onCancelar = { reiniciando = null },
        )
    }
}

@Composable
private fun TarjetaDeCuenta(
    c: CuentaDeAcceso,
    trabajando: Boolean,
    alContrasena: () -> Unit,
    alActivar: () -> Unit,
) {
    val piel = LocalPiel.current
    Carta {
        Texto(c.nombre, peso = FontWeight.SemiBold)
        Texto(SalaLogica.etiquetaDeCuenta(c), tam = 14.sp, color = if (c.activa) piel.tintaSuave else piel.peligro)
        val quien = c.correo ?: c.usuario
        if (quien.isNotBlank()) Texto(quien, tam = 14.sp, color = piel.tintaSuave, maxLineas = 1)
        Texto(
            c.ultimoAcceso?.let { "Entró ${FormatoEquipo.fechaHora24(it)}" } ?: "Todavía no entra",
            tam = 13.sp,
            color = piel.tintaSuave,
        )
        BotonBT(SalaLogica.textoDeContrasena(c), alContrasena, estilo = EstiloBoton.Secundario, habilitado = !trabajando)
        BotonBT(
            if (c.activa) "Deshabilitar" else "Habilitar",
            alActivar,
            estilo = if (c.activa) EstiloBoton.Texto else EstiloBoton.Primario,
            peligro = c.activa,
            habilitado = !trabajando,
        )
    }
}
