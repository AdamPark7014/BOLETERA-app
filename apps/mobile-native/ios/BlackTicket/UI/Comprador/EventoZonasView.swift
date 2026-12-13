import SwiftUI

/// Zonas del evento con su precio final, cantidad, código de preventa y modo de lugar.
/// El precio que se ve ya trae cargos e IVA (viene del API); el total exacto lo calcula el servidor al pagar.
@MainActor
struct EventoZonasView: View {
    @Environment(\.piel) private var piel
    @Bindable var modelo: EventoModelo
    let evento: EventoCatalogo
    let pedirEspera: (Oferta?) -> Void

    private var hayDisponibles: Bool {
        evento.offers.contains { (o: Oferta) -> Bool in !o.agotada }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Zonas".uppercased())
                .font(Tipografia.titulo(22))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            if evento.offers.isEmpty {
                sinZonas
            } else {
                ForEach(evento.offers, id: \.id) { (oferta: Oferta) in
                    EventoZonaFila(
                        evento: evento,
                        oferta: oferta,
                        seleccionada: oferta.id == modelo.ofertaId,
                        elegir: { modelo.elegirOferta(oferta.id) },
                        avisarme: { pedirEspera(oferta) }
                    )
                }
                if CompraZonas.hayDescuentos(evento) {
                    BannerAviso(
                        texto: "Hay precio con descuento para algunos boletos. Eliges cuántos al pagar.",
                        tipo: .info
                    )
                }
                if hayDisponibles {
                    seleccion
                } else {
                    todoAgotado
                }
            }
        }
    }

    // MARK: Sin zonas / agotado

    private var sinZonas: some View {
        EstadoVacioView(
            icono: "ticket.fill",
            titulo: "Aún no hay boletos a la venta",
            detalle: "Cuando el organizador publique zonas, aparecerán aquí.",
            color: ColorModulo.oro
        )
        .tarjeta(piel)
    }

    private var todoAgotado: some View {
        VStack(alignment: .leading, spacing: 10) {
            Insignia(texto: "Agotado", color: piel.peligro)
            Text("Únete a la lista de espera y te avisamos si se libera un boleto.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tinta)
            BotonSecundario(titulo: "Avisarme si se libera", icono: "bell.badge.fill", color: ColorModulo.ambar) {
                pedirEspera(nil)
            }
        }
        .tarjeta(piel)
    }

    // MARK: Cantidad, código y modo

    @ViewBuilder
    private var seleccion: some View {
        VStack(alignment: .leading, spacing: 12) {
            cantidad
            CampoBT(
                titulo: "Código de preventa (si aplica)",
                texto: $modelo.codigo,
                marcador: "Opcional",
                mayusculas: .characters,
                corregir: false
            )
            modo
        }
    }

    private var cantidad: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Cantidad")
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
                Text("Hasta \(CompraZonas.maximoCantidad(modelo.ofertaElegida)) por compra")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                modelo.cambiarCantidad(-1)
            } label: {
                Image(systemName: "minus.circle.fill")
                    .font(.system(size: 30))
                    .foregroundStyle(Marca.dorado)
                    .frame(width: 44, height: 44)
            }
            .disabled(modelo.cantidad <= 1)
            .accessibilityLabel("Un boleto menos")
            Text("\(modelo.cantidad)")
                .font(Tipografia.cifra(24))
                .foregroundStyle(piel.tinta)
                .frame(minWidth: 32)
                .accessibilityLabel(CompraTextos.boletos(modelo.cantidad))
            Button {
                modelo.cambiarCantidad(1)
            } label: {
                Image(systemName: "plus.circle.fill")
                    .font(.system(size: 30))
                    .foregroundStyle(Marca.dorado)
                    .frame(width: 44, height: 44)
            }
            .disabled(modelo.cantidad >= CompraZonas.maximoCantidad(modelo.ofertaElegida))
            .accessibilityLabel("Un boleto más")
        }
        .tarjeta(piel)
    }

    private var modo: some View {
        VStack(spacing: 8) {
            EventoModoFila(
                titulo: "Mejor lugar disponible",
                detalle: "Elegimos los mejores lugares juntos que haya.",
                activo: modelo.mejorLugar
            ) {
                modelo.mejorLugar = true
            }
            EventoModoFila(
                titulo: "Admisión general (misma zona)",
                detalle: "Entras a la zona que elegiste, sin lugar fijo.",
                activo: !modelo.mejorLugar
            ) {
                modelo.mejorLugar = false
            }
        }
    }
}

// MARK: Una zona

struct EventoZonaFila: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    let oferta: Oferta
    let seleccionada: Bool
    let elegir: () -> Void
    let avisarme: () -> Void

    var body: some View {
        if oferta.agotada {
            VStack(alignment: .leading, spacing: 8) {
                contenido
                BotonTexto(titulo: "Agotado · avisarme si se libera", color: ColorModulo.ambar, accion: avisarme)
            }
            .tarjeta(piel)
            .opacity(0.85)
        } else {
            Button(action: elegir) {
                contenido
                    .tarjeta(piel)
                    .overlay(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .stroke(seleccionada ? Marca.dorado : Color.clear, lineWidth: 2)
                    )
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityAddTraits(seleccionada ? AccessibilityTraits.isSelected : AccessibilityTraits())
        }
    }

    private var contenido: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: seleccionada && !oferta.agotada ? "largecircle.fill.circle" : "circle")
                .font(.system(size: 22))
                .foregroundStyle(Marca.doradoSuave.opacity(oferta.agotada ? 0.4 : 1))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(oferta.name)
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                if let zona = oferta.zone, !zona.isEmpty, zona != oferta.name {
                    Text(zona)
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                }
                if !oferta.buyerTypePrices.isEmpty {
                    Text(TiposComprador.resumenPrecios(oferta.buyerTypePrices))
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                }
                insignias
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            precio
        }
    }

    @ViewBuilder
    private var insignias: some View {
        let edad: String? = CompraZonas.avisoEdad(oferta: oferta, evento: evento)
        let quedan: Int? = oferta.remainingQuantity
        HStack(spacing: 6) {
            if oferta.agotada {
                Insignia(texto: "Agotada", color: piel.peligro, tamano: 11)
            } else if let quedan, quedan > 0, quedan <= 10 {
                Insignia(texto: quedan == 1 ? "Queda 1" : "Quedan \(quedan)", color: ColorModulo.ambar, tamano: 11)
            }
            if let edad {
                Insignia(texto: edad, color: ColorModulo.morado, tamano: 11)
            }
        }
    }

    private var precio: some View {
        VStack(alignment: .trailing, spacing: 2) {
            Text(Formato.moneda(oferta.allInPrice, centavos: false))
                .font(Tipografia.cifra(20))
                .foregroundStyle(Marca.doradoSuave)
            Text("por boleto")
                .font(Tipografia.texto(11))
                .foregroundStyle(piel.tintaSuave)
        }
    }
}

// MARK: Modo de lugar

struct EventoModoFila: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let detalle: String
    let activo: Bool
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: activo ? "largecircle.fill.circle" : "circle")
                    .font(.system(size: 22))
                    .foregroundStyle(Marca.doradoSuave)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    Text(detalle)
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(minHeight: 44)
            .tarjeta(piel, relleno: 12)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityAddTraits(activo ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }
}
