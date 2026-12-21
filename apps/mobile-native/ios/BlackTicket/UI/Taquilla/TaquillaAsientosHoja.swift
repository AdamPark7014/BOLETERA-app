import SwiftUI

/// T7 · «Elegir asientos»: el plano del recinto para venderle al cliente el lugar exacto.
///
/// El plano, la tarjeta de la zona y la leyenda son los del comprador (`MapaSeccion`, `UI/Comprador/Mapa`): aquí solo se les da el
/// estado de la taquilla (`TaquillaAsientosModelo`) y se pone el título, el resumen de lo elegido y el botón de usar los asientos.
/// El precio y el total no se calculan aquí: al volver a la venta el servidor cotiza los boletos de esos asientos.
///
/// Identificadores: `taquilla.asientos.titulo`, `.cancelar`, `.usar`, `.quitar`, `.reintentar`.
@MainActor
struct TaquillaAsientosHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let modelo: TaquillaAsientosModelo
    /// «Usar N asientos»: los asientos y la zona a la que pertenecen.
    let usar: ([AsientoElegido], String?) -> Void

    /// «Ver el lugar en 3D»: el mismo visor del comprador, con el plano de este evento.
    @State private var ver3D = false

    private var letraGrande: Bool { return Adaptable.esLetraGrande(tamanoLetra) }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    TaquillaTituloHoja(
                        titulo: "Elegir asientos",
                        identificadorCancelar: "taquilla.asientos.cancelar",
                        identificadorTitulo: "taquilla.asientos.titulo"
                    ) {
                        cerrar()
                    }
                    Text("Toca una zona y luego los asientos. El precio lo confirma el servidor al volver a la venta.")
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(piel.bt.text2)
                        .fixedSize(horizontal: false, vertical: true)
                    if modelo.hayPlano, modelo.planoJson != nil {
                        botonVer3D
                    }
                    plano(altoContenedor: Double(geo.size.height))
                    if !modelo.asientosElegidos.isEmpty {
                        elegidos
                    }
                    TaquillaMarcaDeFin()
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            barra
        }
        .presentationDetents([.large])
        .taquillaHojaAlta()
        .presentationDragIndicator(.visible)
        .fullScreenCover(isPresented: $ver3D) {
            EventoMapa3DHoja(
                eventId: modelo.eventId, titulo: "Elegir asientos", zonaResaltada: modelo.ofertaId,
                seatMapJson: modelo.planoJson
            )
            .taquillaHoja(piel)
        }
        // Con el plano ya dibujado, se acerca a los asientos de la zona de la venta (la cámara necesita el lienzo medido).
        .task(id: modelo.hayPlano) {
            guard modelo.hayPlano else { return }
            try? await Task.sleep(nanoseconds: 700_000_000)
            modelo.acercarALaZona()
        }
    }

    /// Para ubicarse antes de elegir: el recinto en 3D (se recorre con el dedo; no vende nada).
    private var botonVer3D: some View {
        TaquillaEntregarBoton(titulo: "Ver el lugar en 3D", icono: "ph_eye", tipo: .tonal, alto: 56) {
            ver3D = true
        }
        .accessibilityIdentifier("taquilla.asientos.ver-3d")
    }

    /// El alto del plano dentro del desplazamiento: el mismo reparto que usa la ficha del comprador en una columna.
    private func altoDelPlano(_ altoContenedor: Double) -> CGFloat {
        if letraGrande {
            return CGFloat(DisposicionMapa.altoPlanoLetraGrande(altoContenedor: altoContenedor))
        }
        return CGFloat(DisposicionMapa.altoPlanoColumna(altoContenedor: altoContenedor))
    }

    @ViewBuilder
    private func plano(altoContenedor: Double) -> some View {
        if let fallo = modelo.fallo {
            VStack(alignment: .leading, spacing: 12) {
                BannerAviso(texto: fallo, tipo: .aviso, tamano: 17)
                TaquillaEntregarBoton(titulo: "Reintentar", icono: "arrow.clockwise", tipo: .tonal, alto: 56) {
                    modelo.reintentar()
                }
                .accessibilityIdentifier("taquilla.asientos.reintentar")
            }
        } else if modelo.sinPlano {
            BannerAviso(texto: TaquillaAsientos.sinPlano, tipo: .aviso, tamano: 17)
                .accessibilityIdentifier("taquilla.asientos.sin-plano")
        } else {
            MapaSeccion(
                ui: modelo.mapaUi,
                zonas: modelo.zonasMapa,
                pintura: modelo.pintura,
                ofertaElegidaId: modelo.ofertaId,
                asientosElegidos: modelo.asientosElegidos,
                enfoque: modelo.enfoque,
                maxAsientos: modelo.maximoAsientos,
                panel: modelo.mapaPanel,
                disposicion: .columnaBase,
                alto: altoDelPlano(altoContenedor),
                alElegirZona: { (zona: ZonaMapa) in modelo.elegirDelMapa(zona) },
                alElegirAsientos: { (lista: [AsientoElegido], zona: ZonaMapa) in modelo.elegirAsientos(lista, zona: zona) },
                alNecesitarAsientos: { modelo.cargarAsientos() },
                alReintentarAsientos: { modelo.cargarAsientos(forzar: true) },
                alAbrirHoja: {},
                alTocarAgotada: { (zona: ZonaMapa) in modelo.soltarPorAgotada(zona) },
                alAvisarme: nil
            )
            .accessibilityIdentifier("taquilla.asientos.plano")
        }
    }

    /// Lo elegido hasta ahora, completo y en poco espacio («Fila A: 1–3, 5 · Fila B: 7»).
    private var elegidos: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(TaquillaAsientos.titulo(cantidad: modelo.asientosElegidos.count))
                .v4Rol(BtLetra.headline)
                .foregroundStyle(piel.bt.text1)
            Text(TaquillaAsientos.resumen(modelo.asientosElegidos))
                .v4Rol(BtLetra.body)
                .foregroundStyle(piel.bt.text2)
                .fixedSize(horizontal: false, vertical: true)
            if let zona = modelo.oferta {
                Text(zona.nombre)
                    .v4Rol(BtLetra.body)
                    .foregroundStyle(piel.bt.text2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .taqTarjeta(piel)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taquilla.asientos.elegidos")
    }

    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            let n: Int = modelo.asientosElegidos.count
            TaqBotonPrincipal(
                titulo: n == 0 ? "Elige un asiento" : "Usar " + TaquillaAsientos.titulo(cantidad: n).lowercased(),
                icono: "checkmark",
                alto: 64,
                tamano: 19
            ) {
                usar(modelo.asientosElegidos, modelo.ofertaId)
                cerrar()
            }
            .disabled(n == 0)
            .accessibilityIdentifier("taquilla.asientos.usar")
            if n > 0 {
                BotonTexto(titulo: "Quitar todos", color: piel.peligro, tamano: 17) {
                    modelo.quitarTodos()
                }
                .accessibilityIdentifier("taquilla.asientos.quitar")
            }
        }
    }
}
