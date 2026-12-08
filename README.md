# vega-norte-web

Web estática de **AD Vega Norte** (club de fútbol base ficticio), caso de estudio del TFM «Vega Norte Digital» (Máster en IA Generativa, EBIS).

Todos los datos, personas y empresas son ficticios. La web no es pública: lleva `noindex` y solo se enseña en la presentación del TFM. Las instrucciones de trabajo para Claude Code están en [`CLAUDE.md`](CLAUDE.md).

## Requisitos

- Node.js 20.3 o superior (recomendado 22).

## Instalar, arrancar y construir

```bash
npm install
```

```bash
npm run dev
```

Abre <http://localhost:4321>. Los cambios en `contenido/`, `datos/` o `src/` se ven al momento.

```bash
npm run build
```

Genera la web estática en `dist/`. Para verla tal y como quedará:

```bash
npm run preview
```

## Comprobaciones

```bash
npm run check
```

Construye la web y ejecuta `scripts/comprobar.mjs`, que revisa:

- que se generan todas las rutas del mapa del sitio y no hay enlaces internos rotos;
- que ningún titular (H1-H3 o `.titular`) ni ningún `titulo` de contenido supera 6 palabras;
- que el código solo usa colores y fuentes de `diseno/tokens.css`, sin degradados ni oro en texto;
- que no hay emojis, `<iframe>` ni recursos externos (salvo Google Fonts);
- que los formularios cumplen los requisitos legales (datos permitidos del menor, privacidad obligatoria, comunicaciones opcionales, declaración de tutor solo con jugadores, versión de la política publicada) y que ninguna casilla viene marcada;
- que ninguna indicación interna («Se genera…», «Nota interna», «(Fase 2)», `datos/…`) llega a la web;
- que los correos, teléfonos y NIF escritos en los textos coinciden con `datos/club.json`;
- que no hay ningún `.env` en git;
- que no aparecen apellidos de menores (heurística con apellidos frecuentes; solo se admiten los adultos ficticios de `datos/club.json` y los patrocinadores).

### En el navegador

```bash
npm run build
```

```bash
npm run accesibilidad
```

Abre todas las páginas a 360 px y a 1280 px y comprueba:

- axe-core con WCAG 2.1 A y AA, incluido el contraste;
- que no hay desplazamiento horizontal;
- que Oswald nunca baja de 14 px y siempre va en mayúsculas;
- que no hay oro en ningún texto y que los colores de resultado solo están en marcadores y tablas;
- el recorrido con teclado;
- el menú móvil;
- los cuatro formularios en modo demostración, con jugadores dinámicos y entrenador menor de edad.

Necesita Playwright con Chromium. Si no lo tienes:

```bash
npm i --no-save playwright
```

```bash
npx playwright install chromium
```

GitHub Actions ejecuta las dos comprobaciones en cada pull request (`.github/workflows/comprobar.yml`). El resultado de la revisión final del MVP está en [`docs/revision-final.md`](docs/revision-final.md).

## Estructura

| Carpeta | Qué contiene |
|---|---|
| `datos/club.json` | Ficha de datos del club: cifras, categorías, cuotas, plazas, patrocinadores… |
| `datos/formularios.json` | Campos, consentimientos y variable de entorno de cada formulario |
| `contenido/paginas/` | Texto de cada página (Markdown con cabecera) |
| `contenido/noticias/` | Noticias, una por fichero `AAAA-MM-DD-slug.md` |
| `diseno/tokens.css` | Colores, tipografías y escala del Manual de identidad v1.0 |
| `src/content.config.ts` | Esquema de páginas y noticias (el de noticias lo usa n8n: no cambiarlo sin avisar) |
| `src/lib/menu.ts` | Menú principal y del pie, con las rutas de fase 2 ya colocadas y ocultas |
| `src/components/Formulario.astro` | Formulario genérico construido desde `datos/formularios.json` (lógica en `src/scripts/formulario.ts`) |
| `.env.example` | Las tres variables de los webhooks de n8n, vacías, con las URL de producción comentadas |
| `src/lib/config.ts` | Interruptores del sitio (aviso de cookies) |
| `src/components/` | Cabecera, pie, escudo, aviso de cookies y componentes de datos: cifras, tablas de categorías, cuotas y plazas, acordeón de preguntas, regla de imágenes, patrocinadores, resultados y tarjetas de noticia |
| `src/pages/[...ruta].astro` | Publica cada página de `contenido/paginas` en la ruta de su `slug` |
| `src/lib/contenido.ts` | Sustituye las indicaciones de los textos («Se genera desde…», «Formulario …») por su componente y quita las notas internas; si encuentra una indicación que no conoce, la construcción falla |
| `src/lib/secciones.ts` | Lectura de las páginas escritas por bloques (`inicio.md`): los textos entre «comillas» se publican; el resto son notas internas |
| `src/assets/escudo/` | Punto único de sustitución del escudo (ver su `LEEME.md`) |
| `scripts/comprobar.mjs` | Comprobaciones automáticas |

## Cómo se actualiza

- **Datos** (plazas, cuotas, fechas de pruebas, campus): edita `datos/club.json` y reconstruye.
- **Páginas**: edita el `.md` en `contenido/paginas/`. Una página nueva con cabecera y `slug` se publica sola.
- **Noticias**: añade un fichero `contenido/noticias/AAAA-MM-DD-slug.md` con la cabecera del esquema y reconstruye. Se publica en `/noticias/AAAA-MM-DD-slug`, aparece en el listado y, si es de las tres más recientes, en la portada. Si la cabecera no cumple el esquema (por ejemplo, un `tipo` desconocido), la construcción falla y dice por qué.
- **Imagen de una noticia**: guárdala en `src/assets/noticias/` con el mismo nombre que la noticia (`.jpg`, `.png` o `.webp`). Sin imagen, se muestra una ilustración según el tipo.
- **Noticias de ejemplo**: las que llevan `ejemplo: true` se publican mientras `MOSTRAR_NOTICIAS_EJEMPLO` sea `true` en `src/lib/config.ts`.
- **Protocolo de protección**: copia `public/documentos/protocolo-proteccion.pdf`; el botón «Descargar el protocolo» aparece solo cuando el fichero existe.
- **Escudo**: copia `vega-norte-escudo-color.svg` (y opcionalmente `-blanco.svg`) en `src/assets/escudo/`.
- **Fase 2**: cambia `fase: 2` por `fase: 1` en `src/lib/menu.ts` cuando exista la página.

## Formularios y n8n

Hay cinco formularios, construidos desde `datos/formularios.json` con un único componente (`src/components/Formulario.astro`, `CampoFormulario.astro` y `src/scripts/formulario.ts`):

| Formulario | Página | Webhook (flujo n8n) | Variable |
|---|---|---|---|
| `familias` | `/ven-a-jugar/pide-informacion`, opción «Eres tutor de un jugador» | `vn-potenciales-alta-google` (VN · Potenciales · Alta web_google), `accion: alta` | `PUBLIC_WEBHOOK_FAMILIAS` |
| `jugadores` | `/ven-a-jugar/pide-informacion`, opción «Eres jugador mayor de 14 años» | el mismo, `formulario: jugadores` | `PUBLIC_WEBHOOK_FAMILIAS` |
| `completar-jugadores` | `/ven-a-jugar/completar-jugadores` | el mismo, `accion: actualizarJugadores` | `PUBLIC_WEBHOOK_FAMILIAS` |
| `entrenadores` | `/cuerpo-tecnico/unete` | `vn-potenciales-alta-google`, `formulario: entrenadores` | `PUBLIC_WEBHOOK_ENTRENADORES` |
| `contacto` | `/contacto` | `vn-contacto-web-google` (VN · Contacto · Mensaje web_google) | `PUBLIC_WEBHOOK_CONTACTO` |

- **Pide información** (`SelectorFormulario.astro`): primero se elige quién rellena el formulario y solo se muestra ese.
  - **Tutor**: nombre y correo obligatorios; apellidos y teléfono opcionales. Puede enviar solo sus datos o, con «+ Añadir jugador», añadir de 1 a 6 jugadores, ahora o más adelante desde «Completar datos de jugadores» (también enlazada en el correo). Cada jugador se rellena en un bloque y se pasa a la lista con el botón «Añadir jugador»: queda como ficha de solo lectura con «Editar» y «Borrar», y debajo aparece «+ Añadir otro jugador». Si se pulsa «Enviar» con un jugador a medias, el formulario avisa y no envía; un bloque vacío se ignora. Del jugador son obligatorios el nombre y el año de nacimiento (desplegable); apellidos, categoría (se propone por el año), club, sección o letra, división y posición, opcionales. Cada jugador lleva su casilla obligatoria de tutor legal. Tras enviar, la web abre `/ven-a-jugar/gracias`.
  - **Jugador de 14 a 17 años** (LOPDGDD art. 7): sus datos (los mismos campos, con solo los años de nacimiento de 14 a 18 atrás, y categoría solo Cadete o Juvenil), casilla obligatoria «tengo 14 años o más», y los datos de su padre, madre o tutor, a quien n8n informa por correo (art. 14 RGPD). Tras enviar, abre `/ven-a-jugar/gracias-jugador`. No pide correo ni teléfono del menor ni ofrece comunicaciones comerciales: el correo es del tutor (LSSI art. 21).
- **Completar datos de jugadores con el enlace del correo**: n8n envía al tutor sin jugadores un enlace personal `…/ven-a-jugar/completar-jugadores#id=…&nombre=…&email=…&caduca=AAAAMMDD&firma=…`. Los datos van tras `#`, así que el navegador no los manda al servidor web; la página los quita de la barra de direcciones y los guarda solo en esa pestaña. Con ellos saluda al tutor por su nombre de pila, rellena su correo sin dejar cambiarlo, oculta «Cómo funciona» y envía `enlace: { id, caduca, firma }`. El correo fijo se ve sombreado. Tras un envío correcto, con o sin enlace, abre `/ven-a-jugar/gracias-completar`. n8n comprueba la firma (HMAC-SHA256 con una clave que solo tiene n8n) y la caducidad (60 días); si no son válidas responde 422 y la página vuelve al modo normal. Para probarlo en local, cambia `https://0goed5o.cserverhost.cloud/vega-norte` por `http://localhost:4321` y deja igual todo lo demás, incluido lo que va tras `#` (en local no hay prefijo `/vega-norte`).
- **Entrenadores**: pregunta si es mayor de edad; si no, pide fecha de nacimiento y datos y autorización del tutor, y bloquea a los menores de 16.
- **Consentimientos**: privacidad obligatoria; comunicaciones del club opcional y separada; encima del botón, la primera capa de protección de datos. La versión de la política (`version_politica`) viaja en cada envío.
- **Modo demostración** (por defecto en local): si la variable no existe, la web valida y muestra «Ver los datos que se enviarían», pero **no envía nada**.
- **Conectar n8n en local**: copia `.env.example` como `.env` y descomenta las URL de producción. Se leen **al construir**. En el servidor de IONOS no hace falta: `actualizar.sh` usa las de producción si `config.env` no dice otra cosa.
- **Qué recibe n8n**: el contrato del documento «Webhooks n8n _google». Ejemplo de familia con un jugador:

```json
{
  "accion": "alta",
  "formulario": "familias",
  "fechaEnvio": "2026-12-07T18:40:00.000Z",
  "versionPolitica": "1.0",
  "contacto": { "nombre": "Laura", "apellido1": "Prueba", "email": "laura@correo.es", "telefono": "600 111 222" },
  "aceptaPrivacidad": true,
  "consentimientoComercial": false,
  "jugadores": [{ "nombre": "Mario", "anioNacimiento": "2016", "categoria": "Alevín", "equipoLetra": "B" }],
  "declaraTutorLegal": true
}
```

  El formulario del jugador envía `"formulario": "jugadores"`, `"declaraMayor14": true`, `"consentimientoComercial": false` y un único elemento en `jugadores`; `contacto` son los datos del tutor. Los campos opcionales vacíos no se envían; en las etiquetas, los obligatorios llevan asterisco y los opcionales no llevan «(opcional)». Titulación, experiencia y categoría de interés (entrenadores) solo van en el aviso interno al club; n8n no los guarda en BD_Potenciales. El campo trampa no se envía: si un robot lo rellena, la web finge el envío y no manda nada.
- **Respuesta**: 2xx con `ok` → `respuesta_ok` y se vacía el formulario. 400/422 → lista de `errores` de n8n, con las rutas traducidas a las etiquetas del formulario. 404 en «Completar datos» → aviso y enlace a «Pide información». 500, error de red o 15 s sin respuesta → `respuesta_error`; los datos se conservan.
- **CORS**: la web y n8n comparten dominio. Los webhooks solo admiten el origen `https://0goed5o.cserverhost.cloud`.
- **Pruebas**: `npm run accesibilidad` recorre los formularios en modo demostración (selector, jugadores dinámicos, jugador de 13, 14, 15 y 18 años, entrenador menor) y `npm run integracion` los prueba contra un webhook simulado (200, 422, 404, 500 y caída de red).
- **Sin JavaScript** el botón queda desactivado y se ofrece el correo del club.

## Despliegue

La web se publica en el VPS de IONOS, junto a n8n, en `https://DOMINIO-DE-N8N/vega-norte/` y con usuario y contraseña. Se actualiza sola cada 10 minutos desde `main`. Instrucciones en [`despliegue/ionos/LEEME.md`](despliegue/ionos/LEEME.md).

La web no depende del alojamiento: para cualquier otro basta con publicar `dist/`. Para desplegar en un subdirectorio, define estas variables al construir:

```bash
SITE_URL=https://usuario.github.io BASE_PATH=/vega-norte-web npm run build
```
