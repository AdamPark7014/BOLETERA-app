/**
 * Entra al panel con la cuenta que el job acaba de crear y deja en un archivo lo que el panel guarda en
 * `localStorage`, para `TACTIL_SESION`. El archivo va fuera del repo (RUNNER_TEMP) y el token no se imprime.
 *
 * Uso: TACTIL_EMAIL=… TACTIL_PASSWORD=… API_URL=… TACTIL_SESION=<archivo de salida> node scripts/ci/tactil/sesion.mjs
 */
import { writeFile } from 'node:fs/promises';

const { TACTIL_EMAIL, TACTIL_PASSWORD, TACTIL_SESION, API_URL } = process.env;
if (!TACTIL_EMAIL || !TACTIL_PASSWORD || !TACTIL_SESION || !API_URL) {
  console.error('sesion táctil: faltan TACTIL_EMAIL, TACTIL_PASSWORD, TACTIL_SESION o API_URL.');
  process.exit(1);
}

const respuesta = await fetch(`${API_URL.replace(/\/+$/, '')}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: TACTIL_EMAIL, password: TACTIL_PASSWORD }),
});
if (!respuesta.ok) {
  console.error(`sesion táctil: el API respondió ${respuesta.status} al entrar.`);
  process.exit(1);
}
const { accessToken, user } = await respuesta.json();
if (!accessToken || !user?.role || !user?.organizationId) {
  console.error('sesion táctil: la respuesta no trae token, rol y organización.');
  process.exit(1);
}
// Si algo más llegara a imprimirlo, GitHub lo tacha.
if (process.env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${accessToken}`);
await writeFile(
  TACTIL_SESION,
  JSON.stringify([
    { name: 'boletera_token', value: accessToken },
    { name: 'boletera_role', value: user.role },
    { name: 'boletera_org', value: user.organizationId },
  ]),
  { mode: 0o600 }
);
console.log('sesion táctil: lista.');
