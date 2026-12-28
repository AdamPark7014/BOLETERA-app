import { redirect } from 'next/navigation';

/** Dirección que la gente escribe: el calendario vive en la portada. */
export default function Calendario() {
  redirect('/#calendario');
}
