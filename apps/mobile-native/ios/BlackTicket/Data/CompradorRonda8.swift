import Foundation
import SwiftUI

// Ronda 8 del comprador (capataz r6, 19-12-2026): reglas PURAS de lo que cambia en iPad, los estados de pantalla, la
// lista de espera, «Mis abonos» y el pago de prueba. Todo es lógica sin pantalla para probarla en
// `CompradorRonda8Tests`; las vistas solo la consultan.

// MARK: Estados de pantalla (cargando, vacío, error, sin señal)

/// Tamaños y textos de los estados comunes. Un texto de estado se lee a 16 pt como mínimo (antes 15 pt).
enum EstadosRonda8 {

    /// Texto de apoyo de «Cargando…», del detalle de un estado vacío y del mensaje de un error.
    static let tamanoTexto: CGFloat = 16
    /// Título de un estado vacío.
    static let tamanoTitulo: CGFloat = 20
    /// Ícono de un estado.
    static let tamanoIcono: CGFloat = 44

    /// Lo que se dice cuando se enseña la copia guardada de los boletos porque no se pudo actualizar. «Sin conexión» solo
    /// si de verdad no hubo conexión; un fallo del servidor (500) NO se disfraza de falta de señal.
    static func avisoDeCopia(error: Error) -> String {
        if (error as? ApiError)?.esSinSenal == true {
            return "Sin conexión · se muestran tus copias guardadas"
        }
        return "No pudimos actualizar · se muestran tus copias guardadas"
    }

    /// Lo mismo para la copia guardada de una sola orden.
    static func avisoDeCopiaDeOrden(error: Error) -> String {
        if (error as? ApiError)?.esSinSenal == true {
            return "Sin conexión · mostrando tu copia guardada"
        }
        return "No pudimos actualizar · mostrando tu copia guardada"
    }
}

// MARK: Inicio en iPad

/// Cuándo Inicio reparte la pantalla en dos paneles (cartel a la izquierda, listas a la derecha).
enum InicioDisposicionRonda8 {

    /// Una ventana apaisada más baja que esto es un teléfono acostado (320–430 pt de alto). El iPad apaisado mide 744 pt
    /// o más de alto: ahí el cartel a toda la altura era un póster vertical gigante, y Inicio usa una sola columna con el
    /// cartel ancho arriba y las listas en tres columnas (COMP-R6-01).
    static let altoMaximoDosPaneles: CGFloat = 600

    static func usaDosPaneles(ancho: CGFloat, alto: CGFloat) -> Bool {
        Adaptable.dosPaneles(ancho: ancho, alto: alto) && alto < altoMaximoDosPaneles
    }
}

// MARK: Tableta

/// Medidas de texto y de hojas cuando el panel es ancho (iPad, iPhone acostado). Se decide por el ANCHO REAL del panel
/// (Split View, Stage Manager), no por la clase de tamaño.
enum TabletaRonda8 {

    // La escala de la app solo tiene 12, 14, 16 y 20 (`TamanoTipo`): un 15 o un 19 caían al escalón de abajo. Aquí van
    // los escalones de verdad, para que lo que dice el código sea lo que se ve.
    static let apoyoAncho: CGFloat = 16
    static let apoyoAngosto: CGFloat = 14
    static let fechaAncho: CGFloat = 16
    static let fechaAngosto: CGFloat = 14
    static let tituloTarjetaAncho: CGFloat = 20
    static let tituloTarjetaAngosto: CGFloat = 16

    /// Tope de ancho de una hoja con formulario o resumen: centrada, nunca a todo lo ancho.
    static let anchoHoja: CGFloat = 560

    static func esAmplio(ancho: CGFloat) -> Bool {
        ancho >= Adaptable.corteMedia
    }

    /// Texto de apoyo: 16 pt desde 600 pt de ancho, 14 pt en teléfono vertical.
    static func apoyo(ancho: CGFloat) -> CGFloat {
        esAmplio(ancho: ancho) ? apoyoAncho : apoyoAngosto
    }

    /// Fechas y horas de una tarjeta.
    static func fecha(ancho: CGFloat) -> CGFloat {
        esAmplio(ancho: ancho) ? fechaAncho : fechaAngosto
    }

    static func tituloTarjeta(ancho: CGFloat) -> CGFloat {
        esAmplio(ancho: ancho) ? tituloTarjetaAncho : tituloTarjetaAngosto
    }

    /// Ancho de una hoja: lo que haya, hasta `anchoHoja`.
    static func anchoDeHoja(disponible: CGFloat) -> CGFloat {
        min(max(0, disponible), anchoHoja)
    }
}

// MARK: «También en cartelera»

/// Eventos que llenan el espacio de una pantalla de iPad con poco contenido (Boletos con un solo evento, Buscar con un
/// solo resultado). Es la misma cartelera de Inicio, sin repetir lo que ya está en pantalla.
enum SugerenciasRonda8 {

    static let limite = 6

    /// Con cuántos elementos propios la pantalla se considera «corta» y se completa con sugerencias.
    static let maximoPropios = 3

    private static func clave(_ titulo: String) -> String {
        titulo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// Los eventos de la cartelera que NO están ya en pantalla (por id o por título), los disponibles primero.
    static func de(
        catalogo: [EventoCatalogo],
        excluyendoIds ids: Set<String>,
        excluyendoTitulos titulos: Set<String> = [],
        limite tope: Int = SugerenciasRonda8.limite
    ) -> [EventoCatalogo] {
        let titulosLimpios: Set<String> = Set(titulos.map { (t: String) -> String in clave(t) })
        let restantes: [EventoCatalogo] = catalogo.filter { (e: EventoCatalogo) -> Bool in
            !ids.contains(e.id) && !titulosLimpios.contains(clave(e.title))
        }
        let ordenados: [EventoCatalogo] = CompradorLogica.agotadosAlFinal(restantes)
        return Array(ordenados.prefix(max(0, tope)))
    }

    /// Se enseñan solo con un panel ancho, cuando lo propio es corto y hay algo que sugerir.
    static func seMuestran(anchoPanel: CGFloat, propios: Int, sugerencias: Int) -> Bool {
        TabletaRonda8.esAmplio(ancho: anchoPanel) && propios <= maximoPropios && sugerencias > 0
    }
}

// MARK: Lista de espera: precio a pagar

/// Lo que dice el aviso de la lista de espera sobre el dinero. El API manda `facePrice` = precio ORIGINAL de UN boleto
/// (`waitlist.service.ts:222`); la persona necesita saber cuánto va a pagar.
enum EsperaRonda8 {

    static func precioPorBoleto(_ precio: Double?) -> String {
        guard let precio, precio > 0 else { return "Al precio original del evento" }
        return "Precio por boleto " + Formato.precio(precio)
    }

    /// «Total a pagar $3,200.00» (boletos × precio). `nil` si el aviso no trae precio.
    static func totalAPagar(precio: Double?, cantidad: Int) -> String? {
        guard let precio, precio > 0 else { return nil }
        let boletos: Int = max(1, cantidad)
        return "Total a pagar " + Formato.precio(precio * Double(boletos))
    }

    /// La cuenta que respalda el total, o `nil` con un solo boleto (no hay nada que explicar).
    static func detalleDelTotal(precio: Double?, cantidad: Int) -> String? {
        guard let precio, precio > 0, cantidad > 1 else { return nil }
        return "\(cantidad) boletos × \(Formato.precio(precio))"
    }

    /// Una línea para aclarar que el total final se ve antes de pagar (puede llevar cargos del evento).
    static let notaTotal = "El total final lo ves antes de pagar."
}

// MARK: Mis abonos: eventos que cubre cada abono

enum AbonosRonda8 {

    private static func clave(_ texto: String?) -> String {
        (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// El abono a la venta que corresponde a una compra: mismo nombre y, si los dos la traen, misma temporada. El API de
    /// «Mis abonos» (`season-checkout.service.ts:127-159`) no manda los eventos: salen del catálogo a la venta.
    static func abonoDe(compra: AbonoComprado, catalogo: [Abono]) -> Abono? {
        let nombre: String = clave(compra.nombre)
        guard !nombre.isEmpty else { return nil }
        let mismos: [Abono] = catalogo.filter { (a: Abono) -> Bool in clave(a.nombre) == nombre }
        if let exacto = mismos.first(where: { (a: Abono) -> Bool in
            !clave(a.temporada).isEmpty && clave(a.temporada) == clave(compra.temporada)
        }) {
            return exacto
        }
        return mismos.first
    }

    /// Los eventos que cubre la compra (vacío si el catálogo no los trae).
    static func eventos(de compra: AbonoComprado, catalogo: [Abono]) -> [AbonoEvento] {
        abonoDe(compra: compra, catalogo: catalogo)?.eventos ?? []
    }

    /// Cuántos eventos se enseñan dentro de la tarjeta antes de «y N más».
    static let eventosVisibles = 4

    /// Columnas de «Mis abonos»: dos solo con un panel ancho Y al menos dos abonos. Con un solo abono, dos columnas dejaban
    /// la tarjeta en media pantalla y el resto en blanco (COMP-R7-02): una sola columna, a lo ancho.
    static func columnas(abonos: Int, dosColumnas: Bool) -> Int {
        (dosColumnas && abonos >= 2) ? 2 : 1
    }

    /// Tope de ancho de la columna única de «Mis abonos» en un panel ancho (un renglón de 1,000 pt no se lee). `nil` = sin
    /// tope: teléfono, o dos columnas.
    static func anchoMaximoDeLista(abonos: Int, dosColumnas: Bool) -> CGFloat? {
        (dosColumnas && abonos < 2) ? Adaptable.anchoPanel : nil
    }

    /// Tope de ancho del selector «A la venta / Mis abonos» (COMP-R8-02): el mismo que la tarjeta, para que no quede un
    /// selector de 1,000 pt sobre una tarjeta de 720 pt pegada a la izquierda. Solo aplica en «Mis abonos», con al menos un
    /// abono ya cargado (sin abonos, o mientras carga, la pantalla usa el ancho completo) y con el mismo caso que la lista.
    static func anchoMaximoDelSelector(enMisAbonos: Bool, abonos: Int, dosColumnas: Bool) -> CGFloat? {
        guard enMisAbonos, abonos >= 1 else { return nil }
        return anchoMaximoDeLista(abonos: abonos, dosColumnas: dosColumnas)
    }
}

// MARK: Boletos: el encabezado no promete lo que no hay (COMP-R8-04)

enum EncabezadoBoletosRonda8 {

    /// Subtítulo de «Boletos» cuando hay boletos guardados.
    static let subtituloConBoletos = "Próximos primero · el QR funciona sin señal"

    /// El subtítulo que se escribe bajo «BOLETOS». Sin boletos (pantalla vacía, o error sin copia local) la frase «el QR funciona
    /// sin señal» no se escribe: sobre «Sin señal» prometía algo que esa persona no tiene. `nil` = no se escribe nada.
    static func subtitulo(sinBoletos: Bool) -> String? {
        sinBoletos ? nil : subtituloConBoletos
    }
}

// MARK: Entrar: el aviso de sesión vencida no es una buena noticia (COMP-R8-05)

enum AvisoDeEntradaRonda8 {

    /// `SessionStore.sesionVencida` deja «Tu sesión venció. Vuelve a entrar.»: un aviso (ámbar), no un éxito (verde). Los demás
    /// avisos de la pantalla de Entrar siguen igual.
    static func esDeSesionVencida(_ texto: String) -> Bool {
        texto.localizedCaseInsensitiveContains("sesión venció")
    }
}

// MARK: Esqueletos de carga: identificadores para las capturas y las pruebas de pantalla (COMP-R8 estados)

enum CargandoRonda8 {

    /// Fragmento que busca el capturador (`CapturasUITests+Estados`): cualquier identificador que lo contenga es un «Cargando».
    static let fragmento = "estado-cargando"
    static let inicio = "estado-cargando-inicio"
    static let boletos = "estado-cargando-boletos"
    static let buscar = "estado-cargando-buscar"

    static var todos: [String] { [inicio, boletos, buscar] }
}

// MARK: Pago de prueba (solo compilaciones DEBUG contra una API en modo demo)

enum CompraDemoRonda8 {

    /// El botón «Simular pago» existe solo si la compilación es de pruebas, el API dijo `demo: true` en
    /// `payments/config` y la orden está esperando el pago.
    static func puedeSimular(esDebug: Bool, demoDelApi: Bool, fase: CheckoutFase) -> Bool {
        guard esDebug, demoDelApi else { return false }
        switch fase {
        case .pendiente, .referencia: return true
        case .editando, .verificando, .pagado: return false
        }
    }

    /// En pruebas con el API en modo demo la hoja del banco no se abre sola (su liga va a `localhost:3000`).
    static func omiteElBanco(esDebug: Bool, demoDelApi: Bool) -> Bool {
        esDebug && demoDelApi
    }

    /// Valor de `esDebug` de ESTA compilación.
    static var esCompilacionDebug: Bool {
        #if DEBUG
        return true
        #else
        return false
        #endif
    }

    /// Ruta de la confirmación demo (`orders.controller.ts:187`).
    static func ruta(publicId: String) -> String {
        "orders/\(ApiComprador.segmento(publicId))/demo-confirm"
    }
}

// MARK: Pago confirmado en iPad

enum PagoRonda8 {

    /// Debajo de este alto de panel (teléfono, iPhone acostado) la confirmación queda arriba, como siempre.
    static let altoMinimoParaBajar: CGFloat = 700
    /// Fracción del alto del panel que baja la confirmación (punto óptico un poco arriba del centro).
    static let fraccionDeBajada: CGFloat = 0.22

    /// Aire extra arriba de «¡Pago confirmado!»: solo con un panel ancho Y alto (iPad). 0 en cualquier otro caso.
    static func margenSuperiorConfirmacion(ancho: CGFloat, alto: CGFloat) -> CGFloat {
        guard TabletaRonda8.esAmplio(ancho: ancho), alto >= altoMinimoParaBajar else { return 0 }
        return (alto * fraccionDeBajada).rounded()
    }
}

// MARK: Boleto: nada de códigos crudos a la vista (COMP-R3-02)

enum BoletoRonda8 {

    /// Lo que se enseña en lugar del código técnico del boleto o de la orden: el texto no lleva ni «CI-ORD-0001» ni «N.º 001».
    static let tituloCodigoBoleto = "Código del boleto"
    static let ayudaCodigoBoleto = "Cópialo para soporte o para la puerta"
    static let tituloCodigoOrden = "Código de orden"
    static let ayudaCodigoOrden = "Cópialo para recuperar tu compra o escribir a soporte"

    /// Aire al pie de la tarjeta del boleto para que la píldora de puntos del carrusel no toque «Admisión general» (COMP-R7-07:
    /// con 26 pt quedaban ≈ 3 pt de hueco en horizontal). Con un solo boleto no hay puntos y no hace falta aire.
    /// Con la frase «1 de 3 · desliza» bajo los puntos la píldora mide casi el doble: de 40 a 64.
    static let espacioPuntos: CGFloat = 64

    static func espacioInferiorDePuntos(paginas: Int) -> CGFloat {
        paginas > 1 ? espacioPuntos : 0
    }

    /// Tamaño del título del evento sobre el boleto: con letra grande baja un punto para que no se parta en 3 renglones.
    static func tamanoTituloEvento(letraGrande: Bool) -> CGFloat {
        letraGrande ? 22 : 26
    }
}

#if DEBUG
extension ApiComprador {

    /// `POST orders/{publicId}/demo-confirm`: la pasarela demo no manda aviso de pago, así que en pruebas la persona
    /// confirma SU orden. Con sesión va el token de la sesión; sin ella, el `accessToken` de la orden en la consulta. Fuera
    /// de modo demo el API contesta 404 (`orders.controller.ts:187`).
    func confirmarPagoDemo(publicId: String, accessToken: String?) async throws {
        var consulta: [String: String?] = [:]
        if !api.tieneSesion, let accessToken, !accessToken.isEmpty { consulta["accessToken"] = accessToken }
        _ = try await api.post(CompraDemoRonda8.ruta(publicId: publicId), json: [:], consulta: consulta)
    }
}
#endif
