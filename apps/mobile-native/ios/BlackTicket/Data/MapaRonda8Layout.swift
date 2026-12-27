import Foundation
import CoreGraphics

// Disposición del mapa en la ficha del evento, ronda 7 del capataz (informe de la ronda 6, 19-12-2026). Todo son cuentas
// puras que reciben el tamaño de la ventana, la clase de tamaño y la letra del sistema: así se prueban sin simulador
// (`MapaRonda8Tests`) con iPhone 393×852 y 852×393, iPad de 11" 834×1194 y 1194×834, letra grande y la más grande (AX5).

// MARK: MAPA-R6-01 y MAPA-R6-02 · dónde va el mapa, la tarjeta y la leyenda

/// Cómo se reparte la ficha con mapa. Antes el mapa vivía dentro del mismo scroll que la leyenda, la tarjeta y la barra de
/// compra: con letra grande el mapa quedaba en una tira de 14 % y, en el teléfono acostado, la página se desplazaba hasta que el
/// plano era una franja que enseñaba la zona equivocada.
struct DisposicionMapa: Equatable {

    enum Modo: Equatable {
        /// Teléfono vertical con letra normal: el mapa va arriba, dentro del scroll de la ficha, con su leyenda y su tarjeta.
        case columna
        /// Teléfono vertical con letra grande (sin ser letra de accesibilidad) y espacio de sobra: el plano queda FIJO arriba (38 %
        /// del alto) y todo lo demás se desplaza abajo. Solo si bajo el plano y la barra queda el 40 % del alto o más (`fijaElPlano`);
        /// si no, el mapa entra en el scroll de la ficha como en `.columna`, con el mismo alto de plano.
        case columnaLetraGrande
        /// iPad (vertical y horizontal): el mapa a la izquierda a todo el alto; la tarjeta de la zona fija arriba de la lista.
        case panelesTableta
        /// Teléfono acostado: el plano a todo el alto a la izquierda con sus controles en columna; tarjeta y leyenda a la derecha.
        case panelesTelefono
    }

    let modo: Modo
    /// Alto fijo del plano (pt); `nil`: el plano llena el panel.
    let altoPlano: Double?
    /// Ver todo, escenario, acercar y alejar en una columna de 48 pt al lado del plano (en vez de una barra debajo).
    let controlesEnColumna: Bool
    /// La tarjeta de la zona va debajo del plano, dentro de la sección del mapa; si no, la pone la ficha en otro sitio.
    let tarjetaDentro: Bool
    /// La leyenda y el aviso de qué hacer van debajo del plano; si no, los pone la ficha en otro sitio.
    let leyendaDentro: Bool
    /// La leyenda se pliega en una fila de un renglón (letra grande).
    let leyendaPlegada: Bool
    /// La tarjeta de la zona va ANTES del aviso y la leyenda (letra grande): «Elegir asientos» / «Avisarme si se libera» queda justo
    /// debajo del plano y sobre la barra de compra, sin desplazar (MAPA-R6-01 y R4-06, 7b).
    let tarjetaPrimero: Bool
    /// Con una zona elegida la leyenda se pliega en una fila de un renglón aunque sin zona se vea completa (letra grande): la tarjeta
    /// necesita el sitio y la leyenda sigue a un toque (`leyendaPlegadaAhora`).
    let leyendaPlegadaConZona: Bool

    var tarjetaFuera: Bool { !tarjetaDentro }
    var leyendaFuera: Bool { !leyendaDentro }

    /// ¿La leyenda va plegada ahora? Si la disposición la pliega siempre, o la pliega al haber una zona elegida y ya la hay.
    static func leyendaPlegadaAhora(plegada: Bool, plegadaConZona: Bool, hayZona: Bool) -> Bool {
        plegada || (plegadaConZona && hayZona)
    }

    /// Lo único que `PieDelMapa` lee de la disposición (qué pinta, en qué orden y si pliega la leyenda). La sección del mapa lo
    /// toma de aquí, así que el cableado de las banderas se prueba sin simulador (MAPA-R7-01).
    var ajustesDelPie: AjustesDelPieDelMapa {
        AjustesDelPieDelMapa(
            conTarjeta: tarjetaDentro, conLeyenda: leyendaDentro, tarjetaPrimero: tarjetaPrimero,
            plegarLeyenda: leyendaPlegada, plegarLeyendaConZona: leyendaPlegadaConZona
        )
    }

    /// La disposición de siempre (una columna, todo dentro): la que usan las llamadas que fijan su propio alto.
    static let columnaBase = DisposicionMapa(
        modo: .columna, altoPlano: nil, controlesEnColumna: false, tarjetaDentro: true, leyendaDentro: true, leyendaPlegada: false,
        tarjetaPrimero: false, leyendaPlegadaConZona: false
    )

    /// La hoja «Elegir asientos» de la taquilla: la tarjeta de la zona va justo debajo del plano y la leyenda plegada, porque ahí la
    /// tarjeta es el ÚNICO camino a los asientos. Con la leyenda en medio, su «Elegir asientos» quedaba bajo la barra de «Usar».
    static let taquilla = DisposicionMapa(
        modo: .columna, altoPlano: nil, controlesEnColumna: false, tarjetaDentro: true, leyendaDentro: true, leyendaPlegada: false,
        tarjetaPrimero: true, leyendaPlegadaConZona: true
    )

    // Lo que se come cada pieza (pt), a ojo: la barra de compra, los controles, la leyenda y la tarjeta de la zona.
    static let alturaDeBarra: Double = 96
    static let alturaDeControles: Double = 48
    static let alturaDeLeyenda: Double = 80
    static let alturaDeTarjeta: Double = 170
    static let aireVertical: Double = 24

    /// Alto del plano en una columna con letra normal: lo que deja el contenedor tras la barra de compra, los controles, la
    /// leyenda y la tarjeta, para que mapa y tarjeta CAIGAN juntos en la pantalla (sin franja del cartel ni tarjeta bajo la
    /// barra, MAPA-R5-03). Entre 300 y 520 pt y nunca más del 55 % del contenedor.
    static func altoPlanoColumna(altoContenedor: Double) -> Double {
        let tope: Double = min(max(altoContenedor * 0.55, 300), 520)
        let presupuesto: Double = altoContenedor - alturaDeBarra - alturaDeControles - alturaDeLeyenda - alturaDeTarjeta - aireVertical
        return min(tope, max(presupuesto, 300))
    }

    /// Título, indicación y «Ver el lugar en 3D» encima del plano en la hoja de la taquilla (medido en iPhone 16 Pro: 183 pt).
    static let alturaDeCabeceraTaquilla: Double = 184

    /// Alto del plano en la hoja de la taquilla de pie. `altoContenedor` ya no incluye la barra de «Usar»: se reparte entre la
    /// cabecera, el plano, los controles y la tarjeta, para que «Elegir asientos» se vea sin desplazar. Mínimo 220 pt.
    static func altoPlanoTaquilla(altoContenedor: Double) -> Double {
        let libre: Double = altoContenedor - alturaDeCabeceraTaquilla - alturaDeControles - alturaDeTarjeta - aireVertical
        return min(altoPlanoColumna(altoContenedor: altoContenedor), max(libre, 220))
    }

    /// Qué parte del alto del contenedor se lleva el plano con letra grande, fijo o dentro del scroll (38 %).
    static let fraccionDelPlanoConLetraGrande: Double = 0.38

    /// Alto del plano con letra grande: el 38 % del contenedor (entre 240 y 520 pt). MAPA-R6-01: con letra grande el mapa quedaba en
    /// 14 % y la zona elegida no se veía. En la captura de CI de la ronda 7 (AX5, iPhone 16 Pro) un plano FIJO del 55 % con la barra
    /// de compra en 22 % dejaba una rendija de 25 % para leer «Tus asientos» y «Avísame si se libera»: por eso el plano es más
    /// moderado y, con poco espacio libre, ni siquiera se fija (`fijaElPlano`).
    static func altoPlanoLetraGrande(altoContenedor: Double) -> Double {
        min(max(altoContenedor * fraccionDelPlanoConLetraGrande, 240), 520)
    }

    /// Lo que se come la barra de compra con letra grande (pt): crece con la letra. De 96 con letra normal a ~187 con AX5 (el 22 %
    /// de un iPhone 16 Pro en la captura de CI): +45 % del alto base por cada punto de escala sobre 1.
    static func alturaDeBarraConLetra(escalaLetra: Double) -> Double {
        let e: Double = min(max(escalaLetra, 1), 3.2)
        return alturaDeBarra * (1 + 0.45 * (e - 1))
    }

    /// Desde esta escala la letra es de accesibilidad (`DynamicTypeSize.isAccessibilitySize`): AX1 vale 1.65 y xxxLarge 1.35 en
    /// `Adaptable.escalaDeLetra`. Con letra de accesibilidad el plano nunca se fija.
    static let escalaDeAccesibilidad: Double = 1.6

    static func esLetraDeAccesibilidad(_ escalaLetra: Double) -> Bool {
        escalaLetra >= escalaDeAccesibilidad
    }

    /// Margen vertical que lleva el plano fijo (8 pt arriba y 8 abajo).
    static let margenDelPlanoFijo: Double = 16

    /// Lo que debe quedar libre para leer el contenido que se desplaza (tarjeta, «Tus asientos», lista): el 40 % del alto.
    static let fraccionMinimaLibre: Double = 0.40

    /// Lo que queda libre para el contenido que se desplaza si el plano se fija: el alto, menos el plano, su margen y la barra.
    static func espacioLibreConPlanoFijo(altoContenedor: Double, escalaLetra: Double) -> Double {
        altoContenedor - altoPlanoLetraGrande(altoContenedor: altoContenedor) - margenDelPlanoFijo
            - alturaDeBarraConLetra(escalaLetra: escalaLetra)
    }

    /// ¿Se fija el plano arriba con letra grande? Solo sin letra de accesibilidad y con el 40 % del alto libre debajo.
    static func fijaElPlano(altoContenedor: Double, escalaLetra: Double) -> Bool {
        guard altoContenedor > 0, !esLetraDeAccesibilidad(escalaLetra) else { return false }
        let libre: Double = espacioLibreConPlanoFijo(altoContenedor: altoContenedor, escalaLetra: escalaLetra)
        return libre >= fraccionMinimaLibre * altoContenedor
    }

    /// Qué parte del alto de su panel se lleva el plano en dos paneles: todo el alto en el teléfono acostado; en iPad lo que
    /// deja la barra de controles y la línea de leyenda de abajo (la tarjeta ya no reserva un hueco: va fija en el otro panel).
    static func fraccionDelPlanoEnPanel(altoPanel: Double, modo: Modo) -> Double {
        guard altoPanel > 0 else { return 0 }
        switch modo {
        case .panelesTelefono:
            return 1
        case .panelesTableta:
            return max(0, altoPanel - alturaDeControles - alturaDeLeyenda - 16) / altoPanel
        case .columna, .columnaLetraGrande:
            return 0
        }
    }

    /// ¿Se reparte en dos paneles? Desde 600 pt de ancho (iPad, también vertical) o con el teléfono acostado (`Adaptable`).
    static func dosPaneles(ancho: Double, alto: Double) -> Bool {
        ancho >= Double(Adaptable.corteMedia) || Adaptable.dosPaneles(ancho: CGFloat(ancho), alto: CGFloat(alto))
    }

    /// - Parameters:
    ///   - ancho, alto: el contenedor de la ficha (debajo de la barra superior, incluida la barra de compra).
    ///   - claseCompacta: clase de tamaño vertical compacta (iPhone acostado).
    ///   - escalaLetra: cuánto crece la letra (1 = normal; `Adaptable.escalaDeLetra`).
    static func calcular(ancho: Double, alto: Double, claseCompacta: Bool, escalaLetra: Double) -> DisposicionMapa {
        if dosPaneles(ancho: ancho, alto: alto) {
            if claseCompacta {
                return DisposicionMapa(
                    modo: .panelesTelefono, altoPlano: nil, controlesEnColumna: true,
                    tarjetaDentro: false, leyendaDentro: false, leyendaPlegada: false,
                    tarjetaPrimero: true, leyendaPlegadaConZona: false
                )
            }
            return DisposicionMapa(
                modo: .panelesTableta, altoPlano: nil, controlesEnColumna: false,
                tarjetaDentro: false, leyendaDentro: true, leyendaPlegada: false,
                tarjetaPrimero: false, leyendaPlegadaConZona: false
            )
        }
        if escalaLetra >= Double(Adaptable.letraGrande) {
            let altoLetraGrande: Double = altoPlanoLetraGrande(altoContenedor: alto)
            if fijaElPlano(altoContenedor: alto, escalaLetra: escalaLetra) {
                return DisposicionMapa(
                    modo: .columnaLetraGrande, altoPlano: altoLetraGrande, controlesEnColumna: true,
                    tarjetaDentro: false, leyendaDentro: false, leyendaPlegada: true,
                    tarjetaPrimero: true, leyendaPlegadaConZona: false
                )
            }
            // Poco espacio libre o letra de accesibilidad: el mapa (moderado) entra en el scroll con todo lo demás, sus controles
            // en una fila debajo. MAPA-R6-01 y R4-06 (7b): la tarjeta de la zona va ANTES del aviso y la leyenda, y con una zona
            // elegida la leyenda se pliega a una línea, para que «Elegir asientos» quede sobre la barra de compra sin desplazar
            // (antes la leyenda de siete renglones y el aviso empujaban la tarjeta debajo de la barra). Sin zona la leyenda se ve completa.
            return DisposicionMapa(
                modo: .columna, altoPlano: altoLetraGrande, controlesEnColumna: false,
                tarjetaDentro: true, leyendaDentro: true, leyendaPlegada: false,
                tarjetaPrimero: true, leyendaPlegadaConZona: true
            )
        }
        return DisposicionMapa(
            modo: .columna, altoPlano: altoPlanoColumna(altoContenedor: alto), controlesEnColumna: false,
            tarjetaDentro: true, leyendaDentro: true, leyendaPlegada: false,
            tarjetaPrimero: false, leyendaPlegadaConZona: false
        )
    }
}

/// Los parámetros de `PieDelMapa` que salen de la disposición (ver `DisposicionMapa.ajustesDelPie`).
struct AjustesDelPieDelMapa: Equatable {
    let conTarjeta: Bool
    let conLeyenda: Bool
    let tarjetaPrimero: Bool
    let plegarLeyenda: Bool
    let plegarLeyendaConZona: Bool
}

// MARK: MAPA-R6-04 · un solo aviso, que cambia con el estado

enum HintDelMapa {

    enum Estado: Equatable {
        /// Todavía no se tocó ninguna zona.
        case sinZona
        /// Hay una zona elegida y el mapa se ve completo.
        case zonaElegida
        /// El mapa está acercado y los asientos se pueden tocar.
        case acercado
    }

    static let textoSinZona: String = "Toca una zona del mapa para ver su precio y cuántos quedan."
    static let textoZonaConAsientos: String = "Acerca el mapa o toca «Elegir asientos» para escoger tu lugar."
    /// Lo mismo cuando «Elegir asientos» no está a la vista (taquilla, con la tarjeta de la zona cerrada).
    static let textoZonaSinBoton: String = "Acerca el mapa o toca la zona para escoger el lugar."
    static let textoAcercado: String = "Toca un asiento para elegirlo."

    static func estado(hayZona: Bool, acercado: Bool) -> Estado {
        if acercado { return .acercado }
        return hayZona ? .zonaElegida : .sinZona
    }

    /// El ÚNICO aviso de debajo del mapa (en iPad antes salían dos seguidos). `nil`: no hay nada que decir.
    static func texto(estado: Estado, zonaConAsientos: Bool, hayEleccion: Bool, hayBoton: Bool = true) -> String? {
        switch estado {
        case .sinZona:
            return textoSinZona
        case .zonaElegida:
            guard zonaConAsientos && !hayEleccion else { return nil }
            return hayBoton ? textoZonaConAsientos : textoZonaSinBoton
        case .acercado:
            return hayEleccion ? nil : textoAcercado
        }
    }
}

// MARK: MAPA-R6-06 y MAPA-R6-08 · lo que dice la tarjeta de la zona

/// Lo que se escribe en la tarjeta. El precio forma parte fija: si hay oferta SIEMPRE viene, también en una zona agotada.
struct ContenidoDeTarjeta: Equatable {
    /// «Nivel 300 · Sección 301» o, si se tocó un asiento, «Fila C · Asiento 8».
    let titulo: String
    /// La zona a la que pertenece el asiento tocado; `nil` en la tarjeta de una zona.
    let subtitulo: String?
    /// «$1,227.60»; `nil` solo si la zona no tiene oferta (no se vende).
    let precio: String?
    /// «12 disponibles», «Agotada», «Sin boletos a la venta» o, de un asiento, «Libre», «Elegido»…; vacío si no hay nada que decir.
    let estado: String
    /// Una línea chica: qué hacer si está agotada, «Admisión general», «Visibilidad limitada».
    let nota: String?
    /// La tarjeta habla de un asiento.
    let esDeAsiento: Bool
}

enum TarjetaDeZona {

    /// - Parameters:
    ///   - indiceAsiento: el asiento tocado (`nil`: la tarjeta es de la zona).
    ///   - estadoAsiento: lo que dice el API de ese asiento (`nil`: todavía no se sabe).
    ///   - elegido: ese asiento ya está entre los elegidos.
    ///   - mensaje: un aviso que reemplaza lo demás («Máximo 6 asientos por compra.»).
    ///   - elegidos: todos los asientos elegidos de la compra. Si el tocado es uno de ellos y hay dos o más, la tarjeta dice cuántos
    ///     son («2 asientos elegidos» · «Platea») en vez de nombrar solo el último que se tocó; cuáles son lo dicen los chips de
    ///     «Tus asientos» y la barra de compra.
    static func contenido(
        zona: ZonaMapa, indiceAsiento: Int?, estadoAsiento: EstadoAsiento?, elegido: Bool, mensaje: String?,
        elegidos: [AsientoElegido] = []
    ) -> ContenidoDeTarjeta {
        let nombre: String = ZonasMapa.nombreDeNegocio(zona)
        var precio: String? = nil
        if let oferta = zona.oferta { precio = PrecioFicha.texto(oferta.allInPrice) }
        if let i = indiceAsiento, let a = zona.seccion.asientos, i >= 0, i < a.cantidad {
            if elegido && mensaje == nil && elegidos.count >= 2 {
                // Con dos o más elegidos, nombrar solo el último tocado confundía («Fila D · Asiento 8» con D7 y D8 elegidos): la
                // tarjeta resume la elección entera. Los chips «Quitar» de «Tus asientos» siguen donde estaban. MAPA-R6-08 (7b): la
                // lista de lugares («C7, C8») YA la dan los chips de «Tus asientos» y la barra de compra: la tarjeta solo cuenta y
                // nombra la zona («2 asientos elegidos» · «Platea» · «$ por boleto»), sin repetir la elección una tercera vez.
                return ContenidoDeTarjeta(
                    titulo: "\(elegidos.count) asientos elegidos", subtitulo: nombre, precio: precio,
                    estado: precio == nil ? "" : "por boleto", nota: nil, esDeAsiento: true
                )
            }
            // La tarjeta de un asiento habla de ESE asiento: todos los elegidos van en la barra de compra y en «Tus asientos»
            // (antes repetía «Elegido · tus asientos: C7, C8», MAPA-R6-08).
            let estado: String = mensaje ?? SeleccionAsientos.textoDeEstado(estadoAsiento, elegido: elegido)
            return ContenidoDeTarjeta(
                titulo: a.descripcion(i), subtitulo: nombre, precio: precio, estado: estado, nota: nil, esDeAsiento: true
            )
        }
        var estado: String = ""
        if zona.oferta == nil {
            estado = "Sin boletos a la venta"
        } else if zona.agotada {
            estado = "Agotada"
        } else if let oferta = zona.oferta, let resta = oferta.remainingQuantity {
            estado = ZonasMapa.textoDisponibles(resta)
        }
        let nota: String? = mensaje ?? MapaTarjetaReglas.nota(
            elegible: zona.elegible, agotada: zona.agotada, tieneOferta: zona.oferta != nil,
            tieneAsientos: zona.seccion.tieneAsientos, visibilidadLimitada: zona.visibilidadLimitada
        )
        return ContenidoDeTarjeta(titulo: nombre, subtitulo: nil, precio: precio, estado: estado, nota: nota, esDeAsiento: false)
    }
}

// MARK: MAPA-R3-08 y MAPA-R6-08 · la leyenda dice solo lo que se ve

enum LeyendaDelMapa {

    /// Los estados de asiento que explica la leyenda: «Ocupado» y «Apartado» solo con los asientos a la vista; «Tu elección»
    /// solo si ya hay algo elegido (antes quedaba huérfano en la leyenda sin ninguna elección).
    static func estadosDeAsiento(conAsientos: Bool, acercado: Bool, hayEleccion: Bool) -> [EstadoVisualAsiento] {
        guard conAsientos else { return [] }
        var lista: [EstadoVisualAsiento] = []
        if acercado {
            lista.append(.ocupado)
            lista.append(.apartado)
        }
        if hayEleccion { lista.append(.elegido) }
        return lista
    }

    static func etiqueta(_ estado: EstadoVisualAsiento) -> String {
        switch estado {
        case .libre: return "Libre"
        case .ocupado: return "Ocupado"
        case .apartado: return "Apartado"
        case .elegido: return "Tu elección"
        }
    }
}

// MARK: MAPA-R6-11 · el mismo color de zona en el mapa y en la lista

extension MapaZonas {

    /// El color con que el mapa pinta la zona de una oferta (el de su tramo de precio): la lista de zonas lo usa para su punto
    /// de color y cualquier pantalla (Admin, Promotor) que quiera enlazar una fila con el mapa. `nil` si la zona no se vende
    /// o está agotada (el mapa la pinta en gris con rayas).
    func colorDeZona(ofertaId: String?) -> UInt32? {
        guard let zona = deOferta(ofertaId), zona.tramo >= 0, zona.tramo < tramos.count else { return nil }
        return tramos[zona.tramo].color
    }
}

// MARK: MAPA-R7-09 (2.º arreglo) · la píldora «ESCENARIO» vive en una franja propia, nunca sobre asientos

extension EscenarioMapa {
    /// El rectángulo del escenario en el mundo del mapa (para las cuentas de la franja).
    var limitesMundo: LimitesMapa {
        LimitesMapa(minX: x, minY: y, maxX: x + ancho, maxY: y + fondo)
    }
}

/// Con el mapa acercado y el escenario fuera del marco, la píldora «▲ ESCENARIO» flotaba sobre el dibujo y en la captura de CI del
/// iPhone 16 Pro tapaba los asientos A3 a A7 de VIP. Ahora el visor reserva una FRANJA arriba donde solo vive la píldora y todo lo
/// demás (zonas, asientos, letras de fila, asientos elegidos) se recorta debajo de ella: franja y contenido nunca se cruzan, con
/// ningún zoom ni desplazamiento. Con el escenario a la vista no hay franja y el mapa se ve igual que siempre.
enum FranjaDelEscenario {
    /// Alto de la franja (pt): la píldora (letra de 12 pt hasta ×1.3, más 6 de aire) cabe con 2 pt por lado.
    static let altoDeLaFranja: Double = 32

    /// Aire (pt) arriba y abajo de la píldora dentro de la franja.
    static let aireDeLaPildora: Double = 2

    /// Qué parte del escenario (a lo ancho y a lo alto) debe verse en el marco para contarlo «a la vista». MAPA-R6-09 y R4-05 (7b):
    /// con solo 8 pt del borde de abajo del escenario dentro del marco (iPad horizontal con asientos elegidos) no había franja ni
    /// cabía la placa, y quedaba una banda dorada sin texto. Ahora una rendija no cuenta: se ve la franja con su píldora.
    static let fraccionVisibleMinima: Double = 0.6

    /// Alto (pt) que basta con ver del escenario aunque no llegue al 60 %: lo que mide la píldora más alta (letra ×1.3) dentro de la
    /// franja, con su aire. Si se ve tanto como la píldora, la placa «ESCENARIO» cabe sobre el dibujo.
    static let altoMinimoVisible: Double = altoDeLaFranja - 2 * aireDeLaPildora

    /// Alto del escenario que debe verse: el 60 % de su alto (o del marco, si el escenario es más alto que él), con tope en lo que
    /// mide la píldora (`altoMinimoVisible`): lo que se cumpla primero.
    static func altoVisibleRequerido(altoEscenario: Double, marcoAlto: Double) -> Double {
        min(fraccionVisibleMinima * min(altoEscenario, marcoAlto), altoMinimoVisible)
    }

    /// Ancho del escenario que debe verse: el 60 % de su ancho (o del marco, si el escenario es más ancho que él).
    static func anchoVisibleRequerido(anchoEscenario: Double, marcoAncho: Double) -> Double {
        fraccionVisibleMinima * min(anchoEscenario, marcoAncho)
    }

    /// ¿Hay franja? Sí cuando el escenario no se ve lo bastante en el marco con esta cámara: queda fuera, solo asoma una rendija
    /// (menos del 60 % de su ancho o de su alto y menos que una píldora) o apenas lo toca. Es la MISMA cuenta con la que la pintura
    /// decide si pone la placa sobre el escenario (`pintarLetreros` recibe este resultado), así que nunca hay franja y placa a la
    /// vez ni una banda del escenario sin texto.
    static func activa(escenario: LimitesMapa?, camara: Camara, marcoAncho: Double, marcoAlto: Double) -> Bool {
        guard let e = escenario, marcoAncho > 0, marcoAlto > 0 else { return false }
        let x0: Double = CamaraMapa.mundoAPantallaX(camara, e.minX, ancho: marcoAncho)
        let x1: Double = CamaraMapa.mundoAPantallaX(camara, e.maxX, ancho: marcoAncho)
        let y0: Double = CamaraMapa.mundoAPantallaY(camara, e.minY, alto: marcoAlto)
        let y1: Double = CamaraMapa.mundoAPantallaY(camara, e.maxY, alto: marcoAlto)
        let toca: Bool = x1 >= 0 && x0 <= marcoAncho && y1 >= 0 && y0 <= marcoAlto
        if !toca { return true }
        let anchoVisible: Double = min(x1, marcoAncho) - max(x0, 0)
        let altoVisible: Double = min(y1, marcoAlto) - max(y0, 0)
        let anchoBasta: Bool = anchoVisible >= anchoVisibleRequerido(anchoEscenario: x1 - x0, marcoAncho: marcoAncho)
        let altoBasta: Bool = altoVisible >= altoVisibleRequerido(altoEscenario: y1 - y0, marcoAlto: marcoAlto)
        return !(anchoBasta && altoBasta)
    }

    /// Cuánto se come la franja del alto del marco: 0 sin franja.
    static func tope(activa: Bool) -> Double {
        activa ? altoDeLaFranja : 0
    }

    /// El rectángulo de la franja, en pantalla (alto 0 si no hay).
    static func franja(marcoAncho: Double, activa: Bool) -> CGRect {
        CGRect(x: 0, y: 0, width: max(marcoAncho, 0), height: tope(activa: activa))
    }

    /// El rectángulo donde se dibuja el mapa: todo el marco sin franja; con franja, lo que queda debajo de ella.
    static func contenido(marcoAncho: Double, marcoAlto: Double, activa: Bool) -> CGRect {
        let arriba: Double = min(tope(activa: activa), max(marcoAlto, 0))
        return CGRect(x: 0, y: arriba, width: max(marcoAncho, 0), height: max(marcoAlto - arriba, 0))
    }

    /// ¿El toque cayó en la franja? Ahí no hay nada que elegir: el contenido de debajo está recortado.
    static func enLaFranja(y: Double, activa: Bool) -> Bool {
        activa && y < altoDeLaFranja
    }

    /// Alto de la píldora a partir del alto de su texto (6 pt de aire).
    static func altoDeLaPildora(altoDeTexto: Double) -> Double {
        altoDeTexto + 6
    }

    /// ¿La píldora cabe entera dentro de la franja, con su aire?
    static func cabeLaPildora(alto: Double) -> Bool {
        alto <= altoDeLaFranja - 2 * aireDeLaPildora
    }

    /// Dónde va la píldora: dentro de la franja, centrada en ella a lo alto; a lo ancho, sobre el escenario si cae en el marco o
    /// pegada al borde más cercano a él; la flecha apunta hacia donde quedó el escenario.
    static func puestoDeLaPildora(
        cx: Double, cy: Double, marcoAncho: Double, marcoAlto: Double, ancho: Double, alto: Double
    ) -> PuestoIndicadorEscenario {
        let base: PuestoIndicadorEscenario = IndicadorDeEscenario.puesto(
            cx: cx, cy: cy, marcoAncho: marcoAncho, marcoAlto: marcoAlto, ancho: ancho, alto: alto
        )
        return PuestoIndicadorEscenario(x: base.x, y: altoDeLaFranja / 2, giro: base.giro, senala: true)
    }
}
