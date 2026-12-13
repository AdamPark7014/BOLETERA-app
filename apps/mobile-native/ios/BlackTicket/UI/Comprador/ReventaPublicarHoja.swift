import SwiftUI

/// Hoja para poner un boleto propio en la reventa oficial (`POST resale/listings`).
///
/// El precio y el tope los valida el servidor: la app solo revisa que sea un número mayor a cero y
/// enseña el mensaje del servidor tal cual si lo rechaza.
@MainActor
struct ReventaPublicarHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let boleto: BoletoResumen
    /// Se llama una sola vez, cuando el servidor publicó el anuncio.
    var alPublicar: () -> Void = {}

    private enum EstadoClabe {
        case cargando
        case guardada
        case faltante
        case desconocido
    }

    @State private var precio = ""
    @State private var cargando = false
    @State private var fallo: String?
    @State private var intentado = false
    @State private var publicado = false
    @State private var clabe: EstadoClabe = .cargando

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                encabezado
                if publicado {
                    exito
                } else {
                    formulario
                }
            }
            .padding(20)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(piel.fondo)
        .interactiveDismissDisabled(cargando)
        .task { await cargarClabe() }
        .onChange(of: precio) { _, nuevo in
            let limpio = CompradorBoletosLogica.precioLimpio(nuevo)
            if limpio != nuevo { precio = limpio }
        }
    }

    // MARK: Partes

    private var encabezado: some View {
        HStack(spacing: 12) {
            IconoCuadro(sistema: "tag.fill", color: ColorModulo.verde, lado: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text("Poner en reventa")
                    .font(Tipografia.texto(20, .bold))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(boleto.evento)
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
                Text(boleto.ubicacion)
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private var formulario: some View {
        BannerAviso(
            texto: "Tú pones el precio y el servidor revisa que esté dentro del tope de este evento. "
                + "Al ponerlo en venta, el boleto sale de tu lista; si lo quitas de la venta, regresa. "
                + "Quien lo compre recibe un QR nuevo.",
            tipo: .info
        )
        if clabe == .faltante {
            BannerAviso(
                texto: "Todavía no guardas tu CLABE. La necesitas para recibir el pago cuando se venda: "
                    + "agrégala en Reventa, pestaña Vender.",
                tipo: .aviso
            )
        }
        CampoBT(
            titulo: "Precio del boleto (MXN)",
            texto: $precio,
            marcador: "850.00",
            teclado: .decimalPad,
            mayusculas: .never,
            corregir: false,
            error: errorPrecio
        )
        if let fallo {
            BannerAviso(texto: fallo, tipo: .error)
        }
        BotonPrincipal(titulo: "Poner en venta", icono: "tag.fill", cargando: cargando) {
            tocarPublicar()
        }
        .disabled(cargando)
        BotonTexto(titulo: "Cancelar", color: piel.tintaSuave) { cerrar() }
            .frame(maxWidth: .infinity)
            .disabled(cargando)
    }

    @ViewBuilder
    private var exito: some View {
        VStack(spacing: 12) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 44, weight: .semibold))
                .foregroundStyle(piel.exito)
            Text("Tu boleto está a la venta")
                .font(Tipografia.texto(20, .bold))
                .foregroundStyle(piel.tinta)
            Text("Publicamos tu anuncio. Ya aparece en Mis ventas, donde puedes quitarlo cuando quieras. "
                + "Cuando alguien lo compre, el depósito llega a tu CLABE.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
        BotonPrincipal(titulo: "Listo") { cerrar() }
    }

    // MARK: Validación y envío

    private var errorPrecio: String? {
        guard intentado else { return nil }
        if CompradorBoletosLogica.precio(precio) == nil { return "Escribe un precio mayor a cero." }
        return nil
    }

    private func tocarPublicar() {
        guard !cargando else { return }
        intentado = true
        guard CompradorBoletosLogica.precio(precio) != nil else {
            Haptica.aviso()
            return
        }
        Task { await publicar() }
    }

    private func publicar() async {
        guard !cargando, let monto = CompradorBoletosLogica.precio(precio) else { return }
        cargando = true
        fallo = nil
        defer { cargando = false }
        do {
            try await sesion.comprador.publicarEnReventa(ticketId: boleto.id, precio: monto)
            Haptica.exito()
            publicado = true
            alPublicar()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            fallo = mensajeDe(error)
        }
    }

    /// Solo para avisar si falta la CLABE; si no se puede saber, no se dice nada.
    private func cargarClabe() async {
        do {
            let datos: ClabeVendedor = try await sesion.comprador.clabeReventa()
            clabe = (datos.clabe ?? "").isEmpty ? .faltante : .guardada
        } catch {
            if !esCancelacion(error) { clabe = .desconocido }
        }
    }
}
