import SwiftUI

// M-EVENTOS (iOS) · «Zonas y precios» de un evento ya creado. Gemelo de `HojaDeZonas` y `HojaDeUnaZona` de Android: la lista de
// zonas con su precio y lo vendido, y una hoja por zona para cambiar su nombre, su precio o pausar su venta. Los cupos y las zonas
// nuevas se manejan en el mapa del recinto, no aquí.

// MARK: La lista de zonas

@MainActor
struct AdminEvZonasHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    @State private var abierta: AdminEvZonaEditable? = nil

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alGuardar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alGuardar = alGuardar
    }

    private func fila(_ z: AdminEvZonaEditable) -> DatosFila {
        var alTocar: (() -> Void)? = nil
        if evento.sePuedeEditar {
            alTocar = { abierta = z }
        }
        return AdminEvEditarFilas.fila(
            z.nombre, icono: "ph_ticket", subtitulo: AdminEvEditarTexto.detalleDeZona(z),
            valor: Formato.pesos(z.precio), accion: alTocar)
    }

    private var filas: [DatosFila] {
        evento.zonas.map { (z: AdminEvZonaEditable) -> DatosFila in fila(z) }
    }

    var body: some View {
        AdminHojaMarco(titulo: "Zonas y precios", subtitulo: evento.titulo) {
            if evento.zonas.isEmpty {
                AdminV2Aviso(
                    texto: "Este evento todavía no tiene zonas. Se crean al armar el evento o desde el mapa del recinto.",
                    tipo: .info)
            } else {
                if evento.sePuedeEditar {
                    AdminV2Aviso(
                        texto: "Toca una zona para cambiar su nombre, su precio o pausar su venta.", tipo: .info)
                }
                GrupoBT(filas: filas)
            }
            AdminV2Aviso(
                texto: "Para agregar zonas nuevas o cambiar sus cupos usa el mapa del recinto.", tipo: .info,
                icono: "ph_map_trifold")
        }
        .sheet(item: $abierta) { (z: AdminEvZonaEditable) in
            AdminEvSecZonaHoja(
                eventoId: evento.id, esBorrador: evento.esBorrador, zona: z, servicio: servicio,
                alGuardar: {
                    abierta = nil
                    alGuardar()
                })
        }
    }
}

// MARK: Una zona

@MainActor
struct AdminEvSecZonaHoja: View {
    let eventoId: String
    let esBorrador: Bool
    let zona: AdminEvZonaEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var z: AdminEvZonaParaGuardar
    @State private var intento: Bool = false
    @State private var confirmando: Bool = false
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()

    init(
        eventoId: String, esBorrador: Bool, zona: AdminEvZonaEditable, servicio: AdminEventosServicio,
        alGuardar: @escaping () -> Void
    ) {
        self.eventoId = eventoId
        self.esBorrador = esBorrador
        self.zona = zona
        self.servicio = servicio
        self.alGuardar = alGuardar
        self._z = State(initialValue: AdminEvEdicion.zonaParaEditar(zona))
    }

    private var falta: String? { AdminEvEdicion.faltaDeZona(z) }

    private var nombreVacio: Bool {
        z.nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var faltaDelNombre: String? {
        if intento && nombreVacio { return falta }
        return nil
    }

    private var faltaDelPrecio: String? {
        if intento && !nombreVacio { return falta }
        return nil
    }

    private var cambios: [String] { AdminEvEdicion.cambiosDeZona(actual: zona, z) }

    private var cuerpo: [String: Any] { AdminEvEdicion.cuerpoDeZona(actual: zona, z) }

    private var cambiaElPrecio: Bool {
        guard let nuevo = AdminEvNumero.leer(z.precio) else { return false }
        return nuevo != zona.precio
    }

    private var subtitulo: String {
        "\(Formato.entero(zona.vendidos)) vendidos · \(Formato.entero(zona.restantes)) disponibles"
    }

    private var avisoDeVendidos: String? {
        if zona.vendidos > 0 && cambiaElPrecio {
            return "Ya se vendieron \(Formato.entero(zona.vendidos)): esos boletos conservan el precio con el que se compraron."
        }
        return nil
    }

    /// En un evento que ya se publicó, mover un precio o pausar una zona le cambia la compra a la gente: se pregunta antes.
    private var pideConfirmar: Bool {
        if esBorrador { return false }
        let pausa: Bool = zona.aLaVenta && !z.aLaVenta
        return cambiaElPrecio || pausa
    }

    private var mensajeDeConfirmar: String {
        var partes: [String] = cambios
        if let aviso = avisoDeVendidos { partes.append(aviso) }
        partes.append("Lo ve la gente al momento.")
        return partes.joined(separator: "\n")
    }

    var body: some View {
        AdminEvEditarHojaMarco(titulo: zona.nombre, subtitulo: subtitulo, accion: accion, alGuardar: { pedirGuardar() }) {
            CampoBT(titulo: "Nombre", texto: $z.nombre, error: faltaDelNombre)
            CampoBT(
                titulo: "Precio (MXN)", texto: $z.precio, teclado: .decimalPad, error: faltaDelPrecio, prefijo: "$")
            AdminEvFilaConInterruptor(
                titulo: "A la venta",
                subtitulo: z.aLaVenta ? "Se puede comprar" : "En pausa: nadie la puede comprar",
                valor: $z.aLaVenta)
            if !cambios.isEmpty {
                resumenDeCambios
            }
        }
        .hojaConfirmacion(
            $confirmando,
            titulo: "¿Guardar los cambios de «\(zona.nombre)»?",
            mensaje: mensajeDeConfirmar,
            textoAccion: "Sí, guardar"
        ) {
            guardar()
        }
    }

    private var resumenDeCambios: some View {
        AdminEvTarjeta(titulo: "Vas a cambiar") {
            VStack(alignment: .leading, spacing: Esp.s) {
                ForEach(Array(cambios.enumerated()), id: \.offset) { (par: (offset: Int, element: String)) in
                    Text("• \(par.element)")
                        .btRol(BtLetra.body)
                        .foregroundStyle(piel.bt.text1)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let aviso = avisoDeVendidos {
                    Text(aviso)
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(piel.bt.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func pedirGuardar() {
        intento = true
        if falta != nil {
            accion.error = "Revisa lo que está marcado en rojo."
            return
        }
        accion.limpiar()
        if cuerpo.isEmpty {
            cerrar()
            return
        }
        if pideConfirmar {
            confirmando = true
        } else {
            guardar()
        }
    }

    private func guardar() {
        let enviar: [String: Any] = cuerpo
        if enviar.isEmpty { return }
        Task {
            let bien: Bool = await accion.correr {
                try await servicio.guardarZona(eventoId: eventoId, zonaId: zona.id, enviar)
            }
            if bien { alGuardar() }
        }
    }
}
