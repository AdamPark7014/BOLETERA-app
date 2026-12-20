import SwiftUI

// M5 · Estado de cuenta de un evento: cuánto se cobró, lo que se descuenta, la reserva retenida y lo que queda neto. Con
// centavos (es contabilidad) y para compartir: el resumen en texto por WhatsApp o correo, y el CSV completo.
// Lo usan el promotor y el admin; el servidor decide quién puede verlo.

@MainActor
struct PromotorEstadoCuentaView: View {
    @Environment(\.api) private var api
    let eventoId: String
    let titulo: String
    @State private var modelo: PromotorEstadoCuentaModelo = PromotorEstadoCuentaModelo()

    var body: some View {
        AdminHojaMarco(titulo: "Estado de cuenta", subtitulo: titulo) {
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Armando el estado de cuenta…",
                detalleSinPermiso: "Tu rol no puede ver el estado de cuenta. Pídeselo a quien administra el evento.",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
            ) { (estado: PromotorEstadoCuenta) in
                PromotorEstadoCuentaContenido(estado: estado, eventoId: eventoId)
            }
        }
        .task(id: eventoId) { await modelo.cargar(api: api, eventoId: eventoId) }
    }
}

struct PromotorEstadoCuentaContenido: View {
    @Environment(\.piel) private var piel
    let estado: PromotorEstadoCuenta
    let eventoId: String

    private var generado: String { PromotorEstadoCuentaCalculo.fechaCorta(estado.generado) }

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: BtEspacio.grupo) {
            neto
            desglose
            if let reserva = estado.reserva, reserva.importe > 0 {
                AdminV2Aviso(texto: textoDeReserva(reserva), tipo: .info, icono: "ph_lock")
            }
            informativos
            zonas
            VStack(spacing: Esp.s) {
                ShareLink(
                    item: PromotorEstadoCuentaCalculo.texto(estado),
                    subject: Text(PromotorEstadoCuentaCalculo.asunto(estado))
                ) {
                    AdminV2EtiquetaBoton(texto: "Compartir el resumen", icono: "ph_export")
                }
                .buttonStyle(EstiloPresionado())
                AdminExportarFila(tipo: .estadoDeCuenta, eventoId: eventoId, titulo: estado.titulo)
            }
            if !generado.isEmpty {
                Text("Generado el \(generado)")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(colores.text3)
            }
        }
    }

    // MARK: Lo que queda

    private var neto: some View {
        let colores: BtColores = piel.bt
        return VStack(alignment: .leading, spacing: Esp.mini) {
            Text("Neto")
                .btRol(BtLetra.overline)
                .foregroundStyle(colores.acentoGlifo)
            Text(PromotorEstadoCuentaCalculo.importe(estado.neto))
                .btRol(BtLetra.money)
                .foregroundStyle(colores.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text("\(Formato.entero(estado.boletosVendidos)) boletos vendidos · venta bruta \(PromotorEstadoCuentaCalculo.importe(estado.bruto))")
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
            if estado.cortesias > 0 {
                Text("Además, \(Formato.entero(estado.cortesias)) \(estado.cortesias == 1 ? "cortesía" : "cortesías") sin cobro")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(colores.text3)
            }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.lg, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.lg, style: .continuous).stroke(colores.hairline, lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    /// De la venta bruta al neto: cada concepto con su signo.
    @ViewBuilder private var desglose: some View {
        let suman: [PromotorEstadoRenglon] = PromotorEstadoCuentaCalculo.queSuman(estado)
        if !suman.isEmpty {
            GrupoBT(titulo: "De la venta al neto", filas: filasDelDesglose(suman))
        }
    }

    private func filasDelDesglose(_ suman: [PromotorEstadoRenglon]) -> [DatosFila] {
        var filas: [DatosFila] = []
        var bruta = DatosFila(titulo: "Venta bruta")
        bruta.valor = PromotorEstadoCuentaCalculo.importe(estado.bruto)
        bruta.valorDestacado = true
        bruta.chevron = false
        filas.append(bruta)
        for renglon in suman {
            filas.append(fila(renglon))
        }
        var totalNeto = DatosFila(titulo: "Neto")
        totalNeto.valor = PromotorEstadoCuentaCalculo.importe(estado.neto)
        totalNeto.valorDestacado = true
        totalNeto.chevron = false
        filas.append(totalNeto)
        return filas
    }

    private func fila(_ renglon: PromotorEstadoRenglon) -> DatosFila {
        var d = DatosFila(titulo: renglon.etiqueta)
        d.valor = PromotorEstadoCuentaCalculo.importe(renglon.importe)
        d.valorDestacado = true
        d.subtitulo = renglon.detalle
        d.subtituloCompleto = true
        d.chevron = false
        return d
    }

    @ViewBuilder private var informativos: some View {
        let info: [PromotorEstadoRenglon] = PromotorEstadoCuentaCalculo.informativos(estado)
        if !info.isEmpty {
            GrupoBT(titulo: "Solo informativo (no cambia el neto)", filas: info.map { (r: PromotorEstadoRenglon) -> DatosFila in
                fila(r)
            })
        }
    }

    @ViewBuilder private var zonas: some View {
        let top: [PromotorEstadoZona] = PromotorEstadoCuentaCalculo.zonasTop(estado)
        if !top.isEmpty {
            GrupoBT(titulo: "Las zonas que más dejaron", filas: top.map { (z: PromotorEstadoZona) -> DatosFila in
                var d = DatosFila(titulo: z.zona)
                d.subtitulo = z.boletos == 1 ? "1 boleto" : "\(Formato.entero(z.boletos)) boletos"
                d.valor = PromotorEstadoCuentaCalculo.importe(z.importe)
                d.valorDestacado = true
                d.chevron = false
                return d
            })
        }
    }

    private func textoDeReserva(_ reserva: PromotorReserva) -> String {
        let importe: String = PromotorEstadoCuentaCalculo.importe(reserva.importe)
        let libera: String = PromotorEstadoCuentaCalculo.fechaCorta(reserva.liberaEn)
        if libera.isEmpty { return "Hay \(importe) retenidos como reserva." }
        return "Hay \(importe) retenidos como reserva; se liberan el \(libera)."
    }
}
