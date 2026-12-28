import { api } from '@/lib/api';
import { onePerEvent } from '@/lib/event-dates';
import type { EventoInicio } from '@/lib/inicio/tipos';
import { parecidos } from '@/lib/tienda/ficha-grande';
import { conFotoPrimero, conFotoUnica, crearRegistro, vistaDe } from '@/lib/tienda/grande';
import { Carril, Tarjeta } from '../comunes';
import { Bloque } from './Bloque';

/**
 * «También te puede gustar»: otros eventos de la misma categoría. Llega aparte (Suspense) para no frenar la ficha; con
 * menos de 3 no sale.
 */
export async function TeGusta({
  category,
  genre,
  titulo,
  ocultar,
  fotoDeEsta,
}: {
  category?: string | null;
  genre?: string | null;
  titulo: string;
  /** Funciones que ya se ven en la ficha. */
  ocultar: string[];
  /** La foto de la portada de esta ficha: ninguna tarjeta la repite. */
  fotoDeEsta?: string | null;
}) {
  if (!category) return null;
  const lista = await api<EventoInicio[]>(
    `/discovery/events?category=${encodeURIComponent(category)}&limit=100`
  ).catch(() => null);
  if (!lista) return null;
  const ahora = new Date();
  const elegidos = parecidos(
    onePerEvent(lista),
    { titulo, genero: genre, ocultar: new Set(ocultar) },
    ahora,
    { max: 8 }
  );
  if (!elegidos) return null;
  const registro = crearRegistro();
  if (fotoDeEsta) registro.tomar({ tipo: 'legado', src: fotoDeEsta }, 'esta');
  const todas = conFotoUnica(
    conFotoPrimero(
      elegidos.map((e) => vistaDe(e, ahora)),
      registro
    ),
    registro
  );
  // Con tres o más fotos distintas salen solo esos: una tarjeta sin foto entre carteles parece un error de carga.
  const conFoto = todas.filter((v) => v.foto.tipo !== 'ninguna');
  const vistas = conFoto.length >= 3 ? conFoto : todas;
  return (
    <Bloque id="parecidos" titulo="También te puede gustar">
      <Carril etiqueta="También te puede gustar">
        {vistas.map((v) => (
          <li key={v.id}>
            <Tarjeta v={v} sizes="(max-width: 760px) 500px, 640px" />
          </li>
        ))}
      </Carril>
    </Bloque>
  );
}
