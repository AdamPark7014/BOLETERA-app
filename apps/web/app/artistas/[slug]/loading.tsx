import { Anticipo } from '@/components/grande/Anticipo';
import { HubLoading } from '@/components/skeletons/HubLoading';

export default function Loading() {
  // Tienda en grande: si se llegó tocando su tarjeta, su foto y su nombre se ven al momento. Si no, el esqueleto.
  return <Anticipo respaldo={<HubLoading label="Cargando el artista" />} />;
}
