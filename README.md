# Lector con guía de lectura

Lector web de **PDF, EPUB, MOBI/AZW3** (también FB2 y CBZ) con una guía de
resaltado de línea que se maneja con teclado y mouse. Todo ocurre en el
navegador: los archivos no se suben a ningún servidor.

## Cómo usarlo

```bash
python3 serve.py
```

Abrí <http://127.0.0.1:8765> y arrastrá un libro a la ventana (o usá **Abrir**).
No hace falta instalar nada: no hay paso de build.

## Usarlo en el iPhone

La app se instala desde Safari y no necesita App Store. Primero hay que publicarla:

```bash
python3 tools/build_pwa.py
```

Eso crea `dist/`, con solo lo necesario. Subí esa carpeta a un servicio de páginas
estáticas con HTTPS, como Netlify Drop (<https://app.netlify.com/drop>) o GitHub Pages.
Después de cada cambio, volvé a generarla y a subirla.

En el iPhone: abrí la dirección en Safari, tocá **Compartir → Agregar a pantalla de inicio**
y abrí la app una vez con internet. A partir de ahí funciona sin conexión.
Los libros no se suben a ningún lado: se abren desde el teléfono.

- **Abajo a la izquierda / derecha**: línea anterior / siguiente (▲ / ▼). En palabra por palabra
  pasan a ser palabra anterior / siguiente (← / →) y aparece **▶ / ❚❚** abajo al centro.
- **Tocar el texto**: lleva la franja a esa línea o palabra.
- **Deslizar a los costados**: cambia de página en EPUB y MOBI; en PDF se desplaza con el dedo.

## Biblioteca

La pantalla principal muestra todos los libros y documentos que abriste, con su portada,
autor y cuánto llevás leído; el último que leíste aparece primero. Tocá uno para seguir
leyéndolo. Los archivos quedan guardados en el dispositivo (no se suben a ningún lado);
**✕** quita uno de la biblioteca (pide confirmación). Mientras leés, **‹ Biblioteca** (`B`) vuelve.

## Sincronizar entre dispositivos

En **⚙ → Sincronizar entre dispositivos** conectás tu cuenta de GitHub con un token que solo
tenga el permiso **gist**. Desde ahí, por dónde vas en cada libro se guarda en un gist secreto
de tu cuenta: al abrir el libro en otro dispositivo seguís donde lo dejaste, y si volvés a la app
después de leer en otro lado, te ofrece ir a esa posición. Sin conexión se sigue leyendo normal y
la posición se envía cuando vuelve internet. No se sincronizan los libros (cada dispositivo
necesita el mismo archivo) ni la configuración, que es propia de cada dispositivo.

## Guía de lectura

- **Texto resaltado** / **Texto no resaltado**: opacidad del texto dentro y fuera de la guía,
  con **−** / **+** de a 10 %; los bloques muestran el nivel.
- **Líneas**: cuántas líneas abarca la franja.
- **Modo**: *Ajustar a línea* (la franja se ajusta a las líneas reales del texto)
  o *Franja libre* (alto fijo; sirve para PDFs escaneados sin texto).
- **Letra A− / A+** (en ⚙): tamaño de letra en EPUB/MOBI (zoom en PDF); el porcentaje vuelve al tamaño original.
- **Palabra por palabra** (`W`): la franja resalta una sola palabra y avanza sola, a 200 palabras
  por minuto de entrada (control **Velocidad**, de 100 a 400), siguiendo de línea en línea y de página en página. **▶ Reproducir / ❚❚ Pausa**
  (o `Espacio`) la detiene y la retoma; un clic en una palabra lleva la lectura ahí.
  `↓`/`↑` siguen moviendo de a una palabra. Solo en modo *Ajustar a línea*.
- **⚙** (arriba a la derecha): muestra u oculta las opciones: **Tema**, tamaño de **Letra**
  (zoom en PDF) y todas las opciones de la guía. En la biblioteca solo muestra el tema.
- **☰ Índice** (`I`): lista de capítulos o secciones del documento; un clic lleva a esa parte y la sección actual aparece marcada.
- **Estilo**: *Zona* pinta un rectángulo detrás del texto; *Letras de color* pinta las letras
  mismas del **Color** elegido entre 20 de una paleta (solo aparece con este estilo). En tema
  claro, los colores muy claros se oscurecen lo justo para que se puedan leer.
- **Seguir puntero**, y **tema** claro / sepia / oscuro.

Los ajustes y la última posición de cada libro se guardan en el navegador.

### Teclado

| Tecla | Acción |
|---|---|
| `↓` / `J` · `↑` / `K` | Línea siguiente / anterior (cambia de página al llegar al borde) |
| `Shift` + `↓` / `↑` | Saltar 5 líneas |
| `→` `←` `AvPág` `RePág` `Espacio` | Cambiar de página |
| `Espacio` / `P` | En palabra por palabra: reproducir / pausar |
| `+` / `-` | Más / menos líneas (alto de la franja en modo libre) |
| `[` / `]` | Opacidad del texto no resaltado |
| `{` / `}` | Opacidad del texto resaltado |
| `Ctrl`/`⌘` + `+` / `-` / `0` | Agrandar / achicar la letra (zoom en PDF) / tamaño original |
| `G` · `M` · `F` · `W` | Guía sí/no · modo · seguir puntero · palabra por palabra |
| `I` | Mostrar / ocultar el índice de contenido |
| `B` | Volver a la biblioteca |
| `O` · `?` | Abrir archivo · ayuda |

### Mouse

- Mover el puntero: la franja sigue la línea bajo el cursor.
- Clic: lleva la franja a esa línea.
- `Alt`/`⌥` + rueda: avanzar o retroceder línea por línea.
- Modo libre: arrastrá la manija bajo la franja para cambiar su alto.

## Estructura

- `src/readers/pdfReader.js`: PDF con pdf.js (scroll continuo, capa de texto).
- `src/readers/bookReader.js`: EPUB/MOBI/AZW3 con foliate-js (paginado).
- `src/guide/lineDetector.js`: agrupa rectángulos de texto en líneas y columnas.
- `src/guide/readingGuide.js`: la franja y el velo que atenúa el resto.
- `src/guide/controls.js`: teclado y mouse.
- `src/vendor/foliate-js/`: [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT), que incluye pdf.js (Apache 2.0).

Para probar rápido se puede abrir un archivo servido desde esta carpeta con
`?url=`, por ejemplo `http://127.0.0.1:8765/?url=.samples/quijote.epub`.
