import XCTest

@testable import BlackTicket

/// La lista de Eventos con cientos de eventos pasados (la cuenta real tiene 530) y la carga de fotos.
final class V4ListaGrandeTests: XCTestCase {

    private func evento(_ n: Int, estado: String = "COMPLETED", inicia: String? = nil) -> AdminEvento {
        let dia: String = String(format: "%04d-%02d-%02dT02:00:00.000Z", 2020 + n / 336, 1 + (n / 28) % 12, 1 + n % 28)
        return AdminEvento(
            id: "e\(n)", titulo: "Evento \(n)", estado: estado, inicia: inicia ?? dia, termina: nil, recinto: "Teatro", ciudad: "Puebla",
            aforo: 100, ordenesRegistradas: nil, imagen: "/media/posters/\(n).jpg")
    }

    private var ahora: Date { Formato.fecha("2026-12-27T18:00:00.000Z") ?? Date() }

    private var muchos: [AdminEvento] {
        (0..<529).map { (n: Int) -> AdminEvento in evento(n) } + [evento(900, estado: "SCHEDULED", inicia: "2027-01-10T02:00:00.000Z")]
    }

    func testAgruparQuinientosEventosEsInmediato() {
        let lista: [AdminEvento] = muchos
        let inicio: Date = Date()
        for _ in 0..<5 {
            _ = V4AdminListaEventos.grupos(eventos: lista, filtro: .todos, texto: "", riesgoPorId: [:], ahora: ahora)
        }
        XCTAssertLessThan(Date().timeIntervalSince(inicio), 1.5)
    }

    func testEnTodosLosPasadosSeRecortanYAlBuscarNo() {
        let grupos: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: muchos, filtro: .todos, texto: "", riesgoPorId: [:], ahora: ahora)
        XCTAssertEqual(grupos.map(\.titulo), ["Próximos", "Pasados"])
        let recorte = V4AdminListaEventos.aLaVista(grupos[1], filtro: .todos, texto: "")
        XCTAssertEqual(recorte.eventos.count, V4AdminListaEventos.pasadosEnTodos)
        XCTAssertEqual(recorte.resto, 529 - V4AdminListaEventos.pasadosEnTodos)
        XCTAssertEqual(V4AdminListaEventos.aLaVista(grupos[0], filtro: .todos, texto: "").resto, 0)
        XCTAssertEqual(V4AdminListaEventos.aLaVista(grupos[1], filtro: .pasados, texto: "").eventos.count, 529)
        XCTAssertEqual(V4AdminListaEventos.aLaVista(grupos[1], filtro: .todos, texto: "evento").eventos.count, 529)
    }

    func testLaFotoSeReduceALoQueCubreElMarco() {
        // Cartel de 900×1200 en un marco de 256×384 px: manda el alto.
        XCTAssertEqual(V4FotoCache.ladoLargo(original: CGSize(width: 900, height: 1200), pixeles: CGSize(width: 256, height: 384)), 384)
        // Nunca se agranda.
        XCTAssertEqual(V4FotoCache.ladoLargo(original: CGSize(width: 100, height: 200), pixeles: CGSize(width: 900, height: 900)), 200)
        XCTAssertEqual(V4FotoCache.escalon(CGSize(width: 84, height: 112), escala: 3), CGSize(width: 256, height: 384))
    }

    func testReducirDevuelveUnaFotoChica() {
        let grande: UIImage = UIGraphicsImageRenderer(size: CGSize(width: 900, height: 1200)).image { (c: UIGraphicsImageRendererContext) in
            c.fill(CGRect(x: 0, y: 0, width: 900, height: 1200))
        }
        guard let datos = grande.jpegData(compressionQuality: 0.8) else { return XCTFail("sin datos") }
        let chica: UIImage? = V4FotoCache.reducir(datos, pixeles: CGSize(width: 256, height: 384))
        XCTAssertEqual(Int(chica?.size.height ?? 0), 384)
        XCTAssertNil(V4FotoCache.reducir(Data("no es foto".utf8), pixeles: CGSize(width: 64, height: 64)))
    }

    func testCadaRespaldoTieneSuIconoAColor() {
        for icono in ["mic", "music", "guitar", "theater", "laugh", "ball", "trophy", "family", "talk", "ticket", nil] as [String?] {
            let glifo: String = V4Modulo.glifoDelEvento(icono: icono, categoria: nil)
            guard let clave = V4Modulo.iconoDelGlifo(glifo) else { XCTFail("\(glifo) sin ícono"); continue }
            XCTAssertTrue(V4IconoModulo.tieneImagen(clave), clave)
        }
    }
}
