CREATE TABLE IF NOT EXISTS variant_workspace (
    id integer PRIMARY KEY CHECK (id = 1),
    revision integer NOT NULL CHECK (revision > 0),
    document jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
