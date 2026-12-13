import SwiftUI

// Pestaña «Eventos»: la lista de `admin/events` con las cifras de venta de `metrics/events/sales-pace`
// pegadas por evento. Solo lectura: tocar un evento abre su ficha en una hoja.

@MainActor
struct AdminEventosView: View {
    let modelo: AdminEventosModelo

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @State private var fichaAbierta: AdminEventoFicha?

    private var busquedaEnlazada: Binding<String> {
        Binding<String>(
            get: { modelo.busqueda },
            set: { (nuevo: String) in modelo.busqueda = nuevo })
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                selector
                cuerpo
            }
            .background(piel.fondo.ignoresSafeArea())
            .adminTituloBarra("Eventos")
            .searchable(
                text: busquedaEnlazada,
                placement: .navigationBarDrawer(displayMode: .always),
                prompt: "Buscar evento, recinto o ciudad")
            .task {
                if modelo.lista.valor == nil {
                    await modelo.cargar(api: api)
                }
            }
            .sheet(item: $fichaAbierta) { (ficha: AdminEventoFicha) in
                AdminEventoDetalleView(ficha: ficha)
            }
        }
    }

    private var selector: some View {
        HStack(spacing: 8) {
            AdminChip(titulo: "Próximos", activo: modelo.verProximos, expandir: true) {
                modelo.verProximos = true
            }
            AdminChip(titulo: "Anteriores", activo: !modelo.verProximos, expandir: true) {
                modelo.verProximos = false
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    private var cuerpo: some View {
        ScrollView {
            AdminCargaView(
                pantalla: modelo.lista,
                textoCargando: "Cargando eventos…",
                detalleSinPermiso: "Tu rol no puede ver la lista de eventos. Las ventas de hoy sí las ves en la pestaña Hoy.",
                reintentar: { Task { await modelo.cargar(api: api) } }
            ) { _ in
                contenidoLista
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable { await modelo.cargar(api: api) }
    }

    @ViewBuilder private var contenidoLista: some View {
        let eventos = modelo.visibles
        if !modelo.ritmoDisponible {
            BannerAviso(
                texto: "No se pudieron leer las ventas de los eventos. Ves la lista sin cifras; jala hacia abajo para reintentar.",
                tipo: .aviso)
        }
        if eventos.isEmpty {
            vacio
        } else {
            LazyVStack(spacing: 12) {
                ForEach(eventos, id: \.id) { (evento: AdminEvento) in
                    AdminEventoFila(evento: evento, ficha: modelo.ficha(de: evento)) {
                        fichaAbierta = modelo.ficha(de: evento)
                    }
                }
            }
        }
    }

    @ViewBuilder private var vacio: some View {
        if !modelo.consultaTexto.isEmpty {
            EstadoVacioView(
                icono: "magnifyingglass",
                titulo: "Sin resultados",
                detalle: "Ningún evento coincide con «\(modelo.consultaTexto)». Prueba con otro nombre, recinto o ciudad.",
                color: ColorModulo.morado)
        } else if modelo.verProximos {
            EstadoVacioView(
                icono: "calendar",
                titulo: "No hay eventos próximos",
                detalle: "Cuando se programe un evento, aparecerá aquí con sus ventas.",
                color: ColorModulo.morado)
        } else {
            EstadoVacioView(
                icono: "clock.arrow.circlepath",
                titulo: "Todavía no hay eventos anteriores",
                detalle: "Los eventos que ya terminaron o se cancelaron se guardan aquí.",
                color: ColorModulo.morado)
        }
    }
}

// MARK: Renglón de evento

struct AdminEventoFila: View {
    @Environment(\.piel) private var piel
    let evento: AdminEvento
    let ficha: AdminEventoFicha?
    let accion: () -> Void

    private var lugar: String {
        var partes: [String] = []
        if let r = evento.recinto { partes.append(r) }
        if let c = evento.ciudad { partes.append(c) }
        return partes.joined(separator: " · ")
    }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: 12) {
                encabezado
                if let ficha, ficha.tieneVentas {
                    AdminEventoAvanceResumen(ficha: ficha)
                }
            }
            .tarjeta(piel, relleno: 14)
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el detalle del evento")
    }

    private var encabezado: some View {
        HStack(alignment: .top, spacing: 12) {
            AdminCuadroFecha(iso: evento.inicia)
            VStack(alignment: .leading, spacing: 4) {
                Text(evento.titulo)
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
                if !lugar.isEmpty {
                    Text(lugar)
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                Text(Formato.fechaHora(evento.inicia))
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            Insignia(
                texto: AdminEtiquetas.estadoEvento(evento.estado),
                color: AdminEtiquetas.tonoEvento(evento.estado).color(piel))
        }
    }
}

/// Cuadrito con el día y el mes del evento.
struct AdminCuadroFecha: View {
    @Environment(\.piel) private var piel
    let iso: String?

    var body: some View {
        let partes = AdminFormato.diaYMes(iso)
        VStack(spacing: 0) {
            Text(partes?.mes ?? "—")
                .font(Tipografia.texto(11, .bold))
                .foregroundStyle(Marca.dorado)
            Text(partes?.dia ?? "")
                .font(Tipografia.cifra(22))
                .foregroundStyle(piel.sobreDestacado)
        }
        .frame(width: 52, height: 56)
        .background(piel.destacado, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityHidden(true)
    }
}

/// Avance de venta de un evento: porcentaje, barra con la marca de lo esperado y boletos.
struct AdminEventoAvanceResumen: View {
    @Environment(\.piel) private var piel
    let ficha: AdminEventoFicha

    private var color: Color { (ficha.riesgo ?? .alCorriente).tono.color(piel) }
    private var ocupacion: Double { ficha.ocupacion ?? 0 }

    private var lineaBoletos: String {
        let vendidos = AdminFormato.boletos(ficha.vendidos ?? 0)
        if let capacidad = ficha.capacidad, capacidad > 0 {
            return "\(vendidos) de \(Formato.entero(capacidad))"
        }
        return vendidos
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(Formato.porcentaje(ocupacion, decimales: 0))
                    .font(Tipografia.cifra(22))
                    .foregroundStyle(color)
                Text("vendido")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                Spacer(minLength: 8)
                Text(lineaBoletos)
                    .font(Tipografia.texto(13, .semibold).monospacedDigit())
                    .foregroundStyle(piel.tinta)
            }
            AdminBarraAvance(
                avance: ocupacion / 100,
                esperado: ficha.riesgo == nil ? nil : ficha.ritmoEsperado,
                color: color)
            if let riesgo = ficha.riesgo {
                HStack(spacing: 6) {
                    Image(systemName: riesgo.icono)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(color)
                    Text(riesgo.etiqueta)
                        .font(Tipografia.texto(12, .semibold))
                        .foregroundStyle(color)
                    Spacer(minLength: 0)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Ficha del evento (hoja)

struct AdminEventoDetalleView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let ficha: AdminEventoFicha

    private var lugar: String {
        var partes: [String] = []
        if let r = ficha.recinto { partes.append(r) }
        if let c = ficha.ciudad { partes.append(c) }
        return partes.joined(separator: " · ")
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                cabecera
                if ficha.tieneVentas {
                    AdminEventoVentasDetalle(ficha: ficha)
                } else {
                    sinCifras
                }
                datosGenerales
                Text("Solo lectura. Para cambiar el evento usa el panel web.")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
            }
            .padding(.horizontal, 16)
            .padding(.top, 16)
            .padding(.bottom, 32)
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private var cabecera: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(ficha.titulo)
                    .font(Tipografia.texto(24, .bold))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                HStack(spacing: 8) {
                    Insignia(
                        texto: AdminEtiquetas.estadoEvento(ficha.estado),
                        color: AdminEtiquetas.tonoEvento(ficha.estado).color(piel))
                    if let dias = ficha.diasParaEvento, ficha.tieneVentas {
                        Text(AdminFormato.cuandoEmpieza(dias: dias))
                            .font(Tipografia.texto(13, .semibold))
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
                Text(Formato.fechaHora(ficha.inicia))
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
                if !lugar.isEmpty {
                    Label(lugar, systemImage: "mappin.and.ellipse")
                        .font(Tipografia.texto(15))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
            Spacer(minLength: 0)
            AdminBotonCerrar()
        }
    }

    private var sinCifras: some View {
        BannerAviso(
            texto: "Este evento todavía no tiene cifras de venta aquí. Solo se muestran los eventos próximos o de los últimos 30 días.",
            tipo: .info)
    }

    @ViewBuilder private var datosGenerales: some View {
        VStack(alignment: .leading, spacing: 8) {
            AdminSeccionTitulo(titulo: "Datos del evento")
            VStack(spacing: 6) {
                if let aforo = ficha.capacidad {
                    AdminFilaDato(
                        titulo: ficha.capacidadEsDeVenta ? "Boletos a la venta" : "Aforo del evento",
                        valor: Formato.entero(aforo))
                }
                if let ordenes = ficha.ordenesRegistradas {
                    AdminFilaDato(titulo: "Órdenes registradas", valor: Formato.entero(ordenes))
                }
                AdminFilaDato(titulo: "Estado", valor: AdminEtiquetas.estadoEvento(ficha.estado))
            }
            .tarjeta(piel, relleno: 14)
        }
    }
}

/// Cifras de venta de un evento con el ritmo contra lo esperado por la fecha.
struct AdminEventoVentasDetalle: View {
    @Environment(\.piel) private var piel
    let ficha: AdminEventoFicha

    private var color: Color { (ficha.riesgo ?? .alCorriente).tono.color(piel) }

    private var columnas: [GridItem] {
        [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            AdminEventoAvanceResumen(ficha: ficha)
                .tarjeta(piel, relleno: 14)
            LazyVGrid(columns: columnas, spacing: 12) {
                AdminMiniDato(
                    titulo: "Boletos vendidos",
                    valor: Formato.entero(ficha.vendidos ?? 0),
                    color: piel.tinta)
                AdminMiniDato(
                    titulo: "Disponibles",
                    valor: Formato.entero(ficha.disponibles ?? 0),
                    color: piel.tinta)
                AdminMiniDato(
                    titulo: "Ingresos",
                    valor: Formato.moneda(ficha.ingresos ?? 0, centavos: false),
                    color: piel.tinta)
                AdminMiniDato(
                    titulo: "Ritmo",
                    valor: ficha.riesgo?.etiquetaCorta ?? "Sin meta",
                    color: color)
            }
            if let real = ficha.ritmoReal, let esperado = ficha.ritmoEsperado, ficha.riesgo != nil {
                Text("Lleva \(AdminFormato.fraccion(real)) del aforo vendido; por la fecha del evento debería ir en \(AdminFormato.fraccion(esperado)).")
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
    }
}
