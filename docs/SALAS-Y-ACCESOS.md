# Salas por evento, panel del cliente y bóveda de accesos

Pedido de Adam (16-12-2026, hilo «Crear paneles y chats jerárquicos con IA»), adaptado a Black Ticket.
Idea: cada cliente (promotor, recinto) tiene su panel que solo ve lo suyo; cada evento tiene **una sola sala**
de conversación con hilos jerárquicos y visibilidad controlada; la IA resume, enruta y aplica protocolos; el
encargado de cuenta crea de golpe con IA las sucursales, puntos de venta y staff con sus accesos.

## 1. Quién es quién (círculos)

Cada persona dentro de una sala pertenece a un **círculo**. El círculo decide qué hilos ve.

| Círculo     | Quiénes                                                                          | Ve                                                                |
| ----------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `DIRECCION` | CEO / SUPER_ADMIN de Black Ticket                                                | Todo, siempre. No se le puede ocultar nada.                       |
| `CUENTA`    | Encargado de cuenta y equipo de soporte de Black Ticket, ADMIN, SUPPORT, FINANCE | Todos los hilos de las salas donde es miembro.                    |
| `CLIENTE`   | Promotor y administradores del cliente                                           | Hilos abiertos a `CLIENTE`.                                       |
| `CAMPO`     | Sucursales, puntos de venta, taquilla, puerta, staff del cliente o de BT         | Hilos abiertos a `CAMPO`, o solo los suyos si el hilo es privado. |

Regla base: **Black Ticket (DIRECCION y CUENTA) es el puente**. CLIENTE y CAMPO no se ven entre sí salvo que alguien
de Black Ticket abra o comparta un hilo a ambos.

## 2. Una sala por evento, muchos hilos (sin llenar de chats)

- `EventRoom`: uno por evento (se crea solo al primer uso). Nadie tiene «5 chats por proyecto»: tiene una sala por
  evento y, dentro, hilos.
- Cada hilo (`RoomThread`) lleva: título, tema (`AVANCE`, `INCIDENCIA`, `PREGUNTA`, `PAGOS`, `ACCESO`, `AVISO`),
  prioridad, estado (abierto, en atención, resuelto), responsable, resumen de IA y **audiencia**:
  - `circles`: lista de círculos que lo ven (DIRECCION siempre implícito).
  - `private`: si es verdadero, de los círculos CLIENTE/CAMPO solo lo ve **quien lo abrió** (y los de BT).
- Valores por omisión al abrir un hilo (el usuario no tiene que pensar):
  - Lo abre alguien de `CAMPO` → `circles=[CUENTA]`, `private=true`. Soporte le responde en su hilo; el cliente
    no lo ve; los otros de campo tampoco.
  - Lo abre el `CLIENTE` → `circles=[CUENTA, CLIENTE]`. Los de campo no lo ven.
  - Lo abre `CUENTA`/`DIRECCION` → elige: «Solo equipo BT», «Con el cliente», «Con campo», «Con todos» (aviso
    general).
- **Compartir/escalar**: solo BT puede ampliar o reducir la audiencia de un hilo; queda en la bitácora del hilo.
- Bitácora: cambios de audiencia, de responsable, de estado y accesos quedan como mensajes de sistema.

## 3. Quién puede escribir y a quién (permisos por miembro)

`RoomMember` por persona y sala: círculo, `canStartThreads`, `canReply`, `canReplyTo` (círculos a quienes puede
responder), `muted`, `active`. Por omisión:

- DIRECCION y CUENTA: todo.
- CLIENTE: abrir hilos y responder en hilos que ve.
- CAMPO: abrir hilos (incidencias, avances) y responder solo en sus propios hilos o en avisos que BT abra «con
  campo» si el hilo permite respuestas (`allowReplies`). Un aviso general puede ser de solo lectura.

La regla vive en funciones puras (`room-policy.ts`) con pruebas: `canSeeThread`, `canPost`, `defaultAudience`,
`canChangeAudience`. El API filtra SIEMPRE del lado del servidor: un hilo que no ves no existe para ti (404).

## 4. IA en la sala

Sin `ANTHROPIC_API_KEY` todo funciona con reglas por palabras clave; con clave, usa `claude-haiku-5-5` como en el
buscador (`smart-search/claude-client.ts`).

1. **Enrutar** al llegar un mensaje que abre hilo: clasifica tema y prioridad, sugiere título y responsable
   (círculo CUENTA), y propone el **protocolo** que aplica.
2. **Protocolos** (catálogo en código): «Boleto no pasa en puerta», «Corte de caja no cuadra», «Cliente pide
   liquidación o estado de cuenta», «Cambio de precio o zona», «Reembolso o cancelación», «Acceso bloqueado /
   contraseña». Cada uno es una lista de pasos que se marca en el hilo; la IA prellena lo que ya sabe.
3. **Resumir**: resumen por hilo (se recalcula al resolver o a pedido) y «Resumen de la sala» para la persona que
   llega: qué está abierto, qué urge, qué le toca. Solo resume los hilos que esa persona puede ver.
4. **Bandeja «Lo tuyo»**: una sola lista transversal de hilos que te tocan en todas tus salas (sin abrir sala por
   sala).

Los textos de usuario se pasan a la IA marcados como datos, nunca como instrucciones.

## 5. Accesos del cliente: alta masiva con IA y bóveda

- **Alta masiva**: el encargado de cuenta escribe o pega en lenguaje natural («12 sucursales de Farmacias Sol en
  Puebla, cada una con taquilla y dos de puerta» o una lista). La IA devuelve una **vista previa** editable (nombre,
  tipo: SUCURSAL / PUNTO_DE_VENTA / TAQUILLA / PUERTA / STAFF, rol de la app, usuario). Nada se crea hasta
  confirmar. Al confirmar se crean las cuentas con contraseña fuerte generada, ligadas a la organización del
  cliente y, si se pide, como miembros `CAMPO` de las salas de sus eventos.
- **Habilitar / deshabilitar** acceso al instante (`User.active`), con registro.
- **Dos clases de cuenta** (decisión pendiente de Adam, ver hilo; se implementa la recomendada):
  - **Cuentas de punto** (sucursal, taquilla, puerta: cuentas del negocio, no de una persona): además del hash
    para entrar, se guarda una copia **cifrada** (AES-256-GCM, llave `VAULT_KEY` en el entorno, nunca en la base)
    en la bóveda. Ver la contraseña exige **volver a escribir la contraseña de administrador**, se muestra 30 s,
    y cada consulta queda en `AuditEvent` (quién, cuándo, cuál). Si el cliente la cambia desde su panel, la bóveda
    se actualiza; Black Ticket sigue pudiendo verla.
  - **Cuentas de persona** (promotor, equipo BT, staff con nombre y correo propio): nadie puede ver su contraseña;
    se restablece por correo, se puede forzar el cambio y deshabilitar.
- Quién abre la bóveda de un cliente: DIRECCION (CEO), el encargado de esa cuenta y los administradores de ese
  cliente (solo las de su organización). Cada sucursal ve solo la suya (en su perfil).

## 6. Pantallas

- Admin (BT): «Clientes» → cliente → pestañas Salas, Accesos (bóveda y alta masiva). «Lo tuyo» en el menú.
- Portal del promotor (`/promotor`): pestaña «Sala» del evento elegido y «Accesos» de su organización.
- Taquilla y puerta (campo): botón «Soporte» que abre su sala con sus hilos.
- Apps Android/iOS: paridad pendiente (mismas rutas del API).

## 7. Modelo de datos (bloque propio al final de `schema.prisma`)

`EventRoom`, `RoomMember`, `RoomThread`, `RoomMessage`, `ClientAccount` (cuenta de punto o persona, tipo, sucursal,
usuario ligado) y `VaultSecret` (texto cifrado, iv, tag, versión de llave, `rotatedAt`). Para no chocar con otros
hilos que editan el mismo archivo, el bloque **no agrega relaciones inversas** en `User`, `Organization` ni `Event`:
guarda los ids con índice.
