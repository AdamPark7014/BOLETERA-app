import XCTest
@testable import BlackTicket

// Pruebas de la interfaz Promotor: decodificación de `promoter/events` y `promoter/events/:id/summary`
// (con la forma exacta que arma `promoter-portal.service.ts`), que `internal` no llegue a ningún modelo,
// porcentajes sin dividir entre cero, selección de evento y el archivo temporal del CSV.

private func decodificar<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

private func instante(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso) ?? Date(timeIntervalSince1970: 0)
}

/// Lo que responde `GET promoter/events/:id/summary` a un rol del equipo (trae `internal`).
private let resumenDelEquipo = #"""
{
  "event": {"id":"evt_1","title":"Concierto de Año Nuevo","slug":"concierto-ano-nuevo","image":null,
            "status":"LIVE","startsAt":"2026-12-31T03:00:00.000Z","venue":{"name":"Auditorio","city":"Puebla"}},
  "totals": {"capacity":500,"sold":200,"held":10,"available":290,"orders":80,"ticketRevenue":45000.5,
             "soldValue":50000,"checkedIn":120,"checkedInLastHour":35},
  "zones": [
    {"offerId":"o1","name":"General","price":250,"capacity":400,"sold":150,"held":5,"available":245,
     "revenue":30000,"soldValue":37500},
    {"offerId":"o2","name":"VIP","price":1000,"capacity":100,"sold":50,"held":5,"available":45,
     "revenue":15000.5,"soldValue":50000}
  ],
  "daily": [
    {"day":"2026-12-10","orders":30,"tickets":70,"revenue":17500},
    {"day":"2026-12-11","orders":50,"tickets":130,"revenue":27500.5}
  ],
  "hourly": {"timezone":"America/Mexico_City","today":"2026-12-11","hour":9,
             "rows":[{"day":"2026-12-10","hour":9,"orders":3,"tickets":7,"revenue":1750},
                     {"day":"2026-12-11","hour":8,"orders":2,"tickets":4,"revenue":1000}]},
  "internal": {"collected":77777.77,"serviceFees":5555.55,"commission":4444.44,"tax":3333.33,
               "discounts":2222.22,"ticketRevenue":45000.5,"ourMargin":9999.99,"promoterNet":40556.06}
}
"""#

/// Lo mismo, como lo recibe un PROMOTER: sin `internal`.
private let resumenDelPromotor = #"""
{
  "event": {"id":"evt_1","title":"Concierto de Año Nuevo","slug":"concierto-ano-nuevo","image":null,
            "status":"LIVE","startsAt":"2026-12-31T03:00:00.000Z","venue":{"name":"Auditorio","city":"Puebla"}},
  "totals": {"capacity":500,"sold":200,"held":10,"available":290,"orders":80,"ticketRevenue":45000.5,
             "soldValue":50000,"checkedIn":120,"checkedInLastHour":35},
  "zones": [
    {"offerId":"o1","name":"General","price":250,"capacity":400,"sold":150,"held":5,"available":245,
     "revenue":30000,"soldValue":37500}
  ],
  "daily": []
}
"""#

final class PromotorTests: XCTestCase {

    // MARK: GET promoter/events

    func testEventosDecodificaListaConCamposNulosYFaltantes() throws {
        let json = #"""
        [
          {"id":"evt_1","title":"Concierto de Año Nuevo","image":"https://cdn.example.com/a.jpg","status":"SCHEDULED",
           "startsAt":"2026-12-31T03:00:00.000Z","venue":{"name":"Auditorio","city":"Puebla"},"capacity":500,"sold":125},
          {"id":"evt_2","title":"Sin sede","image":null,"status":"DRAFT","startsAt":null,"venue":null,"capacity":0,"sold":0},
          {"title":"Sin id","status":"LIVE"},
          {"id":"evt_3","title":"Faltan números","status":"LIVE","venue":{"name":"Foro"}},
          "esto no es un evento"
        ]
        """#
        let lista = try decodificar(PromotorListaEventos.self, json).eventos
        // El que no trae id y el que ni es objeto se saltan; los otros tres se conservan.
        XCTAssertEqual(lista.map { $0.id }, ["evt_1", "evt_2", "evt_3"])

        let a = lista[0]
        XCTAssertEqual(a.titulo, "Concierto de Año Nuevo")
        XCTAssertEqual(a.imagen, "https://cdn.example.com/a.jpg")
        XCTAssertEqual(a.estado, "SCHEDULED")
        XCTAssertEqual(a.etiquetaEstado, "En venta")
        XCTAssertEqual(a.sede, "Auditorio")
        XCTAssertEqual(a.ciudad, "Puebla")
        XCTAssertEqual(a.lugar, "Auditorio · Puebla")
        XCTAssertEqual(a.capacidad, 500)
        XCTAssertEqual(a.vendidos, 125)
        XCTAssertEqual(a.porcentajeVendido, 25)
        XCTAssertNotNil(a.inicio)

        let b = lista[1]
        XCTAssertNil(b.imagen)
        XCTAssertNil(b.empieza)
        XCTAssertNil(b.inicio)
        XCTAssertNil(b.sede)
        XCTAssertEqual(b.lugar, "")
        XCTAssertEqual(b.capacidad, 0)
        XCTAssertEqual(b.porcentajeVendido, 0)

        let c = lista[2]
        XCTAssertEqual(c.sede, "Foro")
        XCTAssertNil(c.ciudad)
        XCTAssertEqual(c.lugar, "Foro")
        XCTAssertEqual(c.capacidad, 0)
        XCTAssertEqual(c.vendidos, 0)
    }

    func testEventosVaciosYRespuestaQueNoEsArreglo() throws {
        XCTAssertEqual(try decodificar(PromotorListaEventos.self, "[]").eventos.count, 0)
        XCTAssertThrowsError(try decodificar(PromotorListaEventos.self, "{}"))
    }

    // MARK: GET promoter/events/:id/summary

    func testResumenDecodificaTodoLoQueManda() throws {
        let r = try decodificar(PromotorResumen.self, resumenDelEquipo)
        XCTAssertEqual(r.evento.id, "evt_1")
        XCTAssertEqual(r.evento.titulo, "Concierto de Año Nuevo")
        XCTAssertEqual(r.evento.slug, "concierto-ano-nuevo")
        XCTAssertNil(r.evento.imagen)
        XCTAssertEqual(r.evento.sede, "Auditorio")

        let t = r.totales
        XCTAssertEqual(t.capacidad, 500)
        XCTAssertEqual(t.vendidos, 200)
        XCTAssertEqual(t.apartados, 10)
        XCTAssertEqual(t.disponibles, 290)
        XCTAssertEqual(t.ordenes, 80)
        XCTAssertEqual(t.ingresoBoletos, 45000.5, accuracy: 0.001)
        XCTAssertEqual(t.valorVendido, 50000, accuracy: 0.001)
        XCTAssertEqual(t.adentro, 120)
        XCTAssertEqual(t.adentroUltimaHora, 35)
        XCTAssertEqual(t.porcentajeVendido, 40)
        XCTAssertEqual(t.porcentajeAdentro, 60)
        XCTAssertEqual(t.porEntrar, 80)

        XCTAssertEqual(r.zonas.count, 2)
        XCTAssertEqual(r.zonas[0].id, "o1")
        XCTAssertEqual(r.zonas[0].nombre, "General")
        XCTAssertEqual(r.zonas[0].precio, 250, accuracy: 0.001)
        XCTAssertEqual(r.zonas[0].ingreso, 30000, accuracy: 0.001)
        XCTAssertEqual(r.zonas[0].fraccionVendida, 0.375, accuracy: 0.0001)
        XCTAssertEqual(r.zonas[0].porcentajeVendido, 38)
        XCTAssertEqual(r.zonas[1].apartados, 5)

        XCTAssertEqual(r.dias.map { $0.dia }, ["2026-12-10", "2026-12-11"])
        XCTAssertEqual(r.dias[1].boletos, 130)
        XCTAssertEqual(r.dias[1].ordenes, 50)
        XCTAssertEqual(r.dias[1].ingreso, 27500.5, accuracy: 0.001)
    }

    func testResumenDelPromotorSinInternalDecodificaIgual() throws {
        let r = try decodificar(PromotorResumen.self, resumenDelPromotor)
        XCTAssertEqual(r.totales.vendidos, 200)
        XCTAssertEqual(r.zonas.count, 1)
        XCTAssertTrue(r.dias.isEmpty)
    }

    func testInternalNoSeExponeEnElModeloDePresentacion() throws {
        // El servidor manda `internal` solo al equipo, pero si llegara, no debe quedar guardado en ningún lado.
        let r = try decodificar(PromotorResumen.self, resumenDelEquipo)

        let etiquetas = Set(Mirror(reflecting: r).children.compactMap { $0.label })
        // `puerta` es el campo público `door` (entradas y salidas por día); no trae nada de `internal`.
        // `porHora` es `hourly` (ventas por hora para «Ritmo de venta»): solo día, hora, órdenes, boletos e ingreso de boletos.
        XCTAssertEqual(etiquetas, Set(["evento", "totales", "zonas", "dias", "puerta", "porHora"]))

        // Lo que lleva `porHora` es lo mismo que cada día de `dias` abierto por hora, sin comisión, cargos, IVA ni neto.
        let porHora = try XCTUnwrap(r.porHora)
        XCTAssertEqual(Set(Mirror(reflecting: porHora).children.compactMap { $0.label }),
                       Set(["zonaHoraria", "hoy", "hora", "filas"]))
        XCTAssertEqual(porHora.filas.count, 2)
        for fila in porHora.filas {
            XCTAssertEqual(Set(Mirror(reflecting: fila).children.compactMap { $0.label }),
                           Set(["dia", "hora", "ordenes", "boletos", "ingreso"]))
        }
        XCTAssertEqual(porHora.filas[0].boletos, 7)
        XCTAssertEqual(porHora.filas[0].ingreso, 1750, accuracy: 0.001)

        // Cifras que solo existen dentro de `internal`: no aparecen en ninguna parte del modelo.
        let volcado = String(describing: r)
        for secreto in ["77777.77", "5555.55", "4444.44", "3333.33", "2222.22", "9999.99", "40556.06"] {
            XCTAssertFalse(volcado.contains(secreto), "El modelo guarda \(secreto) de internal")
        }

        // Y es idéntico al que se decodifica sin `internal`.
        let sin = try decodificar(PromotorResumen.self, resumenDelEquipo.replacingOccurrences(
            of: #""internal":"#, with: #""ignorado":"#
        ))
        XCTAssertEqual(r, sin)
    }

    func testResumenTolerante() throws {
        let json = #"""
        {
          "event": {"id":"evt_9"},
          "totals": {"capacity":"300","sold":null,"ticketRevenue":"1234.50","checkedIn":7.0},
          "zones": [
            {"name":"Solo nombre","revenue":null},
            {"offerId":"z2","name":null,"price":"99.9","capacity":10,"sold":4,"held":1},
            42
          ],
          "daily": [
            {"day":"2026-12-01","tickets":3},
            {"orders":2},
            {"day":"2026-12-02","orders":1,"tickets":2,"revenue":"500"}
          ]
        }
        """#
        let r = try decodificar(PromotorResumen.self, json)
        XCTAssertEqual(r.evento.id, "evt_9")
        XCTAssertEqual(r.evento.titulo, "Evento")
        XCTAssertNil(r.evento.slug)

        XCTAssertEqual(r.totales.capacidad, 300)
        XCTAssertEqual(r.totales.vendidos, 0)
        XCTAssertEqual(r.totales.ingresoBoletos, 1234.5, accuracy: 0.001)
        XCTAssertEqual(r.totales.adentro, 7)
        // Sin `available` se calcula como el servicio: capacidad - vendidos - apartados.
        XCTAssertEqual(r.totales.disponibles, 300)

        XCTAssertEqual(r.zonas.count, 2)
        XCTAssertEqual(r.zonas[0].id, "zona-Solo nombre")
        XCTAssertEqual(r.zonas[0].ingreso, 0, accuracy: 0.001)
        XCTAssertEqual(r.zonas[1].id, "z2")
        XCTAssertEqual(r.zonas[1].nombre, "Zona sin nombre")
        XCTAssertEqual(r.zonas[1].precio, 99.9, accuracy: 0.001)
        XCTAssertEqual(r.zonas[1].disponibles, 5)

        // El día sin fecha se salta.
        XCTAssertEqual(r.dias.map { $0.dia }, ["2026-12-01", "2026-12-02"])
        XCTAssertEqual(r.dias[0].boletos, 3)
        XCTAssertEqual(r.dias[0].ordenes, 0)
        XCTAssertEqual(r.dias[1].ingreso, 500, accuracy: 0.001)
    }

    func testResumenSinTotalesNoEsUnResumen() {
        XCTAssertThrowsError(try decodificar(PromotorResumen.self, #"{"event":{"id":"x"},"zones":[]}"#))
        XCTAssertThrowsError(try decodificar(PromotorResumen.self, "[]"))
    }

    func testTotalesVaciosSonCeroYNoNegativos() throws {
        let r = try decodificar(PromotorResumen.self, #"{"totals":{"capacity":-5,"sold":-1,"checkedIn":-3}}"#)
        XCTAssertEqual(r.totales.capacidad, 0)
        XCTAssertEqual(r.totales.vendidos, 0)
        XCTAssertEqual(r.totales.adentro, 0)
        XCTAssertEqual(r.totales.porcentajeVendido, 0)
        XCTAssertEqual(r.totales.fraccionVendida, 0, accuracy: 0.0001)
        XCTAssertEqual(r.totales.porcentajeAdentro, 0)
        XCTAssertEqual(r.totales.porEntrar, 0)
        XCTAssertTrue(r.zonas.isEmpty)
        XCTAssertTrue(r.dias.isEmpty)
    }

    // MARK: Porcentajes

    func testPorcentajeNuncaDivideEntreCero() {
        XCTAssertEqual(PromotorCalculo.porcentaje(0, de: 0), 0)
        XCTAssertEqual(PromotorCalculo.porcentaje(5, de: 0), 0)
        XCTAssertEqual(PromotorCalculo.porcentaje(5, de: -10), 0)
        XCTAssertEqual(PromotorCalculo.fraccion(5, de: 0), 0, accuracy: 0.0001)
    }

    func testPorcentajeRedondeaYSeQuedaEntreCeroYCien() {
        XCTAssertEqual(PromotorCalculo.porcentaje(200, de: 500), 40)
        XCTAssertEqual(PromotorCalculo.porcentaje(1, de: 3), 33)
        XCTAssertEqual(PromotorCalculo.porcentaje(2, de: 3), 67)
        XCTAssertEqual(PromotorCalculo.porcentaje(150, de: 100), 100)
        XCTAssertEqual(PromotorCalculo.porcentaje(-3, de: 10), 0)
        XCTAssertEqual(PromotorCalculo.fraccion(1, de: 4), 0.25, accuracy: 0.0001)
        XCTAssertEqual(PromotorCalculo.fraccion(9, de: 3), 1, accuracy: 0.0001)
        XCTAssertEqual(PromotorCalculo.fraccion(-1, de: 3), 0, accuracy: 0.0001)
    }

    func testPorEntrarNuncaEsNegativo() {
        XCTAssertEqual(PromotorCalculo.porEntrar(vendidos: 200, adentro: 120), 80)
        XCTAssertEqual(PromotorCalculo.porEntrar(vendidos: 100, adentro: 100), 0)
        XCTAssertEqual(PromotorCalculo.porEntrar(vendidos: 100, adentro: 130), 0)
        XCTAssertEqual(PromotorCalculo.porEntrar(vendidos: 0, adentro: 0), 0)
    }

    func testAsistenciaConAnilloCompletoNoSePasaDeCien() {
        // Más escaneados que vendidos (cortesías, ajustes): el anillo y el porcentaje se topan en 100.
        let t = PromotorTotales(capacidad: 100, vendidos: 100, adentro: 130)
        XCTAssertEqual(t.porcentajeAdentro, 100)
        XCTAssertEqual(t.fraccionAdentro, 1, accuracy: 0.0001)
        XCTAssertEqual(t.porEntrar, 0)
    }

    // MARK: Textos

    func testEtiquetasDeEstado() {
        XCTAssertEqual(PromotorEstados.etiqueta("LIVE"), "En vivo")
        XCTAssertEqual(PromotorEstados.etiqueta("scheduled"), "En venta")
        XCTAssertEqual(PromotorEstados.etiqueta("COMPLETED"), "Terminado")
        XCTAssertEqual(PromotorEstados.etiqueta("CANCELLED"), "Cancelado")
        XCTAssertEqual(PromotorEstados.etiqueta("DRAFT"), "Borrador")
        XCTAssertEqual(PromotorEstados.etiqueta("RESCHEDULED"), "Reprogramado")
        XCTAssertEqual(PromotorEstados.etiqueta(""), "Sin estado")
        XCTAssertTrue(PromotorEstados.esTerminado("COMPLETED"))
        XCTAssertTrue(PromotorEstados.esTerminado("cancelled"))
        XCTAssertFalse(PromotorEstados.esTerminado("LIVE"))
    }

    func testPluralesDeBoletosYOrdenes() {
        XCTAssertEqual(PromotorTexto.boletos(1), "1 boleto")
        XCTAssertEqual(PromotorTexto.boletos(0), "0 boletos")
        XCTAssertEqual(PromotorTexto.ordenes(1), "1 orden")
        XCTAssertEqual(PromotorTexto.ordenes(3), "3 órdenes")
    }

    func testActualizadoHace() {
        let base = instante("2026-12-12T18:00:00Z")
        XCTAssertEqual(PromotorTiempo.haceTexto(desde: nil, ahora: base), "Sin actualizar")
        XCTAssertEqual(PromotorTiempo.haceTexto(desde: base, ahora: base.addingTimeInterval(2)), "Actualizado justo ahora")
        XCTAssertEqual(PromotorTiempo.haceTexto(desde: base, ahora: base.addingTimeInterval(12)), "Actualizado hace 12 s")
        XCTAssertEqual(PromotorTiempo.haceTexto(desde: base, ahora: base.addingTimeInterval(59)), "Actualizado hace 59 s")
        XCTAssertEqual(PromotorTiempo.haceTexto(desde: base, ahora: base.addingTimeInterval(60)), "Actualizado hace 1 min")
        XCTAssertEqual(PromotorTiempo.haceTexto(desde: base, ahora: base.addingTimeInterval(125)), "Actualizado hace 2 min")
        XCTAssertEqual(PromotorTiempo.haceTexto(desde: base, ahora: base.addingTimeInterval(3600)), "Actualizado hace 1 h")
        // Reloj adelantado: nunca sale un tiempo negativo.
        XCTAssertEqual(PromotorTiempo.haceTexto(desde: base, ahora: base.addingTimeInterval(-30)), "Actualizado justo ahora")
    }

    // MARK: Fechas y gráfica

    func testFechaDelDiaNoDependeDeLaZonaHoraria() throws {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo"))
        let fecha = try XCTUnwrap(PromotorFechas.fechaDelDia("2026-12-12", calendario: calendario))
        let c = calendario.dateComponents([.year, .month, .day, .hour], from: fecha)
        XCTAssertEqual(c.year, 2026)
        XCTAssertEqual(c.month, 12)
        XCTAssertEqual(c.day, 12)
        XCTAssertEqual(c.hour, 12)

        XCTAssertNotNil(PromotorFechas.fechaDelDia("2026-12-12T10:00:00.000Z", calendario: calendario))
        XCTAssertNil(PromotorFechas.fechaDelDia("2026-02-31", calendario: calendario))
        XCTAssertNil(PromotorFechas.fechaDelDia("2026-13-01", calendario: calendario))
        XCTAssertNil(PromotorFechas.fechaDelDia("hola", calendario: calendario))
        XCTAssertNil(PromotorFechas.fechaDelDia(nil, calendario: calendario))
    }

    func testEtiquetaDeDia() {
        let etiqueta = PromotorFechas.etiquetaDia("2026-12-12")
        XCTAssertTrue(etiqueta.contains("12"), etiqueta)
        XCTAssertTrue(etiqueta.lowercased().contains("12 dic"), etiqueta)
        XCTAssertEqual(PromotorFechas.etiquetaDia("xx"), "xx")
        XCTAssertEqual(PromotorFechas.etiquetaDia(nil), "")
    }

    func testPuntosDeLaGraficaOrdenanSaltanMalosYRespetanElLimite() {
        let dias = [
            PromotorDia(dia: "2026-12-11", ordenes: 5, boletos: 12, ingreso: 3000),
            PromotorDia(dia: "xx-xx", ordenes: 1, boletos: 1, ingreso: 1),
            PromotorDia(dia: "2026-12-09", ordenes: 2, boletos: 4, ingreso: 900),
            PromotorDia(dia: "2026-12-10", ordenes: 3, boletos: 7, ingreso: 1500.5),
        ]
        let boletos = PromotorGrafica.puntos(dias: dias, metrica: .boletos)
        XCTAssertEqual(boletos.map { $0.id }, ["2026-12-09", "2026-12-10", "2026-12-11"])
        XCTAssertEqual(boletos.map { $0.valor }, [4, 7, 12])

        let ingreso = PromotorGrafica.puntos(dias: dias, metrica: .ingreso)
        XCTAssertEqual(ingreso.map { $0.valor }, [900, 1500.5, 3000])

        let ultimos = PromotorGrafica.puntos(dias: dias, metrica: .boletos, limite: 2)
        XCTAssertEqual(ultimos.map { $0.id }, ["2026-12-10", "2026-12-11"])

        XCTAssertTrue(PromotorGrafica.puntos(dias: [], metrica: .boletos).isEmpty)
        XCTAssertTrue(PromotorGrafica.puntos(dias: dias, metrica: .boletos, limite: 0).isEmpty)
    }

    func testLaGraficaLlenaLosDiasSinVenta() throws {
        let dias = [
            PromotorDia(dia: "2026-12-09", ordenes: 2, boletos: 4, ingreso: 900),
            PromotorDia(dia: "2026-12-11", ordenes: 5, boletos: 12, ingreso: 3000),
        ]
        let puntos = PromotorGrafica.puntos(dias: dias, metrica: .boletos)
        let hoy = try XCTUnwrap(PromotorFechas.fechaDelDia("2026-12-12"))
        XCTAssertEqual(PromotorGrafica.calendarioSeguido(puntos, hoy: hoy).map { $0.valor }, [0, 0, 0, 4, 0, 12, 0])

        // Un evento pasado termina en su última venta, no en una semana de ceros.
        let despues = try XCTUnwrap(PromotorFechas.fechaDelDia("2027-02-01"))
        XCTAssertEqual(PromotorGrafica.calendarioSeguido(puntos, hoy: despues).map { $0.valor }, [0, 0, 0, 0, 4, 0, 12])
        XCTAssertTrue(PromotorGrafica.calendarioSeguido([], hoy: hoy).isEmpty)
    }

    // MARK: Selección de evento

    private func eventosDeEjemplo() -> [PromotorEvento] {
        [
            PromotorEvento(id: "A", titulo: "En vivo ahora", estado: "LIVE", empieza: "2026-12-12T16:00:00.000Z"),
            PromotorEvento(id: "B", titulo: "Próximo", estado: "SCHEDULED", empieza: "2026-12-20T02:00:00.000Z"),
            PromotorEvento(id: "C", titulo: "Ya terminó", estado: "COMPLETED", empieza: "2026-11-01T02:00:00.000Z"),
            PromotorEvento(id: "D", titulo: "Pasó sin cerrarse", estado: "SCHEDULED", empieza: "2026-12-01T02:00:00.000Z"),
            PromotorEvento(id: "E", titulo: "Cancelado", estado: "CANCELLED", empieza: "2026-12-30T02:00:00.000Z"),
            PromotorEvento(id: "F", titulo: "Sin fecha", estado: "DRAFT"),
        ]
    }

    func testSepararProximosYPasados() {
        let ahora = instante("2026-12-12T18:00:00Z")
        let grupos = PromotorSeleccion.separar(eventosDeEjemplo(), ahora: ahora)
        // Próximos: del más cercano al más lejano; el que no tiene fecha, al final.
        XCTAssertEqual(grupos.proximos.map { $0.id }, ["A", "B", "F"])
        // Pasados: del más reciente al más viejo.
        XCTAssertEqual(grupos.pasados.map { $0.id }, ["E", "D", "C"])
    }

    func testEventoActualElegidoProximoOPrimero() {
        let ahora = instante("2026-12-12T18:00:00Z")
        let lista = eventosDeEjemplo()
        XCTAssertEqual(PromotorSeleccion.eventoActual(lista: lista, elegido: "C", ahora: ahora)?.id, "C")
        XCTAssertEqual(PromotorSeleccion.eventoActual(lista: lista, elegido: nil, ahora: ahora)?.id, "A")
        XCTAssertEqual(PromotorSeleccion.eventoActual(lista: lista, elegido: "ya-no-existe", ahora: ahora)?.id, "A")

        let soloTerminado = [lista[2]]
        XCTAssertEqual(PromotorSeleccion.eventoActual(lista: soloTerminado, elegido: nil, ahora: ahora)?.id, "C")
        XCTAssertNil(PromotorSeleccion.eventoActual(lista: [], elegido: "A", ahora: ahora))
    }

    // MARK: Rutas

    func testRutasDelApi() {
        XCTAssertEqual(PromotorRutas.eventos, "promoter/events")
        XCTAssertEqual(PromotorRutas.resumen("evt_1"), "promoter/events/evt_1/summary")
        XCTAssertEqual(PromotorRutas.ventasCsv("evt_1"), "promoter/events/evt_1/sales.csv")
        // Un id raro no puede salirse de su tramo de la ruta.
        XCTAssertEqual(PromotorRutas.resumen("a b/c"), "promoter/events/a%20b%2Fc/summary")
        XCTAssertEqual(PromotorRutas.ventasCsv("../x"), "promoter/events/..%2Fx/sales.csv")
    }

    // MARK: Archivo temporal del CSV

    func testLimpiarSlug() {
        XCTAssertEqual(PromotorArchivos.limpiarSlug("concierto-ano-nuevo"), "concierto-ano-nuevo")
        XCTAssertEqual(PromotorArchivos.limpiarSlug("Concierto de Año Nuevo 2026!"), "concierto-de-ano-nuevo-2026")
        XCTAssertEqual(PromotorArchivos.limpiarSlug("  --Hola__Mundo--  "), "hola-mundo")
        XCTAssertEqual(PromotorArchivos.limpiarSlug("../../etc/passwd"), "etc-passwd")
        XCTAssertEqual(PromotorArchivos.limpiarSlug(""), "evento")
        XCTAssertEqual(PromotorArchivos.limpiarSlug(nil), "evento")
        XCTAssertEqual(PromotorArchivos.limpiarSlug("***"), "evento")

        let largo = PromotorArchivos.limpiarSlug(String(repeating: "abcd-", count: 20))
        XCTAssertLessThanOrEqual(largo.count, 48)
        XCTAssertFalse(largo.hasSuffix("-"))
        XCTAssertFalse(largo.hasPrefix("-"))
    }

    func testNombreDelArchivoDeVentas() {
        // 02:00 UTC del 13 es todavía el 12 a las 8 p. m. en la Ciudad de México.
        let ahora = instante("2026-12-13T02:00:00Z")
        XCTAssertEqual(PromotorArchivos.diaMexico(ahora), "2026-12-12")
        XCTAssertEqual(
            PromotorArchivos.nombreVentas(slug: "concierto-ano-nuevo", titulo: "X", ahora: ahora),
            "ventas-concierto-ano-nuevo-2026-12-12.csv"
        )
        // Sin slug se usa el título, ya limpio.
        XCTAssertEqual(
            PromotorArchivos.nombreVentas(slug: nil, titulo: "Concierto de Año Nuevo", ahora: ahora),
            "ventas-concierto-de-ano-nuevo-2026-12-12.csv"
        )
        XCTAssertEqual(
            PromotorArchivos.nombreVentas(slug: "", titulo: nil, ahora: ahora),
            "ventas-evento-2026-12-12.csv"
        )
        // Sin datos personales: solo letras, números, guiones y la extensión.
        let nombre = PromotorArchivos.nombreVentas(slug: "Ana López <ana@correo.com>", titulo: nil, ahora: ahora)
        XCTAssertTrue(nombre.hasPrefix("ventas-"))
        XCTAssertTrue(nombre.hasSuffix(".csv"))
        XCTAssertFalse(nombre.contains("@"))
        XCTAssertFalse(nombre.contains(" "))
    }

    func testEscribirTemporalConservaLosBytesYElNombreEsSeguro() throws {
        let carpeta = FileManager.default.temporaryDirectory
            .appendingPathComponent("promotor-pruebas-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: carpeta) }

        // El servidor manda el CSV con BOM (EF BB BF): se guarda tal cual para que Excel lea los acentos.
        var bytes = Data([0xEF, 0xBB, 0xBF])
        bytes.append(Data("Orden,Fecha (hora de México),Zona,Boletos,Importe de boletos\nBT-1,12/12/26 8:00 p.m.,General,2,500.00\n".utf8))

        let url = try PromotorArchivos.escribirTemporal(bytes, nombre: "../ventas-x.csv", en: carpeta)
        XCTAssertEqual(url.lastPathComponent, "ventas-x.csv")
        XCTAssertEqual(
            url.deletingLastPathComponent().resolvingSymlinksInPath().path,
            carpeta.resolvingSymlinksInPath().path
        )
        XCTAssertEqual(try Data(contentsOf: url), bytes)

        // Escribir otra vez el mismo nombre reemplaza, no falla.
        let nuevos = Data("Orden\nBT-2\n".utf8)
        let otra = try PromotorArchivos.escribirTemporal(nuevos, nombre: "ventas-x.csv", en: carpeta)
        XCTAssertEqual(otra.lastPathComponent, "ventas-x.csv")
        XCTAssertEqual(try Data(contentsOf: otra), nuevos)

        PromotorArchivos.borrar(otra)
        XCTAssertFalse(FileManager.default.fileExists(atPath: otra.path))
        // Borrar lo que ya no existe no es error.
        PromotorArchivos.borrar(otra)
    }

    func testEscribirTemporalRechazaArchivoVacioONombreSinSentido() {
        let carpeta = FileManager.default.temporaryDirectory
        XCTAssertThrowsError(try PromotorArchivos.escribirTemporal(Data(), nombre: "ventas-x.csv", en: carpeta)) { error in
            XCTAssertEqual(error as? PromotorArchivoError, .vacio)
        }
        XCTAssertThrowsError(try PromotorArchivos.escribirTemporal(Data("a".utf8), nombre: "..", en: carpeta)) { error in
            XCTAssertEqual(error as? PromotorArchivoError, .noSePudoGuardar)
        }
        XCTAssertThrowsError(try PromotorArchivos.escribirTemporal(Data("a".utf8), nombre: "", en: carpeta)) { error in
            XCTAssertEqual(error as? PromotorArchivoError, .noSePudoGuardar)
        }
    }
}

// MARK: Modelo de eventos (con UserDefaults propio)

@MainActor
final class PromotorModeloTests: XCTestCase {

    private func nuevosDefaults() -> UserDefaults {
        let nombre = "PromotorPruebas-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: nombre) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: nombre)
        return defaults
    }

    private let ahora = instante("2026-12-12T18:00:00Z")

    private func dosEventos() -> [PromotorEvento] {
        [
            PromotorEvento(id: "A", titulo: "Hoy", estado: "LIVE", empieza: "2026-12-12T16:00:00.000Z", capacidad: 100, vendidos: 50),
            PromotorEvento(id: "B", titulo: "Después", estado: "SCHEDULED", empieza: "2026-12-20T02:00:00.000Z", capacidad: 200, vendidos: 10),
        ]
    }

    func testConUnSoloEventoSeEligeSolo() {
        let modelo = PromotorEventosModelo(defaults: nuevosDefaults())
        XCTAssertNil(modelo.actual)
        modelo.aplicar([PromotorEvento(id: "X", titulo: "Único", estado: "COMPLETED", empieza: "2026-01-01T00:00:00.000Z")], ahora: ahora)
        XCTAssertEqual(modelo.elegidoId, "X")
        XCTAssertEqual(modelo.actual?.titulo, "Único")
    }

    func testElegirSeRecuerdaEnLaSiguienteVez() {
        let defaults = nuevosDefaults()
        let primero = PromotorEventosModelo(defaults: defaults)
        primero.aplicar(dosEventos(), ahora: ahora)
        XCTAssertEqual(primero.elegidoId, "A")

        primero.elegir("B")
        XCTAssertEqual(primero.elegidoId, "B")
        XCTAssertEqual(defaults.string(forKey: PromotorAjustes.claveEvento), "B")

        let segundo = PromotorEventosModelo(defaults: defaults)
        segundo.aplicar(dosEventos(), ahora: ahora)
        XCTAssertEqual(segundo.elegidoId, "B")
        XCTAssertEqual(segundo.actual?.id, "B")
    }

    func testEventoGuardadoQueYaNoExisteCaeAlProximo() {
        let defaults = nuevosDefaults()
        defaults.set("viejo", forKey: PromotorAjustes.claveEvento)
        let modelo = PromotorEventosModelo(defaults: defaults)
        modelo.aplicar(dosEventos(), ahora: ahora)
        XCTAssertEqual(modelo.elegidoId, "A")
        XCTAssertEqual(modelo.actual?.id, "A")
    }

    func testRefrescarLaListaConservaLoElegidoYQuitaElAvisoYElSinPermiso() {
        let modelo = PromotorEventosModelo(defaults: nuevosDefaults())
        modelo.aplicar(dosEventos(), ahora: ahora)
        modelo.elegir("B")
        modelo.aplicar(dosEventos(), ahora: ahora)
        XCTAssertEqual(modelo.elegidoId, "B")
        XCTAssertFalse(modelo.sinPermiso)
        XCTAssertNil(modelo.aviso)
    }

    func testSiLeQuitanElEventoElegidoSeAbreElProximo() {
        let modelo = PromotorEventosModelo(defaults: nuevosDefaults())
        modelo.aplicar(dosEventos(), ahora: ahora)
        modelo.elegir("B")
        modelo.aplicar([dosEventos()[0]], ahora: ahora)
        XCTAssertEqual(modelo.elegidoId, "A")
    }

    func testListaVaciaNoAbreNada() {
        let modelo = PromotorEventosModelo(defaults: nuevosDefaults())
        modelo.aplicar([], ahora: ahora)
        XCTAssertNil(modelo.elegidoId)
        XCTAssertNil(modelo.actual)
        XCTAssertEqual(modelo.estado.valor?.count, 0)
    }
}
