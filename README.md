# Vision Board

App web responsiva para crear un tablero de visión con fotos, frases, palabras y metas. Con el fondo de Machu Picchu, cada tarea cumplida abre las nubes hasta mostrar la imagen completa.

## Estructura

- `public/`: el sitio (HTML, CSS y JavaScript sin framework ni dependencias).
- `amplify.yml`: indica a AWS Amplify Hosting que publique `public/`.

## Probar en tu computadora

```sh
python3 -m http.server 8000 --directory public
```

Abre http://localhost:8000.

## Datos

El tablero se guarda en el navegador (IndexedDB). No hay cuentas ni sincronización entre dispositivos, y borrar los datos del navegador borra el tablero.
