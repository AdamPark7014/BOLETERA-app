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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import mx.boletera.mobile.data.LimitesAforo
import mx.boletera.mobile.data.RecintoNuevo
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.TopBarBT

/** «Nuevo recinto»: los mismos datos que la web (nombre, ciudad, estado, dirección y aforo). El mapa se arma después. */
@Composable
fun CrearRecinto(vm: RecintosVM, onAtras: () -> Unit, onCreado: (id: String, nombre: String) -> Unit) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    var nombre by rememberSaveable { mutableStateOf("") }
    var ciudad by rememberSaveable { mutableStateOf("") }
    var estado by rememberSaveable { mutableStateOf("") }
    var direccion by rememberSaveable { mutableStateOf("") }
    var aforo by rememberSaveable { mutableStateOf("") }
    var errorNombre by rememberSaveable { mutableStateOf<String?>(null) }
    var errorAforo by rememberSaveable { mutableStateOf<String?>(null) }

    fun enviar() {
        foco.clearFocus()
        errorNombre = if (nombre.trim().length < 2) "Escribe el nombre del recinto." else null
        val aforoLeido = if (aforo.isBlank()) null else LimitesAforo.leer(aforo)
        errorAforo = if (aforo.isNotBlank() && aforoLeido == null) LimitesAforo.mensaje() else null
        if (errorNombre != null || errorAforo != null) return
        vm.falloAlCrear = null
        vm.crear(RecintoNuevo(nombre, ciudad, estado, direccion, aforoLeido), onCreado)
    }

    val palabras = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next)
    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        TopBarBT("Nuevo recinto", subtitulo = "Después armas su mapa", onAtras = onAtras)
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Esp.Margen),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            CampoBT(nombre, { nombre = it; errorNombre = null }, "Nombre del recinto", error = errorNombre, teclado = palabras)
            CampoBT(ciudad, { ciudad = it }, "Ciudad", teclado = palabras)
            CampoBT(estado, { estado = it }, "Estado", teclado = palabras)
            CampoBT(direccion, { direccion = it }, "Dirección", teclado = palabras)
            CampoBT(
                aforo, { aforo = it.filter { c -> c.isDigit() || c == ',' || c == ' ' }; errorAforo = null }, "Aforo (opcional)",
                error = errorAforo, ayuda = "El aforo real sale del mapa; este número solo es una referencia.",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { enviar() }),
            )
            vm.falloAlCrear?.let { AvisoLinea(it, peligro = true) }
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = Esp.Margen, vertical = Esp.M)) {
            BotonBT("Crear recinto", ::enviar, cargando = vm.creando)
        }
    }
}
