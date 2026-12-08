# Panel de consulta del club (`/panel`)

Página interna, de **solo lectura**, que enseña **cifras agregadas** del club: solicitudes, jugadores potenciales, cuotas, conciliación de pagos y avisos. Nunca muestra nombres, correos, teléfonos ni DNI.

Estado: **modo demostración**. Con los datos ficticios de `datos/panel-demo.json`. Todavía no hay flujo de n8n conectado.

## Cómo se ve cada modo

| Situación | Qué ocurre |
|---|---|
| Sin `PUBLIC_PANEL_URL` | Se pintan al construir los datos de `datos/panel-demo.json`, con un aviso visible de «Datos de demostración». |
| Con `PUBLIC_PANEL_URL` | La web no pinta cifras al construir. El navegador pide el JSON a esa URL al cargar la página y lo dibuja. |
| Con URL y fallo de red o JSON no válido | Se muestra un aviso de error. **Nunca** se enseñan las cifras de demostración como si fueran reales. |

Las variables (se leen al construir la web, como las de los formularios):

- `PUBLIC_PANEL_URL`: URL de producción del flujo de n8n (por ejemplo `https://DOMINIO/webhook/vn-panel-resumen`).
- `PUBLIC_PANEL_CLAVE` (opcional): se envía en la cabecera `X-Panel-Clave`.

> Pendiente: `despliegue/ionos/actualizar.sh` solo pasa al contenedor las variables que conoce. Habrá que añadir estas dos cuando se conecte el flujo (se deja para después de fusionar la integración de formularios, que también modifica ese script).

## Contrato del JSON (versión 1.0)

`GET` (o `POST`) al webhook; respuesta `200` con `Content-Type: application/json`. La forma exacta está en `datos/panel-demo.json` y se valida en `src/lib/panel.ts` (`validar()`).

| Campo | Tipo | Qué es | Origen sugerido |
|---|---|---|---|
| `version` | texto | Siempre `"1.0"`. Si cambia, la web lo rechaza | n/a |
| `demo` | booleano | `true` solo en el fichero de demostración; el flujo real debe enviar `false` u omitirlo | n/a |
| `generado` | texto ISO 8601 | Fecha y hora del cálculo | n8n |
| `solicitudes.total` | número | Fichas de `Potenciales` | `BD_Potenciales › Potenciales` |
| `solicitudes.ultimos_30_dias` | número | Fichas con `FechaAlta` en los últimos 30 días | idem |
| `solicitudes.comunicaciones_aceptadas_pct` | número 0-100 | % con `ConsentimientoComercial = SI` | idem |
| `solicitudes.fichas_bloqueadas` | número | `EstadoDatos = Bloqueado` | idem |
| `solicitudes.por_tipo` | lista `{clave, etiqueta, valor}` | Por `Tipo` (`TutorInteresado`, `TutorContacto`, `EntrenadorContacto`) | idem |
| `jugadores_potenciales.total` | número | Filas de jugadores | `DatosPotencialesJugadores` |
| `jugadores_potenciales.por_categoria` | lista `{etiqueta, valor}` | Por `Categoria` (`Sin indicar` si está vacía) | idem |
| `club.jugadores_activos` | número | `Estado = Activo` | `BD_Equipos › Jugadores` |
| `club.equipos` | número | Equipos de la temporada | `BD_Equipos › Equipos` |
| `cuotas.por_concepto` | lista `{concepto, pagado, retrasado, pendiente}` | Nº de cobros por `Concepto` y `EstadoCobro` | `BD_Equipos › Cobros` |
| `cuotas.importe` | `{cobrado, retrasado, pendiente}` | Suma de importes en euros por estado | `Cobros` + `Cuotas` |
| `conciliacion` | `{coincide, duda, sin_identificar}` | Pagos recibidos por `EstadoConciliacion` (Match / Duda / No Match) | `CobrosRecibidos` |
| `avisos.enviados` | número | Suma de `NumAviso` | `BD_Equipos › Cobros` |
| `contenidos` | `null` u objeto `{por_aprobar, aprobados_30_dias, rechazados_30_dias}` | Aún por definir. Con `null` el bloque no se muestra | por definir |

### Reglas que debe cumplir el flujo

1. **Solo agregados.** El JSON no puede contener nombres, apellidos, correos, teléfonos, DNI ni identificadores de personas. `BD_Equipos › Jugadores` contiene DNI: el flujo debe calcular las cifras sin copiarlos a la respuesta.
2. **Solo lectura.** El flujo no escribe en ninguna hoja.
3. **Números no negativos.** La web rechaza una respuesta con valores negativos o que no sean números.
4. **Cambios de forma = nueva versión.** Si se añaden o quitan campos, se sube `version` y se actualiza este documento y `src/lib/panel.ts`.

## Protección del acceso (qué protege y qué no)

- La página lleva `noindex` (como toda la web) y no aparece en el menú ni en el pie. Hoy queda bajo la contraseña de la web.
- `PUBLIC_PANEL_CLAVE` **viaja en el código de la página**: sirve para filtrar peticiones casuales, no es un secreto. La protección real es la contraseña de acceso a `/panel` y que los datos son agregados.
- El webhook de n8n debe aceptar solo el dominio de la web (CORS), como ya hace el flujo de alta.
- Opcional, para después: una segunda contraseña solo para `/panel` en Traefik.

## Pendiente

- Flujo de n8n `vn-panel-resumen` que devuelva este JSON (lo decide el equipo).
- Definir el bloque «contenidos por aprobar».
- Añadir `/panel` al mapa del sitio de `CLAUDE.md` y las variables a `.env.example` y `actualizar.sh`, una vez fusionada la integración de formularios (PR #16), para no pisar esos ficheros.
