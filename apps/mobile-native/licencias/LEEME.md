# Licencias de terceros de las apps nativas

Lo que viaja dentro de las apps Android e iOS y exige conservar su licencia:

| Qué                                                     | Licencia                  | Archivo                | Dónde vive en las apps                                                                            |
| ------------------------------------------------------- | ------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------- |
| **Archivo** y **Archivo Condensed** (letra de la marca) | SIL Open Font License 1.1 | `Archivo-OFL.txt`      | Android `res/font/*.ttf`; iOS `Resources/Fonts/*.ttf` (registradas en `Info.plist`, `UIAppFonts`) |
| **Phosphor Icons** 2.1.1 (familia de íconos v2)         | MIT                       | `Phosphor-LICENSE.txt` | Android `res/drawable/ph_*.xml`; iOS `Assets.xcassets/Phosphor` (ver `../ICONOS.md`)              |
| **Archivo ancho** (títulos y cifras del sistema v4) y **Geist / Geist Mono** (texto) | SIL Open Font License 1.1 | `Archivo-OFL.txt`, `Geist-OFL.txt` | iOS `Resources/Fonts/ArchivoAncho-*.ttf`, `Geist-*.ttf`, `GeistMono-Medium.ttf` (instancias estáticas de las variables de la web; `Info.plist`, `UIAppFonts`) |

- Archivo: copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo), copia del `OFL.txt` de
  `github.com/google/fonts` (`ofl/archivo`). Los `.ttf` son instancias de la fuente variable de la web, sin cambiar los diseños.
- Phosphor: paquete npm `@phosphor-icons/core`, bajado con `npm pack` fuera del repo; no es una dependencia.
- Antes de publicar en tiendas, estos archivos deben entrar en la pantalla de «Licencias» o «Acerca de» de cada app.
