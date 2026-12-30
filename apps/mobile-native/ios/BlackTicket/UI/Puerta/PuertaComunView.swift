import SwiftUI

/// Colores de la PUERTA que no salen de la piel: uno propio por pestaña (nunca grises), los del marco de la cámara y
/// los del veredicto. Son los mismos de Android (`ui/puerta/PuertaApp.kt`, `PuertaEscaner.kt`, `PuertaPantallas.kt`).
enum ColoresPuerta {
    static let escanear = Color(hex: 0x4ADE80)
    static let enVivo = Color(hex: 0x7FC4FF)
    static let buscar = Color(hex: 0xF2B54A)
    static let perfil = ColorModulo.morado

    static let marcoNeutro = Color.white
    static let marcoPase = Color(hex: 0x4ADE80)
    static let marcoRechazo = Color(hex: 0xFF6B6B)
    static let marcoAviso = Color(hex: 0xFFB347)

    /// Fondos del veredicto: oscuros a propósito para que la letra blanca pase 7:1 (se lee de lejos y con sol).
    static let fondoPase = Color(hex: 0x0B5A29)
    static let fondoRechazo = Color(hex: 0x9B1111)
    static let fondoAviso = Color(hex: 0x8A3D06)
    /// PU6-03: el pase que se dejó pasar SIN poder confirmarlo («PASA SIN CONFIRMAR»): verde oliva, ni el verde pleno de PASE ni
    /// el café de «REPITE EL ESCANEO». Blanco sobre 0x3F5B12: 7.7:1.
    static let fondoSinConfirmar = Color(hex: SinSenalPuerta.fondoSinConfirmar)
    /// PU4-02: el modo Salida era café (0x8A3D06), el mismo fondo del veredicto de aviso y de «Sin señal»: en la puerta, con
    /// prisa, un veredicto café se confundía con el color del modo. Salida es azul y el café queda solo para avisos.
    /// Blanco sobre 0x1D4F8C: contraste de 8.6:1.
    static let fondoSalida = Color(hex: 0x1D4F8C)

    /// 21-12-2026 (Adam, vía coordinación): UN SOLO verde. Entrada ya no es el verde azulado de la ronda 7 (0A5C66): es el verde de
    /// «PASE» del sistema (`BtVeredicto.pase`), y con él la letra va NEGRA (9.2:1), como en el veredicto.
    static let fondoEntrada = BtVeredicto.pase.fondo

    /// El fondo del modo (la banda y el botón de la hoja): verde de PASE en Entrada, azul en Salida; nunca el color de un
    /// veredicto de rechazo ni de aviso.
    static func fondo(de modo: ModoPuerta) -> Color {
        modo == .entrada ? fondoEntrada : fondoSalida
    }

    /// La letra que va sobre `fondo(de:)`: negra sobre el verde, blanca sobre el azul.
    static func letra(de modo: ModoPuerta) -> Color {
        modo == .entrada ? BtVeredicto.pase.letra : Color.white
    }

    /// El color de un tono de veredicto, para chips y renglones sobre fondo oscuro (nunca solo color: llevan palabra).
    static func color(_ tono: TonoVeredicto) -> Color {
        switch tono {
        case .verde: return escanear
        case .ambar: return marcoAviso
        case .rojo: return marcoRechazo
        }
    }

    /// El mismo tono como LETRA sobre el fondo de la piel: en Marfil los claros de arriba (verde menta, naranja) no se leen sobre blanco.
    static func letra(_ tono: TonoVeredicto, _ piel: Piel) -> Color {
        if piel.oscura { return color(tono) }
        switch tono {
        case .verde: return piel.v4.ok
        case .ambar: return piel.v4.warn
        case .rojo: return piel.v4.bad
        }
    }

    /// Los mismos tres tonos, claros: el destello de pantalla completa.
    static let destelloPase = Color(hex: 0x4ADE80)
    static let destelloRechazo = Color(hex: 0xFF4D4D)
    static let destelloAviso = Color(hex: 0xFFB347)
}

// MARK: Medidas

/// Medidas de la puerta que comparten sus cuatro pestañas.
enum MedidasPuerta {
    /// UNA sola columna para Escanear (lista de funciones), En vivo, Buscar y Perfil: título y contenido empiezan en la
    /// misma x en todas las pestañas del iPad (PU-15). Es el ancho del perfil de equipo (640).
    static let columna: CGFloat = MedidasEquipo.perfilMax
    /// Columna de controles del escáner con el teléfono acostado.
    static let columnaLateral: CGFloat = 300
    /// Columna derecha del escáner en iPad (controles + «Esta sesión»).
    static let columnaIpad: CGFloat = 400
    /// Lado máximo del visor en iPad: grande, pero con aire alrededor.
    static let visorIpad: CGFloat = 760
}

extension View {
    /// Centra el contenido en la columna única de la puerta.
    func columnaPuerta() -> some View {
        columnaCentrada(maximo: MedidasPuerta.columna)
    }
}

// MARK: Función elegida

/// Franja con la función de esta puerta. Tocarla NO saca a la lista de golpe: primero pide confirmar
/// («¿Cambiar de función?»), porque cambiarla sin querer con la fila delante no es poca cosa.
@MainActor
struct BarraFuncionPuerta: View {
    let modelo: PuertaModelo
    var sobreCamara = false
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra
    @Environment(\.puertaSobreImagen) private var sobreImagen

    /// Vidrio oscuro solo si de verdad hay cámara debajo; sin ella, la tarjeta de la piel.
    private var envidriada: Bool { sobreCamara && sobreImagen }

    private var titulo: String {
        if let funcion = modelo.funcionActual { return funcion.titulo }
        if modelo.funciones.estaCargando { return "Cargando función…" }
        // Sin señal al abrir la app la lista de funciones no llega, pero la función elegida sigue guardada.
        return modelo.eventoId != nil ? "Función elegida" : "Elegir función"
    }

    /// Con letra grande el nombre baja a dos renglones y se quitan la fecha y la sede: el nombre completo se lee.
    private var escalaDeLetra: CGFloat { Adaptable.escalaDeLetra(tamanoDeLetra) }
    private var detalle: String {
        ReglasFuncion.conDetalle(escalaDeLetra: escalaDeLetra) ? (modelo.funcionActual?.detalle ?? "") : ""
    }

    /// Sistema v4: sobre la cámara es vidrio oscuro; en las demás pestañas, tarjeta de la piel.
    private var colores: V4Colores {
        envidriada ? V4Paleta.noche : piel.v4
    }

    var body: some View {
        let c: V4Colores = colores
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        Button {
            modelo.confirmandoCambioFuncion = true
        } label: {
            HStack(spacing: Esp.s + 2) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(Font.custom(V4Fuente.anchoSemibold, size: 18, relativeTo: .headline))
                        .foregroundStyle(c.tx)
                        .lineLimit(ReglasFuncion.lineasDeNombre(escalaDeLetra: escalaDeLetra))
                        .truncationMode(.tail)
                        // Sin esto, en una pantalla con más contenido del que cabe, la pila le quitaba un renglón al nombre
                        // («Función de…», letra máxima): el nombre pide su alto completo y lo que se achica es el visor.
                        .fixedSize(horizontal: false, vertical: true)
                    if !detalle.isEmpty {
                        // Hasta tres renglones: la fecha y la sede se leen completas, sin «Aren…» (PU-21). En la columna
                        // angosta del iPad el detalle ocupa tres y con dos salía «Arena Ci…».
                        if envidriada && !Adaptable.esLetraGrande(tamanoDeLetra) {
                            // Sobre la cámara la píldora son DOS renglones, como en la maqueta: el nombre y la fecha, la hora y la sede en uno
                            // (la sede se acorta con «…» si no cabe; el nombre completo de la función sí se lee entero).
                            Text(V4Hora.a24(PuertaFormatos.unificarHoras(detalle)))
                                .font(V4Rol.etiqueta.font)
                                .foregroundStyle(c.tx2)
                                .lineLimit(1)
                                .minimumScaleFactor(0.82)
                                .truncationMode(.tail)
                        } else {
                            TextoPorDatosPuerta(texto: V4Hora.a24(PuertaFormatos.unificarHoras(detalle)), lineasPorDato: 2)
                                .font(V4Rol.etiqueta.font)
                                .foregroundStyle(c.tx2)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                V4Glifo("caret-down", .negrita, tam: 18)
                    .foregroundStyle(c.tx2)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, 6)
            .frame(minHeight: 56)
            .background {
                if envidriada {
                    forma
                        .fill(.ultraThinMaterial)
                        .overlay(forma.fill(c.glass))
                        .overlay(forma.strokeBorder(c.glassLine, lineWidth: 1))
                } else {
                    forma.fill(c.card).v4Sombra(1, radio: V4Radio.lg, c)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Función: \(titulo). Toca para cambiarla.")
    }
}

// MARK: Entrada o salida

/// Control segmentado v4 de Entrada y Salida: pista de vidrio (sobre la cámara) o hueco liso, y la opción activa como pastilla de tarjeta
/// que se desliza. Va abajo, junto al pulgar, en la pestaña de escanear. Cada opción mide 52 pt de alto.
@MainActor
struct SelectorModoPuerta: View {
    let modelo: PuertaModelo
    var sobreCamara = false
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra
    @Environment(\.puertaSobreImagen) private var sobreImagen
    @Namespace private var espacio

    /// Vidrio oscuro solo si de verdad hay cámara debajo; sin ella, el hueco liso de la piel.
    private var envidriada: Bool { sobreCamara && sobreImagen }

    private var colores: V4Colores {
        envidriada ? V4Paleta.noche : piel.v4
    }

    var body: some View {
        let c: V4Colores = colores
        HStack(spacing: 0) {
            ForEach(ModoPuerta.allCases) { modo in
                opcion(modo, c)
            }
        }
        .padding(3)
        .background {
            if envidriada {
                Capsule(style: .continuous)
                    .fill(.ultraThinMaterial)
                    .overlay(Capsule(style: .continuous).fill(c.glass))
                    .overlay(Capsule(style: .continuous).strokeBorder(c.glassLine, lineWidth: 1))
            } else {
                Capsule(style: .continuous).fill(c.bg2)
            }
        }
    }

    private func palabraDeOpcion(_ modo: ModoPuerta, _ c: V4Colores, activo: Bool) -> some View {
        Text(modo.etiqueta)
            .font(Font.custom(activo ? V4Fuente.semibold : V4Fuente.medium, size: 18, relativeTo: .body))
            .foregroundStyle(activo ? c.tx : c.tx2)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .padding(.horizontal, Esp.s)
    }

    private func opcion(_ modo: ModoPuerta, _ c: V4Colores) -> some View {
        let activo: Bool = modelo.modo == modo
        return Button {
            withAnimation(V4Mov.suave) { modelo.cambiarModo(modo) }
        } label: {
            palabraDeOpcion(modo, c, activo: activo)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background {
                    if activo {
                        Capsule(style: .continuous)
                            .fill(c.oscuro ? c.card2 : c.card)
                            .overlay(Capsule(style: .continuous).strokeBorder(c.line2, lineWidth: c.oscuro ? 1 : 0))
                            .matchedGeometryEffect(id: "pastilla", in: espacio)
                    }
                }
                .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(modo.etiqueta)
        .accessibilityHint(modo == .entrada ? "Registra a quien entra" : "Registra a quien sale")
        // PU5-05: id estable para el capturador y las pruebas: `puerta.modo.entrada` y `puerta.modo.salida`.
        .accessibilityIdentifier(PuertaIdentificadores.selectorDeModo(modo))
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

// MARK: Modo activo, en grande

/// El modo de ahora, GRANDE y con palabra: «ENTRADA» (verde) o «SALIDA» (ámbar). Va como cabecera del visor y en el
/// veredicto, para que quien está en la puerta sepa SIN buscar qué está registrando (PU-01/02/10). Nunca solo color:
/// lleva palabra e ícono.
@MainActor
struct BandaModoPuerta: View {
    let modo: ModoPuerta
    /// Más baja, para el teléfono acostado y para el veredicto.
    var compacta = false

    private var fondo: Color {
        ColoresPuerta.fondo(de: modo)
    }

    private var letra: Color {
        ColoresPuerta.letra(de: modo)
    }

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: modo.iconoDeModo)
                .font(.system(size: compacta ? 20 : 26, weight: .bold))
                .accessibilityHidden(true)
            Text(modo.palabraGrande)
                .font(Tipografia.texto(compacta ? 20 : 28, .bold))
                .lineLimit(1)
                .minimumScaleFactor(0.5)
        }
        .foregroundStyle(letra)
        .padding(.horizontal, Esp.m)
        .frame(maxWidth: .infinity, minHeight: compacta ? 40 : 52)
        .background(fondo, in: RoundedRectangle(cornerRadius: Radio.tarjeta - 4, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Radio.tarjeta - 4, style: .continuous)
                .stroke(letra.opacity(0.35), lineWidth: 1)
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Modo: \(modo.etiqueta)")
        .accessibilityIdentifier("puerta.modo.banda")
    }
}

// MARK: Banda de señal

/// La franja de estado de la lista sin señal: «Sin señal · validando en el teléfono», el avance de la descarga, los
/// escaneos por sincronizar. Sin nada que decir no ocupa lugar. Se ve en las tres pestañas.
@MainActor
struct BandaSinRedPuertaView: View {
    let modelo: PuertaModelo
    /// El aviso callado de las claves («La lista para trabajar sin señal se descarga el día del evento.») se dice UNA vez, en
    /// Escanear; En vivo, Buscar y Perfil no lo repiten (PU6-07).
    var conAvisoDeClaves = false
    @Environment(\.piel) var piel

    var body: some View {
        if let banda = modelo.banda {
            fila(banda)
        } else if conAvisoDeClaves, let aviso = modelo.avisoClaves {
            filaDeClaves(aviso)
        }
    }

    /// El aviso callado de por qué la lista bajó sin claves de firma. Solo se ve cuando no hay nada más urgente.
    private func filaDeClaves(_ aviso: String) -> some View {
        HStack(spacing: Esp.s) {
            Image(systemName: "info.circle")
                .font(.system(size: 16, weight: .regular))
                .foregroundStyle(piel.tintaSuave)
                .accessibilityHidden(true)
            Text(aviso)
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, Esp.m)
        .padding(.vertical, Esp.s)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
        // Del ancho del contenido, no de lado a lado: no queda pegada al riel ni a las tarjetas (PU3-09).
        .padding(.horizontal, Esp.margen)
        .accessibilityElement(children: .combine)
    }

    /// Sin señal dice lo mismo que el chip del encabezado («Sin señal · 3 por enviar»): un solo texto, no dos versiones.
    private func texto(_ banda: BandaSinRedPuerta) -> String {
        let aparato: String = TextosSalida.aparatoActual()
        guard !modelo.hayRed, let chip = modelo.chip else { return PuertaFormatos.delAparato(banda.texto, aparato: aparato) }
        let completo: String = modelo.lista.tieneLista ? chip.texto : chip.texto + ": no se puede validar"
        return PuertaFormatos.delAparato(completo, aparato: aparato)
    }

    private func color(_ banda: BandaSinRedPuerta) -> Color {
        switch banda {
        case .validandoEnTelefono, .porSincronizar: return ColoresPuerta.marcoAviso
        case .sinListaSinSenal, .conflictos: return ColoresPuerta.marcoRechazo
        case .descargando, .sincronizando: return ColoresPuerta.enVivo
        }
    }

    private func icono(_ banda: BandaSinRedPuerta) -> String {
        switch banda {
        case .validandoEnTelefono, .sinListaSinSenal: return "icloud.slash"
        default: return "arrow.triangle.2.circlepath.icloud"
        }
    }

    private func fila(_ banda: BandaSinRedPuerta) -> some View {
        let tinte = color(banda)
        return HStack(spacing: Esp.s + 2) {
            Image(systemName: icono(banda))
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(tinte)
                .accessibilityHidden(true)
            Text(texto(banda))
                .font(Tipo.cuerpoSemi)
                .foregroundStyle(piel.tinta)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let titulo = banda.textoBoton, modelo.hayRed, !modelo.sincronizando {
                Button {
                    accion(banda)
                } label: {
                    Text(titulo)
                        .font(Tipo.cuerpoNegrita)
                        .foregroundStyle(Color(hex: 0x1A1205))
                        .padding(.horizontal, 14)
                        .frame(minHeight: Alto.toque)
                        .background(tinte, in: RoundedRectangle(cornerRadius: Radio.campo - 2, style: .continuous))
                }
                .buttonStyle(EstiloPresionado())
            }
        }
        .padding(.horizontal, Esp.margen)
        .padding(.vertical, 6)
        .frame(minHeight: Alto.toque)
        .frame(maxWidth: .infinity)
        .background(tinte.opacity(0.18))
        .accessibilityElement(children: .contain)
    }

    private func accion(_ banda: BandaSinRedPuerta) {
        if case .porSincronizar = banda {
            modelo.actualizarListaAhora()
        } else {
            modelo.descartarConflictos()
        }
    }
}

// MARK: Chip de señal

/// «Sin señal · 3 por enviar»: la pastilla del encabezado. Solo sale cuando hay algo que decir; lleva palabra y punto
/// de color, no solo color. Es el mismo texto de la banda y de En vivo (`ReglasPuerta.chipDeSenal`).
@MainActor
struct ChipSenalPuertaView: View {
    let chip: ChipSenal

    var body: some View {
        let color = ColoresPuerta.color(chip.tono)
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 10, height: 10).accessibilityHidden(true)
            Text(PuertaFormatos.delAparato(chip.texto, aparato: TextosSalida.aparatoActual()))
                .font(Tipo.cuerpoSemi)
                .foregroundStyle(Color.white)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Color.black.opacity(0.6), in: Capsule())
        .overlay(Capsule().stroke(color.opacity(0.9), lineWidth: 1.5))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Cabecera de En vivo y Buscar

@MainActor
struct CabeceraPuerta: View {
    let titulo: String
    let modelo: PuertaModelo
    var conModo = false
    @Environment(\.verticalSizeClass) var altoClase

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            V4PuertaTitulo(titulo: titulo)
            if modelo.eventoId != nil {
                BarraFuncionPuerta(modelo: modelo)
                    .padding(.horizontal, Esp.margen)
                BandaSinRedPuertaView(modelo: modelo)
                if conModo {
                    SelectorModoPuerta(modelo: modelo)
                        .padding(.horizontal, Esp.margen)
                }
            }
        }
        // PU3-12 / PU4-11 / PU3-15: el título nunca queda a menos de 16 pt del borde, ni en iPad ni con el teléfono acostado.
        .padding(.top, altoClase == .compact ? Esp.l : Esp.s)
        .padding(.bottom, Esp.s + 4)
        .columnaPuerta()
    }
}

// MARK: Lista de funciones

/// Las funciones que se pueden escanear: en curso primero, luego las de hoy y luego las próximas, cada una con su
/// etiqueta. Se usa sola, cuando no hay función elegida.
@MainActor
struct ListaFuncionesPuertaView: View {
    let modelo: PuertaModelo
    var conTitulo = true
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m - 4) {
            if conTitulo {
                // Título normal del sistema v4 (letra ancha, tinta de la piel); antes iba en mayúsculas condensadas y doradas.
                Text("¿Qué función escaneas?")
                    .v4(V4Rol.seccion)
                    .foregroundStyle(piel.v4.tx)
                    .accessibilityAddTraits(.isHeader)
                Text("Elígela una vez; la app la recuerda.")
                    .v4(V4Rol.cuerpo)
                    .foregroundStyle(piel.v4.tx2)
            }
            estado
        }
        .padding(Esp.margen)
        .columnaPuerta()
    }

    @ViewBuilder private var estado: some View {
        switch modelo.funciones {
        case .inicial, .cargando:
            EstadoCargandoPuertaView(texto: "Cargando funciones…")
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorPuertaView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                Task { await modelo.cargarFunciones() }
            })
        case .listo(let lista):
            if lista.isEmpty {
                VStack(spacing: Esp.m) {
                    EstadoVacioPuertaView(
                        icono: "calendar.badge.exclamationmark",
                        titulo: "No hay funciones para escanear",
                        detalle: "Cuando tu organización tenga una función a la venta, aparece aquí.",
                        modulo: "calendario"
                    )
                    V4Boton(titulo: "Actualizar", estilo: .secundario) { Task { await modelo.cargarFunciones() } }
                        .frame(maxWidth: 280)
                }
            } else {
                filas(MomentoFuncionPuerta.ordenar(lista))
            }
        }
    }

    private func filas(_ lista: [PuertaFuncion]) -> some View {
        VStack(spacing: Esp.m - 4) {
            if let aviso = modelo.avisoFunciones {
                BannerAviso(texto: aviso, tipo: .aviso, tamano: 16)
            }
            ForEach(lista) { funcion in
                fila(funcion)
            }
        }
    }

    private func fila(_ funcion: PuertaFuncion) -> some View {
        let activa = funcion.id == modelo.eventoId
        let momento = MomentoFuncionPuerta.de(inicio: funcion.inicio)
        let etiquetaVoz = momento.etiqueta == nil ? "" : (momento.etiqueta ?? "") + ". "
        return Button {
            Haptica.toque(.light)
            modelo.elegirFuncion(funcion.id)
        } label: {
            HStack(spacing: Esp.m - 4) {
                if !tamanoLetra.isAccessibilitySize {
                    V4AdminCartel(arte: nil, imagen: funcion.imagen, ancho: 54, radio: V4Radio.sm, conFecha: false)
                }
                VStack(alignment: .leading, spacing: 4) {
                    if let etiqueta = momento.etiqueta {
                        ChipEstadoPuerta(
                            texto: etiqueta,
                            colorHex: momento == .enCurso ? 0x4ADE80 : 0xF2B54A
                        )
                    }
                    Text(funcion.titulo)
                        .font(Tipo.subtitulo)
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)
                    if !funcion.detalle.isEmpty {
                        // La hora se queda con su día: «mié 30 dic · 09:53 / Arena Ciudad».
                        V4Renglones(linea: V4Hora.a24(PuertaFormatos.unificarHoras(funcion.detalle)))
                            .font(Tipo.cuerpo)
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                // La flecha va gris y la elegida en tinta: el color queda solo para «Hoy» / «En curso» (el estado que sí importa).
                Image(systemName: activa ? "checkmark.circle.fill" : "chevron.right")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(activa ? piel.tinta : piel.tintaSuave)
            }
            .padding(.horizontal, Esp.m)
            .padding(.vertical, 14)
            .frame(minHeight: 76)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                    .stroke(activa ? piel.tinta : piel.borde, lineWidth: activa ? 2 : 1)
            )
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("\(etiquetaVoz)\(funcion.titulo). \(funcion.detalle)")
    }
}

// MARK: Chip de estado

/// Una etiqueta de estado de 16 pt («En curso», «Sin usar») con el texto aclarado hasta llegar a 7:1 contra SU fondo (el color al
/// 16 % sobre la tarjeta) y siempre con palabra, no solo color (PU6-06).
@MainActor
struct ChipEstadoPuerta: View {
    let texto: String
    /// El color de la marca en 0xRRGGBB.
    let colorHex: UInt32
    @Environment(\.piel) private var piel

    var body: some View {
        let superficie: UInt32 = piel.hex.superficie
        let tinta: UInt32 = QuioscoPuerta.textoDeChip(color: colorHex, superficie: superficie)
        // Con letra de accesibilidad el chip crece a lo alto (la palabra baja de renglón) en vez de cortarse con «…».
        Text(texto)
            .font(Tipo.cuerpoNegrita)
            .foregroundStyle(Color(hex: tinta))
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 12)
            .padding(.vertical, 4)
            .background(
                Color(hex: QuioscoPuerta.fondoDeChip(color: colorHex, superficie: superficie)),
                in: RoundedRectangle(cornerRadius: Radio.chip, style: .continuous)
            )
            .accessibilityLabel(texto)
    }
}

// MARK: Últimos 20 escaneos

/// Los últimos 20 escaneos, el más nuevo primero: hora, resultado y de quién era. Sirve para revisar un veredicto que
/// se pasó de largo (capataz, ronda 1, hallazgo 14). Lo usan la hoja del teléfono y el panel lateral del iPad.
@MainActor
struct ListaHistorialPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if modelo.historial.estaVacio {
                // PU4-03: con cifras guardadas de otra apertura, la lista dice por qué está vacía.
                Text(PuertaHistorialTextos.vacio(escaneosDelEquipo: modelo.resumen.escaneos))
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.vertical, Esp.m)
            }
            let ahora = PuertaSinRed.ahoraMs()
            ForEach(modelo.historial.registros) { registro in
                FilaHistorialPuertaView(
                    registro: registro, ahoraMs: ahora,
                    alDeshacer: accionDeshacer(registro, ahora),
                    deshaciendo: modelo.deshaciendo
                )
            }
            if let nota = PuertaHistorialTextos.notaDeCifras(
                escaneosDelEquipo: modelo.resumen.escaneos, filasEnLista: modelo.historial.registros.count
            ) {
                Text(nota)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.vertical, Esp.s)
            }
        }
    }
}

extension ListaHistorialPuertaView {
    /// Lo que hace «Deshacer entrada» de una fila; `nil` si esa fila ya no se puede deshacer.
    func accionDeshacer(_ registro: RegistroEscaneoPuerta, _ ahora: Int64) -> (() -> Void)? {
        guard registro.sePuedeDeshacer(ahoraMs: ahora) else { return nil }
        let elModelo: PuertaModelo = modelo
        return {
            Task { @MainActor in
                await elModelo.deshacerDeHistorial(registro)
            }
            return
        }
    }
}

/// Un texto de varios datos separados por «·» («BT-7K2M9 · Sección Cielo 301 · Fila C», «4:08 p. m. · Arena Ciudad»): en
/// un renglón si cabe; si no, parte por datos y NUNCA deja un «·» al inicio ni al final de un renglón (PU-18, PU-22,
/// PU3-07, PU3-08). La letra y el color los pone quien lo usa. Con una sola parte es un texto normal.
@MainActor
struct TextoPorDatosPuerta: View {
    let texto: String
    /// Renglones que admite cada dato en la disposición más abierta (un dato por renglón).
    var lineasPorDato = 1
    var alineacion: HorizontalAlignment = .leading

    private var datos: [String] { PuertaFormatos.partes(texto) }

    private func renglones(_ lineas: [[String]], _ maximo: Int) -> some View {
        VStack(alignment: alineacion, spacing: 0) {
            ForEach(lineas.indices, id: \.self) { (i: Int) in
                Text(PuertaFormatos.renglon(lineas[i])).lineLimit(maximo)
            }
        }
    }

    var body: some View {
        let o: [[[String]]] = PuertaFormatos.disposiciones(datos)
        ViewThatFits(in: .horizontal) {
            // Con un solo dato no hay otra forma de acomodarlo: puede bajar de renglón.
            renglones(o[0], o.count > 1 ? 1 : lineasPorDato)
            if o.count > 2 { renglones(o[1], 1) }
            if o.count > 3 { renglones(o[2], 1) }
            if o.count > 1 { renglones(o[o.count - 1], lineasPorDato) }
        }
        .frame(maxWidth: .infinity, alignment: Alignment(horizontal: alineacion, vertical: .center))
    }
}

/// El renglón de apoyo de un escaneo («BT-7K2M9 · Sección Cielo 301 · Fila C · Asiento 14»).
@MainActor
private struct ApoyoDeHistorialView: View {
    let apoyo: String

    var body: some View {
        TextoPorDatosPuerta(texto: apoyo)
    }
}

@MainActor
private struct FilaHistorialPuertaView: View {
    let registro: RegistroEscaneoPuerta
    /// «Ahora» de la lista: una fila de otro día lleva la fecha además de la hora.
    let ahoraMs: Int64
    /// Si la entrada de esta fila todavía se puede deshacer (10 min), lo que hace el botón; `nil` = sin botón.
    var alDeshacer: (() -> Void)? = nil
    var deshaciendo = false
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var renglon: RenglonHistorial { registro.renglon }
    private var color: Color { ColoresPuerta.letra(renglon.tono, piel) }
    /// Lo principal, con el aparato real: en un iPad dice «en este iPad».
    private var principal: String { PuertaFormatos.delAparato(renglon.principal, aparato: TextosSalida.aparatoActual()) }

    /// La hora del teléfono; con fecha si fue otro día.
    private var hora: String { V4Hora.a24(ReglasPuerta.horaDeHistorial(registro.ms, ahoraMs: ahoraMs)) }

    /// Con letra normal: el punto de color, los datos a la izquierda y «Entrada/Salida» con la hora a la derecha.
    private var filaEnColumnas: some View {
        HStack(spacing: Esp.m - 4) {
            Circle()
                .fill(color)
                .frame(width: 14, height: 14)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                // «PASE · SIN SEÑAL» se parte por datos: nunca queda «PASE ·» colgado (PU3-08).
                TextoPorDatosPuerta(texto: renglon.titulo, lineasPorDato: 2)
                    .font(Tipo.cuerpoNegrita)
                    .foregroundStyle(color)
                // Hasta tres renglones: lo importante («Este boleto ya se escaneó a…») no se corta con puntos suspensivos.
                Text(V4Hora.a24(PuertaFormatos.unificarHoras(principal)))
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tinta)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
                if let apoyo = renglon.apoyo {
                    ApoyoDeHistorialView(apoyo: apoyo)
                        .font(Tipo.cuerpo)
                        .foregroundStyle(piel.tintaSuave)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            // PU4-03 / PU3-08: cada fila dice «Entrada» o «Salida» (no solo el color) y la hora.
            VStack(alignment: .trailing, spacing: 2) {
                if let modo = registro.etiquetaDeModo {
                    Text(modo)
                        .font(Tipo.cuerpoNegrita)
                        .foregroundStyle(piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text(hora)
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
                    .multilineTextAlignment(.trailing)
            }
        }
    }

    /// Con letra grande la fila se APILA: el resultado, el nombre, el código y el lugar, y al final «Salida» y la hora, cada dato en su
    /// renglón y a todo el ancho. Nada se parte letra por letra ni se corta con «…».
    private var filaApilada: some View {
        let lineas: [HistorialPuertaR8.LineaApilada] = HistorialPuertaR8.lineasApiladas(
            titulo: renglon.titulo, principal: principal, apoyo: renglon.apoyo,
            modo: registro.etiquetaDeModo, hora: hora
        )
        return HStack(alignment: .top, spacing: Esp.m - 4) {
            RoundedRectangle(cornerRadius: 2, style: .continuous)
                .fill(color)
                .frame(width: 5)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: Esp.mini) {
                ForEach(lineas.indices, id: \.self) { (i: Int) in
                    lineaApilada(lineas[i])
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private func lineaApilada(_ linea: HistorialPuertaR8.LineaApilada) -> some View {
        switch linea.papel {
        case .resultado:
            Text(linea.texto)
                .font(Tipo.cuerpoNegrita)
                .foregroundStyle(color)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        case .nombre:
            Text(linea.texto)
                .font(Tipo.cuerpoNegrita)
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        case .apoyo:
            Text(linea.texto)
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        case .momento:
            Text(linea.texto)
                .font(Tipo.cuerpoSemi)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// «Deshacer entrada»: corrige un pase marcado por error mientras el API lo deja (P4). Va debajo de la fila, a todo el ancho.
    @ViewBuilder private var botonDeshacer: some View {
        if let alDeshacer = alDeshacer {
            Button(action: alDeshacer) {
                HStack(spacing: 8) {
                    if deshaciendo {
                        ProgressView().tint(piel.acento)
                    } else {
                        Image(systemName: "arrow.uturn.backward")
                            .font(.system(size: 16, weight: .bold))
                            .accessibilityHidden(true)
                    }
                    Text("Deshacer entrada")
                        .font(Tipo.cuerpoNegrita)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .foregroundStyle(piel.acento)
                .padding(.horizontal, 16)
                .frame(maxWidth: .infinity, minHeight: Alto.toque)
                .overlay(Capsule().stroke(piel.acento, lineWidth: 1.5))
                .contentShape(Capsule())
            }
            .buttonStyle(EstiloPresionado())
            .disabled(deshaciendo)
            .accessibilityLabel("Deshacer la entrada de \(renglon.principal)")
            .accessibilityIdentifier("puerta.historial.deshacer.\(registro.id)")
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Group {
                if HistorialPuertaR8.filaApilada(escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra)) {
                    filaApilada
                } else {
                    filaEnColumnas
                }
            }
            .frame(minHeight: Alto.fila)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(
                "\(registro.etiquetaDeModo.map { $0 + ". " } ?? "")\(hora). \(renglon.titulo). \(principal)"
                    + (renglon.apoyo.map { ". " + $0 } ?? "")
            )
            botonDeshacer
        }
        // Separación pareja: el mismo aire arriba y abajo de cada fila y una línea entre filas.
        .padding(.vertical, Esp.s + 2)
        .overlay(alignment: .bottom) { Rectangle().fill(piel.borde).frame(height: 1) }
    }
}

/// La hoja con los últimos escaneos (teléfono).
@MainActor
struct HojaHistorialPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.dismiss) var cerrar
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    var body: some View {
        VStack(spacing: 0) {
            Text("Últimos escaneos")
                .font(Tipo.grande)
                .foregroundStyle(piel.tinta)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Esp.l)
                .padding(.top, Esp.l)
                .padding(.bottom, Esp.s)
                .accessibilityAddTraits(.isHeader)
            ScrollView {
                ListaHistorialPuertaView(modelo: modelo)
                    .padding(.horizontal, Esp.l)
                    .padding(.bottom, Esp.l)
            }
            V4Boton(titulo: "Cerrar", estilo: .secundario) { cerrar() }
                .padding(.horizontal, Esp.l)
                .padding(.vertical, Esp.m)
                .v4PieFundido(fondo: piel.fondo)
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents(Adaptable.esLetraGrande(tamanoDeLetra) ? [.large] : [.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

// MARK: Cambiar de función

/// «¿Cambiar de función?»: cambiarla sin querer mientras hay fila no es poca cosa, así que se confirma.
@MainActor
struct HojaCambiarFuncionPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var mensaje: String {
        if let titulo = modelo.funcionActual?.titulo {
            return "Dejarás de escanear «\(titulo)» y tendrás que elegir otra."
        }
        return "Tendrás que elegir otra función."
    }

    /// Con letra grande la hoja nace a toda altura: título y botones caben sin cortarse (PU-04).
    private var detentes: Set<PresentationDetent> {
        Adaptable.esLetraGrande(tamanoDeLetra) ? [.large] : [.height(320), .large]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            // El título puede bajar a dos renglones y nunca se corta.
            Text("¿Cambiar de función?")
                .font(Tipo.grande)
                .foregroundStyle(piel.tinta)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            // El cuerpo se desplaza si el nombre de la función es largo; los botones quedan siempre a la vista.
            ScrollView {
                Text(mensaje)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxHeight: .infinity)
            V4Boton(titulo: "Seguir en esta función", estilo: .principal) {
                modelo.confirmandoCambioFuncion = false
            }
            .accessibilityIdentifier("puerta.cambiarFuncion.seguir")
            V4Boton(titulo: "Sí, cambiar de función", estilo: .secundario) {
                modelo.confirmarCambioDeFuncion()
            }
            .accessibilityIdentifier("puerta.cambiarFuncion.confirmar")
        }
        .padding(Esp.l)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents(detentes)
        .presentationDragIndicator(.visible)
    }
}
