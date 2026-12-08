// Especificación de formularios (datos/formularios.json), contrato con n8n y URL de cada webhook.
import { club, formularios as spec } from './datos';

export interface Campo {
  nombre: string;
  etiqueta: string;
  tipo: 'texto' | 'email' | 'tel' | 'textarea' | 'seleccion' | 'fecha' | 'anio' | 'sino' | 'casilla' | 'letra' | 'seccion';
  obligatorio: boolean;
  /** Ruta del dato en el JSON del webhook, p. ej. «contacto.email» o «jugadores.0.nombre» (vacía en una sección) */
  destino: string;
  /** Solo en secciones: texto bajo el subtítulo */
  texto?: string;
  /** Campo del jugador que solo tiene sentido cuando lo rellena el tutor (declaración de tutor legal) */
  solo_tutor?: boolean;
  max?: number;
  ayuda?: string;
  opciones?: string[];
  opciones_desde?: 'categorias' | 'division' | 'demarcacion';
  autocompletar?: string;
  edad_maxima?: number;
  regla?: 'colaborador_menor' | 'jugador_menor';
  /** Campo del jugador en el formulario del propio jugador: año obligatorio de 14 a 17 años */
  regla_anio?: 'jugador_menor';
  mostrar_si?: { campo: string; valor: string };
}

export interface Consentimiento {
  nombre: string;
  texto: string;
  obligatorio: boolean;
  destino: string;
  solo_con_jugadores?: boolean;
}

export interface BloqueJugadores {
  minimo: number;
  titulo: string;
  intro: string;
  enlace?: { texto: string; ruta: string };
  boton_primero: string;
  boton_otro: string;
  /** Botón al final de los datos de un jugador: lo pasa a la lista */
  boton_confirmar: string;
  /** El mismo botón cuando se editan los datos de un jugador ya añadido */
  boton_guardar: string;
}

export interface Formulario {
  id: string;
  titulo: string;
  publico: string;
  webhook_env: string;
  fijos: Record<string, string | boolean>;
  campos: Campo[];
  jugadores?: BloqueJugadores;
  primera_capa: keyof typeof spec.primera_capa;
  consentimientos: Consentimiento[];
  respuesta_ok: string;
  /** Página de agradecimiento a la que se va tras un envío correcto */
  pagina_ok?: string;
  /** Enlace personal firmado del correo (completar jugadores): textos para saludar al tutor */
  enlace_tutor?: { saludo: string; ayuda_email: string; caducado: string; no_valido: string };
  respuesta_404?: string;
  respuesta_404_enlace?: { texto: string; ruta: string };
}

export const respuestas = { error: spec.respuesta_error, rechazo: spec.respuesta_rechazo };
export const versionPolitica = spec.version_politica;
export const edadMinimaColaborador = spec.edad_minima_colaborador;
export const edadMinimaJugador = spec.edad_minima_jugador;
export const maxJugadores = spec.max_jugadores;
export const camposJugador = spec.campos_jugador as Campo[];

/**
 * Años que ofrece el desplegable «Año de nacimiento», del más reciente al más antiguo.
 * Formulario del propio jugador: de 14 a 18 años antes del actual (n8n acepta el mismo rango:
 * con solo el año, quien nació hace 18 años puede tener aún 17, y la casilla de 14 años lo completa).
 * Tutor: del año actual a `edad_maxima` años antes. El navegador lo recalcula con su fecha.
 */
export function aniosDe(c: Campo, anioActual = new Date().getFullYear()): number[] {
  const [min, max] = c.regla_anio === 'jugador_menor' ? [edadMinimaJugador, 18] : [0, c.edad_maxima ?? 19];
  return Array.from({ length: max - min + 1 }, (_, i) => anioActual - min - i);
}

/** Primera capa informativa de protección de datos (WEB-02). */
export function primeraCapa(f: Formulario) {
  return spec.primera_capa[f.primera_capa] as { titulo: string; texto: string }[];
}

/** Categorías del club con su rango de años de nacimiento (para proponer la categoría). */
export const categorias = club.categorias.map((c) => {
  const [desde, hasta] = c.nacidos.split('-').map(Number);
  return { nombre: c.nombre, desde, hasta: hasta ?? desde };
});

/** Opciones de un desplegable: fijas en el campo o leídas de una lista común. */
export function opcionesDe(c: Campo): string[] {
  if (c.opciones) return c.opciones;
  if (c.opciones_desde === 'categorias') return categorias.map((x) => x.nombre);
  if (c.opciones_desde) return spec.listas[c.opciones_desde];
  return [];
}

interface Inclusion {
  incluir: 'campos_jugador';
  prefijo: string;
  regla_anio?: Campo['regla_anio'];
  /** Opciones de categoría que tienen sentido en este formulario (p. ej. solo Cadete y Juvenil) */
  categorias?: string[];
}

/** Expande las entradas `incluir` (campos del jugador con un prefijo en el destino, sin los que son solo del tutor). */
function expandir(campos: (Campo | Inclusion)[]): Campo[] {
  return campos.flatMap((c) =>
    'incluir' in c
      ? camposJugador
          .filter((j) => !j.solo_tutor)
          .map((j) => ({
            ...j,
            nombre: `jugador_${j.nombre}`,
            destino: c.prefijo + j.destino,
            ...(j.tipo === 'anio' && c.regla_anio ? { regla_anio: c.regla_anio, obligatorio: true, edad_maxima: undefined } : {}),
            ...(j.destino === 'categoria' && c.categorias ? { opciones: c.categorias, opciones_desde: undefined } : {}),
          }))
      : [c],
  );
}

export function formulario(id: string): Formulario {
  const f = spec.formularios.find((x) => x.id === id);
  if (!f) throw new Error(`El formulario «${id}» no existe en datos/formularios.json`);
  return { ...(f as unknown as Formulario), campos: expandir(f.campos as (Campo | Inclusion)[]) };
}

export interface Selector {
  pregunta: string;
  opciones: { formulario: string; etiqueta: string; descripcion: string }[];
}

export function selector(id: string): Selector {
  const s = (spec.selectores as unknown as Record<string, Selector>)[id];
  if (!s || !('opciones' in s)) throw new Error(`El selector «${id}» no existe en datos/formularios.json`);
  for (const o of s.opciones) formulario(o.formulario);
  return s;
}

/**
 * URL del webhook leída en la construcción desde la variable `webhook_env`
 * (p. ej. PUBLIC_WEBHOOK_FAMILIAS, en .env o en el entorno del alojamiento).
 * Si no existe o está vacía, el formulario funciona en modo demostración.
 */
export function webhookDe(f: Formulario): string | undefined {
  const valor = (import.meta.env as Record<string, string | undefined>)[f.webhook_env]?.trim();
  if (!valor) return undefined;
  if (!/^https:\/\//.test(valor) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(valor))
    throw new Error(`${f.webhook_env} debe ser una URL https (valor actual: «${valor}»)`);
  return valor;
}
