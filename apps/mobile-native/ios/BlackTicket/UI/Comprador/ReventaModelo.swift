import Observation
import SwiftUI

/// Un boleto propio que se puede poner en venta. No lleva la clave de firma del QR.
struct ReventaVendible: Identifiable, Hashable {
    let id: String
    let evento: String
    let eventoId: String
    let empiezaEn: String?
    let ubicacion: String
    /// Zona horaria IANA del evento (la cartera la trae si el API la manda): `empiezaEn` se lee en ella. `nil`: la de México.
    var zonaHorariaId: String? = nil

    var resumen: BoletoResumen {
        BoletoResumen(id: id, evento: evento, ubicacion: ubicacion)
    }
}

/// Lo que se sabe de la CLABE donde se depositan las ventas.
enum ReventaClabeEstado: Equatable {
    case cargando
    /// Guardada; el servidor la devuelve enmascarada («••••1234»).
    case guardada(String)
    case faltante
    case fallo(String)
}

/// Datos de las tres pestañas de Reventa. Cada una carga aparte y conserva lo que ya tenía si una
/// actualización falla.
@MainActor
@Observable
final class ReventaModelo {
    private(set) var anuncios: EstadoCarga<[ReventaAnuncio]> = .inicial
    private(set) var vendibles: EstadoCarga<[ReventaVendible]> = .inicial
    private(set) var ventas: EstadoCarga<[ReventaMiVenta]> = .inicial
    private(set) var clabe: ReventaClabeEstado = .cargando
    private(set) var guardandoClabe = false
    /// Anuncio que se está quitando de la venta (bloquea el doble toque).
    private(set) var quitando: String?
    /// La lista de boletos para vender es la copia guardada (sin señal).
    private(set) var avisoVendibles: String?
    /// Una actualización falló pero ya había datos en pantalla.
    private(set) var errorRefresco: String?

    // MARK: Comprar

    /// `GET resale/listings` (público). Sin los anuncios propios y sin eventos que ya empezaron.
    func cargarAnuncios(comprador: ApiComprador, eventId: String?, usuarioId: String?) async {
        if anuncios.valor == nil { anuncios = .cargando }
        errorRefresco = nil
        do {
            var consulta: [String: String?] = ["limit": "40"]
            if let eventId, !eventId.isEmpty { consulta["eventId"] = eventId }
            let datos: Data = try await comprador.api.get("resale/listings", consulta: consulta, auth: false)
            var lista: [ReventaAnuncio] = try ReventaAnunciosParser.leer(datos)
            if let eventId, !eventId.isEmpty {
                lista = lista.filter { $0.eventoId == nil || $0.eventoId == eventId }
            }
            anuncios = .listo(ReventaAnunciosParser.visibles(lista, usuarioId: usuarioId))
        } catch {
            if esCancelacion(error) {
                if anuncios.valor == nil { anuncios = .inicial }
                return
            }
            if anuncios.valor != nil {
                errorRefresco = mensajeDe(error)
            } else {
                anuncios = .desde(error)
            }
        }
    }

    // MARK: Vender

    /// Los boletos vigentes de eventos que no han pasado (de `orders/mine/wallet`).
    func cargarVendibles(comprador: ApiComprador, eventId: String?) async {
        if vendibles.valor == nil { vendibles = .cargando }
        errorRefresco = nil
        do {
            let resultado: ResultadoCartera = try await comprador.cargarCartera()
            avisoVendibles = resultado.aviso
            var lista: [ReventaVendible] = CompradorBoletosLogica.vendibles(resultado.carteras).map { par in
                ReventaVendible(
                    id: par.boleto.id,
                    evento: par.evento.title,
                    eventoId: par.evento.id,
                    empiezaEn: par.evento.startsAt,
                    ubicacion: par.boleto.ubicacion,
                    zonaHorariaId: par.evento.timezone
                )
            }
            if let eventId, !eventId.isEmpty {
                lista = lista.filter { $0.eventoId == eventId }
            }
            vendibles = .listo(lista)
        } catch {
            if esCancelacion(error) {
                if vendibles.valor == nil { vendibles = .inicial }
                return
            }
            if vendibles.valor != nil {
                errorRefresco = mensajeDe(error)
            } else {
                vendibles = .desde(error)
            }
        }
    }

    func cargarClabe(comprador: ApiComprador) async {
        do {
            let datos: ClabeVendedor = try await comprador.clabeReventa()
            if let texto = datos.clabe, !texto.isEmpty {
                clabe = .guardada(texto)
            } else {
                clabe = .faltante
            }
        } catch {
            if esCancelacion(error) { return }
            if case .guardada = clabe { return }
            clabe = .fallo(mensajeDe(error))
        }
    }

    /// Guarda la CLABE (el servidor valida el dígito verificador). Devuelve el mensaje del error, o `nil`.
    func guardarClabe(comprador: ApiComprador, texto: String) async -> String? {
        guard !guardandoClabe else { return nil }
        guardandoClabe = true
        defer { guardandoClabe = false }
        let limpia: String = CompradorBoletosLogica.clabeLimpia(texto)
        do {
            let datos: ClabeVendedor = try await comprador.guardarClabeReventa(limpia)
            if let enmascarada = datos.clabe, !enmascarada.isEmpty {
                clabe = .guardada(enmascarada)
            } else {
                clabe = .guardada("••••" + String(limpia.suffix(4)))
            }
            return nil
        } catch {
            if esCancelacion(error) { return nil }
            return mensajeDe(error)
        }
    }

    // MARK: Mis ventas

    /// `GET resale/mine`.
    func cargarVentas(comprador: ApiComprador) async {
        if ventas.valor == nil { ventas = .cargando }
        errorRefresco = nil
        do {
            let datos: Data = try await comprador.api.get("resale/mine")
            ventas = .listo(try ReventaMisVentasParser.leer(datos))
        } catch {
            if esCancelacion(error) {
                if ventas.valor == nil { ventas = .inicial }
                return
            }
            if ventas.valor != nil {
                errorRefresco = mensajeDe(error)
            } else {
                ventas = .desde(error)
            }
        }
    }

    /// `POST resale/listings/:id/cancel`: el boleto regresa a la cartera. Devuelve el error, o `nil`.
    func quitarDeVenta(comprador: ApiComprador, id: String) async -> String? {
        guard quitando == nil else { return nil }
        quitando = id
        defer { quitando = nil }
        do {
            let ruta = "resale/listings/\(ApiComprador.segmento(id))/cancel"
            _ = try await comprador.api.post(ruta, json: [:])
            return nil
        } catch {
            if esCancelacion(error) { return nil }
            return mensajeDe(error)
        }
    }
}
