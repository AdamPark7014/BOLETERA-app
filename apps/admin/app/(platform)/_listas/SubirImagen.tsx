'use client';

import { useId, useState } from 'react';
import { adminApi } from '@/lib/api';
import { posterToBase64 } from '@/lib/event-ai-api';
import { actionMessage } from '@/lib/user-message';
import { useSession } from '../events/_shared/api-state';
import s from './subir-imagen.module.scss';

/** Elegir una imagen del teléfono o la computadora: se sube y `onLista` recibe la ruta que se guarda. */
export function SubirImagen({
  para,
  texto = 'Subir foto',
  etiqueta,
  onLista,
}: {
  para: 'artista' | 'logo' | 'sitio';
  texto?: string;
  /** Qué imagen se cambia, para quien usa lector de pantalla. */
  etiqueta?: string;
  onLista: (url: string) => void;
}) {
  const { token } = useSession();
  const id = useId();
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function subir(archivo: File) {
    if (!token || subiendo) return;
    setSubiendo(true);
    setError(null);
    try {
      const { data, mediaType } = await posterToBase64(archivo);
      const { url } = await adminApi<{ url: string }>('/admin/media/images', token, {
        method: 'POST',
        body: JSON.stringify({ use: para, mediaType, data }),
      });
      onLista(url);
    } catch (causa) {
      setError(actionMessage(causa, 'No se subió la foto. Prueba con otra, en JPG o PNG.'));
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <div className={s.subir}>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label={etiqueta}
        disabled={subiendo}
        onChange={(e) => {
          const archivo = e.target.files?.[0];
          e.target.value = '';
          if (archivo) void subir(archivo);
        }}
      />
      <label htmlFor={id}>{subiendo ? 'Subiendo la foto' : texto}</label>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
