# Rediseño visual de la web

Rama `feature/rediseno-web-moderno`, creada desde `feature/integracion-n8n` (diciembre de 2026).

## Qué cambia

- **Sistema visual.** Hay tokens nuevos de forma y movimiento en `diseno/tokens.css`: radios, sombras, tiempos de transición y ancho máximo. No hay colores ni tipografías nuevos. Los botones de llamada a la acción tienen forma de píldora y miden al menos 48 px; la flecha avanza al pasar el ratón y el botón se hunde al pulsar.
- **Cabecera fija.** Al desplazarse gana sombra. Lleva siempre el botón «Pide información o prueba», que toma el título de la página. En móvil, el menú usa un icono que se convierte en aspa y tiene zonas táctiles grandes.
- **Portada.**
  - La cabecera lleva el brote del escudo tono sobre tono y las líneas del campo.
  - Debajo hay accesos rápidos a páginas de conversión, con los títulos de sus ficheros.
  - Las tarjetas «Ven a jugar» son grandes y llevan el brote.
  - Cifras, noticias y patrocinadores se organizan en Bento Grid. En la rejilla de patrocinadores, la llamada «Hazte patrocinador» ocupa una celda.
- **Páginas interiores.** Cabecera con antetítulo de sección, brote y faja roja inferior. Las tarjetas de valores, el campus y los avisos tienen esquinas nuevas. Las preguntas frecuentes se muestran en tarjetas y los filtros de noticias en forma de chips.
- **Formularios.** Cada formulario es una tarjeta. Desde 640 px de ancho, los campos cortos van por parejas: apellidos, correo y teléfono, datos del tutor y del jugador. Solo cambia el CSS: los campos, el `destino`, los consentimientos, la primera capa de protección de datos y la lógica de `formulario.ts` no se tocan. El orden del código, de lectura y de tabulación es el mismo. Cada consentimiento va en su propia tarjeta, sin ninguna casilla marcada.
- **Grafismo nuevo.** `Brote.astro` es el brote del escudo usado como ilustración decorativa, igual que en la primera equipación. Es SVG, decorativo y sin personas.

## Decisiones frente al encargo

- **Degradados.** Pedían degradados sutiles, pero el Manual v1.0 los prohíbe y `scripts/comprobar.mjs` los rechaza. Se sustituyen por capas planas tono sobre tono (`color-mix` entre colores de la paleta), que es el mismo recurso de la camiseta.
- **Escala tipográfica.** Se mantiene la del manual. La única excepción es la cifra grande del Bento de cifras (120 px en escritorio), que solo contiene números.
- **Animaciones.** Ningún contenido entra con opacidad 0, para no afectar al contraste ni a la lectura. Con `prefers-reduced-motion` se desactivan todas.

## Comprobaciones

`npm run check`, `npm run accesibilidad` (axe WCAG 2.1 AA a 360 y 1280 px, teclado, menú móvil y formularios) y `npm run integracion` (10 envíos simulados al webhook) pasan sin errores.
