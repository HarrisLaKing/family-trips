-- Locks every table. RLS on with zero policies means deny-all, on purpose:
-- the only way in is the five functions in the next migration.
-- rollback: ALTER TABLE public.trips DISABLE ROW LEVEL SECURITY; (same for trip_items, trip_photos)
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trips, public.trip_items, public.trip_photos FROM anon, authenticated, public;
