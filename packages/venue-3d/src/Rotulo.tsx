'use client';

import { Text } from '@react-three/drei';
import { Children, Suspense, type ComponentProps } from 'react';

/**
 * La letra de los rótulos del visor va con cada app (`public/fuentes-3d/`, Archivo SemiBold latin, licencia OFL al
 * lado): el visor no pide nada a otro dominio. Las apps de teléfono la llevan incrustada y la cambian con
 * `configurarFuenteRotulos`.
 */
let fuente = '/fuentes-3d/Archivo-SemiBold-latin.ttf';

export function configurarFuenteRotulos(url: string): void {
  fuente = url;
}

/** Deja la letra en la caché del navegador antes de que se abra el visor. */
export function precargarFuenteRotulos(): void {
  if (!fuente.startsWith('data:')) void fetch(fuente).catch(() => {});
}

// Lo que trae la fuente. Con un carácter fuera de aquí, el dibujante de letras sale a internet a buscar otra: no se
// dibuja.
const FUERA =
  /[^\n\x20-\x7e\xa0-\xff\u0131\u0152\u0153\u2013\u2014\u2018-\u201a\u201c-\u201e\u2022\u2026\u20ac\u2212]/g;

export const soloLetrasDeLaFuente = (texto: string): string =>
  texto
    .normalize('NFC')
    .replace(/[\u2009\u202f]/g, ' ')
    .replace(FUERA, '');

/**
 * Un rótulo del visor. Espera su letra en un límite propio: el recinto se dibuja sin esperarla y el texto aparece
 * cuando llega (sin este límite, todo el 3D quedaba en blanco hasta tenerla).
 */
export function Rotulo({ children, ...props }: ComponentProps<typeof Text>) {
  return (
    <Suspense fallback={null}>
      <Text font={fuente} {...props}>
        {Children.map(children, (c) => (typeof c === 'string' ? soloLetrasDeLaFuente(c) : c))}
      </Text>
    </Suspense>
  );
}
