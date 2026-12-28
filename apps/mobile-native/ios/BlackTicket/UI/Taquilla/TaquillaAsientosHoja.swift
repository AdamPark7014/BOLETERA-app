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
    @Environment(\.verticalSizeClass) private var claseVertical

    let modelo: TaquillaAsientosModelo
    /// El evento de la venta: su nombre y «día · lugar» van en la cabecera del 3D (como en «Elegir lugares» del comprador).
    var tituloDelEvento: String? = nil
    var detalleDelEvento: String? = nil
    /// «Usar N asientos»: los asientos y la zona a la que pertenecen.
    let usar: ([AsientoElegido], String?) -> Void

    /// «Ver el lugar en 3D»: el mismo visor del comprador, con el plano de este evento.
    @State private var ver3D = false

    private var letraGrande: Bool { return Adaptable.esLetraGrande(tamanoLetra) }

    /// Teléfono acostado (poco alto): el plano va a la derecha a casi todo el alto y el título, el 3D y «Usar» en una columna a la
    /// izquierda. En una sola columna el plano quedaba como una franja de 60 pt entre el título y la barra.
    private var apaisado: Bool { return claseVertical == .compact }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            if apaisado {
                HStack(alignment: .top, spacing: 0) {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 12) {
                            cabecera
                            if !modelo.asientosElegidos.isEmpty {
                                elegidos
                            }
                            accionesDeUsar
                        }
                        .padding(16)
                    }
                    .frame(width: min(330, geo.size.width * 0.40))
                    ScrollView {
                        plano(altoContenedor: Double(geo.size.height))
                            .padding(.vertical, 16)
                            .padding(.trailing, 16)
                    }
                    .frame(maxWidth: .infinity)
                }
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        cabecera
                        plano(altoContenedor: Double(geo.size.height))
                        if !modelo.asientosElegidos.isEmpty {
                            elegidos
                        }
                        if letraGrande, hay3D { botonVer3D }
                        TaquillaMarcaDeFin()
                    }
                    .padding(16)
                }
                .scrollDismissesKeyboard(.interactively)
            }
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !apaisado { barra }
        }
        .presentationDetents([.large])
        .taquillaHojaAlta()
        .presentationDragIndicator(.visible)
        .fullScreenCover(isPresented: $ver3D) {
            EventoMapa3DHoja(
                eventId: modelo.eventId, titulo: "Elegir asientos", zonaResaltada: modelo.ofertaId,
                seatMapJson: modelo.planoJson, subtitulo: subtituloDel3D, tituloEnPantalla: tituloDelEvento
            )
            .taquillaHoja(piel)
        }
        // El plano abre COMPLETO (todas las filas a la vista). Antes se acercaba solo a la zona de la venta y dejaba las filas de arriba
        // (A y B de VIP) debajo de «Escenario». La zona de la venta sale ya en su tarjeta, con «Elegir asientos» para acercarse a ella.
    }

    /// El título con «Cancelar», la indicación y «Ver el lugar en 3D».
    @ViewBuilder
    private var cabecera: some View {
        TaquillaTituloHoja(
            titulo: "Elegir asientos",
            identificadorCancelar: "taquilla.asientos.cancelar",
            identificadorTitulo: "taquilla.asientos.titulo"
        ) {
            cerrar()
        }
        // De pie con letra grande, la indicación (el plano ya trae la suya) y el 3D dejaban la tarjeta de la zona, el único camino a los
        // asientos, bajo la barra de «Usar»: ahí la indicación no se repite y el 3D va debajo del plano.
        if !letraGrande || apaisado {
            Text("Toca una zona y luego los asientos.")
                .v4Rol(BtLetra.body)
                .foregroundStyle(piel.bt.text2)
                .fixedSize(horizontal: false, vertical: true)
            if hay3D { botonVer3D }
        }
    }

    private var hay3D: Bool { return modelo.hayPlano && modelo.planoJson != nil }

    /// «Usar N asientos» y «Quitar todos» (en la columna de la izquierda con el teléfono acostado; en la barra de abajo de pie).
    @ViewBuilder
    private var accionesDeUsar: some View {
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

    /// «Evento · día y lugar» para la cabecera del 3D; sin evento, «Mapa en 3D».
    private var subtituloDel3D: String? {
        let partes: [String] = [tituloDelEvento, detalleDelEvento].compactMap { (texto: String?) -> String? in
            let limpio: String = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return limpio.isEmpty ? nil : limpio
        }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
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
        // Acostado no hay cabecera encima (va en la columna de la izquierda).
        if apaisado { return CGFloat(DisposicionMapa.altoPlanoColumna(altoContenedor: altoContenedor)) }
        return CGFloat(DisposicionMapa.altoPlanoTaquilla(altoContenedor: altoContenedor))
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
                disposicion: .taquilla,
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
            accionesDeUsar
        }
    }
}
