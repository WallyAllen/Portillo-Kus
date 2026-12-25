-- Clics en los botones de WhatsApp del sitio. No guarda IP, mensaje ni datos de la persona.
CREATE TABLE consultas (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  creado INTEGER NOT NULL,
  boton  TEXT NOT NULL,
  tema   TEXT,
  idioma TEXT NOT NULL
);
CREATE INDEX consultas_creado ON consultas (creado);

-- Tope diario por visitante. La clave es un hash de IP + una sal al azar que cambia cada día;
-- las filas de días anteriores se borran con la consulta siguiente.
CREATE TABLE consultas_sal (
  dia   TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
CREATE TABLE consultas_limite (
  clave  TEXT PRIMARY KEY,
  dia    TEXT NOT NULL,
  cuenta INTEGER NOT NULL
);
CREATE INDEX consultas_limite_dia ON consultas_limite (dia);
