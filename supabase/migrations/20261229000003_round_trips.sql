-- A round trip is two trips that point at each other (settings.other). The view-only link gets the other one's view-only link, never its edit link.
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
    'album', CASE WHEN v_settings->>'albumShared' = 'true' THEN coalesce(v_settings->>'album', '') ELSE '' END)
    || CASE WHEN nullif(v_settings->'other'->>'view', '') IS NOT NULL THEN jsonb_build_object('other', jsonb_build_object('view', v_settings->'other'->>'view', 'dir', v_settings->'other'->>'dir')) ELSE '{}'::jsonb END);
END; $$;
