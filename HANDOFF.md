# HANDOFF: Family Trips

**State, 2026-12-28:** online sharing is on. Saved in its own Supabase project (`family-trips`), hosted on GitHub Pages. Tested with two phone-size browsers on the real database.

**The test that matters:** can a family member set up their own trip without help?

## Next step
The first couple sets up a trip on their own phones without help. Write down every place they get stuck, then fix those before anyone else tries it.

## Not tested
- Real iPhones and Android phones (including location while driving), and iPhone HEIC pictures.
- Trips outside the United States, routes over about 900 miles, trips crossing the date line.

## Known limits
- Must-see places show only on a trip that has them saved (`sights` in a settings item). There is no national list yet, and no screen to add them.
- Pictures put in a linked Drive folder don't show on the page.
- Gas, food and rest stops are as good as OpenStreetMap: hours and restrooms can be wrong. The side of the road is for the trip out only.
- Weather covers the stops, not the road between them, and only the U.S.
- A stop added during the trip doesn't redraw the road.
- Suggested stops are a town near the 4-hour mark, not a checked rest stop or gas station.
- A trip can't be deleted yet.
- Left out on purpose: accounts, payments, ratings.
