# Banorte Payworks: qué falta para cobrar boletos de $1 en el entorno de prueba

Estado al 17-12-2026. Ninguna credencial va en este repo: viven en `C:\dev\secrets\boletera\prueba\.env` y llegan al
servidor con `bash infra/prueba/desplegar.sh` (scp a `/opt/blackticket-prueba/.env`).

## Lo que ya hay en el código

- `packages/payments/src/banorte/` arma el cobro con tarjeta (redirección 3-D Secure), SPEI con referencia, OXXO,
  meses sin intereses (`BANORTE_MSI_FIELD_*`), consulta de estado, conciliación y el aviso (IPN) firmado en
  `POST /api/v1/payments/webhooks/banorte`.
- Sin `BANORTE_MERCHANT_ID` todo corre en **modo demo** (no cobra). En `NODE_ENV=production` el modo demo está prohibido.

## Lo que falta (lo da Banorte, no se puede inventar)

1. **Credenciales de la afiliación de comercio electrónico** (las entrega el ejecutivo o el área de integración):
   número de afiliación (`BANORTE_MERCHANT_ID`, `BANORTE_AFFILIATION`), terminal (`BANORTE_TERMINAL`), usuario
   (`BANORTE_USER`) y contraseña (`BANORTE_API_SECRET`).
2. **El manual de integración de Payworks 2 de esa afiliación** y las **URL de pruebas** (3-D Secure y transacción).
   El código actual se escribió sin el manual: los nombres de campo de la redirección, la firma (`FIRMA`) y el formato
   de la respuesta son supuestos y hay que ajustarlos a lo que diga el manual antes del primer cobro.
3. **Ambiente de pruebas** de Banorte (modo que aprueba sin cargo real) para certificar, y luego el paso a producción.
4. **URL de respuesta y de aviso** que hay que registrar con Banorte:
   - respuesta y cancelación: `https://boletos.blackticketapp.com` (`BANORTE_RETURN_URL`, `BANORTE_CANCEL_URL`)
   - aviso: `https://api.blackticketapp.com/api/v1/payments/webhooks/banorte` y su secreto (`BANORTE_WEBHOOK_SECRET`)
5. Para SPEI: la CLABE de la cuenta Banorte que recibe (`BANORTE_ACCOUNT_CLABE`).
6. Para meses sin intereses: los nombres de campo de MSI de la afiliación.

## Cómo cargarlas

Llenar las líneas `BANORTE_*` de `C:\dev\secrets\boletera\prueba\.env` (están vacías; usuario, terminal, afiliación y CLABE van comentadas: quitar el `#`) y avisar: se despliega,
se prueba primero en el ambiente de pruebas de Banorte y el primer cobro real de $1 se hace solo con el OK de Adam.
