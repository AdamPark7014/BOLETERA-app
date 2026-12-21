package mx.boletera.mobile.ui.recintos

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import mx.boletera.mobile.data.ErroresRecinto
import mx.boletera.mobile.data.RecintoNuevo
import mx.boletera.mobile.data.ReglasRecinto
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4BarraAdmin

/** «Nuevo recinto»: los mismos datos que iOS y el API (`POST admin/venues`): nombre, dirección, ciudad y estado, y el aforo si se sabe. El mapa se arma después. */
@Composable
fun CrearRecinto(vm: RecintosVM, onAtras: () -> Unit, onCreado: (id: String, nombre: String) -> Unit) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    var nombre by rememberSaveable { mutableStateOf("") }
    var ciudad by rememberSaveable { mutableStateOf("") }
    var estado by rememberSaveable { mutableStateOf("") }
    var direccion by rememberSaveable { mutableStateOf("") }
    var aforo by rememberSaveable { mutableStateOf("") }
    var errores by remember { mutableStateOf<ErroresRecinto?>(null) }

    fun enviar() {
        foco.clearFocus()
        val e = ReglasRecinto.validar(nombre, direccion, ciudad, estado, aforo)
        errores = e
        if (e.hayErrores) return
        vm.falloAlCrear = null
        vm.crear(RecintoNuevo(nombre, ciudad, estado, direccion, ReglasRecinto.leerAforo(aforo) ?: 0), onCreado)
    }

    val palabras = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next)
    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        V4BarraAdmin("Nuevo recinto", subtitulo = "Después armas su mapa", onAtras = onAtras)
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            CampoBT(nombre, { nombre = it; errores = null }, "Nombre del recinto", error = errores?.nombre, teclado = palabras)
            CampoBT(direccion, { direccion = it; errores = null }, "Dirección", error = errores?.direccion, ayuda = "Calle y número.", teclado = palabras)
            CampoBT(ciudad, { ciudad = it; errores = null }, "Ciudad", error = errores?.ciudad, teclado = palabras)
            CampoBT(estado, { estado = it; errores = null }, "Estado", error = errores?.estado, teclado = palabras)
            CampoBT(
                aforo, { aforo = it.filter { c -> c.isDigit() || c == ',' || c == ' ' }; errores = null }, "Aforo aproximado (opcional)",
                error = errores?.aforo, ayuda = "Cuántas personas caben. El mapa define los lugares después.",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { enviar() }),
            )
            vm.falloAlCrear?.let { AvisoLinea(it, peligro = true) }
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.M)) {
            BotonBT("Crear recinto", ::enviar, cargando = vm.creando)
        }
    }
}
