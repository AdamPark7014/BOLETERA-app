import SwiftUI

// «Facturación»: los datos fiscales de la organización, sus comprobantes y facturar una orden pagada. Gemelo de
// `V4AdminFacturacion.kt` de Android; las reglas viven en `Data/Facturacion.swift`.

private enum FacturacionHoja: Identifiable {
    case datos
    case facturar
    case comprobante(Comprobante)

    var id: String {
        switch self {
        case .datos: return "datos"
        case .facturar: return "facturar"
        case .comprobante(let c): return c.id
        }
    }
}

private struct FacturacionLeida: Equatable {
    let perfil: PerfilFiscal?
    let comprobantes: [Comprobante]
}

@MainActor
struct V4AdminFacturacionView: View {
    let servicio: FacturacionServicio
    let organizacionId: String?
    /// Finanzas consulta: sin editar los datos ni timbrar.
    var soloLectura = false
    let alAtras: () -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var leida: FacturacionLeida? = nil
    @State private var error: String? = nil
    @State private var sinSenal = false
    @State private var aviso: String? = nil
    @State private var hoja: FacturacionHoja? = nil
    /// Sube con cada guardado: el formulario de la tableta arranca limpio aunque solo haya cambiado la clave (que no se lee).
    @State private var version = 0

    private var org: String { organizacionId ?? "" }

    var body: some View {
        let c: V4Colores = piel.v4
        GeometryReader { (g: GeometryProxy) in
            let dosColumnas: Bool = g.size.width >= Adaptable.corteExpandida && !Adaptable.esLetraGrande(tamanoLetra)
            VStack(spacing: 0) {
                V4AdminBarraEdicion(titulo: "Facturación", dosColumnas: dosColumnas, alAtras: alAtras)
                    .overlay(alignment: .topTrailing) {
                        if dosColumnas && leida?.perfil != nil && !soloLectura {
                            V4Boton(titulo: "Facturar una orden", glifo: "plus", alto: 48, ancho: false) { abrir(.facturar) }
                                .accessibilityIdentifier("facturacion.facturar")
                                .padding(.top, V4Espacio.s2)
                                .frame(maxWidth: dosColumnas ? 1080 : Adaptable.anchoPanel, alignment: .trailing)
                                .frame(maxWidth: .infinity)
                                .padding(.horizontal, V4Espacio.margen)
                        }
                    }
                contenido(dosColumnas: dosColumnas)
            }
        }
        .v4Fondo()
        .task { await cargar() }
        .sheet(item: $hoja) { (h: FacturacionHoja) in
            hojaDe(h).pielV2()
        }
    }

    @ViewBuilder private func contenido(dosColumnas: Bool) -> some View {
        if let leida {
            lista(leida, dosColumnas: dosColumnas)
        } else if let error {
            V4AdminMensaje(
                glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudo abrir la facturación",
                detalle: error, tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar",
                accion: { Task { await cargar() } })
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                VStack(spacing: V4Espacio.s4) {
                    V4EsqueletoTarjeta(alto: 96)
                    V4EsqueletoTarjeta(alto: 240)
                }
                .frame(maxWidth: Adaptable.anchoPanel)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s2)
            }
            .accessibilityLabel("Abriendo la facturación")
        }
    }

    private func lista(_ leida: FacturacionLeida, dosColumnas: Bool) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                if let error {
                    V4AdminAvisoActualizar(texto: error) { Task { await cargar() } }
                }
                if let aviso {
                    V4AdminNota(texto: aviso, tono: .ok)
                }
                if leida.perfil == nil && leida.comprobantes.isEmpty && (!dosColumnas || soloLectura) {
                    V4AdminMensaje(
                        glifo: "receipt", titulo: "Faltan tus datos fiscales",
                        detalle: soloLectura ? "Los captura un administrador." : "Con ellos se emiten las facturas de tus boletos.",
                        tono: .neutro, accionTitulo: soloLectura ? nil : "Agregar datos fiscales", accion: soloLectura ? nil : { abrir(.datos) })
                } else if dosColumnas {
                    HStack(alignment: .top, spacing: V4Espacio.s6) {
                        comprobantes(leida.comprobantes)
                            .v4ColumnaQueSigue()
                        if soloLectura {
                            VStack { emisor(leida.perfil) }.frame(maxWidth: .infinity, alignment: .top)
                        } else {
                            FiscalesTarjeta(
                                perfil: leida.perfil, org: org, servicio: servicio, alTerminar: { (texto: String) in hecho(texto) })
                                .id(version)
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                } else {
                    emisor(leida.perfil)
                    comprobantes(leida.comprobantes).padding(.top, V4Espacio.s3)
                }
            }
            .frame(maxWidth: dosColumnas ? 1080 : Adaptable.anchoPanel, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s6)
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await cargar() }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !dosColumnas && leida.perfil != nil && !soloLectura {
                AdminEvPieFijo {
                    V4Boton(titulo: "Facturar una orden", glifo: "plus") { abrir(.facturar) }
                        .frame(maxWidth: Adaptable.anchoPanel)
                        .accessibilityIdentifier("facturacion.facturar")
                }
            }
        }
    }

    /// Quién factura, de un vistazo, y si sus facturas ya valen o siguen en pruebas.
    @ViewBuilder private func emisor(_ perfil: PerfilFiscal?) -> some View {
        let c: V4Colores = piel.v4
        if let perfil {
            V4Tarjeta {
                HStack(spacing: V4Espacio.s3) {
                    V4IconoModulo("seguridad", lado: 40)
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(perfil.razonSocial).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                        Text("\(perfil.rfc) · \(perfil.codigoPostal)").font(V4Rol.mono.font).foregroundStyle(c.tx2)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    V4Chip(texto: perfil.real ? "Real" : "Pruebas", tono: perfil.real ? .ok : .aviso)
                }
                .accessibilityElement(children: .combine)
            }
        }
        if !soloLectura {
            V4Boton(titulo: perfil == nil ? "Agregar datos fiscales" : "Editar datos fiscales", glifo: "pencil-simple", estilo: .secundario) {
                abrir(.datos)
            }
            .accessibilityIdentifier("facturacion.datos")
        }
    }

    private func comprobantes(_ lista: [Comprobante]) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4AdminTituloSeccion(titulo: "Comprobantes", detalle: Facturacion.cuenta(lista.count))
            V4AdminGrupo {
                if lista.isEmpty {
                    Text("Todavía no hay facturas.")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(piel.v4.tx2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(V4Espacio.s4)
                }
                LazyVStack(spacing: 0) {
                    ForEach(lista) { (f: Comprobante) in
                        if f.id != lista.first?.id { V4AdminFilete(sangria: V4Espacio.s4) }
                        FacturacionFila(
                            titulo: f.receptor.isEmpty ? f.rfc : f.receptor, detalle: detalle(f), importe: f.total,
                            estado: f.estado.rawValue, tono: Self.tono(f.estado), accion: { abrir(.comprobante(f)) })
                            .accessibilityIdentifier("facturacion.comprobante")
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func detalle(_ f: Comprobante) -> String {
        var piezas: [String] = [f.nombre, Formato.diaMes(f.fecha)]
        if f.esEgreso { piezas.append("Nota de crédito") }
        return piezas.filter { (s: String) -> Bool in !s.isEmpty }.joined(separator: " · ")
    }

    fileprivate static func tono(_ e: EstadoDeComprobante) -> V4TonoChip {
        switch e {
        case .timbrada: return .ok
        case .prueba: return .aviso
        case .error: return .malo
        case .cancelada, .borrador: return .neutro
        }
    }

    @ViewBuilder private func hojaDe(_ h: FacturacionHoja) -> some View {
        switch h {
        case .datos:
            FiscalesHoja(perfil: leida?.perfil, org: org, servicio: servicio, alTerminar: { (texto: String) in hecho(texto) })
        case .facturar:
            FacturarHoja(
                org: org, comprobantes: leida?.comprobantes ?? [], servicio: servicio, alTerminar: { (texto: String) in hecho(texto) })
        case .comprobante(let f):
            ComprobanteHoja(f: f)
        }
    }

    private func abrir(_ h: FacturacionHoja) {
        aviso = nil
        hoja = h
    }

    private func hecho(_ texto: String) {
        aviso = texto
        hoja = nil
        version += 1
        Task { await cargar() }
    }

    private func cargar() async {
        if org.isEmpty {
            error = "Tu cuenta no tiene una organización asignada."
            return
        }
        if leida == nil { leida = MemoriaDePantallas.leer("facturacion-\(org)") }
        do {
            async let perfil: PerfilFiscal? = servicio.perfil(org)
            async let lista: [Comprobante] = servicio.comprobantes(org)
            let nueva: FacturacionLeida = FacturacionLeida(perfil: try await perfil, comprobantes: try await lista)
            // Si llegaron datos fiscales distintos, el formulario de la tableta arranca de ellos.
            if leida?.perfil != nueva.perfil { version += 1 }
            leida = nueva
            MemoriaDePantallas.guardar("facturacion-\(org)", nueva)
            error = nil
        } catch {
            if esCancelacion(error) { return }
            sinSenal = (error as? ApiError)?.esSinSenal ?? false
            self.error = AdminErrores.mensaje(error)
        }
    }
}

// MARK: Filas

/// Quién a la izquierda, cuánto y su estado a la derecha. Con letra grande el importe baja: nada se corta. Sin `accion` queda apagada.
private struct FacturacionFila: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    let detalle: String
    let importe: Double
    var estado: String? = nil
    var tono: V4TonoChip = .neutro
    var pista = "Ver la factura"
    var accion: (() -> Void)? = nil

    var body: some View {
        if let accion {
            Button {
                Haptica.toque(.light)
                accion()
            } label: {
                contenido
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityHint(pista)
        } else {
            contenido.accessibilityElement(children: .combine)
        }
    }

    private var contenido: some View {
        let c: V4Colores = piel.v4
        let apagada: Bool = accion == nil
        let apilada: Bool = Adaptable.esLetraGrande(tamanoLetra)
        return HStack(spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(apagada ? c.tx3 : c.tx)
                Text(detalle).font(V4Rol.mono.font).foregroundStyle(c.tx2)
                if apilada { cifras(c, apagada: apagada) }
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            if !apilada {
                VStack(alignment: .trailing, spacing: 6) { cifras(c, apagada: apagada) }
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 72)
        .contentShape(Rectangle())
    }

    @ViewBuilder private func cifras(_ c: V4Colores, apagada: Bool) -> some View {
        Text(Formato.precio(importe))
            .font(V4Rol.cifraS.font)
            .foregroundStyle(apagada ? c.tx3 : c.tx)
            .lineLimit(1)
        if let estado { V4Chip(texto: estado, tono: tono) }
    }
}

// MARK: Un comprobante

private struct ComprobanteHoja: View {
    @Environment(\.piel) private var piel
    let f: Comprobante

    var body: some View {
        let c: V4Colores = piel.v4
        AdminHojaMarco(titulo: "Factura \(f.nombre)") {
            V4Chip(
                texto: f.estado == .prueba ? "Prueba, sin validez fiscal" : f.estado.rawValue, tono: V4AdminFacturacionView.tono(f.estado),
                lineas: 2)
            if let error = f.error {
                Text(error).font(V4Rol.etiqueta.font).foregroundStyle(c.bad)
            }
            V4Tarjeta {
                VStack(spacing: V4Espacio.s3) {
                    dato("Receptor", f.receptor.isEmpty ? "Sin nombre" : f.receptor)
                    dato("RFC", f.rfc)
                    dato("Uso", uso)
                    if let fecha = f.fecha { dato("Fecha", Formato.fechaHora(fecha)) }
                }
            }
            V4Tarjeta {
                VStack(spacing: V4Espacio.s3) {
                    dato("Subtotal", Formato.precio(f.subtotal))
                    dato("IVA", Formato.precio(f.iva))
                    V4AdminFilete(sangria: 0)
                    HStack {
                        Text("Total").font(V4Rol.fuerte.font).foregroundStyle(c.tx).frame(maxWidth: .infinity, alignment: .leading)
                        Text(Formato.precio(f.total)).font(V4Rol.cifraM.font).foregroundStyle(c.goldText).lineLimit(1)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            if let folio = f.folioFiscal {
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    Text("Folio fiscal").font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
                    Text(folio).font(V4Rol.mono.font).foregroundStyle(c.tx).textSelection(.enabled)
                }
            }
        }
    }

    private var uso: String {
        guard let u = Facturacion.usos.first(where: { (u: UsoDeFactura) -> Bool in u.clave == f.uso }) else { return f.uso }
        return "\(u.clave) · \(u.nombre)"
    }

    private func dato(_ nombre: String, _ valor: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s4) {
            Text(nombre).foregroundStyle(piel.v4.tx2)
            Text(valor)
                .foregroundStyle(piel.v4.tx)
                .multilineTextAlignment(.trailing)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .font(V4Rol.etiqueta.font)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Datos fiscales

/// Los campos: los mismos en la hoja del teléfono y en la tarjeta de la tableta.
private struct CamposFiscales: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Binding var e: DatosFiscalesEscritos
    let faltas: [String: String]
    let conClave: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            CampoBT(titulo: "Razón social", texto: $e.razonSocial, mayusculas: .words, corregir: false, error: faltas["razonSocial"])
            enPar {
                CampoBT(
                    titulo: "RFC", texto: $e.rfc, mayusculas: .characters, corregir: false, error: faltas["rfc"],
                    formato: { (t: String) -> String in Facturacion.soloRfc(t) })
                CampoBT(
                    titulo: "CP fiscal", texto: $e.codigoPostal, teclado: .numberPad, error: faltas["codigoPostal"],
                    formato: { (t: String) -> String in Facturacion.soloDigitos(t, 5) })
            }
            enPar {
                CampoBT(
                    titulo: "Régimen", texto: $e.regimen, teclado: .numberPad, error: faltas["regimen"],
                    ayuda: Facturacion.nombreDeRegimen(e.regimen), formato: { (t: String) -> String in Facturacion.soloDigitos(t, 3) })
                CampoBT(
                    titulo: "Serie", texto: $e.serie, mayusculas: .characters, corregir: false,
                    formato: { (t: String) -> String in String(t.uppercased().prefix(10)) })
            }
            CampoBT(titulo: "Proveedor de facturación", texto: $e.proveedor, marcador: "Quién timbra tus facturas", corregir: false)
            CampoBT(
                titulo: "Clave del proveedor", texto: $e.claveNueva,
                marcador: conClave ? "Guardada: escribe otra para cambiarla" : "Sin clave", mayusculas: .never, corregir: false, segura: true)
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                Text("Modo").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
                V4Segmentado(opciones: ["Pruebas", "Real"], seleccion: modo)
            }
        }
    }

    private var modo: Binding<Int> {
        Binding(get: { e.real ? 1 : 0 }, set: { (i: Int) in e.real = i == 1 })
    }

    /// Dos campos cortos en un renglón; con letra grande, uno debajo del otro.
    @ViewBuilder private func enPar<Contenido: View>(@ViewBuilder _ contenido: () -> Contenido) -> some View {
        if Adaptable.esLetraGrande(tamanoLetra) {
            contenido()
        } else {
            HStack(alignment: .top, spacing: V4Espacio.s3) { contenido() }
        }
    }
}

@MainActor
private struct FiscalesTarjeta: View {
    let perfil: PerfilFiscal?
    let org: String
    let servicio: FacturacionServicio
    let alTerminar: (String) -> Void

    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var e: DatosFiscalesEscritos
    @State private var intento = false

    init(perfil: PerfilFiscal?, org: String, servicio: FacturacionServicio, alTerminar: @escaping (String) -> Void) {
        self.perfil = perfil
        self.org = org
        self.servicio = servicio
        self.alTerminar = alTerminar
        self._e = State(initialValue: DatosFiscalesEscritos(perfil))
    }

    var body: some View {
        V4Tarjeta(relleno: V4Espacio.s6) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4AdminTituloSeccion(titulo: "Datos fiscales")
                CamposFiscales(e: $e, faltas: intento ? Facturacion.faltas(e) : [:], conClave: perfil?.conClave ?? false)
                if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                V4Boton(titulo: "Guardar cambios", cargando: accion.trabajando) { guardar() }
                    .disabled(accion.trabajando || e == DatosFiscalesEscritos(perfil))
            }
        }
        .onChange(of: e) { accion.limpiar() }
    }

    private func guardar() {
        intento = true
        if !Facturacion.faltas(e).isEmpty { return }
        let datos: DatosFiscalesEscritos = e
        Task {
            if await accion.correr({ try await servicio.guardar(org, datos) }) { alTerminar("Datos fiscales guardados.") }
        }
    }
}

@MainActor
private struct FiscalesHoja: View {
    let perfil: PerfilFiscal?
    let org: String
    let servicio: FacturacionServicio
    let alTerminar: (String) -> Void

    @Environment(\.dismiss) private var cerrar
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var e: DatosFiscalesEscritos
    @State private var intento = false

    init(perfil: PerfilFiscal?, org: String, servicio: FacturacionServicio, alTerminar: @escaping (String) -> Void) {
        self.perfil = perfil
        self.org = org
        self.servicio = servicio
        self.alTerminar = alTerminar
        self._e = State(initialValue: DatosFiscalesEscritos(perfil))
    }

    private var conCambios: Bool { e != DatosFiscalesEscritos(perfil) }

    var body: some View {
        AdminHojaMarco(titulo: "Datos fiscales") {
            CamposFiscales(e: $e, faltas: intento ? Facturacion.faltas(e) : [:], conClave: perfil?.conClave ?? false)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvPieFijo {
                if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                V4Boton(titulo: "Guardar cambios", cargando: accion.trabajando) { guardar() }
                    .disabled(accion.trabajando)
            }
        }
        .interactiveDismissDisabled(accion.trabajando || conCambios)
        .onChange(of: e) { accion.limpiar() }
    }

    private func guardar() {
        intento = true
        if !Facturacion.faltas(e).isEmpty { return }
        if !conCambios {
            cerrar()
            return
        }
        let datos: DatosFiscalesEscritos = e
        Task {
            if await accion.correr({ try await servicio.guardar(org, datos) }) { alTerminar("Datos fiscales guardados.") }
        }
    }
}

// MARK: Facturar una orden

@MainActor
private struct FacturarHoja: View {
    let org: String
    let comprobantes: [Comprobante]
    let servicio: FacturacionServicio
    let alTerminar: (String) -> Void

    @Environment(\.piel) private var piel
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var orden: AdminOrdenFila? = nil
    @State private var r = ReceptorEscrito()
    @State private var intento = false
    @State private var pregunta = false
    @State private var texto = ""
    @State private var ordenes: [AdminOrdenFila]? = nil
    @State private var errorAlBuscar: String? = nil
    @State private var vuelta = 0

    private var faltas: [String: String] { intento ? Facturacion.faltas(r) : [:] }

    var body: some View {
        AdminHojaMarco(titulo: "Facturar una orden") {
            if let orden { receptor(orden) } else { buscador }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if orden != nil {
                AdminEvPieFijo {
                    if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                    V4Boton(titulo: "Timbrar factura", cargando: accion.trabajando) {
                        intento = true
                        if Facturacion.faltas(r).isEmpty { pregunta = true }
                    }
                    .disabled(accion.trabajando)
                }
            }
        }
        .interactiveDismissDisabled(accion.trabajando || r != ReceptorEscrito())
        .onChange(of: r) { accion.limpiar() }
        .task(id: "\(vuelta)|\(texto)") { await buscar() }
        .confirmationDialog("¿Timbrar la factura?", isPresented: $pregunta, titleVisibility: .visible) {
            Button("Timbrar") { timbrar() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text(mensajeDePregunta)
        }
    }

    private var mensajeDePregunta: String {
        let nombre: String = r.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        return "\(Formato.precio(orden?.esperado ?? 0)) a nombre de \(nombre) (\(r.rfc)). Una factura timbrada no se puede deshacer aquí."
    }

    // MARK: Elegir la orden

    @ViewBuilder private var buscador: some View {
        V4AdminBusqueda(placeholder: "Folio, nombre o correo", texto: $texto, identificador: "facturacion.buscar")
        if let errorAlBuscar {
            V4AdminMensaje(
                glifo: "warning", titulo: "No se pudieron buscar las órdenes", detalle: errorAlBuscar, tono: .malo, accionTitulo: "Reintentar",
                accion: {
                    self.errorAlBuscar = nil
                    vuelta += 1
                })
        } else if let ordenes {
            if ordenes.isEmpty {
                Text(texto.isEmpty ? "Todavía no hay órdenes pagadas." : "Ninguna orden pagada coincide.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(piel.v4.tx2)
            } else {
                resultados(ordenes)
            }
        } else {
            V4EsqueletoTarjeta(alto: 220)
        }
    }

    /// Las que ya tienen factura se ven, pero no se pueden elegir.
    private func resultados(_ lista: [AdminOrdenFila]) -> some View {
        let facturadas: Set<String> = Facturacion.ordenesFacturadas(comprobantes)
        return V4AdminGrupo {
            ForEach(lista) { (o: AdminOrdenFila) in
                let ya: Bool = facturadas.contains(o.id)
                if o.id != lista.first?.id { V4AdminFilete(sangria: V4Espacio.s4) }
                FacturacionFila(
                    titulo: quien(o), detalle: "\(o.folio) · \(Formato.diaMes(o.creada))", importe: o.esperado,
                    estado: ya ? "Ya facturada" : nil, pista: "Facturar esta orden", accion: ya ? nil : { orden = o })
                    .accessibilityIdentifier("facturacion.orden")
            }
        }
    }

    private func quien(_ o: AdminOrdenFila) -> String {
        if let nombre = o.comprador, !nombre.isEmpty { return nombre }
        if let correo = o.correo, !AdminCorreoRelleno.esRelleno(correo) { return correo }
        return "Sin nombre"
    }

    private func buscar() async {
        // Espera a que deje de teclear: cada letra no es una llamada.
        if !texto.isEmpty { try? await Task.sleep(nanoseconds: 350_000_000) }
        if Task.isCancelled { return }
        do {
            ordenes = try await servicio.ordenesPagadas(org, texto: texto.trimmingCharacters(in: .whitespacesAndNewlines))
            errorAlBuscar = nil
        } catch {
            if esCancelacion(error) { return }
            errorAlBuscar = AdminErrores.mensaje(error)
        }
    }

    // MARK: A nombre de quién

    @ViewBuilder private func receptor(_ o: AdminOrdenFila) -> some View {
        V4AdminGrupo {
            FacturacionFila(
                titulo: quien(o), detalle: [o.folio, o.evento ?? ""].filter { (s: String) -> Bool in !s.isEmpty }.joined(separator: "\n"),
                importe: o.esperado, pista: "Elegir otra orden",
                accion: {
                    if accion.trabajando { return }
                    accion.limpiar()
                    orden = nil
                })
        }
        V4Boton(titulo: "Público en general", estilo: .secundario) { r = ReceptorEscrito.publicoEnGeneral }
            .disabled(accion.trabajando)
        CampoBT(
            titulo: "RFC", texto: $r.rfc, mayusculas: .characters, corregir: false, error: faltas["rfc"],
            formato: { (t: String) -> String in Facturacion.soloRfc(t) })
        CampoBT(titulo: "Nombre o razón social", texto: $r.nombre, mayusculas: .words, corregir: false, error: faltas["nombre"])
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text("Uso de la factura").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
            V4AdminGrupo {
                ForEach(Facturacion.usos) { (u: UsoDeFactura) in
                    if u.clave != Facturacion.usos.first?.clave { V4AdminFilete(sangria: V4Espacio.s4) }
                    uso(u)
                }
            }
        }
    }

    private func uso(_ u: UsoDeFactura) -> some View {
        let c: V4Colores = piel.v4
        let elegido: Bool = r.uso == u.clave
        return Button {
            Haptica.toque(.light)
            r.uso = u.clave
        } label: {
            HStack(spacing: V4Espacio.s3) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(u.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    Text(u.clave).font(V4Rol.mono.font).foregroundStyle(c.tx2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if elegido { V4Glifo("check-circle", .relleno, tam: 22).foregroundStyle(c.ink) }
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 60)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityAddTraits(elegido ? .isSelected : [])
    }

    private func timbrar() {
        guard let o = orden else { return }
        let datos: ReceptorEscrito = r
        let yaEstaban: Set<String> = Set(comprobantes.map(\.id))
        Task {
            var nueva: Comprobante? = nil
            let bien: Bool = await accion.correr { nueva = try await servicio.timbrar(org, ordenId: o.id, datos) }
            if bien, let nueva { alTerminar(Facturacion.aviso(nueva, yaEstaban: yaEstaban)) }
        }
    }
}
