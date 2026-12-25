import Observation
import SwiftUI

/// Datos de la pestaña Boletos: la cartera de la cuenta con su copia sin conexión.
///
/// Ninguna pantalla imprime ni guarda aparte la clave de los boletos (`signingKey`): solo viaja dentro de
/// `Wallet` hasta `CodigoRotativoView`.
@MainActor
@Observable
final class BoletosModelo {
    private(set) var estado: EstadoCarga<[Wallet]> = .inicial
    /// `false` cuando lo que se ve es la copia guardada en el teléfono.
    private(set) var sincronizada = true
    /// El API pide confirmar el correo: se ven los boletos propios y un aviso para confirmarlo.
    private(set) var faltaCorreo = false
    /// Texto de la copia («Sin conexión · se muestran tus copias guardadas»).
    private(set) var avisoCopia: String?
    /// Falló una actualización, pero ya había boletos en pantalla: se dejan y se avisa.
    private(set) var errorRefresco: String?
    /// La compra recién pagada aún no se pudo abrir.
    private(set) var avisoOrden: String?
    /// Qué boletos son de órdenes de la cuenta y de qué folio (para reenviar, PDF y transferir).
    private(set) var propiedad: PropiedadBoletos = .vacia

    /// Carteles de los eventos (id y título → ruta de la imagen). El API de la cartera no los trae: salen de la cartelera.
    private(set) var carteles: [String: String] = [:]
    /// La cartelera completa que ya se pidió para los carteles: en iPad llena el espacio con «También en cartelera».
    private(set) var catalogo: [EventoCatalogo] = []

    @ObservationIgnored private var generacion = 0
    /// Folios que la persona agregó con su código de orden: se vuelven a pedir en cada recarga.
    @ObservationIgnored private var foliosAgregados: [String] = []

    var carteras: [Wallet] { estado.valor ?? [] }

    /// Arranca con la cartera que Inicio ya leyó, para que «Abrir QR» enseñe el boleto al instante y sin señal (el QR se genera en el
    /// teléfono). No pisa nada ya cargado; la recarga normal la reemplaza en cuanto llega.
    func sembrar(_ carteras: [Wallet], propiedad: PropiedadBoletos) {
        guard estado.valor == nil, !carteras.isEmpty else { return }
        estado = .listo(CompradorBoletosLogica.ordenar(carteras))
        if self.propiedad == .vacia { self.propiedad = propiedad }
    }

    /// Los boletos de un evento. Se busca por evento (no por folio) para que la pantalla de detalle
    /// siga encontrándolos aunque la cartera cambie de «orden» a «cuenta» al recargar.
    func cartera(eventoId: String) -> Wallet? {
        carteras.first { $0.event.id == eventoId }
    }

    /// Pide los boletos. Con `folioAbrir` (una compra recién pagada) también pide esa orden y la suma;
    /// devuelve el evento que hay que abrir.
    func cargar(comprador: ApiComprador, folioAbrir: String?) async -> String? {
        generacion += 1
        let mia = generacion
        if estado.valor == nil { estado = .cargando }
        errorRefresco = nil
        avisoOrden = nil

        // El folio de cada boleto no viene en `orders/mine/wallet`: sale de `orders/mine`, en paralelo.
        async let datosOrdenes: Data? = try? await comprador.api.get("orders/mine")
        do {
            let resultado: ResultadoCartera = try await comprador.cargarCartera()
            let datos: Data? = await datosOrdenes
            guard mia == generacion else { return nil }

            var nueva: PropiedadBoletos = propiedad
            if resultado.sincronizada, let datos {
                nueva = OrdenesCuentaParser.leer(datos)
            }
            var carteras: [Wallet] = CompradorBoletosLogica.conFolios(resultado.carteras, folios: nueva.folioPorBoleto)

            var abrir: String? = nil
            if let folio = folioAbrir, !folio.isEmpty {
                do {
                    let orden: ResultadoOrden = try await comprador.cargarOrden(publicId: folio)
                    guard mia == generacion else { return nil }
                    carteras = CompradorBoletosLogica.fusionar(carteras, con: orden.wallet)
                    abrir = orden.wallet.event.id
                    // La orden que se acaba de pagar es de esta cuenta.
                    for boleto in orden.wallet.tickets {
                        nueva.propios.insert(boleto.id)
                        nueva.folioPorBoleto[boleto.id] = folio
                    }
                    carteras = CompradorBoletosLogica.conFolios(carteras, folios: nueva.folioPorBoleto)
                } catch {
                    if !esCancelacion(error) {
                        avisoOrden = "Tu compra aún no aparece aquí. Desliza hacia abajo en un momento para actualizar."
                    }
                }
            }

            // Compras sin cuenta: las órdenes guardadas en este teléfono (solo sin sesión) y las agregadas con código.
            var extras: [String] = foliosAgregados
            if !comprador.api.tieneSesion {
                for folio in comprador.foliosGuardados() where !extras.contains(folio) { extras.append(folio) }
            }
            for folio in extras where folio != folioAbrir {
                guard let orden = try? await comprador.cargarOrden(publicId: folio) else { continue }
                guard mia == generacion else { return nil }
                carteras = CompradorBoletosLogica.fusionar(carteras, con: orden.wallet)
                for boleto in orden.wallet.tickets { nueva.folioPorBoleto[boleto.id] = folio }
            }
            carteras = CompradorBoletosLogica.conFolios(carteras, folios: nueva.folioPorBoleto)

            propiedad = nueva
            sincronizada = resultado.sincronizada
            faltaCorreo = resultado.faltaCorreo
            avisoCopia = resultado.aviso
            estado = .listo(CompradorBoletosLogica.ordenar(carteras))
            return abrir
        } catch {
            guard mia == generacion else { return nil }
            if esCancelacion(error) {
                if estado.valor == nil { estado = .inicial }
                return nil
            }
            if estado.valor != nil {
                errorRefresco = mensajeDe(error)
            } else {
                estado = .desde(error)
            }
            return nil
        }
    }

    // MARK: Carteles

    /// Pide la cartelera para ponerle cartel a cada tarjeta. Un fallo no molesta: la tarjeta lleva su cartel de tinta.
    func cargarCarteles(comprador: ApiComprador) async {
        guard let lista = try? await comprador.eventos(limite: 40) else { return }
        catalogo = lista
        var pares: [(id: String, titulo: String, imagen: String?)] = []
        for evento in lista {
            pares.append((id: evento.id, titulo: evento.title, imagen: evento.image))
        }
        carteles = BoletosCartelLogica.mapa(de: pares)
    }

    /// La ruta de la imagen del evento de una cartera, si la cartelera la trae.
    func imagen(de evento: WalletEvent) -> String? {
        BoletosCartelLogica.imagen(id: evento.id, titulo: evento.title, en: carteles)
    }

    /// Eventos de la cartelera que la persona todavía no tiene en Boletos (para llenar el espacio en iPad).
    func sugerencias() -> [EventoCatalogo] {
        let propios: [WalletEvent] = carteras.map { (c: Wallet) -> WalletEvent in c.event }
        return SugerenciasRonda8.de(
            catalogo: catalogo,
            excluyendoIds: Set(propios.map { (e: WalletEvent) -> String in e.id }),
            excluyendoTitulos: Set(propios.map { (e: WalletEvent) -> String in e.title })
        )
    }

    // MARK: ¿Compraste sin cuenta?

    /// Agrega una orden con su código («BLT-XXXXXX»). Devuelve el evento que hay que abrir, o el mensaje de error.
    func agregarOrden(codigo: String, comprador: ApiComprador) async -> ResultadoAgregarOrden {
        let folio: String = codigo.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !folio.isEmpty else { return .fallo("Escribe el código de tu orden.") }
        do {
            let orden: ResultadoOrden = try await comprador.cargarOrden(publicId: folio)
            if orden.wallet.tickets.isEmpty {
                return .fallo("Esa orden todavía no tiene boletos. Si acabas de pagar, espera un momento e inténtalo otra vez.")
            }
            var nueva: PropiedadBoletos = propiedad
            for boleto in orden.wallet.tickets { nueva.folioPorBoleto[boleto.id] = folio }
            var carteras: [Wallet] = CompradorBoletosLogica.fusionar(self.carteras, con: orden.wallet)
            carteras = CompradorBoletosLogica.conFolios(carteras, folios: nueva.folioPorBoleto)
            propiedad = nueva
            if !foliosAgregados.contains(folio) { foliosAgregados.append(folio) }
            estado = .listo(CompradorBoletosLogica.ordenar(carteras))
            return .agregada(eventoId: orden.wallet.event.id)
        } catch {
            if let api = error as? ApiError, api.codigo == 404 {
                return .fallo("No encontramos esa orden. Revisa el código que te llegó por correo.")
            }
            return .fallo(mensajeDe(error))
        }
    }
}

/// Lo que pasó al agregar una orden con su código.
enum ResultadoAgregarOrden: Equatable {
    case agregada(eventoId: String)
    case fallo(String)
}
