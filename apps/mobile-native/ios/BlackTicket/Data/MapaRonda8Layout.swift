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
        /// Teléfono vertical con letra grande: el plano queda FIJO arriba (la mitad del alto) y todo lo demás se desplaza abajo.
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

    var tarjetaFuera: Bool { !tarjetaDentro }
    var leyendaFuera: Bool { !leyendaDentro }

    /// La disposición de siempre (una columna, todo dentro): la que usan las llamadas que fijan su propio alto.
    static let columnaBase = DisposicionMapa(
        modo: .columna, altoPlano: nil, controlesEnColumna: false, tarjetaDentro: true, leyendaDentro: true, leyendaPlegada: false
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

    /// Alto del plano con letra grande: LA MITAD del contenedor (entre 260 y 520 pt), fijo aunque la barra y la tarjeta crezcan
    /// (MAPA-R6-01: con letra grande el mapa quedaba en 14 % y la zona elegida no se veía).
    static func altoPlanoLetraGrande(altoContenedor: Double) -> Double {
        min(max(altoContenedor * 0.5, 260), 520)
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
                    tarjetaDentro: false, leyendaDentro: false, leyendaPlegada: false
                )
            }
            return DisposicionMapa(
                modo: .panelesTableta, altoPlano: nil, controlesEnColumna: false,
                tarjetaDentro: false, leyendaDentro: true, leyendaPlegada: false
            )
        }
        if escalaLetra >= Double(Adaptable.letraGrande) {
            return DisposicionMapa(
                modo: .columnaLetraGrande, altoPlano: altoPlanoLetraGrande(altoContenedor: alto), controlesEnColumna: true,
                tarjetaDentro: false, leyendaDentro: false, leyendaPlegada: true
            )
        }
        return DisposicionMapa(
            modo: .columna, altoPlano: altoPlanoColumna(altoContenedor: alto), controlesEnColumna: false,
            tarjetaDentro: true, leyendaDentro: true, leyendaPlegada: false
        )
    }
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
    static let textoAcercado: String = "Toca un asiento para elegirlo."

    static func estado(hayZona: Bool, acercado: Bool) -> Estado {
        if acercado { return .acercado }
        return hayZona ? .zonaElegida : .sinZona
    }

    /// El ÚNICO aviso de debajo del mapa (en iPad antes salían dos seguidos). `nil`: no hay nada que decir.
    static func texto(estado: Estado, zonaConAsientos: Bool, hayEleccion: Bool) -> String? {
        switch estado {
        case .sinZona:
            return textoSinZona
        case .zonaElegida:
            return (zonaConAsientos && !hayEleccion) ? textoZonaConAsientos : nil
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
    static func contenido(
        zona: ZonaMapa, indiceAsiento: Int?, estadoAsiento: EstadoAsiento?, elegido: Bool, mensaje: String?
    ) -> ContenidoDeTarjeta {
        let nombre: String = ZonasMapa.nombreDeNegocio(zona)
        var precio: String? = nil
        if let oferta = zona.oferta { precio = PrecioFicha.texto(oferta.allInPrice) }
        if let i = indiceAsiento, let a = zona.seccion.asientos, i >= 0, i < a.cantidad {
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
