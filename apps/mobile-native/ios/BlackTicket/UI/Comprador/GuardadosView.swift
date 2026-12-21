import SwiftUI

// «Guardados»: los eventos con el corazón encendido. Gemelo de `ui/comprador/GuardadosScreen.kt` (Android).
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

@MainActor
struct GuardadosView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    /// Lleva a Buscar y cierra «Guardados» (lo decide quien la empujó).
    var alExplorar: () -> Void = {}

    @State private var abierto: String?

    private var modelo: GuardadosModelo { GuardadosModelo.compartido }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                EncabezadoPantalla(titulo: "Guardados", subtitulo: subtitulo)
                contenido
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.mini)
            .padding(.bottom, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .refreshable { await sincronizar() }
        .background(piel.fondo.ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
        .task { await sincronizar() }
        .navigationDestination(item: $abierto) { (slug: String) in
            EventoDetalleView(slug: slug)
        }
    }

    private func sincronizar() async {
        await modelo.sincronizar(api: sesion.comprador, usuarioId: sesion.usuario?.id)
    }

    private var subtitulo: String? {
        let n: Int = modelo.lista.items.count
        guard modelo.lista.cargado, n > 0 else { return nil }
        return n == 1 ? "1 evento" : "\(n) eventos"
    }

    @ViewBuilder
    private var contenido: some View {
        let lista: EstadoDeGuardados = modelo.lista
        if !sesion.comprador.api.tieneSesion {
            EstadoVacioView(
                icono: "ph_heart",
                titulo: "Entra para ver tus guardados",
                detalle: "Los eventos que guardas con el corazón viajan con tu cuenta. Los que ya guardaste en este teléfono se unirán al entrar.",
                color: BtAccion.marca
            )
        } else if !lista.cargado && lista.error == nil {
            EsqueletoLista(filas: 3, alto: 104)
                .accessibilityLabel("Cargando tus guardados")
        } else if lista.items.isEmpty, let error = lista.error {
            EstadoErrorView(mensaje: error, sinSenal: lista.sinSenal) {
                Task { await sincronizar() }
            }
        } else if lista.items.isEmpty {
            EstadoVacioView(
                icono: "ph_heart",
                titulo: "Aún no guardas eventos",
                detalle: "Toca el corazón de un evento y lo tendrás aquí, listo para cuando abra la venta.",
                color: BtAccion.marca,
                accionTitulo: "Ver eventos",
                accion: alExplorar
            )
        } else {
            VStack(spacing: Esp.s) {
                ForEach(lista.items) { (g: Guardado) in fila(g) }
            }
        }
    }

    private func fila(_ g: Guardado) -> some View {
        let cuando: String = CompradorLogica.diaYHora(g.inicio, zona: Formato.zonaDelEvento(g.zonaHorariaId))
        let lugar: String = [g.recinto, g.ciudad].compactMap { (t: String?) -> String? in
            guard let t, !t.isEmpty else { return nil }
            return t
        }.joined(separator: " · ")
        let etiqueta: String? = ReglasDeGuardados.etiquetaDeEstado(g, ahora: Date())
        return HStack(alignment: .top, spacing: Esp.s + Esp.mini) {
            Button { abierto = g.slug } label: {
                HStack(alignment: .top, spacing: Esp.s + Esp.mini) {
                    CarteleraCartel(
                        url: Configuracion.urlImagen(g.imagen), categoria: nil, id: g.eventId, conGlifo: false, titulo: g.titulo
                    )
                    .frame(width: 72, height: 96)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    VStack(alignment: .leading, spacing: 4) {
                        if let etiqueta {
                            Text(etiqueta)
                                .font(Tipo.etiquetaNegrita)
                                .foregroundStyle(g.cancelado ? piel.peligro : piel.aviso)
                        }
                        Text(g.titulo)
                            .font(Tipo.cuerpoSemi)
                            .foregroundStyle(piel.tinta)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                        if !cuando.isEmpty {
                            Text(cuando)
                                .font(Tipo.secundario.monospacedDigit())
                                .foregroundStyle(piel.tintaSuave)
                                .multilineTextAlignment(.leading)
                        }
                        if !lugar.isEmpty {
                            Text(lugar)
                                .font(Tipo.secundario)
                                .foregroundStyle(piel.tintaSuave)
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre el evento")
            CorazonGuardar(eventId: g.eventId, titulo: g.titulo)
        }
        .tarjeta(piel, relleno: 12)
    }
}
