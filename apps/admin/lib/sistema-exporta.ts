/**
 * El CSV de ventas trae el correo de cada comprador: solo lo pide quien administra. Es la misma regla de la API
 * (`GET reports/export/sales/:organizationId`); Finanzas y el gerente de recinto leen reportes, no descargan.
 */
export const puedeExportarVentas = (role: string | null): boolean =>
  role === 'ADMIN' || role === 'SUPER_ADMIN';
