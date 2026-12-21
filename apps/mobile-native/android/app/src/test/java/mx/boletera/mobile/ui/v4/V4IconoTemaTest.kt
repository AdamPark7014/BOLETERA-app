package mx.boletera.mobile.ui.v4

import android.content.res.Configuration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** La variante de los íconos de módulo la manda la apariencia de la app, no el modo del teléfono (los cuatro cruces). */
class V4IconoTemaTest {

    private val telefonoOscuro = Configuration.UI_MODE_TYPE_NORMAL or Configuration.UI_MODE_NIGHT_YES
    private val telefonoClaro = Configuration.UI_MODE_TYPE_NORMAL or Configuration.UI_MODE_NIGHT_NO

    @Test
    fun telefonoOscuroYAppOscura() {
        assertTrue(V4IconoTema.esNoche(V4IconoTema.uiModeDeLaApp(telefonoOscuro, oscuro = true)))
    }

    @Test
    fun telefonoOscuroYAppClaraBuscaLaVarianteClara() {
        // El caso del error: antes salían los íconos de marco negro sobre fondo claro.
        assertFalse(V4IconoTema.esNoche(V4IconoTema.uiModeDeLaApp(telefonoOscuro, oscuro = false)))
    }

    @Test
    fun telefonoClaroYAppOscuraBuscaLaVarianteOscura() {
        assertTrue(V4IconoTema.esNoche(V4IconoTema.uiModeDeLaApp(telefonoClaro, oscuro = true)))
    }

    @Test
    fun telefonoClaroYAppClara() {
        assertFalse(V4IconoTema.esNoche(V4IconoTema.uiModeDeLaApp(telefonoClaro, oscuro = false)))
    }

    @Test
    fun soloCambiaElBitDeNoche() {
        val conOtrosBits = Configuration.UI_MODE_TYPE_TELEVISION or Configuration.UI_MODE_NIGHT_YES
        val resultado = V4IconoTema.uiModeDeLaApp(conOtrosBits, oscuro = false)
        assertEquals(Configuration.UI_MODE_TYPE_TELEVISION or Configuration.UI_MODE_NIGHT_NO, resultado)
        // Un teléfono que no informa noche (bits en cero) también queda en claro o en oscuro según la app.
        assertTrue(V4IconoTema.esNoche(V4IconoTema.uiModeDeLaApp(Configuration.UI_MODE_TYPE_NORMAL, oscuro = true)))
        assertFalse(V4IconoTema.esNoche(V4IconoTema.uiModeDeLaApp(Configuration.UI_MODE_TYPE_NORMAL, oscuro = false)))
    }
}
