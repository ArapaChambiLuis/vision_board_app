# Vision Board

App web responsiva para crear un tablero de visión con fotos, frases, palabras y metas. Con el fondo de Machu Picchu, cada tarea cumplida abre las nubes hasta mostrar la imagen completa.

El botón de exportar crea una imagen JPG del tablero (1600 × 2080) en el propio navegador; en el celular abre el menú para guardarla o compartirla.

## Estructura

- `public/`: el sitio (HTML, CSS y JavaScript sin framework ni dependencias).
- `amplify.jsonc`: indica a AWS Amplify que publique `public/`.

## Probar en tu computadora

```sh
python3 -m http.server 8000 --directory public
```

Abre http://localhost:8000.

## Finalizar y enviar

En Metas, «Finalizar tablero» muestra el porcentaje cumplido (tareas cumplidas entre el total), por área y comparado con el tablero anterior. Desde ahí se envía por correo con una plantilla y se empieza el próximo tablero con las metas pendientes que elijas.

El correo sale desde la cuenta de la persona: en el celular con el menú de compartir y en la computadora con Gmail u otra app. La app no tiene servidor de correo.

## Datos

El tablero se guarda en el navegador (IndexedDB). No hay cuentas ni sincronización entre dispositivos, y borrar los datos del navegador borra el tablero.
