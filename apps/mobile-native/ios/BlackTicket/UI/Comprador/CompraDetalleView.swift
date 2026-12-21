import SwiftUI
import UIKit

/// El detalle de una compra: cómo va, qué se puede hacer (reintentar el pago), los reembolsos con su plazo, el recibo y la
/// factura. Gemelo de `DetalleDeCompra` (Android). Busca la compra por folio en el modelo para refrescarse al recargar.
@MainActor
struct CompraDetalleView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion

    let modelo: MisComprasModelo
    let folio: String
    var alVerBoletos: () -> Void = {}

    @State private var verFactura = false
    @State private var reembolsoPorCuenta: String?
    @State private var reintentando = false
    @State private var errorDeReintento: String?
    @State private var paginaDePago: PaginaDePago?
    @State private var facturaPedida: String?
    @State private var folioCopiado = false

    struct PaginaDePago: Identifiable {
        let url: URL
        var id: String { url.absoluteString }
    }

    var body: some View {
        Group {
            if let compra = modelo.compra(folio: folio) {
                contenido(compra)
            } else {
                EstadoVacioView(
                    icono: "ph_receipt", titulo: "No encontramos esta compra",
                    detalle: "Puede que ya no esté en tu cuenta. Vuelve a la lista y actualízala."
                )
                .padding(Esp.margen)
            }
        }
        .background(piel.fondo.ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
    }

    private func contenido(_ compra: Compra) -> some View {
        let ahora: Date = modelo.ahora
        let estado: EstadoDeCompra = compra.estadoEn(ahora: ahora)
        return ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                cabecera(compra, estado: estado, ahora: ahora)
                if compra.puedeReintentarElPago(ahora: ahora) { reintentar(compra) }
                if estado == .reembolsoEnCurso && compra.reembolsos.isEmpty { reembolsoEnPreparacion(compra) }
                ForEach(compra.reembolsos) { (r: ReembolsoDeCompra) in
                    TarjetaDeReembolso(compra: compra, reembolso: r) { reembolsoPorCuenta = r.id }
                }
                GrupoBT(titulo: "Recibo", filas: recibo(compra))
                if compra.estado == .pagada { acciones(compra) }
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.mini)
            .padding(.bottom, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .refreshable { await modelo.cargar(sesion.cuenta) }
        .sheet(isPresented: $verFactura) {
            FacturaHoja(compra: compra) { mensaje in
                facturaPedida = mensaje
                verFactura = false
            }
        }
        .sheet(item: cuentaDeReembolso(compra)) { (r: ReembolsoDeCompra) in
            CuentaDeReembolsoHoja(compra: compra, reembolso: r) {
                reembolsoPorCuenta = nil
                Task { await modelo.cargar(sesion.cuenta) }
            }
        }
        .sheet(item: $paginaDePago, onDismiss: { Task { await modelo.cargar(sesion.cuenta) } }) { (pagina: PaginaDePago) in
            VistaSafari(url: pagina.url).ignoresSafeArea()
        }
    }

    private func cuentaDeReembolso(_ compra: Compra) -> Binding<ReembolsoDeCompra?> {
        Binding(
            get: { reembolsoPorCuenta.flatMap { id in compra.reembolsos.first { $0.id == id } } },
            set: { if $0 == nil { reembolsoPorCuenta = nil } }
        )
    }

    // MARK: Partes

    private func cabecera(_ compra: Compra, estado: EstadoDeCompra, ahora: Date) -> some View {
        let color: Color = estado.color(piel)
        let inicio: String = compra.evento?.inicio.map { Formato.fechaHoraDelEvento($0, zonaId: compra.evento?.zonaHorariaId) } ?? ""
        let cuando: String = [inicio, compra.evento?.recinto ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
        let titulo: String = compra.evento?.titulo ?? ""
        return VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo.isEmpty ? "Tu compra" : titulo)
                .font(Tipo.grande).foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            if !cuando.isEmpty {
                Text(cuando).font(Tipo.cuerpo).foregroundStyle(piel.tintaSuave)
            }
            HStack(spacing: Esp.s) {
                IconoBT(estado.icono, tam: 18, relleno: true).foregroundStyle(color)
                Text(estado.titular).font(Tipo.secundarioNegrita).foregroundStyle(piel.tinta)
            }
            .padding(.horizontal, Esp.m).padding(.vertical, Esp.s)
            .background(color.opacity(0.14), in: Capsule())
            .accessibilityElement(children: .combine)
            if estado == .vencida || (estado == .fallida && !compra.sigueApartada(ahora: ahora)) {
                Text("Se acabó el tiempo para pagar y tus lugares se liberaron. Si todavía los quieres, elígelos otra vez en el evento. No te cobramos nada.")
                    .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if compra.evento?.cancelado == true {
                let motivo: String = compra.evento?.motivoDeCancelacion.map { ": \($0)" } ?? ""
                Text("El evento se canceló\(motivo).")
                    .font(Tipo.secundarioSemi).foregroundStyle(piel.peligro)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func reintentar(_ compra: Compra) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            BotonBT(titulo: "Reintentar el pago", icono: "ph_credit_card", cargando: reintentando) {
                Task { await reintentarPago(compra) }
            }
            .disabled(reintentando)
            if let errorDeReintento {
                Text(errorDeReintento).font(Tipo.secundario).foregroundStyle(piel.peligro)
            }
            Text("Tus lugares siguen apartados unos minutos. Si pasa el tiempo, tendrás que elegirlos de nuevo.")
                .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func reembolsoEnPreparacion(_ compra: Compra) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Estamos preparando tu reembolso").font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
            Text("Ya quedó registrado por \(Formato.precio(compra.total)). Cuando salga el dinero te avisamos por correo, con la fecha en que debe llegar a \(ReglasDeCompra.medioDeReembolso(compra.metodo)).")
                .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .tarjeta(piel)
    }

    private func recibo(_ compra: Compra) -> [DatosFila] {
        var filas: [DatosFila] = [
            DatosFila(titulo: "Total", icono: "ph_receipt", valor: Formato.precio(compra.total), chevron: false,
                      colorIcono: ColorModulo.oro, valorDestacado: true),
        ]
        if compra.boletos > 0 {
            filas.append(DatosFila(titulo: "Boletos", icono: "ph_ticket", valor: "\(compra.boletos)", chevron: false,
                                   colorIcono: ColorModulo.azul))
        }
        filas.append(DatosFila(titulo: "Pago", icono: "ph_credit_card",
                               valor: ReglasDeCompra.nombreDelMetodo(compra.metodo) ?? "Tarjeta", chevron: false,
                               colorIcono: ColorModulo.morado))
        let fecha: String = ReglasDeCompra.fechaConAnio(compra.creadaEn)
        if !fecha.isEmpty {
            filas.append(DatosFila(titulo: "Fecha de compra", icono: "ph_calendar_blank", valor: fecha, chevron: false,
                                   colorIcono: ColorModulo.turquesa))
        }
        // Un toque copia el folio: sirve para escribir a soporte o buscarlo en el correo.
        filas.append(DatosFila(
            titulo: "Folio", icono: "ph_tag", subtitulo: compra.folio, valor: folioCopiado ? "Copiado" : "Copiar",
            chevron: false, colorIcono: ColorModulo.coral, accion: { copiarFolio(compra.folio) }
        ))
        return filas
    }

    private func acciones(_ compra: Compra) -> some View {
        GrupoBT(filas: [
            DatosFila(titulo: "Ver mis boletos", icono: "ph_qr_code", colorIcono: ColorModulo.oro, accion: alVerBoletos),
            DatosFila(
                titulo: "Pedir factura", icono: "ph_file_text",
                subtitulo: facturaPedida ?? "Con tu RFC, lista en minutos",
                chevron: facturaPedida == nil, colorIcono: ColorModulo.verde,
                accion: facturaPedida == nil ? { verFactura = true } : nil,
                subtituloCompleto: true
            ),
        ])
    }

    // MARK: Acciones

    private func copiarFolio(_ folio: String) {
        UIPasteboard.general.string = folio
        Haptica.exito()
        folioCopiado = true
        Task {
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            folioCopiado = false
        }
    }

    private func reintentarPago(_ compra: Compra) async {
        guard !reintentando else { return }
        reintentando = true
        errorDeReintento = nil
        defer { reintentando = false }
        do {
            let r = try await sesion.cuenta.reintentarPago(folio: compra.folio)
            if let url = r.urlDePago {
                paginaDePago = PaginaDePago(url: url)
            } else {
                await modelo.cargar(sesion.cuenta)
            }
        } catch {
            if esCancelacion(error) { return }
            errorDeReintento = mensajeDe(error)
        }
    }
}

/// Un reembolso con su estado en palabras: qué falta, quién lo hace y cuándo (nunca solo «pendiente»).
private struct TarjetaDeReembolso: View {
    @Environment(\.piel) private var piel
    let compra: Compra
    let reembolso: ReembolsoDeCompra
    let darCuenta: () -> Void

    var body: some View {
        let fechas = compra.fechasDeReembolso(reembolso)
        let texto = ReglasDeCompra.textoDeReembolso(
            estado: reembolso.estado, medio: ReglasDeCompra.medioDeReembolso(compra.metodo),
            enviadoA: ReglasDeCompra.fechaDePlazo(fechas.enviadoA), visibleEn: ReglasDeCompra.fechaDePlazo(fechas.visibleEn)
        )
        let color: Color = texto.alerta ? piel.peligro : (texto.listo ? piel.exito : ColorModulo.azul)
        let pideCuenta: Bool = compra.reembolsoQuePideCuenta?.id == reembolso.id
        let icono: String = texto.listo ? "ph_check_circle" : (texto.alerta ? "ph_warning_circle" : "ph_arrow_counter_clockwise")
        return VStack(alignment: .leading, spacing: Esp.s) {
            HStack(spacing: Esp.m) {
                ZStack {
                    Circle().fill(color.opacity(0.14))
                    IconoBT(icono, tam: 20, relleno: true).foregroundStyle(color)
                }
                .frame(width: 36, height: 36)
                Text(texto.titular).font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.precio(reembolso.monto)).font(Tipo.cuerpoNegrita).foregroundStyle(piel.tinta).tnum()
            }
            Text(texto.detalle).font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            if reembolso.yaDioSuCuenta {
                let titular: String = reembolso.titular.map { " · \($0)" } ?? ""
                Text("Tu cuenta: \(reembolso.clabe ?? "")\(titular)")
                    .font(Tipo.secundarioSemi).foregroundStyle(piel.tinta).tnum()
                    .fixedSize(horizontal: false, vertical: true)
            } else if pideCuenta {
                BotonBT(titulo: "Dar mi cuenta para el reembolso", estilo: .secundario, icono: "ph_bank", accion: darCuenta)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Esp.m)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                .stroke(texto.alerta ? color.opacity(0.6) : piel.borde, lineWidth: 1)
        )
    }
}

// MARK: Hojas

/// «Pedir factura»: RFC, nombre o razón social y uso (`POST orders/:id/cfdi`).
@MainActor
private struct FacturaHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let compra: Compra
    let alPedirla: (String) -> Void

    @State private var rfc = ""
    @State private var nombre = ""
    @State private var uso = "G03"
    @State private var eligiendoUso = false
    @State private var enviando = false
    @State private var intentado = false
    @State private var fallo: String?

    private var errorRfc: String? {
        guard intentado else { return nil }
        return ReglasDeCompra.rfcValido(rfc) ? nil : "Revisa tu RFC: 12 o 13 caracteres, con homoclave."
    }

    private var errorNombre: String? {
        guard intentado else { return nil }
        return nombre.trimmingCharacters(in: .whitespacesAndNewlines).count >= 3
            ? nil : "Escribe tu nombre o razón social, como en tu constancia."
    }

    private var usoElegido: String {
        ReglasDeCompra.usosDeFactura.first { $0.clave == uso }.map { "\($0.nombre) · \($0.clave)" } ?? uso
    }

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                Text("Pedir factura").font(Tipo.grande).foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text("Escribe los datos fiscales tal como están en tu Constancia de Situación Fiscal. Factura de \(Formato.precio(compra.total)).")
                    .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                CampoBT(
                    titulo: "RFC",
                    texto: Binding(get: { rfc }, set: { rfc = Self.rfcLimpio($0) }),
                    marcador: "XAXX010101000", teclado: .asciiCapable, mayusculas: .characters, corregir: false,
                    error: errorRfc
                )
                CampoBT(
                    titulo: "Nombre o razón social",
                    texto: Binding(get: { nombre }, set: { nombre = String($0.prefix(160)) }),
                    mayusculas: .words, error: errorNombre
                )
                GrupoBT(filas: [
                    DatosFila(titulo: "Uso de la factura", icono: "ph_file_text", valor: usoElegido,
                              colorIcono: ColorModulo.verde, accion: { eligiendoUso = true }),
                ])
                if let fallo { BannerAviso(texto: fallo, tipo: .error) }
                BotonBT(titulo: "Pedir factura", cargando: enviando) { Task { await pedir() } }
                    .disabled(enviando)
                BotonBT(titulo: "Cancelar", estilo: .texto) { cerrar() }.disabled(enviando)
            }
        }
        .interactiveDismissDisabled(enviando)
        .hojaEleccion(
            $eligiendoUso, titulo: "Uso de la factura",
            opciones: ReglasDeCompra.usosDeFactura.map {
                OpcionHoja(clave: $0.clave, titulo: $0.nombre, detalle: $0.clave, elegida: $0.clave == uso)
            }
        ) { (o: OpcionHoja) in uso = o.clave }
    }

    /// Mayúsculas y solo letras, cifras y «&»; tope de 13.
    static func rfcLimpio(_ texto: String) -> String {
        String(texto.uppercased().filter { $0.isLetter || $0.isNumber || $0 == "&" }.prefix(13))
    }

    private func pedir() async {
        guard !enviando else { return }
        intentado = true
        guard ReglasDeCompra.rfcValido(rfc), nombre.trimmingCharacters(in: .whitespacesAndNewlines).count >= 3 else {
            Haptica.aviso()
            return
        }
        enviando = true
        fallo = nil
        defer { enviando = false }
        do {
            let f = try await sesion.cuenta.pedirFactura(
                folio: compra.folio, rfc: rfc, nombre: ReglasDeCuenta.nombreLimpio(nombre), usoCfdi: uso
            )
            Haptica.exito()
            alPedirla(f.pruebas ? "Solicitada (timbrado de prueba)" : "Solicitada: llegará a tu correo")
        } catch {
            if esCancelacion(error) { return }
            fallo = mensajeDe(error)
        }
    }
}

/// «¿A qué cuenta te devolvemos?»: la CLABE y el titular de quien pagó en efectivo (`PATCH orders/:id/refunds/:rid/clabe`).
@MainActor
private struct CuentaDeReembolsoHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let compra: Compra
    let reembolso: ReembolsoDeCompra
    let alGuardar: () -> Void

    @State private var clabe = ""
    @State private var titular = ""
    @State private var enviando = false
    @State private var intentado = false
    @State private var fallo: String?

    private var errorClabe: String? {
        guard !clabe.isEmpty || intentado else { return nil }
        if let aviso = CompradorBoletosLogica.mensajeClabe(clabe) { return aviso }
        return intentado && clabe.isEmpty ? "La CLABE lleva 18 dígitos. Revisa que estén bien." : nil
    }

    private var errorTitular: String? {
        guard intentado else { return nil }
        return titular.trimmingCharacters(in: .whitespacesAndNewlines).count >= 3
            ? nil : "Escribe el nombre del titular de la cuenta."
    }

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                Text("¿A qué cuenta te devolvemos?").font(Tipo.grande).foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text("Pagaste en efectivo, así que no hay tarjeta a la que volver. Te depositamos \(Formato.precio(reembolso.monto)) por transferencia SPEI. La cuenta debe estar a tu nombre.")
                    .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                CampoBT(
                    titulo: "CLABE (18 dígitos)",
                    texto: Binding(get: { clabe }, set: { clabe = String(CompradorBoletosLogica.clabeLimpia($0).prefix(18)) }),
                    marcador: "012345678901234567", teclado: .numberPad, corregir: false, error: errorClabe
                )
                CampoBT(
                    titulo: "Nombre del titular",
                    texto: Binding(get: { titular }, set: { titular = String($0.prefix(120)) }),
                    mayusculas: .words, error: errorTitular
                )
                if let fallo { BannerAviso(texto: fallo, tipo: .error) }
                BotonBT(titulo: "Guardar mi cuenta", cargando: enviando) { Task { await guardar() } }
                    .disabled(enviando)
                BotonBT(titulo: "Cancelar", estilo: .texto) { cerrar() }.disabled(enviando)
            }
        }
        .interactiveDismissDisabled(enviando)
    }

    private func guardar() async {
        guard !enviando else { return }
        intentado = true
        guard CompradorBoletosLogica.clabeValida(clabe),
              titular.trimmingCharacters(in: .whitespacesAndNewlines).count >= 3 else {
            Haptica.aviso()
            return
        }
        enviando = true
        fallo = nil
        defer { enviando = false }
        do {
            try await sesion.cuenta.guardarCuentaDeReembolso(
                folio: compra.folio, reembolsoId: reembolso.id, clabe: clabe, titular: ReglasDeCuenta.nombreLimpio(titular)
            )
            Haptica.exito()
            alGuardar()
        } catch {
            if esCancelacion(error) { return }
            fallo = mensajeDe(error)
        }
    }
}
