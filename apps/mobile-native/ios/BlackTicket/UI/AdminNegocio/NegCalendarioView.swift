import SwiftUI

// M-ADMIN-2 (iOS) · Calendario de eventos: un mes a la vez, con los días que tienen eventos marcados; tocar un día enseña sus
// eventos y, sin día elegido, el mes entero como agenda. Solo lectura. Gemela de `CalendarioPantalla.kt` de Android.

struct NegCalendarioView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    /// Solo la plataforma (SUPER_ADMIN) elige otra organización; los demás ven la suya.
    var organizacionId: String? = nil
    /// Con `alAtras` la vista se usa como pantalla empujada (por ejemplo desde el Perfil): enseña «Volver».
    var alAtras: (() -> Void)? = nil

    @State private var anio: Int = NegCalendarioLogica.actual(Date()).anio
    @State private var mes: Int = NegCalendarioLogica.actual(Date()).mes
    @State private var estado: EstadoCarga<NegCalendarioMes> = .inicial
    @State private var diaElegido: String? = nil

    private let diasDeLaSemana: [String] = ["L", "M", "M", "J", "V", "S", "D"]

    private var hoy: String { Formato.fechaIsoDelDiaMx(Date()) }

    var body: some View {
        VStack(spacing: 0) {
            TopBarBT(titulo: "Calendario", subtitulo: subtitulo, alAtras: alAtras, margen: V4Espacio.margen)
            ScrollView {
                VStack(spacing: Esp.m) {
                    navegador
                    CargaView(estado: estado, textoCargando: "Cargando el mes…", reintentar: { Task { await cargar(limpiar: true) } }) {
                        (m: NegCalendarioMes) in
                        cuerpo(m)
                    }
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.bottom, Esp.xl)
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await cargar(limpiar: false) }
        }
        .v4Fondo()
        .task(id: "\(anio)-\(mes)|\(organizacionId ?? "")") {
            diaElegido = nil
            await cargar(limpiar: true)
        }
    }

    private var subtitulo: String? {
        guard let m = estado.valor else { return nil }
        if m.total == 0 { return "Sin eventos este mes" }
        return m.total == 1 ? "1 evento este mes" : "\(m.total) eventos este mes"
    }

    private func cargar(limpiar: Bool) async {
        let clave: String = "calendario-\(anio)-\(mes)-\(organizacionId ?? "")"
        if limpiar || estado.valor == nil { estado = MemoriaDePantallas.estado(clave) }
        do {
            estado = .listo(try await NegServicio(api: api).calendario(anio: anio, mes: mes, organizacionId: organizacionId))
            if let nuevo = estado.valor { MemoriaDePantallas.guardar(clave, nuevo) }
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, estado.valor != nil { return }
            estado = EstadoCarga<NegCalendarioMes>.desde(error)
        }
    }

    // MARK: Navegación del mes

    private var navegador: some View {
        HStack(spacing: Esp.s) {
            botonDeMes(delta: -1, icono: "ph_caret_left", etiqueta: "Mes anterior")
            Text(NegCalendarioLogica.titulo(anio: anio, mes: mes).capitalized)
                .btRol(BtLetra.headline)
                .foregroundStyle(piel.bt.text1)
                .frame(maxWidth: .infinity)
                .accessibilityAddTraits(.isHeader)
            botonDeMes(delta: 1, icono: "ph_caret_right", etiqueta: "Mes siguiente")
        }
    }

    private func botonDeMes(delta: Int, icono: String, etiqueta: String) -> some View {
        Button {
            let v = NegCalendarioLogica.vecino(anio: anio, mes: mes, delta: delta)
            anio = v.anio
            mes = v.mes
        } label: {
            IconoBT(icono, tam: 22)
                .foregroundStyle(piel.bt.text1)
                .frame(width: Alto.toque, height: Alto.toque)
                .background(piel.bt.surface3, in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(etiqueta)
    }

    // MARK: Cuerpo

    @ViewBuilder private func cuerpo(_ m: NegCalendarioMes) -> some View {
        rejilla(m)
        if let dia = diaElegido {
            let eventos: [NegEventoCalendario] = m.porDia[dia] ?? []
            NegTitulo(texto: NegCalendarioLogica.tituloDeDia(dia, hoy: hoy))
            if eventos.isEmpty {
                NegTarjeta {
                    Text("No hay eventos este día.").btRol(BtLetra.body).foregroundStyle(piel.bt.text2)
                }
            } else {
                ForEach(eventos.sorted { (a: NegEventoCalendario, b: NegEventoCalendario) -> Bool in a.hora < b.hora }) {
                    (e: NegEventoCalendario) in
                    filaDeEvento(e)
                }
            }
        } else if m.total == 0 {
            EstadoVacioView(
                icono: "ph_calendar_blank", titulo: "Sin eventos este mes",
                detalle: "Cuando haya eventos con fecha en este mes aparecen aquí.", color: piel.bt.text2)
        } else {
            ForEach(m.agenda) { (grupo: NegDiaDeAgenda) in
                VStack(spacing: Esp.s) {
                    NegTitulo(texto: NegCalendarioLogica.tituloDeDia(grupo.dia, hoy: hoy))
                    ForEach(grupo.eventos) { (e: NegEventoCalendario) in filaDeEvento(e) }
                }
            }
        }
    }

    private func rejilla(_ m: NegCalendarioMes) -> some View {
        let casillas: [String?] = NegCalendarioLogica.casillas(anio: anio, mes: mes)
        let columnas: [GridItem] = Array(repeating: GridItem(.flexible(), spacing: 4), count: 7)
        return NegTarjeta {
            LazyVGrid(columns: columnas, spacing: 4) {
                ForEach(0..<7, id: \.self) { (i: Int) in
                    Text(diasDeLaSemana[i])
                        .btRol(BtLetra.caption)
                        .foregroundStyle(piel.bt.text2)
                        .frame(maxWidth: .infinity)
                        .accessibilityHidden(true)
                }
                ForEach(0..<casillas.count, id: \.self) { (i: Int) in
                    if let iso = casillas[i] {
                        celda(iso, eventos: m.porDia[iso]?.count ?? 0)
                    } else {
                        Color.clear.frame(height: BtTamano.tactilMinimo)
                    }
                }
            }
        }
    }

    private func celda(_ iso: String, eventos: Int) -> some View {
        let dia: Int = Int(iso.suffix(2)) ?? 0
        let elegido: Bool = diaElegido == iso
        let esHoy: Bool = iso == hoy
        return Button {
            diaElegido = elegido ? nil : iso
        } label: {
            VStack(spacing: 2) {
                Text("\(dia)")
                    .btRol(esHoy ? BtLetra.bodyStrong : BtLetra.body)
                    .foregroundStyle(elegido ? piel.bt.onGold : piel.bt.text1)
                Circle()
                    .fill(eventos > 0 ? (elegido ? piel.bt.onGold : piel.bt.goldText) : Color.clear)
                    .frame(width: 6, height: 6)
            }
            .frame(maxWidth: .infinity, minHeight: BtTamano.tactilMinimo)
            .background {
                if elegido {
                    RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous).fill(piel.bt.goldText)
                } else if esHoy {
                    RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous).stroke(piel.bt.goldText, lineWidth: 1.5)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(etiquetaDeDia(dia, eventos: eventos, esHoy: esHoy))
        .accessibilityAddTraits(elegido ? .isSelected : [])
    }

    private func etiquetaDeDia(_ dia: Int, eventos: Int, esHoy: Bool) -> String {
        var t: String = "\(dia) de \(NegCalendarioLogica.nombreDeMes(mes))"
        if esHoy { t += ", hoy" }
        if eventos == 0 { return t + ", sin eventos" }
        return t + ", \(eventos) \(eventos == 1 ? "evento" : "eventos")"
    }

    private func filaDeEvento(_ e: NegEventoCalendario) -> some View {
        NegTarjeta {
            HStack(alignment: .top, spacing: Esp.s) {
                Text(e.titulo)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if !e.hora.isEmpty {
                    Text(e.hora).btRol(BtLetra.figure).foregroundStyle(piel.bt.text1)
                }
            }
            if let recinto = e.recinto, !recinto.isEmpty {
                Text(recinto).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
            }
            HStack(spacing: Esp.s) {
                NegEtiqueta(texto: NegCalendarioLogica.etiquetaDeEstado(e.estado), tono: tono(e.estado))
                if e.esSerie { NegEtiqueta(texto: "Varias fechas") }
                if e.aforo > 0 {
                    Text("Aforo \(Formato.entero(e.aforo))").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func tono(_ estado: String) -> NegEtiqueta.Tono {
        switch estado.uppercased() {
        case "PUBLISHED", "ON_SALE": return .bueno
        case "SOLD_OUT": return .aviso
        case "CANCELLED": return .malo
        default: return .neutro
        }
    }
}
