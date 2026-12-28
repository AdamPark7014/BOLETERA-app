import UIKit
import XCTest

// Ronda 1 (21-12-2026): lo que faltaba para ver TODAS las pantallas principales de cada cuenta.
//   · Comprador: la ficha de arriba a abajo, la cuenta (Mis compras, Transferencias, Guardados, Mis ventas en reventa, Datos y
//     seguridad, Recordatorios) y Reventa desde Boletos.
//   · Admin: Reportes (periodos, Liquidaciones, Conciliación y la hoja de un evento), Reembolsos y Compradores dentro de Órdenes.
//   · Un lienzo 3D que sale negro no cuenta como captura: se mide el brillo y la variación de su región y se espera a que dibuje.
// Todo se mira y se cierra. Nada compra, vende, reembolsa, exporta ni borra (`tocar` sigue negando esas etiquetas; los chips que
// solo cambian de sección y que su etiqueta haría negar —«Comprar», «Reembolsos»— se pulsan con `tocarVisible`).

extension CapturasUITests {

    // MARK: - Lienzo 3D: ¿se dibujó o está negro?

    /// Brillo medio (0 = negro, 1 = blanco) y variación de una región de la pantalla, sobre una cuadrícula de 32×32. Un lienzo 3D que
    /// no dibujó da media ≈ 0 y variación ≈ 0; con la escena dibujada la variación sube (asientos, escenario, zonas).
    func brilloDeLaRegion(_ marco: CGRect) -> (media: Double, variacion: Double)? {
        guard !marco.isNull, !marco.isInfinite, !marco.isEmpty else { return nil }
        let pantalla = XCUIScreen.main.screenshot().image
        guard let completa = pantalla.cgImage else { return nil }
        let ventana = app.windows.firstMatch.frame
        guard ventana.width > 0 else { return nil }
        let escala = CGFloat(completa.width) / ventana.width
        let limites = CGRect(x: 0, y: 0, width: completa.width, height: completa.height)
        let region = CGRect(
            x: marco.minX * escala, y: marco.minY * escala, width: marco.width * escala, height: marco.height * escala
        ).intersection(limites)
        guard !region.isNull, !region.isEmpty, let recorte = completa.cropping(to: region) else { return nil }
        let lado = 32
        var datos = [UInt8](repeating: 0, count: lado * lado * 4)
        let espacio = CGColorSpaceCreateDeviceRGB()
        let info = CGImageAlphaInfo.premultipliedLast.rawValue
        let dibujado: Bool = datos.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) -> Bool in
            guard let contexto = CGContext(
                data: bytes.baseAddress, width: lado, height: lado, bitsPerComponent: 8, bytesPerRow: lado * 4,
                space: espacio, bitmapInfo: info
            ) else { return false }
            contexto.interpolationQuality = .low
            contexto.draw(recorte, in: CGRect(x: 0, y: 0, width: lado, height: lado))
            return true
        }
        guard dibujado else { return nil }
        var suma = 0.0
        var sumaCuadrados = 0.0
        for i in 0..<(lado * lado) {
            let rojo = Double(datos[i * 4])
            let verde = Double(datos[i * 4 + 1])
            let azul = Double(datos[i * 4 + 2])
            let luz = (0.2126 * rojo + 0.7152 * verde + 0.0722 * azul) / 255.0
            suma += luz
            sumaCuadrados += luz * luz
        }
        let total = Double(lado * lado)
        let media = suma / total
        let varianza = max(sumaCuadrados / total - media * media, 0)
        return (media, varianza.squareRoot())
    }

    /// Espera hasta `maximo` segundos a que el lienzo de `elemento` deje de verse negro o liso. Devuelve una nota con lo medido (para la
    /// captura) y anota en el resumen si nunca dibujó: ESA captura no sirve y hay que decirlo.
    @discardableResult
    func esperarLienzoDibujado(_ elemento: XCUIElement, nombre: String, maximo: TimeInterval = 40, recortarEn tope: CGFloat? = nil) -> String {
        let limite = Date().addingTimeInterval(maximo)
        var ultima = "sin medida"
        while Date() < limite {
            guard elemento.exists else { break }
            // `tope`: la hoja o el panel de abajo tapan parte del visor y su texto daría «variación» con el lienzo negro; se mide solo lo de arriba.
            var marco = elemento.frame
            if let tope, marco.maxY > tope { marco.size.height = max(tope - marco.minY, 60) }
            if let medida = brilloDeLaRegion(marco) {
                ultima = String(format: "brillo %.2f, variación %.3f", medida.media, medida.variacion)
                // Brillo mínimo: los botones del visor (Precio, Listo…) dan «variación» aunque el lienzo siga negro (corrida 50714613471:
                // «dibujado» con brillo 0.01 sobre una captura negra).
                if medida.variacion > 0.015 && medida.media > 0.04 { return "lienzo dibujado (\(ultima))\(diagnosticoDel3D())" }
            }
            Thread.sleep(forTimeInterval: 2)
        }
        let diagnostico = diagnosticoDel3D()
        omitir("\(nombre): el lienzo 3D sigue negro o liso tras \(Int(maximo)) s (\(ultima)); la captura NO muestra el 3D dibujado\(diagnostico)")
        return "LIENZO NEGRO O LISO (\(ultima))\(diagnostico)"
    }

    /// El texto de diagnóstico del visor 3D (WebGL, tamaño del lienzo, llamadas de dibujo, píxeles con luz, archivos que no cargaron, brillo
    /// de la vista web). Existe solo en compilaciones DEBUG, en un elemento invisible `visor3d.diagnostico` (c0f7ca38). Sin él, cadena vacía.
    func diagnosticoDel3D() -> String {
        let elemento = porId("visor3d.diagnostico")
        guard elemento.waitForExistence(timeout: 2), let valor = elemento.value as? String, !valor.isEmpty else { return "" }
        let linea = valor.replacingOccurrences(of: "\n", with: " | ")
        return " · diagnóstico 3D: \(linea)"
    }

    /// Sube la ficha hasta que el centro del lienzo 3D quede entre el encabezado y el pie de compra. Al pasar de «Plano» a «3D» la ficha
    /// vuelve arriba y el lienzo queda bajo el pie: la corrida 50711465948 fotografió el héroe del evento y solo 200 pt del visor.
    func traerLienzoALaVista(_ visor: XCUIElement) {
        for _ in 0..<6 {
            guard visor.exists else { return }
            let marco = visor.frame
            let techo = techoDelPieDeCompra()
            if marco.midY > techo - 70 {
                deslizarArriba(0.3)
            } else if marco.midY < 170 {
                deslizarAbajo(0.2)
            } else {
                return
            }
            pausa(0.7)
        }
    }

    // MARK: - Comprador: la ficha de arriba a abajo

    /// La ficha del evento con mapa (Gala en el Foro) ya abierta: arriba, a media altura y al final.
    func fichaDeArribaAAbajo() {
        subirAlInicio(5)
        pausa(0.8)
        capturar("ficha-arriba")
        desplazar(2)
        capturarSiCambio("ficha-medio", motivo: "la ficha cabe casi entera: bajar dos veces no cambió nada")
        capturarAlFinal("ficha-abajo", maximo: 12, avisar: false)
        subirAlInicio(5)
    }

    // MARK: - Comprador: la cuenta

    /// Una fila del Perfil: se abre, se captura (arriba y abajo) y se vuelve. Solo se guarda si la pantalla nueva tapó el Perfil.
    func capturarFilaDelPerfil(_ fila: String, nombre: String) {
        guard irAPestana("Perfil") else {
            omitir("\(nombre): no se encontró la pestaña Perfil")
            return
        }
        pausa(1)
        subirAlInicio(3)
        // La fila del Perfil es un botón «Título, subtítulo». «Mis compras» dice «reembolsos» en su subtítulo y `tocar` lo niega por la
        // lista de palabras prohibidas: la corrida 50714613471 la dio por no encontrada. Esta fila solo navega (no reembolsa nada).
        let filaDelPerfil = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", fila + ",")).firstMatch
        var abierta = false
        if filaDelPerfil.waitForExistence(timeout: 4) {
            _ = desplazarHasta(filaDelPerfil, maximo: 10)
            if filaDelPerfil.tocable {
                tocarVisible(filaDelPerfil)
                abierta = true
            }
        }
        if !abierta { abierta = tocarTextoConDesplazamiento(fila, intentos: 10) }
        guard abierta else {
            omitir("\(nombre): no se encontró la fila «\(fila)» en el Perfil")
            volcar("sin-fila-\(nombre)")
            return
        }
        pausa(2.5)
        // Sigue en el Perfil si la fila «Título, subtítulo» sigue a la vista (un botón con «Transferencias» en su texto, como el estado vacío
        // «Aún no hay transferencias», NO cuenta: la corrida 50714613471 descartó así una pantalla que sí había abierto).
        let sigueElPerfil = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", fila + ",")).firstMatch
        if sigueElPerfil.exists && sigueElPerfil.tocable {
            omitir("\(nombre): al tocar «\(fila)» la pantalla no cambió (sigue el Perfil); no se guardó")
            volcar("sin-abrir-\(nombre)")
            return
        }
        capturar(nombre)
        capturarAlFinal("\(nombre)-abajo", maximo: 6, avisar: false)
        subirAlInicio(3)
        volver()
        pausa(1)
    }

    /// Mis compras, Transferencias, Guardados, Mis ventas en reventa, Datos y seguridad y Recordatorios (Abonos ya los hace `flujoDeAbonos`).
    func flujoDeCuentaDelComprador() {
        capturarFilaDelPerfil("Mis compras", nombre: "cuenta-mis-compras")
        capturarFilaDelPerfil("Transferencias", nombre: "cuenta-transferencias")
        capturarFilaDelPerfil("Guardados", nombre: "cuenta-guardados")
        capturarFilaDelPerfil("Datos y seguridad", nombre: "cuenta-datos-y-seguridad")
        capturarFilaDelPerfil("Recordatorios", nombre: "cuenta-recordatorios")
        reventaDesdeElPerfil()
    }

    /// «Mis ventas en reventa» abre Reventa en la pestaña «Mis ventas»; de ahí se miran «Vender» y «Comprar» (solo cambian de pestaña).
    func reventaDesdeElPerfil() {
        guard irAPestana("Perfil") else { return }
        pausa(1)
        subirAlInicio(3)
        guard tocarTextoConDesplazamiento("Mis ventas en reventa", intentos: 10) else {
            omitir("reventa-mis-ventas: no se encontró la fila «Mis ventas en reventa» en el Perfil")
            volcar("sin-fila-reventa")
            return
        }
        guard buscar([botonPorEtiqueta("Mis ventas")], timeout: 15) != nil else {
            omitir("reventa-mis-ventas: la fila no abrió Reventa")
            volcar("sin-reventa-perfil")
            volver()
            return
        }
        pausa(2.5)
        capturar("reventa-mis-ventas")
        mirarPestanasDeReventa()
        volver()
        pausa(1)
    }

    /// Reventa desde la pestaña Boletos: el botón «Reventa de boletos».
    func reventaDesdeBoletos() {
        guard irAPestana("Boletos") else { return }
        pausa(1.5)
        let entrada = botonPorEtiqueta("Reventa de boletos")
        guard entrada.waitForExistence(timeout: 6), entrada.tocable, tocar(entrada) else {
            omitir("reventa-comprar: la pestaña Boletos no trae «Reventa de boletos»")
            volcar("sin-boton-reventa")
            return
        }
        guard buscar([botonPorEtiqueta("Mis ventas")], timeout: 15) != nil else {
            omitir("reventa-comprar: el botón no abrió Reventa")
            volcar("sin-reventa-boletos")
            volver()
            return
        }
        pausa(2.5)
        capturar("reventa-comprar")
        capturarAlFinal("reventa-comprar-abajo", maximo: 5, avisar: false)
        subirAlInicio(3)
        mirarPestanasDeReventa()
        volver()
        pausa(1)
    }

    /// «Comprar», «Vender» y «Mis ventas» de Reventa: solo cambian de pestaña (por eso van con `tocarVisible`, que no pasa por la
    /// lista de etiquetas negadas; no se toca ningún anuncio ni «Poner en venta»).
    func mirarPestanasDeReventa() {
        for (chip, nombre) in [("Vender", "reventa-vender"), ("Mis ventas", "reventa-mis-ventas-lista"), ("Comprar", "reventa-comprar-lista")] {
            subirAlInicio(3)
            let boton = botonPorEtiqueta(chip)
            guard boton.waitForExistence(timeout: 4), boton.tocable else {
                omitir("\(nombre): no se encontró el selector «\(chip)» de Reventa")
                continue
            }
            tocarVisible(boton)
            pausa(2.5)
            capturarSiCambio(nombre, motivo: "elegir «\(chip)» no cambió la pantalla (ya estaba elegida)")
        }
    }

    // MARK: - Admin: Reportes, Reembolsos y Compradores

    /// La pestaña Reportes (ventas, periodos, liquidaciones, conciliación y la hoja de un evento).
    func capturarReportesDelAdmin() {
        cerrarHojasAbiertas()
        cerrarTeclado()
        guard pestana("Reportes") != nil ? irAPestana("Reportes") : abrirModuloDeMas("Reportes") else {
            omitir("reportes: no se encontró Reportes ni en la barra ni en Más (¿el rol no la trae?)")
            volcar("sin-reportes")
            return
        }
        let marcas: [XCUIElement] = [
            porEtiqueta("Ventas brutas"), porEtiqueta("Boleto promedio"), porEtiqueta("Promedio por venta"), porEtiqueta("Todavía no hay ventas"), botonPorEtiqueta("7 días")
        ]
        guard buscar(marcas, timeout: 30) != nil else {
            omitir("reportes: la pantalla no mostró ni cifras ni el aviso de vacío")
            volcar("sin-contenido-reportes")
            return
        }
        pausa(3)
        capturar("reportes")
        capturarAlFinal("reportes-abajo", maximo: 8, avisar: false)
        subirAlInicio(5)

        let chips: [(String, String)] = [
            ("7 días", "reportes-7-dias"), ("30 días", "reportes-30-dias"), ("Hoy", "reportes-hoy"),
            ("Cuentas", "reportes-liquidaciones"), ("Conciliación", "reportes-conciliacion"), ("Resumen", "reportes-ventas")
        ]
        for (chip, nombre) in chips {
            subirAlInicio(2)
            func chipALaVista() -> XCUIElement? {
                app.buttons.matching(NSPredicate(format: "label == %@", chip)).allElementsBoundByIndex
                    .first(where: { (c: XCUIElement) -> Bool in c.exists && c.tocable && c.frame.minY < 380 })
            }
            var encontrado: XCUIElement? = chipALaVista()
            // Con letra grande la fila de secciones no cabe: se desliza de lado sobre un chip que sí se ve.
            let vecinos: [String] = chip == "Resumen" ? ["Conciliación", "Cuentas"] : ["Cuentas", "Resumen"]
            for vecino in vecinos where encontrado == nil {
                let apoyo = app.buttons.matching(NSPredicate(format: "label == %@", vecino)).firstMatch
                guard apoyo.exists, apoyo.tocable else { continue }
                if chip == "Resumen" { apoyo.swipeRight() } else { apoyo.swipeLeft() }
                pausa(0.8)
                encontrado = chipALaVista()
            }
            guard let boton = encontrado else {
                omitir("\(nombre): no se encontró el chip «\(chip)» de Reportes a la vista")
                continue
            }
            tocarVisible(boton)
            pausa(3)
            capturarSiCambio(nombre, motivo: "elegir «\(chip)» no cambió la pantalla (ya estaba elegido)")
        }

        // La hoja de un evento (ventas por día, zona y canal). «Exportar a CSV» NO se toca.
        subirAlInicio(2)
        let evento = porEtiqueta("Gala en el Foro")
        if desplazarHasta(evento, maximo: 8), evento.exists, tocar(evento) {
            if buscar([botonPorEtiqueta("Exportar a CSV", exacto: false), porEtiqueta("Ventas · ")], timeout: 12) != nil {
                pausa(2)
                capturar("reportes-evento", nota: "hoja de ventas de «Gala en el Foro»")
                capturarAlFinal("reportes-evento-abajo", maximo: 5, avisar: false)
            } else {
                omitir("reportes-evento: al tocar el evento no se abrió su hoja")
                volcar("sin-hoja-reportes-evento")
            }
            cerrarHojasAbiertas()
        } else {
            omitir("reportes-evento: no se encontró «Gala en el Foro» en la lista de ocupación")
        }
    }

    /// Dentro de Órdenes: las secciones «Reembolsos» y «Compradores» (si el rol las trae). Termina en la sección «Órdenes».
    func capturarSeccionesDeOrdenesDelAdmin() {
        cerrarHojasAbiertas()
        cerrarTeclado()
        guard irAPestana("Ventas") else {
            omitir("ordenes-secciones: no se encontró la pestaña Ventas")
            return
        }
        pausa(1.5)
        subirAlInicio(3)
        for (chip, nombre, marca) in [
            ("Reembolsos", "reembolsos", "Reembolsos"), ("Clientes", "compradores", "Clientes")
        ] {
            let candidatos = app.buttons.matching(NSPredicate(format: "label == %@", chip)).allElementsBoundByIndex
            guard let boton = candidatos.first(where: { (c: XCUIElement) -> Bool in c.exists && c.tocable }) else {
                omitir("\(nombre): no se encontró la sección «\(chip)» en Ventas (¿el rol no la trae?)")
                continue
            }
            tocarVisible(boton)
            guard buscar([porEtiqueta(marca), botonPorEtiqueta("Por cerrar"), botonPorEtiqueta("Todos")], timeout: 20) != nil else {
                omitir("\(nombre): la sección no mostró su contenido")
                volcar("sin-\(nombre)")
                continue
            }
            pausa(3)
            capturar(nombre)
            capturarAlFinal("\(nombre)-abajo", maximo: 5, avisar: false)
            subirAlInicio(3)
        }
        // De vuelta a la lista de órdenes.
        let candidatas = app.buttons.matching(NSPredicate(format: "label == %@", "Todas")).allElementsBoundByIndex
        if let ordenes = candidatas.first(where: { (c: XCUIElement) -> Bool in c.exists && c.tocable && c.frame.minY < 380 }) {
            tocarVisible(ordenes)
            pausa(1.5)
        }
    }

    // MARK: - Admin: el 3D de un recinto

    /// Con la ficha de un evento abierta en Resumen: «Mapa en 3D» abre el visor con el mapa de ese evento; se captura y se vuelve.
    func capturarMapa3DDelEvento() {
        let boton = porId("admin.evento.mapa-3d")
        guard boton.waitForExistence(timeout: 6), boton.tocable || desplazarHasta(boton, maximo: 3) else {
            omitir("evento-mapa-3d: el Resumen del evento no trae «Mapa en 3D»")
            volcar("sin-mapa-3d-evento")
            return
        }
        tocarVisible(boton)
        let visor = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", "Recinto en 3D")).firstMatch
        if buscar([visor], timeout: 50) != nil {
            let esqueleto = porEtiqueta("Cargando el recinto en 3D")
            let limite = Date().addingTimeInterval(30)
            while esqueleto.exists && Date() < limite { pausa(1) }
            pausa(5)
            let nota = esperarLienzoDibujado(visor, nombre: "evento-mapa-3d")
            capturar("evento-mapa-3d", nota: nota)
        } else {
            omitir("evento-mapa-3d: el visor no apareció en 50 s")
            volcar("sin-visor-mapa-3d-evento")
        }
        let cerrar = porId("mapa.completo.cerrar")
        if cerrar.exists { tocarVisible(cerrar) } else { volver() }
        pausa(1.5)
        subirAlInicio()
    }

    /// Con el detalle de un recinto abierto: «Ver en 3D», se espera a que el lienzo dibuje y se captura; se vuelve al detalle.
    func capturarRecinto3D() {
        let boton = botonPorEtiqueta("Ver el recinto en 3D")
        guard boton.waitForExistence(timeout: 6), boton.tocable else {
            omitir("recinto-3d: el detalle del recinto no trae «Ver en 3D» a la vista")
            volcar("sin-ver-en-3d")
            return
        }
        tocarVisible(boton)
        let visor = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", "Recinto en 3D")).firstMatch
        guard buscar([visor], timeout: 50) != nil else {
            omitir("recinto-3d: el visor no apareció en 50 s (¿sin WebGL en el simulador o falló «Armando el 3D»?)")
            volcar("sin-visor-recinto-3d")
            volver()
            return
        }
        let esqueleto = porEtiqueta("Cargando el recinto en 3D")
        let limite = Date().addingTimeInterval(30)
        while esqueleto.exists && Date() < limite { pausa(1) }
        pausa(5)
        let nota = esperarLienzoDibujado(visor, nombre: "recinto-3d")
        capturar("recinto-3d", nota: nota)
        let explorar = porEtiqueta("Explorar el recinto en 3D")
        if explorar.exists && explorar.tocable {
            explorar.tap()
            pausa(2.5)
            capturar("recinto-3d-explorando", nota: "controles del visor")
        }
        volver()
        pausa(1.5)
    }
}
