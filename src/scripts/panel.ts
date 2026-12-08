// Panel de consulta: si hay una URL de n8n configurada, pide los datos reales y
// sustituye el panel de demostración. Sin URL, deja los datos de demostración.
import { htmlPanel, validar, type DatosPanel } from '../lib/panel';

export async function iniciarPanel(): Promise<void> {
  const raiz = document.querySelector<HTMLElement>('[data-panel]');
  const contenido = raiz?.querySelector<HTMLElement>('[data-panel-contenido]');
  const url = raiz?.dataset.url?.trim();
  if (!raiz || !contenido || !url) return;

  const clave = raiz.dataset.clave?.trim();
  const aviso = (texto: string) => {
    contenido.innerHTML = `<aside class="panel-aviso panel-aviso--error sobre-arena" role="alert"><p><strong>No hemos podido cargar los datos.</strong> ${texto}</p></aside>`;
  };

  raiz.setAttribute('aria-busy', 'true');
  contenido.innerHTML = '<p class="panel-aviso sobre-arena" role="status">Cargando las cifras…</p>';
  try {
    const respuesta = await fetch(url, {
      headers: { Accept: 'application/json', ...(clave ? { 'X-Panel-Clave': clave } : {}) },
    });
    if (!respuesta.ok) throw new Error(`Respuesta ${respuesta.status}`);
    const datos = (await respuesta.json()) as DatosPanel;
    const fallo = validar(datos);
    if (fallo) throw new Error(fallo);
    contenido.innerHTML = htmlPanel(datos);
  } catch (e) {
    // Nunca se muestran las cifras de demostración como si fueran reales.
    aviso(`Inténtalo de nuevo en unos minutos. (${(e as Error).message})`);
  } finally {
    raiz.removeAttribute('aria-busy');
  }
}
