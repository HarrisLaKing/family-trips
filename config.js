// Every outside service lives here, so a real launch changes this file only (plus the matching line in index.html's security rule).
// The three map services below are fine for a small family test. They are NOT for a public or paid product. See README.
export default {
  storage: 'online',                      // 'phone' = saved on this phone only. 'online' = Supabase, shared between people.
  supabase: { url: 'https://cgjpgjubsydzqzttvkqb.supabase.co', key: 'sb_publishable_WvYoOf6gopEkLfnW5HM29g_g3BzqBfN' },         // the project address and its publishable key (never the service key)
  search: 'https://photon.komoot.io',     // place suggestions
  router: 'https://router.project-osrm.org/route/v1/driving/',
  weather: 'https://api.weather.gov',      // forecasts, U.S. only. Free, from the National Weather Service
  tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  credit: '© OpenStreetMap contributors',
  driveHours: 4                           // suggest a stop about this often
};
