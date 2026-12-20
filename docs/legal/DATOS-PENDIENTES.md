# Datos legales que faltan (solo Adam los puede dar)

Última revisión: 20-12-2026.

El aviso de privacidad (`/privacidad`), los términos (`/terminos`) y la página para eliminar la cuenta (`/eliminar-cuenta`)
están listos, salvo estos datos. Todos viven en un solo archivo, `apps/web/lib/legal-datos.ts`: se llena cada `null`, se
publica y el aviso «Documento en preparación» desaparece solo.

Mientras falte algo, cada página muestra ese aviso con la lista de lo que falta y el hueco dice «[pendiente: …]». Antes,
en producción, el aviso se escondía y quedaban «[X]» y «[soporte@dominio.mx]» sin explicación.

| Dato                                                        | Dónde se usa                | Ejemplo de lo que se escribe                |
| ----------------------------------------------------------- | --------------------------- | ------------------------------------------- |
| Razón social o nombre del responsable                       | privacidad, términos        | nombre de la persona física o de la empresa |
| Domicilio completo                                          | privacidad, términos        | calle, número, colonia, CP, ciudad, estado  |
| Correo de atención a clientes                               | términos                    | soporte@blackticketapp.com                  |
| Correo de datos personales y ARCO                           | privacidad, eliminar cuenta | privacidad@blackticketapp.com               |
| Teléfono de atención                                        | privacidad, términos        |                                             |
| Días y horario de atención                                  | privacidad, términos        | lunes a viernes, 10:00 a 18:00              |
| Días hábiles para reembolsar si se cancela el evento        | términos                    |                                             |
| Días naturales para pedir reembolso si el evento cambia     | términos                    |                                             |
| Días hábiles para responder una solicitud de reembolso      | términos                    |                                             |
| ¿El cargo por servicio se devuelve si se cancela el evento? | términos                    | «sí, completo» / «no»                       |
| ¿Algún proveedor guarda datos fuera de México?              | privacidad                  | servidores (Hetzner), correo, facturación   |
| Registro del contrato de adhesión ante PROFECO, si aplica   | términos                    | se omite si no hay                          |

Ya resuelto en el texto (por revisar con quien haga lo legal):

- **Procesador de pagos:** dice «CentumPay (Efevoo)», que es el que cobra en producción desde el 18-12. Antes decía Banorte.
  Si también se cobra con Banorte, se agrega en `procesadorPago`.
- **Autoridad de datos personales:** la nueva Ley Federal de Protección de Datos Personales en Posesión de los Particulares
  (DOF 20-03-2025) desapareció al INAI. El texto ahora remite a la Secretaría Anticorrupción y Buen Gobierno.
- **Correos:** blackticketapp.com todavía no recibe correo (sin MX). Los correos de soporte y privacidad necesitan buzón
  antes de publicarse.

Para las tiendas:

- **Google Play** pide en la ficha la liga pública para eliminar la cuenta: `https://<dominio de la tienda>/eliminar-cuenta`.
- **Apple y Google** piden la liga del aviso de privacidad: `https://<dominio>/privacidad`.
- Las dos deben abrir sin contraseña. Hoy todo blackticketapp.com pide la contraseña del portero de pruebas (401); abrir
  esas páginas lo decide Adam.
