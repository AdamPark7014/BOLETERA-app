package mx.boletera.mobile.ui.taquilla

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.v4.V4EquipoTema
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Cobrar > Mixto a 411 dp: lo que falta («Escribe cuánto paga en efectivo.») quedaba bajo la barra del botón. Se monta el armazón
 * y el pie reales de la hoja con un contenido más alto que la pantalla. Deja las capturas en `app/build/capturas/`.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = Application::class, qualifiers = "w411dp-h731dp-xxhdpi")
class TaquillaCobroPantallaTest {
    @get:Rule
    val regla = createAndroidComposeRule<ComponentActivity>()

    private val aviso = "Escribe cuánto paga en efectivo."
    private val boton = "Aprobada: registrar venta mixta"

    @Test
    fun normal() = seVeSobreElBoton("normal")

    /** Con el teclado abierto quedan unos 420 dp de alto. */
    @Test
    @Config(qualifiers = "w411dp-h420dp-xxhdpi")
    fun conElTecladoAbierto() = seVeSobreElBoton("teclado")

    @Test
    fun conLetraGrande() = seVeSobreElBoton("letra-1.3", escala = 1.3f)

    private fun seVeSobreElBoton(caso: String, escala: Float = 1f) {
        regla.setContent {
            val densidad = LocalDensity.current.density
            CompositionLocalProvider(LocalDensity provides Density(densidad, escala)) {
                V4EquipoTema {
                    PaginaDeCobro(
                        encabezado = { Box(Modifier.fillMaxWidth().height(152.dp)) },
                        contenido = { Box(Modifier.fillMaxWidth().height(900.dp)) },
                        pie = {
                            PieDeCobro(AccionDeCobro(boton, false) {}, cargando = false, error = null, aviso = aviso, apaisado = false)
                        },
                    )
                }
            }
        }
        val texto = regla.onNodeWithText(aviso).assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        val tecla = regla.onNodeWithText(boton).assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        assertTrue("El aviso se cruza con el botón: $texto / $tecla", texto.height > 0f && texto.bottom <= tecla.top)
        capturar(caso)
    }

    private fun capturar(caso: String) {
        regla.waitForIdle()
        regla.runOnUiThread {
            val vista = regla.activity.window.decorView
            val imagen = Bitmap.createBitmap(vista.width, vista.height, Bitmap.Config.ARGB_8888)
            vista.draw(Canvas(imagen))
            val carpeta = File("build/capturas").apply { mkdirs() }
            File(carpeta, "cobro-mixto-$caso.png").outputStream().use { imagen.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }
}
