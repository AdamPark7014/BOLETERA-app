package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WalletBuyerTypeTest {

    private fun boleto(extra: String) = JSONObject(
        """{"id":"t1","code":"BLT-1","section":"Platea","row":"B","seatNumber":"12","status":"SOLD",
            "signingKey":"abcd"$extra}""",
    )

    @Test
    fun boletoDeNinoTraeSuTipo() {
        val t = Wallet.parseTicket(boleto(""","buyerType":"Niño""""), orderPublicId = "BLT-ORDEN")
        assertEquals("Niño", t.buyerType)
        // El tipo no cambia dónde se sienta: la ubicación sigue siendo la misma.
        assertEquals("Platea · Fila B · Asiento 12", t.ubicacion)
        // Un boleto de piso («Fila GENERAL · Asiento 1» no dice nada) dice solo «Admisión general».
        assertEquals("Admisión general", t.copy(section = "General", row = "GENERAL", seatNumber = "1").ubicacion)
        assertEquals("Pista · Admisión general", t.copy(section = "Pista", row = "GA", seatNumber = "4").ubicacion)
    }

    @Test
    fun boletoGeneralNoTraeTipo() {
        assertNull(Wallet.parseTicket(boleto(""","buyerType":null""")).buyerType)
        assertNull(Wallet.parseTicket(boleto("")).buyerType)
        assertNull(Wallet.parseTicket(boleto(""","buyerType":"  """")).buyerType)
    }

    @Test
    fun elTipoSobreviveALaCopiaSinConexion() {
        val wallet = Wallet(
            publicId = "BLT-ORDEN",
            event = WalletEvent("ev1", "Gran concierto", "2026-12-12T21:00:00.000Z", "Auditorio"),
            rotationSeconds = 15,
            tickets = listOf(
                Wallet.parseTicket(boleto(""","buyerType":"INAPAM"""")),
                Wallet.parseTicket(JSONObject(
                    """{"id":"t2","code":"BLT-2","status":"SOLD","signingKey":"ef01"}""",
                )),
            ),
        )
        val vuelta = Wallet.fromJson(wallet.toJson())
        assertEquals("INAPAM", vuelta.tickets[0].buyerType)
        assertNull(vuelta.tickets[1].buyerType)
        assertEquals("Admisión general", vuelta.tickets[1].ubicacion)
    }

    @Test
    fun copiaGuardadaAntesDeEstaVersionSeSigueLeyendo() {
        // Una cartera guardada por la versión anterior no tiene la llave buyerType.
        val vieja = """{"publicId":"BLT-OLD","rotationSeconds":15,
            "event":{"id":"e","title":"T","startsAt":null,"venue":null},
            "tickets":[{"id":"t","code":"C","section":null,"row":null,"seatNumber":null,"status":"SOLD",
                        "signingKey":"aa","holderName":null,"gate":null,"ticketType":null,"orderPublicId":null}]}"""
        assertNull(Wallet.fromJson(vieja).tickets.single().buyerType)
    }
}
