package mx.boletera.mobile.ui.recintos

import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.data.Aparato
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.comprador.rememberDictado
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.tecladoVisible
import mx.boletera.mobile.ui.comun.ventana
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Oro

/** Ejemplos de lo que se le puede pedir a la IA: coinciden con lo que sabe hacer el motor (nombres, filas, lugares, colores, zonas). */
private val SUGERENCIAS = listOf(
    "Cambia el nombre de Platea a Luneta",
    "Agrega 3 filas a la zona más grande",
    "Pon la zona VIP en dorado",
    "Crea una zona de pie al fondo con 300 lugares",
)

private const val MAX_MENSAJE = 500

/**
 * Editar el mapa platicando: lo que se pide se prepara como una PROPUESTA (el mapa no cambia hasta tocar «Aplicar al mapa»).
 * Arriba el mapa con la vista previa, abajo la conversación. Con el teclado abierto en un teléfono de pie, el mapa se esconde
 * para que la conversación respire.
 */
@Composable
internal fun EditorIA(vm: EditorVM, onAtras: () -> Unit) {
    val v = ventana()
    val teclado = tecladoVisible()
    var texto by rememberSaveable { mutableStateOf("") }
    var sinDictado by remember { mutableStateOf(false) }
    val dictar = rememberDictado(
        onTexto = { dicho -> texto = (texto.trim() + " " + dicho).trim().take(MAX_MENSAJE) },
        noDisponible = { sinDictado = true },
    )
    val ocupado = vm.ocupado != null
    fun enviar() {
        val t = texto.trim()
        if (t.isEmpty() || vm.ocupado != null) return
        vm.enviar(t)
        texto = ""
    }

    val lienzo: @Composable (Modifier) -> Unit = { m ->
        Box(m) {
            vm.vista?.let { vista -> LienzoRecinto(vista = vista, modifier = Modifier.fillMaxSize(), reencuadre = vm.reencuadre, controles = false) }
            if (vm.propuesta != null) EtiquetaFlotante("Vista previa: aún no se aplica", Modifier.align(Alignment.TopCenter).padding(top = Esp.S))
        }
    }
    val conversacion: @Composable (Modifier) -> Unit = { m ->
        Conversacion(vm, texto, onTexto = { texto = it.take(MAX_MENSAJE) }, onEnviar = ::enviar, onDictar = dictar, sinDictado = sinDictado, ocupado = ocupado, modifier = m)
    }

    Column(Modifier.fillMaxSize().v4FondoDeModulo(LocalV4.current.bg)) {
        BarraRec("Editar con IA", subtitulo = vm.nombre, onAtras = onAtras)
        if (v.dosPaneles || v.altoBajo) {
            Row(Modifier.weight(1f).fillMaxWidth()) {
                lienzo(Modifier.weight(1f).fillMaxSize())
                conversacion(Modifier.weight(1f).fillMaxSize())
            }
        } else {
            if (!teclado) lienzo(Modifier.weight(0.42f).fillMaxWidth().heightIn(min = 140.dp))
            conversacion(Modifier.weight(0.58f).fillMaxWidth())
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Conversacion(
    vm: EditorVM,
    texto: String,
    onTexto: (String) -> Unit,
    onEnviar: () -> Unit,
    onDictar: () -> Unit,
    sinDictado: Boolean,
    ocupado: Boolean,
    modifier: Modifier,
) {
    val c = LocalV4.current
    val lista = rememberLazyListState()
    val propuesta = vm.propuesta
    val pensando = vm.pensando
    val total = vm.chat.size + (if (pensando != null) 1 else 0) + (if (propuesta != null) 1 else 0)
    LaunchedEffect(total) { if (total > 0) lista.animateScrollToItem(total - 1) }

    Column(modifier) {
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            state = lista,
            contentPadding = PaddingValues(horizontal = V4Dim.Pad, vertical = Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
        ) {
            if (vm.chat.isEmpty() && pensando == null) {
                item("ayuda") {
                    Column(verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp)) {
                        Text(
                            "Dime qué quieres cambiar y lo preparo. Nada se toca hasta que tú lo apliques, y puedes deshacerlo.",
                            style = V4Letra.Body, color = c.tx2,
                        )
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                            SUGERENCIAS.forEach { s -> Sugerencia(s) { onTexto(s) } }
                        }
                        Text(
                            "La IA no toca las zonas protegidas ni las que tienen boletos vendidos; te dirá qué no pudo hacer.",
                            style = V4Letra.Label, color = c.tx2,
                        )
                    }
                }
            }
            items(vm.chat) { m -> Burbuja(m) }
            if (pensando != null) item("pensando") { PensandoRec(pensando.texto, pensando.desdeMs, alCancelar = vm::cancelarTrabajo) }
            if (propuesta != null) item("propuesta") { TarjetaPropuesta(vm, propuesta) }
        }
        vm.aviso?.let { AvisoLinea(it, Modifier.padding(horizontal = V4Dim.Pad).padding(bottom = Esp.S)) }
        if (sinDictado) AvisoLinea("Este ${Aparato.nombre} no tiene dictado por voz. Escribe con el teclado.", Modifier.padding(horizontal = V4Dim.Pad).padding(bottom = Esp.S))
        Redactor(texto, onTexto, onEnviar, onDictar, ocupado)
    }
}

@Composable
private fun Sugerencia(texto: String, onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    Box(
        Modifier
            .heightIn(min = 48.dp)
            .clip(forma)
            .background(c.card)
            .border(1.dp, c.line2, forma)
            .clickable(onClickLabel = "Usar este ejemplo", onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        contentAlignment = Alignment.CenterStart,
    ) { Text(texto, style = V4Letra.Label, color = c.tx) }
}

@Composable
private fun Burbuja(m: MensajeChat) {
    val c = LocalV4.current
    val fondo = when {
        m.delUsuario -> c.ink
        m.error -> c.badBg
        else -> c.card
    }
    val tinta = when {
        m.delUsuario -> c.onInk
        m.error -> c.bad
        else -> c.tx
    }
    val quien = if (m.delUsuario) "Tú" else "Asistente"
    Row(
        Modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = "$quien: ${m.texto}" },
        horizontalArrangement = if (m.delUsuario) Arrangement.End else Arrangement.Start,
    ) {
        Row(
            Modifier
                .widthIn(max = 340.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(fondo)
                .then(if (m.delUsuario || m.error) Modifier else Modifier.border(1.dp, c.line, RoundedCornerShape(20.dp)))
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.Top,
        ) {
            if (m.error) Icon(Ph.WarningCircle, null, tint = c.bad, modifier = Modifier.size(20.dp).padding(top = 2.dp))
            Text(m.texto, style = V4Letra.Body, color = tinta)
        }
    }
}

/** La caja para escribir: texto de hasta 4 renglones, micrófono (dictado del sistema) y enviar, los dos de 48 dp. */
@Composable
private fun Redactor(valor: String, onCambio: (String) -> Unit, onEnviar: () -> Unit, onDictar: () -> Unit, ocupado: Boolean) {
    val c = LocalV4.current
    val puedeEnviar = valor.isNotBlank() && !ocupado
    val forma = RoundedCornerShape(26.dp)
    Row(
        Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        Box(
            Modifier
                .weight(1f)
                .heightIn(min = 52.dp)
                .clip(forma)
                .background(c.card)
                .border(1.dp, c.line2, forma)
                .padding(horizontal = 18.dp, vertical = 14.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            BasicTextField(
                value = valor,
                onValueChange = onCambio,
                textStyle = V4Letra.Body.copy(color = c.tx),
                cursorBrush = SolidColor(if (c.oscuro) V4Oro.C300 else V4Oro.C600),
                maxLines = 4,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send),
                keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSend = { onEnviar() }),
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Escribe qué quieres cambiar en el mapa" },
                decorationBox = { campo ->
                    if (valor.isEmpty()) Text("Pídele un cambio al mapa", style = V4Letra.Body, color = c.tx3)
                    campo()
                },
            )
        }
        BotonRedondoRec(Ph.Microphone, "Dictar con la voz", onDictar, habilitado = !ocupado, tam = 52.dp, plano = false)
        Box(
            Modifier
                .size(52.dp)
                .alpha(if (puedeEnviar) 1f else 0.4f)
                .clip(CircleShape)
                .background(c.ink)
                .clickable(enabled = puedeEnviar, onClickLabel = "Enviar", role = Role.Button, onClick = onEnviar)
                .semantics { contentDescription = "Enviar" },
            contentAlignment = Alignment.Center,
        ) { Icon(Ph.PaperPlaneTilt, null, tint = c.onInk, modifier = Modifier.size(22.dp)) }
    }
}
