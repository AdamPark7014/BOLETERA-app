# Impresión térmica de boletos

El servidor arma los bytes para cada modelo y el teléfono los manda por TCP (puerto 9100) a la impresora del mismo Wi-Fi.
El servidor nunca se conecta a la impresora.

`plantillas.ts` (qué lleva el papel) → `perfiles.ts` (qué sabe hacer la impresora) → `lenguajes/` (ESC/POS, StarPRNT o ZPL).

## Agregar un modelo

1. Da de alta la impresora con el tipo que más se parezca e imprime una prueba.
2. Si solo cambia un detalle (columnas, página de letras, corte, cajón, QR como imagen), guárdalo en `ajustes` de esa
   impresora: `PATCH taquilla/impresion/impresoras/:id`. No hace falta publicar.
3. Si el modelo se va a repetir, agrega una entrada en `PERFILES`. Las apps la muestran solas.
4. Si habla otro lenguaje, agrega un archivo en `lenguajes/` y regístralo en `lenguajes/index.ts`.

## Reglas del papel

- Cada papel lleva una `llave`. Repetir la misma llave es el mismo papel; una nueva cuenta como reimpresión y el papel lo dice.
- `FALLO`: no salió ni un byte, se reintenta con la misma llave. `INCIERTA`: se cortó a medias, el siguiente es reimpresión.
- El QR es el código del boleto; la puerta lo acepta una sola vez, sin importar cuántos papeles haya.

## Sin comprobar en una impresora real

Las pruebas usan una impresora simulada. Con la primera de verdad hay que revisar acentos, tamaño del QR, corte y la
respuesta de «terminé» (`GS r 1`), que algunos modelos no dan.
