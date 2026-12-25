import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { catchError, mergeMap, type Observable } from 'rxjs';
import { CatalogVersionService } from './catalog-version.service';

const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Compradores y puestos que solo venden o escanean: no cambian precios ni fechas, y escriben a cada rato. */
const NEVER_CHANGES_CATALOG = new Set(['CUSTOMER', 'AFFILIATE', 'TAQUILLA', 'SCANNER']);
/** Controladores de compra, puerta y sesión: sus escrituras son ventas y apartados, no cambios del anuncio. */
const SELLING_CONTROLLERS = new Set(['access', 'auth', 'inventory', 'me', 'orders', 'taquilla']);

/**
 * Cuando alguien del equipo guarda algo (panel, apps de administración), las cachés de la cartelera, la ficha y la
 * búsqueda dejan de valer al momento. Cubre todos los caminos que cambian precio, venta o fecha (zonas, reglas de cobro,
 * cargos, publicar, reprogramar, cancelar, plano) sin depender de que cada servicio se acuerde de avisar.
 */
@Injectable()
export class CatalogChangeInterceptor implements NestInterceptor {
  constructor(private readonly versions: CatalogVersionService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http' || !this.mayChangeCatalog(context)) return next.handle();
    // Bien o mal: una operación que falla a medias pudo haber guardado algo.
    return next.handle().pipe(
      mergeMap(async (body: unknown) => {
        await this.versions.markAllChanged();
        return body;
      }),
      catchError(async (error: unknown) => {
        await this.versions.markAllChanged();
        throw error;
      })
    );
  }

  private mayChangeCatalog(context: ExecutionContext): boolean {
    const { method, user } = context
      .switchToHttp()
      .getRequest<{ method: string; user?: { role?: string } }>();
    if (!MUTATIONS.has(method) || !user?.role || NEVER_CHANGES_CATALOG.has(user.role)) return false;
    const path = Reflect.getMetadata(PATH_METADATA, context.getClass()) as string | undefined;
    return !SELLING_CONTROLLERS.has(path?.replace(/^\//, '').split('/')[0] ?? '');
  }
}
