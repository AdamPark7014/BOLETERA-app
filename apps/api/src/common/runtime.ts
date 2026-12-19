/**
 * Entorno del proceso. El servidor real corre con `NODE_ENV=staging`, así que
 * ningún atajo de desarrollo puede depender de `NODE_ENV !== 'production'`:
 * usa `isDevRuntime()` (solo development/test). Ver packages/payments/src/runtime.ts.
 */
export { isDevRuntime, demoPaymentsAllowed } from '@boletera/payments';
