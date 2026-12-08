#!/usr/bin/env node
// Comprobaciones en el navegador (complementan scripts/comprobar.mjs).
// Uso: npm run build && npm run accesibilidad
//
// Para cada página del sitio, a 360 px y a 1280 px:
//  - sin desplazamiento horizontal;
//  - axe-core con las reglas WCAG 2.1 A y AA (incluido el contraste);
//  - estilos calculados: Oswald nunca por debajo de 14 px y siempre en mayúsculas,
//    oro nunca en texto, colores de resultado solo en marcadores y tablas.
// Además: recorrido con teclado (enlace «Saltar al contenido», foco visible,
// sin trampas de foco), menú móvil con teclado y los formularios en modo
// demostración (validan y no envían nada).
//
// Necesita Playwright con Chromium (ver README).
import { spawn } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Falta Playwright. Instálalo con «npm i --no-save playwright» y «npx playwright install chromium».');
  process.exit(1);
}
const AXE = require.resolve('axe-core/axe.min.js');

const RAIZ = new URL('..', import.meta.url).pathname;
const PUERTO = 4329;
const ORIGEN = `http://localhost:${PUERTO}`;
const ANCHOS = [360, 1280];

if (!existsSync(join(RAIZ, 'dist'))) {
  console.error('No existe dist/. Ejecuta antes «npm run build».');
  process.exit(1);
}

const errores = [];
const error = (regla, msj) => errores.push(`[${regla}] ${msj}`);

const RUTAS = [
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
  '/404',
  ...readdirSync(join(RAIZ, 'dist/noticias'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => `/noticias/${d.name}`),
];

// Valores RGB de los tokens que tienen restricciones de uso
const ORO = 'rgb(201, 162, 39)';
const RESULTADO = ['rgb(30, 142, 78)', 'rgb(176, 122, 0)'];

// ---------------------------------------------------------------------------
const servidor = spawn('npx', ['astro', 'preview', '--port', String(PUERTO)], { cwd: RAIZ, stdio: 'ignore' });
const parar = () => servidor.kill();
process.on('exit', parar);

async function esperarServidor() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(ORIGEN)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('El servidor de vista previa no arranca');
}

async function revisarPagina(pagina, ruta, ancho) {
  const donde = `${ruta} (${ancho} px)`;
  await pagina.goto(ORIGEN + ruta, { waitUntil: 'networkidle' });

  const scroll = await pagina.evaluate(() => document.documentElement.scrollWidth);
  if (scroll > ancho) error('movil', `${donde}: la página mide ${scroll} px de ancho`);

  await pagina.addScriptTag({ path: AXE });
  const resultado = await pagina.evaluate(() =>
    // eslint-disable-next-line no-undef
    axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }),
  );
  for (const v of resultado.violations)
    error('axe', `${donde}: ${v.id} (${v.impact}) en ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')} — ${v.help}`);

  if (ancho !== 1280) return;
  const estilos = await pagina.evaluate(
    ({ ORO, RESULTADO }) => {
      const fallos = [];
      const conTexto = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      for (const el of document.querySelectorAll('body *')) {
        if (!conTexto(el)) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('.solo-lectores')) continue;
        const texto = el.textContent.trim().slice(0, 40);
        if (/Oswald/.test(cs.fontFamily)) {
          if (parseFloat(cs.fontSize) < 14) fallos.push(`Oswald a ${cs.fontSize}: «${texto}»`);
          if (cs.textTransform !== 'uppercase' && /\p{L}/u.test(texto)) fallos.push(`Oswald sin mayúsculas: «${texto}»`);
        }
        if (cs.color === ORO) fallos.push(`texto en oro: «${texto}»`);
        if (RESULTADO.includes(cs.color) && !el.closest('.marcador, .resultados, table'))
          fallos.push(`color de resultado fuera de marcador o tabla: «${texto}»`);
      }
      return fallos;
    },
    { ORO, RESULTADO },
  );
  for (const f of estilos) error('estilo', `${donde}: ${f}`);
}

async function revisarTeclado(pagina, ruta) {
  await pagina.goto(ORIGEN + ruta, { waitUntil: 'networkidle' });
  await pagina.keyboard.press('Tab');
  const primero = await pagina.evaluate(() => document.activeElement?.className);
  if (!/saltar/.test(primero ?? '')) error('teclado', `${ruta}: el primer Tab no llega a «Saltar al contenido»`);
  await pagina.keyboard.press('Enter');
  const tras = await pagina.evaluate(() => document.activeElement?.id);
  if (tras !== 'contenido') error('teclado', `${ruta}: «Saltar al contenido» no lleva el foco al contenido`);

  await pagina.goto(ORIGEN + ruta, { waitUntil: 'networkidle' });
  const vistos = new Set();
  for (let i = 0; i < 250; i++) {
    await pagina.keyboard.press('Tab');
    const info = await pagina.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      // Las tarjetas de noticia muestran el foco en la tarjeta (:focus-within)
      const tarjeta = el.closest('.noticia');
      const foco =
        cs.outlineStyle !== 'none' ||
        cs.boxShadow !== 'none' ||
        (tarjeta && getComputedStyle(tarjeta).outlineStyle !== 'none');
      return {
        clave: `${el.tagName}#${el.id}.${el.className}|${el.getAttribute('href') ?? ''}|${el.textContent.trim().slice(0, 30)}`,
        visible: r.width > 0 && r.height > 0,
        foco,
      };
    });
    if (!info) break; // ha recorrido toda la página
    if (vistos.has(info.clave)) break;
    vistos.add(info.clave);
    if (!info.visible) error('teclado', `${ruta}: el foco llega a un elemento invisible (${info.clave})`);
    if (!info.foco) error('teclado', `${ruta}: sin indicador de foco visible en ${info.clave}`);
  }
  if (vistos.size === 0) error('teclado', `${ruta}: no hay ningún elemento enfocable`);
}

async function revisarMenuMovil(navegador) {
  const p = await navegador.newPage({ viewport: { width: 360, height: 800 } });
  await p.goto(ORIGEN + '/', { waitUntil: 'networkidle' });
  await p.focus('.cabecera__abrir');
  await p.keyboard.press('Enter');
  const abierto = await p.getAttribute('.cabecera__abrir', 'aria-expanded');
  const visible = await p.isVisible('#menu-principal a[href$="/contacto"]');
  if (abierto !== 'true' || !visible) error('teclado', 'el menú móvil no se abre con el teclado');
  await p.keyboard.press('Escape');
  if ((await p.getAttribute('.cabecera__abrir', 'aria-expanded')) !== 'false') error('teclado', 'Escape no cierra el menú móvil');
  await p.close();
}

// Rellena con valores válidos los controles visibles de `raiz` que estén vacíos.
async function rellenar(raiz) {
  for (const c of await raiz.locator('[data-destino]').all()) {
    if (!(await c.isVisible())) continue;
    const tipo = await c.evaluate((el) => (el.tagName === 'SELECT' ? 'select' : el.dataset.tipo === 'letra' ? 'letra' : el.type));
    if (tipo === 'radio') {
      const marcado = await c.evaluate((el) => !!el.form.querySelector(`input[name="${el.name}"]:checked`));
      if (!marcado && (await c.getAttribute('value')) === 'si') await c.check();
    } else if (tipo === 'checkbox') await c.check();
    else if (await c.inputValue()) continue;
    else if (tipo === 'select') await c.selectOption({ index: 1 });
    else if (tipo === 'date') await c.fill('2016-04-12');
    else if (tipo === 'email') await c.fill('prueba@correo.es');
    else if (tipo === 'tel') await c.fill('600 000 000');
    else if (tipo === 'letra') await c.fill('b');
    else await c.fill('Prueba');
  }
}

async function enviarYLeer(form, ruta) {
  await form.locator('button[type=submit]').click();
  const respuesta = await form.locator('.formulario__respuesta').textContent();
  if (!/Modo demostración/.test(respuesta ?? '')) {
    const resumen = await form.locator('.formulario__resumen').textContent();
    error('formularios', `${ruta}: un envío válido no muestra el aviso de demostración («${respuesta}» / ${resumen?.trim()})`);
    return {};
  }
  return JSON.parse((await form.locator('.formulario__carga pre').textContent()) ?? '{}');
}

const edadHace = (anios, dias = 0) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - anios);
  d.setDate(d.getDate() + dias);
  // Fecha local (no toISOString, que es UTC y cambia de día cerca de la medianoche)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function axeEn(p, donde) {
  await p.addScriptTag({ path: AXE });
  const r = await p.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
  for (const v of r.violations) error('axe', `${donde}: ${v.id} (${v.impact}) en ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')} — ${v.help}`);
}

async function revisarFormularios(navegador) {
  const p = await navegador.newPage({ viewport: { width: 360, height: 900 } });
  const envios = [];
  p.on('request', (r) => r.method() === 'POST' && envios.push(r.url()));
  const comprobar = (ruta, cond, msj) => cond || error('formularios', `${ruta}: ${msj}`);

  for (const [ruta, id] of [['/ven-a-jugar/pide-informacion', 'familias'], ['/ven-a-jugar/pide-informacion', 'jugadores'], ['/ven-a-jugar/completar-jugadores', 'completar-jugadores'], ['/cuerpo-tecnico/unete', 'entrenadores'], ['/contacto', 'contacto']]) {
    await p.goto(ORIGEN + ruta, { waitUntil: 'networkidle' });
    const form = p.locator(`form.formulario[data-formulario="${id}"]`);
    // Página con selector: ningún formulario visible hasta elegir; luego solo el elegido
    const selector = p.locator('[data-selector]');
    if (await selector.count()) {
      comprobar(ruta, !(await p.locator('form.formulario').first().isVisible()), 'el selector debe ocultar los formularios hasta elegir una opción');
      await selector.locator(`input[type=radio][value="${id}"]`).check();
      comprobar(ruta, (await p.locator('form.formulario:visible').count()) === 1, 'el selector debe mostrar un único formulario');
    }
    if (await form.getAttribute('data-webhook')) {
      error('formularios', `${ruta}: la construcción tiene un webhook configurado; construye sin .env para probar el modo demostración`);
      continue;
    }
    comprobar(ruta, await form.locator('[data-demo]').isVisible(), 'falta el aviso de modo demostración');
    for (const c of await form.locator('input[type=checkbox]').all()) comprobar(ruta, !(await c.isChecked()), 'hay una casilla marcada por defecto');
    comprobar(ruta, await form.locator('.capa').isVisible(), 'falta la primera capa de protección de datos (WEB-02)');

    // Vacío: debe mostrar errores
    await form.locator('button[type=submit]').click();
    comprobar(ruta, await form.locator('.formulario__resumen').isVisible(), 'no valida un envío vacío');

    if (id === 'familias') {
      // Solo con los datos del tutor (nombre y correo; apellidos y teléfono opcionales)
      await form.locator('[name=nombre]').fill('Prueba');
      await form.locator('[name=email]').fill('prueba@correo.es');
      await form.locator('[name=acepta_privacidad]').check();
      let carga = await enviarYLeer(form, ruta);
      comprobar(ruta, carga.accion === 'alta' && carga.formulario === 'familias', 'accion/formulario incorrectos');
      comprobar(ruta, typeof carga.fechaEnvio === 'string' && carga.versionPolitica === '1.0', 'faltan fechaEnvio o versionPolitica (WEB-07)');
      comprobar(ruta, carga.aceptaPrivacidad === true && carga.consentimientoComercial === false, 'consentimientos mal montados (WEB-05)');
      comprobar(ruta, carga.contacto?.email === 'prueba@correo.es' && !('apellido1' in carga.contacto), 'contacto mal montado (apellidos opcionales)');
      comprobar(ruta, Array.isArray(carga.jugadores) && carga.jugadores.length === 0 && !('declaraTutorLegal' in carga), 'sin jugadores no debe enviar jugadores ni declaración');

      // Etiquetas: sin «(opcional)»; los obligatorios llevan asterisco
      comprobar(ruta, !/\(opcional\)/i.test((await form.innerText()) ?? ''), 'una etiqueta lleva «(opcional)»');

      // + Añadir jugador: bloque editable → «Añadir jugador» → ficha de solo lectura con Editar y Borrar
      const Y = new Date().getFullYear();
      const anadir = form.locator('[data-anadir]');
      comprobar(ruta, (await anadir.textContent())?.trim() === '+ Añadir jugador', 'el enlace inicial debe ser «+ Añadir jugador»');
      await anadir.click();
      const j1 = form.locator('[data-jugador]').nth(0);
      comprobar(ruta, await j1.locator('input').first().evaluate((el) => el === document.activeElement), 'el foco no va al jugador añadido');
      comprobar(ruta, await j1.locator('[data-destino=declaraTutorLegal]').isVisible(), 'cada jugador debe llevar la casilla de tutor legal (WEB-12)');
      comprobar(ruta, !(await anadir.isVisible()), 'con un jugador a medias no debe verse el enlace de añadir');
      const anios = await j1.locator('select[data-destino=anioNacimiento] option').allTextContents();
      comprobar(ruta, anios[1] === String(Y) && anios.at(-1) === String(Y - 19), `años del desplegable incorrectos: ${anios[1]}…${anios.at(-1)}`);
      comprobar(ruta, await j1.locator('select[data-destino=anioNacimiento]').evaluate((el) => el.required), 'el año de nacimiento debe ser obligatorio');
      // Primer jugador: la categoría se propone al elegir el año (fallaba con el primero)
      await j1.locator('select[data-destino=anioNacimiento]').selectOption('2016');
      comprobar(ruta, (await j1.locator('select[data-destino=categoria]').inputValue()) === 'Alevín', 'no propone la categoría del primer jugador por el año');
      await j1.locator('select[data-destino=anioNacimiento]').selectOption('2018');
      comprobar(ruta, (await j1.locator('select[data-destino=categoria]').inputValue()) === 'Benjamín', 'no actualiza la categoría propuesta al cambiar el año');
      // Enviar con el jugador a medias: aviso
      await form.locator('button[type=submit]').click();
      comprobar(ruta, /no has terminado de introducir/.test((await form.locator('.formulario__resumen').textContent()) ?? ''), 'no avisa del jugador a medias al enviar');
      // Confirmar sin nombre ni casilla: errores en el propio jugador
      await j1.locator('[data-confirmar]').click();
      comprobar(ruta, (await j1.locator('[aria-invalid=true]').count()) >= 2, '«Añadir jugador» no valida el nombre y la casilla de tutor legal');
      await j1.locator('[data-destino=nombre]').fill('Ana');
      await j1.locator('[data-destino=apellidos]').fill('Prueba');
      await j1.locator('[data-destino=declaraTutorLegal]').check();
      await j1.locator('[data-confirmar]').click();
      const ficha = j1.locator('[data-ficha]');
      comprobar(ruta, (await ficha.isVisible()) && !(await j1.locator('[data-editor]').isVisible()), 'tras «Añadir jugador» debe verse la ficha y no los campos');
      const tFicha = (await ficha.innerText()).replace(/\s+/g, ' ');
      comprobar(ruta, /Ana Prueba/.test(tFicha) && /2018/.test(tFicha) && /Benjamín/.test(tFicha), 'la ficha no muestra los datos: ' + tFicha);
      comprobar(ruta, (await ficha.locator('[data-editar] svg').count()) === 1 && (await ficha.locator('[data-borrar] svg').count()) === 1, 'faltan Editar y Borrar con icono');
      comprobar(ruta, (await anadir.isVisible()) && (await anadir.textContent())?.trim() === '+ Añadir otro jugador', 'tras un jugador debe aparecer «+ Añadir otro jugador»');
      await axeEn(p, `${ruta} con ficha de jugador`);
      // Editar y cancelar conserva los datos; editar y guardar los cambia
      await ficha.locator('[data-editar]').click();
      await j1.locator('[data-destino=nombre]').fill('Otro');
      await j1.locator('[data-cancelar]').click();
      comprobar(ruta, /Ana Prueba/.test(await ficha.innerText()), 'Cancelar no restaura los datos del jugador');
      await ficha.locator('[data-editar]').click();
      comprobar(ruta, (await j1.locator('[data-confirmar]').textContent())?.trim() === 'Guardar cambios', 'al editar el botón debe ser «Guardar cambios»');
      await j1.locator('[data-destino=nombre]').fill('Ana María');
      await j1.locator('[data-confirmar]').click();
      comprobar(ruta, /Ana María Prueba/.test(await ficha.innerText()), 'Guardar cambios no actualiza la ficha');
      // Segundo jugador vacío: se ignora al enviar
      await anadir.click();
      await form.locator('[name=nombre]').fill('Prueba');
      carga = await enviarYLeer(form, ruta);
      comprobar(ruta, carga.jugadores?.length === 1 && carga.declaraTutorLegal === true, 'jugadores o declaración mal montados (un bloque vacío no se envía)');
      comprobar(ruta, carga.jugadores?.[0]?.nombre === 'Ana María' && carga.jugadores[0].anioNacimiento === '2018' && !('fechaNacimiento' in carga.jugadores[0]) && !('declaraTutorLegal' in carga.jugadores[0]), 'datos del jugador mal montados');
      comprobar(ruta, /página de agradecimiento/.test((await form.locator('.formulario__respuesta').textContent()) ?? ''), 'en demostración debe enlazar la página de agradecimiento');
      // Segundo jugador sin año: no se puede añadir (el año es obligatorio)
      const j2 = form.locator('[data-jugador]').nth(1);
      await j2.locator('[data-destino=nombre]').fill('Leo');
      await j2.locator('[data-destino=declaraTutorLegal]').check();
      await j2.locator('[data-confirmar]').click();
      comprobar(ruta, (await j2.locator('select[data-destino=anioNacimiento]').getAttribute('aria-invalid')) === 'true', '«Añadir jugador» acepta un jugador sin año de nacimiento');
      await j2.locator('select[data-destino=anioNacimiento]').selectOption('2015');
      await j2.locator('[data-confirmar]').click();
      carga = await enviarYLeer(form, ruta);
      comprobar(ruta, carga.jugadores?.length === 2 && carga.jugadores[1].anioNacimiento === '2015', 'segundo jugador mal montado');
      // Borrar renumera
      await form.locator('[data-jugador]').nth(0).locator('[data-borrar]').click();
      comprobar(ruta, (await form.locator('[data-jugador]').count()) === 1 && /Jugador 1/i.test(await form.locator('[data-jugador] [data-ficha]').innerText()), 'Borrar no quita o no renumera');
      // Máximo de 6
      for (let i = 0; i < 6; i++) {
        if (!(await anadir.isVisible())) break;
        await anadir.click();
        const n = form.locator('[data-jugador]').last();
        await n.locator('[data-destino=nombre]').fill(`J${i}`);
        await n.locator('select[data-destino=anioNacimiento]').selectOption('2016');
        await n.locator('[data-destino=declaraTutorLegal]').check();
        await n.locator('[data-confirmar]').click();
      }
      comprobar(ruta, (await form.locator('[data-jugador]').count()) === 6, 'no limita a 6 jugadores');
      comprobar(ruta, await form.locator('[data-maximo]').isVisible(), 'no avisa del máximo de jugadores');
    } else if (id === 'jugadores') {
      // Jugador de 14 a 17 años: sus datos, declaración de edad, datos del tutor; sin comunicaciones comerciales
      const Y = new Date().getFullYear();
      comprobar(ruta, !(await form.locator('[name=consentimiento_comercial]').count()), 'el formulario del jugador no puede ofrecer comunicaciones comerciales');
      comprobar(ruta, !(await form.locator('[data-destino=declaraTutorLegal]').count()), 'el menor no puede declarar en nombre del tutor');
      const cats = (await form.locator('select[data-destino="jugadores.0.categoria"] option').allTextContents()).slice(1);
      comprobar(ruta, cats.join() === 'Cadete,Juvenil', 'categorías del jugador: solo Cadete y Juvenil, no ' + cats.join());
      const anio = form.locator('select[data-destino="jugadores.0.anioNacimiento"]');
      const anios = (await anio.locator('option').allTextContents()).slice(1);
      comprobar(ruta, anios[0] === String(Y - 14) && anios.at(-1) === String(Y - 18), `años del jugador: de ${Y - 14} a ${Y - 18}, no ${anios[0]}…${anios.at(-1)}`);
      comprobar(ruta, await anio.evaluate((el) => el.required), 'en la ruta del jugador el año es obligatorio');
      await form.locator('[data-destino="jugadores.0.nombre"]').fill('Hugo');
      await form.locator('[name=nombre]').fill('Marta');
      await form.locator('[name=email]').fill('tutor@correo.es');
      await form.locator('[name=acepta_privacidad]').check();
      await form.locator('button[type=submit]').click();
      comprobar(ruta, /Año de nacimiento/.test((await form.locator('.formulario__resumen').textContent()) ?? ''), 'no exige el año de nacimiento al jugador');
      await anio.selectOption(String(Y - 15));
      comprobar(ruta, (await form.locator('select[data-destino="jugadores.0.categoria"]').inputValue()) !== '', 'no propone la categoría por el año');
      await form.locator('button[type=submit]').click();
      comprobar(ruta, /14 años o más/.test((await form.locator('.formulario__resumen').textContent()) ?? ''), 'no exige la declaración de 14 años o más');
      await form.locator('[name=declara_mayor14]').check();
      const carga = await enviarYLeer(form, ruta);
      comprobar(ruta, carga.formulario === 'jugadores' && carga.accion === 'alta' && carga.declaraMayor14 === true, 'formulario o declaración de edad mal montados');
      comprobar(ruta, carga.consentimientoComercial === false && !('declaraTutorLegal' in carga), 'el jugador no debe enviar consentimiento comercial ni declaración de tutor');
      comprobar(ruta, Array.isArray(carga.jugadores) && carga.jugadores.length === 1 && carga.jugadores[0].nombre === 'Hugo' && carga.jugadores[0].anioNacimiento === String(Y - 15) && carga.jugadores[0].categoria, 'jugador mal montado (lista de un elemento con año y categoría)');
      comprobar(ruta, carga.contacto?.nombre === 'Marta' && carga.contacto?.email === 'tutor@correo.es', 'datos del tutor mal montados');
      await axeEn(p, `${ruta} jugador`);
    } else if (id === 'completar-jugadores') {
      comprobar(ruta, (await form.locator('[data-jugador]').count()) === 1, 'debe empezar con un jugador');
      comprobar(ruta, !(await form.locator('[data-cancelar]').isVisible()), 'no debe poder descartarse el único jugador');
      await form.locator('[name=email]').fill('prueba@correo.es');
      await form.locator('[name=acepta_privacidad]').check();
      await form.locator('button[type=submit]').click();
      comprobar(ruta, /Añade al menos un jugador/.test((await form.locator('.formulario__resumen').textContent()) ?? ''), 'debe exigir al menos un jugador');
      const j = form.locator('[data-jugador]').first();
      await rellenar(j);
      await j.locator('[data-confirmar]').click();
      comprobar(ruta, await j.locator('[data-borrar]').isVisible(), 'el único jugador añadido también debe poder borrarse');
      await j.locator('[data-borrar]').click();
      comprobar(ruta, (await form.locator('[data-jugador]').count()) === 1 && (await form.locator('[data-jugador] [data-editor]').isVisible()), 'al borrar el único jugador debe quedar un bloque vacío para añadir otro');
      await rellenar(form.locator('[data-jugador]').first());
      await form.locator('[data-jugador] [data-confirmar]').click();
      const carga = await enviarYLeer(form, ruta);
      comprobar(ruta, carga.accion === 'actualizarJugadores' && carga.jugadores?.length === 1 && carga.declaraTutorLegal === true, 'carga de actualizarJugadores incorrecta');
      comprobar(ruta, !('enlace' in carga) && (await p.locator('[data-solo-sin-enlace]').isVisible()), 'sin enlace no debe enviar enlace y debe verse «Cómo funciona»');

      // Con el enlace personal del correo: saluda, fija el correo, oculta «Cómo funciona» y envía la firma
      const firma = 'a'.repeat(64);
      const manana = new Date(Date.now() + 864e5);
      const caduca = `${manana.getFullYear()}${String(manana.getMonth() + 1).padStart(2, '0')}${String(manana.getDate()).padStart(2, '0')}`;
      await p.goto(`${ORIGEN}/`);
      await p.goto(`${ORIGEN}${ruta}#id=24&nombre=Elena&email=elena%2Bx%40correo.es&caduca=${caduca}&firma=${firma}`, { waitUntil: 'networkidle' });
      const fe = p.locator('form.formulario');
      comprobar(ruta, /Hola, Elena\./.test((await fe.locator('[data-saludo]').textContent()) ?? ''), 'con enlace no saluda al tutor por su nombre');
      comprobar(ruta, (await fe.locator('[name=email]').inputValue()) === 'elena+x@correo.es' && (await fe.locator('[name=email]').evaluate((el) => el.readOnly)), 'con enlace el correo debe venir relleno y no editable');
      comprobar(ruta, !(await p.locator('[data-solo-sin-enlace]').isVisible()), 'con enlace no debe verse «Cómo funciona»');
      comprobar(ruta, !p.url().includes('#'), 'los datos del enlace deben quitarse de la barra de direcciones');
      await axeEn(p, `${ruta} con enlace`);
      const je = fe.locator('[data-jugador]').first();
      await rellenar(je);
      await je.locator('[data-confirmar]').click();
      await fe.locator('[name=acepta_privacidad]').check();
      const ce = await enviarYLeer(fe, ruta);
      comprobar(ruta, await fe.locator('[name=email]').evaluate((el) => getComputedStyle(el).cursor === 'not-allowed' && getComputedStyle(el).backgroundColor !== 'rgb(255, 255, 255)'), 'el correo fijo debe verse sombreado');
      comprobar(ruta, ce.contacto?.email === 'elena+x@correo.es' && ce.enlace?.id === 24 && ce.enlace?.caduca === caduca && ce.enlace?.firma === firma, 'con enlace no envía id, caducidad y firma: ' + JSON.stringify(ce.enlace));
      // Recargar en la misma pestaña conserva el enlace
      await p.reload({ waitUntil: 'networkidle' });
      comprobar(ruta, (await fe.locator('[name=email]').evaluate((el) => el.readOnly)), 'al recargar se pierde el enlace');
      // Enlace caducado: aviso y modo normal
      await p.goto(`${ORIGEN}${ruta}#id=24&nombre=Elena&email=elena%40correo.es&caduca=20200101&firma=${firma}`, { waitUntil: 'networkidle' });
      comprobar(ruta, (await fe.locator('[data-aviso-enlace]').isVisible()) && !(await fe.locator('[name=email]').evaluate((el) => el.readOnly)) && (await fe.locator('[name=email]').inputValue()) === '', 'un enlace caducado debe avisar y dejar el correo editable');
      comprobar(ruta, await p.locator('[data-solo-sin-enlace]').isVisible(), 'con enlace caducado debe verse «Cómo funciona»');
    } else if (id === 'entrenadores') {
      // WEB-20..24: mayoría de edad y datos del tutor
      comprobar(ruta, !(await form.locator('[data-campo=fecha_nacimiento]').isVisible()), 'pide la fecha de nacimiento antes de saber si es menor (WEB-24)');
      await form.locator('input[type=radio][value=no]').check();
      comprobar(ruta, await form.locator('[data-campo=nombre_tutor]').isVisible(), 'si es menor no pide los datos del tutor (WEB-23)');
      await form.locator('[name=fecha_nacimiento]').fill(edadHace(15));
      await rellenar(form);
      await form.locator('button[type=submit]').click();
      comprobar(ruta, /al menos 16 años/.test((await form.locator('.formulario__resumen').textContent()) ?? ''), 'no bloquea a un menor de 16 (WEB-22)');
      await form.locator('[name=fecha_nacimiento]').fill(edadHace(17));
      let carga = await enviarYLeer(form, ruta);
      comprobar(ruta, carga.entrenador?.mayorEdad === false && carga.entrenador?.autorizacionTutor === true && carga.entrenador?.emailTutor, 'datos del menor mal montados');
      await axeEn(p, `${ruta} menor de edad`);
      await form.locator('input[type=radio][value=si]').check();
      carga = await enviarYLeer(form, ruta);
      comprobar(ruta, carga.entrenador?.mayorEdad === true && !('fechaNacimiento' in carga.entrenador) && !('nombreTutor' in carga.entrenador), 'un mayor de edad no debe enviar fecha ni tutor (WEB-24)');
    } else {
      await rellenar(form);
      const carga = await enviarYLeer(form, ruta);
      comprobar(ruta, carga.formulario === 'contacto' && carga.mensaje && carga.aceptaPrivacidad === true, 'carga de contacto incorrecta');
    }
  }
  if (envios.length) error('formularios', `en modo demostración se han enviado ${envios.length} peticiones POST`);
  await p.close();
}

// ---------------------------------------------------------------------------
try {
  await esperarServidor();
  const navegador = await chromium.launch();
  for (const ancho of ANCHOS) {
    const pagina = await navegador.newPage({ viewport: { width: ancho, height: 900 } });
    for (const ruta of RUTAS) await revisarPagina(pagina, ruta, ancho);
    await pagina.close();
  }
  const teclado = await navegador.newPage({ viewport: { width: 1280, height: 900 } });
  for (const ruta of RUTAS) await revisarTeclado(teclado, ruta);
  await teclado.close();
  await revisarMenuMovil(navegador);
  await revisarFormularios(navegador);
  await navegador.close();
} catch (e) {
  error('script', e.message);
} finally {
  parar();
}

console.log(`Revisadas ${RUTAS.length} páginas a ${ANCHOS.join(' y ')} px, teclado, menú móvil y 5 formularios (selector tutor/jugador, jugadores dinámicos y entrenador menor).\n`);
if (errores.length) {
  console.error(`Errores (${errores.length}):\n  ${errores.join('\n  ')}`);
  process.exit(1);
}
console.log('Todo correcto.');
process.exit(0);
