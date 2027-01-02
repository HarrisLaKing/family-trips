# Family Trips

A web page where a family types where they start and end, gets the road and suggested stops, and keeps the plan beside what really happened. No accounts.

## Try it
```
python3 -m http.server 8296 --bind 127.0.0.1
```
Open http://127.0.0.1:8296. To try it on phones it needs an https address (any free static host works; there is nothing to build).

## Two ways to save (`storage` in `config.js`)
- **`phone`**: the trip is saved in that one browser. Its links don't open on other phones, and clearing the browser's data erases it.
- **`online`** (now): a trip opens on any phone with its edit link or view-only link. The free plan pauses after a week without use; open the project in Supabase to wake it. To set up your own copy:
  1. Make a new project just for this. Never reuse one that holds other data.
  2. Run the files in `supabase/migrations` in order.
  3. Run Supabase's Security Advisor. It will flag the five public functions as callable by anyone. That is the design: each needs a link token. Anything else it flags needs fixing.
  4. Put the project address and **publishable** key in `config.js` and set `storage: 'online'`. Never the service key.
  5. Try two trips on two phones before anyone else uses it.

## What the view-only link shows
Towns, a rounded route, real arrival times, notes and pictures. It never gets planned times, overnight plans, stop details or skipped stops. For each stop, the people on the trip can switch between nothing, the town (the default) and the exact spot with its name. An added stop stays hidden until it is reached, unless they choose otherwise. Any note or picture can be hidden too. The rules are in `forView()` (`core.js`) and `load_trip` (SQL). **Change both together.**
What someone writes in a note, or what a picture shows, is not checked.

## Gas, food and rest stops
The lists in `data/` cover the whole U.S. and come from OpenStreetMap. The page loads only the pieces near the road, matches them to the route on the phone, and keeps them for when there is no signal. A person's location is never sent. Only the edit link has this.
Rest stops show within 1.5 miles of the road, the rest within 10. "On your side" is worked out from which way traffic runs beside the rest stop, for the trip out. To refresh the lists, follow the note at the top of `tools/build_places.py`, then change the cache name `family-places-1` in `finder.js` so phones load the new ones.

A trip can also carry its own must-see places, stop details, phone numbers and Drive folder links. They are saved with the trip, never in this repo, and only the edit link gets them.

## Weather
Forecasts and warnings come from the U.S. National Weather Service (free, U.S. only, about 6 days ahead), asked about each stop rounded to two decimals. The edit link shows weather for when they should arrive. The view-only link shows weather now, so it gives no planned times away. It covers the stops, not the road between them.

## Pictures
**Add pictures or videos** takes several at once and saves small redrawn copies, which drops hidden data such as location. A video keeps its first 60 seconds. Full-size photos and videos stay in the family's own album, which the page only links to.

## Before any public or paid launch
The map services in `config.js` are free public ones, fine for a small test only.
- **Map pictures:** OpenStreetMap's own servers → a paid or self-hosted map host.
- **Routes:** OSRM's demo server → a paid routing service or our own.
- **Suggestions:** Photon's public server → a paid one or our own.
- Change the matching addresses in the security line of `index.html`.
- Add a bot check to trip creation, move pictures to file storage, add a way to delete a trip, and write a privacy page.

## Tests
```
node --test tests/core.test.mjs
PLAYWRIGHT=<path to playwright-core> CHROMIUM=<path to chromium> node tests/browser.mjs
```
The browser test makes a few real requests to the map services. Its online half uses a stand-in server. `tests/real.mjs` (same settings) runs two phones and break-in checks against the real database, and leaves two made-up trips there.

Leaflet 1.9.4 (BSD-2-Clause) is in `vendor/`. Map data and the lists in `data/` © OpenStreetMap contributors, under the Open Database License (https://www.openstreetmap.org/copyright).
