# Reporte de los primeros 30 días

Las visitas salen de Cloudflare Web Analytics y los clics en WhatsApp, de `node scripts/consultas.mjs`
(README, "Medición"). El período empieza el día en que el sitio publicado tenga la medición confirmada.
Teléfono, mail y mapa no se cuentan.

## Qué mirar

- **Visitas y páginas vistas:** evolución por semana, fuente de llegada y
  dispositivos. Señalar si hubo difusión, campañas o interrupciones que expliquen
  una variación. Excluir las pruebas internas al interpretar los números.
- **Idioma:** rutas `/`, `/en/`, `/pt/` para las visitas y propiedad `idioma`
  (`es`, `en`, `pt`) para los eventos. El idioma del navegador no equivale al
  idioma de la página elegida.
- **Consultas:** clics en WhatsApp por `boton` (portada, necesidad, área, contacto, barra móvil), `tema` e `idioma`.
  `tema` es una categoría fija del botón, no el contenido de la consulta.
- **Fricción:** muchas visitas y pocos clicks en un idioma o dispositivo ameritan
  revisar el CTA, su visibilidad y el texto. Antes de cambiar diseño o copy,
  confirmar que la medición está funcionando y que el volumen es suficiente.

Un click es una intención: no prueba envío de un mensaje, llamada contestada,
contratación o consulta recibida. Puede haber varios clicks de la misma persona.
`Clicks / visitas` es una relación descriptiva y puede superar 100%; no llamarla
tasa de clientes. El estudio puede contrastar por separado sus consultas reales
agregadas, sin cargar identidades ni contenido de casos.

## Plantilla de entrega

**Ejemplo con números ficticios para mostrar el formato. No son datos del estudio.**

Período: día 1 a día 30 desde la activación. Comparación anterior: no aplica en
el primer mes. Acciones de difusión: completar con hechos confirmados.

| Métrica | Total ficticio | Lectura que debe contrastarse |
| --- | ---: | --- |
| Visitas | 300 | Base de comparación del período |
| Páginas vistas | 420 | Incluye navegación entre idiomas y privacidad |
| Clicks WhatsApp | 24 | Intenciones, no mensajes enviados |

| Idioma de página | Visitas ficticias | Clicks WhatsApp ficticios |
| --- | ---: | ---: |
| ES | 220 | 18 |
| EN | 50 | 4 |
| PT | 30 | 2 |

| Botón WhatsApp | Clicks ficticios |
| --- | ---: |
| `portada` | 8 |
| `necesidad-ciudadania` | 6 |
| `area-laboral` | 2 |
| `contacto-oficina-1` | 4 |
| `barra-movil` | 4 |

**Hallazgo:** describir una diferencia sustentada en los números reales.
**Limitación:** indicar pruebas internas, bloqueadores o volumen escaso.
**Próxima acción:** proponer un solo ajuste concreto y cómo compararlo durante
el período siguiente. No atribuir éxito comercial a clicks sin evidencia.
