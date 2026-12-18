// Imprime la línea `usuario:sal:hash` para el archivo de usuarios del portero.
// Uso: node crear-usuario.mjs <usuario> [contraseña]
// Sin contraseña genera una de 4 palabras-número fácil de dictar y la imprime en stderr.
import { randomBytes, scryptSync, randomInt } from 'node:crypto';

const [usuario, dada] = process.argv.slice(2);
if (!usuario || !/^[a-z0-9._-]{2,40}$/i.test(usuario)) {
  console.error('uso: node crear-usuario.mjs <usuario> [contraseña]');
  process.exit(1);
}
const palabras = [
  'boleto',
  'puerta',
  'escena',
  'butaca',
  'palco',
  'luces',
  'telon',
  'pista',
  'gira',
  'aplauso',
  'acorde',
  'sala',
];
const contrasena =
  dada ||
  `${palabras[randomInt(palabras.length)]}-${palabras[randomInt(palabras.length)]}-${randomInt(1000, 9999)}`;
const sal = randomBytes(16);
const hash = scryptSync(contrasena, sal, 32);
console.log(`${usuario.toLowerCase()}:${sal.toString('hex')}:${hash.toString('hex')}`);
if (!dada) console.error(`contraseña de ${usuario}: ${contrasena}`);
