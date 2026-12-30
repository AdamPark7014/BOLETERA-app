package mx.boletera.mobile.ui.admin.organizacion

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AccesoDePromotor
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.AdminOrganizacionApi
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormaDePromotor
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.PromotorDeEvento
import mx.boletera.mobile.data.mensajeDeAccesoDePromotor
import mx.boletera.mobile.data.ordenarPromotores
import mx.boletera.mobile.data.separarProximos
import mx.boletera.mobile.data.validarPromotor
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EstadoError
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.Etiquetita
import mx.boletera.mobile.ui.admin.FilaDato
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4Estado
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl

/**
 * Promotores: elige un evento y ve quién lo vende. Cada evento tiene su lista de accesos; dar de alta a alguien crea su cuenta de
 * promotor (o le da este evento si ya tenía una) y la contraseña se enseña UNA vez. Solo ADMIN y SUPER_ADMIN (el API lo exige).
 */
@Composable
internal fun PromotoresPantalla(
    admin: AdminApi,
    orgNombre: String?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("eventos-de-promotores", 0L, alSinSesion, recordar = true) { admin.eventos() }
    var abierto by remember { mutableStateOf<EventoLista?>(null) }
    var todosLosPasados by remember { mutableStateOf(false) }

    PantallaDeOrganizacion("Promotores", orgNombre, onCerrar) {
        when (val e = carga.estado) {
            EstadoCarga.Cargando -> Esqueleto(Modifier.fillMaxWidth().height(240.dp), RoundedCornerShape(Radio.Tarjeta))
            is EstadoCarga.Fallo -> EstadoError(e.error, alReintentar = { alcance.launch { carga.cargar() } })
            is EstadoCarga.Listo -> {
                val (proximos, pasados) = separarProximos(e.dato, System.currentTimeMillis())
                val vigentes = proximos.filter { !it.terminado }
                if (vigentes.isEmpty() && pasados.isEmpty()) {
                    V4Estado(glifo = V4Gl.Ticket, titulo = "Todavía no hay eventos", detalle = "Cada promotor se agrega a un evento.", modulo = "promotor")
                }
                if (vigentes.isNotEmpty()) FilasDeEventos("Próximos", vigentes) { abierto = it }
                if (pasados.isNotEmpty()) {
                    FilasDeEventos("Pasados", if (todosLosPasados) pasados else pasados.take(10)) { abierto = it }
                    if (!todosLosPasados && pasados.size > 10) {
                        V4Boton("Ver los ${pasados.size} pasados", { todosLosPasados = true }, estilo = V4EstiloBoton.Secundario)
                    }
                }
            }
        }
    }

    abierto?.let { ev ->
        HojaPromotoresDeEvento(admin.organizacion, ev.id, ev.titulo, alSinSesion) { abierto = null }
    }
}

@Composable
private fun FilasDeEventos(titulo: String, eventos: List<EventoLista>, onAbrir: (EventoLista) -> Unit) {
    val piel = LocalPiel.current
    Texto(titulo, tam = 20.sp, peso = FontWeight.SemiBold, modifier = Modifier.padding(top = Esp.S))
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(Radio.Tarjeta)).background(piel.superficie)) {
        eventos.forEachIndexed { i, ev ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 64.dp)
                    .clickable(role = Role.Button, onClickLabel = "Ver los promotores de ${ev.titulo}") { onAbrir(ev) }
                    .padding(horizontal = Esp.M, vertical = Esp.S),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                PosterDeEvento(ev.imagen, ev.titulo, ev.empieza, ancho = 44.dp, conFecha = false, zona = ev.zona)
                Column(Modifier.weight(1f)) {
                    Texto(ev.titulo, peso = FontWeight.SemiBold, maxLineas = 2)
                    val cuando = AdminFechaZona.fechaConNota(ev.empieza, ev.zona)
                    if (cuando.isNotBlank()) Texto(cuando, tam = 14.sp, color = piel.tintaSuave, maxLineas = 1)
                }
                androidx.compose.material3.Icon(Ph.CaretRight, contentDescription = null, tint = piel.tintaSuave)
            }
            if (i < eventos.lastIndex) Box(Modifier.fillMaxWidth().padding(start = Esp.M + 44.dp + Esp.M).height(1.dp).background(piel.borde))
        }
    }
}

private sealed interface VistaDePromotores {
    data object Lista : VistaDePromotores
    data class Alta(val relleno: PromotorDeEvento? = null) : VistaDePromotores
    data class Uno(val id: String) : VistaDePromotores
    data class Credencial(val acceso: AccesoDePromotor) : VistaDePromotores
}

/**
 * Los promotores de UN evento, en una hoja: la lista, el alta, y por persona su contraseña nueva o quitarle el evento. Se usa desde
 * Mi organización › Promotores y desde el detalle de un evento. La contraseña nunca se guarda en el teléfono: vive en pantalla
 * mientras la hoja está abierta (al cerrarla se pierde y hay que pedir una nueva).
 */
@Composable
internal fun HojaPromotoresDeEvento(
    api: AdminOrganizacionApi,
    eventoId: String,
    eventoTitulo: String,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("promotores-$eventoId", 0L, alSinSesion) { api.promotores(eventoId) }
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    var vista by remember { mutableStateOf<VistaDePromotores>(VistaDePromotores.Lista) }
    // La contraseña se muestra UNA vez. Atrás, tocar fuera, deslizar o el «Listo» de abajo la perdían sin aviso: mientras se vea y no se
    // haya copiado o compartido, esas salidas no cierran; la hoja vuelve a abrirse con el aviso (la vista queda donde estaba).
    var guardada by remember { mutableStateOf(false) }
    var avisarSalida by remember { mutableStateOf(false) }
    var reabrir by remember { mutableIntStateOf(0) }
    // El alta tiene un formulario de verdad: con algo escrito, cerrar la hoja pregunta antes de tirarlo (HojaDeGestion.conCambios).
    var altaConCambios by remember { mutableStateOf(false) }
    val alCerrar: () -> Unit = {
        if (vista is VistaDePromotores.Credencial && !guardada) {
            avisarSalida = true
            reabrir += 1
        } else {
            onCerrar()
        }
    }

    key(reabrir) { HojaDeGestion("Promotores", eventoTitulo, alCerrar, conCambios = altaConCambios && vista is VistaDePromotores.Alta) {
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(160.dp), RoundedCornerShape(Radio.Tarjeta)) },
        ) { lista ->
            val ordenada = remember(lista) { ordenarPromotores(lista) }
            when (val v = vista) {
                VistaDePromotores.Lista -> ListaDePromotores(
                    lista = ordenada,
                    onAbrir = { accion.limpiar(); vista = VistaDePromotores.Uno(it) },
                    onAlta = { accion.limpiar(); vista = VistaDePromotores.Alta() },
                )
                is VistaDePromotores.Alta -> AltaDePromotor(
                    relleno = v.relleno,
                    accion = accion,
                    alCambiar = { altaConCambios = it },
                    onCancelar = { accion.limpiar(); vista = VistaDePromotores.Lista },
                    onDarAcceso = { forma ->
                        alcance.launch {
                            var acceso: AccesoDePromotor? = null
                            val bien = accion.correr { acceso = api.darAcceso(eventoId, forma) }
                            carga.cargar()
                            acceso?.let { if (bien) vista = VistaDePromotores.Credencial(it) }
                        }
                    },
                )
                is VistaDePromotores.Uno -> {
                    val p = ordenada.firstOrNull { it.userId == v.id }
                    if (p == null) {
                        ListaDePromotores(ordenada, onAbrir = { vista = VistaDePromotores.Uno(it) }, onAlta = { vista = VistaDePromotores.Alta() })
                    } else {
                        DetalleDePromotor(
                            p = p,
                            accion = accion,
                            onVolver = { accion.limpiar(); vista = VistaDePromotores.Lista },
                            onVolverADar = { accion.limpiar(); vista = VistaDePromotores.Alta(p) },
                            onContrasena = {
                                alcance.launch {
                                    var acceso: AccesoDePromotor? = null
                                    val bien = accion.correr { acceso = api.contrasenaNueva(eventoId, p.userId) }
                                    acceso?.let { if (bien) vista = VistaDePromotores.Credencial(it) }
                                }
                            },
                            onQuitar = {
                                alcance.launch {
                                    if (accion.correr("Acceso quitado.") { api.quitarAcceso(eventoId, p.userId) }) {
                                        carga.cargar()
                                        vista = VistaDePromotores.Lista
                                    }
                                }
                            },
                        )
                    }
                }
                is VistaDePromotores.Credencial -> CredencialDePromotor(
                    acceso = v.acceso,
                    eventoTitulo = eventoTitulo,
                    guardada = guardada,
                    avisarSalida = avisarSalida,
                    onGuardada = { guardada = true },
                    onListo = {
                        accion.limpiar()
                        guardada = false
                        avisarSalida = false
                        vista = VistaDePromotores.Lista
                    },
                )
            }
        }
    } }
}

@Composable
private fun ListaDePromotores(lista: List<PromotorDeEvento>, onAbrir: (String) -> Unit, onAlta: () -> Unit) {
    val piel = LocalPiel.current
    if (lista.isEmpty()) {
        Texto("Nadie vende este evento todavía.", color = piel.tintaSuave)
    } else {
        lista.forEach { p ->
            Carta(Modifier.clickable(role = Role.Button, onClickLabel = "Abrir a ${p.nombre}") { onAbrir(p.userId) }) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    Texto(p.nombre, Modifier.weight(1f), peso = FontWeight.SemiBold, maxLineas = 1)
                    if (p.quitado) Etiquetita("Sin acceso", piel.tintaSuave)
                }
                if (p.nombre != p.correo) Texto(p.correo, tam = 14.sp, color = piel.tintaSuave, maxLineas = 1)
                Texto(
                    if (p.quitado) "Se le quitó este evento" else if (p.ultimoAcceso != null) "Entró ${FormatoEquipo.fechaEvento24(p.ultimoAcceso)}" else "Todavía no entra",
                    tam = 14.sp,
                    color = piel.tintaSuave,
                )
            }
        }
    }
    BotonBT("Agregar promotor", onAlta, icono = Ph.Plus)
}

@Composable
private fun AltaDePromotor(
    relleno: PromotorDeEvento?,
    accion: AccionEnHoja,
    alCambiar: (Boolean) -> Unit,
    onCancelar: () -> Unit,
    onDarAcceso: (FormaDePromotor) -> Unit,
) {
    val piel = LocalPiel.current
    val inicial = remember(relleno?.userId) {
        FormaDePromotor(
            correo = relleno?.correo.orEmpty(),
            nombre = relleno?.nombre?.takeIf { it != relleno.correo }?.substringBefore(' ').orEmpty(),
            apellido = relleno?.nombre?.takeIf { it != relleno.correo }?.substringAfter(' ', "").orEmpty(),
        )
    }
    var f by remember(relleno?.userId) { mutableStateOf(inicial) }
    // Lo que la persona escribió o cambió respecto de lo que la hoja le puso: eso es lo que se perdería al cerrar.
    val hayCambios = f != inicial
    LaunchedEffect(hayCambios) { alCambiar(hayCambios) }
    DisposableEffect(Unit) { onDispose { alCambiar(false) } }
    var intentado by remember(relleno?.userId) { mutableStateOf(false) }
    val errores = validarPromotor(f)

    Cifra(if (relleno == null) "Nuevo promotor" else "Volver a dar acceso", 24.sp, piel.tinta, peso = FontWeight.SemiBold)
    CampoBT(
        f.correo, { f = f.copy(correo = it) }, "Correo",
        error = errores["correo"].takeIf { intentado },
        teclado = KeyboardOptions(keyboardType = KeyboardType.Email),
        relleno = false,
    )
    CampoBT(f.nombre, { f = f.copy(nombre = it) }, "Nombre", error = errores["nombre"].takeIf { intentado }, relleno = false)
    CampoBT(f.apellido, { f = f.copy(apellido = it) }, "Apellido (opcional)", relleno = false)
    CampoBT(
        f.clave, { f = f.copy(clave = it) }, "Contraseña (opcional)",
        error = errores["clave"].takeIf { intentado || f.clave.isNotEmpty() },
        ayuda = "Vacía, se genera una.",
        secreto = true,
        relleno = false,
    )
    MensajesDeAccion(accion)
    if (accion.error != null) {
        Texto(
            "Si no supiste si se creó, mira la lista: si ya aparece, usa «Contraseña nueva» en vez de darlo de alta otra vez.",
            tam = 14.sp,
            color = piel.tintaSuave,
        )
    }
    BotonBT(
        "Dar acceso",
        {
            intentado = true
            if (errores.isEmpty()) onDarAcceso(f)
        },
        habilitado = !accion.trabajando,
        cargando = accion.trabajando,
    )
    BotonBT("Cancelar", onCancelar, estilo = EstiloBoton.Texto)
}

@Composable
private fun DetalleDePromotor(
    p: PromotorDeEvento,
    accion: AccionEnHoja,
    onVolver: () -> Unit,
    onVolverADar: () -> Unit,
    onContrasena: () -> Unit,
    onQuitar: () -> Unit,
) {
    val piel = LocalPiel.current
    var confirmaContrasena by remember(p.userId) { mutableStateOf(false) }
    var confirmaQuitar by remember(p.userId) { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
        Cifra(p.nombre, 24.sp, piel.tinta, Modifier.weight(1f), maxLineas = 2, peso = FontWeight.SemiBold)
        if (p.quitado) Etiquetita("Sin acceso", piel.tintaSuave)
    }
    Carta {
        FilaDato("Correo", p.correo)
        FilaDato("Con acceso desde", p.desde?.let { FormatoEquipo.fechaEvento24(it) }?.ifBlank { null } ?: "—")
        FilaDato("Última vez que entró", p.ultimoAcceso?.let { FormatoEquipo.fechaEvento24(it) }?.ifBlank { null } ?: "Todavía no")
    }
    MensajesDeAccion(accion)
    if (p.quitado) {
        BotonBT("Volver a dar acceso", onVolverADar, icono = Ph.Plus, habilitado = !accion.trabajando)
    } else {
        BotonBT("Contraseña nueva", { confirmaContrasena = true }, estilo = EstiloBoton.Secundario, icono = Ph.Key, habilitado = !accion.trabajando, cargando = accion.trabajando)
        BotonBT("Quitarle este evento", { confirmaQuitar = true }, estilo = EstiloBoton.Texto, peligro = true, habilitado = !accion.trabajando)
    }
    BotonBT("Volver a los promotores", onVolver, estilo = EstiloBoton.Texto)
    if (confirmaContrasena) {
        ConfirmacionBT(
            titulo = "¿Dar una contraseña nueva?",
            mensaje = "La anterior deja de servir ya. La nueva solo se muestra una vez: ten a la mano cómo mandársela a ${p.nombre}.",
            textoAccion = "Sí, generar contraseña",
            onConfirmar = { confirmaContrasena = false; onContrasena() },
            onCancelar = { confirmaContrasena = false },
        )
    }
    if (confirmaQuitar) {
        ConfirmacionBT(
            titulo = "¿Quitarle este evento a ${p.nombre}?",
            mensaje = "Ya no verá las ventas de este evento. Si no le queda ningún otro, su cuenta se apaga; si le das otro evento, se enciende. Lo que ya vendió no cambia.",
            textoAccion = "Sí, quitarle el evento",
            peligro = true,
            onConfirmar = { confirmaQuitar = false; onQuitar() },
            onCancelar = { confirmaQuitar = false },
        )
    }
}

@Composable
private fun CredencialDePromotor(
    acceso: AccesoDePromotor,
    eventoTitulo: String,
    guardada: Boolean,
    avisarSalida: Boolean,
    onGuardada: () -> Unit,
    onListo: () -> Unit,
) {
    val piel = LocalPiel.current
    val portapapeles = LocalClipboardManager.current
    val contexto = LocalContext.current
    var copiado by remember { mutableStateOf(false) }
    val mensaje = remember(acceso) { mensajeDeAccesoDePromotor(acceso, eventoTitulo) }

    Cifra(if (acceso.clave != null) "Acceso listo" else "Acceso dado", 24.sp, piel.tinta, peso = FontWeight.SemiBold)
    Carta {
        FilaDato("Correo", acceso.correo)
        if (acceso.clave != null) {
            Texto("Contraseña", tam = 14.sp, color = piel.tintaSuave)
            Cifra(acceso.clave, 22.sp, piel.tinta, maxLineas = 2)
        } else {
            Texto("Ya tenía cuenta: entra con la contraseña de siempre.", tam = 14.sp, color = piel.tintaSuave)
        }
    }
    if (acceso.clave != null) {
        AvisoAmbar(
            if (avisarSalida && !guardada) "Aún no la copias ni la mandas. Si sales, se pierde y tendrás que generar una nueva."
            else "Esta contraseña solo se muestra ahora. Cópiala o mándala antes de salir; si se pierde, genera una nueva.",
        )
    }
    BotonBT(
        if (copiado) "Copiado" else "Copiar mensaje",
        { portapapeles.setText(AnnotatedString(mensaje)); copiado = true; onGuardada() },
        estilo = EstiloBoton.Secundario,
        icono = Ph.Copy,
    )
    BotonBT("Compartir…", { compartirTexto(contexto, mensaje); onGuardada() }, estilo = EstiloBoton.Secundario, icono = Ph.Export)
    // Mientras no la haya copiado o mandado, el botón lo dice: seguir sin copiarla es una decisión, no un descuido.
    BotonBT(if (acceso.clave != null && !guardada) "Ya la anoté, continuar" else "Listo", onListo)
}

/** Abre «Compartir» con un texto. No hace nada si el teléfono no tiene a dónde mandarlo (queda «Copiar»). */
private fun compartirTexto(contexto: Context, texto: String) {
    val enviar = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, texto)
    try {
        contexto.startActivity(Intent.createChooser(enviar, "Compartir acceso").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
    }
}
