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
await p.goto('http://localhost:4331/ven-a-jugar/pide-informacion/');
await p.locator('[data-selector] input[value=familias]').check();
const f = p.locator('form.formulario[data-formulario=familias]');
ok(!(await f.locator('[data-demo]').count()), 'no debería haber modo demo');
const rellenarTutor = async () => {
  await f.locator('[name=nombre]').fill('Lucía'); await f.locator('[name=apellido1]').fill('Prueba');
  await f.locator('[name=email]').fill('l@correo.es'); await f.locator('[name=acepta_privacidad]').check();
};
await rellenarTutor();
await f.locator('button[type=submit]').click();
await p.waitForTimeout(300);
let t = await texto();
ok(/Hemos recibido tu solicitud/.test(t) && /Completar datos de jugadores/.test(t), '200 sin jugadores: ' + t);
ok(cuerpos.at(-1).consentimientoComercial === false && cuerpos.at(-1).accion === 'alta', 'cuerpo 200');
ok((await f.locator('[name=nombre]').inputValue()) === '', 'no vacía el formulario tras 200');

// 422 con errores de n8n traducidos
respuesta = { status: 422, body: { ok: false, errores: ['Con datos de jugadores es obligatorio declararTutorLegal = true', 'jugadores[0].categoria no válida (Prebenjamin, Benjamin)', 'contacto.email no tiene un formato válido'] } };
await rellenarTutor();
await f.getByRole('button', { name: '+ Añadir jugador' }).click();
const j = f.locator('[data-jugador]').first();
await j.locator('[data-destino=nombre]').fill('Ana'); await j.locator('[data-destino=apellidos]').fill('Prueba Dos');
await j.locator('input[type=date]').fill('2018-09-03'); await j.locator('input[type=date]').dispatchEvent('change');
await j.locator('[data-destino=declaraTutorLegal]').check();
await f.locator('button[type=submit]').click();
await p.waitForTimeout(300);
t = await texto();
ok(/Revisa lo siguiente/.test(t) && /Jugador 1 · Categoría no válida/.test(t) && /Correo electrónico no tiene/.test(t) && /marcar la declaración/.test(t), '422 traducido: ' + t);
ok((await f.locator('[name=nombre]').inputValue()) === 'Lucía', 'con error no debe vaciar el formulario');
ok(cuerpos.at(-1).jugadores[0].categoria === 'Benjamín', 'categoría propuesta enviada');

// Formulario del propio jugador (14 a 17 años): 200 y 422 con la ruta jugadores[0] traducida
respuesta = { status: 200, body: { ok: true, operacion: 'alta', tipo: 'TutorInteresado', jugadores: 1 } };
await p.locator('[data-selector] input[value=jugadores]').check();
const g0 = p.locator('form.formulario[data-formulario=jugadores]');
ok(await g0.isVisible() && !(await f.isVisible()), 'el selector no cambia de formulario');
const edad15 = (() => { const d = new Date(); d.setFullYear(d.getFullYear() - 15); return d.toISOString().slice(0, 10); })();
const rellenarJugador = async () => {
  await g0.locator('[data-destino="jugadores.0.nombre"]').fill('Hugo');
  await g0.locator('[data-destino="jugadores.0.fechaNacimiento"]').fill(edad15);
  await g0.locator('[name=declara_mayor14]').check();
  await g0.locator('[name=nombre]').fill('Marta'); await g0.locator('[name=email]').fill('m@correo.es');
  await g0.locator('[name=acepta_privacidad]').check();
};
await rellenarJugador();
await g0.locator('button[type=submit]').click(); await p.waitForTimeout(300);
t = (await g0.locator('.formulario__respuesta').innerText()).replace(/\s+/g, ' ');
ok(/hemos informado a tu padre, madre o tutor/.test(t), 'jugador 200: ' + t);
ok(cuerpos.at(-1).formulario === 'jugadores' && cuerpos.at(-1).declaraMayor14 === true && cuerpos.at(-1).jugadores[0].nombre === 'Hugo' && cuerpos.at(-1).consentimientoComercial === false, 'cuerpo jugador');
respuesta = { status: 422, body: { ok: false, errores: ['jugadores[0].fechaNacimiento indica mayoría de edad: el formulario de jugadores es para jugadores de 14 a 17 años'] } };
await rellenarJugador();
await g0.locator('button[type=submit]').click(); await p.waitForTimeout(300);
t = (await g0.locator('.formulario__respuesta').innerText()).replace(/\s+/g, ' ');
ok(/Fecha de nacimiento indica mayoría de edad/.test(t), 'jugador 422 traducido: ' + t);
await p.locator('[data-selector] input[value=familias]').check();

// 500 y caída de red
respuesta = { status: 500, body: { ok: false, errores: ['No se ha podido registrar la solicitud.'] } };
await f.locator('button[type=submit]').click(); await p.waitForTimeout(300);
ok(/No hemos podido enviar el formulario/.test(await texto()), '500');
respuesta = 'caida';
await f.locator('button[type=submit]').click(); await p.waitForTimeout(300);
ok(/No hemos podido enviar el formulario/.test(await texto()), 'caída de red');

// 404 en completar jugadores
respuesta = { status: 404, body: { ok: false, errores: ['No existe ninguna solicitud de familia con ese email. Debe darse de alta primero.'] } };
await p.goto('http://localhost:4331/ven-a-jugar/completar-jugadores/');
const g = p.locator('form.formulario');
await g.locator('[name=email]').fill('x@correo.es');
const k = g.locator('[data-jugador]').first();
await k.locator('[data-destino=nombre]').fill('Ana'); await k.locator('[data-destino=apellidos]').fill('Prueba');
await k.locator('input[type=date]').fill('2018-09-03'); await k.locator('input[type=date]').dispatchEvent('change');
await k.locator('[data-destino=declaraTutorLegal]').check(); await g.locator('[name=acepta_privacidad]').check();
await g.locator('button[type=submit]').click(); await p.waitForTimeout(300);
t = (await g.locator('.formulario__respuesta').innerText()).replace(/\s+/g, ' ');
ok(/No encontramos ninguna solicitud/.test(t) && (await g.locator('.formulario__respuesta a').getAttribute('href')).endsWith('/ven-a-jugar/pide-informacion'), '404: ' + t);
ok(cuerpos.at(-1).accion === 'actualizarJugadores' && !('formulario' in cuerpos.at(-1)), 'cuerpo actualizarJugadores');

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
