/**
 * Texto de edad que ve el comprador en la web y en la app. Vive aquí para que las dos digan
 * exactamente lo mismo: el API lo manda armado en `policies.ageSummary`.
 */
export function agePolicySummary(policy: {
  minAge?: number | null;
  ticketFromAge?: number | null;
}): string | null {
  const minAge = typeof policy.minAge === 'number' && policy.minAge > 0 ? policy.minAge : null;
  if (minAge !== null) return `Solo mayores de ${minAge} ${minAge === 1 ? 'año' : 'años'}.`;
  const from = policy.ticketFromAge;
  if (typeof from !== 'number' || from < 0) return null;
  if (from === 0) return 'Todas las edades; todos pagan boleto.';
  return `Todas las edades; desde ${from === 1 ? '1 año' : `los ${from} años`} pagan boleto.`;
}
