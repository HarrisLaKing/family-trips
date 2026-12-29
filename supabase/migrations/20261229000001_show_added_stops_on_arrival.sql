-- Stops the view-only link may know about: no removed or skipped ones, and an added stop as soon as it is marked as reached.
CREATE OR REPLACE FUNCTION app_private.visible_stops(p_trip_id uuid) RETURNS TABLE (item_key text, data jsonb) SET search_path = '' LANGUAGE sql STABLE AS $$
  SELECT s.item_key, s.data FROM public.trip_items s
  WHERE s.trip_id = p_trip_id AND s.kind = 'stop'
    AND coalesce(s.data->>'removed', 'false') <> 'true' AND coalesce(s.data->>'skipped', 'false') <> 'true'
    AND (coalesce(s.data->>'added', 'false') <> 'true' OR nullif(s.data->>'arrived', '') IS NOT NULL) $$;
