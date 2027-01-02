# HANDOFF: Family Trips

**State, 2027-01-01:** online sharing is on. Saved in its own Supabase project (`family-trips`), hosted on GitHub Pages. Tested with two phone-size browsers on the real database.

**The test that matters:** can a family member set up their own trip without help?

## Next step
The first couple sets up a trip on their own phones without help. Write down every place they get stuck, then fix those before anyone else tries it.

## Not tested
- Real iPhones and Android phones (including location while driving), and iPhone HEIC pictures.
- Trips outside the United States, routes over about 900 miles, trips crossing the date line.

## Known limits
- The national sights list (`sights/`, made by `tools/build_sights.py` from OpenStreetMap) is a list of names and places, not reviews. Phones keep the list once loaded, so a new version needs a new cache name in `finder.js`.
- A round trip is two trips that point at each other (`settings.other`). Family gets only the other view-only link. Once the end of the way there is marked, its link opens on the way back (`onBack` in `app.js`), and the way there is a dropdown under it (`thereBox`). `&stay=1` in the address opens the way there on its own page.
- **Trip recap** (`recap.js`) records a video on the phone in real time, about as long as the video itself (under 4 minutes for 22 stops and 35 pictures). It uses only what the view-only link may see, plus the first 6 seconds of each video on a stop. At most 80 pictures. It has no sound, and album or Drive videos are not in it. The map is drawn from `states.js` (lower 48, made by `tools/build_states.py`). Past weather comes from Open-Meteo, asked by town to 0.1 degree; it is free for non-commercial use only. Older Android browsers may save it as `.webm`, which iPhones may not play.
- **Videos on stops** (`film.js`, `addMedia` in `app.js`): many pictures and videos can be picked at once. Each video is re-recorded on the phone as it plays (first 60 seconds, up to 720p), which drops hidden data such as location, then sent in the background after its still picture. Files sit in the private `clips` bucket; only the `clip` edge function reaches it, after `clip_for()` checks the link. Limits: 25 MB each, about 60 per trip, 900 MB in all (the free plan holds 1 GB). Removing a video from a stop hides it but does not free its space.
- The chat (`interview.js`) has set questions and no AI. Dates typed in the chat are in the phone's time zone; on the trip page they are local to the stop once its forecast has loaded.
- Pictures put in a linked Drive folder don't show on the page.
- Gas, food and rest stops are as good as OpenStreetMap: hours and restrooms can be wrong. The side of the road is for the trip out only.
- Weather covers the stops, not the road between them, and only the U.S.
- A stop added during the trip doesn't redraw the road. **Try a different route** does (`tryout.js` for the page, `reroute.js` for the logic, `save_route` in the database). The trial stays on one phone until Use this route. Going back to the old road works on that phone only, and only until the next place is marked.
- The route service doesn't know about closed roads or snow. The page says so.
- The "other ways" come from `cities.js` (185 U.S. cities, made by `tools/build_cities.py`), so outside the U.S. only the quickest way shows.
- **Mark where we are** adds a stop with `pass: true` and `hours: 0`, so it takes pictures and notes. Then **Where is this?** lists named places around the spot (`placesAt`, from OpenStreetMap through Photon, asked with the spot rounded to about 200 feet). Older marks are notes ("We are near ...") and still count.
- Marking a stop asks first when the phone is more than 15 miles away, or when nobody could have driven there yet.
- Suggested stops are the best gas and food exit within 18 miles of the mark, from OpenStreetMap. Where none is close, it is a spot on the road.
- A trip can't be deleted yet.
- The leaving day can be changed until the trip starts (`settings.depart` wins over the trip's own). Changing it clears the frozen plan.
- `Directions` opens Google Maps until someone taps Waze or Apple Maps under Change this stop, then it remembers.
- A half-finished chat is kept on that phone only (`family-trips-talk`), and Back undoes one answer. The self-made form keeps its first four boxes, not changes to its stops.
- Left out on purpose: accounts, payments, ratings.
