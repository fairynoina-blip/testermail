CREATE TABLE registry_state (
  id integer PRIMARY KEY CHECK (id = 1),
  revision integer NOT NULL CHECK (revision >= 1),
  payload text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
