-- Lets the edit link swap the road of a trip that is already made, together with the stops that move with it, all or nothing.
-- p_was is the length of the road the phone was looking at. If another phone changed the road since, nothing is saved.
-- rollback: DROP FUNCTION public.save_route(text, numeric, jsonb, jsonb);
CREATE FUNCTION public.save_route(p_token text, p_was numeric, p_trip jsonb, p_items jsonb) RETURNS void SECURITY DEFINER SET search_path = '' LANGUAGE plpgsql VOLATILE AS $$
DECLARE v_id uuid := app_private.edit_trip_id(p_token); v_miles numeric;
BEGIN
  IF jsonb_typeof(p_trip->'route') IS DISTINCT FROM 'array' OR jsonb_typeof(p_trip->'routePublic') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_trip->'miles') IS DISTINCT FROM 'number' OR jsonb_typeof(p_trip->'mph') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Bad request.' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(p_trip->'route') NOT BETWEEN 2 AND 5000 OR jsonb_array_length(p_trip->'routePublic') NOT BETWEEN 1 AND 5000
    OR (p_trip->>'miles')::numeric <= 0 OR (p_trip->>'mph')::numeric NOT BETWEEN 5 AND 90 THEN RAISE EXCEPTION 'Bad request.' USING ERRCODE = '22023'; END IF;
  SELECT (details->>'miles')::numeric INTO v_miles FROM public.trips WHERE id = v_id FOR UPDATE;
  IF p_was IS NULL OR abs(v_miles - p_was) > 0.01 THEN RAISE EXCEPTION 'The route was changed on another phone. Close this and look at the new one first.' USING ERRCODE = '22023'; END IF;
  UPDATE public.trips SET details = details || jsonb_build_object('route', p_trip->'route', 'miles', p_trip->'miles', 'mph', p_trip->'mph'), public_route = p_trip->'routePublic' WHERE id = v_id;
  PERFORM app_private.write_items(v_id, p_items);
END; $$;
REVOKE EXECUTE ON FUNCTION public.save_route(text, numeric, jsonb, jsonb) FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.save_route(text, numeric, jsonb, jsonb) TO anon;
