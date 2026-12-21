import Foundation

// Ronda 4 del capataz (13-12-2026): la lógica pura que sostiene las correcciones del perfil Admin. Nada de aquí dibuja:
// son textos, reglas y cuentas que las pantallas leen y las pruebas (`AdminRonda4Tests`) revisan.
//
//  - ADM-01  el periodo de la lista de órdenes, dicho en palabras de persona (nunca el aviso crudo del API).
//  - ADM-03  boletos de admisión general sin «Fila GENERAL · Asiento 1» ni código técnico, línea de tiempo de la orden
//            y qué acciones rápidas hay.
//  - ADM-06  el color del estado seleccionado de chips y segmentados (contraste mínimo de 3:1 contra el fondo).
//  - ADM-08  el estado del ritmo de venta solo cuando dice algo («Agotado», «Atrasado»).
//  - ADM-09  columnas de tarjetas con más ancho.
//  - ADM-11  el dinero del evento sin cifras repetidas.

// MARK: ADM-01 · Periodo de las órdenes

enum AdminPeriodoOrdenes {

    /// Lo que se lee cuando el servidor acotó la búsqueda por nombre.
    static let texto = "Mostrando los últimos 90 días"
    /// El botón que amplía el periodo.
    static let botonAmpliar = "Buscar en todo el historial"
    /// Una línea que explica la diferencia, en palabras de persona.
    static let ayuda = "Buscar por folio o por correo siempre mira todas las órdenes."

    /// ¿El aviso del servidor dice que la búsqueda se acotó a 90 días? Es lo único que se reconoce: ningún otro aviso
    /// del API se enseña tal cual (hablan de índices y de parámetros).
    static func esAvisoDeNoventaDias(_ aviso: String) -> Bool {
        aviso.contains("90")
    }

    static func hayAvisoDeNoventaDias(_ avisos: [String]) -> Bool {
        for aviso in avisos where esAvisoDeNoventaDias(aviso) { return true }
        return false
    }

    /// La franja «Mostrando los últimos 90 días» solo sale si el servidor acotó y todavía no se pidió otro periodo.
    static func mostrarFranja(avisos: [String], consulta: AdminOrdenesConsulta) -> Bool {
        consulta.rango == .cualquiera && hayAvisoDeNoventaDias(avisos)
    }

    /// Ningún texto técnico llega a la pantalla: ni nombres de parámetros, ni «índice», ni signos de URL.
    static func esTextoTecnico(_ texto: String) -> Bool {
        let bajas: String = texto.lowercased()
        return bajas.contains("?from") || bajas.contains("índice") || bajas.contains("indice")
            || bajas.contains("from=") || bajas.contains("query")
    }
}

// MARK: ADM-06 · Estado seleccionado

extension PielHex {
    /// Relleno de lo seleccionado en chips y segmentados. En las pieles claras es el color «destacado» (negro, ≈ 18:1
    /// contra el fondo); en las oscuras, el acento (tan), porque el «destacado» de la piel oscura es un marrón que
    /// contra el fondo apenas llegaba a 1,3:1.
    var seleccionRelleno: UInt32 { oscura ? acento : destacado }
    /// Letra de lo seleccionado, con contraste alto sobre `seleccionRelleno`.
    var seleccionTexto: UInt32 { oscura ? sobreAcento : sobreDestacado }
    /// Contraste del relleno seleccionado contra el fondo de la pantalla (mínimo 3:1 para componentes de interfaz).
    var contrasteSeleccionConFondo: Double { contrasteWcag(seleccionRelleno, fondo) }
    /// Contraste de la letra seleccionada contra su relleno (mínimo 4.5:1).
    var contrasteSeleccionTexto: Double { contrasteWcag(seleccionTexto, seleccionRelleno) }
    /// Contraste del relleno seleccionado contra una tarjeta (los chips también van sobre superficies).
    var contrasteSeleccionConSuperficie: Double { contrasteWcag(seleccionRelleno, superficie) }
}

// MARK: ADM-08 · Estado del ritmo de venta

/// Lo que dice una fila de ritmo de ventas. Si el evento va como se esperaba no se dice nada: cinco tarjetas con el
/// mismo «Va bien» son relleno.
struct AdminEstadoRitmo: Equatable {
    let texto: String
    let tono: AdminTono
    let icono: String
    let explicacion: String?
}

enum AdminEstadoRitmoLogica {

    static let sinBoletos = "Sin boletos a la venta"

    /// - Parameters:
    ///   - real: fracción del aforo vendida (0 a 1).
    ///   - esperado: fracción que ya debería estar vendida por la fecha (0 a 1).
    ///   - incluirAgotado: `false` donde otra etiqueta ya dice «Agotado» (tarjeta y cabecera del evento).
    /// - Returns: `nil` cuando va como se esperaba (o ya terminó): no hay nada que decir.
    static func para(
        vendidos: Int, capacidad: Int, riesgo: AdminNivelRiesgo, real: Double, esperado: Double, terminado: Bool,
        incluirAgotado: Bool = true
    ) -> AdminEstadoRitmo? {
        if capacidad <= 0 {
            return AdminEstadoRitmo(texto: sinBoletos, tono: .neutro, icono: "minus.circle", explicacion: nil)
        }
        if vendidos >= capacidad {
            guard incluirAgotado else { return nil }
            return AdminEstadoRitmo(
                texto: "Agotado", tono: .exito, icono: "checkmark.seal.fill",
                explicacion: "Se vendieron todos los boletos a la venta.")
        }
        if terminado { return nil }
        switch riesgo {
        case .alCorriente:
            let adelanto: Double = real - esperado
            if adelanto >= AdminEtiquetaDeEvento.adelantoMinimo {
                // Con las dos cifras a la vista se entiende solo: lo que lleva y lo que sería normal llevar a esta fecha.
                let lleva: Int = Formato.pct(real * 100)
                let normal: Int = Formato.pct(esperado * 100)
                return AdminEstadoRitmo(
                    texto: "Adelantado", tono: .exito, icono: "arrow.up.right.circle.fill",
                    explicacion: "Ya vendió el \(lleva) %; a esta fecha lo normal es \(normal) %.")
            }
            return nil
        case .vigilar:
            return AdminEstadoRitmo(
                texto: "Vigilar", tono: .aviso, icono: riesgo.icono,
                explicacion: AdminSemaforo.explicacion(riesgo: riesgo, real: real, esperado: esperado, terminado: false))
        case .enRiesgo:
            return AdminEstadoRitmo(
                texto: "Atrasado", tono: .peligro, icono: riesgo.icono,
                explicacion: AdminSemaforo.explicacion(riesgo: riesgo, real: real, esperado: esperado, terminado: false))
        case .critico:
            return AdminEstadoRitmo(
                texto: "Muy atrasado", tono: .peligro, icono: riesgo.icono,
                explicacion: AdminSemaforo.explicacion(riesgo: riesgo, real: real, esperado: esperado, terminado: false))
        }
    }
}

extension AdminRitmoEvento {
    /// El estado que se enseña en «Ritmo de ventas» de Hoy: solo cuando difiere de lo esperado, y «Agotado» propio.
    var estadoVisible: AdminEstadoRitmo? {
        AdminEstadoRitmoLogica.para(
            vendidos: vendidos, capacidad: capacidad, riesgo: riesgo, real: fraccionReal, esperado: ritmoEsperado,
            terminado: terminado)
    }
}

extension AdminEventoFicha {
    /// Igual para la ficha del evento. Sin «Agotado»: la etiqueta de la tarjeta y de la cabecera ya lo dicen.
    var estadoDeRitmo: AdminEstadoRitmo? {
        guard let riesgo, let vendidos, let capacidad, capacidad > 0, let real = fraccionReal,
              let esperado = ritmoEsperado else { return nil }
        return AdminEstadoRitmoLogica.para(
            vendidos: vendidos, capacidad: capacidad, riesgo: riesgo, real: real, esperado: esperado,
            terminado: terminado, incluirAgotado: false)
    }
}

// MARK: ADM-09 · Columnas

extension AdminDisposicion {

    /// Desde este ancho útil las tarjetas de Órdenes y Eventos van en tres columnas (iPad horizontal).
    static let anchoMinTresColumnas: CGFloat = 900

    /// Columnas de tarjetas con tope: Hoy usa dos como máximo; Órdenes, tres.
    static func columnas(anchoUtil: CGFloat, maximo: Int) -> Int {
        let base: Int = anchoUtil >= anchoMinTresColumnas ? 3 : (anchoUtil >= anchoMinDosColumnas ? 2 : 1)
        return max(1, min(base, maximo))
    }
}

// MARK: ADM-03 · Boletos de la orden

/// Un renglón de la lista de boletos de una orden.
struct AdminFilaBoleto: Equatable, Identifiable {
    let id: String
    /// «Platea · Fila B · Asiento 12» o «Admisión general».
    let lugar: String
    /// Cuántos boletos agrupa (solo la admisión general se agrupa).
    let cantidad: Int
    /// `nil` en admisión general: el código técnico no le dice nada a nadie.
    let codigo: String?
    let estado: String

    var texto: String { cantidad > 1 ? "\(lugar) × \(cantidad)" : lugar }
}

enum AdminBoletoTexto {

    /// El API marca la admisión general con la fila «GENERAL» y un número de asiento corrido; un boleto sin zona, fila ni
    /// asiento también lo es.
    static func esAdmisionGeneral(_ boleto: AdminBoleto) -> Bool {
        if let fila = boleto.fila {
            let limpia: String = fila.trimmingCharacters(in: .whitespacesAndNewlines)
            if limpia.caseInsensitiveCompare("general") == .orderedSame { return true }
        }
        return boleto.seccion == nil && boleto.fila == nil && boleto.asiento == nil
    }

    /// «General» o «Admisión general» sueltos no dicen nada de la zona: solo el nombre de una zona de verdad se enseña.
    static func zonaConNombre(_ zona: String?) -> String? {
        let limpia: String = (zona ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if limpia.isEmpty { return nil }
        let bajas: String = limpia.lowercased()
        if bajas == "general" || bajas == "admisión general" || bajas == "admision general" { return nil }
        return limpia
    }

    /// El lugar que se lee en la orden: sin «Fila GENERAL · Asiento 1».
    static func lugar(_ boleto: AdminBoleto) -> String {
        if esAdmisionGeneral(boleto) {
            if let zona = zonaConNombre(boleto.seccion) { return "\(zona) · Admisión general" }
            return "Admisión general"
        }
        return boleto.lugar
    }

    /// El código solo se enseña en boletos con lugar marcado y solo si existe.
    static func codigoVisible(_ boleto: AdminBoleto) -> String? {
        if esAdmisionGeneral(boleto) { return nil }
        return boleto.codigo.isEmpty ? nil : boleto.codigo
    }

    /// Los renglones de una lista de boletos: los de lugar marcado uno por uno; los de admisión general, uno por zona y
    /// estado («Admisión general × 3 · Válido»), porque tres renglones iguales no dicen más que uno.
    static func filas(_ boletos: [AdminBoleto]) -> [AdminFilaBoleto] {
        var salida: [AdminFilaBoleto] = []
        var posicion: [String: Int] = [:]
        for boleto in boletos {
            if esAdmisionGeneral(boleto) {
                let lugar: String = self.lugar(boleto)
                let clave: String = lugar + "|" + boleto.estado.uppercased()
                if let indice = posicion[clave] {
                    let previa: AdminFilaBoleto = salida[indice]
                    salida[indice] = AdminFilaBoleto(
                        id: previa.id, lugar: previa.lugar, cantidad: previa.cantidad + 1,
                        codigo: nil, estado: previa.estado)
                } else {
                    posicion[clave] = salida.count
                    salida.append(AdminFilaBoleto(
                        id: boleto.id, lugar: lugar, cantidad: 1, codigo: nil, estado: boleto.estado))
                }
            } else {
                salida.append(AdminFilaBoleto(
                    id: boleto.id, lugar: lugar(boleto), cantidad: 1, codigo: codigoVisible(boleto),
                    estado: boleto.estado))
            }
        }
        return salida
    }
}

// MARK: ADM-03 · Línea de tiempo de la orden

struct AdminPasoTiempo: Equatable, Identifiable {
    let id: String
    let titulo: String
    /// Fecha ISO tal como la manda el API.
    let iso: String
}

enum AdminLineaTiempoOrden {

    /// Lo que le pasó a la orden, del más viejo al más nuevo: creada, pagada, reembolsos pedidos y hechos. Un paso sin fecha
    /// legible no se dibuja (no se escribe «Fecha por confirmar» en una orden ya cobrada).
    static func pasos(
        creada: String?, completada: String?, reembolsada: String?, reembolsos: [AdminReembolso]
    ) -> [AdminPasoTiempo] {
        var candidatos: [AdminPasoTiempo] = []
        if let creada { candidatos.append(AdminPasoTiempo(id: "creada", titulo: "Orden creada", iso: creada)) }
        if let completada { candidatos.append(AdminPasoTiempo(id: "pagada", titulo: "Pago confirmado", iso: completada)) }
        var hayProcesado = false
        for reembolso in reembolsos {
            if let pedido = reembolso.solicitadoEn {
                candidatos.append(AdminPasoTiempo(
                    id: "pedido-" + reembolso.id, titulo: "Reembolso solicitado", iso: pedido))
            }
            if let hecho = reembolso.procesadoEn {
                hayProcesado = true
                candidatos.append(AdminPasoTiempo(
                    id: "hecho-" + reembolso.id, titulo: "Reembolso procesado", iso: hecho))
            }
        }
        if let reembolsada, !hayProcesado {
            candidatos.append(AdminPasoTiempo(id: "reembolsada", titulo: "Orden reembolsada", iso: reembolsada))
        }
        var conFecha: [(paso: AdminPasoTiempo, fecha: Date)] = []
        for paso in candidatos {
            guard let fecha = Formato.fecha(paso.iso) else { continue }
            conFecha.append((paso: paso, fecha: fecha))
        }
        conFecha.sort { (a: (paso: AdminPasoTiempo, fecha: Date), b: (paso: AdminPasoTiempo, fecha: Date)) -> Bool in
            a.fecha < b.fecha
        }
        return conFecha.map { $0.paso }
    }
}

// MARK: ADM-03 · Acciones rápidas de la orden

enum AdminAccionRapida: String, Equatable {
    case escribir
    case llamar
    case reenviar
    case copiarFolio
}

enum AdminAccionesOrden {

    /// Las acciones frecuentes, en el orden en que se ponen en la fila. «Copiar folio» siempre está; el reembolso no es
    /// una acción rápida: va al final de la hoja, con su confirmación.
    static func rapidas(correo: String?, telefono: String?, puedeReenviar: Bool) -> [AdminAccionRapida] {
        var lista: [AdminAccionRapida] = []
        if let correo, !correo.isEmpty { lista.append(.escribir) }
        if let telefono, !telefono.isEmpty { lista.append(.llamar) }
        if puedeReenviar { lista.append(.reenviar) }
        lista.append(.copiarFolio)
        return lista
    }

    /// Columnas de la fila compacta: todas en un renglón; con letra grande, de dos en dos.
    static func columnasDeLaFila(cantidad: Int, letraGrande: Bool) -> Int {
        if letraGrande { return min(2, max(1, cantidad)) }
        return max(1, min(4, cantidad))
    }

    /// Texto corto de cada acción para la fila compacta.
    static func titulo(_ accion: AdminAccionRapida, folioCopiado: Bool) -> String {
        switch accion {
        case .escribir: return "Escribir"
        case .llamar: return "Llamar"
        case .reenviar: return "Reenviar"
        case .copiarFolio: return folioCopiado ? "Copiado" : "Copiar folio"
        }
    }
}

// MARK: ADM-11 · Dinero del evento

struct AdminFilaDinero: Equatable, Identifiable {
    let titulo: String
    let monto: Double
    let destacado: Bool

    var id: String { titulo }
}

enum AdminDineroLogica {

    /// Dos cifras son «la misma» si no se distinguen en pesos y centavos.
    static func iguales(_ a: Double, _ b: Double) -> Bool {
        abs(a - b) < 0.005
    }

    /// Una línea por concepto distinto: lo que no agrega información (un cero, o la misma cifra con otro nombre) se calla.
    static func filas(_ interno: AdminInterno) -> [AdminFilaDinero] {
        var filas: [AdminFilaDinero] = []
        filas.append(AdminFilaDinero(titulo: "Cobrado", monto: interno.cobrado, destacado: true))
        if !iguales(interno.ingresoBoletos, interno.cobrado) {
            filas.append(AdminFilaDinero(titulo: "Boletos", monto: interno.ingresoBoletos, destacado: false))
        }
        if interno.cargosPorServicio > 0.004 {
            filas.append(AdminFilaDinero(titulo: "Cargos por servicio", monto: interno.cargosPorServicio, destacado: false))
        }
        if interno.impuestos > 0.004 {
            filas.append(AdminFilaDinero(titulo: "Impuestos", monto: interno.impuestos, destacado: false))
        }
        if interno.descuentos > 0.004 {
            filas.append(AdminFilaDinero(titulo: "Descuentos", monto: interno.descuentos, destacado: false))
        }
        if iguales(interno.comision, interno.margenNuestro) {
            // La comisión y el margen son la misma cifra: se dice una vez, con el nombre que entiende el equipo.
            if interno.margenNuestro > 0.004 {
                filas.append(AdminFilaDinero(titulo: "Margen de la boletera", monto: interno.margenNuestro, destacado: false))
            }
        } else {
            if interno.comision > 0.004 {
                filas.append(AdminFilaDinero(titulo: "Comisión", monto: interno.comision, destacado: false))
            }
            if interno.margenNuestro > 0.004 {
                filas.append(AdminFilaDinero(titulo: "Margen de la boletera", monto: interno.margenNuestro, destacado: false))
            }
        }
        filas.append(AdminFilaDinero(titulo: "Neto del promotor", monto: interno.netoPromotor, destacado: false))
        return filas
    }

    /// El cálculo en palabras, solo si cuadra al centavo: cobrado menos la comisión es lo que le toca al promotor.
    static func calculo(_ interno: AdminInterno) -> String? {
        guard interno.comision > 0.004 else { return nil }
        let resto: Double = interno.cobrado - interno.comision
        guard iguales(resto, interno.netoPromotor) else { return nil }
        return "Cobrado menos la comisión es lo que le toca al promotor."
    }
}
