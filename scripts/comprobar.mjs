#!/usr/bin/env node
// Comprobaciones automáticas de las reglas de CLAUDE.md y del Manual de identidad.
// Uso: npm run check (construye y comprueba) o npm run comprobar (solo comprueba dist/).
// Sale con código 1 si hay algún error. Los avisos no hacen fallar.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { execSync } from 'node:child_process';

const RAIZ = new URL('..', import.meta.url).pathname;
const DIST = join(RAIZ, 'dist');
const BASE = (process.env.BASE_PATH || '/').replace(/\/$/, '');

const errores = [];
const avisos = [];
const error = (regla, msj) => errores.push(`[${regla}] ${msj}`);
const aviso = (regla, msj) => avisos.push(`[${regla}] ${msj}`);

function ficheros(dir, exts) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return ficheros(p, exts);
    return exts.includes(extname(n)) ? [p] : [];
  });
}

const rel = (p) => relative(RAIZ, p);
const textoPlano = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
// Palabras: se ignoran signos sueltos como «·», «-» o «—».
const palabras = (t) => t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));

const MAX_PALABRAS = 6;

// ---------------------------------------------------------------------------
// 1. Rutas del mapa del sitio (MVP)
// ---------------------------------------------------------------------------
const RUTAS_MVP = [
  '/',
  '/club/quienes-somos',
  '/club/valores',
  '/club/proteccion-de-menores',
  '/equipos',
  '/ven-a-jugar/familias',
  '/ven-a-jugar/jugadores',
  '/ven-a-jugar/pide-informacion',
  '/ven-a-jugar/completar-jugadores',
  '/ven-a-jugar/gracias',
  '/ven-a-jugar/gracias-jugador',
  '/ven-a-jugar/gracias-completar',
  '/ven-a-jugar/cuotas',
  '/ven-a-jugar/preguntas-frecuentes',
  '/cuerpo-tecnico/unete',
  '/noticias',
  '/contacto',
  '/legal/privacidad',
  '/legal/cookies',
  '/legal/aviso-legal',
];

// Si MOSTRAR_NOTICIAS_EJEMPLO es false, las noticias con `ejemplo: true` no se publican.
const config = readFileSync(join(RAIZ, 'src/lib/config.ts'), 'utf8');
const MOSTRAR_EJEMPLOS = !/MOSTRAR_NOTICIAS_EJEMPLO\s*=\s*false/.test(config);

if (!existsSync(DIST)) {
  console.error('No existe dist/. Ejecuta antes «npm run build» o usa «npm run check».');
  process.exit(1);
}

const htmlDeRuta = (ruta) => join(DIST, ruta === '/' ? 'index.html' : `${ruta.slice(1)}/index.html`);

for (const ruta of RUTAS_MVP) {
  if (!existsSync(htmlDeRuta(ruta))) error('rutas', `${ruta} no se ha generado`);
}

const noticias = ficheros(join(RAIZ, 'contenido/noticias'), ['.md']);
for (const n of noticias) {
  const slug = n.split('/').pop().replace(/\.md$/, '');
  const ruta = `/noticias/${slug}`;
  const esEjemplo = /^ejemplo:\s*true\s*$/m.test(readFileSync(n, 'utf8').split(/^---$/m)[1] ?? '');
  if (esEjemplo && !MOSTRAR_EJEMPLOS) continue;
  if (!existsSync(htmlDeRuta(ruta))) error('rutas', `${ruta} no se ha generado`);
}

// Enlaces internos rotos
const paginasHtml = ficheros(DIST, ['.html']);
for (const p of paginasHtml) {
  const html = readFileSync(p, 'utf8');
  for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"#?]+)[^"]*"/g)) {
    if (!href.startsWith('/')) continue;
    let ruta = BASE && href.startsWith(BASE) ? href.slice(BASE.length) : href;
    ruta = ruta.replace(/\/$/, '') || '/';
    if (extname(ruta)) continue;
    if (!existsSync(htmlDeRuta(ruta))) error('enlaces', `${rel(p)} enlaza a ${href}, que no existe`);
  }
}

// ---------------------------------------------------------------------------
// 2. Titulares de 6 palabras como máximo
// ---------------------------------------------------------------------------
for (const p of paginasHtml) {
  const html = readFileSync(p, 'utf8');
  const titulares = [
    ...[...html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map((m) => m[2]),
    ...[...html.matchAll(/<(\w+)\b[^>]*class="[^"]*\btitular\b[^"]*"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2]),
  ];
  for (const t of titulares) {
    const texto = textoPlano(t);
    const n = palabras(texto).length;
    if (n > MAX_PALABRAS) error('titulares', `${rel(p)}: «${texto}» tiene ${n} palabras`);
  }
}

// Los títulos de las cabeceras de contenido acaban siendo H1 (incluidas noticias nuevas de n8n).
for (const md of ficheros(join(RAIZ, 'contenido'), ['.md'])) {
  const cab = readFileSync(md, 'utf8').match(/^---\n([\s\S]*?)\n---/);
  const titulo = cab?.[1].match(/^titulo:\s*"?(.*?)"?\s*$/m)?.[1];
  if (titulo && palabras(titulo).length > MAX_PALABRAS)
    error('titulares', `${rel(md)}: el título «${titulo}» tiene ${palabras(titulo).length} palabras`);
}

// ---------------------------------------------------------------------------
// 3. Colores y tipografías: solo los de diseno/tokens.css
// ---------------------------------------------------------------------------
const tokens = readFileSync(join(RAIZ, 'diseno/tokens.css'), 'utf8');
const tokensDefinidos = new Set([...tokens.matchAll(/(--vn-[\w-]+)\s*:/g)].map((m) => m[1]));
const fuentes = ficheros(join(RAIZ, 'src'), ['.astro', '.css', '.ts', '.js', '.mjs']);

for (const f of fuentes) {
  const codigo = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const lineas = codigo.split('\n');
  lineas.forEach((linea, i) => {
    const donde = `${rel(f)}:${i + 1}`;
    if (/(^|[\s:(,])#[0-9a-fA-F]{3,8}\b(?![-\w])/.test(linea) && /(color|background|border|fill|stroke|outline|shadow)/i.test(linea))
      error('colores', `${donde}: color escrito a mano; usa una variable de tokens.css`);
    if (/\b(rgba?|hsla?|hwb|lab|lch|oklch)\(/.test(linea)) error('colores', `${donde}: color escrito a mano`);
    if (/gradient\(/.test(linea)) error('colores', `${donde}: degradado (prohibido por el manual)`);
    if (/(^|[^-])color\s*:\s*var\(--vn-oro\)/.test(linea)) error('colores', `${donde}: el oro nunca se usa para texto`);
    if (/font-family\s*:/.test(linea) && !/var\(--vn-fuente-(titulo|texto)\)|inherit/.test(linea))
      error('tipografia', `${donde}: fuente fuera de tokens.css`);
    for (const [, v] of linea.matchAll(/var\((--vn-[\w-]+)/g))
      if (!tokensDefinidos.has(v)) error('colores', `${donde}: ${v} no existe en tokens.css`);
  });
}

// ---------------------------------------------------------------------------
// 4. Sin emojis en la web
// ---------------------------------------------------------------------------
const permitidos = new Set(['©', '®', '™']);
for (const p of paginasHtml) {
  const texto = textoPlano(readFileSync(p, 'utf8').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ''));
  const emojis = [...texto.matchAll(/\p{Extended_Pictographic}/gu)].map((m) => m[0]).filter((c) => !permitidos.has(c));
  if (emojis.length) error('emojis', `${rel(p)}: ${[...new Set(emojis)].join(' ')}`);
}

// ---------------------------------------------------------------------------
// 5. Sin servicios externos que instalen cookies
// ---------------------------------------------------------------------------
const HOST_PROPIO = new URL(process.env.SITE_URL || 'http://localhost:4321').host;
const HOSTS_PERMITIDOS = ['fonts.googleapis.com', 'fonts.gstatic.com', HOST_PROPIO];
for (const p of paginasHtml) {
  const html = readFileSync(p, 'utf8');
  if (/<iframe\b/i.test(html)) error('externos', `${rel(p)}: contiene un <iframe>`);
  for (const [, src] of html.matchAll(/<(?:script|link|img|source|video|audio)\b[^>]*\b(?:src|href)="(https?:\/\/[^"]+)"/g)) {
    const host = new URL(src).host;
    if (!HOSTS_PERMITIDOS.includes(host)) error('externos', `${rel(p)}: carga un recurso de ${host}`);
  }
}

// ---------------------------------------------------------------------------
// 6. Datos de menores y consentimientos en los formularios (requisitos WEB-03..24)
// ---------------------------------------------------------------------------
const specForm = JSON.parse(readFileSync(join(RAIZ, 'datos/formularios.json'), 'utf8'));
const { formularios } = specForm;
// WEB-10: del jugador solo estos datos; nunca DNI, fotos ni salud.
const CAMPOS_JUGADOR = new Set(['nombre', 'apellidos', 'anio_nacimiento', 'categoria', 'club_procedencia', 'equipo_letra', 'division', 'demarcacion', 'tutor_legal']);
for (const c of specForm.campos_jugador) {
  if (!CAMPOS_JUGADOR.has(c.nombre)) error('menores', `campos_jugador: ${c.nombre} no está entre los datos permitidos del jugador (WEB-10)`);
}
const tutorJugador = specForm.campos_jugador.find((c) => c.destino === 'declaraTutorLegal');
const PROHIBIDOS = /dni|nie|pasaporte|foto|imagen|salud|alergi|lesion|medic/i;
// Campos de cada formulario con las inclusiones de campos_jugador expandidas, como hace src/lib/formularios.ts
const camposDe = (f) =>
  f.campos.flatMap((c) =>
    c.incluir ? specForm.campos_jugador.filter((j) => !j.solo_tutor).map((j) => ({ ...j, destino: c.prefijo + j.destino, regla_anio: j.tipo === 'anio' ? c.regla_anio : j.regla_anio, obligatorio: j.tipo === 'anio' && c.regla_anio ? true : j.obligatorio })) : [c],
  );
for (const f of formularios) {
  const campos = camposDe(f);
  for (const c of [...campos, ...(f.jugadores ? specForm.campos_jugador : [])]) {
    if (c.tipo === 'seccion') continue;
    if (PROHIBIDOS.test(c.nombre) || PROHIBIDOS.test(c.etiqueta)) error('menores', `formulario ${f.id}: el campo ${c.nombre} pide un dato no permitido`);
    if (!c.destino) error('formularios', `formulario ${f.id}: el campo ${c.nombre} no tiene destino en el contrato de n8n`);
  }
  const cons = f.consentimientos ?? [];
  const priv = cons.find((c) => c.nombre === 'acepta_privacidad');
  if (!priv || !priv.obligatorio) error('menores', `formulario ${f.id}: el consentimiento de privacidad debe existir y ser obligatorio (WEB-03)`);
  const com = cons.find((c) => c.nombre === 'consentimiento_comercial');
  if (com && com.obligatorio) error('menores', `formulario ${f.id}: la casilla de comunicaciones debe ser opcional (WEB-04/05)`);
  if (priv && /informaci[oó]n|novedades|comunicaciones/i.test(priv.texto)) error('menores', `formulario ${f.id}: la casilla de privacidad no puede agrupar comunicaciones comerciales (WEB-06)`);
  if (f.jugadores && (!tutorJugador || !tutorJugador.obligatorio || tutorJugador.tipo !== 'casilla'))
    error('menores', `formulario ${f.id}: cada jugador debe llevar la casilla obligatoria de tutor legal (WEB-12)`);
  // Formulario del propio jugador: 14 a 17 años, declaración de edad y sin comunicaciones comerciales
  if (f.campos.some((c) => c.incluir)) {
    const decl = campos.find((c) => c.destino === 'declaraMayor14');
    if (!decl || !decl.obligatorio) error('menores', `formulario ${f.id}: falta la casilla obligatoria «tengo 14 años o más»`);
    if (!campos.some((c) => c.tipo === 'anio' && c.regla_anio === 'jugador_menor' && c.obligatorio)) error('menores', `formulario ${f.id}: el año de nacimiento del jugador debe ser obligatorio y comprobar la edad de 14 a 17 años`);
    const inc = f.campos.find((c) => c.incluir);
    if (!inc.categorias || inc.categorias.some((x) => !['Cadete', 'Juvenil'].includes(x))) error('formularios', `formulario ${f.id}: un jugador de 14 a 17 años solo puede elegir Cadete o Juvenil`);
    if (com || f.fijos?.consentimientoComercial !== false) error('menores', `formulario ${f.id}: el formulario del jugador no puede pedir comunicaciones comerciales (LSSI art. 21: el correo es del tutor)`);
    if (campos.some((c) => c.destino?.startsWith('jugadores.0.') && /email|tel/.test(c.tipo))) error('menores', `formulario ${f.id}: no se piden correo ni teléfono del menor (minimización)`);
    if (campos.some((c) => c.destino === 'declaraTutorLegal')) error('menores', `formulario ${f.id}: el menor no puede declarar en nombre del tutor`);
  }
}
for (const f of formularios)
  if (f.pagina_ok && !existsSync(htmlDeRuta(f.pagina_ok))) error('formularios', `formulario ${f.id}: la página de agradecimiento ${f.pagina_ok} no existe`);
// Los campos opcionales no llevan «(opcional)»: los obligatorios se marcan con asterisco.
for (const c of [...specForm.campos_jugador, ...formularios.flatMap((f) => [...f.campos, ...(f.consentimientos ?? [])])])
  if (/\(opcional\)/i.test(c.etiqueta ?? c.texto ?? '')) error('formularios', `campo ${c.nombre}: quita «(opcional)» de la etiqueta`);
if (specForm.edad_minima_jugador !== 14) error('menores', 'edad_minima_jugador debe ser 14 (LOPDGDD art. 7)');
// WEB-07 / B3: la versión que envía la web es la publicada en la política.
const politica = readFileSync(join(RAIZ, 'contenido/paginas/legal/privacidad.md'), 'utf8');
if (!new RegExp(`Versión ${specForm.version_politica.replace('.', '\\.')}\\b`).test(politica))
  error('formularios', `la política de privacidad no muestra la «Versión ${specForm.version_politica}» que envían los formularios`);
for (const p of paginasHtml) {
  const html = readFileSync(p, 'utf8');
  for (const [input] of html.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g))
    if (/\bchecked\b/.test(input)) error('menores', `${rel(p)}: casilla de consentimiento marcada por defecto`);
}

// ---------------------------------------------------------------------------
// 7. Ninguna indicación interna llega a la web publicada
// ---------------------------------------------------------------------------
const INTERNAS = [/datos\/club\.json/, /formularios\.json/, /Nota interna/i, /Se genera/, /\(Fase 2\)/, /\(bloque \d+\)/, /`/];
for (const p of paginasHtml) {
  const texto = textoPlano(readFileSync(p, 'utf8').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ''));
  for (const patron of INTERNAS) {
    const m = texto.match(patron);
    if (m) error('notas', `${rel(p)}: se ha publicado una indicación interna («…${texto.slice(Math.max(0, m.index - 30), m.index + 40)}…»)`);
  }
}

// ---------------------------------------------------------------------------
// 8. Correos, teléfonos y NIF escritos en los textos coinciden con datos/club.json
// ---------------------------------------------------------------------------
const fichaTexto = readFileSync(join(RAIZ, 'datos/club.json'), 'utf8');
for (const md of ficheros(join(RAIZ, 'contenido/paginas'), ['.md'])) {
  const texto = readFileSync(md, 'utf8');
  const datos = [
    ...texto.matchAll(/[\w.-]+@[\w-]+\.[\w.]+/g),
    ...texto.matchAll(/\+34(?:\s?\d){9}/g),
    ...texto.matchAll(/\b[A-Z]-\d{8}\b/g),
  ].map((m) => m[0].replace(/\.$/, ''));
  for (const d of new Set(datos))
    if (!fichaTexto.includes(d)) error('datos', `${rel(md)}: «${d}» no coincide con ningún dato de datos/club.json`);
}

// ---------------------------------------------------------------------------
// 9. Sin apellidos de menores
// ---------------------------------------------------------------------------
// Heurística: busca «Nombre Apellido» con un apellido frecuente en España.
// Solo se permiten los adultos del club que figuran en datos/club.json
// (directiva y Delegada), que son ficticios. Cualquier otra coincidencia es un
// error: si es un adulto o un nombre de lugar, hay que revisarlo a mano.
const APELLIDOS = new Set(
  `García Rodríguez González Fernández López Martínez Sánchez Pérez Gómez Martín Jiménez Ruiz Hernández Díaz Moreno
  Muñoz Álvarez Romero Alonso Gutiérrez Navarro Torres Domínguez Vázquez Ramos Gil Ramírez Serrano Molina Morales
  Suárez Ortega Delgado Castro Ortiz Rubio Marín Sanz Núñez Iglesias Medina Garrido Cortés Castillo Lozano Guerrero
  Cano Prieto Méndez Calvo Gallego Vidal Márquez Herrera Peña Cabrera Carrasco Díez Caballero Reyes Nieto Aguilar
  Pascual Santana Herrero Lorenzo Montero Hidalgo Giménez Ibáñez Ferrer Durán Benítez Mora Vicente Vargas Arias
  Carmona Crespo Román Pastor Soto Sáez Velasco Moya Soler Parra Esteban Bravo Gallardo Rojas Olmedo Berrocal Lara
  Arranz Quintana Heras Montes Rivas Pardo Mendoza Sierra Aguado Rey Merino Bermejo Lucas Benito`.split(/\s+/),
);
const ficha = JSON.parse(fichaTexto);
// Nombres permitidos con apellido: adultos ficticios del club y patrocinadores (negocios).
const PERMITIDOS = [...ficha.directiva.map((d) => d.nombre), ficha.proteccion.delegada, ...ficha.patrocinadores.map((p) => p.nombre)];
const PAREJA = /([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)\s+(?=([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+))/g;

function buscarApellidos(texto, donde) {
  for (const [, antes, despues] of texto.matchAll(PAREJA)) {
    if (!APELLIDOS.has(despues)) continue;
    const pareja = `${antes} ${despues}`;
    if (PERMITIDOS.some((n) => n.includes(pareja))) continue;
    error('menores', `${donde}: «${pareja}» parece un nombre con apellido; los menores solo aparecen con nombre de pila`);
  }
}

for (const f of [...ficheros(join(RAIZ, 'contenido'), ['.md']), ...ficheros(join(RAIZ, 'datos'), ['.json'])])
  buscarApellidos(readFileSync(f, 'utf8'), rel(f));
for (const p of paginasHtml)
  buscarApellidos(textoPlano(readFileSync(p, 'utf8').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '')), rel(p));

// ---------------------------------------------------------------------------
// 10. Nunca subir un .env real
// ---------------------------------------------------------------------------
try {
  const seguidos = execSync('git ls-files', { cwd: RAIZ, encoding: 'utf8' }).split('\n');
  for (const f of seguidos) if (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example')) error('secretos', `${f} está en git`);
} catch {
  aviso('secretos', 'no se ha podido consultar git');
}

// ---------------------------------------------------------------------------
console.log(`Comprobadas ${paginasHtml.length} páginas HTML y ${fuentes.length} ficheros de código.\n`);
if (avisos.length) console.log(`Avisos (${avisos.length}):\n  ${avisos.join('\n  ')}\n`);
if (errores.length) {
  console.error(`Errores (${errores.length}):\n  ${errores.join('\n  ')}`);
  process.exit(1);
}
console.log('Todo correcto.');
