"""Contador de clics en WhatsApp y validación de botones; sin datos personales."""
from html.parser import HTMLParser
from urllib.parse import urlsplit

EVENTS = ("whatsapp_click", "telefono_click", "mail_click", "mapa_click", "como_llegar_click")
BUTTONS = (
    "cabecera", "menu-movil", "portada", "necesidad-ciudadania",
    "necesidad-residencia", "necesidad-expulsion", "ciudadania",
    "area-laboral", "area-familia", "area-penal", "area-sucesiones",
    "area-danos", "area-consumidor", "area-empresas", "area-ciudadania-europea",
    "area-escribania", "proceso", "exterior", "contacto", "contacto-oficina-1",
    "contacto-oficina-2", "contacto-mapa", "contacto-como-llegar", "barra-movil", "privacidad", "pagina-404",
)
TOPICS = (
    "ciudadania", "residencia", "expulsion", "escribania", "laboral", "familia", "penal",
    "sucesiones", "danos", "consumidor", "empresas", "ciudadania-europea",
)


# Cuenta los clics en WhatsApp en la base propia (worker/consultas.js). Sólo viajan los atributos
# estáticos del botón: nunca href, mensaje, teléfono ni texto libre.
LISTENER = """<script>
(function(){
  "use strict";
  function contar(event){
    if (event.type === 'auxclick' && event.button !== 1) return;
    var target = event.target;
    var button = target && target.closest ? target.closest('[data-event="whatsapp_click"]') : null;
    if (!button) return;
    try {
      navigator.sendBeacon('/api/consulta', new Blob([JSON.stringify({
        boton: button.getAttribute('data-button'),
        tema: button.getAttribute('data-topic'),
        idioma: button.getAttribute('data-lang')
      })], { type: 'application/json' }));
    } catch (error) { /* La medición no debe bloquear el contacto. */ }
  }
  document.addEventListener('click', contar);
  document.addEventListener('auxclick', contar);
})();
</script>"""


def analytics_fields(lang):
    return {"analytics_listener": LISTENER, "analytics_lang": lang}


class AnalyticsValidator(HTMLParser):
    def __init__(self, lang):
        super().__init__()
        self.lang = lang
        self.errors = []

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        line = self.getpos()[0]
        if any(key.startswith("data-umami-event") for key in attrs):
            self.errors.append(f"línea {line}: usar solo data-event; data-umami-event duplica eventos")
        href = (attrs.get("href") or "").strip()
        url = urlsplit(href)
        expected = None
        if "data-wa" in attrs or (url.hostname or "").lower() in ("wa.me", "www.wa.me"):
            expected = "whatsapp_click"
        elif url.scheme.lower() == "tel":
            expected = "telefono_click"
        elif url.scheme.lower() == "mailto":
            expected = "mail_click"
        if expected is None and "data-event" not in attrs:
            return
        event = attrs.get("data-event")
        problems = []
        if event not in EVENTS or (expected and event != expected):
            problems.append(f"data-event debe ser {expected or 'un evento previsto'}")
        if attrs.get("data-button") not in BUTTONS:
            problems.append("data-button debe ser un identificador previsto")
        if attrs.get("data-lang") != self.lang:
            problems.append(f"data-lang debe ser {self.lang}")
        if "data-topic" in attrs and attrs["data-topic"] not in TOPICS:
            problems.append("data-topic debe ser un tema previsto")
        if problems:
            self.errors.append(f"línea {line}: {'; '.join(problems)}")


def validate_analytics(markup, lang):
    """Se aplica también a páginas secundarias, incluida la de privacidad."""
    parser = AnalyticsValidator(lang)
    parser.feed(markup)
    if parser.errors:
        raise ValueError(f"Medición inválida ({lang}):\n" + "\n".join(parser.errors))
