#!/usr/bin/env node
// Prueba de los formularios conectados a un webhook SIMULADO (no llama a n8n):
// construye la web en una carpeta temporal con PUBLIC_WEBHOOK_* apuntando a
// http://localhost:9999 e intercepta esas peticiones con Playwright para comprobar
// el JSON enviado y cómo se muestran las respuestas 200, 422, 404, 500 y una caída de red.
// Uso: npm run integracion   (necesita Playwright con Chromium, como «npm run accesibilidad»)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const RAIZ = mkdtempSync(join(tmpdir(), 'vn-integracion-'));
const SIMULADO = 'http://localhost:9999/webhook';
const construccion = spawnSync('npx', ['astro', 'build', '--outDir', RAIZ], {
  cwd: new URL('..', import.meta.url).pathname,
  stdio: 'ignore',
  env: {
    ...process.env,
    PUBLIC_WEBHOOK_FAMILIAS: `${SIMULADO}/vn-potenciales-alta-google`,
    PUBLIC_WEBHOOK_ENTRENADORES: `${SIMULADO}/vn-potenciales-alta-google`,
    PUBLIC_WEBHOOK_CONTACTO: `${SIMULADO}/vn-contacto-web-google`,
  },
});
if (construccion.status !== 0) {
  console.error('La construcción con webhook simulado ha fallado.');
  process.exit(1);
}
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const srv = createServer((q, r) => {
  let p = join(RAIZ, decodeURIComponent(q.url.split('?')[0]));
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': tipos[extname(p)] ?? 'application/octet-stream' }); r.end(readFileSync(p));
}).listen(4331);
const b = await chromium.launch();
const p = await b.newPage();
let respuesta = { status: 200, body: { ok: true, operacion: 'alta', tipo: 'TutorContacto', jugadores: 0 } };
const cuerpos = [];
await p.route('http://localhost:9999/**', async (route) => {
  cuerpos.push(JSON.parse(route.request().postData()));
  if (respuesta === 'caida') return route.abort();
  await route.fulfill({ status: respuesta.status, contentType: 'application/json', body: JSON.stringify(respuesta.body) });
});
const fallos = [];
const ok = (c, m) => c || fallos.push(m);
const texto = async () => (await p.locator('form.formulario:visible .formulario__respuesta').innerText()).replace(/\s+/g, ' ');
const Y = new Date().getFullYear();
const abrir = async (opcion) => {
  await p.goto('http://localhost:4331/ven-a-jugar/pide-informacion/');
  await p.locator(`[data-selector] input[value=${opcion}]`).check();
};
await abrir('familias');
const f = p.locator('form.formulario[data-formulario=familias]');
ok(!(await f.locator('[data-demo]').count()), 'no debería haber modo demo');
const rellenarTutor = async () => {
  await f.locator('[name=nombre]').fill('Lucía'); await f.locator('[name=apellido1]').fill('Prueba');
  await f.locator('[name=email]').fill('l@correo.es'); await f.locator('[name=acepta_privacidad]').check();
};
await rellenarTutor();
await f.locator('button[type=submit]').click();
await p.waitForURL(/\/ven-a-jugar\/gracias\/?$/, { timeout: 5000 }).catch(() => {});
ok(/\/ven-a-jugar\/gracias\/?$/.test(p.url()), '200 tutor: debe abrir la página de agradecimiento, está en ' + p.url());
ok(/Gracias por confiar en Vega Norte/i.test(await p.locator('h1').innerText()), 'titular de la página de agradecimiento');
ok(!/\d+\s*(días|horas)/.test(await p.locator('main').innerText()), 'la página de agradecimiento no debe dar plazos');
ok(cuerpos.at(-1).consentimientoComercial === false && cuerpos.at(-1).accion === 'alta' && cuerpos.at(-1).jugadores.length === 0, 'cuerpo 200');

// 422 con errores de n8n traducidos (jugador añadido con «Añadir jugador»)
respuesta = { status: 422, body: { ok: false, errores: ['Con datos de jugadores es obligatorio declararTutorLegal = true', 'jugadores[0].categoria no válida (Prebenjamin, Benjamin)', 'contacto.email no tiene un formato válido'] } };
await abrir('familias');
await rellenarTutor();
await f.getByRole('button', { name: '+ Añadir jugador' }).click();
const j = f.locator('[data-jugador]').first();
await j.locator('[data-destino=nombre]').fill('Ana'); await j.locator('[data-destino=apellidos]').fill('Prueba Dos');
await j.locator('[data-destino=anioNacimiento]').selectOption('2018');
await j.locator('[data-destino=declaraTutorLegal]').check();
await j.locator('[data-confirmar]').click();
await f.locator('button[type=submit]').click();
await p.waitForTimeout(300);
let t = await texto();
ok(/Revisa lo siguiente/.test(t) && /Jugador 1 · Categoría no válida/.test(t) && /Correo electrónico no tiene/.test(t) && /marcar la declaración/.test(t), '422 traducido: ' + t);
ok((await f.locator('[name=nombre]').inputValue()) === 'Lucía', 'con error no debe vaciar el formulario');
ok(cuerpos.at(-1).jugadores[0].categoria === 'Benjamín' && cuerpos.at(-1).jugadores[0].anioNacimiento === '2018', 'año y categoría propuesta enviados');

// 500 y caída de red
respuesta = { status: 500, body: { ok: false, errores: ['No se ha podido registrar la solicitud.'] } };
await f.locator('button[type=submit]').click(); await p.waitForTimeout(300);
ok(/No hemos podido enviar el formulario/.test(await texto()), '500');
respuesta = 'caida';
await f.locator('button[type=submit]').click(); await p.waitForTimeout(300);
ok(/No hemos podido enviar el formulario/.test(await texto()), 'caída de red');

// Formulario del propio jugador (14 a 17 años): 422 con la ruta jugadores[0] traducida y 200 con página de agradecimiento
respuesta = { status: 422, body: { ok: false, errores: ['jugadores[0].anioNacimiento indica mayoría de edad: el formulario de jugadores es para jugadores de 14 a 17 años'] } };
await abrir('jugadores');
const g0 = p.locator('form.formulario[data-formulario=jugadores]');
ok(await g0.isVisible() && !(await f.isVisible()), 'el selector no cambia de formulario');
await g0.locator('[data-destino="jugadores.0.nombre"]').fill('Hugo');
await g0.locator('[data-destino="jugadores.0.anioNacimiento"]').selectOption(String(Y - 15));
await g0.locator('[name=declara_mayor14]').check();
await g0.locator('[name=nombre]').fill('Marta'); await g0.locator('[name=email]').fill('m@correo.es');
await g0.locator('[name=acepta_privacidad]').check();
await g0.locator('button[type=submit]').click(); await p.waitForTimeout(300);
t = (await g0.locator('.formulario__respuesta').innerText()).replace(/\s+/g, ' ');
ok(/Año de nacimiento indica mayoría de edad/.test(t), 'jugador 422 traducido: ' + t);
respuesta = { status: 200, body: { ok: true, operacion: 'alta', tipo: 'TutorInteresado', jugadores: 1 } };
await g0.locator('button[type=submit]').click();
await p.waitForURL(/\/ven-a-jugar\/gracias-jugador\/?$/, { timeout: 5000 }).catch(() => {});
ok(/\/ven-a-jugar\/gracias-jugador\/?$/.test(p.url()), '200 jugador: debe abrir su página de agradecimiento, está en ' + p.url());
const cj = cuerpos.at(-1);
ok(cj.formulario === 'jugadores' && cj.declaraMayor14 === true && cj.jugadores[0].nombre === 'Hugo' && cj.jugadores[0].anioNacimiento === String(Y - 15) && cj.consentimientoComercial === false, 'cuerpo jugador ' + JSON.stringify(cj));

// 404 en completar jugadores
respuesta = { status: 404, body: { ok: false, errores: ['No existe ninguna solicitud de familia con ese email. Debe darse de alta primero.'] } };
await p.goto('http://localhost:4331/ven-a-jugar/completar-jugadores/');
const g = p.locator('form.formulario');
await g.locator('[name=email]').fill('x@correo.es');
const k = g.locator('[data-jugador]').first();
await k.locator('[data-destino=nombre]').fill('Ana'); await k.locator('[data-destino=apellidos]').fill('Prueba');
await k.locator('[data-destino=anioNacimiento]').selectOption('2018');
await k.locator('[data-destino=declaraTutorLegal]').check(); await k.locator('[data-confirmar]').click();
await g.locator('[name=acepta_privacidad]').check();
await g.locator('button[type=submit]').click(); await p.waitForTimeout(300);
t = (await g.locator('.formulario__respuesta').innerText()).replace(/\s+/g, ' ');
ok(/No encontramos ninguna solicitud/.test(t) && (await g.locator('.formulario__respuesta a').getAttribute('href')).endsWith('/ven-a-jugar/pide-informacion'), '404: ' + t);
ok(cuerpos.at(-1).accion === 'actualizarJugadores' && !('formulario' in cuerpos.at(-1)), 'cuerpo actualizarJugadores');

// Enlace personal rechazado por n8n (422): vuelve al modo normal con el correo editable
respuesta = { status: 422, body: { ok: false, errores: ['El enlace para completar los datos no es válido. Escribe tu correo en la página «Completar datos de jugadores»'] } };
await p.goto('http://localhost:4331/');
await p.goto(`http://localhost:4331/ven-a-jugar/completar-jugadores/#id=24&nombre=Elena&email=e%40correo.es&caduca=29991231&firma=${'b'.repeat(64)}`);
const ge = p.locator('form.formulario');
ok((await ge.locator('[name=email]').evaluate((el) => el.readOnly)), 'enlace: correo fijo');
const ke = ge.locator('[data-jugador]').first();
await ke.locator('[data-destino=nombre]').fill('Ana'); await ke.locator('[data-destino=anioNacimiento]').selectOption('2018');
await ke.locator('[data-destino=declaraTutorLegal]').check(); await ke.locator('[data-confirmar]').click();
await ge.locator('[name=acepta_privacidad]').check();
await ge.locator('button[type=submit]').click(); await p.waitForTimeout(300);
ok(cuerpos.at(-1).enlace?.id === 24 && cuerpos.at(-1).contacto.email === 'e@correo.es', 'cuerpo con enlace');
ok(!(await ge.locator('[name=email]').evaluate((el) => el.readOnly)) && await ge.locator('[data-aviso-enlace]').isVisible() && await p.locator('[data-solo-sin-enlace]').isVisible(), 'enlace rechazado: vuelve al modo normal');

// Completar jugadores 200 con enlace: página de agradecimiento
respuesta = { status: 200, body: { ok: true, operacion: 'actualizacion', tipo: 'TutorInteresado', jugadores: 1 } };
await p.goto('http://localhost:4331/');
await p.goto(`http://localhost:4331/ven-a-jugar/completar-jugadores/#id=24&nombre=Elena&email=e%40correo.es&caduca=29991231&firma=${'c'.repeat(64)}`);
const g2 = p.locator('form.formulario');
const k2 = g2.locator('[data-jugador]').first();
await k2.locator('[data-destino=nombre]').fill('Ana'); await k2.locator('[data-destino=anioNacimiento]').selectOption('2018');
await k2.locator('[data-destino=declaraTutorLegal]').check(); await k2.locator('[data-confirmar]').click();
await g2.locator('[name=acepta_privacidad]').check();
await g2.locator('button[type=submit]').click();
await p.waitForURL(/\/ven-a-jugar\/gracias-completar\/?$/, { timeout: 5000 }).catch(() => {});
ok(/\/ven-a-jugar\/gracias-completar\/?$/.test(p.url()), '200 completar: debe abrir su página de agradecimiento, está en ' + p.url());
ok(cuerpos.at(-1).accion === 'actualizarJugadores' && cuerpos.at(-1).enlace?.id === 24, 'cuerpo completar con enlace');

// Contacto 200
respuesta = { status: 200, body: { ok: true } };
await p.goto('http://localhost:4331/contacto/');
const h = p.locator('form.formulario');
await h.locator('[name=nombre]').fill('Pepe'); await h.locator('[name=email]').fill('p@correo.es');
await h.locator('[name=mensaje]').fill('Hola'); await h.locator('[name=acepta_privacidad]').check();
await h.locator('button[type=submit]').click(); await p.waitForTimeout(300);
ok(/Hemos recibido tu mensaje/.test(await h.locator('.formulario__respuesta').innerText()), 'contacto 200');
ok(cuerpos.at(-1).formulario === 'contacto' && cuerpos.at(-1).mensaje === 'Hola', 'cuerpo contacto');

await b.close();
srv.close();
if (fallos.length) {
  console.error('Errores:\n  ' + fallos.join('\n  '));
  process.exit(1);
}
console.log(`Todo correcto (${cuerpos.length} envíos simulados).`);
