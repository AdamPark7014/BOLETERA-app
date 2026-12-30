import XCTest

// Capturas del módulo de eventos del Admin (M-EVENTOS): crear con IA y paso a paso, editar por secciones, revisar y publicar,
// duplicar, cancelar y «Recintos y mapas». Las llama `testAdmin` (no son una prueba aparte para que el flujo
// `ios-capturas.yml` las corra con el perfil `admin` sin tocar el script).
//
// SIN IA REAL: la app se lanza con `-BT_DEMO_IA 1` (solo DEBUG, ver `AdminEvDemoParaCapturas`): «Armar borrador» contesta con un
// borrador de prueba que trae el origen de cada dato. Con ese borrador se CREA un evento en BORRADOR en la base desechable del runner
// (nada llega a producción) y sobre él se abren la edición, la lista para publicar, la hoja de cancelar y la del arte.
//
// REGLAS (las mismas del resto de las capturas): solo se MIRA y se cierra. Nunca se pulsa «Publicar evento», «Crear la copia»,
// «Cancelar el evento», «Sí, cancelar y devolver el dinero», «Armar el arte» (dentro de su hoja: llama a la IA) ni «Guardar».
// «Calcular el impacto» sí: es una proyección (`dryRun`) que no mueve nada. Las filas «Revisar y publicar» y «Armar el arte» de
// las listas se abren sin pasar por `tocar` (que se niega a pulsar cualquier cosa con «publicar»), solo ellas y solo para abrir su hoja.

extension CapturasUITests {

    // MARK: - Ayudas

    /// Una fila de lista o un botón cuyo nombre empieza con `titulo` («Datos, Nombre, descripción…» → «Datos»).
    /// Si hay varias (la ficha del evento sigue en el árbol debajo de la pantalla de edición), la ÚLTIMA: la de más arriba.
    func filaDeEventos(_ titulo: String) -> XCUIElement {
        let predicado = NSPredicate(format: "label == %@ OR label BEGINSWITH %@", titulo, titulo + ",")
        let consulta = app.buttons.matching(predicado)
        let cantidad = consulta.count
        return cantidad > 0 ? consulta.element(boundBy: cantidad - 1) : consulta.firstMatch
    }

    /// El botón con esa etiqueta que de verdad se ve y se puede tocar (los que quedaron tapados por una hoja o una pantalla
    /// completa siguen en el árbol de accesibilidad: se prefiere el último que sea tocable).
    func botonVisible(_ etiqueta: String) -> XCUIElement? {
        let todos = app.buttons.matching(NSPredicate(format: "label == %@", etiqueta)).allElementsBoundByIndex
        for boton in todos.reversed() where boton.exists && boton.tocable {
            return boton
        }
        return nil
    }

    /// Espera (hasta `timeout`) a que haya un botón así a la vista.
    func esperarBotonVisible(_ etiqueta: String, timeout: TimeInterval) -> XCUIElement? {
        let limite = Date().addingTimeInterval(timeout)
        repeat {
            if let boton = botonVisible(etiqueta) { return boton }
            Thread.sleep(forTimeInterval: 0.3)
        } while Date() < limite
        return nil
    }

    /// Abre una fila SIN pasar por `tocar` (ver arriba). Devuelve si la tocó.
    @discardableResult
    func abrirFilaDeEventos(_ titulo: String) -> Bool {
        let fila = filaDeEventos(titulo)
        guard fila.waitForExistence(timeout: 6) else { return false }
        _ = desplazarHasta(fila, maximo: 10)
        guard fila.exists, fila.tocable else { return false }
        tocarVisible(fila)
        pausa(1.0)
        return true
    }

    /// Espera a que una hoja (con su «Cerrar» a la vista) esté abierta.
    func hojaDeEventosAbierta(timeout: TimeInterval = 8) -> Bool {
        esperarBotonVisible("Cerrar", timeout: timeout) != nil
    }

    /// Cierra la hoja de arriba con su «Cerrar» y espera a que se vaya.
    func cerrarHojaDeEventos() {
        if let cerrar = botonVisible("Cerrar") {
            tocarVisible(cerrar)
            pausa(1.2)
            return
        }
        cerrarHoja()
    }

    /// El «Atrás» del encabezado de una pantalla completa (Crear, Editar, Recintos). Devuelve si lo tocó.
    @discardableResult
    func volverDePantallaCompleta() -> Bool {
        guard let atras = esperarBotonVisible("Atrás", timeout: 4) ?? esperarBotonVisible("Volver", timeout: 1) else { return false }
        tocarVisible(atras)
        pausa(1.2)
        return true
    }

    /// El campo de texto de una hoja (los de varias líneas salen como «textView»; el de una línea como «textField»).
    func campoDeTextoDeEventos() -> XCUIElement {
        let largo = app.textViews.firstMatch
        if largo.exists { return largo }
        return app.textFields.firstMatch
    }

    /// Cierra el teclado de un campo de varias líneas (su «Return» mete un salto de línea): se arrastra el contenido hacia abajo.
    func cerrarTecladoDeEventos() {
        guard app.keyboards.count > 0 else { return }
        if let listo = botonVisible("Listo") {
            listo.tap()
            pausa(0.8)
            if app.keyboards.count == 0 { return }
        }
        let desde = app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.2))
        let hasta = app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.45))
        desde.press(forDuration: 0.05, thenDragTo: hasta)
        pausa(0.8)
        if app.keyboards.count > 0 { cerrarTeclado() }
    }

    // MARK: - Lo que llama testAdmin

    /// La app muestra «Tu sesión venció» (un 401 cerró la sesión): el defecto de «Editar evento» en las corridas 50711493741 y 50713718009.
    func sesionVencidaEnPantalla() -> Bool {
        return porEtiqueta("Tu sesión venció").exists
    }

    /// Todo el módulo de eventos del Admin. Empieza y termina en la lista de Eventos.
    func capturarEventosDelAdmin() {
        cerrarHojasAbiertas()
        guard irAPestana("Eventos") else {
            omitir("eventos-administrar: no se encontró la pestaña Eventos")
            return
        }
        pausa(1.5)
        eventosEditarUnoPublicado()
        cerrarHojasAbiertas()
        guard irAPestana("Eventos") else { return }
        eventosCrearYEditarUnBorrador()
        cerrarHojasAbiertas()
    }

    // MARK: - Un evento publicado: el grupo «Evento» y la edición por secciones

    /// La pestaña «Gestionar» de la ficha del evento (el último chip, a medias fuera de la pantalla): se desliza la tira de chips si hace
    /// falta y se toca. Devuelve si quedó abierta.
    @discardableResult
    func abrirGestionarDeLaFicha() -> Bool {
        let gestionar = porId("admin-seccion-gestionar")
        guard gestionar.waitForExistence(timeout: 4) else { return false }
        if !gestionar.tocable {
            let vecino = porId("admin-seccion-dinero")
            if vecino.exists { vecino.swipeLeft() }
            pausa(0.8)
        }
        guard gestionar.tocable else { return false }
        tocarVisible(gestionar)
        pausa(1.2)
        return true
    }

    func eventosEditarUnoPublicado() {
        let candidatos = ["Gala en el Foro", "Concierto de Prueba", "Noche Indie", "Función de hoy", "Festival de Verano"]
        guard abrirFichaDeEvento(candidatos) else {
            omitir("editar-publicado: no se abrió la ficha de ningún evento")
            volcar("sin-evento-para-editar")
            return
        }
        // El grupo «Evento» de la ficha (solo ADMIN y SUPER_ADMIN): Editar, Revisar y publicar, Duplicar y Cancelar. En la ficha v4
        // viven en la pestaña «Gestionar» (la última de los chips): se abre antes de buscar la fila.
        abrirGestionarDeLaFicha()
        let editar = filaDeEventos("Editar evento")
        if desplazarHasta(editar, maximo: 12) {
            pausa(0.8)
            capturar("evento-detalle-grupo-evento", nota: "el grupo «Evento» de la ficha")
        } else {
            omitir("evento-detalle-grupo-evento: la ficha no trae la fila «Editar evento» (¿la cuenta no administra eventos?)")
            volcar("sin-grupo-evento")
            cerrarFichaDeEvento()
            return
        }
        guard abrirFilaDeEventos("Editar evento") else {
            omitir("editar-centro: no se pudo tocar «Editar evento»")
            cerrarFichaDeEvento()
            return
        }
        guard buscar([filaDeEventos("Zonas y precios")], timeout: 25) != nil else {
            if sesionVencidaEnPantalla() {
                omitir("editar-centro: SESIÓN PERDIDA al abrir «Editar evento» (la app muestra «Tu sesión venció»); el arreglo 7919db37 no bastó")
            }
            omitir("editar-centro: no apareció la lista de secciones del evento")
            volcar("sin-editar-centro")
            volverDePantallaCompleta()
            cerrarFichaDeEvento()
            return
        }
        pausa(1.5)
        capturar("editar-centro")
        capturarAlFinal("editar-centro-abajo", maximo: 6, avisar: false)
        subirAlInicio(4)

        let secciones: [(fila: String, captura: String)] = [
            ("Datos", "editar-datos"), ("Horarios", "editar-horarios"), ("Políticas", "editar-politicas"),
            ("Mapa del recinto", "editar-mapa"), ("Zonas y precios", "editar-zonas"), ("Fases de venta", "editar-fases"),
            ("Tipos de comprador", "editar-tipos"), ("Canales de venta", "editar-canales"), ("Artistas", "editar-artistas")
        ]
        for seccion in secciones {
            capturarSeccionDeEdicion(fila: seccion.fila, captura: seccion.captura)
        }

        capturarFechasDelEvento()

        // 7919db37: editar un evento ya no debe cerrar la sesión. Se comprueba aquí, después de abrir las nueve secciones.
        if sesionVencidaEnPantalla() {
            omitir("editar-secciones: SESIÓN PERDIDA tras abrir las secciones de «Editar evento» (la app muestra «Tu sesión venció»)")
            volcar("sesion-perdida-al-editar")
        } else {
            capturadas.append("(comprobado) abrir «Editar evento» y sus nueve secciones no cerró la sesión del Admin")
        }

        // La revisión de un evento ya publicado («Ver la revisión»).
        if abrirFilaDeEventos("Ver la revisión") || abrirFilaDeEventos("Revisar y publicar") {
            if hojaDeEventosAbierta(timeout: 12) {
                pausa(1.5)
                capturar("publicar-revision-publicado")
                capturarAlFinal("publicar-revision-publicado-abajo", maximo: 6, avisar: false)
            } else {
                omitir("publicar-revision-publicado: no se abrió la hoja de la revisión")
                volcar("sin-hoja-publicar")
            }
            cerrarHojaDeEventos()
        } else {
            omitir("publicar-revision-publicado: no se encontró la tarjeta de la revisión")
        }

        // Duplicar: solo se mira la hoja («Crear la copia» no se toca).
        subirAlInicio(3)
        if abrirFilaDeEventos("Duplicar evento") {
            if hojaDeEventosAbierta() {
                pausa(1)
                capturar("duplicar")
            } else {
                omitir("duplicar: no se abrió la hoja")
                volcar("sin-hoja-duplicar")
            }
            cerrarHojaDeEventos()
        } else {
            omitir("duplicar: no se encontró la fila «Duplicar evento»")
        }

        // Cancelar: motivo, faltas y proyección con dryRun (no mueve dinero). «Cancelar el evento» no se toca.
        if abrirFilaDeEventos("Cancelar evento") {
            if hojaDeEventosAbierta() {
                pausa(1)
                capturar("cancelar-motivo")
                flujoDeCancelarSoloMirar(prefijo: "cancelar", escribirElNombre: nil)
            } else {
                omitir("cancelar-motivo: no se abrió la hoja")
                volcar("sin-hoja-cancelar")
            }
            cerrarHojaDeEventos()
        } else {
            omitir("cancelar-motivo: no se encontró la fila «Cancelar evento»")
        }

        volverDePantallaCompleta()
        pausa(1)
        cerrarFichaDeEvento()
    }

    /// «Fechas» ocupa la pantalla (no es una hoja): la lista, una fecha y «Agregar fechas». Solo se mira, no se guarda nada.
    func capturarFechasDelEvento() {
        guard abrirFilaDeEventos("Fechas") else {
            omitir("fechas: no se encontró la fila «Fechas»")
            return
        }
        let agregar = app.buttons["fechas.agregar"].firstMatch
        guard agregar.waitForExistence(timeout: 20) else {
            omitir("fechas: no se abrió la pantalla de fechas")
            volcar("sin-fechas")
            return
        }
        pausa(1.5)
        capturar("fechas")
        let una = app.buttons["fechas.fecha"].firstMatch
        if una.exists, una.tocable {
            una.tap()
            if hojaDeEventosAbierta() {
                pausa(1)
                capturar("fechas-una")
            }
            cerrarHojaDeEventos()
        }
        agregar.tap()
        if hojaDeEventosAbierta() {
            pausa(1)
            capturar("fechas-agregar")
        } else {
            omitir("fechas-agregar: no se abrió la hoja")
        }
        cerrarHojaDeEventos()
        app.buttons["Atrás"].firstMatch.tap()
        pausa(1)
    }

    /// Abre una sección del centro de edición, la captura y la cierra sin guardar nada.
    func capturarSeccionDeEdicion(fila: String, captura: String) {
        guard abrirFilaDeEventos(fila) else {
            omitir("\(captura): no se encontró la fila «\(fila)» (el evento puede no dejar editar esta sección)")
            return
        }
        guard hojaDeEventosAbierta(timeout: 10) else {
            omitir("\(captura): al tocar «\(fila)» no se abrió su hoja")
            volcar("sin-hoja-\(captura)")
            return
        }
        pausa(2)
        capturar(captura)
        capturarAlFinal("\(captura)-abajo", maximo: 6, avisar: false)
        cerrarHojaDeEventos()
        // Si la hoja preguntó algo al cerrar (cambios sin guardar), no hubo cambios: no debería. Se comprueba que se fue.
        if botonVisible("Cerrar") != nil {
            omitir("\(captura): la hoja no se cerró con «Cerrar»; se intenta cerrarla de otra forma")
            cerrarHoja()
        }
        subirAlInicio(2)
    }

    /// Dentro de la hoja «Cancelar evento» YA abierta: faltas, motivo, causa, proyección (dryRun) y, si se pide, el nombre escrito.
    /// NUNCA toca «Cancelar el evento» ni la confirmación.
    func flujoDeCancelarSoloMirar(prefijo: String, escribirElNombre nombre: String?) {
        // Sin nada escrito: «Calcular el impacto» dice qué falta (no manda nada al servidor).
        if tocarTexto("Calcular el impacto", exacto: true, espera: 5) {
            pausa(0.8)
            capturar("\(prefijo)-motivo-faltas")
        } else {
            omitir("\(prefijo)-motivo-faltas: no se encontró «Calcular el impacto»")
        }
        let campo = campoDeTextoDeEventos()
        if campo.waitForExistence(timeout: 4) {
            escribir(campo, "Prueba de las capturas: no se cancela nada")
            cerrarTecladoDeEventos()
        } else {
            omitir("\(prefijo)-impacto: no se encontró el campo del motivo")
            return
        }
        guard tocarTexto("Del organizador", exacto: true, espera: 4) else {
            omitir("\(prefijo)-impacto: no se encontró la opción «Del organizador»")
            return
        }
        pausa(0.6)
        capturar("\(prefijo)-motivo-listo")
        guard tocarTexto("Calcular el impacto", exacto: true, espera: 5) else {
            omitir("\(prefijo)-impacto: no se encontró «Calcular el impacto»")
            return
        }
        // La proyección (dryRun) tarda un momento.
        guard buscar([porEtiqueta("Esto es lo que pasaría")], timeout: 25) != nil else {
            omitir("\(prefijo)-impacto: no llegó la proyección del servidor")
            volcar("sin-impacto-\(prefijo)")
            return
        }
        pausa(1)
        capturar("\(prefijo)-impacto")
        capturarAlFinal("\(prefijo)-impacto-abajo", maximo: 5, avisar: false)
        if let nombre {
            let campoNombre = app.textFields.firstMatch
            if campoNombre.waitForExistence(timeout: 4) {
                escribir(campoNombre, nombre)
                cerrarTeclado()
                pausa(0.8)
                capturar("\(prefijo)-nombre-escrito", nota: "con el nombre del evento escrito el botón rojo se enciende; NO se toca")
            } else {
                omitir("\(prefijo)-nombre-escrito: no se encontró el campo del nombre del evento")
            }
        }
    }

    // MARK: - Crear: IA (sin IA real) y paso a paso; después, editar el borrador que se creó

    func eventosCrearYEditarUnBorrador() {
        let crear = botonPorEtiqueta("Crear evento")
        guard crear.waitForExistence(timeout: 8) else {
            omitir("crear-elegir: la lista de Eventos no trae el botón «Crear» (¿la cuenta no administra eventos?)")
            volcar("sin-boton-crear")
            return
        }
        subirAlInicio(2)
        guard tocar(crear) else {
            omitir("crear-elegir: no se pudo tocar «Crear»")
            return
        }
        guard capturarPantalla("crear-elegir", esperando: [porEtiqueta("¿Cómo lo quieres armar?")], timeout: 10) else {
            cerrarHojasAbiertas()
            return
        }

        // Paso a paso: el primer paso y lo que dice «Siguiente» con el formulario vacío.
        if tocarTexto("Paso a paso", espera: 5) {
            if buscar([porEtiqueta("Datos")], timeout: 6) != nil || buscar([botonPorEtiqueta("Siguiente")], timeout: 6) != nil {
                pausa(1)
                capturar("crear-manual-paso1")
                if tocarTexto("Siguiente", exacto: true, espera: 4) {
                    pausa(1)
                    capturar("crear-manual-paso1-faltas", nota: "«Siguiente» con el título vacío")
                }
            } else {
                omitir("crear-manual-paso1: no apareció el primer paso")
                volcar("sin-crear-manual")
            }
            // Vuelve a «¿Cómo lo quieres armar?» con el «Atrás» de abajo.
            if tocarTexto("Atrás", exacto: true, espera: 4) { pausa(1) }
        } else {
            omitir("crear-manual-paso1: no se encontró «Paso a paso»")
        }

        // Con IA (sin IA real: el borrador de prueba).
        if buscar([porEtiqueta("¿Cómo lo quieres armar?")], timeout: 5) == nil {
            omitir("crear-ia: no se volvió a la pantalla de elegir")
            volcar("sin-elegir-de-vuelta")
            cerrarCrear()
            return
        }
        guard tocarTexto("Con IA", espera: 5) else {
            omitir("crear-ia: no se encontró «Con IA»")
            cerrarCrear()
            return
        }
        guard capturarPantalla("crear-ia", esperando: [porEtiqueta("Tu frase")], timeout: 8) else {
            cerrarCrear()
            return
        }
        if tocarTexto("Probar con un ejemplo", espera: 4) {
            pausa(0.8)
            capturar("crear-ia-ejemplo")
        }
        guard tocarTexto("Armar borrador", exacto: true, espera: 5) else {
            omitir("crear-ia-pensando: no se encontró «Armar borrador»")
            cerrarCrear()
            return
        }
        capturarPantalla("crear-ia-pensando", esperando: [porEtiqueta("Armando tu borrador")], timeout: 6)
        // El borrador de prueba tarda unos 3 s (más lo que tarde `admin/venues`).
        guard buscar([porEtiqueta("Revisa el borrador")], timeout: 60) != nil else {
            omitir("crear-revision: no llegó el borrador de prueba (¿la app se lanzó sin -BT_DEMO_IA?)")
            volcar("sin-revision")
            capturar("crear-ia-sin-borrador")
            cerrarCrear()
            return
        }
        pausa(1.5)
        capturar("crear-revision")
        for i in 1...4 {
            deslizarArriba()
            pausa(0.8)
            if !capturarSiCambio("crear-revision-\(i)", motivo: "la revisión ya no baja más") { break }
        }
        // El recinto trae plano: el cartel dijo el precio de VIP y falta el de las demás zonas.
        let demas = porId("admin-crear-precio-demas")
        for _ in 0..<6 where !(demas.exists && demas.isHittable) {
            deslizarAbajo()
            pausa(0.5)
        }
        if demas.exists && demas.isHittable {
            capturar("crear-precios-por-zona")
            tocarVisible(demas)
            pausa(1)
            capturar("crear-precios-por-zona-llenos")
        } else {
            omitir("crear-precios-por-zona: no se vio «Poner … a las demás»")
        }
        subirAlInicio(8)

        // Crear el BORRADOR de prueba (base desechable del runner).
        // Por identificador: el «Crear evento» de la lista de Eventos sigue debajo con la misma etiqueta.
        let crearElBorrador = porId("admin-crear-confirmar")
        guard crearElBorrador.waitForExistence(timeout: 6) else {
            omitir("crear-creado: no se encontró el botón «Crear evento» de la revisión")
            volcar("sin-boton-crear-evento")
            cerrarCrear()
            return
        }
        tocarVisible(crearElBorrador)
        if buscar([porEtiqueta("Evento creado")], timeout: 45) != nil {
            pausa(2.5)
            capturar("crear-creado")
        } else {
            omitir("crear-creado: el alta no terminó en 45 s o falló (se captura lo que haya)")
            volcar("sin-evento-creado")
            capturar("crear-fallo")
            cerrarCrear()
            return
        }
        guard tocarTexto("Editar", exacto: true, espera: 6) else {
            omitir("editar-borrador: no se encontró «Editar» en «Evento creado»")
            cerrarCrear()
            return
        }
        // El borrador se abre en su centro de edición (la pantalla de crear baja y, medio segundo después, sube la de editar).
        guard buscar([filaDeEventos("Zonas y precios")], timeout: 30) != nil else {
            omitir("editar-borrador: no se abrió el centro de edición del borrador")
            volcar("sin-editar-borrador")
            cerrarHojasAbiertas()
            return
        }
        pausa(2)
        capturar("editar-borrador")
        capturarAlFinal("editar-borrador-abajo", maximo: 6, avisar: false)
        subirAlInicio(4)

        // Revisar y publicar (el borrador no está listo: la lista dice qué falta y cada punto trae su botón). «Publicar evento» no se toca.
        if abrirFilaDeEventos("Revisar y publicar") {
            if hojaDeEventosAbierta(timeout: 12) {
                pausa(2)
                capturar("publicar-lista")
                capturarAlFinal("publicar-lista-abajo", maximo: 6, avisar: false)
            } else {
                omitir("publicar-lista: no se abrió la hoja")
                volcar("sin-hoja-publicar-borrador")
            }
            cerrarHojaDeEventos()
        } else {
            omitir("publicar-lista: no se encontró «Revisar y publicar»")
        }

        // El arte: solo se mira la hoja (el botón que arma el arte llama a la IA y no se toca).
        if abrirFilaDeEventos("Arte del evento") {
            if hojaDeEventosAbierta() {
                pausa(1.5)
                capturar("arte-hoja")
            } else {
                omitir("arte-hoja: no se abrió la hoja del arte")
                volcar("sin-hoja-arte")
            }
            cerrarHojaDeEventos()
        } else {
            omitir("arte-hoja: no se encontró la fila «Arte del evento»")
        }

        // Cancelar el borrador (sin órdenes): proyección y nombre escrito; el botón rojo queda sin tocar.
        subirAlInicio(3)
        if abrirFilaDeEventos("Cancelar evento") {
            if hojaDeEventosAbierta() {
                pausa(1)
                flujoDeCancelarSoloMirar(prefijo: "cancelar-borrador", escribirElNombre: "Noche de Prueba en vivo")
            } else {
                omitir("cancelar-borrador: no se abrió la hoja")
            }
            cerrarHojaDeEventos()
        }

        volverDePantallaCompleta()
        pausa(2)
        cerrarHojasAbiertas()
        if buscar([porEtiqueta("Eventos")], timeout: 6) != nil {
            capturar("eventos-con-borrador", nota: "la lista ya trae el borrador de prueba")
        }
    }

    /// Cierra la pantalla «Crear evento» con su «Atrás» hasta que se vaya (hay hasta tres niveles: IA o paso a paso → elegir → fuera).
    func cerrarCrear() {
        for _ in 0..<4 {
            if botonVisible("Atrás") == nil { return }
            if !volverDePantallaCompleta() { break }
        }
    }

    // MARK: - Recintos y mapas (Perfil › Administración)

    /// «Facturación» desde Más: la lista, los datos fiscales, un comprobante y elegir la orden. Solo se mira: nunca se timbra.
    func capturarFacturacion() {
        guard abrirModuloDeMas("Facturación") else {
            omitir("facturacion: Más no trae «Facturación»")
            return
        }
        guard buscar([porEtiqueta("Comprobantes"), porEtiqueta("Faltan tus datos fiscales")], timeout: 30) != nil else {
            omitir("facturacion: no abrió la lista")
            volcar("sin-facturacion")
            app.buttons["Atrás"].firstMatch.tap()
            return
        }
        pausa(2)
        capturar("facturacion")
        for (boton, nombre) in [
            ("facturacion.datos", "facturacion-datos"), ("facturacion.comprobante", "facturacion-comprobante"),
            ("facturacion.facturar", "facturacion-elegir-orden"),
        ] {
            let elemento = app.buttons[boton].firstMatch
            guard elemento.exists else { continue }
            tocarVisible(elemento)
            if hojaDeEventosAbierta() {
                pausa(2.5)
                capturar(nombre)
            }
            cerrarHojaDeEventos()
            pausa(1)
        }
        app.buttons["Atrás"].firstMatch.tap()
        pausa(1)
    }

    /// Marca y tienda, Artistas, Promotores y Abonos desde Más. Solo se mira: no se guarda, no se borra ni se da acceso a nadie.
    func capturarMiOrganizacion() {
        capturarModuloDeMas(
            "Marca y tienda", nombre: "marca", espera: ["Identidad", "Guardar cambios"], hojas: [], alFinal: true)
        capturarModuloDeMas(
            "Artistas", nombre: "artistas", espera: ["Nuevo artista", "Todavía no hay artistas"],
            hojas: [("artistas.fila", "artistas-ficha"), ("artistas.nuevo", "artistas-nuevo")])
        capturarModuloDeMas(
            "Promotores", nombre: "promotores", espera: ["Próximos", "Todavía no hay eventos"],
            hojas: [("promotores.evento", "promotores-evento")])
        capturarModuloDeMas(
            "Abonos", nombre: "abonos", espera: ["Crear abono", "Todavía no hay abonos"],
            hojas: [("abonos.fila", "abonos-ficha"), ("abonos.nuevo", "abonos-nuevo")], segunda: ("Membresías", "membresias"))
    }

    private func capturarModuloDeMas(
        _ modulo: String, nombre: String, espera: [String], hojas: [(String, String)], alFinal: Bool = false,
        segunda: (String, String)? = nil
    ) {
        guard abrirModuloDeMas(modulo) else {
            omitir("\(nombre): Más no trae «\(modulo)»")
            return
        }
        guard buscar(espera.map { (t: String) -> XCUIElement in porEtiqueta(t) }, timeout: 30) != nil else {
            omitir("\(nombre): no abrió la pantalla")
            volcar("sin-\(nombre)")
            volverDePantallaCompleta()
            return
        }
        pausa(2)
        capturar(nombre)
        if alFinal {
            capturarAlFinal("\(nombre)-abajo", maximo: 5, avisar: false)
            subirAlInicio(5)
        }
        for (boton, captura) in hojas {
            let elemento = app.buttons[boton].firstMatch
            guard elemento.exists else { continue }
            tocarVisible(elemento)
            if hojaDeEventosAbierta() {
                pausa(2)
                capturar(captura)
            }
            cerrarHojaDeEventos()
            pausa(1)
        }
        if let segunda, tocarTexto(segunda.0, espera: 5) {
            pausa(2.5)
            capturar(segunda.1)
        }
        volverDePantallaCompleta()
        pausa(1)
    }

    /// Módulos › «Mensajes»: lo que espera respuesta y una conversación. Solo se mira: no se envía nada. Termina en Módulos.
    func capturarMensajes() {
        guard abrirModuloDeMas("Mensajes") else {
            omitir("mensajes: Módulos no trae «Mensajes»")
            return
        }
        guard buscar([porEtiqueta("abrimos puertas"), porEtiqueta("Estás al día")], timeout: 30) != nil else {
            omitir("mensajes: no abrió la pantalla")
            volcar("sin-mensajes")
            app.buttons["Atrás"].firstMatch.tap()
            return
        }
        pausa(2)
        capturar("mensajes")
        if let fila = buscar([porEtiqueta("abrimos puertas")], timeout: 5) {
            tocarVisible(fila)
            if buscar([app.buttons["Marcar resuelta"].firstMatch], timeout: 20) != nil {
                pausa(2)
                capturar("mensajes-conversacion")
            }
            app.buttons["Atrás"].firstMatch.tap()
            pausa(1)
        }
        app.buttons["Atrás"].firstMatch.tap()
        pausa(1)
    }

    /// «Pagos» desde Módulos: la lista y el detalle de uno. Solo se mira: no se marca ninguno.
    func capturarPagos() {
        guard abrirModuloDeMas("Pagos") else {
            omitir("pagos: Módulos no trae «Pagos»")
            return
        }
        guard buscar([porEtiqueta("Por pagar")], timeout: 30) != nil else {
            omitir("pagos: no abrió la pantalla")
            volcar("sin-pagos")
            app.buttons["Atrás"].firstMatch.tap()
            return
        }
        pausa(2)
        capturar("pagos")
        let pago = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Vendido")).firstMatch
        if pago.exists {
            tocarVisible(pago)
            if hojaDeEventosAbierta() {
                pausa(2)
                capturar("pagos-detalle")
            }
            cerrarHojaDeEventos()
            pausa(1)
        }
        app.buttons["Atrás"].firstMatch.tap()
        pausa(1)
    }

    /// «Cajas» desde Más: las abiertas, un corte, las ventas sin red y las reglas. Solo se mira: no se atiende ni se guarda nada.
    func capturarCajas() {
        guard abrirModuloDeMas("Cajas") else {
            omitir("cajas: Más no trae «Cajas»")
            return
        }
        guard buscar([porEtiqueta("Cortes de caja"), porEtiqueta("Reglas del corte")], timeout: 30) != nil else {
            omitir("cajas: no abrió la pantalla")
            volcar("sin-cajas")
            app.buttons["Atrás"].firstMatch.tap()
            return
        }
        pausa(2)
        capturar("cajas")
        for (boton, nombre) in [("cajas.sinred", "cajas-sin-red"), ("cajas.corte", "cajas-corte"), ("cajas.reglas", "cajas-reglas")] {
            let elemento = app.buttons[boton].firstMatch
            guard elemento.exists else { continue }
            tocarVisible(elemento)
            if hojaDeEventosAbierta() {
                pausa(2.5)
                capturar(nombre)
            }
            cerrarHojaDeEventos()
            pausa(1)
        }
        app.buttons["Atrás"].firstMatch.tap()
        pausa(1)
    }

    /// Más › «Comisiones e IVA»: simulador, un concepto y las tasas. Solo se mira. Termina en Más.
    func capturarCobros() {
        guard abrirModuloDeMas("Comisiones e IVA") else {
            omitir("cobros: Más no trae «Comisiones e IVA» (¿la cuenta no es ADMIN ni SUPER_ADMIN?)")
            return
        }
        guard buscar([porEtiqueta("Al comprador"), porEtiqueta("Tasas")], timeout: 30) != nil else {
            omitir("cobros: no abrieron las comisiones")
            volcar("sin-cobros")
            app.buttons["Atrás"].firstMatch.tap()
            return
        }
        pausa(2)
        capturar("cobros")
        let concepto = app.buttons["cobros.concepto"].firstMatch
        if concepto.exists, desplazarHasta(concepto, maximo: 4) {
            tocarVisible(concepto)
            if hojaDeEventosAbierta() {
                pausa(1.5)
                capturar("cobros-concepto")
            }
            cerrarHojaDeEventos()
        }
        let tasas = app.buttons["cobros.tasas"].firstMatch
        if tasas.exists, desplazarHasta(tasas, maximo: 10) {
            capturar("cobros-tasas")
            tocarVisible(tasas)
            if hojaDeEventosAbierta() {
                pausa(1)
                capturar("cobros-tasas-hoja")
            }
            cerrarHojaDeEventos()
        }
        app.buttons["Atrás"].firstMatch.tap()
        pausa(1)
    }

    /// Desde el Perfil ya abierto: la fila «Recintos y mapas», la lista de recintos y el detalle de uno. Termina en el Perfil.
    func capturarRecintosDelPerfil() {
        let fila = filaDeEventos("Recintos")
        guard desplazarHasta(fila, maximo: 10) else {
            omitir("recintos: Más no trae «Recintos» (¿la cuenta no es ADMIN, SUPER_ADMIN ni VENUE_MANAGER?)")
            volcar("sin-fila-recintos")
            return
        }
        pausa(0.6)
        capturar("perfil-recintos-fila", nota: "la tarjeta «Recintos» en Más")
        tocarVisible(fila)
        pausa(1.5)
        guard buscar([porEtiqueta("Foro Central"), porEtiqueta("Todavía no hay recintos")], timeout: 30) != nil else {
            omitir("recintos: no llegó la lista de recintos")
            volcar("sin-lista-recintos")
            volverDePantallaCompleta()
            return
        }
        pausa(3)
        capturar("recintos")
        capturarAlFinal("recintos-abajo", maximo: 4, avisar: false)
        subirAlInicio(4)
        capturarArmadoDelMapa()
        if tocarTextoConDesplazamiento("Foro Central", intentos: 6) {
            pausa(4)
            capturar("recinto-detalle")
            capturarAlFinal("recinto-detalle-abajo", maximo: 6, avisar: false)
            subirAlInicio(4)
            // Ronda 1: «Ver en 3D» del recinto, ya dibujado.
            capturarRecinto3D()
            capturarPlanoDelRecinto()
            capturarBloqueoDelRecinto()
            volverDePantallaCompleta()
            pausa(1)
        } else {
            omitir("recinto-detalle: no se encontró «Foro Central» en la lista")
        }
        volverDePantallaCompleta()
        pausa(1.2)
        // Si «Recintos y mapas» sigue a pantalla completa (su «Atrás» no se encontró), el gesto del borde izquierdo la cierra.
        for _ in 0..<2 where botonVisible("Atrás") != nil || botonVisible("Volver") != nil {
            volverDePantallaCompleta()
        }
    }

    /// Con la lista de recintos abierta: un recinto sin mapa abre «Crear el mapa» (124); de ahí, desde un plano y descríbela (125, 126).
    /// No arma nada: solo mira y regresa a la lista.
    func capturarArmadoDelMapa() {
        guard tocarTexto("Sin mapa", espera: 3) else {
            omitir("recinto-sin-mapa: la lista no trae un recinto «Sin mapa» (todos tienen mapa en este seed)")
            return
        }
        pausa(2.5)
        capturar("recinto-crear-mapa", nota: "recinto sin mapa: elegir cómo armarlo (plano, descripción o plantilla)")
        if tocarTexto("Foto o PDF de un plano", espera: 4) {
            pausa(1.5)
            capturar("recinto-crear-plano", nota: "desde un plano: cámara, Fotos o archivo")
            volverDePantallaCompleta()
            pausa(1)
        }
        if tocarTexto("Descríbela con IA", espera: 4) {
            pausa(1.5)
            capturar("recinto-crear-describir", nota: "descríbela: texto o voz y ejemplos")
            volverDePantallaCompleta()
            pausa(1)
        }
        volverDePantallaCompleta()
        pausa(1.5)
    }

    /// Con la ficha de un recinto abierta: «Ver plano» (131) y una zona elegida. Termina en la ficha.
    func capturarPlanoDelRecinto() {
        guard tocarTexto("Ver plano", espera: 6) else {
            omitir("recinto-plano: la ficha no trae «Ver plano»")
            volcar("sin-ver-plano")
            return
        }
        pausa(3.5)
        capturar("recinto-plano", nota: "el plano del recinto: mapa, zonas y «Editar con IA»")
        let zona = app.buttons.matching(NSPredicate(format: "label ENDSWITH %@", "lugares")).firstMatch
        if zona.waitForExistence(timeout: 3), zona.tocable {
            tocarVisible(zona)
            pausa(1.5)
            capturar("recinto-plano-zona", nota: "una zona elegida: cambiar nombre, color y nivel")
        }
        volverDePantallaCompleta()
        pausa(1.2)
    }

    /// Con la ficha de un recinto abierta: «Bloquear lugares» (133 y 134). Elige un lugar y abre el motivo, pero no bloquea nada.
    func capturarBloqueoDelRecinto() {
        guard tocarTexto("Bloquear lugares", espera: 4) else {
            omitir("recinto-bloqueo: la ficha no trae «Bloquear lugares»")
            return
        }
        pausa(3)
        capturar("recinto-bloqueo", nota: "bloquear lugares: el evento a elegir o el mapa de la zona")
        // Con varios eventos primero se elige uno.
        if porEtiqueta("¿De qué evento?").exists {
            let evento = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "·")).firstMatch
            if evento.waitForExistence(timeout: 3), evento.tocable {
                tocarVisible(evento)
                pausa(3.5)
                capturar("recinto-bloqueo-mapa", nota: "el mapa de una zona con sus lugares")
            }
        }
        // Un toque en medio del mapa elige el lugar más cercano (si lo hay).
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.42)).tap()
        pausa(1)
        capturar("recinto-bloqueo-seleccion", nota: "un lugar elegido, listo para bloquear")
        let bloquear = app.buttons.matching(NSPredicate(format: "label == %@", "Bloquear lugares")).firstMatch
        if bloquear.exists, bloquear.isEnabled, bloquear.tocable {
            tocarVisible(bloquear)
            pausa(1.5)
            capturar("recinto-bloqueo-motivo", nota: "motivo y categoría del bloqueo (no se envía)")
            tocarTexto("Cerrar", exacto: true, espera: 3)
            pausa(1)
        }
        volverDePantallaCompleta()
        pausa(1.2)
    }

    // MARK: - Promotor: no ve nada de lo anterior

    /// Con el Perfil del Promotor abierto: ni «Recintos y mapas» ni «Equipo» (su cuenta solo usa `promoter/*`).
    func comprobarQueElPromotorNoAdministra() {
        subirAlInicio(2)
        pausa(0.6)
        var vistas: [String] = []
        for titulo in ["Recintos y mapas", "Equipo", "Crear evento", "Editar evento"] {
            _ = desplazarHastaSiExiste(filaDeEventos(titulo))
            if filaDeEventos(titulo).exists { vistas.append(titulo) }
        }
        if vistas.isEmpty {
            capturadas.append("(comprobado) el Promotor no ve «Recintos y mapas», «Equipo», «Crear evento» ni «Editar evento»")
        } else {
            omitir("DEFECTO DE PERMISOS: el Promotor ve \(vistas.joined(separator: ", ")) y su cuenta no puede usarlo")
            volcar("promotor-ve-administracion")
        }
    }

    /// Baja un poco buscando un elemento, sin fallar si no está.
    func desplazarHastaSiExiste(_ elemento: XCUIElement) -> Bool {
        if elemento.exists { return true }
        for _ in 0..<4 {
            deslizarArriba(0.4)
            pausa(0.5)
            if elemento.exists { return true }
        }
        return false
    }
}
