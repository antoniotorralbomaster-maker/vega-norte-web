// Lógica en el navegador del formulario genérico (src/components/Formulario.astro).
// Valida, gestiona el bloque dinámico de jugadores y los campos condicionales,
// monta el JSON con el contrato de n8n y lo envía; en modo demostración, solo lo muestra.
//
// Jugadores: cada uno se rellena en un bloque editable y se pasa a la lista con
// «Añadir jugador»; entonces se ve como ficha de solo lectura con «Editar» y «Borrar».
// Solo se envían los jugadores añadidos; si queda un bloque a medias, se avisa.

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
  paginaOk?: string;
  error: string;
  rechazo: string;
  r404?: string;
  r404Enlace?: { texto: string; href: string };
  botonPrimero?: string;
  botonOtro?: string;
  botonConfirmar?: string;
  botonGuardar?: string;
  enlaceTutor?: { saludo: string; ayudaEmail: string; caducado: string; noValido: string };
}

/** Datos del enlace personal firmado (n8n comprueba la firma; aquí solo se usan para personalizar). */
interface EnlaceTutor {
  id: number;
  nombre: string;
  email: string;
  caduca: string;
  firma: string;
}
const CLAVE_ENLACE = 'vn-enlace-tutor';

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

const anioActual = () => new Date().getFullYear();

/** Años del desplegable «Año de nacimiento» (misma regla que aniosDe en src/lib/formularios.ts). */
function aniosPara(c: HTMLSelectElement, cfg: Config): number[] {
  const [min, max] = c.dataset.reglaAnio === 'jugador_menor' ? [cfg.edadMinimaJugador, 18] : [0, Number(c.dataset.edadMaxima) || 19];
  return Array.from({ length: max - min + 1 }, (_, i) => anioActual() - min - i);
}

// ------------------------------------------------------------- utilidades
const esRadio = (c: Control): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === 'radio';
const esCasilla = (c: Control): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === 'checkbox';

/**
 * Un control está activo si ningún contenedor suyo está oculto (campos condicionales).
 * Los de un jugador solo cuentan cuando el jugador está añadido (ficha), aunque el bloque editable esté oculto.
 */
const activo = (c: Control) => {
  const j = c.closest<HTMLElement>('[data-jugador]');
  return j ? j.dataset.estado === 'confirmado' : !c.closest('[hidden]');
};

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
    case 'anio': {
      const an = Number(valor);
      const Y = anioActual();
      if (!/^\d{4}$/.test(valor)) return 'Elige un año de la lista.';
      if (an > Y) return 'El año no puede ser posterior al actual.';
      if (c.dataset.reglaAnio === 'jugador_menor') {
        if (Y - an < cfg.edadMinimaJugador)
          return `Para pedir información tú mismo debes tener al menos ${cfg.edadMinimaJugador} años. Pide a tu padre, madre o tutor que rellene el formulario eligiendo «Eres tutor de un jugador».`;
        if (Y - an > 18)
          return 'Con este año ya tienes 18 años: no necesitamos los datos de un tutor. Escríbenos desde la página de contacto y te respondemos.';
        return null;
      }
      const max = Number(c.dataset.edadMaxima);
      if (max && Y - an > max) return `Revisa el año: los jugadores pueden tener como máximo ${max} años.`;
      return null;
    }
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
  const copias = new WeakMap<HTMLElement, Map<Control, string | boolean>>();
  let contador = 0;

  const jugadores = () => [...(lista?.querySelectorAll<HTMLElement>('[data-jugador]') ?? [])];
  const confirmados = () => jugadores().filter((j) => j.dataset.estado === 'confirmado');
  const abiertos = () => jugadores().filter((j) => j.dataset.estado !== 'confirmado');
  const controlesDe = (j: HTMLElement) => [...j.querySelectorAll<Control>('[data-destino]')];
  const avisar = (t: string) => {
    if (avisoJug) avisoJug.textContent = t;
  };
  const numero = (j: HTMLElement) => jugadores().indexOf(j) + 1;

  /** ¿Se ha escrito algo en el bloque de este jugador? */
  const tieneDatos = (j: HTMLElement) => controlesDe(j).some((c) => (esCasilla(c) ? c.checked : c.value.trim() !== ''));

  const guardarCopia = (j: HTMLElement) => copias.set(j, new Map(controlesDe(j).map((c) => [c, esCasilla(c) ? c.checked : c.value])));
  const restaurarCopia = (j: HTMLElement) => {
    for (const [c, v] of copias.get(j) ?? []) {
      if (esCasilla(c)) c.checked = v as boolean;
      else c.value = v as string;
      marcar(c, null);
    }
  };

  const actualizar = () => {
    const js = jugadores();
    js.forEach((j, i) => j.querySelectorAll('[data-numero]').forEach((n) => (n.textContent = String(i + 1))));
    for (const j of js) {
      // «Borrar» siempre está disponible en la ficha. Si se borra el único jugador de un formulario que pide
      // al menos uno (completar datos), aparece un bloque vacío para añadir otro (ver borrar()).
      j.querySelector<HTMLElement>('[data-cancelar]')!.hidden = j.dataset.nuevo === 'si' && js.length <= cfg.minJugadores;
    }
    if (anadir) {
      // El enlace para añadir aparece cuando no hay ningún jugador a medias.
      anadir.hidden = abiertos().length > 0 || js.length >= cfg.maxJugadores;
      anadir.textContent = (confirmados().length ? cfg.botonOtro : cfg.botonPrimero) ?? anadir.textContent;
    }
    if (avisoMax) avisoMax.hidden = js.length < cfg.maxJugadores || abiertos().length > 0;
    // La declaración de tutor legal general solo aparece (y solo se exige) si hay jugadores (WEB-12).
    for (const w of soloConJugadores) {
      w.hidden = confirmados().length === 0;
      if (w.hidden) {
        const c = w.querySelector<HTMLInputElement>('input')!;
        c.checked = false;
        marcar(c, null);
      }
    }
  };

  /** Ficha de solo lectura: nombre y apellidos y, debajo, el resto de datos rellenos. */
  const pintarFicha = (j: HTMLElement) => {
    const valor = (d: string) => j.querySelector<Control>(`[data-destino="${d}"]`)?.value.trim() ?? '';
    j.querySelector('[data-ficha-nombre]')!.textContent = [valor('nombre'), valor('apellidos')].filter(Boolean).join(' ');
    const dl = j.querySelector('[data-ficha-datos]')!;
    dl.replaceChildren(
      ...controlesDe(j)
        .filter((c) => !esCasilla(c) && !['nombre', 'apellidos'].includes(c.dataset.destino!) && c.value.trim())
        .map((c) => {
          const div = document.createElement('div');
          const dt = document.createElement('dt');
          const dd = document.createElement('dd');
          dt.textContent = c.dataset.etiqueta ?? '';
          dd.textContent = c.dataset.tipo === 'letra' ? c.value.trim().toUpperCase() : c.value.trim();
          div.append(dt, dd);
          return div;
        }),
    );
  };

  const mostrar = (j: HTMLElement, estado: 'editando' | 'confirmado') => {
    j.dataset.estado = estado;
    j.querySelector<HTMLElement>('[data-editor]')!.hidden = estado !== 'editando';
    j.querySelector<HTMLElement>('[data-ficha]')!.hidden = estado !== 'confirmado';
  };

  /** «Añadir jugador» / «Guardar cambios»: valida solo este jugador y lo pasa a la lista. */
  const confirmar = (j: HTMLElement) => {
    const errores = controlesDe(j).map((c) => ({ c, e: validar(c, cfg) }));
    for (const { c, e } of errores) marcar(c, e);
    const primero = errores.find((x) => x.e);
    if (primero) {
      avisar(`Revisa los datos del jugador ${numero(j)}.`);
      primero.c.focus();
      return;
    }
    const eraNuevo = j.dataset.nuevo === 'si';
    delete j.dataset.nuevo;
    pintarFicha(j);
    guardarCopia(j);
    mostrar(j, 'confirmado');
    actualizar();
    avisar(`Jugador ${numero(j)} ${eraNuevo ? 'añadido' : 'actualizado'}.`);
    j.querySelector<HTMLElement>('[data-ficha]')!.focus();
  };

  const editar = (j: HTMLElement) => {
    guardarCopia(j);
    j.querySelector<HTMLElement>('[data-confirmar]')!.textContent = cfg.botonGuardar ?? cfg.botonConfirmar ?? '';
    mostrar(j, 'editando');
    actualizar();
    controlesDe(j)[0]?.focus();
  };

  const borrar = (j: HTMLElement) => {
    const n = numero(j);
    j.remove();
    if (jugadores().length < cfg.minJugadores) nuevoJugador(false);
    actualizar();
    avisar(`Jugador ${n} borrado.`);
    const siguiente = anadir && !anadir.hidden ? anadir : lista?.querySelector<HTMLElement>('[data-editar], input, select');
    siguiente?.focus();
  };

  const cancelar = (j: HTMLElement) => {
    if (j.dataset.nuevo === 'si') {
      j.remove();
      actualizar();
      avisar('Jugador descartado.');
      anadir?.focus();
      return;
    }
    restaurarCopia(j);
    mostrar(j, 'confirmado');
    actualizar();
    j.querySelector<HTMLElement>('[data-ficha]')!.focus();
  };

  // Propone la categoría según el año de nacimiento (en cada jugador o en el formulario del propio jugador).
  const proponerCategoria = (raiz: HTMLElement) => {
    const anio = raiz.querySelector<HTMLSelectElement>('select[data-destino$="anioNacimiento"]');
    const cat = raiz.querySelector<HTMLSelectElement>('select[data-destino$="categoria"]');
    if (!anio || !cat) return;
    cat.addEventListener('change', () => (cat.dataset.auto = cat.value ? 'no' : 'si'));
    const proponer = () => {
      // Solo si la categoría está vacía o la puso el formulario: nunca pisa la que eligió la familia.
      if (cat.value && cat.dataset.auto === 'no') return;
      const an = Number(anio.value);
      const nombre = cfg.categorias.find((x) => an >= x.desde && an <= x.hasta)?.nombre ?? '';
      cat.value = [...cat.options].some((o) => o.value === nombre) ? nombre : '';
      cat.dataset.auto = 'si';
      if (cat.getAttribute('aria-invalid') === 'true') marcar(cat, validar(cat, cfg));
    };
    anio.addEventListener('change', proponer);
    anio.addEventListener('input', proponer);
  };

  // El desplegable de años se recalcula con la fecha del navegador (la web se construye antes).
  const prepararAnios = (raiz: ParentNode) => {
    for (const s of raiz.querySelectorAll<HTMLSelectElement>('select[data-tipo="anio"]')) {
      const elegido = s.value;
      const primera = s.options[0];
      s.replaceChildren(primera, ...aniosPara(s, cfg).map((a) => new Option(String(a), String(a))));
      s.value = elegido;
    }
  };
  prepararAnios(form);

  function nuevoJugador(enfocar: boolean) {
    if (!lista || !plantilla || jugadores().length >= cfg.maxJugadores) return;
    contador += 1;
    const t = document.createElement('template');
    t.innerHTML = plantilla.innerHTML.replaceAll('__N__', String(contador));
    const j = t.content.firstElementChild as HTMLElement;
    j.dataset.nuevo = 'si';
    lista.append(j);
    preparar(j);
    prepararAnios(j);
    proponerCategoria(j);
    j.querySelector('[data-confirmar]')!.addEventListener('click', () => confirmar(j));
    j.querySelector('[data-cancelar]')!.addEventListener('click', () => cancelar(j));
    j.querySelector('[data-editar]')!.addEventListener('click', () => editar(j));
    j.querySelector('[data-borrar]')!.addEventListener('click', () => borrar(j));
    // Intro dentro del bloque de un jugador: lo añade (no envía el formulario a medias).
    j.querySelector('[data-editor]')!.addEventListener('keydown', (e) => {
      const k = e as KeyboardEvent;
      if (k.key === 'Enter' && k.target instanceof HTMLInputElement && k.target.type !== 'checkbox') {
        k.preventDefault();
        confirmar(j);
      }
    });
    actualizar();
    if (enfocar) {
      controlesDe(j)[0]?.focus();
      avisar(`Datos del jugador ${numero(j)}.`);
    }
  }

  const reiniciarJugadores = () => {
    if (!lista) return;
    lista.replaceChildren();
    for (let i = 0; i < cfg.minJugadores; i++) nuevoJugador(false);
    actualizar();
  };

  // ------------------------------------------ enlace personal del correo
  // Los datos llegan tras «#» (no se envían al servidor web). Se guardan solo en esta pestaña
  // (sessionStorage) y se quitan de la barra de direcciones.
  let enlace: EnlaceTutor | null = null;
  const campoEmail = form.querySelector<HTMLInputElement>('input[data-destino="contacto.email"]');
  const saludo = form.querySelector<HTMLElement>('[data-saludo]');
  const avisoEnlace = form.querySelector<HTMLElement>('[data-aviso-enlace]');
  const soloSinEnlace = [...document.querySelectorAll<HTMLElement>('[data-solo-sin-enlace]')];
  const guardarEnlace = (v: string | null) => {
    try {
      if (v) sessionStorage.setItem(CLAVE_ENLACE, v);
      else sessionStorage.removeItem(CLAVE_ENLACE);
    } catch {
      /* sin almacenamiento: el enlace vale solo para esta carga */
    }
  };
  const leerEnlace = (): EnlaceTutor | null => {
    let datos = location.hash.slice(1);
    if (datos) {
      guardarEnlace(datos);
      history.replaceState(null, '', location.pathname + location.search);
    } else {
      try {
        datos = sessionStorage.getItem(CLAVE_ENLACE) ?? '';
      } catch {
        datos = '';
      }
    }
    if (!datos) return null;
    const q = new URLSearchParams(datos);
    const e = {
      id: q.get('id') ?? '',
      nombre: (q.get('nombre') ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 50),
      email: (q.get('email') ?? '').trim().toLowerCase(),
      caduca: q.get('caduca') ?? '',
      firma: (q.get('firma') ?? '').toLowerCase(),
    };
    if (!/^\d{1,9}$/.test(e.id) || !RE_EMAIL.test(e.email) || !/^\d{8}$/.test(e.caduca) || !/^[0-9a-f]{64}$/.test(e.firma)) {
      guardarEnlace(null);
      return null;
    }
    if (e.caduca < hoy.replaceAll('-', '')) {
      guardarEnlace(null);
      if (avisoEnlace && cfg.enlaceTutor) {
        avisoEnlace.textContent = cfg.enlaceTutor.caducado;
        avisoEnlace.hidden = false;
      }
      return null;
    }
    return { ...e, id: Number(e.id) };
  };
  const aplicarEnlace = () => {
    if (!enlace || !campoEmail || !cfg.enlaceTutor) return;
    campoEmail.value = enlace.email;
    campoEmail.readOnly = true;
    campoEmail.setAttribute('aria-readonly', 'true');
    let ayuda = form.querySelector<HTMLElement>('[data-ayuda-enlace]');
    if (!ayuda) {
      ayuda = document.createElement('p');
      ayuda.className = 'campo__ayuda texto-pequeno';
      ayuda.id = `${campoEmail.id}-enlace`;
      ayuda.dataset.ayudaEnlace = '';
      ayuda.textContent = cfg.enlaceTutor.ayudaEmail;
      campoEmail.before(ayuda);
      campoEmail.setAttribute('aria-describedby', `${ayuda.id} ${campoEmail.getAttribute('aria-describedby') ?? ''}`.trim());
    }
    if (saludo) {
      saludo.textContent = enlace.nombre
        ? cfg.enlaceTutor.saludo.replace('{nombre}', enlace.nombre)
        : cfg.enlaceTutor.saludo.replace(/^Hola, \{nombre\}\./, 'Hola.');
      saludo.hidden = false;
    }
    for (const w of soloSinEnlace) w.hidden = true;
  };
  const quitarEnlace = (aviso?: string) => {
    enlace = null;
    guardarEnlace(null);
    if (campoEmail) {
      campoEmail.readOnly = false;
      campoEmail.removeAttribute('aria-readonly');
      const ayuda = form.querySelector<HTMLElement>('[data-ayuda-enlace]');
      if (ayuda) {
        campoEmail.setAttribute('aria-describedby', (campoEmail.getAttribute('aria-describedby') ?? '').replace(ayuda.id, '').trim());
        ayuda.remove();
      }
    }
    if (saludo) saludo.hidden = true;
    for (const w of soloSinEnlace) w.hidden = false;
    if (aviso && avisoEnlace) {
      avisoEnlace.textContent = aviso;
      avisoEnlace.hidden = false;
    }
  };
  if (cfg.enlaceTutor) {
    enlace = leerEnlace();
    aplicarEnlace();
    // Mismo documento con otro «#» (p. ej. se pega el enlace con la página ya abierta)
    window.addEventListener('hashchange', () => {
      if (!location.hash) return;
      avisoEnlace?.setAttribute('hidden', '');
      quitarEnlace();
      if (campoEmail) campoEmail.value = '';
      enlace = leerEnlace();
      aplicarEnlace();
    });
  }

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

    // Jugadores a medias: con datos escritos pero sin pulsar «Añadir jugador» (o editándose).
    // Un bloque nuevo y vacío no cuenta: simplemente no se envía.
    const pendientes: { texto: string; foco: HTMLElement }[] = abiertos()
      .filter((j) => j.dataset.nuevo !== 'si' || tieneDatos(j))
      .map((j) => ({
        texto: `Jugador ${numero(j)}: no has terminado de introducir sus datos. Pulsa «${j.dataset.nuevo === 'si' ? cfg.botonConfirmar : cfg.botonGuardar}» o «Cancelar».`,
        foco: j.querySelector<HTMLElement>('[data-confirmar]')!,
      }));
    if (bloque && confirmados().length < cfg.minJugadores && !pendientes.length) {
      const j = abiertos()[0];
      pendientes.push({
        texto: `Añade al menos un jugador: rellena sus datos y pulsa «${cfg.botonConfirmar}».`,
        foco: (j && controlesDe(j)[0]) || anadir!,
      });
    }

    const enlaceA = (texto: string, foco: HTMLElement, href: string) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = href;
      a.textContent = texto;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        foco.focus();
      });
      li.append(a);
      return li;
    };
    const ul = resumen.querySelector('ul')!;
    ul.replaceChildren(
      ...pendientes.map((p) => enlaceA(p.texto, p.foco, `#${p.foco.id || form.id}`)),
      ...errores.map(({ c, error }) => enlaceA(`${etiquetaDe(c)}: ${error}`, c, `#${c.id}`)),
    );
    const hayErrores = errores.length + pendientes.length > 0;
    resumen.hidden = !hayErrores;
    if (hayErrores) {
      resumen.focus();
      return;
    }

    // Campo trampa relleno: es un robot. Se simula el éxito y no se envía nada.
    if (trampa?.value) {
      if (cfg.paginaOk) return location.assign(cfg.paginaOk);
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
        const i = confirmados().indexOf(j);
        c.dataset.ruta = `jugadores[${i}].${c.dataset.destino}`;
        if (v !== undefined) poner((listaJug[i] ??= {}), c.dataset.destino!, v);
      } else {
        c.dataset.ruta = rutaN8n(c.dataset.destino!);
        if (v !== undefined) poner(carga, c.dataset.destino!, v);
      }
    }
    const numJug = confirmados().length;
    if (bloque) carga.jugadores = Array.from({ length: numJug }, (_, i) => listaJug[i] ?? {});
    if (declaraciones.length) carga.declaraTutorLegal = declaraciones.every(Boolean);
    if (enlace) carga.enlace = { id: enlace.id, caduca: enlace.caduca, firma: enlace.firma };

    if (!webhook) {
      mostrarRespuesta(
        form,
        'demo',
        'Modo demostración: los datos son correctos, pero no se ha enviado nada.',
        cfg.paginaOk ? { nota: 'Con el envío real se abriría la página de agradecimiento:', enlace: { texto: 'ver la página', href: cfg.paginaOk } } : undefined,
      );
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
      // Página de agradecimiento (tutor y jugador); el resto de formularios responde en la misma página.
      if (cfg.paginaOk) {
        form.reset();
        location.assign(cfg.paginaOk);
        return;
      }
      form.reset();
      reiniciarJugadores();
      actualizarCondicionales();
      aplicarEnlace();
      mostrarRespuesta(form, 'ok', cfg.ok);
      return;
    }
    const motivos = Array.isArray(r.cuerpo?.errores) ? traducirErrores(form, r.cuerpo!.errores as string[]) : [];
    // n8n no acepta el enlace (firma o caducidad): se vuelve al modo normal, con el correo editable.
    if (enlace && r.estado === 422 && motivos.some((m) => /enlace/i.test(m))) quitarEnlace(cfg.enlaceTutor?.noValido);
    if (r.estado === 404 && cfg.r404) mostrarRespuesta(form, 'error', cfg.r404, { enlace: cfg.r404Enlace });
    else if ((r.estado === 400 || r.estado === 422) && motivos.length) mostrarRespuesta(form, 'error', cfg.rechazo, { lista: motivos });
    else mostrarRespuesta(form, 'error', cfg.error);
  });
}

export function iniciarFormularios() {
  document.querySelectorAll<HTMLFormElement>('form.formulario').forEach(iniciar);
}
