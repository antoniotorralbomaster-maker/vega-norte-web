// Panel de consulta del club (/panel): solo lectura y solo cifras agregadas.
// Un único `htmlPanel()` dibuja el panel, tanto al construir la web (datos de
// demostración) como en el navegador (datos reales de n8n). Así no hay dos
// versiones del mismo marcado. Contrato del JSON: docs/panel.md
import demo from '../../datos/panel-demo.json';
import { cifra, euros } from './formato';

export interface Serie {
  clave?: string;
  etiqueta: string;
  valor: number;
}

export interface DatosPanel {
  version: string;
  /** true = cifras ficticias de demostración */
  demo?: boolean;
  /** Fecha y hora de las cifras (ISO 8601) */
  generado: string;
  solicitudes: {
    total: number;
    ultimos_30_dias: number;
    comunicaciones_aceptadas_pct: number;
    fichas_bloqueadas: number;
    por_tipo: Serie[];
  };
  jugadores_potenciales: { total: number; por_categoria: Serie[] };
  club: { jugadores_activos: number; equipos: number };
  cuotas: {
    por_concepto: { concepto: string; pagado: number; retrasado: number; pendiente: number }[];
    importe: { cobrado: number; retrasado: number; pendiente: number };
  };
  conciliacion: { coincide: number; duda: number; sin_identificar: number };
  avisos: { enviados: number };
  /** Aún por definir con el equipo técnico: mientras sea null, el bloque no se muestra */
  contenidos?: { por_aprobar: number; aprobados_30_dias: number; rechazados_30_dias: number } | null;
}

export const VERSION_CONTRATO = '1.0';
export const datosDemo = demo as unknown as DatosPanel;

const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const esSerie = (v: unknown): v is Serie[] =>
  Array.isArray(v) && v.every((s) => s && typeof s.etiqueta === 'string' && esNumero(s.valor));

/** Comprueba la forma del JSON recibido de n8n. Devuelve el motivo del fallo o null si es válido. */
export function validar(d: unknown): string | null {
  const x = d as DatosPanel | null;
  if (!x || typeof x !== 'object') return 'la respuesta no es un JSON';
  if (x.version !== VERSION_CONTRATO) return `versión ${String(x.version)} (se espera ${VERSION_CONTRATO})`;
  if (Number.isNaN(Date.parse(x.generado))) return 'falta la fecha «generado»';
  const s = x.solicitudes;
  if (!s || !esNumero(s.total) || !esNumero(s.ultimos_30_dias) || !esNumero(s.comunicaciones_aceptadas_pct) || !esNumero(s.fichas_bloqueadas) || !esSerie(s.por_tipo))
    return 'bloque «solicitudes» incompleto';
  if (!x.jugadores_potenciales || !esNumero(x.jugadores_potenciales.total) || !esSerie(x.jugadores_potenciales.por_categoria))
    return 'bloque «jugadores_potenciales» incompleto';
  if (!x.club || !esNumero(x.club.jugadores_activos) || !esNumero(x.club.equipos)) return 'bloque «club» incompleto';
  const c = x.cuotas;
  if (!c || !Array.isArray(c.por_concepto) || !c.por_concepto.every((f) => typeof f.concepto === 'string' && esNumero(f.pagado) && esNumero(f.retrasado) && esNumero(f.pendiente)))
    return 'bloque «cuotas» incompleto';
  if (!c.importe || !esNumero(c.importe.cobrado) || !esNumero(c.importe.retrasado) || !esNumero(c.importe.pendiente)) return 'importes de «cuotas» incompletos';
  const q = x.conciliacion;
  if (!q || !esNumero(q.coincide) || !esNumero(q.duda) || !esNumero(q.sin_identificar)) return 'bloque «conciliacion» incompleto';
  if (!x.avisos || !esNumero(x.avisos.enviados)) return 'bloque «avisos» incompleto';
  return null;
}

const esc = (t: unknown) =>
  String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const formatoFecha = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Madrid',
});
const porcentaje = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 1000) / 10 : 0);

type Estado = 'pagado' | 'retrasado' | 'pendiente';

function estado(clase: Estado, texto: string, valor: number | string): string {
  const cantidad = typeof valor === 'number' ? cifra(valor) : valor;
  return `<span class="panel-estado"><span class="panel-punto panel-punto--${clase}" aria-hidden="true"></span>${esc(texto)}: <strong>${esc(cantidad)}</strong></span>`;
}

function barraApilada(partes: { clase: Estado; texto: string; valor: number }[]): string {
  const total = partes.reduce((a, p) => a + p.valor, 0);
  const etiqueta = partes.map((p) => `${p.texto} ${cifra(p.valor)}`).join(', ');
  const tramos = partes
    .filter((p) => p.valor > 0)
    .map((p) => `<span class="panel-barra__tramo panel-barra__tramo--${p.clase}" style="width:${porcentaje(p.valor, total)}%"></span>`)
    .join('');
  return `<span class="panel-barra" role="img" aria-label="${esc(etiqueta)}">${tramos}</span>`;
}

function tablaSerie(titulo: string, cabecera: string, filas: Serie[]): string {
  const maximo = Math.max(1, ...filas.map((f) => f.valor));
  const cuerpo = filas
    .map(
      (f) => `<tr>
        <th scope="row">${esc(f.etiqueta)}</th>
        <td class="num">${cifra(f.valor)}</td>
        <td class="panel-celda-barra"><span class="panel-barra" aria-hidden="true"><span class="panel-barra__tramo panel-barra__tramo--marca" style="width:${porcentaje(f.valor, maximo)}%"></span></span></td>
      </tr>`,
    )
    .join('');
  return `<div class="tabla-marco" role="region" aria-label="${esc(titulo)}" tabindex="0">
    <table class="tabla tabla--compacta">
      <thead><tr><th scope="col">${esc(cabecera)}</th><th scope="col" class="num">Número</th><th scope="col"><span class="solo-lectores">Proporción</span></th></tr></thead>
      <tbody>${cuerpo}</tbody>
    </table>
  </div>`;
}

function cifraGrande(valor: string, texto: string): string {
  return `<li class="panel-cifra"><span class="panel-cifra__numero">${esc(valor)}</span><span class="panel-cifra__texto">${esc(texto)}</span></li>`;
}

/** Dibuja todo el panel a partir de los datos agregados. */
export function htmlPanel(d: DatosPanel): string {
  const generado = formatoFecha.format(new Date(d.generado));
  const aviso = d.demo
    ? `<aside class="panel-aviso panel-aviso--demo sobre-arena"><p><strong>Datos de demostración.</strong> Las cifras de esta página son ficticias y sirven para enseñar el panel. Se sustituirán por las reales cuando se conecte con n8n.</p></aside>`
    : `<p class="panel-fecha texto-pequeno">Datos actualizados el ${esc(generado)}.</p>`;

  const s = d.solicitudes;
  const q = d.conciliacion;
  const c = d.cuotas;

  const filasCuotas = c.por_concepto
    .map((f) => {
      const total = f.pagado + f.retrasado + f.pendiente;
      return `<tr>
        <th scope="row">${esc(f.concepto)}</th>
        <td class="num">${cifra(f.pagado)}</td>
        <td class="num">${cifra(f.retrasado)}</td>
        <td class="num">${cifra(f.pendiente)}</td>
        <td class="panel-celda-barra">${barraApilada([
          { clase: 'pagado', texto: 'Pagado', valor: f.pagado },
          { clase: 'retrasado', texto: 'Retrasado', valor: f.retrasado },
          { clase: 'pendiente', texto: 'Pendiente', valor: f.pendiente },
        ])}<span class="solo-lectores">${cifra(total)} cobros en total</span></td>
      </tr>`;
    })
    .join('');

  const totalConciliacion = q.coincide + q.duda + q.sin_identificar;
  const contenidos = d.contenidos
    ? `<section class="panel-bloque" aria-labelledby="panel-contenidos">
        <h2 id="panel-contenidos">Contenidos por aprobar</h2>
        <ul class="panel-cifras">
          ${cifraGrande(cifra(d.contenidos.por_aprobar), 'esperan aprobación')}
          ${cifraGrande(cifra(d.contenidos.aprobados_30_dias), 'aprobados en 30 días')}
          ${cifraGrande(cifra(d.contenidos.rechazados_30_dias), 'rechazados en 30 días')}
        </ul>
      </section>`
    : '';

  return `${aviso}
    <ul class="panel-cifras panel-cifras--resumen">
      ${cifraGrande(cifra(s.total), 'solicitudes recibidas')}
      ${cifraGrande(cifra(s.ultimos_30_dias), 'en los últimos 30 días')}
      ${cifraGrande(cifra(d.club.jugadores_activos), 'jugadores activos')}
      ${cifraGrande(cifra(d.club.equipos), 'equipos')}
    </ul>

    <section class="panel-bloque" aria-labelledby="panel-solicitudes">
      <h2 id="panel-solicitudes">Solicitudes recibidas</h2>
      <p>De cada cien solicitudes, <strong>${cifra(s.comunicaciones_aceptadas_pct)}</strong> aceptan recibir comunicaciones del club. Fichas bloqueadas: <strong>${cifra(s.fichas_bloqueadas)}</strong>.</p>
      ${tablaSerie('Solicitudes por tipo', 'Tipo de solicitud', s.por_tipo)}
    </section>

    <section class="panel-bloque" aria-labelledby="panel-potenciales">
      <h2 id="panel-potenciales">Jugadores potenciales</h2>
      <p>Jugadores que las familias han dado a conocer en sus solicitudes: <strong>${cifra(d.jugadores_potenciales.total)}</strong>.</p>
      ${tablaSerie('Jugadores potenciales por categoría', 'Categoría', d.jugadores_potenciales.por_categoria)}
    </section>

    <section class="panel-bloque" aria-labelledby="panel-cuotas">
      <h2 id="panel-cuotas">Estado de las cuotas</h2>
      <p class="panel-estados">
        ${estado('pagado', 'Cobrado', euros(c.importe.cobrado))}
        ${estado('retrasado', 'Retrasado', euros(c.importe.retrasado))}
        ${estado('pendiente', 'Pendiente', euros(c.importe.pendiente))}
      </p>
      <div class="tabla-marco" role="region" aria-label="Cobros por concepto" tabindex="0">
        <table class="tabla tabla--compacta">
          <thead><tr>
            <th scope="col">Concepto</th>
            <th scope="col" class="num">Pagados</th>
            <th scope="col" class="num">Retrasados</th>
            <th scope="col" class="num">Pendientes</th>
            <th scope="col"><span class="solo-lectores">Proporción</span></th>
          </tr></thead>
          <tbody>${filasCuotas}</tbody>
        </table>
      </div>
    </section>

    <section class="panel-bloque" aria-labelledby="panel-conciliacion">
      <h2 id="panel-conciliacion">Conciliación de pagos con IA</h2>
      <p>De los pagos recibidos en el banco, la IA propone a qué cobro corresponde cada uno. Los casos dudosos los revisa una persona.</p>
      <p class="panel-estados">
        ${estado('pagado', 'Coincide', q.coincide)}
        ${estado('retrasado', 'Duda', q.duda)}
        ${estado('pendiente', 'Sin identificar', q.sin_identificar)}
      </p>
      ${barraApilada([
        { clase: 'pagado', texto: 'Coincide', valor: q.coincide },
        { clase: 'retrasado', texto: 'Duda', valor: q.duda },
        { clase: 'pendiente', texto: 'Sin identificar', valor: q.sin_identificar },
      ])}
      <p class="texto-pequeno panel-pie">${cifra(totalConciliacion)} pagos recibidos en total.</p>
    </section>

    <section class="panel-bloque" aria-labelledby="panel-avisos">
      <h2 id="panel-avisos">Avisos a las familias</h2>
      <ul class="panel-cifras">${cifraGrande(cifra(d.avisos.enviados), 'avisos de cuota enviados')}</ul>
    </section>
    ${contenidos}`;
}
