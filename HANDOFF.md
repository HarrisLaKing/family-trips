# HANDOFF: Family Trips

**State, 2026-12-28:** online sharing is on. Saved in its own Supabase project (`family-trips`), hosted on GitHub Pages. Tested with two phone-size browsers on the real database.

**The test that matters:** can a family member set up their own trip without help?

## Next step
The first couple sets up a trip on their own phones without help. Write down every place they get stuck, then fix those before anyone else tries it.

## Not tested
- Real iPhones and Android phones (including location while driving), and iPhone HEIC pictures.
- Trips outside the United States, routes over about 900 miles, trips crossing the date line.

## Known limits
- The national sights list (`sights/`, made by `tools/build_sights.py` from OpenStreetMap) is a list of names and places, not reviews. Until that folder is published the chat says the list did not load and goes on without it. Phones keep the list once loaded, so a new version needs a new cache name in `finder.js`.
- A round trip is two trips that point at each other (`settings.other`). Family gets only the other view-only link.
- The chat (`interview.js`) has set questions and no AI. Dates typed in the chat are in the phone's time zone; on the trip page they are local to the stop once its forecast has loaded.
- Pictures put in a linked Drive folder don't show on the page.
- Gas, food and rest stops are as good as OpenStreetMap: hours and restrooms can be wrong. The side of the road is for the trip out only.
- Weather covers the stops, not the road between them, and only the U.S.
- A stop added during the trip doesn't redraw the road.
- Suggested stops are a town near the 4-hour mark, not a checked rest stop or gas station.
- A trip can't be deleted yet.
- Left out on purpose: accounts, payments, ratings.
