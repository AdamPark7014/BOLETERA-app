'use client';

import { useEffect } from 'react';
import { vigilarFallas } from '@boletera/shared';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

/**
 * Avisa al vigía del API cuando algo truena en esta pantalla, para enterarnos sin que alguien tenga que reportarlo.
 * Solo viaja el tipo de error, el archivo, la línea y la ruta; nunca el mensaje ni datos de quien la usa.
 */
export function RegistroFallas() {
  useEffect(() => vigilarFallas({ api: API, origen: 'taquilla' }), []);
  return null;
}
