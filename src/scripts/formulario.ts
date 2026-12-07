// Lógica en el navegador del formulario genérico (src/components/Formulario.astro).
// Valida, gestiona el bloque dinámico de jugadores y los campos condicionales,
// monta el JSON con el contrato de n8n y lo envía; en modo demostración, solo lo muestra.

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RE_LETRA = /^[A-Za-zÑñ]{1,3}$/;
const TIEMPO_MAXIMO_MS = 15000;

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Json = Record<string, unknown>;

interface Config {
  fijos: Record<string, string | boolean>;
  versionPolitica: string;
  edadMinima: number;
  edadMinimaJugador: number;
  maxJugadores: number;
  minJugadores: number;
  categorias: { nombre: string; desde: number; hasta: number }[];
  ok: string;
  okSinJugadores?: string;
  okSinJugadoresEnlace?: { texto: string; href: string };
  error: string;
  rechazo: string;
  r404?: string;
  r404Enlace?: { texto: string; href: string };
  botonPrimero?: string;
  botonOtro?: string;
}

// ------------------------------------------------------------------ fechas
const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Edad cumplida hoy para una fecha «aaaa-mm-dd»; null si no es válida. */
function edad(iso: string): number | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const [a, mes, dia] = [+m[1], +m[2], +m[3]];
  const f = new Date(a, mes - 1, dia);
  if (f.getFullYear() !== a || f.getMonth() !== mes - 1 || f.getDate() !== dia) return null;
  const h = new Date();
  return h.getFullYear() - a - (h.getMonth() < mes - 1 || (h.getMonth() === mes - 1 && h.getDate() < dia) ? 1 : 0);
}

// ------------------------------------------------------------- utilidades
const esRadio = (c: Control): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === 'radio';
const esCasilla = (c: Control): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === 'checkbox';

/** Un control está activo si ningún contenedor suyo está oculto (campos condicionales). */
const activo = (c: Control) => !c.closest('[hidden]');

/** Nombre visible del campo, con «Jugador N ·» delante si está dentro de un jugador. */
function etiquetaDe(c: Control): string {
  const jugador = c.closest<HTMLElement>('[data-jugador]');
  const base = c.dataset.etiqueta ?? c.name;
  return jugador ? `Jugador ${jugador.querySelector('[data-numero]')?.textContent} · ${base}` : base;
}

/** Valor de un grupo de botones de opción («si», «no» o ''). */
function valorRadio(form: HTMLElement, nombre: string): string {
  return form.querySelector<HTMLInputElement>(`input[type="radio"][name="${nombre}"]:checked`)?.value ?? '';
}

/** Devuelve el mensaje de error de un control o null si es válido. */
function validar(c: Control, cfg: Config): string | null {
  if (esRadio(c)) return c.required && !valorRadio(c.form!, c.name) ? 'Elige una opción.' : null;
  if (esCasilla(c)) return c.required && !c.checked ? 'Para enviar el formulario tienes que marcar esta casilla.' : null;

  const valor = c.value.trim();
  if (!valor) return c.required ? 'Este campo es obligatorio.' : null;

  switch (c.dataset.tipo) {
    case 'email':
      return RE_EMAIL.test(valor) ? null : 'Escribe un correo válido, por ejemplo nombre@correo.es.';
    case 'tel': {
      const limpio = valor.replace(/[\s.()-]/g, '');
      return /^\+?\d{9,15}$/.test(limpio) ? null : 'Escribe un teléfono válido, de 9 a 15 cifras.';
    }
    case 'letra':
      return RE_LETRA.test(valor) ? null : 'Escribe solo la letra del equipo, por ejemplo B.';
    case 'fecha': {
      const e = edad(valor);
      if (e === null) return 'Escribe una fecha válida.';
      if (valor > hoyISO()) return 'La fecha no puede ser posterior a hoy.';
      const max = Number(c.dataset.edadMaxima);
      if (max && e > max) return `Revisa la fecha: los jugadores pueden tener como máximo ${max} años.`;
      if (c.dataset.regla === 'colaborador_menor') {
        if (e < cfg.edadMinima)
          return `Para colaborar con el club debes tener al menos ${cfg.edadMinima} años. Si te interesa, pide a tu padre, madre o tutor que contacte con nosotros.`;
        if (e >= 18) return 'Con esta fecha ya tienes 18 años: responde «Sí» a la pregunta anterior.';
      }
      if (c.dataset.regla === 'jugador_menor') {
        if (e < cfg.edadMinimaJugador)
          return `Para pedir información tú mismo debes tener al menos ${cfg.edadMinimaJugador} años. Pide a tu padre, madre o tutor que rellene el formulario eligiendo «Eres tutor de un jugador».`;
        if (e >= 18)
          return 'Con esta fecha ya tienes 18 años: no necesitamos los datos de un tutor. Escríbenos desde la página de contacto y te respondemos.';
      }
      return null;
    }
  }
  return null;
}

function marcar(c: Control, error: string | null) {
  const grupo = esRadio(c) ? [...c.form!.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${c.name}"]`)] : [c];
  for (const x of grupo) {
    if (error) x.setAttribute('aria-invalid', 'true');
    else x.removeAttribute('aria-invalid');
  }
  const caja = c.dataset.error ? document.getElementById(c.dataset.error) : null;
  if (caja) {
    caja.textContent = error ?? '';
    caja.hidden = !error;
  }
}

/** Escribe `valor` en `obj` siguiendo una ruta con puntos («contacto.email»); un número crea una lista («jugadores.0.nombre»). */
function poner(obj: Json, ruta: string, valor: unknown) {
  const partes = ruta.split('.');
  let o = obj;
  partes.slice(0, -1).forEach((p, i) => {
    o = (o[p] ??= /^\d+$/.test(partes[i + 1]) ? [] : {}) as Json;
  });
  o[partes.at(-1)!] = valor;
}

/** Ruta tal como la escribe n8n en sus errores: «jugadores.0.nombre» → «jugadores[0].nombre». */
const rutaN8n = (destino: string) => destino.replace(/\.(\d+)(?=\.|$)/g, '[$1]');

/** Valor de un control para el JSON; undefined si no se envía (vacío). */
function valorDe(c: Control): unknown {
  if (esRadio(c)) {
    const v = valorRadio(c.form!, c.name);
    return v ? v === 'si' : undefined;
  }
  if (esCasilla(c)) return c.checked;
  const v = c.value.trim();
  if (!v) return undefined;
  return c.dataset.tipo === 'letra' ? v.toUpperCase() : v;
}

// ------------------------------------------------------- respuesta en pantalla
function mostrarRespuesta(
  form: HTMLFormElement,
  estado: 'ok' | 'error' | 'demo',
  texto: string,
  extra?: { lista?: string[]; nota?: string; enlace?: { texto: string; href: string } },
) {
  const caja = form.querySelector<HTMLElement>('.formulario__respuesta');
  if (!caja) return;
  caja.dataset.estado = estado;
  const p = document.createElement('p');
  p.textContent = texto;
  const hijos: Node[] = [p];
  if (extra?.lista?.length) {
    const ul = document.createElement('ul');
    for (const t of extra.lista) {
      const li = document.createElement('li');
      li.textContent = t;
      ul.append(li);
    }
    hijos.push(ul);
  }
  if (extra?.nota || extra?.enlace) {
    const n = document.createElement('p');
    if (extra.nota) n.append(extra.nota + ' ');
    if (extra.enlace) {
      const a = document.createElement('a');
      a.href = extra.enlace.href;
      a.textContent = extra.enlace.texto;
      n.append(a);
    }
    hijos.push(n);
  }
  caja.replaceChildren(...hijos);
  caja.focus();
}

/**
 * Traduce los mensajes de n8n («jugadores[0].categoria no válida…») a lenguaje
 * de la web («Jugador 1 · Categoría no válida…»), usando las etiquetas del formulario.
 */
function traducirErrores(form: HTMLFormElement, errores: string[]): string[] {
  const rutas = new Map<string, string>();
  for (const c of form.querySelectorAll<Control>('[data-destino]')) if (c.dataset.ruta) rutas.set(c.dataset.ruta, etiquetaDe(c));
  const claves = [...rutas.keys()].sort((a, b) => b.length - a.length);
  return errores.map((e) => {
    let t = String(e)
      .replace(/\s*\((?:aceptaPrivacidad|declaraTutorLegal|consentimientoComercial)\s*=\s*\w+\)/g, '')
      .replace(/declararTutorLegal = true/g, 'marcar la declaración de padre, madre o tutor');
    for (const k of claves) t = t.split(k).join(rutas.get(k)!);
    return t;
  });
}

// --------------------------------------------------------------------- envío
interface Resultado {
  ok: boolean;
  estado: number;
  cuerpo: Json | null;
}

async function enviar(webhook: string, carga: Json): Promise<Resultado> {
  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), TIEMPO_MAXIMO_MS);
  try {
    const r = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(carga),
      signal: control.signal,
      credentials: 'omit',
    });
    let cuerpo: Json | null = null;
    try {
      cuerpo = await r.json();
    } catch {
      cuerpo = null;
    }
    return { ok: r.ok && cuerpo?.ok !== false, estado: r.status, cuerpo };
  } catch {
    return { ok: false, estado: 0, cuerpo: null };
  } finally {
    clearTimeout(temporizador);
  }
}

// ------------------------------------------------------------------ iniciar
function iniciar(form: HTMLFormElement) {
  if (form.dataset.iniciado) return;
  form.dataset.iniciado = 'si';

  const cfg: Config = JSON.parse(form.dataset.config ?? '{}');
  const boton = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const resumen = form.querySelector<HTMLElement>('.formulario__resumen')!;
  const trampa = form.querySelector<HTMLInputElement>('input[name="honeypot"]');
  const cajaCarga = form.querySelector<HTMLDetailsElement>('.formulario__carga');
  const webhook = form.dataset.webhook;
  const textoBoton = boton.textContent ?? 'Enviar';
  const hoy = hoyISO();

  // Revalida un campo con error mientras se corrige (no al salir: así el
  // formulario no se mueve justo cuando se hace clic en otro campo).
  const preparar = (raiz: ParentNode) => {
    for (const c of raiz.querySelectorAll<Control>('[data-destino]')) {
      if (c instanceof HTMLInputElement && c.type === 'date') c.max = hoy;
      const revalidar = () => {
        if (c.getAttribute('aria-invalid') === 'true') marcar(c, validar(c, cfg));
      };
      c.addEventListener('input', revalidar);
      c.addEventListener('change', revalidar);
    }
  };
  preparar(form);

  // ---------------------------------------------- campos condicionales
  const condicionales = [...form.querySelectorAll<HTMLElement>('[data-mostrar-si-campo]')];
  const actualizarCondicionales = () => {
    for (const w of condicionales) {
      const nombre = `${form.id}-${w.dataset.mostrarSiCampo}`;
      const visible = valorRadio(form, nombre) === w.dataset.mostrarSiValor;
      if (w.hidden === !visible) continue;
      w.hidden = !visible;
      if (!visible)
        for (const c of w.querySelectorAll<Control>('[data-destino]')) {
          // Minimización: lo que se oculta se borra y no se envía.
          if (esCasilla(c)) c.checked = false;
          else c.value = '';
          marcar(c, null);
        }
    }
  };
  form.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((r) => r.addEventListener('change', actualizarCondicionales));
  actualizarCondicionales();

  // ------------------------------------------------- bloque de jugadores
  const bloque = form.querySelector<HTMLElement>('[data-jugadores]');
  const lista = bloque?.querySelector<HTMLElement>('[data-lista]');
  const plantilla = bloque?.querySelector<HTMLTemplateElement>('template[data-plantilla]');
  const anadir = bloque?.querySelector<HTMLButtonElement>('[data-anadir]');
  const avisoMax = bloque?.querySelector<HTMLElement>('[data-maximo]');
  const avisoJug = bloque?.querySelector<HTMLElement>('[data-aviso-jugadores]');
  const soloConJugadores = [...form.querySelectorAll<HTMLElement>('[data-solo-con-jugadores]')];
  let contador = 0;

  const jugadores = () => [...(lista?.querySelectorAll<HTMLElement>('[data-jugador]') ?? [])];

  const renumerar = () => {
    const js = jugadores();
    js.forEach((j, i) => j.querySelectorAll('[data-numero]').forEach((n) => (n.textContent = String(i + 1))));
    js.forEach((j) => (j.querySelector<HTMLElement>('[data-quitar]')!.parentElement!.hidden = js.length <= cfg.minJugadores));
    if (anadir) {
      anadir.hidden = js.length >= cfg.maxJugadores;
      anadir.textContent = (js.length ? cfg.botonOtro : cfg.botonPrimero) ?? anadir.textContent;
    }
    if (avisoMax) avisoMax.hidden = js.length < cfg.maxJugadores;
    // La declaración de tutor legal solo aparece (y solo se exige) si hay jugadores (WEB-12).
    for (const w of soloConJugadores) {
      w.hidden = js.length === 0;
      if (!js.length) {
        const c = w.querySelector<HTMLInputElement>('input')!;
        c.checked = false;
        marcar(c, null);
      }
    }
  };

  // Propone la categoría según el año de nacimiento (en cada jugador o en el formulario del propio jugador).
  const proponerCategoria = (j: HTMLElement) => {
    const fecha = j.querySelector<HTMLInputElement>('input[data-destino$="fechaNacimiento"]');
    const cat = j.querySelector<HTMLSelectElement>('select[data-destino$="categoria"]');
    if (!fecha || !cat) return;
    cat.addEventListener('change', () => (cat.dataset.auto = 'no'));
    fecha.addEventListener('change', () => {
      if (cat.value && cat.dataset.auto !== 'si') return;
      const anio = Number(fecha.value.slice(0, 4));
      const c = cfg.categorias.find((x) => anio >= x.desde && anio <= x.hasta);
      cat.value = c?.nombre ?? '';
      cat.dataset.auto = 'si';
      if (cat.getAttribute('aria-invalid') === 'true') marcar(cat, validar(cat, cfg));
    });
  };

  const nuevoJugador = (enfocar: boolean) => {
    if (!lista || !plantilla || jugadores().length >= cfg.maxJugadores) return;
    contador += 1;
    const html = plantilla.innerHTML.replaceAll('__N__', String(contador));
    const t = document.createElement('template');
    t.innerHTML = html;
    const j = t.content.firstElementChild as HTMLElement;
    lista.append(j);
    preparar(j);
    proponerCategoria(j);
    j.querySelector<HTMLButtonElement>('[data-quitar]')!.addEventListener('click', () => {
      j.remove();
      renumerar();
      if (avisoJug) avisoJug.textContent = 'Jugador quitado.';
      (anadir && !anadir.hidden ? anadir : lista.querySelector<HTMLElement>('input'))?.focus();
    });
    renumerar();
    if (enfocar) {
      j.querySelector<HTMLElement>('input, select')?.focus();
      if (avisoJug) avisoJug.textContent = `Jugador ${jugadores().length} añadido.`;
    }
  };

  const reiniciarJugadores = () => {
    if (!lista) return;
    lista.replaceChildren();
    for (let i = 0; i < cfg.minJugadores; i++) nuevoJugador(false);
    renumerar();
  };

  if (anadir) {
    anadir.disabled = false;
    anadir.addEventListener('click', () => nuevoJugador(true));
    reiniciarJugadores();
  } else {
    proponerCategoria(form);
  }

  boton.disabled = false;

  // --------------------------------------------------------------- enviar
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();

    // Controles activos (los ocultos no se validan ni se envían); un grupo de opciones cuenta una vez.
    const vistos = new Set<string>();
    const controles = [...form.querySelectorAll<Control>('[data-destino]')].filter((c) => {
      if (!activo(c)) return false;
      if (esRadio(c)) {
        if (vistos.has(c.name)) return false;
        vistos.add(c.name);
      }
      return true;
    });

    const errores = controles.map((c) => ({ c, error: validar(c, cfg) })).filter((x) => x.error);
    for (const c of controles) marcar(c, errores.find((x) => x.c === c)?.error ?? null);

    const ul = resumen.querySelector('ul')!;
    ul.replaceChildren(
      ...errores.map(({ c, error }) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = `#${c.id}`;
        a.textContent = `${etiquetaDe(c)}: ${error}`;
        a.addEventListener('click', (e) => {
          e.preventDefault();
          c.focus();
        });
        li.append(a);
        return li;
      }),
    );
    resumen.hidden = errores.length === 0;
    if (errores.length) {
      resumen.focus();
      return;
    }

    // Campo trampa relleno: es un robot. Se simula el éxito y no se envía nada.
    if (trampa?.value) {
      mostrarRespuesta(form, 'ok', cfg.ok);
      form.reset();
      reiniciarJugadores();
      return;
    }

    // ----------------------------- JSON con el contrato de n8n
    const carga: Json = { ...cfg.fijos, fechaEnvio: new Date().toISOString(), versionPolitica: cfg.versionPolitica };
    const listaJug: Json[] = [];
    const declaraciones: boolean[] = [];
    for (const c of controles) {
      const v = valorDe(c);
      const j = c.closest<HTMLElement>('[data-jugador]');
      if (j && c.dataset.destino === 'declaraTutorLegal') {
        // Casilla de tutor legal de cada jugador: n8n recibe una sola declaración, true si todas lo están.
        c.dataset.ruta = 'declaraTutorLegal';
        declaraciones.push(v === true);
      } else if (j) {
        const i = jugadores().indexOf(j);
        c.dataset.ruta = `jugadores[${i}].${c.dataset.destino}`;
        if (v !== undefined) poner((listaJug[i] ??= {}), c.dataset.destino!, v);
      } else {
        c.dataset.ruta = rutaN8n(c.dataset.destino!);
        if (v !== undefined) poner(carga, c.dataset.destino!, v);
      }
    }
    const numJug = jugadores().length;
    if (bloque) carga.jugadores = Array.from({ length: numJug }, (_, i) => listaJug[i] ?? {});
    if (declaraciones.length) carga.declaraTutorLegal = declaraciones.every(Boolean);

    if (!webhook) {
      mostrarRespuesta(form, 'demo', 'Modo demostración: los datos son correctos, pero no se ha enviado nada.');
      if (cajaCarga) {
        cajaCarga.hidden = false;
        cajaCarga.querySelector('pre')!.textContent = JSON.stringify(carga, null, 2);
      }
      return;
    }

    boton.disabled = true;
    boton.setAttribute('aria-busy', 'true');
    boton.textContent = 'Enviando…';
    const r = await enviar(webhook, carga);
    boton.disabled = false;
    boton.removeAttribute('aria-busy');
    boton.textContent = textoBoton;

    if (r.ok) {
      form.reset();
      reiniciarJugadores();
      actualizarCondicionales();
      const sinJug = bloque && numJug === 0 && cfg.okSinJugadores;
      mostrarRespuesta(form, 'ok', cfg.ok, sinJug ? { nota: cfg.okSinJugadores!, enlace: cfg.okSinJugadoresEnlace } : undefined);
      return;
    }
    const motivos = Array.isArray(r.cuerpo?.errores) ? traducirErrores(form, r.cuerpo!.errores as string[]) : [];
    if (r.estado === 404 && cfg.r404) mostrarRespuesta(form, 'error', cfg.r404, { enlace: cfg.r404Enlace });
    else if ((r.estado === 400 || r.estado === 422) && motivos.length) mostrarRespuesta(form, 'error', cfg.rechazo, { lista: motivos });
    else mostrarRespuesta(form, 'error', cfg.error);
  });
}

export function iniciarFormularios() {
  document.querySelectorAll<HTMLFormElement>('form.formulario').forEach(iniciar);
}
