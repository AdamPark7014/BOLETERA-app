import SwiftUI

/// «Ajustes de la caja» (Perfil de la taquilla, solo para quien gerencia): cuánta diferencia de efectivo pide el PIN de gerente al
/// cerrar la caja, cuántas horas se sigue ofreciendo una función que ya empezó, y el PIN de gerente.
///
/// Se lee lo que hay al abrir y se guarda con un botón; el PIN va en su propio bloque (cambiarlo exige el actual). Las impresoras
/// USB y las listas sin red de la web no aplican al teléfono. Identificadores: `taquilla.ajustes.guardar`, `.pin-guardar`, `.cerrar`.
@MainActor
struct TaquillaAjustesCajaHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let servicio: TaquillaServicio?
    let organizacionId: String
    let rol: String?

    @State private var cargando = true
    @State private var falloDeCarga: String? = nil
    @State private var umbral = ""
    @State private var horas = ""
    @State private var guardando = false
    @State private var avisoAjustes: String? = nil
    @State private var ajustesGuardados = false

    @State private var pinActual = ""
    @State private var pinNuevo = ""
    @State private var cambiandoPin = false
    @State private var avisoPin: String? = nil
    @State private var pinCambiado = false

    private var errorDeUmbral: String? {
        if umbral.isEmpty || TaquillaAjustesReglas.umbral(umbral) != nil { return nil }
        return "Escribe un monto en pesos, por ejemplo 50."
    }

    private var errorDeHoras: String? {
        if horas.isEmpty || TaquillaAjustesReglas.horas(horas) != nil { return nil }
        return "Escribe de 1 a 168 horas."
    }

    private var puedeGuardar: Bool {
        return TaquillaAjustesReglas.umbral(umbral) != nil && TaquillaAjustesReglas.horas(horas) != nil && !guardando
    }

    private var errorDePin: String? {
        if pinNuevo.isEmpty || TaquillaAjustesReglas.pinValido(pinNuevo) { return nil }
        return "El PIN lleva de 4 a 8 números."
    }

    private var puedeCambiarElPin: Bool {
        return TaquillaAjustesReglas.pinValido(pinNuevo) && !cambiandoPin
    }

    var body: some View {
        let colores: BtColores = piel.bt
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: BtEspacio.s5) {
                    Text("Ajustes de la caja")
                        .v4Rol(BtLetra.headline)
                        .foregroundStyle(colores.text1)
                        .accessibilityAddTraits(.isHeader)
                    if cargando {
                        EstadoCargandoView(texto: "Leyendo los ajustes…")
                    } else if let falloDeCarga {
                        EstadoErrorView(mensaje: falloDeCarga) { Task { await cargar() } }
                    } else {
                        bloqueDeCaja(colores)
                    }
                    if TaquillaAjustesReglas.puedeCambiarPin(rol: rol) {
                        bloqueDelPin(colores)
                    }
                    TaquillaMarcaDeFin()
                }
                .padding(BtEspacio.margen)
                .frame(maxWidth: 560, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .desplazaAlAbrirElTeclado(proxy)
        }
        .background(colores.canvas.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                TaquillaBotonCancelar(titulo: "Listo") { cerrar() }
                    .accessibilityIdentifier("taquilla.ajustes.cerrar")
            }
        }
        .interactiveDismissDisabled(guardando || cambiandoPin)
        .task { await cargar() }
    }

    // MARK: Caja

    private func bloqueDeCaja(_ colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s4) {
            CampoBT(
                titulo: "Diferencia que pide el PIN de gerente (pesos)", texto: $umbral, marcador: "50", teclado: .decimalPad,
                mayusculas: .never, corregir: false, error: errorDeUmbral,
                ayuda: "Al cerrar la caja, si lo contado se aparta de lo esperado por más que esto, el cierre pide el PIN.",
                tamanoAyuda: 16, tamano: 17
            )
            CampoBT(
                titulo: "Horas que se ofrece una función que ya empezó", texto: $horas, marcador: "12", teclado: .numberPad,
                mayusculas: .never, corregir: false, error: errorDeHoras,
                ayuda: "De 1 a 168. Pasado ese tiempo, la función deja de salir en Vender.",
                tamanoAyuda: 16, tamano: 17
            )
            if let avisoAjustes {
                BannerAviso(texto: avisoAjustes, tipo: .error, tamano: 16)
            }
            if ajustesGuardados {
                BannerAviso(texto: "Ajustes guardados.", tipo: .exito, tamano: 16)
            }
            BotonBT(
                titulo: "Guardar los ajustes", estilo: .primario, icono: "ph_check_circle", cargando: guardando,
                alto: BtTamano.botonQuiosco
            ) {
                Task { await guardar() }
            }
            .disabled(!puedeGuardar)
            .accessibilityIdentifier("taquilla.ajustes.guardar")
        }
    }

    // MARK: PIN de gerente

    private func bloqueDelPin(_ colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s4) {
            Text("PIN de gerente")
                .v4Rol(BtLetra.subhead)
                .foregroundStyle(colores.text2)
                .accessibilityAddTraits(.isHeader)
            Text("Lo piden las cortesías, los códigos, los retiros, anular una venta y cambiar boletos. Si ya hay uno, escribe el actual.")
                .v4Rol(BtLetra.body)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
            CampoBT(
                titulo: "PIN actual (si ya hay uno)", texto: $pinActual, marcador: "PIN actual", teclado: .numberPad,
                mayusculas: .never, corregir: false, segura: true, tamano: 17
            )
            CampoBT(
                titulo: "PIN nuevo", texto: $pinNuevo, marcador: "De 4 a 8 números", teclado: .numberPad,
                mayusculas: .never, corregir: false, error: errorDePin, segura: true, tamano: 17
            )
            if let avisoPin {
                BannerAviso(texto: avisoPin, tipo: .error, tamano: 16)
            }
            if pinCambiado {
                BannerAviso(texto: "PIN cambiado. Dáselo solo a quien gerencia.", tipo: .exito, tamano: 16)
            }
            BotonBT(
                titulo: "Cambiar el PIN", estilo: .secundario, icono: "ph_lock", cargando: cambiandoPin,
                alto: BtTamano.botonQuiosco
            ) {
                Task { await cambiarPin() }
            }
            .disabled(!puedeCambiarElPin)
            .accessibilityIdentifier("taquilla.ajustes.pin-guardar")
        }
    }

    // MARK: Acciones

    private func cargar() async {
        guard let servicio else {
            cargando = false
            falloDeCarga = "No hay una sesión de taquilla abierta."
            return
        }
        cargando = true
        falloDeCarga = nil
        do {
            let ajustes: TaquillaAjustesCaja = try await servicio.ajustesDeCaja()
            umbral = TaquillaAjustesReglas.textoDeUmbral(ajustes.umbral)
            horas = String(ajustes.horas)
            cargando = false
        } catch {
            if esCancelacion(error) { return }
            cargando = false
            falloDeCarga = mensajeDe(error)
        }
    }

    private func guardar() async {
        guard let servicio, let monto = TaquillaAjustesReglas.umbral(umbral), let horasValidas = TaquillaAjustesReglas.horas(horas) else {
            return
        }
        guardando = true
        avisoAjustes = nil
        ajustesGuardados = false
        defer { guardando = false }
        do {
            let guardado: TaquillaAjustesCaja = try await servicio.guardarAjustesDeCaja(umbral: monto, horas: horasValidas)
            umbral = TaquillaAjustesReglas.textoDeUmbral(guardado.umbral)
            horas = String(guardado.horas)
            ajustesGuardados = true
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            avisoAjustes = TaquillaAjustesReglas.aviso(error)
        }
    }

    private func cambiarPin() async {
        guard let servicio, TaquillaAjustesReglas.pinValido(pinNuevo), !organizacionId.isEmpty else { return }
        cambiandoPin = true
        avisoPin = nil
        pinCambiado = false
        defer { cambiandoPin = false }
        do {
            try await servicio.cambiarPinDeGerente(organizacionId: organizacionId, pin: pinNuevo, pinActual: pinActual)
            pinActual = ""
            pinNuevo = ""
            pinCambiado = true
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            avisoPin = TaquillaAjustesReglas.aviso(error)
        }
    }
}
