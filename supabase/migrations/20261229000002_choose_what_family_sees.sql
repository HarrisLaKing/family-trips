-- Each stop can say what the view-only link gets (share): 'hide' nothing, 'town' the town, 'exact' its name and exact spot.
-- With no choice made: the town, and an added stop only once it is reached. Notes and pictures can be hidden one by one (hide).
-- Same names and arguments as before, so the existing grants stay in place.
CREATE OR REPLACE FUNCTION app_private.visible_stops(p_trip_id uuid) RETURNS TABLE (item_key text, data jsonb) SET search_path = '' LANGUAGE sql STABLE AS $$
  SELECT s.item_key, s.data FROM public.trip_items s
  WHERE s.trip_id = p_trip_id AND s.kind = 'stop'
    AND coalesce(s.data->>'removed', 'false') <> 'true' AND coalesce(s.data->>'skipped', 'false') <> 'true'
    AND coalesce(s.data->>'share', '') <> 'hide'
    AND (coalesce(s.data->>'added', 'false') <> 'true' OR nullif(s.data->>'arrived', '') IS NOT NULL OR coalesce(s.data->>'share', '') IN ('town', 'exact')) $$;

CREATE OR REPLACE FUNCTION public.load_trip(p_token text) RETURNS jsonb SECURITY DEFINER SET search_path = '' LANGUAGE plpgsql STABLE AS $$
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
      'name', CASE WHEN data->>'share' = 'exact' THEN data->>'name' END,
      'lat', round((data->>'lat')::numeric, CASE WHEN data->>'share' = 'exact' THEN 5 ELSE 2 END), 'lon', round((data->>'lon')::numeric, CASE WHEN data->>'share' = 'exact' THEN 5 ELSE 2 END),
      'start', CASE WHEN data->>'start' = 'true' THEN true END, 'end', CASE WHEN data->>'end' = 'true' THEN true END,
      'arrived', data->>'arrived')) AS item FROM stops
    UNION ALL
    SELECT i.item_key, jsonb_strip_nulls(jsonb_build_object('id', i.item_key, 'kind', i.kind, 'at', i.data->>'at', 'stop', nullif(i.data->>'stop', ''), 'text', nullif(i.data->>'text', '')))
    FROM public.trip_items i WHERE i.trip_id = v_trip.id AND i.kind IN ('note', 'photo') AND coalesce(i.data->>'removed', 'false') <> 'true' AND coalesce(i.data->>'hide', 'false') <> 'true'
      AND (nullif(i.data->>'stop', '') IS NULL OR EXISTS (SELECT 1 FROM stops WHERE stops.item_key = i.data->>'stop'))
  ) SELECT coalesce(jsonb_object_agg(item_key, item), '{}') INTO v_items FROM shown;
  RETURN jsonb_build_object('role', 'view', 'items', v_items, 'trip', jsonb_build_object(
    'title', coalesce(nullif(v_settings->>'title', ''), v_trip.details->>'title'), 'routePublic', v_trip.public_route,
    'album', CASE WHEN v_settings->>'albumShared' = 'true' THEN coalesce(v_settings->>'album', '') ELSE '' END));
END; $$;

CREATE OR REPLACE FUNCTION public.get_photo(p_token text, p_item_key text) RETURNS text SECURITY DEFINER SET search_path = '' LANGUAGE plpgsql STABLE AS $$
DECLARE v_id uuid; v_is_view boolean := false; v_item jsonb;
BEGIN
  SELECT id INTO v_id FROM public.trips WHERE edit_token_hash = app_private.hash_token(p_token);
  IF v_id IS NULL THEN SELECT id, true INTO v_id, v_is_view FROM public.trips WHERE view_token_hash = app_private.hash_token(p_token); END IF;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  SELECT data INTO v_item FROM public.trip_items WHERE trip_id = v_id AND item_key = p_item_key AND kind = 'photo';
  IF v_item IS NULL OR v_item->>'removed' = 'true' THEN RETURN NULL; END IF;
  IF v_is_view AND v_item->>'hide' = 'true' THEN RETURN NULL; END IF;
  IF v_is_view AND nullif(v_item->>'stop', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app_private.visible_stops(v_id) s WHERE s.item_key = v_item->>'stop') THEN RETURN NULL; END IF;
  RETURN (SELECT image FROM public.trip_photos WHERE trip_id = v_id AND item_key = p_item_key);
END; $$;
