# HANDOFF: Family Trips

**State, 2026-12-28:** online sharing is on. Saved in its own Supabase project (`family-trips`), hosted on GitHub Pages. Tested with two phone-size browsers on the real database.

**The test that matters:** can a family member set up their own trip without help?

## Next step
The first couple sets up a trip on their own phones without help. Write down every place they get stuck, then fix those before anyone else tries it.

## Not tested
- Real iPhones and Android phones, and iPhone HEIC pictures.
- Trips outside the United States, routes over about 900 miles, trips crossing the date line.

## Known limits
- A stop added during the trip doesn't redraw the road.
- Times show in the phone's time zone, not the stop's.
- Suggested stops are a town near the 4-hour mark, not a checked rest stop or gas station.
- A trip can't be deleted yet.
- Left out on purpose: accounts, payments, ratings, gas and food filters.
