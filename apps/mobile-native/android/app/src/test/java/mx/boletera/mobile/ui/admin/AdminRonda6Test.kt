package mx.boletera.mobile.ui.admin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 6 del capataz en el admin: tableta con columna de lectura, sede sin ciudad repetida, chips y pestañas. */
class AdminRonda6Test {

    @Test fun enTabletaVerticalLaColumnaEsDeLectura() {
        assertEquals(560, anchoMaximoContenido(ClaseDeAncho.MEDIA))
    }

    @Test fun enTeléfonoYEnTabletaAcostadaSeQuedaEn720() {
        assertEquals(720, anchoMaximoContenido(ClaseDeAncho.COMPACTA))
        assertEquals(720, anchoMaximoContenido(ClaseDeAncho.EXPANDIDA))
    }

    private val nbsp = '\u00A0'

    @Test fun laCiudadQueYaEstaEnLaSedeNoSeRepite() {
        // ADM-A4-14
        assertEquals("Arena Ciudad de México", textoLugar("Arena Ciudad de México · Ciudad de México"))
        assertEquals("Arena Ciudad de México", textoLugar("Arena Ciudad de México · ciudad de mexico"))
    }

    @Test fun sedeYCiudadDistintasSeQuedanLasDos() {
        assertEquals("Auditorio Telmex$nbsp· Guadalajara", textoLugar("Auditorio Telmex · Guadalajara"))
    }

    @Test fun dosTrozosIgualesDejanUno() {
        assertEquals("Monterrey", textoLugar("Monterrey · Monterrey"))
    }

    @Test fun sinSedeSoloLaCiudad() {
        assertEquals("Puebla", textoLugar("Puebla"))
        assertEquals("Foro Sol$nbsp· CDMX", lugarCorto("Foro Sol · Ciudad de México"))
        assertEquals("Arena Ciudad de México", lugarCorto("Arena Ciudad de México · Ciudad de México"))
        assertEquals("", textoLugar(""))
    }

    @Test fun laClaveDeLugarIgnoraAcentosYMayusculas() {
        assertEquals("ciudad de mexico", claveDeLugar("  Ciudad de México "))
        assertTrue(claveDeLugar("Querétaro") == claveDeLugar("QUERETARO"))
    }
}
