import Foundation

// M-EVENTOS (iOS) · las hojas de venta: fases, tipos de comprador, canales y artistas. La lógica de negocio (qué falta, qué cuerpo
// se manda) ya vive en `AdminEventosEdicion.swift` y se usa tal cual; aquí solo está lo que decide cómo se ESCRIBE una fila, un
// aviso o un valor en pantalla, para probarlo sin pantalla (`AdminEvVentaTests`). Los textos son los de Android
// (`HojasDeVenta.kt` y `HojaCanalesDeVenta`).

/// Una opción con nombre para un chip (el tipo de una fase).
struct AdminEvVentaOpcion: Equatable, Identifiable {
    let id: String
    let nombre: String
}

/// Un reparto de canales listo para elegirse de un toque.
struct AdminEvVentaReparto: Equatable, Identifiable {
    let id: String
    let nombre: String
    let canales: AdminEvCanales
}

/// Un artista del cartel con su lugar en la lista: el lugar decide qué flechas se pueden tocar.
struct AdminEvVentaArtistaConIndice: Equatable, Identifiable {
    let indice: Int
    let artista: AdminEvArtista

    var id: String { artista.artistaId }
}

enum AdminEvVentaReglas {

    // MARK: Textos

    /// Lo que se dice cuando el servidor contesta 403 al cargar una hoja de venta.
    static let sinPermiso: String = "Tu cuenta no puede hacer esto. Solo administración crea y cambia eventos."

    static let avisoDeTope: String = "Ya son \(AdminEvEdicion.maximoDeArtistas) artistas: ese es el máximo."

    // MARK: Fases

    /// Los cinco tipos de fase como opciones de chip.
    static let tiposDeFase: [AdminEvVentaOpcion] = AdminEvFases.tipos.map { (t: (clave: String, nombre: String)) -> AdminEvVentaOpcion in
        AdminEvVentaOpcion(id: t.clave, nombre: t.nombre)
    }

    /// El nombre de la fase; si no tiene, el de su tipo.
    static func tituloDeFase(_ f: AdminEvFase) -> String {
        let nombre: String = f.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if nombre.isEmpty { return AdminEvFases.etiquetaDeTipo(f.tipo) }
        return nombre
    }

    /// «lun 1 feb 10:00 a. m. → mar 9 feb 11:59 p. m.», en la hora del recinto; vacío si la fase no trae fechas.
    static func cuandoDeFase(abreIso: String, cierraIso: String, zonaId: String) -> String {
        let isos: [String] = [abreIso, cierraIso]
        let locales: [String] = isos.compactMap { (iso: String) -> String? in AdminEvFecha.deIsoUtc(iso, zonaId: zonaId) }
        let partes: [String] = locales.map { (local: String) -> String in
            AdminEvFecha.etiquetaDelDia(local) + " " + AdminEvFecha.etiquetaDeLaHora(local)
        }
        return partes.joined(separator: " → ")
    }

    /// «Preventa · Activa» y, en otro renglón, cuándo abre y cierra.
    static func subtituloDeFase(_ f: AdminEvFase, zonaId: String) -> String {
        var primera: [String] = [AdminEvFases.etiquetaDeTipo(f.tipo)]
        let estado: String = AdminEvFases.etiquetaDeEstado(f.estado)
        if !estado.isEmpty { primera.append(estado) }
        var texto: String = primera.joined(separator: " · ")
        let cuando: String = cuandoDeFase(abreIso: f.abreIso, cierraIso: f.cierraIso, zonaId: zonaId)
        if !cuando.isEmpty { texto += "\n" + cuando }
        return texto
    }

    /// «−15 %» (con el signo menos de verdad); `nil` si no hay descuento.
    static func descuentoTexto(_ descuento: Double?) -> String? {
        guard let descuento, descuento > 0 else { return nil }
        return "\u{2212}" + AdminEvNumero.sinCerosDeMas(descuento) + " %"
    }

    /// Lo que dice la ventana de venta cuando no hay venta permitida (el servidor casi siempre manda su mensaje).
    static func mensajeDeVentana(_ v: AdminEvVentana) -> String {
        let mensaje: String = v.mensaje.trimmingCharacters(in: .whitespacesAndNewlines)
        if mensaje.isEmpty { return "Ahora mismo no hay una fase de venta abierta." }
        return mensaje
    }

    /// La fase con la que abre «Agregar fase»: preventa que abre ahora y cierra en dos días (hora del recinto). Si el evento
    /// empieza antes de esos dos días, cierra cuando empieza el evento, porque una fase no puede cerrar después.
    static func faseNueva(ahora: Date, zonaId: String, inicioLocal: String) -> AdminEvFaseParaGuardar {
        let hoy: String = AdminEvFecha.ahoraEn(ahora, zonaId: zonaId)
        var cierre: String = AdminEvFecha.sumarDias(hoy, 2) ?? ""
        let inicioValido: Bool = AdminEvFecha.esValida(inicioLocal)
        if inicioValido && AdminEvFecha.esValida(cierre) && cierre > inicioLocal && inicioLocal > hoy {
            cierre = inicioLocal
        }
        return AdminEvFaseParaGuardar(
            nombre: "", tipo: "PRESALE", codigo: "", abre: hoy, cierra: cierre, descuentoPct: "", maximoPorOrden: "", notas: "")
    }

    // MARK: Números que se teclean

    /// Solo los dígitos de lo que se escribió, con un tope de largo («12a3456» con tope 3 → «123»).
    static func soloDigitos(_ texto: String, maximo: Int) -> String {
        let digitos: String = String(texto.filter { (c: Character) -> Bool in c.isASCII && c.isNumber })
        return String(digitos.prefix(max(0, maximo)))
    }

    // MARK: Tipos de comprador

    /// «1 vendido» / «7 vendidos».
    static func vendidosTexto(_ vendidos: Int) -> String {
        if vendidos == 1 { return "1 vendido" }
        return Formato.entero(vendidos) + " vendidos"
    }

    /// «Activo · 7 vendidos» o «En pausa · 0 vendidos».
    static func subtituloDeTipo(_ t: AdminEvTipoDeComprador) -> String {
        let estado: String = t.activo ? "Activo" : "En pausa"
        return estado + " · " + vendidosTexto(t.vendidos)
    }

    /// «−50 %».
    static func descuentoDeTipo(_ t: AdminEvTipoDeComprador) -> String {
        "\u{2212}\(t.descuento) %"
    }

    /// Lo que se lee en el chip de cada zona. Si dos zonas se llaman igual se les agrega su clave para distinguirlas.
    static func etiquetasDeZonas(_ zonas: [AdminEvZonaEditable]) -> [String: String] {
        var cuantas: [String: Int] = [:]
        for z in zonas {
            cuantas[z.nombre, default: 0] += 1
        }
        var salida: [String: String] = [:]
        for z in zonas {
            let repetida: Bool = (cuantas[z.nombre] ?? 0) > 1
            if repetida && !z.clave.isEmpty {
                salida[z.id] = z.nombre + " · " + z.clave
            } else {
                salida[z.id] = z.nombre
            }
        }
        return salida
    }

    /// Marca la zona si no estaba y la quita si estaba. Ninguna marcada = el tipo aplica a todas.
    static func alternarZona(_ zonas: [String], _ id: String) -> [String] {
        if zonas.contains(id) {
            return zonas.filter { (z: String) -> Bool in z != id }
        }
        return zonas + [id]
    }

    // MARK: Canales de venta

    /// Los tres repartos de siempre, como opciones con id.
    static let repartosDeCanales: [AdminEvVentaReparto] = AdminEvCanales.repartos.map { (r: (nombre: String, canales: AdminEvCanales)) -> AdminEvVentaReparto in
        AdminEvVentaReparto(id: r.nombre, nombre: r.nombre, canales: r.canales)
    }

    /// El reparto que dicen las tres cajas; una caja vacía cuenta como 0.
    static func canalesDeTextos(web: String, taquilla: String, api: String) -> AdminEvCanales {
        AdminEvCanales(web: Int(web) ?? 0, taquilla: Int(taquilla) ?? 0, api: Int(api) ?? 0)
    }

    /// «Suman 90 %».
    static func totalDeCanales(_ c: AdminEvCanales) -> String {
        "Suman \(c.total) %"
    }

    /// «Faltan 10 %», «Sobran 10 %» o «Todo repartido».
    static func apoyoDeCanales(_ c: AdminEvCanales) -> String {
        let resto: Int = 100 - c.total
        if resto == 0 { return "Todo repartido" }
        if resto > 0 { return "Faltan \(resto) %" }
        return "Sobran \(-resto) %"
    }

    /// El aviso cuando el reparto no suma 100; `nil` si está bien.
    static func avisoDeCanales(_ c: AdminEvCanales) -> String? {
        if c.suma100 { return nil }
        return "Tienen que sumar 100 %. Ahora suman \(c.total) %."
    }

    // MARK: Artistas

    static func estaLlena(_ lista: [AdminEvArtista]) -> Bool {
        lista.count >= AdminEvEdicion.maximoDeArtistas
    }

    /// El catálogo sin los que ya están en el cartel y filtrado por lo que se escribió (sin importar mayúsculas ni acentos).
    static func disponibles(
        catalogo: [AdminEvArtistaDeCatalogo], enLista: [AdminEvArtista], busqueda: String, limite: Int = 6
    ) -> [AdminEvArtistaDeCatalogo] {
        let usados: Set<String> = Set(enLista.map { (a: AdminEvArtista) -> String in a.artistaId })
        let libres: [AdminEvArtistaDeCatalogo] = catalogo.filter { (c: AdminEvArtistaDeCatalogo) -> Bool in !usados.contains(c.id) }
        let buscado: String = busqueda.trimmingCharacters(in: .whitespacesAndNewlines)
        let coinciden: [AdminEvArtistaDeCatalogo] = libres.filter { (c: AdminEvArtistaDeCatalogo) -> Bool in
            AdminTexto.coincide(c.nombre, buscado)
        }
        return Array(coinciden.prefix(max(0, limite)))
    }

    /// Cambia el papel de un artista entre estelar y abridor; un lugar que no existe no cambia nada.
    static func conPapelAlternado(_ lista: [AdminEvArtista], indice: Int) -> [AdminEvArtista] {
        if indice < 0 || indice >= lista.count { return lista }
        var copia: [AdminEvArtista] = lista
        let actual: String = copia[indice].papel
        copia[indice].papel = actual == "HEADLINER" ? "SUPPORT" : "HEADLINER"
        return copia
    }

    /// Quita al artista de ese lugar; un lugar que no existe no cambia nada.
    static func sinArtista(_ lista: [AdminEvArtista], indice: Int) -> [AdminEvArtista] {
        if indice < 0 || indice >= lista.count { return lista }
        var copia: [AdminEvArtista] = lista
        copia.remove(at: indice)
        return copia
    }

    /// Cada artista con su lugar en el cartel.
    static func conIndice(_ lista: [AdminEvArtista]) -> [AdminEvVentaArtistaConIndice] {
        var salida: [AdminEvVentaArtistaConIndice] = []
        for (i, a) in lista.enumerated() {
            salida.append(AdminEvVentaArtistaConIndice(indice: i, artista: a))
        }
        return salida
    }

    /// «Estelar · toca para cambiar».
    static func textoDelPapel(_ papel: String) -> String {
        AdminEvArtista.etiquetaDePapel(papel) + " · toca para cambiar"
    }
}
