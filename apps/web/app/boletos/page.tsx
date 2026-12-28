import { redirect } from 'next/navigation';

/** «Mis boletos» vive en la cuenta; `/boletos` a secas (escrito a mano o de un enlace cortado) lleva ahí. */
export default function BoletosPage() {
  redirect('/cuenta');
}
