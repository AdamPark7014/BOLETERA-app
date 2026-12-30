import { redirect } from 'next/navigation';

type Params = { params: Promise<{ slug: string }> };

/** Dirección vieja: el 3D del recinto vive en su página. */
export default async function Venue3DPage({ params }: Params) {
  const { slug } = await params;
  redirect(`/venues/${encodeURIComponent(slug)}#plano`);
}
