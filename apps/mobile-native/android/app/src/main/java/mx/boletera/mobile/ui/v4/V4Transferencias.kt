package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.CuentaApi
import mx.boletera.mobile.data.EnvioDeBoleto
import mx.boletera.mobile.data.EstadoDeTransferencia
import mx.boletera.mobile.data.MAXIMO_DE_REPARTO
import mx.boletera.mobile.data.Transferencia
import mx.boletera.mobile.data.Transferencias
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.correoEnmascarado
import mx.boletera.mobile.data.correoPlausible
import mx.boletera.mobile.data.correosDeReparto
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.normalizarCodigoDeTransferencia
import mx.boletera.mobile.data.textoDeEstadoDeTransferencia
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.ui.comprador.Carga
import mx.boletera.mobile.ui.comprador.conError

/*
 * Transferencias, diseño v4 (maquetas 65, 66 y 75 a 77; la misma pantalla de iPhone, `V4Transferencias.swift`): la hoja «Transferir
 * boleto», la pantalla «Transferencias» con «Tengo un código», lo que está por aceptar, lo que mandaste y lo que recibiste, y la hoja
 * del código. Solo la presentación: las reglas, los mensajes del servidor, el correo enmascarado y las confirmaciones son los de siempre.
 */

// ── Pantalla ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

@Composable
fun V4TransferenciasScreen(
    cuenta: CuentaApi,
    onVolver: () -> Unit,
    onVerBoletos: () -> Unit,
    /** Un boleto entró a la cartera: que la app la vuelva a cargar. */
    onAceptada: () -> Unit,
    /** Código que ya trae el enlace del correo (puede venir vacío). */
    codigoInicial: String? = null,
) {
    V4Tema(ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        val alcance = rememberCoroutineScope()
        var carga by remember { mutableStateOf(Carga<Transferencias>()) }
        var recargas by remember { mutableIntStateOf(0) }
        var verCodigo by rememberSaveable { mutableStateOf(codigoInicial != null) }
        var aCancelar by remember { mutableStateOf<Transferencia?>(null) }
        var aceptando by remember { mutableStateOf<String?>(null) }
        var aviso by remember { mutableStateOf<String?>(null) }
        var errorDeAccion by remember { mutableStateOf<String?>(null) }

        LaunchedEffect(recargas) {
            carga = carga.copy(cargando = true, error = null)
            runCatching { cuenta.transferencias() }
                .onSuccess { carga = Carga(datos = it, cargando = false) }
                .onFailure { carga = carga.conError(it, "cargar tus transferencias") }
        }

        val abajo = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        val datos = carga.datos
        Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg).statusBarsPadding()) {
            LazyColumn(
                modifier = Modifier.fillMaxWidth().weight(1f),
                contentPadding = PaddingValues(start = V4Dim.Pad, end = V4Dim.Pad, top = 8.dp, bottom = abajo + 32.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                item(key = "titulo") { V4PantallaTitulo("Transferencias", "", onVolver) }
                if (aviso != null) item(key = "aviso") { V4AvisoDeAceptada(aviso.orEmpty(), onVerBoletos) }
                errorDeAccion?.let { item(key = "error") { V4AvisoDeTono(it, V4Tono.Error) } }
                item(key = "codigo") {
                    // «Tengo un código»: siempre a la mano, aunque no haya nada en la lista. Una sola tarjeta, un solo botón.
                    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("¿Te mandaron un boleto?", color = c.tx, style = V4Letra.FigS)
                                Text("Escribe el código que llegó a tu correo.", color = c.tx2, style = V4Letra.Body)
                            }
                            V4Boton("Tengo un código", { verCodigo = true }, estilo = V4EstiloBoton.Suave, icono = V4Gl.KeyFill, alto = V4Dim.Tap)
                        }
                    }
                }
                when {
                    datos == null && carga.cargando -> items(2, key = { "esqueleto-$it" }) {
                        V4Esqueleto(Modifier.fillMaxWidth().height(120.dp), radio = V4Dim.RXl)
                    }
                    datos == null -> item(key = "error-carga") {
                        val titulo = when (carga.causa) {
                            CausaDeFalla.SIN_SENAL -> "Sin señal"
                            CausaDeFalla.SESION -> "Tu sesión venció"
                            else -> "No pudimos cargar tus transferencias"
                        }
                        V4Estado(
                            glifo = V4Gl.WifiSlash,
                            titulo = titulo,
                            detalle = detalleSinRepetirTitulo(titulo, carga.error.orEmpty()),
                            boton = "Reintentar",
                            onBoton = { recargas += 1 },
                            tono = V4Tono.Error,
                        )
                    }
                    else -> {
                        if (datos.pendientesPorAceptar.isNotEmpty()) {
                            item(key = "t-por-aceptar") { V4TituloDeSeccion("Por aceptar") }
                            datos.pendientesPorAceptar.forEach { t ->
                                item(key = "por-aceptar-${t.id}") {
                                    V4TarjetaDeTransferencia(
                                        t = t,
                                        enviada = false,
                                        accion = "Aceptar",
                                        trabajando = aceptando == t.id,
                                        onAccion = {
                                            if (aceptando != null) return@V4TarjetaDeTransferencia
                                            aceptando = t.id
                                            errorDeAccion = null
                                            alcance.launch {
                                                runCatching { cuenta.aceptarTransferencia(t.codigo) }
                                                    .onSuccess {
                                                        aceptando = null
                                                        aviso = "Listo: el boleto ya está en tu cuenta."
                                                        onAceptada()
                                                        recargas += 1
                                                    }
                                                    .onFailure { aceptando = null; errorDeAccion = textoDeFalla(it, "aceptar el boleto") }
                                            }
                                        },
                                    )
                                }
                            }
                        }
                        if (datos.enviadas.isNotEmpty()) {
                            item(key = "t-enviadas") { V4TituloDeSeccion("Las que mandaste") }
                            datos.enviadas.forEach { t ->
                                item(key = "enviada-${t.id}") {
                                    V4TarjetaDeTransferencia(
                                        t = t,
                                        enviada = true,
                                        accion = if (t.estado == EstadoDeTransferencia.Pendiente) "Cancelar" else null,
                                        trabajando = false,
                                        onAccion = { aCancelar = t },
                                    )
                                }
                            }
                        }
                        val recibidas = datos.recibidas.filter { it.estado != EstadoDeTransferencia.Pendiente }
                        if (recibidas.isNotEmpty()) {
                            item(key = "t-recibidas") { V4TituloDeSeccion("Las que recibiste") }
                            recibidas.forEach { t ->
                                item(key = "recibida-${t.id}") {
                                    V4TarjetaDeTransferencia(t = t, enviada = false, accion = null, trabajando = false, onAccion = {})
                                }
                            }
                        }
                        if (datos.enviadas.isEmpty() && datos.recibidas.isEmpty()) {
                            item(key = "vacio") {
                                V4Estado(
                                    glifo = V4Gl.PaperPlaneTiltFill,
                                    titulo = "Aún no hay transferencias",
                                    detalle = "Para regalar un boleto, ábrelo y toca «Transferir».",
                                    modulo = "transferencias",
                                    boton = "Ver mis boletos",
                                    onBoton = onVerBoletos,
                                )
                            }
                        }
                    }
                }
            }
        }

        if (verCodigo) {
            V4HojaDeCodigo(
                cuenta = cuenta,
                inicial = codigoInicial.orEmpty(),
                onCerrar = { verCodigo = false },
                onAceptada = {
                    verCodigo = false
                    aviso = "Listo: el boleto ya está en tu cuenta."
                    onAceptada()
                    recargas += 1
                },
            )
        }
        aCancelar?.let { t ->
            V4HojaModal(onCerrar = { aCancelar = null }) {
                Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text("¿Cancelar esta transferencia?", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                    Text("El boleto sigue siendo tuyo y el código que mandaste deja de servir.", color = c.tx2, style = V4Letra.Body)
                    V4Boton(
                        "Cancelar transferencia",
                        {
                            aCancelar = null
                            errorDeAccion = null
                            alcance.launch {
                                runCatching { cuenta.cancelarTransferencia(t.id) }
                                    .onSuccess { recargas += 1 }
                                    .onFailure { errorDeAccion = textoDeFalla(it, "cancelar la transferencia") }
                            }
                        },
                        estilo = V4EstiloBoton.Peligro,
                    )
                    V4Boton("Dejarla como está", { aCancelar = null }, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
                }
            }
        }
    }
}

@Composable
private fun V4TituloDeSeccion(texto: String) {
    Text(
        texto,
        color = LocalV4.current.tx,
        style = V4Letra.FigM,
        modifier = Modifier.padding(top = 12.dp).semantics { heading() },
    )
}

/** «Listo: el boleto ya está en tu cuenta.» con su «Ver boletos». */
@Composable
private fun V4AvisoDeAceptada(texto: String, onVerBoletos: () -> Unit) {
    val c = LocalV4.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RMd)).background(c.okBg).padding(start = 16.dp, top = 4.dp, bottom = 4.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 24.dp)
        Text(texto, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
        V4Boton("Ver boletos", onVerBoletos, estilo = V4EstiloBoton.Texto, anchoCompleto = false, alto = V4Dim.Tap)
    }
}

/**
 * Una transferencia: círculo de color, evento, cuándo y dónde, a quién (el correo va enmascarado), cómo va, el mensaje y, si se puede,
 * su botón («Aceptar» o «Cancelar»).
 */
@Composable
private fun V4TarjetaDeTransferencia(t: Transferencia, enviada: Boolean, accion: String?, trabajando: Boolean, onAccion: () -> Unit) {
    val c = LocalV4.current
    val (fondo, letra) = when (V4TransferenciasLogica.tono(t.estado, enviada)) {
        V4TonoDeTransferencia.PorAceptar -> c.warnBg to c.goldText
        V4TonoDeTransferencia.Enviada -> c.infoBg to c.info
        V4TonoDeTransferencia.Aceptada -> c.okBg to c.ok
        V4TonoDeTransferencia.Cancelada -> c.bg2 to c.tx2
        V4TonoDeTransferencia.Vencida -> c.warnBg to c.warn
    }
    val detalle = remember(t.inicio, t.zona, t.timezone) { V4TransferenciasLogica.detalle(t.inicio, t.zona, t.timezone) }
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Box(Modifier.size(56.dp).clip(CircleShape).background(fondo), contentAlignment = Alignment.Center) {
                    V4Icono(if (enviada) V4Gl.PaperPlaneTiltFill else V4Gl.TrayFill, letra, tam = 26.dp)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(t.evento?.takeIf { it.isNotBlank() } ?: "Boleto", color = c.tx, style = V4Letra.FigS, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (detalle.isNotEmpty()) Text(detalle, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (enviada) Text("Para ${correoEnmascarado(t.correo)}", color = c.tx2, style = V4Letra.Body, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(textoDeEstadoDeTransferencia(t.estado, enviada), color = c.tx, style = V4Letra.Strong)
                }
            }
            if (!t.mensaje.isNullOrBlank()) {
                Text("«${t.mensaje}»", color = c.tx2, style = V4Letra.Body.copy(fontStyle = FontStyle.Italic))
            }
            if (accion != null) {
                V4Boton(
                    accion,
                    onAccion,
                    estilo = if (enviada) V4EstiloBoton.Peligro else V4EstiloBoton.Primario,
                    cargando = trabajando,
                    alto = V4Dim.Tap,
                )
            }
        }
    }
}

// ── Hojas ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** El título de una hoja con su subtítulo y el círculo de cerrar. */
@Composable
internal fun V4HojaTitulo(titulo: String, subtitulo: String?, onCerrar: () -> Unit, cerrable: Boolean = true) {
    val c = LocalV4.current
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(titulo, color = c.tx, style = V4Letra.Title.copy(fontSize = 28.sp, lineHeight = 32.sp), maxLines = 2, modifier = Modifier.semantics { heading() })
            if (!subtitulo.isNullOrBlank()) Text(subtitulo, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (cerrable) V4BotonIcono(V4Gl.X, "Cerrar", onCerrar)
    }
}

/** «Aceptar un boleto»: el código del correo (TRF-XXXXXXXX). */
@Composable
private fun V4HojaDeCodigo(cuenta: CuentaApi, inicial: String, onCerrar: () -> Unit, onAceptada: () -> Unit) {
    val c = LocalV4.current
    val alcance = rememberCoroutineScope()
    var codigo by rememberSaveable { mutableStateOf(inicial) }
    var errorCampo by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var enviando by remember { mutableStateOf(false) }
    V4HojaModal(onCerrar = onCerrar, cerrable = !enviando) {
        Column(
            Modifier.weight(1f, fill = false).imePadding().verticalScroll(rememberScrollState()).padding(top = 8.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            V4HojaTitulo("Aceptar un boleto", null, onCerrar, cerrable = !enviando)
            Text(
                "Escribe el código del correo que te mandaron (empieza con TRF). Tu cuenta debe usar ese mismo correo.",
                color = c.tx2,
                style = V4Letra.Body,
            )
            V4Campo(
                valor = codigo,
                onCambio = { codigo = it.take(48); errorCampo = null },
                etiqueta = "Código de transferencia",
                marcador = "TRF-7K2M9QXA",
                error = errorCampo,
                teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii),
            )
            error?.let { V4AvisoDeTono(it, V4Tono.Error) }
            V4Boton(
                "Aceptar boleto",
                onClick = {
                    if (enviando) return@V4Boton
                    val normal = normalizarCodigoDeTransferencia(codigo)
                    if (normal == null) {
                        errorCampo = "El código tiene la forma TRF-XXXXXXXX. Revisa el correo."
                        return@V4Boton
                    }
                    enviando = true
                    error = null
                    alcance.launch {
                        runCatching { cuenta.aceptarTransferencia(normal) }
                            .onSuccess { enviando = false; onAceptada() }
                            .onFailure { enviando = false; error = textoDeFalla(it, "aceptar el boleto") }
                    }
                },
                cargando = enviando,
            )
            V4Boton("Cancelar", onCerrar, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap, habilitado = !enviando)
        }
    }
}

/**
 * Transferir un boleto (Mi boleto → Transferir). Con un solo boleto: correo y mensaje. Con varios de la misma compra: «Repartir», un
 * correo por boleto (el que se deja en blanco se queda contigo), todo en un paso. El correo del destinatario recibe el código; hasta
 * que lo acepte el boleto sigue siendo tuyo y se puede cancelar desde Perfil → Transferencias.
 */
@Composable
fun V4HojaDeTransferencia(
    cuenta: CuentaApi,
    boleto: WalletTicket,
    /** Los boletos de la misma compra que aún valen (incluye el actual). */
    hermanos: List<WalletTicket>,
    onCerrar: () -> Unit,
    /** Se mandó (todo o parte): la cartera debe volver a leerse y se dice qué pasó. */
    onEnviado: (String) -> Unit,
    /** El evento al que pertenece el boleto, para el subtítulo. */
    evento: String? = null,
) {
    V4Piel {
        val c = LocalV4.current
        val alcance = rememberCoroutineScope()
        val puedeRepartir = hermanos.size > 1
        var repartir by rememberSaveable { mutableStateOf(false) }
        var correo by rememberSaveable { mutableStateOf("") }
        var mensaje by rememberSaveable { mutableStateOf("") }
        val correos = remember { mutableStateMapOf<String, String>() }
        var errorCorreo by remember { mutableStateOf<String?>(null) }
        val erroresReparto = remember { mutableStateMapOf<String, String>() }
        var error by remember { mutableStateOf<String?>(null) }
        var enviando by remember { mutableStateOf(false) }
        // Lo que se dijo al mandar: la hoja lo enseña y, al cerrarla, se avisa a quien la abrió (para releer la cartera).
        var enviado by remember { mutableStateOf<String?>(null) }
        var aviso by remember { mutableStateOf("") }

        val cerrar = { if (enviado != null) onEnviado(aviso) else onCerrar() }
        V4HojaModal(onCerrar = cerrar, cerrable = !enviando) {
            Column(
                Modifier.weight(1f, fill = false).imePadding().verticalScroll(rememberScrollState()).padding(top = 8.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                V4HojaTitulo(
                    if (repartir) "Repartir mis boletos" else "Transferir boleto",
                    listOfNotNull(evento?.takeIf { it.isNotBlank() }, boleto.ubicacion).joinToString(" · "),
                    cerrar,
                    cerrable = !enviando,
                )
                if (enviado != null) {
                    V4ResultadoDeHoja(V4Gl.CheckCircleFill, V4Tono.Ok, if (repartir) "Boletos enviados" else "Transferencia enviada", enviado.orEmpty())
                    V4Boton("Listo", cerrar)
                } else {
                    if (puedeRepartir) {
                        V4Segmentado(
                            listOf("Este boleto", "Repartir ${hermanos.size}"),
                            if (repartir) 1 else 0,
                            { repartir = it == 1; error = null },
                            Modifier.fillMaxWidth(),
                        )
                    }
                    V4AvisoDeTono(
                        if (repartir) {
                            "Escribe el correo de cada persona. El boleto que dejes en blanco se queda contigo."
                        } else {
                            "Cuando la otra persona lo acepte, este boleto deja de ser tuyo y tu QR actual deja de funcionar. " +
                                "Mientras no lo acepte sigue siendo tuyo y puedes cancelar la transferencia."
                        },
                        V4Tono.Info,
                    )
                    if (!repartir) {
                        V4Campo(
                            valor = correo,
                            onCambio = { correo = it.trim().take(160); errorCorreo = null },
                            etiqueta = "Correo de quien lo recibe",
                            marcador = "nombre@correo.com",
                            error = errorCorreo,
                            teclado = KeyboardOptions(keyboardType = KeyboardType.Email, capitalization = KeyboardCapitalization.None),
                        )
                    } else {
                        hermanos.forEachIndexed { i, h ->
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Boleto ${i + 1} · ${h.ubicacion}", color = c.tx2, style = V4Letra.LabelStrong)
                                V4Campo(
                                    valor = correos[h.id].orEmpty(),
                                    onCambio = { correos[h.id] = it.trim().take(160); erroresReparto.remove(h.id) },
                                    etiqueta = "Correo (vacío = me lo quedo)",
                                    marcador = "nombre@correo.com",
                                    error = erroresReparto[h.id],
                                    teclado = KeyboardOptions(keyboardType = KeyboardType.Email, capitalization = KeyboardCapitalization.None),
                                )
                            }
                        }
                    }
                    V4Campo(
                        valor = mensaje,
                        onCambio = { mensaje = it.take(280) },
                        etiqueta = "Mensaje (opcional)",
                        marcador = "Ej. Nos vemos en la puerta",
                        teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    )
                    error?.let { V4AvisoDeTono(it, V4Tono.Error) }
                    V4Boton(
                        if (repartir) "Mandar boletos" else "Transferir boleto",
                        onClick = {
                            if (enviando) return@V4Boton
                            error = null
                            if (!repartir) {
                                if (!correoPlausible(correo)) {
                                    errorCorreo = "Escribe un correo completo, como ana@correo.com."
                                    return@V4Boton
                                }
                                enviando = true
                                alcance.launch {
                                    runCatching { cuenta.transferirUno(boleto.id, correo, mensaje) }
                                        .onSuccess {
                                            enviando = false
                                            aviso = "Mandamos el boleto a ${correo.trim()}. Le mandamos un correo con el código."
                                            enviado = V4TransferenciasLogica.textoDeEnviada(correo)
                                        }
                                        .onFailure { enviando = false; error = textoDeFalla(it, "mandar el boleto") }
                                }
                                return@V4Boton
                            }
                            val revisados = correosDeReparto(hermanos.associate { it.id to correos[it.id].orEmpty() })
                            erroresReparto.clear()
                            revisados.forEach { (id, e) -> if (e != null) erroresReparto[id] = e }
                            when {
                                revisados.isEmpty() -> error = "Escribe al menos un correo."
                                revisados.size > MAXIMO_DE_REPARTO -> error = "Caben $MAXIMO_DE_REPARTO boletos por envío."
                                erroresReparto.isNotEmpty() -> Unit
                                else -> {
                                    enviando = true
                                    alcance.launch {
                                        runCatching { cuenta.repartir(revisados.keys.map { EnvioDeBoleto(it, correos[it].orEmpty(), mensaje) }) }
                                            .onSuccess { r ->
                                                enviando = false
                                                if (r.fallidos == 0) {
                                                    aviso = r.resumen
                                                    enviado = r.resumen
                                                } else {
                                                    // Los que salieron se quitan de la lista para no repetirlos; los demás se quedan para corregir.
                                                    r.resultados.filter { it.ok }.forEach { correos.remove(it.ticketId) }
                                                    r.resultados.filter { !it.ok }.forEach { erroresReparto[it.ticketId] = it.error ?: "No salió." }
                                                    error = r.resumen
                                                }
                                            }
                                            .onFailure { enviando = false; error = textoDeFalla(it, "repartir los boletos") }
                                    }
                                }
                            }
                        },
                        icono = V4Gl.PaperPlaneTiltFill,
                        cargando = enviando,
                    )
                    V4Boton("Cancelar", onCerrar, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap, habilitado = !enviando)
                }
            }
        }
    }
}
