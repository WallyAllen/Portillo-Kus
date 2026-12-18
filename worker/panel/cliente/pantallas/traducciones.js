// Traducciones pendientes, sólo para admin (la API también lo exige). Un idioma con el campo
// vacío sigue pendiente y el sitio muestra el español: se puede traducir de a un idioma.
import { cargando, crear, fallaDeCarga, listo } from './comun.js';

const NOMBRES = { en: 'Inglés', pt: 'Portugués', ru: 'Ruso', zh: 'Chino' };

function bloqueDeTexto(rotulo, texto) {
  const bloque = crear('div', 'trad-texto');
  bloque.append(crear('strong', '', rotulo), crear('p', '', texto || '(vacío)'));
  return bloque;
}

function campoDeIdioma(clave, idioma, conViejo) {
  const campo = crear('div', 'trad-campo');
  const id = `trad-${clave}-${idioma.codigo}`.replace(/[^\w-]/g, '-');
  const rotulo = crear('label', '', NOMBRES[idioma.codigo] ?? idioma.codigo);
  rotulo.htmlFor = id;
  if (!idioma.publicado) rotulo.append(crear('span', 'trad-oculto', ' (todavía sin publicar)'));
  // Arranca vacío: lo escrito se da por traducido, y una traducción vieja prellenada se confirmaría sin querer.
  const entrada = crear('textarea');
  entrada.id = id;
  entrada.rows = 3;
  entrada.lang = idioma.codigo;
  entrada.dataset.codigo = idioma.codigo;
  campo.append(rotulo);
  if (conViejo) campo.append(bloqueDeTexto('Español anterior', idioma.viejo));
  if (idioma.actual) {
    campo.append(bloqueDeTexto('Traducción actual', idioma.actual));
    const usar = crear('button', 'boton boton-suave trad-usar', 'Usar la actual');
    usar.type = 'button';
    usar.addEventListener('click', () => { entrada.value = idioma.actual; entrada.focus(); });
    campo.append(usar);
  }
  campo.append(entrada);
  return campo;
}

function tarjeta(item, alGuardar, alTraducir) {
  const formulario = crear('form', 'tarjeta trad');
  formulario.append(crear('h2', '', item.titulo));
  formulario.append(crear('p', 'trad-fecha', `Cambió el ${new Date(item.fecha).toLocaleString('es-AR')}`));

  // Se muestra un solo "anterior" salvo que un idioma se haya traducido entre dos cambios.
  const anteriores = new Set(item.idiomas.map((i) => i.viejo));
  if (anteriores.size === 1) formulario.append(bloqueDeTexto('Español anterior', item.idiomas[0].viejo));
  formulario.append(bloqueDeTexto('Español nuevo', item.nuevo));
  formulario.append(crear('p', 'aviso-discreto', 'En cada idioma va el texto ya traducido, no el español.'));

  const sinTexto = !item.nuevo.trim() || item.nuevo.startsWith('[PENDIENTE]');
  if (sinTexto) {
    formulario.append(crear('p', 'aviso-error', 'El español todavía no tiene un texto para traducir.'));
    return formulario;
  }
  // Propone las traducciones en los campos; se revisan y se guardan como siempre.
  if (alTraducir) {
    const auto = crear('button', 'boton boton-suave trad-auto', 'Traducir automáticamente');
    auto.type = 'button';
    const estado = crear('p', 'aviso-discreto');
    estado.setAttribute('role', 'status');
    estado.hidden = true;
    auto.addEventListener('click', async () => {
      auto.disabled = true;
      auto.textContent = 'Traduciendo…';
      estado.hidden = true;
      try {
        const textos = await alTraducir(item.clave);
        for (const entrada of formulario.querySelectorAll('textarea')) {
          if (textos[entrada.dataset.codigo]) entrada.value = textos[entrada.dataset.codigo];
        }
        formulario.dispatchEvent(new Event('input'));
        estado.textContent = 'Listo. Revisá cada idioma antes de guardar.';
        estado.className = 'aviso-discreto';
      } catch (e) {
        estado.textContent = e.message;
        estado.className = 'aviso-error';
      }
      estado.hidden = false;
      auto.disabled = false;
      auto.textContent = 'Traducir automáticamente';
    });
    formulario.append(auto, estado);
  }
  for (const idioma of item.idiomas) formulario.append(campoDeIdioma(item.clave, idioma, anteriores.size > 1));

  const aviso = crear('p', 'aviso-error');
  aviso.setAttribute('role', 'alert');
  aviso.hidden = true;
  const boton = crear('button', 'boton', 'Guardar');
  boton.type = 'submit';
  formulario.append(aviso, boton);

  // Pegar el español en un idioma lo da por traducido y el sitio sigue en español (pasó el 17/12/2026).
  // Se avisa una vez; si es a propósito (un nombre propio), el segundo clic guarda igual.
  let confirmado = '';
  formulario.addEventListener('input', () => {
    confirmado = '';
    boton.textContent = 'Guardar';
  });
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const textos = {};
    for (const entrada of formulario.querySelectorAll('textarea')) {
      if (entrada.value.trim()) textos[entrada.dataset.codigo] = entrada.value;
    }
    const enEspanol = Object.keys(textos).filter((codigo) => textos[codigo].trim() === item.nuevo.trim());
    const firma = JSON.stringify(textos);
    if (enEspanol.length && confirmado !== firma) {
      const nombres = enEspanol.map((codigo) => NOMBRES[codigo] ?? codigo).join(', ');
      aviso.textContent = `En ${nombres} pegaste el mismo texto en español: así el sitio lo va a mostrar en español. `
        + 'Pegá la traducción en cada idioma, o tocá «Guardar igual» si ese texto no se traduce.';
      aviso.hidden = false;
      boton.textContent = 'Guardar igual';
      confirmado = firma;
      return;
    }
    aviso.hidden = true;
    boton.disabled = true;
    try {
      await alGuardar(item.clave, textos);
    } catch (e) {
      aviso.textContent = [e.message, ...(e.datos?.errores ?? [])].join(' ');
      aviso.hidden = false;
      boton.disabled = false;
    }
  });
  return formulario;
}

export default {
  id: 'traducciones',
  titulo: 'Traducciones',
  volanta: 'ADMINISTRACIÓN',
  bajada: 'Mientras un idioma siga pendiente, el sitio muestra el texto en español. Un campo vacío sigue pendiente.',
  soloAdmin: true,
  async render(contenedor, { api, seguirPublicacion }) {
    const dibujar = async () => {
      const { commit, pendientes, autoTraduccion } = await api('/api/traducciones');
      const ayuda = pendientes.length ? [] : [crear('p', 'aviso-discreto', 'No hay traducciones pendientes.')];
      const guardar = async (clave, textos) => {
        try {
          const { commit: nuevo } = await api('/api/traducciones', { metodo: 'POST', cuerpo: { base: commit, textos: { [clave]: textos } } });
          seguirPublicacion(nuevo);
        } catch (e) {
          if (e.estado !== 409) throw e;
          await dibujar(); // otra persona cambió lo mismo: se muestra lo último
          seguirMensaje(e.message);
          return;
        }
        await dibujar();
      };
      // Volver a dibujar no borra lo que se estaba escribiendo en las otras tarjetas.
      const escrito = new Map([...contenedor.querySelectorAll('textarea')].map((t) => [t.id, t.value]));
      const traducir = autoTraduccion
        ? async (clave) => (await api('/api/traducir', { metodo: 'POST', cuerpo: { clave } })).textos
        : null;
      const tarjetas = pendientes.map((item) => tarjeta(item, guardar, traducir));
      listo(contenedor);
      contenedor.replaceChildren(...ayuda, ...tarjetas);
      for (const entrada of contenedor.querySelectorAll('textarea')) entrada.value = escrito.get(entrada.id) ?? '';
    };
    const seguirMensaje = (mensaje) => {
      const aviso = crear('p', 'aviso-error', mensaje);
      aviso.setAttribute('role', 'alert');
      contenedor.prepend(aviso);
    };
    cargando(contenedor);
    try {
      await dibujar();
    } catch (e) {
      fallaDeCarga(contenedor, e);
    }
  },
};
