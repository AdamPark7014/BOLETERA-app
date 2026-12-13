import { SetMetadata } from '@nestjs/common';

export const PROMOTER_PORTAL_KEY = 'promoterPortal';

/**
 * Ruta abierta al promotor de un evento. Regla de Adam (12-12-2026): el promotor solo ve SU evento, así que un
 * usuario PROMOTER queda fuera de toda ruta con @Roles o @RequirePermissions que no lleve esta marca, aunque su
 * rol aparezca en la lista. Las rutas marcadas revisan el acceso al evento (EventPromoterAccess) por su cuenta.
 */
export const PromoterPortal = () => SetMetadata(PROMOTER_PORTAL_KEY, true);
