import SwiftUI
import UIKit
import XCTest
@testable import BlackTicket

/// El sistema v4 del iPhone: tipos registrados, glifos y módulos del catálogo, matiz del evento, el arte que manda el API
/// (`artwork`, CON y SIN él), el anclaje por punto focal y la lógica de la ficha del evento.
final class V4SistemaTests: XCTestCase {

    // MARK: Fuentes y glifos

    func testLasSeisFuentesQuedaronRegistradas() {
        for nombre in V4Fuente.todas {
            XCTAssertNotNil(UIFont(name: nombre, size: 17), "Falta registrar la fuente \(nombre) (UIAppFonts + Resources/Fonts)")
        }
    }

    func testCadaGlifoDelCatalogoDeModulosExisteEnElCatalogoDeImagenes() {
        for modulo in V4Catalogo {
            let recurso: String = V4Glifo.recurso(modulo.glifo, .relleno)
            XCTAssertNotNil(UIImage(named: recurso), "Falta el glifo \(modulo.glifo) (\(recurso)) del módulo \(modulo.id)")
        }
    }

    func testLosGlifosQueUsaLaFichaDelEventoExisten() {
        let usados: [(String, V4Peso)] = [
            ("caret-left", .negrita), ("sparkle", .relleno), ("heart", .regular), ("heart", .relleno), ("export", .regular),
            ("navigation-arrow", .relleno), ("arrows-out", .regular), ("cube", .regular), ("map-trifold", .regular),
            ("ticket", .relleno), ("credit-card", .relleno), ("info", .regular), ("clock-countdown", .relleno), ("x-circle", .relleno),
        ]
        for (nombre, peso) in usados {
            XCTAssertNotNil(UIImage(named: V4Glifo.recurso(nombre, peso)), "Falta el glifo \(nombre) (\(peso))")
        }
    }

    func testSinImagenDeModuloSeUsaElMosaicoNeutro() {
        XCTAssertFalse(V4IconoModulo.tieneImagen("clave-que-no-existe"))
        XCTAssertEqual(V4IconoModulo.recurso("musica"), "v4_mod_musica")
    }

    func testUnaCategoriaDesconocidaCaeEnOtros() {
        XCTAssertEqual(V4Catalogos.categoria(nil).id, V4Catalogos.categoria("NO-EXISTE").id)
        XCTAssertEqual(V4Catalogos.categoria("MUSIC").id, "musica")
    }

    // MARK: Matiz del evento

    func testSinMatizElEventoTomaElDeLaMarca() {
        XCTAssertEqual(V4Tinte(matiz: nil, oscuro: false).matiz, 38)
        XCTAssertEqual(V4Tinte(matiz: .nan, oscuro: true).matiz, 38)
        XCTAssertEqual(V4Tinte(matiz: 247, oscuro: false).matiz, 247)
    }

    func testLaRampaDeZonasNuncaSeSaleDeLosOchoPasos() {
        let t: V4Tinte = V4Tinte(matiz: 247, oscuro: false)
        XCTAssertEqual(t.rampa.count, 8)
        XCTAssertEqual(V4Tinte.pasosOscuros.count, V4Tinte.pasosClaros.count)
        XCTAssertEqual(t.zona(-3), t.rampa[0])
        XCTAssertEqual(t.zona(0), t.rampa[0])
        XCTAssertEqual(t.zona(2), t.rampa[3])
        XCTAssertEqual(t.zona(40), t.rampa[7])
    }

    func testLaLeyendaYElPlanoRepartenIgualLosColoresDeZona() {
        // El plano va de la más barata a la más cara (`tramosDePrecio`); la leyenda, de la más cara a la más barata.
        let paleta: [UInt32] = V4Tinte.rampaDelPlano(matiz: 215)
        for total in 1...8 {
            let precios: [Double] = (1...total).map { (n: Int) -> Double in Double(n) * 100 }
            let tramos: [TramoPrecio] = ZonasMapa.tramosDePrecio(precios, paleta: paleta)
            for puesto in 0..<total {
                let paso: Int = V4Tinte.paso(puesto: puesto, de: total)
                XCTAssertEqual(tramos[total - 1 - puesto].color, paleta[paleta.count - 1 - paso], "puesto \(puesto) de \(total)")
            }
        }
        XCTAssertEqual(V4Tinte.paso(puesto: 0, de: 3), 0)
        XCTAssertEqual(V4Tinte.paso(puesto: 9, de: 3), 7)
    }

    /// Los textos de estado se leen sobre su fondo, sobre la tarjeta y sobre la pantalla (4.5:1), en claro y en oscuro.
    func testLosTextosDeEstadoSeLeenEnClaroYEnOscuro() {
        for c in [V4Paleta.marfil, V4Paleta.noche] {
            let rasgos = UITraitCollection(userInterfaceStyle: c.oscuro ? .dark : .light)
            func rgba(_ color: Color) -> [Double] {
                var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
                UIColor(color).resolvedColor(with: rasgos).getRed(&r, green: &g, blue: &b, alpha: &a)
                return [Double(r), Double(g), Double(b), Double(a)]
            }
            func sobre(_ arriba: Color, _ abajo: Color) -> [Double] {
                let x = rgba(arriba), y = rgba(abajo)
                return (0..<3).map { (i: Int) -> Double in x[i] * x[3] + y[i] * (1 - x[3]) }
            }
            func luz(_ v: [Double]) -> Double {
                let l = v.prefix(3).map { (n: Double) -> Double in n <= 0.03928 ? n / 12.92 : pow((n + 0.055) / 1.055, 2.4) }
                return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]
            }
            func contraste(_ texto: Color, _ fondo: [Double]) -> Double {
                let a = luz(rgba(texto)), b = luz(fondo)
                return (max(a, b) + 0.05) / (min(a, b) + 0.05)
            }
            for (texto, fondo) in [(c.ok, c.okBg), (c.warn, c.warnBg), (c.bad, c.badBg), (c.info, c.infoBg)] {
                XCTAssertGreaterThanOrEqual(contraste(texto, sobre(fondo, c.card)), 4.5)
                XCTAssertGreaterThanOrEqual(contraste(texto, rgba(c.card)), 4.5)
            }
            for fondo in [c.bg, c.bg2, c.card] {
                XCTAssertGreaterThanOrEqual(contraste(c.tx3, rgba(fondo)), 4.5)
            }
        }
    }

    // MARK: Arte del evento: CON `artwork`

    private let detalleConArte = """
    {"id":"ev1","slug":"daniel-boaventura","title":"Daniel Boaventura · En Casa Tour","startsAt":"2027-02-28T03:00:00.000Z",
     "venue":{"name":"Auditorio Nacional","city":"Puebla, Pue."},"minPriceAllIn":870.48,"offers":[],
     "image":"/media/viejo.jpg",
     "artwork":{"version":1,"id":"tura0000000000-mxwwaljy","eventHue":38,
       "source":{"kind":"commons","credit":"Foto: Naty Tôrres · CC BY 2.0","pageUrl":"https://commons.wikimedia.org/wiki/File:Daniel_Boaventura.jpg"},
       "focal":{"x":0.54,"y":0.1},
       "palette":{"accent":"#A68A6B","hue":38},
       "analysis":{"icon":"mic","hasText":false},
       "variants":{
         "...":"icon, poster, tablet, web y banner tienen la misma forma",
         "phone":{"ratio":"9:19.5","mode":"recorte",
           "clean":{"name":"phone-clean","width":1170,"height":2535,"focal":{"x":0.5,"y":0.1},
                    "jpg":"/media/art/tura0000000000-mxwwaljy/phone-clean.jpg","widths":[390,780]},
           "titled":{"name":"phone-titled","width":1170,"height":2535,"focal":{"x":0.5,"y":0.079},
                    "jpg":"/media/art/tura0000000000-mxwwaljy/phone-titled.jpg","widths":[390,780]}},
         "card":{"ratio":"4:5","mode":"recorte",
           "clean":{"name":"card-clean","width":1080,"height":1350,"focal":{"x":0.54,"y":0.12},
                    "jpg":"/media/art/tura0000000000-mxwwaljy/card-clean.jpg","widths":[320,640,960]}}}}}
    """

    private func evento(_ json: String) throws -> EventoCatalogo {
        try JSONDecoder().decode(EventoCatalogo.self, from: Data(json.utf8))
    }

    func testLeeElArteCompletoDeLaFicha() throws {
        let ev = try evento(detalleConArte)
        let arte = try XCTUnwrap(ev.artwork)
        XCTAssertEqual(arte.matiz, 38)
        XCTAssertEqual(arte.origen, "commons")
        XCTAssertEqual(arte.icono, "mic")
        XCTAssertEqual(arte.creditoVisible, "Foto: Naty Tôrres · CC BY 2.0")
        XCTAssertEqual(arte.enlaceDelCredito?.host, "commons.wikimedia.org")
        XCTAssertFalse(arte.esTipografia)
        // La variante rara («...») no tira las demás.
        XCTAssertNotNil(arte.archivo("phone"))
        XCTAssertNotNil(arte.archivo("card"))
        XCTAssertNil(arte.archivo("banner"))
    }

    func testElFocalEsElDeESAImagenYNoElGlobal() throws {
        let arte = try XCTUnwrap(evento(detalleConArte).artwork)
        let limpia = arte.enfoque("phone")
        XCTAssertEqual(limpia.x, 0.5, accuracy: 0.0001)
        XCTAssertEqual(limpia.y, 0.1, accuracy: 0.0001)
        let conTitulo = arte.enfoque("phone", conTitulo: true)
        XCTAssertEqual(conTitulo.y, 0.079, accuracy: 0.0001)
        XCTAssertEqual(try XCTUnwrap(arte.aspecto("phone")), 1170.0 / 2535.0, accuracy: 0.0001)
    }

    func testSoloSePidenLosAnchosQueElServidorTiene() throws {
        let arte = try XCTUnwrap(evento(detalleConArte).artwork)
        let archivo = try XCTUnwrap(arte.archivo("phone"))
        XCTAssertEqual(archivo.ruta(ancho: 390), archivo.jpg + "?w=390")
        // 391 px no está servido: se pide el siguiente (780), nunca un ancho inventado (daría 404).
        XCTAssertEqual(archivo.ruta(ancho: 391), archivo.jpg + "?w=780")
        XCTAssertEqual(archivo.ruta(ancho: 1), archivo.jpg + "?w=390")
        // Más ancho que el mayor servido: el archivo grande, sin `?w=`.
        XCTAssertEqual(archivo.ruta(ancho: 900), archivo.jpg)
        XCTAssertEqual(archivo.ruta(ancho: nil), archivo.jpg)
        XCTAssertEqual(archivo.ruta(ancho: 0), archivo.jpg)
    }

    func testConTituloSoloSiLaVarianteLoTrae() throws {
        let arte = try XCTUnwrap(evento(detalleConArte).artwork)
        XCTAssertTrue(try XCTUnwrap(arte.url("phone", conTitulo: true)).absoluteString.contains("phone-titled"))
        // `card` no trae versión con título en este ejemplo: cae a la limpia.
        XCTAssertTrue(try XCTUnwrap(arte.url("card", conTitulo: true)).absoluteString.contains("card-clean"))
        XCTAssertNil(arte.url("banner"))
    }

    // MARK: Arte del evento: forma corta y respaldo tipográfico

    func testLeeLaFormaCortaDeLaCartelera() throws {
        let json = """
        {"id":"ev2","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},"minPriceAllIn":100,"offers":[],
         "artwork":{"version":1,"id":"abc","eventHue":160,"kind":"commons","credit":"Foto: A · CC BY 2.0",
           "focal":{"x":0.3,"y":0.2},"icon":"ball","hasText":true,
           "variants":{"card":{"ratio":"4:5","mode":"recorte","clean":{"name":"card-clean","width":1080,"height":1350,
              "jpg":"/media/art/abc/card-clean.jpg","widths":[320,640,960]}}}}}
        """
        let arte = try XCTUnwrap(evento(json).artwork)
        XCTAssertEqual(arte.matiz, 160)
        XCTAssertEqual(arte.origen, "commons")
        XCTAssertEqual(arte.icono, "ball")
        XCTAssertTrue(arte.traeTexto)
        // Sin focal propio en el archivo: se usa el global.
        XCTAssertEqual(arte.enfoque("card").x, 0.3, accuracy: 0.0001)
        XCTAssertEqual(arte.enfoque("card").y, 0.2, accuracy: 0.0001)
        // Sin `pageUrl` no hay enlace, pero el crédito se muestra.
        XCTAssertNil(arte.enlaceDelCredito)
        XCTAssertNotNil(arte.creditoVisible)
    }

    func testElRespaldoTipograficoNoTrazaCreditoNiFocal() throws {
        let json = """
        {"id":"ev3","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},"minPriceAllIn":100,"offers":[],
         "artwork":{"version":1,"id":"nada","eventHue":247,"kind":"tipografia","credit":"",
           "focal":{"x":0.5,"y":0.42},"icon":"music",
           "variants":{"icon":{"ratio":"1:1","mode":"recorte","clean":{"name":"icon-clean","width":768,"height":768,
              "jpg":"/media/art/nada/icon-clean.jpg","widths":[128,256,384]}}}}}
        """
        let arte = try XCTUnwrap(evento(json).artwork)
        XCTAssertTrue(arte.esTipografia)
        XCTAssertNil(arte.creditoVisible)
        XCTAssertEqual(arte.matiz, 247)
        XCTAssertEqual(arte.enfoque("icon").y, 0.42, accuracy: 0.0001)
    }

    // MARK: Arte del evento: SIN `artwork`

    func testSinArtworkElEventoSigueConSuImagenDeSiempre() throws {
        let ausente = try evento(
            """
            {"id":"ev4","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},
             "minPriceAllIn":100,"offers":[],"image":"/media/viejo.jpg"}
            """)
        XCTAssertNil(ausente.artwork)
        XCTAssertEqual(ausente.image, "/media/viejo.jpg")
        let nulo = try evento(
            """
            {"id":"ev5","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},
             "minPriceAllIn":100,"offers":[],"image":"/media/viejo.jpg","artwork":null}
            """)
        XCTAssertNil(nulo.artwork)
    }

    func testSinArtworkLaFuenteEsLaImagenDeSiempreCentrada() throws {
        let ev = try evento(
            """
            {"id":"ev6","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},
             "minPriceAllIn":100,"offers":[],"image":"/media/viejo.jpg"}
            """)
        let fuente: V4ArteFuente = V4Imagen.fuente(ev, variante: "phone", ancho: 390, escala: 3)
        XCTAssertEqual(fuente.url, Configuracion.urlImagen("/media/viejo.jpg"))
        XCTAssertNil(fuente.aspecto)
        XCTAssertEqual(fuente.enfoque.x, 0.5)
        XCTAssertEqual(fuente.enfoque.y, 0.5)
    }

    func testSinArtworkNiImagenNoHayURLYSeUsaElRespaldoDelTinte() throws {
        let ev = try evento(
            """
            {"id":"ev7","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},
             "minPriceAllIn":100,"offers":[]}
            """)
        XCTAssertNil(V4Imagen.fuente(ev, variante: "phone", ancho: 390, escala: 3).url)
        XCTAssertEqual(V4Tinte(matiz: ev.artwork?.matiz, oscuro: false).matiz, 38)
    }

    func testConArtworkLaFuenteTraeLaVarianteSuProporcionYSuFocal() throws {
        let ev = try evento(detalleConArte)
        let fuente: V4ArteFuente = V4Imagen.fuente(ev, variante: "phone", ancho: 390, escala: 2)
        // 390 pt × 2 = 780 px: ancho servido.
        XCTAssertTrue(try XCTUnwrap(fuente.url).absoluteString.hasSuffix("phone-clean.jpg?w=780"))
        XCTAssertEqual(try XCTUnwrap(fuente.aspecto), 1170.0 / 2535.0, accuracy: 0.0001)
        XCTAssertEqual(fuente.enfoque.y, 0.1, accuracy: 0.0001)
    }

    func testElIconoDelArteEligeElGlifoDelRespaldo() {
        XCTAssertEqual(V4Modulo.glifoDelEvento(icono: "mic", categoria: "SPORTS"), "microphone-stage")
        XCTAssertEqual(V4Modulo.glifoDelEvento(icono: "ball", categoria: "MUSIC"), "soccer-ball")
        // Sin ícono del arte: el de la categoría.
        XCTAssertEqual(V4Modulo.glifoDelEvento(icono: nil, categoria: "MUSIC"), V4Catalogos.categoria("MUSIC").glifo)
        XCTAssertEqual(V4Modulo.glifoDelEvento(icono: "algo-raro", categoria: "MUSIC"), V4Catalogos.categoria("MUSIC").glifo)
    }

    // MARK: Anclaje por punto focal

    func testElArteCubreElMarcoSinEstirarse() {
        // Foto horizontal 16:9 en un marco vertical: se escala por el alto y sobra por los lados.
        let cubre = V4ArteGeometria.tamanoQueCubre(marco: CGSize(width: 390, height: 500), aspecto: 16.0 / 9.0)
        XCTAssertEqual(cubre.height, 500, accuracy: 0.001)
        XCTAssertEqual(cubre.width, 500 * 16.0 / 9.0, accuracy: 0.001)
        // Foto vertical en un marco ancho: se escala por el ancho.
        let alta = V4ArteGeometria.tamanoQueCubre(marco: CGSize(width: 400, height: 200), aspecto: 0.5)
        XCTAssertEqual(alta.width, 400, accuracy: 0.001)
        XCTAssertEqual(alta.height, 800, accuracy: 0.001)
    }

    func testElPuntoFocalNuncaSeCorta() {
        let marco = CGSize(width: 400, height: 200)
        let imagen = CGSize(width: 400, height: 800)
        // Focal arriba: la imagen no se corre; focal abajo: se corre todo lo que sobra; nunca queda un hueco (desplazamiento > 0).
        XCTAssertEqual(V4ArteGeometria.desplazamiento(marco: marco, imagen: imagen, enfoque: (0.5, 0)).y, 0, accuracy: 0.001)
        XCTAssertEqual(V4ArteGeometria.desplazamiento(marco: marco, imagen: imagen, enfoque: (0.5, 1)).y, -600, accuracy: 0.001)
        XCTAssertEqual(V4ArteGeometria.desplazamiento(marco: marco, imagen: imagen, enfoque: (0.5, 0.5)).y, -300, accuracy: 0.001)
        // Valores fuera de 0…1 se acotan.
        XCTAssertEqual(V4ArteGeometria.desplazamiento(marco: marco, imagen: imagen, enfoque: (-4, 9)).y, -600, accuracy: 0.001)
        XCTAssertLessThanOrEqual(V4ArteGeometria.desplazamiento(marco: marco, imagen: marco, enfoque: (0.7, 0.7)).x, 0)
    }

    // MARK: Ficha del evento

    func testElTituloSePartePorElPrimerSeparador() {
        XCTAssertEqual(V4EventoLogica.partirTitulo("Daniel Boaventura · En Casa Tour").principal, "Daniel Boaventura")
        XCTAssertEqual(V4EventoLogica.partirTitulo("Daniel Boaventura · En Casa Tour").secundario, "En Casa Tour")
        XCTAssertEqual(V4EventoLogica.partirTitulo("Gala — Noche de ópera").secundario, "Noche de ópera")
        XCTAssertEqual(V4EventoLogica.partirTitulo("Rock - Vol. 2").principal, "Rock")
        // Sin separador, o con un lado vacío, todo es el título (y no se pierde ni una letra).
        XCTAssertEqual(V4EventoLogica.partirTitulo("Concierto de Prueba").principal, "Concierto de Prueba")
        XCTAssertNil(V4EventoLogica.partirTitulo("Concierto de Prueba").secundario)
        XCTAssertNil(V4EventoLogica.partirTitulo("Solo ·  ").secundario)
        XCTAssertEqual(V4EventoLogica.partirTitulo("  Espacios  ").principal, "Espacios")
    }

    func testLaFechaLargaEsDelDiaDeMexico() {
        // 21:00 en la Ciudad de México = 03:00 UTC del día siguiente.
        XCTAssertEqual(V4EventoLogica.fechaLarga("2027-02-28T03:00:00.000Z"), "Sábado 27 de febrero 2027")
        XCTAssertEqual(V4EventoLogica.fechaLarga(nil), "")
        XCTAssertEqual(V4EventoLogica.fechaLarga("no es fecha"), "")
    }

    func testCuandoEmpieza() {
        XCTAssertEqual(V4EventoLogica.cuando(dias: 0), "hoy")
        XCTAssertEqual(V4EventoLogica.cuando(dias: 1), "mañana")
        XCTAssertEqual(V4EventoLogica.cuando(dias: 7), "en 7 días")
        XCTAssertNil(V4EventoLogica.cuando(dias: -2))
        XCTAssertNil(V4EventoLogica.cuando(dias: nil))
    }

    func testLaLineaDeHoraDice21hYDejaLosDiasALaCuentaRegresiva() {
        // 20 feb 2027, 11:00 en México: faltan 7 días para el 27.
        let ahora: Date = Date(timeIntervalSince1970: 1_803_142_800)
        let linea = V4EventoLogica.lineaDeHora("2027-02-28T03:00:00.000Z", ahora: ahora)
        XCTAssertEqual(linea, "21:00 h")
        XCTAssertEqual(V4EventoLogica.lineaDeHora("2027-02-22T03:00:00.000Z", ahora: ahora), "21:00 h · mañana")
        XCTAssertEqual(V4EventoLogica.lineaDeHora(nil, ahora: ahora), "")
    }

    func testElRecintoDiceSuCiudad() throws {
        let ev = try evento(detalleConArte)
        XCTAssertEqual(V4EventoLogica.detalleDelRecinto(ev), "Puebla, Pue.")
    }

    func testNivelesDelMasCaroAlMasBaratoConSusLugaresLibres() throws {
        let ev = try evento(
            """
            {"id":"ev8","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},"minPriceAllIn":300,
             "offers":[
               {"id":"o1","name":"Balcón","zone":"Balcón","basePrice":250,"allInPrice":300,"remainingQuantity":120,"isAvailable":true},
               {"id":"o2","name":"Luneta · 1","zone":"Luneta","basePrice":900,"allInPrice":1080,"remainingQuantity":10,"isAvailable":true},
               {"id":"o3","name":"Luneta · 2","zone":"Luneta","basePrice":950,"allInPrice":1140,"remainingQuantity":5,"isAvailable":true},
               {"id":"o4","name":"Platea","zone":"Platea","basePrice":500,"allInPrice":600,"remainingQuantity":0,"isAvailable":true}]}
            """)
        let niveles = V4EventoLogica.niveles(ofertas: ev.offers, zonas: nil)
        XCTAssertEqual(niveles.map { (n: V4NivelLeyenda) -> String in n.nombre }, ["Luneta", "Platea", "Balcón"])
        XCTAssertEqual(niveles.map { (n: V4NivelLeyenda) -> Int in n.puesto }, [0, 1, 2])
        // Luneta: 10 + 5 libres, desde el precio final más bajo del nivel.
        XCTAssertEqual(niveles[0].libres, 15)
        XCTAssertEqual(niveles[0].desde, 1080, accuracy: 0.001)
        XCTAssertEqual(niveles[0].textoLibres, "15 libres")
        // Platea: sin lugares.
        XCTAssertTrue(niveles[1].agotado)
        XCTAssertEqual(niveles[1].textoLibres, "Agotado")
        // Sin mapa no se conoce la capacidad: no hay barra y no se inventa una proporción.
        XCTAssertNil(niveles[0].capacidad)
        XCTAssertNil(niveles[0].fraccionLibre)
    }

    func testSiElApiNoDiceCuantosQuedanNoSeInventaLaCifra() throws {
        let ev = try evento(
            """
            {"id":"ev9","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},"minPriceAllIn":300,
             "offers":[{"id":"o1","name":"General","zone":null,"basePrice":250,"allInPrice":300,"isAvailable":true}]}
            """)
        let nivel = try XCTUnwrap(V4EventoLogica.niveles(ofertas: ev.offers, zonas: nil).first)
        XCTAssertNil(nivel.libres)
        XCTAssertNil(nivel.textoLibres)
        XCTAssertFalse(nivel.agotado)
    }

    func testLaBarraDeDisponibilidadSeAcotaEntreCeroYUno() throws {
        func nivel(_ libres: Int?, _ capacidad: Int?) -> V4NivelLeyenda {
            V4NivelLeyenda(nombre: "N", puesto: 0, desde: 100, libres: libres, capacidad: capacidad, agotado: false)
        }
        XCTAssertEqual(try XCTUnwrap(nivel(39, 100).fraccionLibre), 0.39, accuracy: 0.0001)
        XCTAssertEqual(try XCTUnwrap(nivel(500, 100).fraccionLibre), 1, accuracy: 0.0001)
        XCTAssertNil(nivel(10, 0).fraccionLibre)
        XCTAssertNil(nivel(nil, 100).fraccionLibre)
        XCTAssertEqual(nivel(1, 100).textoLibres, "1 libre")
        XCTAssertEqual(nivel(1234, 5000).textoLibres, "1,234 libres")
    }

    // MARK: Elegir lugares (marco, chips, capa Ocupación, defecto 2)

    private func eventoDeVariasZonas() throws -> EventoCatalogo {
        try evento(
            """
            {"id":"ev10","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},"minPriceAllIn":300,
             "offers":[
               {"id":"o1","name":"Balcón","zone":"Balcón","basePrice":250,"allInPrice":300,"remainingQuantity":120,"isAvailable":true},
               {"id":"o2","name":"Luneta · 1","zone":"Luneta","basePrice":900,"allInPrice":1080,"remainingQuantity":0,"isAvailable":true},
               {"id":"o3","name":"Luneta · 2","zone":"Luneta","basePrice":950,"allInPrice":1140,"remainingQuantity":5,"isAvailable":true},
               {"id":"o4","name":"Platea","zone":"Platea","basePrice":500,"allInPrice":600,"remainingQuantity":0,"isAvailable":true}]}
            """)
    }

    func testLosChipsDeZonaVanDelMasCaroAlMasBaratoYElegidoSeMarca() throws {
        let ev = try eventoDeVariasZonas()
        let chips = V4MapaLogica.chips(ofertas: ev.offers, zonas: nil, ofertaElegidaId: "o3")
        XCTAssertEqual(chips.map { (c: V4ChipDeZona) -> String in c.nivel.nombre }, ["Luneta", "Platea", "Balcón"])
        XCTAssertEqual(chips.map { (c: V4ChipDeZona) -> Bool in c.elegida }, [true, false, false])
        // La Luneta se elige por su zona CON lugares (o3), no por la agotada (o2).
        XCTAssertEqual(chips[0].ofertaAElegir, "o3")
        // Un nivel agotado no se puede elegir.
        XCTAssertNil(chips[1].ofertaAElegir)
        XCTAssertEqual(chips[2].ofertaAElegir, "o1")
    }

    func testSinZonaElegidaNingunChipVaMarcado() throws {
        let ev = try eventoDeVariasZonas()
        let chips = V4MapaLogica.chips(ofertas: ev.offers, zonas: nil, ofertaElegidaId: nil)
        XCTAssertTrue(chips.allSatisfy { (c: V4ChipDeZona) -> Bool in !c.elegida })
    }

    func testLaOcupacionSoloSeDiceSiSeConocenLasDosCifrasDeTodosLosNiveles() {
        func nivel(_ nombre: String, _ libres: Int?, _ capacidad: Int?) -> V4NivelLeyenda {
            V4NivelLeyenda(nombre: nombre, puesto: 0, desde: 100, libres: libres, capacidad: capacidad, agotado: false)
        }
        let r = V4MapaLogica.ocupacion([nivel("A", 25, 100), nivel("B", 75, 100)])
        XCTAssertEqual(r, V4ResumenOcupacion(porcentajeVendido: 50, libres: 100))
        XCTAssertEqual(r?.texto, "50 % vendido · 100 lugares libres")
        XCTAssertNil(V4MapaLogica.ocupacion([nivel("A", 25, 100), nivel("B", nil, 100)]), "sin cifra de un nivel no se inventa")
        XCTAssertNil(V4MapaLogica.ocupacion([nivel("A", 25, nil)]))
        XCTAssertNil(V4MapaLogica.ocupacion([]))
        XCTAssertEqual(V4MapaLogica.ocupacion([nivel("A", 1, 100)])?.texto, "99 % vendido · 1 lugar libre")
        XCTAssertEqual(V4MapaLogica.ocupacion([nivel("A", 1_204, 2_000)])?.texto, "40 % vendido · 1,204 lugares libres")
    }

    func testLaHojaNoSeApagaCuandoElSistemaLaEscondeAlEntrarADesdeTuAsiento() {
        // Defecto 2: el sistema avisa «ya no está» (false) y la pantalla lo tomaba como «cerrada para siempre».
        XCTAssertTrue(V4MapaLogica.hojaPuesta(actual: true, nuevo: false), "esconderla no la apaga")
        XCTAssertTrue(V4MapaLogica.hojaPuesta(actual: false, nuevo: true))
        XCTAssertFalse(V4MapaLogica.hojaPuesta(actual: false, nuevo: false))
        XCTAssertTrue(V4MapaLogica.hojaPuesta(actual: true, nuevo: true))
    }

    func testLaEtiquetaDeUnAsientoEsFilaYNumero() {
        let a = AsientoElegido(id: "s1", ofertaId: "o1", zona: "Platea baja", fila: "F", numero: "11", palco: 0, x: 0, y: 0)
        XCTAssertEqual(V4MapaLogica.etiquetaDeAsiento(a), "F 11")
        let palco = AsientoElegido(id: "s2", ofertaId: "o1", zona: "Palco", fila: "A", numero: "3", palco: 4, x: 0, y: 0)
        XCTAssertEqual(V4MapaLogica.etiquetaDeAsiento(palco), palco.descripcion, "un palco conserva su descripción completa")
        let sinFila = AsientoElegido(id: "s3", ofertaId: "o1", zona: "Z", fila: " ", numero: "7", palco: 0, x: 0, y: 0)
        XCTAssertEqual(V4MapaLogica.etiquetaDeAsiento(sinFila), sinFila.descripcion)
    }

    func testElSubtituloDeElegirLugaresNoDejaSeparadoresVacios() {
        XCTAssertEqual(V4MapaLogica.subtitulo(titulo: "Gala", detalle: "sábado · 21:00"), "Gala · sábado · 21:00")
        XCTAssertEqual(V4MapaLogica.subtitulo(titulo: "Gala", detalle: ""), "Gala")
        XCTAssertEqual(V4MapaLogica.subtitulo(titulo: "", detalle: "Foro"), "Foro")
    }

    func testLosNombresDeLaBarraBajanTodosIgual() {
        XCTAssertEqual(V4BarraLetra.escala(larga: 50, libre: 60), 1)
        XCTAssertEqual(V4BarraLetra.escala(larga: 60, libre: 54), 0.9, accuracy: 0.001)
        XCTAssertEqual(V4BarraLetra.escala(larga: 100, libre: 20), 0.7, accuracy: 0.001)
        XCTAssertEqual(V4BarraLetra.escala(larga: 50, libre: 0), 1, "antes de medir la barra no se encoge nada")
    }

    func testAlPartirseElRenglonLaHoraVaConSuDia() {
        XCTAssertEqual(V4Renglones.grupos("Mar 29 dic · 05:24 · Arena Ciudad"), ["Mar 29 dic · 05:24", "Arena Ciudad"])
        XCTAssertEqual(V4Renglones.grupos("Gala en el Foro · Lun 18 ene · 20:00"), ["Gala en el Foro", "Lun 18 ene · 20:00"])
        XCTAssertEqual(V4Renglones.grupos("Vie 12 feb · Arena Ciudad"), ["Vie 12 feb", "Arena Ciudad"])
        XCTAssertEqual(V4Renglones.grupos("20:00"), ["20:00"])
        XCTAssertEqual(V4Renglones.grupos(""), [])
    }

    func testLaRampaDelPlanoVaDeLoOscuroAlClaroYSigueElMatizDelEvento() {
        let azul = V4Tinte.rampaDelPlano(matiz: 215)
        XCTAssertEqual(azul.count, 8)
        func luz(_ hex: UInt32) -> Double {
            let r = Double((hex >> 16) & 0xFF), g = Double((hex >> 8) & 0xFF), b = Double(hex & 0xFF)
            return (r + g + b) / 3
        }
        XCTAssertTrue(zip(azul, azul.dropFirst()).allSatisfy { (par: (UInt32, UInt32)) -> Bool in luz(par.0) < luz(par.1) }, "de la más barata a la más cara")
        // Un matiz azul tiene más azul que rojo; sin matiz sale el champaña de la marca (más rojo que azul).
        XCTAssertTrue((azul[2] & 0xFF) > ((azul[2] >> 16) & 0xFF))
        let marca = V4Tinte.rampaDelPlano(matiz: nil)
        XCTAssertTrue(((marca[2] >> 16) & 0xFF) > (marca[2] & 0xFF))
        XCTAssertEqual(V4Tinte.rampaDelPlano(matiz: .nan), marca, "un matiz roto cae al de la marca")
        // Negro y blanco puros no salen de la rampa y cada color cabe en 24 bits.
        XCTAssertTrue(azul.allSatisfy { (h: UInt32) -> Bool in h > 0 && h <= 0xFFFFFF })
    }

    func testUnEventoSinArteSeTiñeDeSuCategoriaYNoDelCaféDeLaMarca() {
        // Cada categoría tiene su matiz propio (los cinco cuadros de «Más eventos» ya no salen del mismo tono).
        let categorias = ["MUSIC", "SPORTS", "THEATER", "COMEDY", "FESTIVAL", "FAMILY", "CONFERENCE", "ARTS"]
        let matices = categorias.compactMap { (k: String) -> Double? in V4Tinte.matizDeCategoria(k) }
        XCTAssertEqual(matices.count, categorias.count)
        XCTAssertEqual(Set(matices).count, categorias.count, "ningún par de categorías comparte matiz")
        XCTAssertEqual(V4Tinte.matizDeCategoria("music"), V4Tinte.matizDeCategoria("MUSIC"), "no distingue mayúsculas")
        // Una categoría desconocida o ausente cae al matiz de la marca.
        XCTAssertNil(V4Tinte.matizDeCategoria("OTROS"))
        XCTAssertNil(V4Tinte.matizDeCategoria(nil))
        XCTAssertEqual(V4Tinte(matiz: V4Tinte.matizDeCategoria(nil), oscuro: false).matiz, V4Tinte.matizDeMarca)
        XCTAssertEqual(V4Tinte(matiz: V4Tinte.matizDeCategoria("SPORTS"), oscuro: false).matiz, 128)
    }
}
