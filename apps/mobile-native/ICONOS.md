# Íconos de las apps nativas

> GENERADO por `scripts/tokens/gen-iconos-movil.mjs` desde `apps/mobile-native/iconos.json`. No editar a mano:
> cambia `iconos.json` y vuelve a correr el script (ver abajo).

Familia única de Black Ticket v2: **Phosphor Icons 2.1.1** (licencia MIT, copia en `licencias/Phosphor-LICENSE.txt`).
Mismo glifo en Android, iOS y web. Pesos: **regular** para todo y **fill** solo para el activo de la barra de pestañas y los estados
(sin Material Rounded ni SF Symbols).

Son **145 íconos** (169 archivos por plataforma, con 24 gemelos rellenos): 87 nombres de Material y 140 símbolos SF que las apps usan hoy, más 31 de la maqueta de SISTEMA-V2.

## Cómo se usan

| | Android (Compose) | iOS (SwiftUI) |
|---|---|---|
| Archivo | `res/drawable/ph_<nombre>.xml` | `Assets.xcassets/Phosphor/ph_<nombre>.imageset` (SVG vectorial) |
| Regular | `painterResource(R.drawable.ph_ticket)` | `Image("ph_ticket")` |
| Relleno (activo) | `R.drawable.ph_ticket_fill` | `Image("ph_ticket_fill")` |
| Color | `Icon(painter, contentDescription, tint = …)` (el dibujo es negro, se tiñe) | `.foregroundStyle(…)` (ya es plantilla) |
| Tamaño | `Modifier.size(BtTamano.IconoAccion)` (16 · 20 · 24 · 48) | `.resizable().frame(width: BtTamano.iconoAccion, …)` |
| Derecha a izquierda | los marcados con ↔ llevan `autoMirrored` y se espejan solos | los marcados con ↔ llevan `.flipsForRightToLeftLayoutDirection(true)` |

Reglas de color (SISTEMA-V2 §3.3 y §3.4): barra de pestañas = activo `*_fill` en oro con píldora, inactivo regular en `text2`;
íconos de meta (calendario, pin, reloj) en `text3`, nunca de colores; el color vive solo en los mosaicos de módulo.

## Equivalencias

Los nombres de Material son los de `Icons.Outlined/Filled/Rounded/AutoMirrored.*` que usa el código de Android hoy; los de SF
son los de `Image(systemName:)` y `systemImage:` de iOS hoy. Un mismo ícono de Phosphor puede reemplazar varios.

| Phosphor | Android / iOS (`ph_*`) | Material (Android hoy) | SF Symbols (iOS hoy) | Maqueta |
|---|---|---|---|---|
| `house` | `ph_house` · `ph_house_fill` | `Home` | `house.fill` | ✓ |
| `magnifying-glass` | `ph_magnifying_glass` · `ph_magnifying_glass_fill` | `Search`, `SearchOff` | `magnifyingglass` | ✓ |
| `ticket` | `ph_ticket` · `ph_ticket_fill` | `ConfirmationNumber` | `ticket`, `ticket.fill` | ✓ |
| `user` | `ph_user` · `ph_user_fill` | `Person` | `person.fill` | ✓ |
| `user-circle` | `ph_user_circle` · `ph_user_circle_fill` | — | `person.crop.circle.fill` |  |
| `calendar-blank` | `ph_calendar_blank` · `ph_calendar_blank_fill` | `Event`, `CalendarMonth` | `calendar` | ✓ |
| `receipt` | `ph_receipt` · `ph_receipt_fill` | `ReceiptLong` | — | ✓ |
| `chart-bar` | `ph_chart_bar` · `ph_chart_bar_fill` | — | `chart.bar.xaxis` | ✓ |
| `chart-line-up` | `ph_chart_line_up` · `ph_chart_line_up_fill` | `Insights` | `chart.line.uptrend.xyaxis` |  |
| `chart-line` | `ph_chart_line` | `ShowChart` | — |  |
| `cash-register` | `ph_cash_register` · `ph_cash_register_fill` | `PointOfSale` | — |  |
| `package` | `ph_package` · `ph_package_fill` | `Inventory2` | `shippingbox.fill` | ✓ |
| `scan` | `ph_scan` · `ph_scan_fill` | `QrCodeScanner` | `qrcode.viewfinder` |  |
| `qr-code` | `ph_qr_code` | `QrCode2` | `qrcode` |  |
| `broadcast` | `ph_broadcast` · `ph_broadcast_fill` | `Sensors` | `dot.radiowaves.left.and.right` |  |
| `tag` | `ph_tag` · `ph_tag_fill` | `Sell`, `LocalOffer` | `tag.fill` | ✓ |
| `bell` | `ph_bell` · `ph_bell_fill` | `Notifications` | `bell.fill` | ✓ |
| `bell-ringing` | `ph_bell_ringing` | — | `bell.badge.fill` |  |
| `heart` | `ph_heart` · `ph_heart_fill` | `FavoriteBorder`, `Favorite` | — | ✓ |
| `gear` | `ph_gear` | — | `gearshape.fill` |  |
| `caret-down` | `ph_caret_down` | `KeyboardArrowDown`, `ExpandMore` | `chevron.down`, `chevron.compact.down` | ✓ |
| `caret-up` | `ph_caret_up` | `KeyboardArrowUp`, `ExpandLess` | `chevron.up` |  |
| `caret-right` | `ph_caret_right` ↔ | `KeyboardArrowRight` | `chevron.right` | ✓ |
| `caret-left` | `ph_caret_left` ↔ | — | `chevron.left` | ✓ |
| `caret-up-down` | `ph_caret_up_down` | `UnfoldMore` | `chevron.up.chevron.down` |  |
| `arrow-left` | `ph_arrow_left` ↔ | `ArrowBack` | — |  |
| `arrow-right` | `ph_arrow_right` ↔ | `ArrowForward` | — |  |
| `arrow-up` | `ph_arrow_up` | — | `arrow.up` | ✓ |
| `arrow-up-right` | `ph_arrow_up_right` | — | `arrow.up.right` | ✓ |
| `arrow-down-right` | `ph_arrow_down_right` | — | `arrow.down.right` |  |
| `arrow-circle-up` | `ph_arrow_circle_up` | — | `arrow.up.circle.fill` |  |
| `arrow-circle-down` | `ph_arrow_circle_down` | — | `arrow.down.circle.fill` |  |
| `arrow-circle-right` | `ph_arrow_circle_right` ↔ | — | `arrow.right.circle.fill` |  |
| `arrow-circle-up-right` | `ph_arrow_circle_up_right` | — | `arrow.up.right.circle.fill` |  |
| `arrow-u-up-left` | `ph_arrow_u_up_left` ↔ | — | `arrow.uturn.backward` |  |
| `arrow-counter-clockwise` | `ph_arrow_counter_clockwise` | `Replay` | `arrow.uturn.backward.circle.fill` |  |
| `arrow-clockwise` | `ph_arrow_clockwise` | `Refresh` | `arrow.clockwise` |  |
| `arrows-clockwise` | `ph_arrows_clockwise` | — | `arrow.triangle.2.circlepath` |  |
| `arrows-left-right` | `ph_arrows_left_right` | — | `arrow.left.arrow.right` |  |
| `arrows-out` | `ph_arrows_out` | `ZoomOutMap` | `arrow.up.left.and.arrow.down.right` |  |
| `sign-out` | `ph_sign_out` ↔ | `Logout` | `rectangle.portrait.and.arrow.right`, `rectangle.portrait.and.arrow.right.fill` |  |
| `export` | `ph_export` | `Share` | `square.and.arrow.up` | ✓ |
| `download-simple` | `ph_download_simple` | `FileDownload`, `Download` | `arrow.down.to.line` |  |
| `file-arrow-down` | `ph_file_arrow_down` | — | `arrow.down.doc.fill` |  |
| `paper-plane-tilt` | `ph_paper_plane_tilt` | `Send` | `paperplane.fill` |  |
| `plus` | `ph_plus` | `Add` | `plus` | ✓ |
| `minus` | `ph_minus` | `Remove` | `minus` | ✓ |
| `plus-circle` | `ph_plus_circle` | — | `plus.circle.fill` |  |
| `minus-circle` | `ph_minus_circle` | — | `minus.circle`, `minus.circle.fill` |  |
| `x` | `ph_x` | `Close` | `xmark` | ✓ |
| `check` | `ph_check` | `Check` | `checkmark` | ✓ |
| `check-circle` | `ph_check_circle` · `ph_check_circle_fill` | `CheckCircle` | `checkmark.circle.fill` |  |
| `check-square` | `ph_check_square` | — | `checkmark.square.fill` |  |
| `x-circle` | `ph_x_circle` · `ph_x_circle_fill` | — | `xmark.circle.fill` |  |
| `seal-check` | `ph_seal_check` · `ph_seal_check_fill` | — | `checkmark.seal.fill` |  |
| `warning` | `ph_warning` · `ph_warning_fill` | `Warning`, `WarningAmber` | `exclamationmark.triangle.fill` | ✓ |
| `warning-circle` | `ph_warning_circle` · `ph_warning_circle_fill` | `ErrorOutline` | `exclamationmark.circle.fill` |  |
| `warning-octagon` | `ph_warning_octagon` · `ph_warning_octagon_fill` | — | `exclamationmark.octagon.fill`, `xmark.octagon.fill` |  |
| `prohibit` | `ph_prohibit` | — | `nosign` |  |
| `info` | `ph_info` · `ph_info_fill` | `Info` | `info.circle`, `info.circle.fill` |  |
| `question` | `ph_question` | — | `questionmark.bubble` |  |
| `circle` | `ph_circle` | `RadioButtonUnchecked` | `circle` |  |
| `square` | `ph_square` | — | `square` |  |
| `radio-button` | `ph_radio_button` | — | `largecircle.fill.circle` |  |
| `circle-half` | `ph_circle_half` | — | `circle.lefthalf.filled` |  |
| `moon` | `ph_moon` | `DarkMode` | — |  |
| `dots-three` | `ph_dots_three` | `MoreHoriz` | — | ✓ |
| `dots-three-vertical` | `ph_dots_three_vertical` | `MoreVert` | — | ✓ |
| `sliders-horizontal` | `ph_sliders_horizontal` | — | `slider.horizontal.3` | ✓ |
| `funnel` | `ph_funnel` | — | `line.3.horizontal.decrease`, `line.3.horizontal.decrease.circle`, `line.3.horizontal.decrease.circle.fill` |  |
| `squares-four` | `ph_squares_four` | — | `square.grid.2x2.fill` |  |
| `columns` | `ph_columns` | — | `square.split.2x1.fill` |  |
| `list-bullets` | `ph_list_bullets` | — | `list.bullet.circle.fill` |  |
| `table` | `ph_table` | — | `tablecells` |  |
| `map-pin` | `ph_map_pin` | `LocationOn`, `Place` | `mappin.and.ellipse` | ✓ |
| `map-trifold` | `ph_map_trifold` | `Map` | `map` |  |
| `navigation-arrow` | `ph_navigation_arrow` | — | — | ✓ |
| `calendar-x` | `ph_calendar_x` | `EventBusy` | `calendar.badge.exclamationmark` |  |
| `calendar-dots` | `ph_calendar_dots` | — | `calendar.badge.clock` |  |
| `calendar-plus` | `ph_calendar_plus` | — | — | ✓ |
| `clock` | `ph_clock` | — | `clock.fill` |  |
| `clock-counter-clockwise` | `ph_clock_counter_clockwise` | `History` | `clock.arrow.circlepath` |  |
| `clock-countdown` | `ph_clock_countdown` | — | `clock.badge.xmark.fill` |  |
| `clock-user` | `ph_clock_user` | — | `person.badge.clock.fill` |  |
| `timer` | `ph_timer` | — | `timer` |  |
| `hourglass` | `ph_hourglass` | — | `hourglass` |  |
| `globe` | `ph_globe` | — | `globe` |  |
| `money` | `ph_money` | `Payments` | `banknote.fill` | ✓ |
| `credit-card` | `ph_credit_card` | `CreditCard` | `creditcard.fill` | ✓ |
| `wallet` | `ph_wallet` | `AccountBalanceWallet` | — |  |
| `currency-circle-dollar` | `ph_currency_circle_dollar` | — | `dollarsign.circle.fill` |  |
| `piggy-bank` | `ph_piggy_bank` | `Savings` | — |  |
| `bank` | `ph_bank` | — | `building.columns.fill` |  |
| `gift` | `ph_gift` | `CardGiftcard` | `gift.fill` |  |
| `identification-card` | `ph_identification_card` | `CardMembership` | — |  |
| `user-gear` | `ph_user_gear` | `AdminPanelSettings` | — |  |
| `user-focus` | `ph_user_focus` | `PersonSearch` | — |  |
| `user-check` | `ph_user_check` | — | `person.fill.checkmark` |  |
| `user-circle-dashed` | `ph_user_circle_dashed` | — | `person.crop.circle.badge.questionmark` |  |
| `users` | `ph_users` | — | `person.2.fill` |  |
| `users-three` | `ph_users_three` | `Groups` | `person.3.fill`, `figure.2.and.child.holdinghands` |  |
| `buildings` | `ph_buildings` | — | `building.2.fill` |  |
| `door-open` | `ph_door_open` | — | `door.left.hand.open` |  |
| `storefront` | `ph_storefront` | — | `storefront.fill` |  |
| `soccer-ball` | `ph_soccer_ball` | — | `sportscourt.fill` |  |
| `mask-happy` | `ph_mask_happy` | — | `theatermasks.fill` |  |
| `smiley` | `ph_smiley` | — | `face.smiling.fill` |  |
| `confetti` | `ph_confetti` | — | `party.popper.fill` |  |
| `palette` | `ph_palette` | — | `paintpalette.fill` |  |
| `hand-tap` | `ph_hand_tap` | `TouchApp` | `hand.tap.fill` |  |
| `hand-palm` | `ph_hand_palm` | — | `hand.raised` |  |
| `hand-waving` | `ph_hand_waving` | — | `person.wave.2.fill` |  |
| `lock` | `ph_lock` · `ph_lock_fill` | `Lock` | `lock.fill` |  |
| `lock-open` | `ph_lock_open` | — | `lock.open.fill` |  |
| `shield-check` | `ph_shield_check` | `PrivacyTip` | `lock.shield`, `lock.shield.fill` |  |
| `key` | `ph_key` | — | `key.fill` |  |
| `eye` | `ph_eye` | `Visibility` | `eye.fill` |  |
| `eye-slash` | `ph_eye_slash` | `VisibilityOff` | `eye.slash.fill` |  |
| `backspace` | `ph_backspace` ↔ | — | `delete.left.fill` |  |
| `trash` | `ph_trash` | `DeleteOutline` | `trash` |  |
| `copy` | `ph_copy` | `ContentCopy` | `doc.on.doc`, `doc.on.doc.fill` |  |
| `link` | `ph_link` | — | `link.badge.plus` |  |
| `file-text` | `ph_file_text` | `Description` | `doc.text`, `doc.text.fill` |  |
| `wifi-slash` | `ph_wifi_slash` | `WifiOff` | `wifi.slash` |  |
| `cloud-slash` | `ph_cloud_slash` | `CloudOff` | `icloud.slash` |  |
| `cloud-arrow-up` | `ph_cloud_arrow_up` | `CloudSync` | `arrow.triangle.2.circlepath.icloud` |  |
| `cloud-check` | `ph_cloud_check` | `CloudDone` | — |  |
| `device-mobile` | `ph_device_mobile` | `PhoneAndroid` | `iphone` |  |
| `phone` | `ph_phone` | `Phone` | — |  |
| `envelope-simple` | `ph_envelope_simple` | `Mail`, `MailOutline`, `Email` | `envelope`, `envelope.fill`, `envelope.badge` |  |
| `chat-circle` | `ph_chat_circle` | `Chat` | `message`, `message.fill` |  |
| `camera` | `ph_camera` | `PhotoCamera` | `camera.fill` |  |
| `video-camera-slash` | `ph_video_camera_slash` | — | `video.slash.fill` |  |
| `flashlight` | `ph_flashlight` | — | `flashlight.on.fill`, `flashlight.off.fill` |  |
| `lightning` | `ph_lightning` | `FlashOn` | — | ✓ |
| `lightning-slash` | `ph_lightning_slash` | `FlashOff` | — |  |
| `microphone` | `ph_microphone` | `Mic` | — |  |
| `microphone-stage` | `ph_microphone_stage` | — | `music.mic` |  |
| `music-note` | `ph_music_note` | — | `music.note` |  |
| `speaker-high` | `ph_speaker_high` | `VolumeUp` | `speaker.wave.2.fill` |  |
| `speaker-slash` | `ph_speaker_slash` | `VolumeOff` | `speaker.slash.fill` |  |
| `sparkle` | `ph_sparkle` | — | `sparkles` |  |
| `magic-wand` | `ph_magic_wand` | — | `wand.and.stars` |  |
| `test-tube` | `ph_test_tube` | — | `testtube.2` |  |
| `tray` | `ph_tray` | — | `tray` |  |

## Regenerar o ampliar

1. Agrega el renglón en `apps/mobile-native/iconos.json` (`ph` debe existir en Phosphor; `fill: true` si lleva gemelo relleno).
2. Baja Phosphor fuera del repo y sin instalarlo como dependencia:
   `npm pack @phosphor-icons/core` en una carpeta nueva y vacía, y extrae el `.tgz`.
3. `pnpm iconos:movil -- --fuente <carpeta>\package`
4. `pnpm iconos:movil:check` comprueba (sin Phosphor) que no falta ni sobra ningún archivo y que todos están bien formados.
