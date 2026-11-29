import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const path = new URL('../.env', import.meta.url);
try {
  writeFileSync(
    path,
    `POSTGRES_PORT=55432\nPOSTGRES_PASSWORD=${randomBytes(32).toString('hex')}\n`,
    {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    },
  );
  console.log(
    'Configuración local creada en .env (ignorada por Git). No se muestran credenciales.',
  );
} catch (error) {
  if (error?.code === 'EEXIST') {
    console.error('.env ya existe: se conserva sin cambios. Revisa las variables del ejemplo.');
  } else {
    console.error('No se pudo crear .env. Comprueba los permisos del directorio.');
  }
  process.exitCode = 1;
}
