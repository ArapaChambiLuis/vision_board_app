# Vision Board

App web responsiva para crear un tablero de visión con fotos, frases, palabras y metas. Con el fondo de Machu Picchu, cada tarea cumplida abre las nubes hasta mostrar la imagen completa.

El botón de exportar crea una imagen JPG del tablero (1600 × 2080) en el propio navegador; en el celular abre el menú para guardarla o compartirla.

## Tableros

- **Solo para mí**: se guarda en el navegador (IndexedDB), sin cuenta. Borrar los datos del navegador lo borra.
- **En equipo**: cada persona entra con su cuenta y participa desde su dispositivo. Se guarda en el backend de AWS Amplify y se invita con un enlace.

## Estructura

- `public/`: el sitio (HTML, CSS y JavaScript sin framework ni dependencias).
- `public/equipo.js`: cuentas, invitaciones y sincronización de los tableros en equipo.
- `migrations/`: tablas y funciones de la base de datos. Cada despliegue aplica las nuevas; no edites una ya aplicada.
- `scripts/build.mjs`: genera `dist/`, lo que se publica.
- `amplify.jsonc`: configuración de AWS Amplify.

## Probar en tu computadora

```sh
npm install
npm run dev
```

Abre http://localhost:8000.

Así funcionan los tableros individuales. Para probar también los de equipo, con Docker abierto: `aws amplifygen3 local run`.

## Finalizar y enviar

En Metas, «Finalizar tablero» muestra el porcentaje cumplido (tareas cumplidas entre el total), por área y comparado con el tablero anterior. Desde ahí se envía por correo con una plantilla y se empieza el próximo tablero con las metas pendientes que elijas.

El correo sale desde la cuenta de la persona: en el celular con el menú de compartir y en la computadora con Gmail u otra app. La app no tiene servidor de correo.

## Activar los tableros en equipo

Un despliegue desde GitHub no crea el backend. Hay que crearlo una vez, por ejemplo en AWS CloudShell, en la región de la app (Norte de Virginia, us-east-1):

```sh
aws amplifygen3 env edit --app vision-board-app --env preview --deploy-on-fork-pull-request disable --region us-east-1
aws amplifygen3 app edit --app vision-board-app --backend add --region us-east-1
```

El siguiente despliegue crea las tablas. Sin backend, el sitio funciona solo con tableros individuales.
