// Copia public/ a dist/ con el cliente de Amplify y los datos públicos del backend.
import { cp, rm, writeFile } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await cp('public', 'dist', { recursive: true });
await cp('node_modules/@aws-amplifygen3/backend-client-js/dist/umd/amplifygen3.js', 'dist/amplify-backend.js');
// Las dos variables las pone Amplify en cada despliegue con backend. No son secretas.
const url = process.env.AMPLIFY_BACKEND_URL || '', key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || '';
await writeFile('dist/config.js', `window.VB_NUBE=${JSON.stringify({ url, key })};\n`);
console.log(url ? 'dist/ listo, con tableros en equipo' : 'dist/ listo, sin backend: solo tableros individuales');
