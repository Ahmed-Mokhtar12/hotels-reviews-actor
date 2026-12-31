# Changelog

## 0.21 – not published yet
- **New first field `hotelPages`: the link of the hotel's own website, with its city next to it.** The hotel is found on Google first and read on every selected site. `hotels` works as before.
- **No proof, no reading.** The website button of the hotel on Google must lead to the pasted page and the city must fit; when several hotels share the website, the name differs or the city is unclear, the page's street or coordinates must agree as well. Otherwise nothing is read or charged, and the hotels that may be meant come back in `suggestions` as links to paste.
- **Clear answers:** `HOTEL_NOT_FOUND` ("We could not find this hotel. Try its name and city ..."), `NOT_ENOUGH_INFO`, `CITY_DOES_NOT_FIT`, `SEVERAL_HOTELS_FIT`, `HOTEL_NOT_PROVEN`, `COULD_NOT_CHECK` (a site was down: says nothing about the hotel).
- **Proven links are saved** in the customer's account (store `hotels-reviews-links`) and looked at again after 30 days or when a site shows another name. Column `fix` corrects one site (`booking:263509`, `agoda:none`); `forgetSavedLinks` searches again.
- **50 free hotel searches a day per customer** (store `hotels-reviews-free-lookups`), for `hotelPages` and `matchOnly`. Searches whose reviews were read do not count.
- A review-site link in `hotelPages` reads that site only, and the run says so before it reads (`ONE_SITE_ONLY`).
- Links that hold only a hotel code (IHG, Best Western) are searched by brand and town and proven by the code. A city typed in Japanese letters, the address in the page's text, and an old address behind Google's button that leads to the pasted page are understood.
- New free row `hotelFound`: name and address of the hotel a link belongs to.

## 0.20 – not published yet (beta)
- **Trip.com: the whole list.** The site folds away reviews it calls repeated; most are real ones. They are read now: 292 instead of 142 for one hotel, 762 instead of 675 for another.
- Trip.com sometimes answers "no reviews" for a hotel that has them (31 Dec: 0 instead of more than 100). An empty answer is now asked again up to three times, and marked partial when reviews are announced but none come.
- **Agoda: new reviews in every language.** Agoda lists all English reviews first, then the other languages. With `sinceDate` or `onlyNew` the other languages were missed; now they are read too and come newest first. The list is also asked for in a way that is answered live: the old way came from Agoda's cache, days behind.
- Agoda with a date: hotels with many reviews in other languages are now read language by language (Agoda's own language filter), others in order with long blocks of old reviews jumped over. Quick repeats without cookies, the datacenter proxy only for two of the last tries (it often hung for 35 s), 500 ms between two calls instead of 800.
- Switch back per site without new code: environment variable `OLD_WAY` of the Actor version (`agoda`, `tripcom` or both) and a new build, or the hidden input `oldWay` for one run.
- After some 250 calls from one address Agoda gives page 1 in place of every later page, for at least 5 minutes. Taken for real, that hid new reviews. It is now recognised: calls get slower (1 s apart) and, with a date, page 1 of every language is read instead, which holds the last weeks. What stays out of reach is named in `partialReason`. The same check catches answers where one source is missing. Live 0.8.19 has this weakness in long runs.
- When Agoda refuses 20 connections in a row, the hotel ends there with what was read and is marked partial (`agoda_stopped_answering`). Before, one hotel could go on for 15 minutes.
- **`onlyNew` waits longer for late reviews**: 30 days instead of 3 (Google 6, because it gives only "2 weeks ago"). A site sometimes shows a review weeks after its date.
- **New: `includeUpdates`.** With `onlyNew`, a delivered review comes once more when the hotel has replied since, or its text or rating changed (`changeType: updated`, `changedFields`). Free of charge. The digest counts them.
- New fields: `changeType`, `changedFields`, `datePrecision` (`estimated` when Google says only "2 weeks ago").
- hotel.de links are read as HRS (same hotels and reviews).

## 0.19 – 28 December 2026
- **One result, one hotel.** Country, state, city, street and coordinates that the sites give are compared before anything is read. A site that has another hotel of the same name is left out. "Gulf Hotel Bahrain" no longer brings the "Jumeirah Gulf of Bahrain".
- **It asks instead of guessing.** When a name fits several hotels ("Hampton Inn Springfield", two branches of a chain in one town), nothing is read or charged. The free row `SEVERAL_HOTELS_FIT` lists the choices as lines to paste. Some short names that were read before now get this question: add the state or the district once.
- **States and countries are understood**: "Hampton Inn Springfield, Ohio", "... Springfield OH", "Novotel Newcastle, Australia".
- **Free check:** `matchOnly` shows the hotels found on each site and reads no reviews (up to 25 lines per run).
- **Your own code** in front of a line (`HOTEL-17 | name`) comes back as `yourCode`.
- New summary fields: `matchedCity`, `matchedState`, `matchedCountry`, `matchedAddress`, `distanceKm`, `matchEvidence`.

## 0.18 – 28 December 2026
- **Mistakes are caught before they cost.** Links without `https://`, quotes and `Booking.com: 263509` are understood. Restaurant, search and share links get a free row that says what to paste (a TripAdvisor restaurant link used to return paid reviews). Unknown field names (`maxReviews`, `hotel`), unreadable dates and impossible ranges stop the run at once with the fix. `languages` takes names ("English") as well as codes.
- **One clear answer for a hotel that is not found**, with the closest names (`suggestions`), instead of up to 20 notes. A suggestion is never read by itself.
- **The run says what it does.** At the start: the most reviews and dollars it can reach. Then the progress, and at the end what came out and what needs fixing.
- **Right days.** Dates that a site gives without a time (stay dates on Agoda and Jalan, reply dates on Trip.com and others) came one day early.
- **TripAdvisor machine translations** are in `textTranslated`, no longer in `text` as if the guest had written them. Text filters, digest and AI summary read both.
- **Names off means off:** no link to the reviewer's Google profile, no guest photos, no name in the hotel's reply where it can be recognised.
- No HTML codes, tags or control characters in texts; no place numbers in `reviewerCountry`; Booking.com's own language codes are normal ones now (`xb` is `pt`).
- Text from reviews can no longer trigger mentions or links in Slack.
- A daily check of all 19 sites that says by itself what is broken.

## 0.17 – 2026-12-28
- **Reviews in a table of their own.** The default dataset holds review rows only. Summary, AI summary and error rows moved to a second dataset (`summaries`), linked in the run's Output. If you read `hotelSummary` or `error` rows from the default dataset, read them there now. Review rows carry `input`, the line of your list they came from.
- **Never charged twice.** A run that Apify moves to another server goes on where it was: finished sites are not read again and saved reviews are not saved or charged again. A hotel given twice (name and link) is read and charged once (`SAME_HOTEL_ALREADY_READ`). Parallel hotels can no longer pass the customer's limit together.
- **Only new reviews: nothing lost.** With more new reviews than the limit, or a page that failed, the rest was skipped for good; now the next run fetches it. Sites that do not list strictly newest first (TripAdvisor, Rakuten, Trip.com) are read until a full page holds nothing new. The first run is the starting point.
- **Limits are shown.** A hotel cut by the run's limit is `partial` (`run_limit_reached`); hotels and sites not reached get a free `NOT_READ_LIMIT_REACHED` row. The digest names the sites that were not fully read.
- With filters, reading stops as soon as enough reviews match. When Agoda has few Booking.com reviews, its own fill the limit.
- Google short links and English Jalan links in one `onlyNew` task no longer share one memory.
- Built from the lock file; tests run the whole Actor against a fake site.

## 0.16 – 2026-12-28
- **More hotels found by name.** Google's list of hotels is now opened hotel by hotel and checked against the typed address words; a hotel listed under a longer name of the same owner ("Scandic Victoria" for "Victoria Hotel Oslo") is found when at least three sites agree (shown with lower `matchConfidence` and `..._listed_as` in `matchVia`). City names are tried in English and in the local language.
- Name tails are understood: stars ("SPA***S"), owners ("by LOTTE HOTELS"), "Hotel & Apartments", "All Inclusive".
- **Fewer wrong hotels.** Fixed: the other city of a two-city name ("Hotel Milano Rome", "Hotel Venezia Trieste"), an apartment block with a bare common name ("Astoria" in Budapest), a hotel that shares only the street word ("NH Buenos Aires Tango" for "Tango de Mayo Hotel"), the hotel next door that Google links to ("Haymarket Hotel" for "Meininger Hotel Edinburgh Haymarket"), the residences beside a hotel.
- Booking.com: up to 5 sessions with a growing pause before a hotel is reported as blocked.

## 0.15 – 2026-12-24
- **Hotels abroad with your city in their name.** "Palace Hotel Tokyo" no longer brings the "Hotel Tokyo Palace" in Jaisalmer, India, and "Palace Hotel London" no longer brings the "Hotel London Palace" in Montevideo.
- With two cities in the name ("Hotel Milano Rome"), the last one is the place. "Le Touquet-Paris-Plage" is not Paris.
- A hotel is not taken for another one of its brand because of the street it stands in ("ibis Styles London Gloucester Road" for "ibis Styles London Kensington").
- **Free offer for invited accounts.** Reviews are not charged for accounts on the owner's list, up to a number of reviews and an end date. Everyone else is charged as before.
- The run that reaches the limit stops there and is not charged (free row `FREE_OFFER_USED_UP`). Later runs, and runs after the end date, are charged at the normal price and say so in the log.

## 0.14 – 2026-12-23
- **City always checked.** A hotel whose name exists in several cities ("Gevora Hotel", "Hotel Bristol", "Central Hotel") is accepted only when the site lists it in the right city.
- An airport hotel is no longer mixed up with the city hotel of the same brand. "High St." and "High Street" are the same.
- **Less memory.** Large runs use about a third of the memory they did; default memory is now 1 GB.
- A hostel is no longer taken for a hotel with the same name ("Hostel The Dublin Central" for "Central Hotel Dublin").
- British and American spelling count as the same word in hotel names (Centre/Center, Harbour/Harbor, Theatre/Theater).

## 0.13 – 2026-12-22
Reliability round, tested on more than 70 hotels in 30 countries.
- **Wrong hotels rejected.** Matching now also uses coordinates (Google, Booking.com, Expedia), the hotel's address, sister-hotel words (budget, express, bay, garden) and the city, so "Rixos Premium Belek" no longer returns Rixos Premium Alamein and "ibis budget" no longer returns "ibis".
- **More hotels found.** Local city names (Wien, München, Warszawa), brand tails ("by IHG", "A Fairmont Hotel"), renamed hotels, joined names ("Al Dau" / "ALDAU"). When Google shows a list instead of one hotel, or knows the hotel only by its street, the hotel is still found.
- **No more early stops.** TripAdvisor stopped on a short page and TopHotels stopped at 50 reviews; both now read to the end. If a site gives clearly fewer reviews than it announces, the summary row says so (`<site>_gave_X_of_Y`).
- **Faster.** Reviews are saved in batches: the same 20-hotel run went from about 11 to 4–7 minutes, a 10,000-review run from 15.5 to 3.7 minutes.
- **Agoda empty answers.** Agoda answers about half of all calls with an empty page, in waves. The actor now asks again for up to about 2 minutes, and never passes older reviews off as the latest when the newest page is missing.
- Ostrovok totals count only Ostrovok's own reviews. A dropped connection is asked once more.

## 0.12 – 2026-12-21
- **New: HRS (Germany).** Guest reviews from the HRS hotel page (about the last 2 years): overall /10, up to 12 category scores, likes / dislikes, hotel replies, recommend yes/no, business or leisure. Input `hrs:<id>` or an hrs.de hotel URL.
- **New: TopHotels (Russia).** All reviews newest first: score /5 with accommodation / service / food, recommend, trip month and type, confirmed stay, review kind. Optional `tophotelsFullText` reads each review's full text and pros / cons.
- **New: Votpusk (Russia).** All reviews newest first: score /10 with up to 8 category scores, pros / cons, room, nights.
- **Orbitz, Wotif (incl. wotif.com.au), Travelocity, ebookers, CheapTickets links** are read from the shared Expedia review base; rows carry the new `inputSite` field.
- **Hotels.com `/ho<id>/` links now work:** matched to Expedia by the hotel name in the link (strict: same city, score ≥ 0.7), or exactly with `?expediaPropertyId=<id>`.
- New optional review fields: `recommend`, `stayVerified`, `tripMonth`, `reviewKind`, `inputSite` (null where a site does not give them).
- obnovlenie.ru checked: it hosts tour-agency trip reviews, not hotel reviews, so it is not a channel.

## 0.11 – 2026-12-18
- **Rakuten Travel and Jalan by hotel name.** For a hotel in Japan, an English name ("Hilton Osaka") now finds the hotel on Rakuten Travel and Jalan too, using the partner offers Google shows to Japanese visitors. Only used when Google opened the same hotel and one id is clearly the hotel's. Live: Hilton Osaka (Rakuten 1215, Jalan 328881) and Hotel Gracery Shinjuku (Rakuten 147436, Jalan 309286), both correct.
- **Traveloka by name (when Google lists it).** Same route; Google shows a Traveloka offer only for some Japanese hotels and not every time, so Traveloka still mostly needs its URL or `traveloka:<id>`. Traveloka has no public hotel search (its pages are behind a bot wall).
- Hotels outside Japan: Rakuten/Jalan are skipped quietly (no extra requests).

## 0.10 – 2026-12-18
- **Booking.com, full feed from any Booking.com link or hotel name.** Normal hotel URLs (booking.com/hotel/<cc>/<name>.html) and hotel names now find the hotel with Booking.com's own search and read all its reviews directly (e.g. Atlantis The Palm: 18,484 reviews instead of the 2,594 Agoda shows). The Agoda pool is only a fallback.
- **New: all hotels in a place.** `searchLocation` (+ `maxHotels`, `onlyHotels`, `minHotelReviews`) lists a city or area's hotels and reads each on every selected site.
- **New filters:** `untilDate` (date range), `travelerTypes`, `onlyWithText`, `onlyWithHotelReply`, `excludeKeywords`.
- **Richer rows:** new `nights`, `photos` (guest photo URLs) and `tags` fields. Booking.com: stay dates, nights, photos. Expedia/Hotels.com/Vrbo: stay month and nights, themes, photos. TripAdvisor: photos, hometown. Google: original text and English translation separated, hotel highlights.
- **Richer summary rows:** hotel category scores (`subRatings`) and average for Booking.com and Expedia; total review count and average for Google; hotel name for `booking:<id>` inputs.
- Auto-match: Google search retried without brand tails ("by IHG", "Vignette Collection") so more hotels match.

## 0.9.1 – 2026-12-16
- Store listing refresh: new README (quick start, 5 ready-made inputs, screenshots, pricing examples), input form grouped into Basic / Filters / Monitoring / AI summary / Advanced, clearer field help.
- Default input now shows auto-match: a hotel name + an Agoda id, 10 reviews each (runs in under a minute).
- Summary rows: new `avgRating10Returned` (average /10 of the reviews returned). Review rows always carry `hotelName` (Agoda rows were empty).
- Dataset view "Hotel summaries" renamed "Per-channel overview".

## 0.8.6 – 2026-12-16
- New channel: **Traveloka** (Indonesia, Thailand, Vietnam, Malaysia, Singapore, Philippines): all written reviews, newest first, original text plus English translation, ratings /10 with five category scores, travel purpose, hotel replies, likes. Input `traveloka:<id>` or a traveloka.com hotel URL. Residential proxy, no CAPTCHA.
- MakeMyTrip / Goibibo: still not supported (bot protection answers every request, even from a real browser).

## 0.8.4
- Fix: the AI summary row (rowType `aiSummary`) was rejected by the dataset schema, so no summary was saved. Schema now includes it.
- AI summary: the actor owner's own key (env var) is used only for the owner's runs; customers always use their own `anthropicApiKey`.

## 0.8.1 – 2026-12-16

- New channel: **Vrbo** (also Abritel, Fewo-direkt, Stayz, Bookabach): reviews of vacation rentals through the Expedia Group review base. Input: a Vrbo link with `?expediaPropertyId=<id>` or `vrbo:<id>`.
- Checked and not supported (they need CAPTCHA or browser-challenge solving): MakeMyTrip, Traveloka.

## 0.7.1 – 2026-12-16

- New channel: **Jalan** (じゃらんnet, Japan): all reviews, newest first (last 12 months, then the older archive), ratings 1–5 with six category scores, traveller type, stay month, room, hotel replies. Plain HTTP. Input `jalan:<id>`, `https://www.jalan.net/yad<id>/` or an English Jalan hotel page.
- Pages served in Shift_JIS are decoded correctly.

## 0.6.1 – 2026-12-16

- **Monitor mode**: `stateKey` (own onlyNew memory per task), run digest `DIGEST` (new reviews per hotel/channel, average /10, alerts below `alertBelowRating`), Slack and webhook delivery.
- **AI summary** per hotel (optional, your Anthropic API key): summary, strengths, weaknesses, topics, suggested actions.
- Review language detected when the channel gives none (`languageDetected: true`).

## 0.5.4 – 2026-12-16

- **Auto-match by hotel name on 9 channels**: Google, TripAdvisor, Trip.com, Expedia/Hotels.com, Agoda (+ Booking.com via Agoda), HolidayCheck, Ostrovok, Hostelworld. Google Travel is the hub; strict matching (0.7+, same-brand/area hotels and apartments rejected). Summary rows add `matchVia`.
- **Filters**: `minRating`, `maxRating` (/10), `languages`, `keywords`; `scanned` / `filteredOut` in summary rows. Filtered reviews are not charged.
- Channels of one hotel run in parallel (`channelConcurrency`), new `maxReviewsTotal` run cap.
- Input `language` (string) is replaced by `languages` (array); old inputs still work as a filter.

## 0.4.1 – 2026-12-16

- New channel: **Google** reviews (Google Maps place URLs, Google Travel hotel URLs, maps.app.goo.gl links or `google:<CID>`), read through Google Travel with residential proxies. Newest first, 100 per page, hotel replies and rooms/service/location scores. Dates are estimated from Google's relative dates.

## 0.3.7 – 2026-12-15

- New channel: **Ostrovok** (ostrovok.ru hotel URLs or `ostrovok:<slug>`). Plain HTTP; walks every review language.

## 0.3.6 – 2026-12-15

- New channel: **Yanolja / NOL** (Korea; `yanolja:<id>` or nol.yanolja.com stay URLs). Plain HTTP, newest first.

## 0.3.5 – 2026-12-15

- New channel: **Expedia / Hotels.com** (Expedia group reviews; `expedia:<id>` or `…h<id>.Hotel-Information` URLs), via residential proxies.

## 0.3.4 – 2026-12-15

- New channel: **Naver Place** (Korea; `naver:<place id>` or a Naver Map place URL). Plain HTTP, newest first, 50 per page.

## 0.3.0 – 2026-12-15

- New channel: **TripAdvisor** (hotel URLs or `tripadvisor:<location id>`), read through residential proxies.
- New channel: **Rakuten Travel** (Japan; review page URLs, hotel page URLs or `rakuten:<hotel no>`).

## 0.2.0 – 2026-12-15

- New channels: **Booking.com direct** (`booking:<hotel id>`, all reviews), **Airbnb**, **HolidayCheck**.
- Booking.com direct and HolidayCheck use residential proxies; new input `maxProxyMB` (default 300).
- New free error codes: `CHANNEL_BLOCKED_THIS_RUN`, `PROXY_BUDGET_REACHED`.

## 0.1.0 – 2026-12-13

Initial release.

- Channels: Agoda; Booking.com (as published on Agoda); Trip.com (read via Ctrip's public review feed); Hostelworld.
- One normalized row schema across channels, with `rating10` (0–10) plus the original `rating` / `ratingScale`.
- `rowType` field: `review` (charged), `hotelSummary` (free), `error` (free).
- Input accepts hotel URLs, `channel:id` strings, or hotel names (matched via Agoda search with `matchConfidence`; low-confidence matches return a free error row).
- Filters: `channels`, `maxReviewsPerHotel`, `sinceDate`, `language`.
- Incremental runs with `onlyNew` (state kept per hotel and source in a named key-value store) and `resetState`.
- `includeReviewerNames` (default `true`) to omit reviewer names.
- `partial` / `partialReason` on summary rows when review pages could not be fetched.
- Dataset views: Reviews and Hotel summaries.
- Pay per event: $1.50 per 1,000 reviews; respects the run's maximum charge.
