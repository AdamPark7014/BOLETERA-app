import SwiftUI
import UIKit

/// El recibo de una compra (lámina 150): cómo va, qué se puede hacer (reintentar el pago), los reembolsos con su plazo, el
/// folio, el desglose y la factura. Gemelo de `DetalleDeCompra` (Android). Busca la compra por folio en el modelo para
/// refrescarse al recargar.
@MainActor
struct CompraDetalleView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamano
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
                noEncontrada
            }
        }
        .paginaDeCuentaV4("eventos")
    }

    private var noEncontrada: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4CuentaEncabezado(titulo: "Tu compra") { cerrar() }
                V4CuentaVacio(
                    clave: "compras", glifo: "receipt", color: V4Modulos.violeta,
                    titulo: "No encontramos esta compra",
                    detalle: "Puede que ya no esté en tu cuenta. Vuelve a la lista y actualízala."
                )
                .padding(.top, V4Espacio.s10)
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
    }

    private func contenido(_ compra: Compra) -> some View {
        let ahora: Date = modelo.ahora
        let estado: EstadoDeCompra = compra.estadoEn(ahora: ahora)
        let recibo: ReciboDeCompra = CuentaMaqueta.recibo(compra, extra: modelo.extras[compra.folio], ahora: ahora)
        return ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                cabecera(compra, estado: estado, ahora: ahora)
                if compra.puedeReintentarElPago(ahora: ahora) { reintentar(compra) }
                if estado == .reembolsoEnCurso && compra.reembolsos.isEmpty { reembolsoEnPreparacion(compra) }
                ForEach(compra.reembolsos) { (r: ReembolsoDeCompra) in
                    TarjetaDeReembolso(compra: compra, reembolso: r) { reembolsoPorCuenta = r.id }
                }
                tarjetaDeFolio(compra.folio)
                tarjetaDeRecibo(recibo)
                if compra.estado == .pagada { acciones }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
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
        let c: V4Colores = piel.v4
        let titulo: String = compra.evento?.titulo ?? ""
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4CuentaEncabezado(
                titulo: titulo.isEmpty ? "Tu compra" : titulo,
                subtitulo: CuentaMaqueta.subtituloDeDetalle(compra, ahora: ahora)
            ) { cerrar() }
            // Pagada no necesita etiqueta: el recibo ya dice «Total pagado».
            if estado != .pagada {
                V4CuentaInsignia(insignia: CuentaMaqueta.insignia(compra, ahora: ahora))
            }
            if let devuelta = CuentaMaqueta.fraseDeDevolucion(compra, ahora: ahora) {
                Text(devuelta)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if estado == .vencida || (estado == .fallida && !compra.sigueApartada(ahora: ahora)) {
                Text(Compra.avisoDeTiempoAgotado(estado: estado))
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if compra.evento?.cancelado == true {
                let motivo: String = compra.evento?.motivoDeCancelacion.map { ": \($0)" } ?? ""
                Text("El evento se canceló\(motivo).")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.bad)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func reintentar(_ compra: Compra) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            V4Boton(titulo: "Reintentar el pago", glifo: "credit-card", cargando: reintentando) {
                Task { await reintentarPago(compra) }
            }
            if let errorDeReintento {
                V4CuentaAviso(texto: errorDeReintento)
            }
            Text("Tus lugares siguen apartados unos minutos. Si pasa el tiempo, tendrás que elegirlos de nuevo.")
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.tx3)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func reembolsoEnPreparacion(_ compra: Compra) -> some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                Text("Estamos preparando tu reembolso")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                Text("Ya quedó registrado por \(Formato.precio(compra.total)). Cuando salga el dinero te avisamos por correo, con la fecha en que debe llegar a \(ReglasDeCompra.medioDeReembolso(compra.metodo)).")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func tarjetaDeFolio(_ folio: String) -> some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta {
            HStack(spacing: V4Espacio.s3) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Folio")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                    Text(folio)
                        .font(V4CuentaLetra.folio)
                        .foregroundStyle(c.tx)
                        .lineLimit(2)
                        .minimumScaleFactor(0.6)
                        .textSelection(.enabled)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                V4BotonRedondo(
                    glifo: folioCopiado ? "check" : "copy",
                    etiqueta: folioCopiado ? "Folio copiado" : "Copiar folio"
                ) {
                    copiarFolio(folio)
                }
            }
        }
    }

    private func tarjetaDeRecibo(_ recibo: ReciboDeCompra) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s2) {
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    ForEach(recibo.lineas) { (l: LineaDeRecibo) in
                        RenglonDeRecibo(titulo: l.titulo, detalle: l.detalle, importe: l.monto.map { Formato.precio($0) })
                        Rectangle().fill(c.line).frame(height: 1)
                    }
                    RenglonDeRecibo(titulo: recibo.etiquetaDelTotal, importe: Formato.precio(recibo.total), destacado: true)
                }
                .padding(.horizontal, V4Espacio.s4)
                .padding(.vertical, 6)
            }
            if let nota = recibo.nota {
                Text(nota)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    @ViewBuilder
    private var acciones: some View {
        V4Boton(titulo: "Ver mis boletos", glifo: "ticket", accion: alVerBoletos)
        if let facturaPedida {
            V4CuentaAviso(texto: facturaPedida, error: false)
        } else {
            V4Boton(titulo: "Pedir factura", glifo: "file-text", estilo: .tonal) { verFactura = true }
            Text("Con tu RFC, lista en minutos.")
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.tx3)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .fixedSize(horizontal: false, vertical: true)
        }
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

/// Un renglón del recibo: concepto a la izquierda e importe a la derecha; con letra grande, uno debajo del otro.
private struct RenglonDeRecibo: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let titulo: String
    var detalle: String? = nil
    var importe: String? = nil
    var destacado: Bool = false

    var body: some View {
        Group {
            if Adaptable.esLetraGrande(tamano) {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    concepto
                    valor
                }
            } else {
                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                    concepto
                    valor
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 10)
        .accessibilityElement(children: .combine)
    }

    private var concepto: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 2) {
            Text(titulo)
                .font(destacado ? V4CuentaLetra.total : V4CuentaLetra.renglon)
                .foregroundStyle(destacado ? c.tx : c.tx2)
                .fixedSize(horizontal: false, vertical: true)
            if let detalle {
                Text(detalle)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var valor: some View {
        if let importe {
            Text(importe)
                .font(destacado ? V4CuentaLetra.total : V4CuentaLetra.renglon.monospacedDigit())
                .foregroundStyle(destacado ? piel.v4.tx : piel.v4.tx2)
                .fixedSize()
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
        let c: V4Colores = piel.v4
        let fechas = compra.fechasDeReembolso(reembolso)
        let texto = ReglasDeCompra.textoDeReembolso(
            estado: reembolso.estado, medio: ReglasDeCompra.medioDeReembolso(compra.metodo),
            enviadoA: ReglasDeCompra.fechaDePlazo(fechas.enviadoA), visibleEn: ReglasDeCompra.fechaDePlazo(fechas.visibleEn)
        )
        let color: Color = texto.alerta ? c.bad : (texto.listo ? c.ok : c.info)
        let fondo: Color = texto.alerta ? c.badBg : (texto.listo ? c.okBg : c.infoBg)
        let pideCuenta: Bool = compra.reembolsoQuePideCuenta?.id == reembolso.id
        let glifo: String = texto.listo ? "check-circle" : (texto.alerta ? "warning-circle" : "arrow-counter-clockwise")
        return V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    ZStack {
                        RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous).fill(fondo)
                        V4Glifo(glifo, texto.listo ? .relleno : .regular, tam: 22).foregroundStyle(color)
                    }
                    .frame(width: 40, height: 40)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(texto.titular)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(Formato.precio(reembolso.monto))
                            .font(V4CuentaLetra.importe)
                            .foregroundStyle(c.tx)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                Text(texto.detalle)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                if reembolso.yaDioSuCuenta {
                    let titular: String = reembolso.titular.map { " · \($0)" } ?? ""
                    Text("Tu cuenta: \(reembolso.clabe ?? "")\(titular)")
                        .font(V4Rol.etiqueta.font.monospacedDigit())
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                } else if pideCuenta {
                    V4Boton(titulo: "Dar mi cuenta", glifo: "bank", estilo: .tonal, alto: V4Espacio.toque, accion: darCuenta)
                }
            }
        }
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
        let c: V4Colores = piel.v4
        V4CuentaHoja {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                Text("Pedir factura")
                    .font(V4CuentaLetra.tituloDeHoja)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
                Text("Escribe los datos fiscales tal como están en tu Constancia de Situación Fiscal. Factura de \(Formato.precio(compra.total)).")
                    .font(V4CuentaLetra.renglon)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
                V4CuentaCampo(
                    titulo: "RFC",
                    texto: Binding(get: { rfc }, set: { rfc = Self.rfcLimpio($0) }),
                    marcador: "XAXX010101000", teclado: .asciiCapable, mayusculas: .characters, corregir: false,
                    error: errorRfc
                )
                V4CuentaCampo(
                    titulo: "Nombre o razón social",
                    texto: Binding(get: { nombre }, set: { nombre = String($0.prefix(160)) }),
                    mayusculas: .words, error: errorNombre
                )
                selectorDeUso
                if let fallo { V4CuentaAviso(texto: fallo) }
                V4Boton(titulo: "Pedir factura", cargando: enviando) { Task { await pedir() } }
                V4Boton(titulo: "Cancelar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }
                    .disabled(enviando)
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

    private var selectorDeUso: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
        return VStack(alignment: .leading, spacing: 6) {
            Text("Uso de la factura")
                .font(V4CuentaLetra.etiquetaDeCampo)
                .foregroundStyle(c.tx2)
                .accessibilityHidden(true)
            Button {
                eligiendoUso = true
            } label: {
                HStack(spacing: V4Espacio.s2) {
                    Text(usoElegido)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx)
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    V4Glifo("caret-down", .negrita, tam: 16).foregroundStyle(c.tx3)
                }
                .padding(.horizontal, V4Espacio.s4)
                .padding(.vertical, V4Espacio.s2)
                .frame(minHeight: 52)
                .background(c.card, in: forma)
                .overlay(forma.strokeBorder(c.line2, lineWidth: 1))
                .contentShape(forma)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Uso de la factura: \(usoElegido)")
        }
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
/// También la abre el aviso de arriba de «Mis compras».
@MainActor
struct CuentaDeReembolsoHoja: View {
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
        let c: V4Colores = piel.v4
        V4CuentaHoja {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                Text("¿A qué cuenta te devolvemos?")
                    .font(V4CuentaLetra.tituloDeHoja)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text("Pagaste en efectivo, así que no hay tarjeta a la que volver. Te depositamos \(Formato.precio(reembolso.monto)) por transferencia SPEI. La cuenta debe estar a tu nombre.")
                    .font(V4CuentaLetra.renglon)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
                V4CuentaCampo(
                    titulo: "CLABE (18 dígitos)",
                    texto: Binding(get: { clabe }, set: { clabe = String(CompradorBoletosLogica.clabeLimpia($0).prefix(18)) }),
                    marcador: "012345678901234567", teclado: .numberPad, corregir: false, error: errorClabe
                )
                V4CuentaCampo(
                    titulo: "Nombre del titular",
                    texto: Binding(get: { titular }, set: { titular = String($0.prefix(120)) }),
                    mayusculas: .words, error: errorTitular
                )
                if let fallo { V4CuentaAviso(texto: fallo) }
                V4Boton(titulo: "Guardar mi cuenta", cargando: enviando) { Task { await guardar() } }
                V4Boton(titulo: "Cancelar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }
                    .disabled(enviando)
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
