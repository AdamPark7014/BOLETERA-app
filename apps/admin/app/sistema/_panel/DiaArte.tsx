/**
 * Miniatura de un evento sin imagen: su fecha, sobre el color de su categoría. Con el dibujo de la categoría, cuatro
 * funciones de la misma gira se veían idénticas.
 */
export function DiaArte({ iso, zona }: { iso: string; zona?: string | null }) {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return null;
  const de = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('es-MX', { timeZone: zona || 'America/Mexico_City', ...o })
      .format(fecha)
      .replace('.', '');
  return (
    <span className="dia-arte">
      <b>{de({ day: 'numeric' })}</b>
      <small>{de({ month: 'short' })}</small>
    </span>
  );
}
