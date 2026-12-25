import Observation
import SwiftUI

// «Guardados»: los eventos con el corazón encendido (láminas 147 y 148). Gemelo de `ui/v4/V4Guardados.kt` (Android).
// El corazón vive en la ficha del evento (arriba, junto a compartir) y sobre las tarjetas de la cartelera; funciona sin cuenta
// (se guarda en el teléfono) y al entrar se funde con la cuenta (`GuardadosModelo`).

/// El corazón de un evento. `sobreImagen`: va sobre un cartel (vidrio oscuro con el corazón blanco, oro al estar guardado); si no,
/// va sobre la superficie de la pantalla. 44 pt de toque en los dos.
struct CorazonGuardar: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    let eventId: String
    var titulo: String = ""
    var sobreImagen = false

    var body: some View {
        let guardado: Bool = GuardadosModelo.compartido.estaGuardado(eventId)
        Button {
            GuardadosModelo.compartido.alternar(eventId, api: sesion.comprador)
        } label: {
            IconoBT("ph_heart", tam: 22, relleno: guardado)
                .foregroundStyle(guardado ? piel.acento : (sobreImagen ? Color.white : piel.tintaSuave))
                .frame(width: 36, height: 36)
                .background {
                    if sobreImagen { Circle().fill(Color.black.opacity(0.38)) }
                }
                .frame(width: Alto.toque, height: Alto.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(guardado ? "Quitar de guardados" : "Guardar evento")
        .accessibilityValue(titulo)
        .accessibilityIdentifier(guardado ? "guardados.quitar" : "guardados.guardar")
    }
}

extension View {
    /// Pone el corazón de un evento encima de una tarjeta (fuera de su botón: tocarlo no abre el evento).
    func conCorazon(_ eventId: String, titulo: String = "", en alineacion: Alignment = .topTrailing, sobreImagen: Bool = true, margen: CGFloat = 0) -> some View {
        overlay(alignment: alineacion) {
            CorazonGuardar(eventId: eventId, titulo: titulo, sobreImagen: sobreImagen)
                .padding(margen)
        }
    }
}

/// La venta de cada evento guardado (precio, agotado, cuándo abre). La trae la lista de la cuenta (`me/favorites`); con un
/// servidor que aún no la mande se pide la ficha de cada evento, con tope (la ficha lleva el mapa del recinto).
@MainActor
@Observable
final class VentasDeGuardados {
    private(set) var porEvento: [String: VentaDeGuardado] = [:]
    private(set) var vuelta = 0
    private var enCurso = 0
    @ObservationIgnored private var leidos: Set<String> = []

    var cargando: Bool { enCurso > 0 }

    /// Jalar para actualizar vuelve a preguntar; mientras tanto se queda lo que ya se ve.
    func refrescar() {
        leidos = []
        vuelta += 1
    }

    func cargar(_ items: [Guardado], api: ApiComprador) async {
        guard !items.isEmpty, api.api.tieneSesion else { return }
        enCurso += 1
        defer { enCurso -= 1 }
        if let datos = try? await api.api.get("me/favorites") {
            for (id, venta) in CuentaMaqueta.ventasDeLaLista(datos) {
                porEvento[id] = venta
                leidos.insert(id)
            }
        }
        let ahora = Date()
        let sinDato: [Guardado] = items.filter { !leidos.contains($0.eventId) && CuentaMaqueta.necesitaVenta($0, ahora: ahora) }
        for g in sinDato.prefix(CuentaMaqueta.topeDeFichas) {
            if Task.isCancelled { return }
            // Sin señal o evento que ya no está público: la tarjeta queda sin etiqueta.
            if let evento = try? await api.evento(slug: g.slug) {
                porEvento[g.eventId] = VentaDeGuardado(evento: evento)
                leidos.insert(g.eventId)
            }
        }
    }
}

@MainActor
struct GuardadosView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(SessionStore.self) private var sesion
    /// Lleva a Buscar y cierra «Guardados» (lo decide quien la empujó).
    var alExplorar: () -> Void = {}

    @State private var abierto: String?
    @State private var ventas = VentasDeGuardados()

    private var modelo: GuardadosModelo { GuardadosModelo.compartido }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4CuentaEncabezado(titulo: "Guardados", subtitulo: subtitulo) { cerrar() }
                contenido
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .refreshable {
            await sincronizar()
            ventas.refrescar()
        }
        .paginaDeCuentaV4()
        .task { await sincronizar() }
        // Cuando cambia la lista (o se jala para actualizar) se pregunta por la venta de lo que se ve.
        .task(id: claveDeVentas) { await ventas.cargar(modelo.lista.items, api: sesion.comprador) }
        .navigationDestination(item: $abierto) { (slug: String) in
            EventoDetalleView(slug: slug)
        }
    }

    private var claveDeVentas: String {
        "\(ventas.vuelta)|" + modelo.lista.items.map { $0.eventId }.joined(separator: ",")
    }

    private func sincronizar() async {
        await modelo.sincronizar(api: sesion.comprador, usuarioId: sesion.usuario?.id)
    }

    private var subtitulo: String {
        let n: Int = modelo.lista.items.count
        guard modelo.lista.cargado, n > 0 else { return "" }
        return n == 1 ? "1 evento" : "\(n) eventos"
    }

    @ViewBuilder
    private var contenido: some View {
        let lista: EstadoDeGuardados = modelo.lista
        if !sesion.comprador.api.tieneSesion {
            V4CuentaVacio(
                clave: "guardados", glifo: "heart", color: V4Modulos.magenta,
                titulo: "Entra para ver tus guardados",
                detalle: "Los eventos que guardas con el corazón viajan con tu cuenta. Los que ya guardaste en este teléfono se unirán al entrar."
            )
            .padding(.top, V4Espacio.s10)
        } else if !lista.cargado && lista.error == nil {
            V4EsqueletoLista(filas: 3, alto: 136)
                .accessibilityLabel("Cargando tus guardados")
                .padding(.top, V4Espacio.s2)
        } else if lista.items.isEmpty, let error = lista.error {
            V4EstadoError(mensaje: error, sinSenal: lista.sinSenal) {
                Task { await sincronizar() }
            }
        } else if lista.items.isEmpty {
            V4CuentaVacio(
                clave: "guardados", glifo: "heart", color: V4Modulos.magenta,
                titulo: "Aún no guardas eventos",
                detalle: "Toca el corazón de un evento y lo tendrás aquí, listo para cuando abra la venta.",
                accionTitulo: "Ver eventos",
                accion: alExplorar
            )
            .padding(.top, V4Espacio.s10 * 2)
        } else {
            if lista.sinSenal {
                V4LineaSinSenal(texto: "Sin señal: ves lo último que se cargó.")
            }
            LazyVStack(spacing: V4Espacio.s3) {
                ForEach(lista.items) { (g: Guardado) in
                    tarjeta(g)
                }
            }
            .padding(.top, V4Espacio.s2)
        }
    }

    // MARK: Tarjeta

    private func tarjeta(_ g: Guardado) -> some View {
        V4Tarjeta(relleno: V4Espacio.s3) {
            if Adaptable.esLetraGrande(tamano) {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    HStack(alignment: .top) {
                        Button { abierto = g.slug } label: { cartel(g) }
                            .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                            .accessibilityHidden(true)
                        Spacer(minLength: V4Espacio.s3)
                        corazon(g)
                    }
                    Button { abierto = g.slug } label: { textos(g) }
                        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                        .accessibilityHint("Abre el evento")
                }
            } else {
                HStack(spacing: 14) {
                    Button { abierto = g.slug } label: {
                        HStack(spacing: 14) {
                            cartel(g)
                            textos(g)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                    .accessibilityElement(children: .combine)
                    .accessibilityHint("Abre el evento")
                    corazon(g)
                }
            }
        }
    }

    private func cartel(_ g: Guardado) -> some View {
        let apagado: Bool = CuentaMaqueta.seApaga(g, venta: ventas.porEvento[g.eventId], ahora: Date())
        return V4Arte(url: Configuracion.urlImagen(g.imagen))
            .frame(width: 84, height: 112)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .opacity(apagado ? 0.55 : 1)
    }

    private func textos(_ g: Guardado) -> some View {
        let c: V4Colores = piel.v4
        let insignia: InsigniaDeCuenta? = CuentaMaqueta.insigniaDeGuardado(
            g, venta: ventas.porEvento[g.eventId], ahora: Date()
        )
        let dia: String = CompradorLogica.diaYHoraDelEvento(g.inicio, zonaId: g.zonaHorariaId, conNota: false).lowercased()
        let nota: String? = dia.isEmpty ? nil : Formato.notaDeZona(id: g.zonaHorariaId, en: Formato.fecha(g.inicio))
        let cuando: String = nota.map { (n: String) -> String in dia + " · " + n } ?? dia
        let lugar: String = g.recinto ?? g.ciudad ?? ""
        return VStack(alignment: .leading, spacing: 2) {
            Text(g.titulo)
                .font(V4CuentaLetra.filaTitulo)
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            if !cuando.isEmpty {
                Text(cuando)
                    .font(V4CuentaLetra.filaDetalle.monospacedDigit())
                    .foregroundStyle(c.tx3)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !lugar.isEmpty {
                Text(lugar)
                    .font(V4CuentaLetra.filaDetalle)
                    .foregroundStyle(c.tx3)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let insignia {
                V4CuentaInsignia(insignia: insignia)
                    .padding(.top, 6)
            } else if ventas.cargando && CuentaMaqueta.necesitaVenta(g, ahora: Date()) {
                V4Hueco(ancho: 96, alto: 24)
                    .padding(.top, 6)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    private func corazon(_ g: Guardado) -> some View {
        Button {
            modelo.alternar(g.eventId, api: sesion.comprador)
        } label: {
            V4Glifo("heart", .relleno, tam: 26)
                .foregroundStyle(V4Modulos.coral)
                .frame(width: V4Espacio.toqueMinimo, height: V4Espacio.toqueMinimo)
                .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel("Quitar \(g.titulo) de guardados")
        .accessibilityIdentifier("guardados.quitar")
    }
}
