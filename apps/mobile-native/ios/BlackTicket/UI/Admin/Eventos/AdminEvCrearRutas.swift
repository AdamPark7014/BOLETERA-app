import SwiftUI
import UIKit

// M-EVENTOS (iOS) · Crear evento: las pantallas de los caminos. Elegir cómo armarlo, crear con IA (frase dictada o escrita, y a
// veces el cartel) y la pantalla final «Evento creado». La revisión del borrador y el paso a paso están en `AdminEvCrearFlujos`.

// MARK: Elegir el camino

@MainActor
struct AdminEvCrearElegir: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let alAtras: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        AdminEvCrearPantalla(
            titulo: "Crear evento", subtitulo: "¿Cómo lo quieres armar?", senalDeSubir: modelo.subirPantalla, alAtras: alAtras
        ) {
            AdminEvCrearOpcion(
                icono: "ph_sparkle", titulo: "Con IA", etiqueta: "Lo más rápido",
                detalle: "Escribe o dicta el evento en una frase, o sube el cartel. La IA arma el borrador y tú solo lo revisas.",
                destacada: true
            ) { modelo.elegirIA() }
            AdminEvCrearOpcion(
                icono: "ph_list_bullets", titulo: "Paso a paso", etiqueta: nil,
                detalle: "Cuatro pasos cortos: datos, fecha y recinto, zonas y precios, y listo.",
                destacada: false
            ) { modelo.elegirAMano() }
            Text("Siempre se crea como borrador: nadie lo ve hasta que lo publiques.")
                .font(BtFuente.calloutMedium)
                .foregroundStyle(colores.text3)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Una de las dos tarjetas grandes de la primera pantalla. Toda la tarjeta es el botón.
struct AdminEvCrearOpcion: View {
    @Environment(\.piel) private var piel
    let icono: String
    let titulo: String
    let etiqueta: String?
    let detalle: String
    let destacada: Bool
    let accion: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        let fondoDelIcono: Color = destacada ? colores.goldWash : colores.surface3
        let tintaDelIcono: Color = destacada ? colores.goldText : colores.text2
        let bordeDeLaTarjeta: Color = destacada ? colores.gold : colores.hairline
        Button(action: accion) {
            HStack(alignment: .top, spacing: Esp.m) {
                IconoBT(icono, tam: 24)
                    .foregroundStyle(tintaDelIcono)
                    .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                    .background(fondoDelIcono, in: Circle())
                VStack(alignment: .leading, spacing: Esp.s) {
                    HStack(spacing: Esp.s) {
                        Text(titulo)
                            .btRol(BtLetra.headline)
                            .foregroundStyle(colores.text1)
                            .fixedSize(horizontal: false, vertical: true)
                        if let etiqueta {
                            Text(etiqueta)
                                .font(BtFuente.captionSemibold)
                                .foregroundStyle(colores.goldText)
                                .padding(.horizontal, Esp.s)
                                .padding(.vertical, 4)
                                .background(colores.goldWash, in: Capsule())
                        }
                    }
                    Text(detalle)
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                IconoBT("ph_caret_right", tam: 16)
                    .foregroundStyle(colores.text3)
                    .padding(.top, Esp.s)
            }
            .padding(Esp.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(colores.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
                    .stroke(bordeDeLaTarjeta, lineWidth: destacada ? 1.5 : 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

// MARK: Crear con IA

@MainActor
struct AdminEvCrearIA: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let alAtras: () -> Void
    @State private var dictado: DictadoVoz = DictadoVoz()

    private var avisoDelDictado: String? {
        switch dictado.estado {
        case .sinPermiso(let mensaje): return mensaje
        case .noDisponible(let mensaje): return mensaje
        case .inactivo: return nil
        case .escuchando: return nil
        }
    }

    /// Dictar suma lo que se diga a lo que ya estaba escrito; tocar otra vez para parar.
    private func alternarDictado() {
        if dictado.escuchando {
            dictado.parar()
            return
        }
        dictado.olvidarAviso()
        let base: String = modelo.textoIa
        let destino: AdminEvCrearModelo = modelo
        Task {
            await dictado.empezar { (dicho: String) in
                destino.textoIa = AdminEvCrearReglas.unirDictado(base: base, dicho: dicho)
            }
        }
    }

    private func pedir() {
        dictado.parar()
        modelo.pedirBorrador(api: api)
    }

    var body: some View {
        AdminEvCrearPantalla(
            titulo: "Crear con IA", subtitulo: "Cuéntame el evento", senalDeSubir: modelo.subirPantalla, alAtras: alAtras
        ) {
            avisosDeArriba
            formulario
                .disabled(modelo.pensando)
        } pie: {
            BotonBT(titulo: "Armar borrador", icono: "ph_sparkle", cargando: modelo.pensando) {
                pedir()
            }
        }
        .onDisappear { dictado.parar() }
    }

    @ViewBuilder private var avisosDeArriba: some View {
        if modelo.pensando {
            tarjetaPensando
        }
        if let error = modelo.errorIa {
            AdminV2Aviso(texto: error, tipo: .error)
            BotonBT(titulo: "Mejor paso a paso", estilo: .texto, icono: "ph_list_bullets") {
                modelo.elegirAMano()
            }
        }
        if let aviso = modelo.avisoLocal {
            AdminV2Aviso(texto: aviso, tipo: .aviso)
        }
    }

    private var formulario: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            AdminEvTextoLargo(
                titulo: "Tu frase", texto: modelo.enlaceDelTexto,
                ayuda: "Di el artista o el nombre, el día, el recinto y los precios. Lo que no digas lo pregunto después.",
                lineasMinimas: 5, lineasMaximas: 12, maximoDeLetras: AdminEvCrearReglas.maximoDeLetrasIA)
            BotonBT(
                titulo: dictado.escuchando ? "Parar de dictar" : "Dictar", estilo: .secundario, icono: "ph_microphone",
                peligro: dictado.escuchando
            ) {
                alternarDictado()
            }
            if dictado.escuchando {
                AdminV2Aviso(texto: "Te escucho… toca «Parar de dictar» cuando termines.", tipo: .info, icono: "ph_microphone")
            }
            if let avisoDelDictado {
                AdminV2Aviso(texto: avisoDelDictado, tipo: .aviso)
            }
            if modelo.textoIa.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                BotonBT(titulo: "Probar con un ejemplo", estilo: .texto, icono: "ph_sparkle") {
                    modelo.textoIa = AdminEvCrearReglas.ejemploParaIA
                }
            }
            AdminEvCampoCartel(
                titulo: "Cartel (opcional)",
                ayuda: modelo.cartel == nil
                    ? "Súbelo y la IA lo lee; queda como el arte del evento."
                    : "Cartel listo. La IA lo lee y queda como el arte del evento.",
                imagen: modelo.enlaceDelCartel, vista: modelo.enlaceDeLaVista, textoDelBoton: "Subir cartel")
        }
    }

    /// Mientras la IA piensa (10 a 20 segundos): qué pasa, cuánto va y cómo cancelar.
    private var tarjetaPensando: some View {
        let colores: BtColores = piel.bt
        return VStack(alignment: .leading, spacing: Esp.s) {
            HStack(alignment: .top, spacing: Esp.m) {
                ProgressView().tint(colores.gold)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Armando tu borrador…")
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                    Text("La IA tarda entre 10 y 20 segundos. No cierres esta pantalla.")
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            tiempoTranscurrido
            BotonBT(titulo: "Cancelar", estilo: .texto) {
                modelo.cancelarIa()
            }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.gold, lineWidth: 1))
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder private var tiempoTranscurrido: some View {
        if let inicio = modelo.inicioPensando {
            TimelineView(.periodic(from: inicio, by: 1)) { contexto in
                let segundos: Int = max(0, Int(contexto.date.timeIntervalSince(inicio)))
                let texto: String = segundos >= 30
                    ? "Va \(segundos) s. Está tardando más de lo normal: puedes esperar o cancelar y armarlo paso a paso."
                    : "Van \(segundos) s"
                Text(texto)
                    .font(BtFuente.captionSemibold)
                    .foregroundStyle(piel.bt.text3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

// MARK: Evento creado

@MainActor
struct AdminEvCrearListo: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let alAbrir: (String) -> Void
    let alCerrar: () -> Void
    @State private var armandoArte: Bool = false

    private var fechaDelEvento: String {
        if let e = modelo.eventoCreado {
            let texto: String = AdminEvFecha.etiqueta(e.inicioLocal)
            if !texto.isEmpty { return texto }
        }
        return AdminEvFecha.etiqueta(modelo.borrador.inicio)
    }

    private var recintoDelEvento: String {
        if let e = modelo.eventoCreado, !e.recintoNombre.isEmpty { return e.recintoNombre }
        if let r = modelo.recintoElegido { return r.nombre }
        return modelo.borrador.recintoTexto
    }

    /// Sin cartel subido y sin arte armado todavía: lo que sigue es armar el arte.
    private var sinArte: Bool {
        modelo.cartel == nil && modelo.resultadoArte?.bien != true
    }

    var body: some View {
        let hecho: AdminEvCreado? = modelo.creado
        AdminEvCrearPantalla(
            titulo: "Evento creado", subtitulo: "Quedó como borrador", senalDeSubir: modelo.subirPantalla, alAtras: alCerrar
        ) {
            if let hecho {
                resumen(hecho)
            }
        } pie: {
            if let hecho, !hecho.id.isEmpty {
                botones(id: hecho.id)
            } else {
                BotonBT(titulo: "Cerrar", estilo: .secundario) { alCerrar() }
            }
        }
        .task { await modelo.cargarCreado(api: api) }
        .sheet(isPresented: $armandoArte) {
            hojaDelArte
        }
    }

    @ViewBuilder private func resumen(_ hecho: AdminEvCreado) -> some View {
        let colores: BtColores = piel.bt
        AdminEvTarjeta(titulo: modelo.tituloCreado) {
            HStack(alignment: .top, spacing: Esp.m) {
                AdminCartel(id: hecho.id, titulo: modelo.tituloCreado, imagen: modelo.eventoCreado?.imagen, ancho: 72)
                VStack(alignment: .leading, spacing: Esp.mini) {
                    if !fechaDelEvento.isEmpty {
                        Text(fechaDelEvento)
                            .font(BtFuente.calloutSemibold)
                            .foregroundStyle(colores.text1)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if !recintoDelEvento.isEmpty {
                        Text(recintoDelEvento)
                            .font(BtFuente.calloutMedium)
                            .foregroundStyle(colores.text2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        if let funciones = AdminEvCrearReglas.textoDeLasFunciones(hecho.funciones) {
            AdminV2Aviso(texto: funciones, tipo: .exito)
        }
        AdminEvBorradorAvisos(avisos: hecho.avisos)
        resultadoDelArte
        Text("Falta publicarlo para que la gente lo vea y compre. Ábrelo para revisar que no falte nada y publicarlo.")
            .font(BtFuente.calloutMedium)
            .foregroundStyle(colores.text2)
            .fixedSize(horizontal: false, vertical: true)
        BotonBT(titulo: "Crear otro evento", estilo: .texto, icono: "ph_plus") {
            modelo.empezarDeNuevo()
        }
    }

    @ViewBuilder private var resultadoDelArte: some View {
        if let r = modelo.resultadoArte {
            if r.bien && r.avisos.isEmpty {
                AdminV2Aviso(texto: "Listo: el arte quedó armado.", tipo: .exito)
            } else {
                AdminEvBorradorAvisos(avisos: AdminEvCrearReglas.avisosDelArte(r))
            }
        }
    }

    /// Lo principal depende de cómo quedó el arte: sin arte, armarlo; con arte, abrir el evento para publicarlo.
    @ViewBuilder private func botones(id: String) -> some View {
        if sinArte {
            BotonBT(titulo: "Armar el arte", icono: "ph_sparkle") { armandoArte = true }
            AdminEvCrearDosBotones {
                BotonBT(titulo: "Abrir el evento", estilo: .secundario, icono: "ph_ticket") { alAbrir(id) }
            } segundo: {
                BotonBT(titulo: "Cerrar", estilo: .texto) { alCerrar() }
            }
        } else {
            BotonBT(titulo: "Abrir el evento", icono: "ph_ticket") { alAbrir(id) }
            AdminEvCrearDosBotones {
                BotonBT(titulo: "Armar el arte", estilo: .secundario, icono: "ph_sparkle") { armandoArte = true }
            } segundo: {
                BotonBT(titulo: "Cerrar", estilo: .texto) { alCerrar() }
            }
        }
    }

    @ViewBuilder private var hojaDelArte: some View {
        if let hecho = modelo.creado {
            AdminEvArteHoja(
                eventoId: hecho.id, titulo: modelo.tituloCreado, servicio: modelo.servicio(api),
                alTerminar: { (resultado: AdminEvResultadoPoster) in
                    // La hoja se queda abierta con su «Listo»: aquí solo se guarda lo que contestó y se vuelve a leer el evento.
                    modelo.resultadoArte = resultado
                    Task { await modelo.cargarCreado(api: api) }
                })
        }
    }
}
