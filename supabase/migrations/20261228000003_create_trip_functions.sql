-- The only doors into the tables. Each one starts from a token, so a caller can reach one trip at most.
-- The view rules must match forView() in core.js.
-- rollback: DROP FUNCTION public.create_trip(jsonb, jsonb), public.load_trip(text), public.save_items(text, jsonb), public.save_photo(text, jsonb, text), public.get_photo(text, text); DROP SCHEMA app_private CASCADE;

CREATE SCHEMA app_private;
REVOKE ALL ON SCHEMA app_private FROM anon, authenticated, public;

CREATE FUNCTION app_private.hash_token(p_token text) RETURNS bytea SET search_path = '' LANGUAGE sql IMMUTABLE AS $$
  SELECT pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_token, ''), 'UTF8')) $$;

-- 64 hex characters from two random uuids (244 random bits)
CREATE FUNCTION app_private.new_token() RETURNS text SET search_path = '' LANGUAGE sql VOLATILE AS $$
  SELECT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$;

CREATE FUNCTION app_private.edit_trip_id(p_token text) RETURNS uuid SET search_path = '' LANGUAGE plpgsql STABLE AS $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.trips WHERE edit_token_hash = app_private.hash_token(p_token);
  IF v_id IS NULL THEN RAISE EXCEPTION 'This link can only look.' USING ERRCODE = '22023'; END IF;
  RETURN v_id;
END; $$;

CREATE FUNCTION app_private.write_items(p_trip_id uuid, p_items jsonb) RETURNS void SET search_path = '' LANGUAGE plpgsql AS $$
DECLARE v_item jsonb; v_kind text;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) > 200 THEN RAISE EXCEPTION 'Bad request.' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.trips WHERE id = p_trip_id FOR UPDATE;      -- one writer per trip, so the count below holds
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item->>'kind';
    IF v_kind IS NULL THEN SELECT kind INTO v_kind FROM public.trip_items WHERE trip_id = p_trip_id AND item_key = v_item->>'id'; END IF;
    IF v_kind = 'stop' AND v_item ? 'lat' AND (jsonb_typeof(v_item->'lat') <> 'number' OR jsonb_typeof(v_item->'lon') <> 'number' OR jsonb_typeof(v_item->'mile') <> 'number') THEN
      RAISE EXCEPTION 'Bad request.' USING ERRCODE = '22023';
    END IF;
    PERFORM (v_item->>'arrived')::timestamptz;                      -- must be a time or empty
    INSERT INTO public.trip_items AS i (trip_id, item_key, kind, data) VALUES (p_trip_id, v_item->>'id', v_kind, v_item)
    ON CONFLICT (trip_id, item_key) DO UPDATE SET data = i.data || (EXCLUDED.data - 'kind');
  END LOOP;
  IF (SELECT count(*) FROM public.trip_items WHERE trip_id = p_trip_id) > 1000 THEN RAISE EXCEPTION 'This trip is full.' USING ERRCODE = '22023'; END IF;
END; $$;

-- Stops the view-only link may know about: no removed or skipped ones, and an added stop only once a later stop is marked.
CREATE FUNCTION app_private.visible_stops(p_trip_id uuid) RETURNS TABLE (item_key text, data jsonb) SET search_path = '' LANGUAGE sql STABLE AS $$
  SELECT s.item_key, s.data FROM public.trip_items s
  WHERE s.trip_id = p_trip_id AND s.kind = 'stop'
    AND coalesce(s.data->>'removed', 'false') <> 'true' AND coalesce(s.data->>'skipped', 'false') <> 'true'
    AND (coalesce(s.data->>'added', 'false') <> 'true' OR EXISTS (
      SELECT 1 FROM public.trip_items o WHERE o.trip_id = p_trip_id AND o.kind = 'stop' AND coalesce(o.data->>'removed', 'false') <> 'true'
        AND (o.data->>'arrived')::timestamptz > (s.data->>'arrived')::timestamptz)) $$;

CREATE FUNCTION public.create_trip(p_trip jsonb, p_items jsonb) RETURNS jsonb SECURITY DEFINER SET search_path = '' LANGUAGE plpgsql VOLATILE AS $$
DECLARE v_id uuid; v_edit text := app_private.new_token(); v_view text := app_private.new_token();
BEGIN
  -- A blunt daily cap while testing. A public launch needs a bot check in front of this.
  IF (SELECT count(*) FROM public.trips WHERE created_at > now() - interval '1 day') >= 50 THEN RAISE EXCEPTION 'Too many new trips today. Try again tomorrow.' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.trips (edit_token_hash, view_token_hash, details, public_route)
  VALUES (app_private.hash_token(v_edit), app_private.hash_token(v_view), p_trip - 'routePublic', p_trip->'routePublic') RETURNING id INTO v_id;
  PERFORM app_private.write_items(v_id, p_items);
  RETURN jsonb_build_object('edit_token', v_edit, 'view_token', v_view);
END; $$;

CREATE FUNCTION public.load_trip(p_token text) RETURNS jsonb SECURITY DEFINER SET search_path = '' LANGUAGE plpgsql STABLE AS $$
DECLARE v_trip public.trips; v_settings jsonb; v_items jsonb;
BEGIN
  SELECT * INTO v_trip FROM public.trips WHERE edit_token_hash = app_private.hash_token(p_token);
  IF FOUND THEN
    SELECT coalesce(jsonb_object_agg(item_key, data), '{}') INTO v_items FROM public.trip_items WHERE trip_id = v_trip.id;
    RETURN jsonb_build_object('role', 'edit', 'trip', v_trip.details || jsonb_build_object('routePublic', v_trip.public_route), 'items', v_items);
  END IF;
  SELECT * INTO v_trip FROM public.trips WHERE view_token_hash = app_private.hash_token(p_token);
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT data INTO v_settings FROM public.trip_items WHERE trip_id = v_trip.id AND item_key = 'settings';
  WITH stops AS (
    SELECT item_key, data, row_number() OVER (ORDER BY coalesce(data->>'end', 'false') = 'true', coalesce(data->>'start', 'false') <> 'true', (data->>'mile')::numeric) - 1 AS n
    FROM app_private.visible_stops(v_trip.id)
  ), shown AS (
    SELECT item_key, jsonb_strip_nulls(jsonb_build_object('id', item_key, 'kind', 'stop', 'order', n, 'town', coalesce(nullif(data->>'town', ''), 'A stop'),
      'lat', round((data->>'lat')::numeric, 2), 'lon', round((data->>'lon')::numeric, 2),
      'start', CASE WHEN data->>'start' = 'true' THEN true END, 'end', CASE WHEN data->>'end' = 'true' THEN true END,
      'arrived', data->>'arrived')) AS item FROM stops
    UNION ALL
    SELECT i.item_key, jsonb_strip_nulls(jsonb_build_object('id', i.item_key, 'kind', i.kind, 'at', i.data->>'at', 'stop', nullif(i.data->>'stop', ''), 'text', nullif(i.data->>'text', '')))
    FROM public.trip_items i WHERE i.trip_id = v_trip.id AND i.kind IN ('note', 'photo') AND coalesce(i.data->>'removed', 'false') <> 'true'
      AND (nullif(i.data->>'stop', '') IS NULL OR EXISTS (SELECT 1 FROM stops WHERE stops.item_key = i.data->>'stop'))
  ) SELECT coalesce(jsonb_object_agg(item_key, item), '{}') INTO v_items FROM shown;
  RETURN jsonb_build_object('role', 'view', 'items', v_items, 'trip', jsonb_build_object(
    'title', coalesce(nullif(v_settings->>'title', ''), v_trip.details->>'title'), 'routePublic', v_trip.public_route,
    'album', CASE WHEN v_settings->>'albumShared' = 'true' THEN coalesce(v_settings->>'album', '') ELSE '' END));
END; $$;

CREATE FUNCTION public.save_items(p_token text, p_items jsonb) RETURNS void SECURITY DEFINER SET search_path = '' LANGUAGE plpgsql VOLATILE AS $$
BEGIN PERFORM app_private.write_items(app_private.edit_trip_id(p_token), p_items); END; $$;

CREATE FUNCTION public.save_photo(p_token text, p_item jsonb, p_image text) RETURNS void SECURITY DEFINER SET search_path = '' LANGUAGE plpgsql VOLATILE AS $$
DECLARE v_id uuid := app_private.edit_trip_id(p_token);
BEGIN
  IF p_item->>'kind' IS DISTINCT FROM 'photo' THEN RAISE EXCEPTION 'Bad request.' USING ERRCODE = '22023'; END IF;
  PERFORM app_private.write_items(v_id, jsonb_build_array(p_item));
  INSERT INTO public.trip_photos (trip_id, item_key, image) VALUES (v_id, p_item->>'id', p_image)
  ON CONFLICT (trip_id, item_key) DO UPDATE SET image = EXCLUDED.image;
  IF (SELECT count(*) FROM public.trip_photos WHERE trip_id = v_id) > 200 THEN RAISE EXCEPTION 'This trip has reached 200 pictures.' USING ERRCODE = '22023'; END IF;
END; $$;

CREATE FUNCTION public.get_photo(p_token text, p_item_key text) RETURNS text SECURITY DEFINER SET search_path = '' LANGUAGE plpgsql STABLE AS $$
DECLARE v_id uuid; v_is_view boolean := false; v_item jsonb;
BEGIN
  SELECT id INTO v_id FROM public.trips WHERE edit_token_hash = app_private.hash_token(p_token);
  IF v_id IS NULL THEN SELECT id, true INTO v_id, v_is_view FROM public.trips WHERE view_token_hash = app_private.hash_token(p_token); END IF;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  SELECT data INTO v_item FROM public.trip_items WHERE trip_id = v_id AND item_key = p_item_key AND kind = 'photo';
  IF v_item IS NULL OR v_item->>'removed' = 'true' THEN RETURN NULL; END IF;
  IF v_is_view AND nullif(v_item->>'stop', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app_private.visible_stops(v_id) s WHERE s.item_key = v_item->>'stop') THEN RETURN NULL; END IF;
  RETURN (SELECT image FROM public.trip_photos WHERE trip_id = v_id AND item_key = p_item_key);
END; $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.create_trip(jsonb, jsonb), public.load_trip(text), public.save_items(text, jsonb), public.save_photo(text, jsonb, text), public.get_photo(text, text) FROM authenticated, public;
GRANT EXECUTE ON FUNCTION public.create_trip(jsonb, jsonb), public.load_trip(text), public.save_items(text, jsonb), public.save_photo(text, jsonb, text), public.get_photo(text, text) TO anon;
