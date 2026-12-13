import SwiftUI

// Pestaña «Órdenes»: `admin/orders` con búsqueda, chips de estado y paginación. Solo lectura:
// tocar una orden abre su detalle (`admin/orders/:id`) en una hoja. No hay botones de reembolso ni
// cancelación porque el API de admin no los expone.

@MainActor
struct AdminOrdenesView: View {
    let modelo: AdminOrdenesModelo

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @State private var ordenAbierta: AdminOrdenFila?

    private var busquedaEnlazada: Binding<String> {
        Binding<String>(
            get: { modelo.busqueda },
            set: { (nuevo: String) in modelo.busqueda = nuevo })
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                chipsEstado
                cuerpo
            }
            .background(piel.fondo.ignoresSafeArea())
            .adminTituloBarra("Órdenes")
            .searchable(
                text: busquedaEnlazada,
                placement: .navigationBarDrawer(displayMode: .always),
                prompt: "Folio, correo o nombre")
            .task(id: modelo.consulta) {
                await modelo.alCambiarConsulta(api: api)
            }
            .sheet(item: $ordenAbierta) { (fila: AdminOrdenFila) in
                AdminOrdenDetalleView(fila: fila)
            }
        }
    }

    // MARK: Chips

    private var chipsEstado: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(AdminFiltroEstado.allCases, id: \.id) { (filtro: AdminFiltroEstado) in
                    AdminChip(titulo: filtro.titulo, activo: filtro == modelo.filtro) {
                        modelo.filtro = filtro
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
    }

    // MARK: Cuerpo

    private var cuerpo: some View {
        ScrollView {
            AdminCargaView(
                pantalla: modelo.lista,
                textoCargando: "Cargando órdenes…",
                detalleSinPermiso: "Tu rol no puede ver las órdenes. Las ventas del día sí las ves en la pestaña Hoy.",
                reintentar: { Task { await modelo.recargar(api: api) } }
            ) { _ in
                contenidoLista
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable { await modelo.recargar(api: api) }
    }

    @ViewBuilder private var contenidoLista: some View {
        avisos
        let filas = modelo.visibles
        if filas.isEmpty {
            vacio
        } else {
            LazyVStack(spacing: 10) {
                ForEach(filas, id: \.id) { (fila: AdminOrdenFila) in
                    AdminOrdenRenglon(fila: fila) {
                        ordenAbierta = fila
                    }
                    .onAppear {
                        if fila.id == filas.last?.id {
                            Task { await modelo.cargarMas(api: api) }
                        }
                    }
                }
            }
            pie
        }
    }

    @ViewBuilder private var avisos: some View {
        if modelo.cargandoConsulta {
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 28)
                .accessibilityLabel("Actualizando")
        }
        if let aviso = modelo.avisoFiltroLocal {
            BannerAviso(texto: aviso, tipo: .info)
        }
        ForEach(modelo.avisos, id: \.self) { (texto: String) in
            BannerAviso(texto: texto, tipo: .info)
        }
    }

    /// Lo que va debajo de la lista: girador, error al paginar o el final.
    @ViewBuilder private var pie: some View {
        if modelo.cargandoMas {
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 44)
                .accessibilityLabel("Cargando más órdenes")
        } else if let error = modelo.errorMas {
            VStack(spacing: 4) {
                BannerAviso(texto: "No se pudieron cargar más órdenes. \(error)", tipo: .aviso)
                BotonTexto(titulo: "Reintentar") {
                    Task { await modelo.cargarMas(api: api) }
                }
            }
        } else if !modelo.hayMas {
            Text("Eso es todo: \(Formato.entero(modelo.cargadas)) órdenes cargadas")
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
    }

    @ViewBuilder private var vacio: some View {
        if !modelo.consulta.esVacia {
            EstadoVacioView(
                icono: "magnifyingglass",
                titulo: "Sin resultados",
                detalle: detalleSinResultados,
                color: ColorModulo.azul,
                accionTitulo: modelo.hayMas ? "Buscar en más órdenes" : nil,
                accion: accionBuscarMas)
        } else {
            EstadoVacioView(
                icono: "doc.text",
                titulo: "Todavía no hay órdenes",
                detalle: "Cuando alguien compre boletos, la orden aparecerá aquí.",
                color: ColorModulo.azul)
        }
    }

    /// «Buscar en más órdenes» solo existe si todavía hay páginas por pedir.
    private var accionBuscarMas: (() -> Void)? {
        if !modelo.hayMas { return nil }
        let pedir: () -> Void = {
            Task { await modelo.cargarMas(api: api) }
        }
        return pedir
    }

    private var detalleSinResultados: String {
        if modelo.consulta.texto.isEmpty {
            return "No hay órdenes con el estado «\(modelo.consulta.filtro.titulo)» entre las cargadas."
        }
        return "Ninguna orden coincide con «\(modelo.consulta.texto)». Revisa el folio, el correo o el nombre."
    }
}

// MARK: Renglón de orden

struct AdminOrdenRenglon: View {
    @Environment(\.piel) private var piel
    let fila: AdminOrdenFila
    let accion: () -> Void

    private var tono: AdminTono { AdminEtiquetas.tonoOrden(fila.estado) }

    private var lineaBoletos: String {
        var texto = AdminFormato.boletos(fila.boletos)
        if fila.reembolsos > 0 {
            texto += fila.reembolsos == 1 ? " · 1 reembolso" : " · \(fila.reembolsos) reembolsos"
        }
        return texto
    }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: 8) {
                primeraLinea
                if let evento = fila.evento {
                    Text(evento)
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                segundaLinea
                if fila.descuadre {
                    descuadre
                }
            }
            .tarjeta(piel, relleno: 14)
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el detalle de la orden")
    }

    private var primeraLinea: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(fila.titulo)
                .font(Tipografia.texto(16, .bold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
            Spacer(minLength: 8)
            Text(AdminFormato.importe(fila.esperado, moneda: fila.moneda))
                .font(Tipografia.cifra(17))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
    }

    private var segundaLinea: some View {
        HStack(alignment: .center, spacing: 8) {
            Insignia(texto: AdminEtiquetas.estadoOrden(fila.estado), color: tono.color(piel))
            Text(lineaBoletos)
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(1)
            Spacer(minLength: 8)
            if let fecha = AdminFormato.fechaHora(fila.creada) {
                Text(fecha)
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
            }
        }
    }

    private var descuadre: some View {
        HStack(spacing: 6) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(piel.aviso)
            Text("El cobro no coincide con lo facturado")
                .font(Tipografia.texto(12, .semibold))
                .foregroundStyle(piel.aviso)
        }
    }
}

// MARK: Detalle de la orden (hoja)

@MainActor
struct AdminOrdenDetalleView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let fila: AdminOrdenFila
    @State private var modelo = AdminOrdenDetalleModelo()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                AdminOrdenCabecera(fila: fila)
                AdminCargaView(
                    pantalla: modelo.pantalla,
                    textoCargando: "Cargando la orden…",
                    detalleSinPermiso: "Tu rol no puede ver el detalle de las órdenes.",
                    reintentar: { Task { await modelo.cargar(api: api, id: fila.id) } }
                ) { (detalle: AdminOrdenDetalle) in
                    AdminOrdenSecciones(detalle: detalle, fila: fila)
                }
                Text("Solo lectura. Los reembolsos y cambios se hacen desde el panel web.")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
            }
            .padding(.horizontal, 16)
            .padding(.top, 16)
            .padding(.bottom, 32)
        }
        .background(piel.fondo.ignoresSafeArea())
        .refreshable { await modelo.cargar(api: api, id: fila.id) }
        .task { await modelo.cargar(api: api, id: fila.id) }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

/// Lo que ya se sabe de la orden desde la lista: se ve de inmediato mientras llega el detalle.
struct AdminOrdenCabecera: View {
    @Environment(\.piel) private var piel
    let fila: AdminOrdenFila

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(fila.titulo)
                    .font(Tipografia.texto(22, .bold))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(AdminFormato.importe(fila.esperado, moneda: fila.moneda))
                    .font(Tipografia.cifra(30))
                    .foregroundStyle(piel.tinta)
                HStack(spacing: 8) {
                    Insignia(
                        texto: AdminEtiquetas.estadoOrden(fila.estado),
                        color: AdminEtiquetas.tonoOrden(fila.estado).color(piel))
                    Text("Folio \(fila.folio)")
                        .font(Tipografia.codigo(13))
                        .foregroundStyle(piel.tintaSuave)
                        .textSelection(.enabled)
                }
            }
            Spacer(minLength: 0)
            AdminBotonCerrar()
        }
    }
}

/// Un bloque con título y renglones dentro de una tarjeta.
struct AdminBloque<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            AdminSeccionTitulo(titulo: titulo)
            VStack(spacing: 6) {
                contenido()
            }
            .tarjeta(piel, relleno: 14)
        }
    }
}

struct AdminOrdenSecciones: View {
    let detalle: AdminOrdenDetalle
    let fila: AdminOrdenFila

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            AdminOrdenResumen(detalle: detalle)
            AdminOrdenComprador(detalle: detalle)
            AdminOrdenImportes(detalle: detalle)
            if detalle.pago != nil {
                AdminOrdenPago(detalle: detalle, descuadre: fila.descuadre, cobrado: fila.cobrado)
            }
            if !detalle.partidas.isEmpty {
                AdminOrdenBoletos(detalle: detalle)
            }
            if !detalle.reembolsos.isEmpty {
                AdminOrdenReembolsos(detalle: detalle)
            }
        }
    }
}

struct AdminOrdenResumen: View {
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "La orden") {
            if let evento = detalle.evento {
                AdminFilaDato(titulo: "Evento", valor: evento)
            }
            AdminFilaDato(titulo: "Canal de venta", valor: AdminEtiquetas.canal(detalle.canal))
            if let creada = AdminFormato.fechaHora(detalle.creada) {
                AdminFilaDato(titulo: "Creada", valor: creada)
            }
            if let completada = AdminFormato.fechaHora(detalle.completada) {
                AdminFilaDato(titulo: "Pagada", valor: completada)
            }
            if let reembolsada = AdminFormato.fechaHora(detalle.reembolsada) {
                AdminFilaDato(titulo: "Reembolsada", valor: reembolsada)
            }
        }
    }
}

struct AdminOrdenComprador: View {
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "Comprador") {
            AdminFilaDato(titulo: "Nombre", valor: detalle.comprador ?? "Sin nombre")
            if let correo = detalle.correo {
                AdminFilaDato(titulo: "Correo", valor: correo)
            }
            if let telefono = detalle.telefono {
                AdminFilaDato(titulo: "Teléfono", valor: telefono)
            }
        }
    }
}

struct AdminOrdenImportes: View {
    let detalle: AdminOrdenDetalle

    private func texto(_ valor: Double) -> String {
        AdminFormato.importe(valor, moneda: detalle.moneda)
    }

    var body: some View {
        AdminBloque(titulo: "Importes") {
            if let subtotal = detalle.subtotal {
                AdminFilaDato(titulo: "Boletos", valor: texto(subtotal))
            }
            if let cargos = detalle.cargos, cargos > 0 {
                AdminFilaDato(titulo: "Cargo por servicio", valor: texto(cargos))
            }
            if let descuento = detalle.descuento, descuento > 0 {
                AdminFilaDato(titulo: "Descuento", valor: "-" + texto(descuento))
            }
            if let impuestos = detalle.impuestos, impuestos > 0 {
                AdminFilaDato(titulo: "Impuestos", valor: texto(impuestos))
            }
            if let total = detalle.total {
                AdminFilaDato(titulo: "Total", valor: texto(total), destacado: true)
            }
        }
    }
}

struct AdminOrdenPago: View {
    @Environment(\.piel) private var piel
    let detalle: AdminOrdenDetalle
    let descuadre: Bool
    let cobrado: Double?

    var body: some View {
        AdminBloque(titulo: "Pago") {
            if let pago = detalle.pago {
                AdminFilaDato(titulo: "Estado del cobro", valor: AdminEtiquetas.estadoPago(pago.estado))
                AdminFilaDato(titulo: "Pasarela", valor: AdminEtiquetas.pasarela(pago.pasarela))
                AdminFilaDato(titulo: "Forma de pago", valor: AdminEtiquetas.metodoPago(pago.metodo ?? detalle.metodoPago))
                if let tarjeta = pago.tarjeta {
                    AdminFilaDato(titulo: "Tarjeta", valor: tarjeta)
                }
                if let monto = pago.monto {
                    AdminFilaDato(titulo: "Cobrado", valor: AdminFormato.importe(monto, moneda: pago.moneda ?? detalle.moneda))
                }
                if let fecha = AdminFormato.fechaHora(pago.procesadoEn) {
                    AdminFilaDato(titulo: "Procesado", valor: fecha)
                }
                if let error = pago.error {
                    Text("Motivo del rechazo: \(error)")
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.peligro)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if descuadre, let cobrado {
                    Text("El banco liquidó \(AdminFormato.importe(cobrado, moneda: detalle.moneda)) y la orden dice otra cantidad. Conviene revisarlo con finanzas.")
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.aviso)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
    }
}

struct AdminOrdenBoletos: View {
    @Environment(\.piel) private var piel
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "Boletos (\(detalle.cantidadBoletos))") {
            ForEach(detalle.partidas, id: \.id) { (partida: AdminPartida) in
                AdminPartidaView(partida: partida, moneda: detalle.moneda)
            }
        }
    }
}

struct AdminPartidaView: View {
    @Environment(\.piel) private var piel
    let partida: AdminPartida
    let moneda: String

    private var titulo: String {
        let tipo = partida.tipoComprador ?? "General"
        return "\(partida.cantidad) × \(tipo)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            AdminFilaDato(
                titulo: titulo,
                valor: partida.subtotal.map { AdminFormato.importe($0, moneda: moneda) } ?? "")
            ForEach(partida.boletos, id: \.id) { (boleto: AdminBoleto) in
                AdminBoletoRenglon(boleto: boleto)
            }
        }
    }
}

struct AdminBoletoRenglon: View {
    @Environment(\.piel) private var piel
    let boleto: AdminBoleto

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(boleto.lugar)
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tinta)
                Text(boleto.codigo)
                    .font(Tipografia.codigo(12))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
                    .textSelection(.enabled)
            }
            Spacer(minLength: 8)
            Insignia(texto: AdminEtiquetas.estadoBoleto(boleto.estado), color: piel.tintaSuave, tamano: 11)
        }
        .padding(.leading, 12)
        .accessibilityElement(children: .combine)
    }
}

struct AdminOrdenReembolsos: View {
    @Environment(\.piel) private var piel
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "Reembolsos") {
            ForEach(detalle.reembolsos, id: \.id) { (reembolso: AdminReembolso) in
                VStack(alignment: .leading, spacing: 2) {
                    AdminFilaDato(
                        titulo: AdminEtiquetas.motivoReembolso(reembolso.motivo),
                        valor: AdminFormato.importe(reembolso.monto, moneda: detalle.moneda))
                    Text(AdminEtiquetas.estadoReembolso(reembolso.estado))
                        .font(Tipografia.texto(13, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    if let notas = reembolso.notas {
                        Text(notas)
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
            }
        }
    }
}
