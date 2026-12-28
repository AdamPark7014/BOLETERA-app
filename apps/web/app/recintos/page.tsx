import { permanentRedirect } from 'next/navigation';

/** Dirección que la gente escribe: los recintos viven en `/venues`. */
export default function Recintos() {
  permanentRedirect('/venues');
}
