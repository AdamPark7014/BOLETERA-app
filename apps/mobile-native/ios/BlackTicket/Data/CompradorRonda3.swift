import Foundation

// Lógica pura de la ronda 3 del capataz para el comprador: resumen de cada nivel de la ficha, rejilla de secciones
// con el mismo precio, dirección sin ciudad repetida, nombre de cada boleto dentro de su grupo y las cifras del
// perfil (solo las que tienen datos). Nada aquí toca la red ni la pantalla, así que se prueba sin simulador.
// Port de Android: `ui/comprador/LogicaComprador.kt` (ronda 3). La ronda 2 vive en `CompradorLogicaRonda2.swift`.

// MARK: Niveles de la ficha

extension CompradorNivel {

    /// Desde cuántas zonas iguales se enseñan como rejilla de números y no como filas (más de seis).
    static let umbralRejilla = 6

    /// Cuántas zonas del nivel todavía tienen boletos.
    var disponibles: Int {
        zonas.filter { (z: CompradorZona) -> Bool in !z.oferta.agotada }.count
    }

    /// Veinte zonas numeradas que cuestan lo mismo no se listan en veinte filas idénticas: al abrir el nivel se
    /// enseñan como rejilla de números (301, 302…) y el precio queda en el resumen del nivel.
    var comoRejilla: Bool {
        guard zonas.count > CompradorNivel.umbralRejilla else { return false }
        let numeradas: Bool = zonas.allSatisfy { (z: CompradorZona) -> Bool in
            CompradorLogica.esNumeroDeZona(z.detalle)
        }
        guard numeradas else { return false }
        let precios: Set<Double> = Set(zonas.map { (z: CompradorZona) -> Double in z.oferta.allInPrice })
        return precios.count == 1
    }
}

extension CompradorLogica {

    /// Resumen de un nivel cerrado: «20 secciones · desde $982.80», «1 sección · $982.80» o «Agotado». Con él el
    /// nivel se entiende sin abrirlo (el título «Nivel 300» va aparte, encima).
    static func resumenNivel(_ nivel: CompradorNivel) -> String {
        if nivel.agotado { return "Agotado" }
        let cuantas: Int = nivel.disponibles
        if cuantas == 1 { return "1 sección · " + Formato.precio(nivel.desde) }
        return "\(cuantas) secciones · desde " + Formato.precio(nivel.desde)
    }

    /// «Nivel 300 · 20 secciones · desde $982.80»: lo que lee un lector de pantalla al llegar a la fila.
    static func descripcionNivel(_ nivel: CompradorNivel) -> String {
        nivel.nombre + " · " + resumenNivel(nivel)
    }

    /// Lo que va en la etiqueta de una zona dentro de la rejilla de un nivel: «301».
    static func etiquetaRejilla(_ zona: CompradorZona) -> String {
        let detalle: String = zona.detalle.trimmingCharacters(in: .whitespacesAndNewlines)
        return detalle.isEmpty ? zona.nivel : detalle
    }

    // MARK: Dirección

    private static func textoRecortado(_ texto: String?) -> String? {
        let t: String = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    private static func minusculasSinAcentos(_ texto: String) -> String {
        texto.folding(options: .diacriticInsensitive, locale: Formato.idioma).lowercased()
    }

    /// Dirección sin repetir la ciudad: muchas direcciones ya la traen al final («…, Monterrey, N. L.») y el dato de
    /// la ciudad se volvía a agregar («…, Monterrey, N. L., Monterrey»).
    static func direccionSinRepetir(_ direccion: String?, _ ciudad: String?) -> String? {
        let d: String? = textoRecortado(direccion)
        let c: String? = textoRecortado(ciudad)
        guard let d else { return c }
        guard let c else { return d }
        if minusculasSinAcentos(d).contains(minusculasSinAcentos(c)) { return d }
        return d + ", " + c
    }

    // MARK: Boletos

    /// «Boleto 2» dentro de un grupo se dice «Boleto 2 de 3»; con uno solo, «Tu boleto». El código largo («BLT-D899…»)
    /// no le dice nada a la persona: sigue visible solo bajo el QR para leerlo en la puerta.
    static func etiquetaBoleto(_ indice: Int, de total: Int) -> String {
        total > 1 ? "Boleto \(indice) de \(total)" : "Tu boleto"
    }

    // MARK: Perfil: las cifras de quien compra

    /// Eventos ya pasados a los que la persona sí entró: alguno de sus boletos se escaneó en la puerta.
    static func eventosAsistidos(_ carteras: [Wallet], ahora: Date) -> Int {
        agruparBoletos(carteras, ahora: ahora).filter { (g: CompradorGrupoBoletos) -> Bool in
            g.pasado && g.boletos.contains { (b: CompradorBoletoDeEvento) -> Bool in
                b.boleto.status.trimmingCharacters(in: .whitespaces).caseInsensitiveCompare("USED") == .orderedSame
            }
        }.count
    }

    /// Anuncios propios que siguen publicados (todavía no se venden ni se quitan).
    static func ventasActivas(_ ventas: [ReventaMiVenta]) -> Int {
        let publicados: Set<String> = ["ACTIVE", "LISTED", "OPEN", ""]
        return ventas.filter { (v: ReventaMiVenta) -> Bool in
            publicados.contains(v.estado.trimmingCharacters(in: .whitespaces).uppercased())
        }.count
    }

    private static func plural(_ n: Int, _ uno: String, _ varios: String) -> String {
        n == 1 ? uno : varios
    }

    /// Hasta tres cifras para el encabezado del Perfil, y solo las que tienen datos: un «0» no le dice nada a una
    /// persona nueva. Sin ninguna, el Perfil no pinta la tarjeta de cifras.
    static func cifrasComprador(carteras: [Wallet], ahora: Date, ventasActivas activas: Int) -> [CifraPerfil] {
        let proximos: Int = boletosProximos(carteras, ahora: ahora)
        let asistidos: Int = eventosAsistidos(carteras, ahora: ahora)
        var cifras: [CifraPerfil] = []
        if proximos > 0 {
            cifras.append(CifraPerfil(valor: Formato.entero(proximos), etiqueta: plural(proximos, "Boleto próximo", "Boletos próximos")))
        }
        if asistidos > 0 {
            cifras.append(CifraPerfil(valor: Formato.entero(asistidos), etiqueta: plural(asistidos, "Evento asistido", "Eventos asistidos")))
        }
        if activas > 0 {
            cifras.append(CifraPerfil(valor: Formato.entero(activas), etiqueta: plural(activas, "Venta activa", "Ventas activas")))
        }
        return cifras
    }

    /// Lo que dice la fila «Mis ventas en reventa» del Perfil: cuántos anuncios hay o para qué sirve.
    static func subtituloVentas(activas: Int) -> String {
        if activas > 0 { return "\(activas) " + (activas == 1 ? "anuncio activo" : "anuncios activos") }
        return "Boletos que pusiste a la venta"
    }
}
