package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.CuentaApi
import mx.boletera.mobile.data.EstadoDeTransferencia
import mx.boletera.mobile.data.Transferencia
import mx.boletera.mobile.data.Transferencias
import mx.boletera.mobile.data.correoEnmascarado
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.normalizarCodigoDeTransferencia
import mx.boletera.mobile.data.textoDeEstadoDeTransferencia
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.AcentoBT
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita

/*
 * Transferencias: aceptar un boleto que te mandaron (con el código del correo, o con un toque si ya está aquí), y ver y cancelar
 * las que tú mandaste mientras nadie las acepte. Aceptar un boleto lo mete en «Boletos» con su QR propio.
 */

private val VERDE = AcentoBT.Verde
private val AZUL = AcentoBT.Azul
private val DORADO = AcentoBT.Dorado
private val VIOLETA = AcentoBT.Violeta

@Composable
fun TransferenciasScreen(
    cuenta: CuentaApi,
    onVolver: () -> Unit,
    onVerBoletos: () -> Unit,
    /** Un boleto entró a la cartera: que la app la vuelva a cargar. */
    onAceptada: () -> Unit,
    /** Código que ya trae el enlace del correo (puede venir vacío). */
    codigoInicial: String? = null,
) {
    val piel = LocalPiel.current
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

    Column(Modifier.fillMaxSize().background(Marca.Fondo), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = Adaptable.AnchoForma).fillMaxSize()) {
            BarraTitulo("Transferencias", onVolver = onVolver)
            val datos = carga.datos
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen).padding(top = Esp.M, bottom = Esp.XL),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                if (aviso != null) {
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(VERDE.copy(alpha = 0.14f)).padding(Esp.M),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Ph.CheckCircleFill, null, tint = VERDE, modifier = Modifier.size(24.dp))
                        Spacer(Modifier.size(Esp.S))
                        Text(aviso!!, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, modifier = Modifier.weight(1f))
                        Text(
                            "Ver boletos",
                            style = Tipo.Cuerpo.seminegrita(),
                            color = piel.acento,
                            modifier = Modifier.padding(start = Esp.S).clickableSinRipple { onVerBoletos() }.padding(vertical = Esp.S),
                        )
                    }
                }
                errorDeAccion?.let { Text(it, style = Tipo.Secundario, color = piel.peligro) }

                // «Tengo un código»: siempre a la mano, aunque no haya nada en la lista. Una sola tarjeta, un solo botón.
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(20.dp))
                        .background(piel.superficie)
                        .border(1.dp, piel.borde, RoundedCornerShape(20.dp))
                        .padding(Esp.M),
                    verticalArrangement = Arrangement.spacedBy(Esp.M),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(44.dp).background(DORADO.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
                            Icon(Ph.Gift, null, tint = DORADO, modifier = Modifier.size(24.dp))
                        }
                        Spacer(Modifier.size(Esp.M))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("¿Te mandaron un boleto?", style = Tipo.Cuerpo.seminegrita(), color = piel.tinta)
                            Text("Escribe el código que llegó a tu correo.", style = Tipo.Secundario, color = piel.tintaSuave)
                        }
                    }
                    BotonBT("Tengo un código", onClick = { verCodigo = true }, estilo = EstiloBoton.Secundario, icono = Ph.Key)
                }

                when {
                    datos == null && carga.cargando -> EsqueletoDeTransferencias()
                    datos == null -> {
                        val t = when (carga.causa) {
                            CausaDeFalla.SIN_SENAL -> "Sin señal"
                            CausaDeFalla.SESION -> "Tu sesión venció"
                            else -> "No pudimos cargar tus transferencias"
                        }
                        MensajeEstado(t, detalleSinRepetirTitulo(t, carga.error.orEmpty()), boton = "Reintentar", onBoton = { recargas += 1 })
                    }
                    else -> {
                        if (datos.pendientesPorAceptar.isNotEmpty()) {
                            Seccion("Por aceptar") {
                                datos.pendientesPorAceptar.forEach { t ->
                                    FilaDeTransferencia(
                                        t = t,
                                        enviada = false,
                                        accion = "Aceptar",
                                        accionando = aceptando == t.id,
                                        onAccion = {
                                            if (aceptando != null) return@FilaDeTransferencia
                                            aceptando = t.id
                                            errorDeAccion = null
                                            alcance.launch {
                                                runCatching { cuenta.aceptarTransferencia(t.codigo) }
                                                    .onSuccess { aceptando = null; aviso = "Listo: el boleto ya está en tu cuenta."; onAceptada(); recargas += 1 }
                                                    .onFailure { aceptando = null; errorDeAccion = textoDeFalla(it, "aceptar el boleto") }
                                            }
                                        },
                                    )
                                }
                            }
                        }
                        val enviadas = datos.enviadas
                        if (enviadas.isNotEmpty()) {
                            Seccion("Las que mandaste") {
                                enviadas.forEach { t ->
                                    FilaDeTransferencia(
                                        t = t,
                                        enviada = true,
                                        accion = if (t.estado == EstadoDeTransferencia.Pendiente) "Cancelar" else null,
                                        accionando = false,
                                        onAccion = { aCancelar = t },
                                    )
                                }
                            }
                        }
                        val recibidas = datos.recibidas.filter { it.estado != EstadoDeTransferencia.Pendiente }
                        if (recibidas.isNotEmpty()) {
                            Seccion("Las que recibiste") {
                                recibidas.forEach { t -> FilaDeTransferencia(t = t, enviada = false, accion = null, accionando = false, onAccion = {}) }
                            }
                        }
                        if (datos.enviadas.isEmpty() && datos.recibidas.isEmpty() && datos.pendientesPorAceptar.isEmpty()) {
                            VacioDeTransferencias(onVerBoletos = onVerBoletos)
                        }
                    }
                }
            }
        }
    }

    if (verCodigo) {
        HojaDeCodigoDeTransferencia(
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
        ConfirmacionBT(
            titulo = "¿Cancelar esta transferencia?",
            mensaje = "El boleto sigue siendo tuyo y el código que mandaste deja de servir.",
            textoAccion = "Cancelar transferencia",
            textoCancelar = "Dejarla como está",
            peligro = true,
            onConfirmar = {
                aCancelar = null
                errorDeAccion = null
                alcance.launch {
                    runCatching { cuenta.cancelarTransferencia(t.id) }
                        .onSuccess { recargas += 1 }
                        .onFailure { errorDeAccion = textoDeFalla(it, "cancelar la transferencia") }
                }
            },
            onCancelar = { aCancelar = null },
        )
    }
}

/** Sin nada que mostrar: dice qué pasa aquí y manda a donde se empieza (el boleto), no un párrafo suelto. */
@Composable
private fun VacioDeTransferencias(onVerBoletos: () -> Unit) {
    val piel = LocalPiel.current
    Column(
        Modifier.fillMaxWidth().padding(top = Esp.L),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Box(Modifier.size(72.dp).background(AZUL.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(Ph.PaperPlaneTilt, null, tint = AZUL, modifier = Modifier.size(36.dp))
        }
        Spacer(Modifier.height(Esp.S))
        Text("Aún no hay transferencias", style = Tipo.Titulo, color = piel.tinta)
        Text(
            "Para regalar un boleto, ábrelo y toca Transferir. Aquí verás lo que mandas y lo que recibes.",
            style = Tipo.Cuerpo,
            color = piel.tintaSuave,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            modifier = Modifier.padding(horizontal = Esp.M),
        )
        Spacer(Modifier.height(Esp.S))
        BotonBT("Ver mis boletos", onClick = onVerBoletos, estilo = EstiloBoton.Secundario)
    }
}

@Composable
private fun Seccion(titulo: String, contenido: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Text(
            titulo.uppercase(),
            style = Tipo.Etiqueta,
            color = LocalPiel.current.tintaSuave,
            modifier = Modifier.padding(start = Esp.M, top = Esp.S).semantics { contentDescription = titulo },
        )
        contenido()
    }
}

@Composable
private fun FilaDeTransferencia(t: Transferencia, enviada: Boolean, accion: String?, accionando: Boolean, onAccion: () -> Unit) {
    val piel = LocalPiel.current
    val color = when (t.estado) {
        EstadoDeTransferencia.Pendiente -> AZUL
        EstadoDeTransferencia.Aceptada -> VERDE
        EstadoDeTransferencia.Cancelada -> VIOLETA
        EstadoDeTransferencia.Vencida -> DORADO
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(piel.superficie)
            .border(1.dp, piel.borde, RoundedCornerShape(20.dp))
            .padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).background(color.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
                Icon(if (enviada) Ph.PaperPlaneTilt else Ph.Tray, null, tint = color.comoTexto(piel), modifier = Modifier.size(24.dp))
            }
            Spacer(Modifier.size(Esp.M))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(t.evento ?: "Boleto", style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                val cuando = diaYHora(t.inicio)
                val detalle = listOfNotNull(cuando.takeIf { it.isNotEmpty() }, t.zona).joinToString(" · ")
                if (detalle.isNotEmpty()) Text(detalle, style = Tipo.Secundario, color = piel.tintaSuave, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (enviada) Text("Para ${correoEnmascarado(t.correo)}", style = Tipo.Secundario, color = piel.tintaSuave, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    textoDeEstadoDeTransferencia(t.estado, enviada),
                    style = Tipo.Secundario.seminegrita(),
                    color = color.comoTexto(piel),
                )
            }
        }
        if (!t.mensaje.isNullOrBlank()) Text("«${t.mensaje}»", style = Tipo.Secundario, color = piel.tintaSuave)
        if (accion != null) {
            BotonBT(
                accion,
                onClick = onAccion,
                estilo = if (enviada) EstiloBoton.Secundario else EstiloBoton.Primario,
                cargando = accionando,
                peligro = enviada,
            )
        }
    }
}

@Composable
private fun EsqueletoDeTransferencias() {
    Column(
        Modifier.semantics { contentDescription = "Cargando tus transferencias" },
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        repeat(2) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                CajaEsqueleto(Modifier.size(44.dp), radio = 22.dp)
                Spacer(Modifier.size(Esp.M))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    CajaEsqueleto(Modifier.fillMaxWidth(0.7f).height(16.dp), radio = 6.dp)
                    CajaEsqueleto(Modifier.fillMaxWidth(0.5f).height(14.dp), radio = 6.dp)
                }
            }
        }
    }
}

@Composable
private fun HojaDeCodigoDeTransferencia(cuenta: CuentaApi, inicial: String, onCerrar: () -> Unit, onAceptada: () -> Unit) {
    val alcance = rememberCoroutineScope()
    var codigo by rememberSaveable { mutableStateOf(inicial) }
    var errorCampo by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var enviando by remember { mutableStateOf(false) }
    HojaDeFormulario(
        titulo = "Aceptar un boleto",
        explicacion = "Escribe el código del correo que te mandaron (empieza con TRF). Tu cuenta debe usar ese mismo correo.",
        textoAccion = "Aceptar boleto",
        error = error,
        enviando = enviando,
        onCerrar = onCerrar,
        onEnviar = {
            if (enviando) return@HojaDeFormulario
            val normal = normalizarCodigoDeTransferencia(codigo)
            if (normal == null) {
                errorCampo = "El código tiene la forma TRF-XXXXXXXX. Revisa el correo."
                return@HojaDeFormulario
            }
            enviando = true
            error = null
            alcance.launch {
                runCatching { cuenta.aceptarTransferencia(normal) }
                    .onSuccess { enviando = false; onAceptada() }
                    .onFailure { enviando = false; error = textoDeFalla(it, "aceptar el boleto") }
            }
        },
    ) {
        CampoBT(
            valor = codigo,
            onCambio = { codigo = it.take(48); errorCampo = null },
            etiqueta = "Código de transferencia",
            error = errorCampo,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii),
        )
    }
}

/** Toque sin onda para el texto «Ver boletos» del aviso (el aviso entero no es un botón). */
@Composable
private fun Modifier.clickableSinRipple(onClick: () -> Unit): Modifier =
    this.then(
        Modifier.clickable(
            interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() },
            indication = null,
            role = androidx.compose.ui.semantics.Role.Button,
            onClick = onClick,
        ),
    )
