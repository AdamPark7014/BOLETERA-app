import Foundation

/// Un archivo del arte de un evento (una variante, limpia o con título): la ruta del JPG grande, su tamaño, dónde cayó el punto focal
/// DENTRO de esta imagen (0 a 1) y los anchos menores que el servidor sirve con `?w=`.
struct EventoArteArchivo: Hashable {
    let jpg: String
    /// Tamaño del archivo grande (px); 0 si el API no lo dijo.
    let ancho: Int
    let alto: Int
    /// Punto focal de ESTA imagen; `nil` si no lo mandó (se usa el global del arte).
    let focalX: Double?
    let focalY: Double?
    /// Anchos menores que se pueden pedir con `?w=`. Cualquier otro ancho da 404.
    let anchos: [Int]

    /// Proporción ancho / alto del archivo; `nil` si el API no mandó el tamaño.
    var aspecto: Double? { ancho > 0 && alto > 0 ? Double(ancho) / Double(alto) : nil }

    /// La ruta para un ancho en PÍXELES (puntos × escala): el menor ancho servido que lo cubra; si ninguno alcanza (o no se pide
    /// ancho), el archivo grande sin `?w=`. Así nunca se pide un ancho que el servidor no tenga ni se ve borroso.
    func ruta(ancho pedido: Int?) -> String {
        guard let pedido, pedido > 0 else { return jpg }
        let elegido: Int? = anchos.filter { (a: Int) -> Bool in a > 0 }.sorted().first(where: { (a: Int) -> Bool in a >= pedido })
        guard let elegido, ancho == 0 || elegido < ancho else { return jpg }
        return jpg + "?w=\(elegido)"
    }
}

/// El arte de un evento que publica el API (`artwork`, `docs/ARTE-DEL-EVENTO.md`): el matiz con el que se tiñe toda la pantalla del
/// evento (`eventHue`), de dónde salió la imagen, su crédito y los siete recortes (`icon` 1:1, `card` 4:5, `poster` 3:4, `phone`
/// 9:19.5, `tablet` 4:3, `web` 16:9, `banner` 12:5), cada uno limpio y, en cuatro, también con el título encima.
///
/// Todo es opcional: un API que aún no lo manda (o un evento sin arte) da `artwork == nil` y las pantallas usan `image` y el matiz de
/// la marca (38). La lista (`LiteArtwork`) y la ficha (`PublicArtwork`) lo mandan con formas parecidas; se leen las dos.
struct EventoArte: Hashable {
    /// Cambia en cada regeneración (la URL nunca sirve una imagen vieja).
    let id: String?
    /// Matiz 0 a 359 del tema del evento; `nil` si el API no lo dijo.
    let matiz: Double?
    /// `promotor`, `commons`, `deezer`, `itunes`, `recinto` o `tipografia` (no había foto: fondo de la marca con el título).
    let origen: String?
    /// Crédito de la foto («Foto: … · CC BY 2.0»); vacío si no hace falta. Obligatorio mostrarlo en la ficha cuando existe.
    let credito: String?
    /// Página de la foto (con enlace del crédito), solo en la forma completa.
    let paginaDelCredito: String?
    /// Punto de la FOTO ORIGINAL que nunca se debe cortar, de 0 a 1; sirve de respaldo si un archivo no trae el suyo.
    let focalX: Double
    let focalY: Double
    /// Color vivo del arte, `#RRGGBB`.
    let acento: String?
    /// Ícono que el API eligió para el arte de respaldo (`mic`, `music`, `ball`, `theater`…).
    let icono: String?
    /// La imagen ya trae letras: no se le pone el título encima.
    let traeTexto: Bool
    /// Variante → archivo limpio (solo la imagen).
    let limpias: [String: EventoArteArchivo]
    /// Variante → archivo con el título, la fecha y el recinto ya compuestos.
    let conTitulo: [String: EventoArteArchivo]

    /// No había foto de nadie: es el fondo de la marca con el título.
    var esTipografia: Bool { origen == "tipografia" }

    /// El crédito que se debe mostrar, o `nil` si no hace falta.
    var creditoVisible: String? {
        let texto: String = (credito ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return texto.isEmpty ? nil : texto
    }

    var enlaceDelCredito: URL? {
        guard let pagina = paginaDelCredito, let url = URL(string: pagina), let esquema = url.scheme?.lowercased(),
              esquema == "https" || esquema == "http" else { return nil }
        return url
    }

    /// El archivo de una variante: con título si se pide y existe; si no, el limpio.
    func archivo(_ variante: String, conTitulo titulo: Bool = false) -> EventoArteArchivo? {
        if titulo, let conLetras = conTitulo[variante] { return conLetras }
        return limpias[variante]
    }

    /// La URL de una variante a un ancho en PÍXELES (puntos × escala). `nil` si el API no mandó esa variante.
    func url(_ variante: String, ancho: Int? = nil, conTitulo titulo: Bool = false) -> URL? {
        guard let archivo = archivo(variante, conTitulo: titulo), !archivo.jpg.isEmpty else { return nil }
        return Configuracion.urlImagen(archivo.ruta(ancho: ancho))
    }

    /// Dónde anclar el recorte de una variante cuando el hueco no tiene su proporción exacta: el punto focal de ESA imagen, o el global.
    func enfoque(_ variante: String, conTitulo titulo: Bool = false) -> (x: Double, y: Double) {
        let a: EventoArteArchivo? = archivo(variante, conTitulo: titulo)
        return (min(max(a?.focalX ?? focalX, 0), 1), min(max(a?.focalY ?? focalY, 0), 1))
    }

    /// Proporción ancho / alto de una variante, para anclarla por fracción.
    func aspecto(_ variante: String, conTitulo titulo: Bool = false) -> Double? {
        archivo(variante, conTitulo: titulo)?.aspecto
    }
}

extension EventoArte: Decodable {
    private struct Archivos: Decodable {
        let archivo: EventoArteArchivo?

        init(from decoder: Decoder) throws {
            let c = try decoder.contenedorDinamico()
            let punto: Punto? = c.objeto("focal", de: Punto.self)
            if let jpg = c.texto("jpg"), !jpg.isEmpty {
                let anchos: [Int] = c.lista("widths", de: Double.self).map { (n: Double) -> Int in Int(n.rounded()) }
                archivo = EventoArteArchivo(
                    jpg: jpg,
                    ancho: c.entero("width") ?? 0,
                    alto: c.entero("height") ?? 0,
                    focalX: punto?.x.map { (n: Double) -> Double in min(max(n, 0), 1) },
                    focalY: punto?.y.map { (n: Double) -> Double in min(max(n, 0), 1) },
                    anchos: anchos)
            } else {
                archivo = nil
            }
        }
    }

    private struct Variante: Decodable {
        let clean: EventoArteArchivo?
        let titled: EventoArteArchivo?

        init(from decoder: Decoder) throws {
            let c = try decoder.contenedorDinamico()
            clean = c.objeto("clean", de: Archivos.self)?.archivo
            titled = c.objeto("titled", de: Archivos.self)?.archivo
        }
    }

    private struct Punto: Decodable {
        let x: Double?
        let y: Double?

        init(from decoder: Decoder) throws {
            let c = try decoder.contenedorDinamico()
            x = c.numero("x")
            y = c.numero("y")
        }
    }

    private struct Paleta: Decodable {
        let hue: Double?
        let accent: String?

        init(from decoder: Decoder) throws {
            let c = try decoder.contenedorDinamico()
            hue = c.numero("hue")
            accent = c.texto("accent")
        }
    }

    private struct Fuente: Decodable {
        let kind: String?
        let credit: String?
        let pageUrl: String?

        init(from decoder: Decoder) throws {
            let c = try decoder.contenedorDinamico()
            kind = c.texto("kind")
            credit = c.texto("credit")
            pageUrl = c.texto("pageUrl")
        }
    }

    private struct Analisis: Decodable {
        let icon: String?
        let hasText: Bool?

        init(from decoder: Decoder) throws {
            let c = try decoder.contenedorDinamico()
            icon = c.texto("icon")
            hasText = c.booleano("hasText")
        }
    }

    /// `variants` como diccionario tolerante: una variante rara no tira las demás.
    private struct Variantes: Decodable {
        let porNombre: [String: Variante]

        init(from decoder: Decoder) throws {
            let c = try decoder.contenedorDinamico()
            var todas: [String: Variante] = [:]
            for llave in c.allKeys {
                if let v = try? c.decode(Variante.self, forKey: llave) { todas[llave.stringValue] = v }
            }
            porNombre = todas
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let paleta: Paleta? = c.objeto("palette", de: Paleta.self)
        let fuente: Fuente? = c.objeto("source", de: Fuente.self)
        let analisis: Analisis? = c.objeto("analysis", de: Analisis.self)
        let focal: Punto? = c.objeto("focal", de: Punto.self)
        let variantes: [String: Variante] = c.objeto("variants", de: Variantes.self)?.porNombre ?? [:]
        var limpias: [String: EventoArteArchivo] = [:]
        var conTitulo: [String: EventoArteArchivo] = [:]
        for (nombre, v) in variantes {
            if let a = v.clean { limpias[nombre] = a }
            if let a = v.titled { conTitulo[nombre] = a }
        }
        let matizCrudo: Double? = c.numero("eventHue") ?? paleta?.hue
        self.id = c.texto("id")
        self.matiz = (matizCrudo?.isFinite ?? false) ? matizCrudo : nil
        self.origen = c.texto("kind") ?? fuente?.kind
        self.credito = c.texto("credit") ?? fuente?.credit
        self.paginaDelCredito = fuente?.pageUrl
        self.focalX = min(max(focal?.x ?? 0.5, 0), 1)
        self.focalY = min(max(focal?.y ?? 0.5, 0), 1)
        self.acento = paleta?.accent
        self.icono = c.texto("icon") ?? analisis?.icon
        self.traeTexto = c.booleano("hasText") ?? analisis?.hasText ?? false
        self.limpias = limpias
        self.conTitulo = conTitulo
    }
}
