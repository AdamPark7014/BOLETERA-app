import Charts
import SwiftUI

/// Pestaña EN VIVO: cuántos han entrado, cuántos faltan, cuántos hay adentro y por dónde entra la gente.
/// Se actualiza sola cada 7 s mientras la pantalla se ve (la tarea se cancela al salir) y con jalar para refrescar.
///
/// UNA sola base para TODAS las cifras (PU6-02, `EnVivoPuerta.cifras`): lo que dice el servidor MÁS lo de este aparato que el
/// servidor aún no cuenta, y lo dice («Incluye 2 sin confirmar»). Así el anillo («han entrado»), «Adentro ahora»
/// (= entraron − salieron), «Faltan» (= esperados − entraron), «Salieron» y «Por puerta» cuadran entre sí y con el encabezado
/// del escáner. Es el conteo de todo el evento (todas las puertas); lo de este teléfono está en «Esta sesión» y en el Perfil.
///
/// Letra de quiosco (PU6-…): nada baja de 16 pt.
///
/// Estados: cargando («Cargando el conteo…»), error con «Reintentar» (sin señal o del servidor), sin función elegida (la lista
/// de funciones) y con datos viejos (banner «Sin actualizar: …» arriba de las últimas cifras).
@MainActor
struct PuertaEnVivoView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    /// Teléfono acostado: poco alto. El aro y las dos tarjetas van lado a lado en vez de uno sobre otro.
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                CabeceraPuerta(titulo: "En vivo", modelo: modelo)
                cuerpo
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: modelo.eventoId) { await ciclo() }
    }

    // MARK: Estados

    @ViewBuilder private var cuerpo: some View {
        if modelo.eventoId == nil {
            ScrollView { ListaFuncionesPuertaView(modelo: modelo, conTitulo: false) }
        } else {
            switch modelo.enVivo {
            case .inicial, .cargando:
                EstadoCargandoPuertaView(texto: "Cargando el conteo…")
                Spacer(minLength: 0)
            case .fallo(let mensaje, let sinSenal):
                EstadoErrorPuertaView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.refrescarEnVivo() }
                })
                Spacer(minLength: 0)
            case .listo(let datos):
                contenido(datos)
            }
        }
    }

    private func contenido(_ datos: PuertaEnVivo) -> some View {
        // La base única: servidor + lo de este aparato que el servidor aún no cuenta.
        let cifras: CifrasEnVivo = EnVivoPuerta.cifras(datos, sinConfirmar: modelo.sinConfirmar)
        return ScrollView {
            VStack(spacing: 16) {
                if let aviso = modelo.avisoEnVivo {
                    BannerAviso(texto: "Sin actualizar: \(aviso) Se muestran las últimas cifras.", tipo: .aviso, tamano: 16)
                }
                EnvioEnVivoPuerta(modelo: modelo)
                if claseVertical == .compact && !Adaptable.esLetraGrande(tamanoDeLetra) {
                    HStack(alignment: .top, spacing: 16) {
                        AnilloEnVivoPuerta(cifras: cifras, compacto: true)
                            .frame(maxWidth: .infinity)
                        CifrasEnVivoPuerta(cifras: cifras, apilado: true)
                            .frame(maxWidth: .infinity)
                    }
                } else {
                    AnilloEnVivoPuerta(cifras: cifras)
                    CifrasEnVivoPuerta(cifras: cifras)
                }
                // PU3-13: sin entradas en 10 minutos no hay gráfica vacía (un solo mensaje), y sin desglose no hay tarjeta de relleno.
                if datos.hayMovimientoReciente {
                    GraficaEnVivoPuerta(datos: datos)
                } else {
                    Text("Sin entradas en los últimos 10 minutos.")
                        .font(V4Taq.texto(17))
                        .foregroundStyle(piel.v4.tx2)
                        .frame(maxWidth: .infinity, alignment: .center)
                        .multilineTextAlignment(.center)
                }
                if !cifras.filas.isEmpty {
                    PuertasEnVivoPuerta(
                        filas: cifras.filas, miPuertaId: modelo.puertaElegidaId, rebotesTotales: datos.rebotesPorPuerta
                    )
                }
                pieActualizado(datos)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
            // En el iPad el contenido no se estira de lado a lado: queda en la columna única de la puerta (PU-15).
            .columnaPuerta()
        }
        .refreshable { await modelo.refrescarEnVivo() }
    }

    /// Aclara de dónde salen las cifras (las de TODO el evento; lo de este teléfono vive en «Esta sesión» y en el Perfil, y por eso allí los
    /// números son distintos, PU3-14) y cuándo se actualizaron. Un solo pie, en dos renglones cortos.
    @ViewBuilder private func pieActualizado(_ datos: PuertaEnVivo) -> some View {
        VStack(spacing: 2) {
            Text("Conteo de todo el evento · todas las puertas")
            if Formato.fecha(datos.actualizado) != nil {
                Text("Actualizado a las \(V4Hora.a24(PuertaFormatos.unificarHoras(Formato.hora(iso: datos.actualizado))))")
            }
        }
        .font(V4Taq.texto(16))
        .foregroundStyle(piel.v4.tx2)
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
    }

    // MARK: Ciclo de actualización

    private func ciclo() async {
        guard modelo.eventoId != nil else { return }
        while !Task.isCancelled {
            await modelo.refrescarEnVivo()
            try? await Task.sleep(nanoseconds: 7_000_000_000)
        }
    }
}

// MARK: Anillo de avance

/// La tarjeta grande: el anillo de cuántos han entrado (de los esperados) con «Dentro ahora» en el centro y, debajo, «Han entrado 4 de 12».
/// Mismo orden que en Android; la letra es la ancha del sistema v4.
@MainActor
private struct AnilloEnVivoPuerta: View {
    let cifras: CifrasEnVivo
    /// Teléfono acostado: aro y letras más chicos.
    var compacto = false
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var porcentaje: String {
        Formato.porcentaje(cifras.avance * 100)
    }

    /// El anillo crece con la letra (hasta el tope de las barras) y la cifra del centro se mide contra el hueco de adentro.
    private var diametroDelAnillo: CGFloat {
        AnilloEnVivoR9.diametro(escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra)) * (compacto ? 1.2 : 1.55)
    }

    private var anillo: some View {
        let c: V4Colores = piel.v4
        return ZStack {
            Circle()
                .stroke(piel.borde, lineWidth: AnilloEnVivoR9.grosor)
            Circle()
                .trim(from: 0, to: CGFloat(cifras.avance))
                .stroke(
                    ColoresPuerta.escanear,
                    style: StrokeStyle(lineWidth: AnilloEnVivoR9.grosor, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
            VStack(spacing: 0) {
                Text("Dentro ahora")
                    .font(V4Taq.texto(compacto ? 14 : 17))
                    .foregroundStyle(c.tx2)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Text(Formato.entero(cifras.dentro))
                    .font(V4Taq.cifra(compacto ? 44 : 64))
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .letraAcotada()
            .frame(width: AnilloEnVivoR9.anchoInterior(diametro: diametroDelAnillo))
        }
        .frame(width: diametroDelAnillo, height: diametroDelAnillo)
        .accessibilityHidden(true)
    }

    private var etiquetaAccesible: String {
        var texto = "Dentro ahora \(cifras.dentro). Han entrado \(cifras.entraron) de \(cifras.esperados) esperados, \(porcentaje)"
        if cifras.sinConfirmar.entradas > 0, let rotulo = EnVivoPuerta.rotulo(cifras.sinConfirmar.entradas) {
            texto += ". \(rotulo)"
        }
        return texto
    }

    var body: some View {
        let c: V4Colores = piel.v4
        return VStack(spacing: V4Espacio.s4) {
            anillo
            Text("Han entrado \(Formato.entero(cifras.entraron)) de \(Formato.entero(cifras.esperados))")
                .font(V4Taq.nombre(20))
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            // PU6-02: si lo de este aparato que el servidor aún no cuenta está sumado, se dice.
            if let rotulo = cifras.rotulo {
                Text(rotulo)
                    .font(V4Taq.texto(16))
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, V4Espacio.s2)
        .tarjeta(piel, relleno: Esp.l, radio: V4Radio.xl)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityIdentifier("puerta.enVivo.Adentro ahora")
    }
}

// MARK: Cifras

/// Una cifra de las dos tarjetas iguales de abajo: el número grande, de color, y su etiqueta centrada.
@MainActor
private struct CifraPuerta: View {
    let valor: Int
    let titulo: String
    let color: Color
    /// Una aclaración corta debajo de la etiqueta («Incluye 2 sin confirmar»).
    var nota: String? = nil
    @Environment(\.piel) var piel

    private var etiquetaAccesible: String {
        if let aclaracion = nota { return "\(titulo): \(valor). \(aclaracion)" }
        return "\(titulo): \(valor)"
    }

    var body: some View {
        let c: V4Colores = piel.v4
        return VStack(spacing: V4Espacio.s1) {
            Text(Formato.entero(valor))
                .font(V4Taq.cifra(44))
                .foregroundStyle(color)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            Text(titulo)
                .font(V4Taq.nombre(17))
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let aclaracion = nota {
                Text(aclaracion)
                    .font(V4Taq.texto(15))
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 112)
        .padding(.vertical, V4Espacio.s3)
        .padding(.horizontal, V4Espacio.s2)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityIdentifier("puerta.enVivo.\(titulo)")
    }
}

/// «Faltan por entrar» y «Han salido», dos tarjetas iguales una junto a la otra (una sobre otra con letra grande). Salen de la misma base
/// que el anillo: «Dentro» = entraron − salieron y entraron + faltan = esperados; cada una dice cuánto de lo que suma el servidor aún no
/// cuenta (PU6-02).
@MainActor
private struct CifrasEnVivoPuerta: View {
    let cifras: CifrasEnVivo
    /// Teléfono acostado: las dos tarjetas una sobre otra, junto al aro.
    var apilado = false

    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    var body: some View {
        let c: V4Colores = piel.v4
        let faltan: CifraPuerta = CifraPuerta(
            valor: cifras.faltan, titulo: "Faltan por entrar", color: c.info,
            nota: EnVivoPuerta.rotulo(cifras.sinConfirmar.entradas)
        )
        let salieron: CifraPuerta = CifraPuerta(
            valor: cifras.salieron, titulo: "Han salido", color: c.warn,
            nota: EnVivoPuerta.rotulo(cifras.sinConfirmar.salidas)
        )
        // Letra grande: una tarjeta por renglón; ninguna cifra ni etiqueta se aprieta (PU-08).
        if Adaptable.esLetraGrande(tamanoDeLetra) || apilado {
            VStack(spacing: V4Espacio.s3) { faltan; salieron }
        } else {
            HStack(spacing: V4Espacio.s3) { faltan; salieron }
        }
    }
}

// MARK: Envío de lo escaneado sin señal

/// UN solo estado de envío (`EnvioPuerta.estado`): el mismo texto del Perfil y de la hoja de cerrar sesión. «Todo enviado» solo
/// sin nada pendiente (PU6-01); con la cola vacía pero pases sin confirmar dice «Enviado · esperando al servidor (2)».
/// Ámbar si falta algo, verde si todo llegó.
@MainActor
private struct EnvioEnVivoPuerta: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel

    private var color: Color {
        modelo.envio.hayPendiente ? ColoresPuerta.marcoAviso : ColoresPuerta.escanear
    }

    var body: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: V4Espacio.s3) {
            Image(systemName: modelo.hayRed ? "checkmark.icloud" : "icloud.slash")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(color)
                .accessibilityHidden(true)
            Text(modelo.estadoDeEnvio)
                .font(V4Taq.nombre(18))
                .foregroundStyle(c.tx)
                .lineLimit(3)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 56)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Envío: " + modelo.estadoDeEnvio)
        .accessibilityIdentifier("puerta.enVivo.envio")
    }
}

// MARK: Gráfica de los últimos 10 minutos

@MainActor
private struct GraficaEnVivoPuerta: View {
    let datos: PuertaEnVivo
    @Environment(\.piel) var piel

    private var puntos: [PuntoMinutoPuerta] { datos.puntos }

    /// Solo se pinta cuando hay entradas en los últimos 10 minutos (`PuertaEnVivo.hayMovimientoReciente`): el total que antes
    /// era una tarjeta aparte («Últimos 10 min») vive ahora aquí, en el subtítulo.
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Entradas por minuto")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            Text("\(Formato.entero(datos.ultimosDiezMin)) en los últimos 10 minutos; a la derecha, el minuto actual.")
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            grafica
        }
        .tarjeta(piel)
    }

    private var grafica: some View {
        Chart(puntos) { (punto: PuntoMinutoPuerta) in
            BarMark(
                x: .value("Minuto", punto.etiqueta),
                y: .value("Entradas", punto.cantidad)
            )
            .foregroundStyle(ColoresPuerta.escanear)
            .cornerRadius(4)
        }
        .chartXAxis(.hidden)
        .frame(height: 140)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Gráfica de entradas por minuto. Total en los últimos 10 minutos: \(datos.ultimosDiezMin).")
    }
}

// MARK: Por puerta

@MainActor
private struct PuertasEnVivoPuerta: View {
    let filas: [FilaDePuertaEnVivo]
    /// Mi puerta (`zoneId`): su fila lleva «Tu puerta» y va marcada.
    var miPuertaId: String? = nil
    /// Rebotes por puerta equivocada de toda la función.
    var rebotesTotales = 0
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Por puerta")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            // Sin desglose la pantalla ni muestra esta tarjeta (PU3-13): un texto de relleno no ayuda a decidir.
            ForEach(filas) { (fila: FilaDePuertaEnVivo) in
                FilaPuertaPuerta(fila: fila, esMia: miPuertaId != nil && fila.id == miPuertaId)
            }
            // Un letrero o una fila mal puestos se ven aquí: quién llegó a una puerta que no era la suya.
            if rebotesTotales > 0 {
                Text(PuertaTextosV2.rebotes(rebotesTotales))
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.aviso)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("puerta.enVivo.rebotes")
            }
        }
        .tarjeta(piel)
    }
}

/// Una puerta: su nombre y UN renglón con TODO rotulado, «Entraron 5 · Salieron 1 · Dentro 4» (PU6-10: antes un «4» verde a la
/// derecha sin rótulo). La suma de «Dentro» de todas las filas es «Adentro ahora».
@MainActor
private struct FilaPuertaPuerta: View {
    let fila: FilaDePuertaEnVivo
    var esMia = false
    @Environment(\.piel) var piel

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: fila.esteAparato ? "iphone" : "door.left.hand.open")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(piel.tintaSuave)
                .frame(width: 28)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(esMia ? fila.nombre + " · Tu puerta" : fila.nombre)
                    .font(Tipografia.texto(16, esMia ? .bold : .semibold))
                    .foregroundStyle(esMia ? piel.acento : piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                Text(EnVivoPuerta.renglonDePuerta(fila))
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                if fila.rebotes > 0 {
                    Text(PuertaTextosV2.rebotes(fila.rebotes))
                        .font(Tipo.cuerpo)
                        .foregroundStyle(piel.aviso)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(minHeight: 44)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "\(fila.nombre)\(esMia ? ", tu puerta" : ""): \(EnVivoPuerta.renglonDePuerta(fila))"
                + (fila.rebotes > 0 ? ". " + PuertaTextosV2.rebotes(fila.rebotes) : "")
        )
    }
}
