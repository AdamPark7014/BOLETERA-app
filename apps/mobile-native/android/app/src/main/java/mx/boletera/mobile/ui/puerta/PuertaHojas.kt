package mx.boletera.mobile.ui.puerta

import mx.boletera.mobile.data.Aparato
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.CodigoEscrito
import mx.boletera.mobile.data.ModoPuerta
import mx.boletera.mobile.data.PuertaElegida
import mx.boletera.mobile.data.ReglasDeshacer
import mx.boletera.mobile.data.codigoLegible
import mx.boletera.mobile.ui.BtVeredicto
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.taquilla.AlturaBotonPrincipal
import mx.boletera.mobile.ui.taquilla.BotonContorno
import mx.boletera.mobile.ui.taquilla.BotonGrande
import mx.boletera.mobile.ui.taquilla.HojaInferior
import mx.boletera.mobile.ui.taquilla.Texto
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.v4Cristal

/** Las hojas de la puerta: elegir mi puerta (P1), escribir el código (P3), confirmar un «deshacer» (P4) y llamar a supervisión. */

/** Letra más grande que se dibuja en las hojas: con 2.0 el campo y el botón no caben juntos. */
private const val LETRA_TOPE_HOJA = 1.5f

// ───────────────────────── Chip de «mi puerta» ─────────────────────────

/** «Puerta Norte ▾»: la puerta que se eligió; tocarla abre la lista. Solo sale si hay dos o más puertas (o ya se eligió una). */
@Composable
internal fun ChipDePuerta(vm: PuertaViewModel, sobreCamara: Boolean, modifier: Modifier = Modifier) {
    if (!vm.hayQueElegirPuerta) return
    val c = LocalV4.current
    val elegida = vm.puertaElegida
    val texto = when {
        elegida == null -> "Elige tu puerta"
        elegida.id == null -> "Sin puerta"
        else -> elegida.nombre
    }
    // Diseño v4: cápsula de cristal con la puerta, su glifo y el chevrón. Verde cuando ya hay puerta, ámbar cuando falta.
    Row(
        modifier
            .heightIn(min = 56.dp)
            .v4Cristal(RoundedCornerShape(28.dp), if (sobreCamara) Color.Black.copy(alpha = 0.55f) else c.card)
            .clickable(role = Role.Button, onClickLabel = "Cambiar de puerta") { vm.abrirHojaDePuerta() }
            .padding(start = 16.dp, end = 12.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(V4GlEquipo.DoorRegular, if (elegida?.id != null) c.ok else c.warn, tam = 24.dp)
        Spacer(Modifier.width(8.dp))
        Text(
            texto,
            color = c.tx,
            style = V4Letra.Strong.copy(fontSize = 17.sp),
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
        Spacer(Modifier.width(6.dp))
        V4Icono(V4Gl.CaretDown, c.tx2, tam = 18.dp)
    }
}

// ───────────────────────── Elegir mi puerta (P1) ─────────────────────────

/**
 * «¿Por cuál puerta entras?»: se pregunta una vez por función. Con reglas por puerta no se puede dejar sin elegir (dejaría pasar
 * boletos de otra puerta sin avisar); sin reglas, «Sin puerta» solo cuenta y no valida la puerta.
 */
@Composable
internal fun HojaElegirPuerta(vm: PuertaViewModel) {
    val piel = LocalPiel.current
    val datos = vm.puertas ?: return
    val omitible = vm.puedeOmitirPuerta
    val pie: (@Composable ColumnScope.() -> Unit)? =
        if (omitible) {
            { BotonContorno("Sin puerta · solo contar", vm::omitirPuerta) }
        } else {
            null
        }
    HojaInferior(onCerrar = vm::cerrarHojaDePuerta, pie = pie) {
        ConLetraAcotada(LETRA_TOPE_HOJA) {
            Texto("¿Por cuál puerta entras?", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            Texto(
                if (datos.hayReglas) {
                    "Cada puerta deja pasar solo sus boletos. Si llega uno de otra puerta verás PUERTA EQUIVOCADA y no se marca."
                } else {
                    "Así el conteo dice cuánta gente pasa por tu puerta."
                },
                color = piel.tintaSuave,
                modifier = Modifier.padding(bottom = 10.dp),
            )
            datos.puertas.forEach { p ->
                val elegida = vm.puertaElegida?.id == p.id
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp)
                        .heightIn(min = 72.dp)
                        .background(piel.superficie, RoundedCornerShape(18.dp))
                        .border(if (elegida) 2.dp else 1.dp, if (elegida) piel.exito else piel.borde, RoundedCornerShape(18.dp))
                        .clickable(role = Role.RadioButton, onClickLabel = "Elegir ${p.titulo}") { vm.elegirPuerta(PuertaElegida(p.id, p.titulo)) }
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Texto(p.titulo, tamano = 20.sp, peso = FontWeight.Bold, maxLineas = 2)
                        p.reglaEnPalabras?.let { Texto("Entran: $it", color = piel.tintaSuave, maxLineas = 3) }
                    }
                    if (elegida) {
                        Spacer(Modifier.width(8.dp))
                        Icon(Ph.CheckCircleFill, contentDescription = "Tu puerta", tint = piel.exito, modifier = Modifier.size(28.dp))
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

// ───────────────────────── Escribir el código (P3) ─────────────────────────

/** Cuando el QR no se lee (pantalla rota, papel mojado): se teclea el código del boleto y pasa por el mismo veredicto. */
@Composable
internal fun HojaCodigoManual(vm: PuertaViewModel, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    var texto by rememberSaveable { mutableStateOf("") }
    var intento by rememberSaveable { mutableStateOf(false) }
    val foco = remember { FocusRequester() }
    // Lo que dijo la puerta al mandarlo (por ejemplo «se está validando otro boleto»): la hoja NO se cierra y el código queda escrito.
    var avisoDeEnvio by remember { mutableStateOf<String?>(null) }
    val motivo = (if (intento) CodigoEscrito.motivoInvalido(texto) else null) ?: avisoDeEnvio
    val entrada = vm.modo == ModoPuerta.ENTRADA
    val enviar: () -> Unit = {
        val problema = vm.leidoEscrito(texto)
        if (problema == null) {
            onCerrar()
        } else {
            intento = true
            avisoDeEnvio = problema
        }
    }
    LaunchedEffect(Unit) {
        delay(250)
        runCatching { foco.requestFocus() }
    }
    HojaInferior(
        onCerrar = onCerrar,
        pie = {
            ConLetraAcotada(LETRA_TOPE_HOJA) {
                BotonGrande(
                    if (entrada) "Validar entrada" else "Validar salida",
                    onClick = enviar,
                    habilitado = texto.isNotBlank(),
                    fondo = fondoDelModo(vm.modo),
                    tinta = Color.White,
                    alto = AlturaBotonPrincipal,
                )
                Spacer(Modifier.height(8.dp))
                BotonContorno("Cancelar", onCerrar)
            }
        },
    ) {
        ConLetraAcotada(LETRA_TOPE_HOJA) {
            Texto("Escribe el código del boleto", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            Texto(
                "Está impreso junto al QR y empieza con BLT-. Pasa por el mismo veredicto que el QR.",
                color = piel.tintaSuave,
                modifier = Modifier.padding(bottom = if (vm.hayRed) 10.dp else 4.dp),
            )
            // Sin señal el código escrito no se puede comprobar contra la lista del teléfono: se dice antes de que lo escriban, no después.
            if (!vm.hayRed) {
                Texto(
                    "Sin señal: un código escrito no se valida hasta que regrese la señal. Con el QR sí.",
                    color = piel.aviso,
                    peso = FontWeight.SemiBold,
                    modifier = Modifier.padding(bottom = 10.dp),
                )
            }
            OutlinedTextField(
                value = texto,
                onValueChange = {
                    texto = it.take(CodigoEscrito.LARGO_MAXIMO + 8)
                    intento = false
                    avisoDeEnvio = null
                },
                modifier = Modifier.fillMaxWidth().heightIn(min = 64.dp).focusRequester(foco),
                placeholder = { Texto("BLT-0123456789ABCDEF", color = piel.tintaSuave, maxLineas = 1) },
                singleLine = true,
                isError = motivo != null,
                textStyle = TextStyle(color = piel.tinta, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { enviar() }),
                shape = RoundedCornerShape(16.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = piel.acento,
                    unfocusedBorderColor = piel.borde,
                    cursorColor = piel.acento,
                    errorBorderColor = piel.peligro,
                ),
            )
            motivo?.let { Texto(it, color = piel.peligro, peso = FontWeight.SemiBold, modifier = Modifier.padding(top = 8.dp)) }
            Spacer(Modifier.height(8.dp))
        }
    }
}

// ───────────────────────── Deshacer una entrada (P4) ─────────────────────────

/** «¿Deshacer la entrada de Ana?»: siempre se confirma; el boleto vuelve a quedar sin usar y el conteo baja en uno. */
@Composable
internal fun HojaDeshacer(vm: PuertaViewModel) {
    val piel = LocalPiel.current
    val pd = vm.porDeshacer ?: return
    HojaInferior(
        onCerrar = vm::cancelarDeshacer,
        pie = {
            ConLetraAcotada(LETRA_TOPE_HOJA) {
                BotonGrande(
                    "Sí, deshacer la entrada",
                    onClick = vm::confirmarDeshacer,
                    cargando = vm.deshaciendo,
                    fondo = BtVeredicto.Rechazo.fondo,
                    tinta = BtVeredicto.Rechazo.letra,
                    alto = AlturaBotonPrincipal,
                )
                Spacer(Modifier.height(8.dp))
                BotonContorno("No, dejarla", vm::cancelarDeshacer, habilitado = !vm.deshaciendo)
            }
        },
    ) {
        ConLetraAcotada(LETRA_TOPE_HOJA) {
            Texto(
                ReglasDeshacer.pregunta(pd.nombre?.takeIf { it.isNotBlank() } ?: codigoLegible(pd.codigo)),
                tamano = 22.sp,
                peso = FontWeight.Bold,
                modifier = Modifier.padding(vertical = 8.dp),
            )
            Texto(ReglasDeshacer.EXPLICACION, color = piel.tintaSuave)
            codigoLegible(pd.codigo).takeIf { it.isNotEmpty() }?.let {
                Texto("Boleto $it", color = piel.tintaSuave, modifier = Modifier.padding(top = 6.dp))
            }
            vm.errorDeshacer?.let {
                Texto(it, color = piel.peligro, peso = FontWeight.SemiBold, modifier = Modifier.padding(top = 10.dp))
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

// ───────────────────────── Dejar pasar a mano ─────────────────────────

/** Confirmación antes de dejar pasar a alguien que la puerta no pudo comprobar: queda a nombre de quien la opera. */
@Composable
internal fun HojaDejarPasar(vm: PuertaViewModel) {
    val piel = LocalPiel.current
    HojaInferior(
        onCerrar = vm::cancelarDejarPasar,
        pie = {
            ConLetraAcotada(LETRA_TOPE_HOJA) {
                BotonGrande("Sí, dejar pasar", onClick = vm::confirmarDejarPasar, alto = AlturaBotonPrincipal)
                Spacer(Modifier.height(8.dp))
                BotonContorno("No, volver", vm::cancelarDejarPasar)
            }
        },
    ) {
        ConLetraAcotada(LETRA_TOPE_HOJA) {
            Texto("¿Dejar pasar a mano?", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            Texto("Queda registrado tu nombre, la hora y la puerta. Hazlo solo si revisaste el boleto en su app.", color = piel.tintaSuave)
            Spacer(Modifier.height(8.dp))
        }
    }
}

// ───────────────────────── Llamar a supervisión ─────────────────────────

/** Abre el marcador del teléfono con el número (no llama solo: la persona toca «llamar»). No pide permisos. */
internal fun marcarNumero(ctx: Context, telefono: String) {
    val intento = Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(telefono))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { ctx.startActivity(intento) }
}

/**
 * «Llamar a supervisión» a un toque. La API no tiene un teléfono de supervisión: el primero que lo necesita lo escribe una vez y
 * queda guardado en este teléfono.
 */
@Composable
internal fun HojaSupervision(vm: PuertaViewModel, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    val ctx = LocalContext.current
    val guardado = vm.telefonoDeSupervision
    var editando by rememberSaveable { mutableStateOf(guardado == null) }
    var numero by rememberSaveable { mutableStateOf(guardado.orEmpty()) }
    val soloDigitos = numero.count { it.isDigit() }
    HojaInferior(
        onCerrar = onCerrar,
        pie = {
            ConLetraAcotada(LETRA_TOPE_HOJA) {
                if (editando) {
                    BotonGrande(
                        "Guardar y llamar",
                        onClick = {
                            vm.guardarTelefonoDeSupervision(numero)
                            marcarNumero(ctx, numero.filter { it.isDigit() || it == '+' })
                            onCerrar()
                        },
                        habilitado = soloDigitos >= 7,
                        alto = AlturaBotonPrincipal,
                        icono = Ph.Phone,
                    )
                } else {
                    BotonGrande(
                        "Llamar a $guardado",
                        onClick = {
                            marcarNumero(ctx, guardado.orEmpty())
                            onCerrar()
                        },
                        alto = AlturaBotonPrincipal,
                        icono = Ph.Phone,
                    )
                    Spacer(Modifier.height(8.dp))
                    BotonContorno("Cambiar el número", { editando = true })
                }
                Spacer(Modifier.height(8.dp))
                BotonContorno("Cancelar", onCerrar)
            }
        },
    ) {
        ConLetraAcotada(LETRA_TOPE_HOJA) {
            Texto("Llamar a supervisión", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            if (editando) {
                Texto(
                    "Escribe el número de quien supervisa esta puerta. Se queda guardado en este ${Aparato.nombre}.",
                    color = piel.tintaSuave,
                    modifier = Modifier.padding(bottom = 10.dp),
                )
                OutlinedTextField(
                    value = numero,
                    onValueChange = { numero = it.take(20) },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 64.dp),
                    placeholder = { Texto("222 123 4567", color = piel.tintaSuave, maxLineas = 1) },
                    singleLine = true,
                    textStyle = TextStyle(color = piel.tinta, fontSize = 22.sp, fontWeight = FontWeight.SemiBold),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
                    shape = RoundedCornerShape(16.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = piel.acento,
                        unfocusedBorderColor = piel.borde,
                        cursorColor = piel.acento,
                    ),
                )
            } else {
                Texto("Se abre el marcador con $guardado; tú tocas «llamar».", color = piel.tintaSuave)
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}
