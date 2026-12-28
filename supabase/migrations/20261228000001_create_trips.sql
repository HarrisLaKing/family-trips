-- Creates the trip tables.
-- rollback: DROP TABLE public.trip_photos, public.trip_items, public.trips; DROP FUNCTION public.update_updated_at();

CREATE TABLE public.trips (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  edit_token_hash bytea       NOT NULL UNIQUE,   -- sha256; the link itself is never stored
  view_token_hash bytea       NOT NULL UNIQUE,
  details         jsonb       NOT NULL,          -- private: exact route, departure time, speed
  public_route    jsonb       NOT NULL,          -- the same route rounded to about half a mile
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT details_size CHECK (length(details::text) < 200000),
  CONSTRAINT public_route_size CHECK (length(public_route::text) < 100000)
);

CREATE TABLE public.trip_items (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     uuid        NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  item_key    text        NOT NULL CHECK (item_key ~ '^[a-z0-9]{3,64}$'),
  kind        text        NOT NULL CHECK (kind IN ('stop', 'note', 'photo', 'settings')),
  data        jsonb       NOT NULL CHECK (length(data::text) < 12000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, item_key)
);

CREATE TABLE public.trip_photos (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     uuid        NOT NULL,
  item_key    text        NOT NULL,
  image       text        NOT NULL CHECK (image LIKE 'data:image/jpeg;base64,%' AND length(image) < 700000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, item_key),
  FOREIGN KEY (trip_id, item_key) REFERENCES public.trip_items (trip_id, item_key) ON DELETE CASCADE
);

CREATE FUNCTION public.update_updated_at() RETURNS trigger SET search_path = '' LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;
REVOKE EXECUTE ON FUNCTION public.update_updated_at() FROM anon, authenticated, public;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.trips FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.trip_items FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.trip_photos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
