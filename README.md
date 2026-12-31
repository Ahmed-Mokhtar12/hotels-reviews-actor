# Hotel Reviews Aggregator: 19 review sites in one dataset

**Hotel reviews aggregator: scrape hotel reviews from 19 sites in one run, including Google, Booking.com, Expedia / Hotels.com, TripAdvisor, Agoda, Trip.com, Airbnb, HolidayCheck, HRS, Jalan, Naver, Yanolja and Ostrovok.** Type a hotel name and the Actor finds the same hotel on each site, then returns their reviews in one clean table: same columns for all sites, every rating on a /10 scale, hotel replies included. **$1.50 per 1,000 reviews**; summaries and error notes are free and sit in a table of their own. Built by **DigitLab** (Dubai).

![Hotel reviews from 7 sites in one table](https://api.apify.com/v2/key-value-stores/prUGrBeq3dOwoOMth/records/shot1.png)

## Try it in 30 seconds

1. Click **Try for free** (new Apify accounts get free monthly credit, enough for thousands of reviews).
2. Type a hotel name with its city, e.g. `Atlantis The Palm Dubai`, or paste a hotel URL.
3. Click **Start**. The first line of the run says how many reviews it can reach and what that costs at most. A typical run with 2 hotels on all sites takes under a minute.
4. Download the results as **Excel, CSV, JSON or HTML**, or read them with the API.

## Why use one hotel review aggregator instead of 7 scrapers?

| | This Actor | One scraper per site |
|---|---|---|
| Sites in one run | **19** | 1 each |
| Input | Hotel name, URL or ID | A URL per site, found by hand |
| Output columns | Same for every site | Different per site |
| Ratings | All on /10, original kept | 1–5, 1–6, /10 mixed |
| Only new reviews on schedules | ✔ per hotel and site | Rarely |
| Slack / webhook digest + bad-review alerts | ✔ | ✖ |
| AI summary per hotel | ✔ (optional, your key) | ✖ |
| Hotel matched across sites | ✔ name, city and address checked, match shown per site | ✖ you match by hand |

## What can this hotel reviews scraper do?

- **Scrape Google hotel reviews** (Google Maps / Google Travel), **Booking.com reviews**, **Expedia and Hotels.com reviews**, **TripAdvisor hotel reviews**, **Agoda reviews**, **Trip.com / Ctrip reviews** and **Airbnb reviews** in one dataset.
- **Find a hotel by name on every site.** Auto-match uses Google Travel as the hub and checks name, city, address and coordinates (confidence 0.7 or more). The summary shows which hotel was read on each site (`matchedHotelName`, `matchConfidence`), so you can check it. When a name fits several hotels ("Hampton Inn Springfield" is in Ohio, Illinois, Missouri and more), nothing is guessed: you get a free row with the choices, ready to paste back. No matching is perfect, so check a big list first with `matchOnly`.
- **Free check before a big run:** `matchOnly` shows which hotel each site has for your lines (name, city, address, id, link) and reads no reviews. Your own code can stand in front of a line (`HOTEL-17 | Atlantis The Palm Dubai`) and comes back as `yourCode` in the table `summaries`.
- **Also covers** HolidayCheck (Germany), Hostelworld, Vrbo (via Expedia), Rakuten Travel and Jalan (Japan), Naver Place and Yanolja (Korea), Traveloka (Southeast Asia), Ostrovok, TopHotels and Votpusk (Russia), HRS (Germany). Orbitz, Wotif, Travelocity, ebookers and CheapTickets links work too (they share Expedia's reviews).
- **All hotels in a place:** type "Dubai Marina" or "Paris" in `searchLocation` and get the reviews of its hotels on every site (most popular first, rentals skipped by default).
- **Full Booking.com feed from a normal Booking.com link or a hotel name** (all reviews, e.g. 18,000+ for a big resort), with stay dates, nights, room, guest photos and the hotel's category scores.
- **Filter reviews** by date range, rating (/10), language, keywords (include or exclude), traveler type (family, couple, solo, business, group), only reviews with text, or only reviews the hotel answered. Filtered-out reviews are free.
- **Monitor hotel reviews** on a schedule: only new reviews, a run digest, Slack or webhook alerts for reviews below your rating limit.
- **Hotel replies** (management responses) with their dates, sub-ratings (cleanliness, location, staff…), traveler type, room, stay date, nights, reviewer country, guest photos.
- **Original text and English translation** side by side where the site gives both (Google, Trip.com, Traveloka).
- **Review language** on every row (detected when the site gives none), ready for **sentiment analysis** or an LLM.
- **AI summary per hotel** (optional, with your own Anthropic API key): strengths, weaknesses, topics and suggested actions.
- **Privacy switch:** turn reviewer names off with one checkbox. Profile links and guest photos go with them, and names in hotel replies are replaced where they can be recognised.

![Type a hotel name, get every site](https://api.apify.com/v2/key-value-stores/prUGrBeq3dOwoOMth/records/shot2.png)

## Use cases

- **Hotel reputation management:** watch every site's reviews in one feed and reply faster.
- **Competitor benchmarking:** compare review scores and volume across your competitive set.
- **Revenue management:** link review score trends to pricing.
- **Sentiment analysis and AI:** feed clean `text`, `positives` and `negatives` to an LLM or NLP pipeline.
- **Market research and hotel data agencies:** build review datasets for many hotels across countries.
- **Japan and Korea hotels:** Jalan, Rakuten Travel, Naver and Yanolja reviews next to the global sites. Type an English hotel name ("Hilton Osaka") and Rakuten Travel + Jalan are found automatically.

## Ready-made inputs (copy and paste into the JSON tab)

**1. One hotel on every site, by name**
```json
{ "hotels": ["Atlantis The Palm Dubai"], "maxReviewsPerHotel": 100 }
```

**2. Competitor set, last 90 days**
```json
{
  "hotels": ["Atlantis The Palm Dubai", "Jumeirah Beach Hotel Dubai", "Address Beach Resort Dubai", "One&Only Royal Mirage Dubai"],
  "sinceDate": "2026-09-15",
  "maxReviewsPerHotel": 300
}
```

**3. Bad reviews only, to Slack**
```json
{
  "hotels": ["Atlantis The Palm Dubai"],
  "maxRating": 6,
  "maxReviewsPerHotel": 50,
  "slackWebhookUrl": "https://hooks.slack.com/services/XXX/YYY/ZZZ"
}
```

**4. Weekly monitor (save as a task and schedule it)**
```json
{
  "hotels": ["Atlantis The Palm Dubai", "booking:263509"],
  "onlyNew": true,
  "stateKey": "my-hotels",
  "alertBelowRating": 6,
  "maxReviewsPerHotel": 500,
  "slackWebhookUrl": "https://hooks.slack.com/services/XXX/YYY/ZZZ"
}
```

**5. All hotels in an area (top 20 by popularity, last 6 months, families only)**
```json
{
  "searchLocation": "Dubai Marina",
  "maxHotels": 20,
  "sinceDate": "2026-06-01",
  "travelerTypes": ["family"],
  "maxReviewsPerHotel": 100
}
```

**6. Japan and Korea**
```json
{
  "hotels": ["jalan:325862", "rakuten:68080", "naver:11583194", "yanolja:10054831"],
  "maxReviewsPerHotel": 200
}
```

**7. Which hotels will be read? (free, no reviews)**
```json
{
  "hotels": ["HOTEL-1 | Hampton Inn Springfield, Ohio", "HOTEL-2 | Atlantis The Palm Dubai"],
  "matchOnly": true
}
```

### By the hotel's own website
```json
{ "hotelPages": [{ "url": "https://www.atlantis.com/dubai/atlantis-the-palm", "city": "Dubai" }], "maxReviewsPerHotel": 100 }
```
Paste the page of the hotel itself, not the home page of its chain, and write the city next to it (with state or country if needed: `Springfield, Missouri`). You get a free `hotelFound` row with the name and address, then the reviews of all selected sites. If it is not certain which hotel the link belongs to, nothing is read or charged: the row says why, and `suggestions` holds links to paste instead. Proven links are saved in your account, so later runs read the same hotel at once. A link from a review site reads only that site.

## Monitor hotel reviews in Slack

Save preset 4 as a task, add a schedule (daily or weekly), and each run returns and charges only the new reviews. The free digest goes to Slack or any webhook (Make, Zapier, n8n):

![Slack digest of new hotel reviews](https://api.apify.com/v2/key-value-stores/prUGrBeq3dOwoOMth/records/shot3.png)

## Output

Two tables per run, both exported as JSON, CSV, Excel, XML or HTML:

- **Reviews** (the default dataset): review rows only, one per review.
- **Summary per hotel and site, and errors** (dataset `summaries`, in the run's Output and Storage tabs): what was matched and returned on each site, AI summaries, and why something was not read. Free.

The digest is the record `DIGEST` in the run's key-value store. By API, both tables are linked in the `output` field of the run.

| Field | Example |
|---|---|
| `source` / `via` | `booking` / `agoda` |
| `input` | the line of your hotel list this review came from |
| `hotelName`, `hotelId`, `hotelUrl` | `Atlantis, The Palm`, `2235336`, … |
| `rating`, `ratingScale`, `rating10` | `5`, `6`, `8.33` |
| `title`, `text`, `positives`, `negatives`, `language` | review text and language |
| `reviewDate`, `stayDate`, `travelerType`, `roomType` | `2026-11-28`, `Family`, `Deluxe King` |
| `reviewerName`, `reviewerCountry` | can be turned off |
| `hotelReply`, `hotelReplyDate` | management response |
| `subRatings` | `{ "cleanliness": 9.4, "location": 9.6 }` (per review; per hotel on summary rows) |
| `nights`, `photos`, `tags` | `3`, guest photo URLs, `["Liked: Amenities"]` |
| `textTranslated` | English translation when the site gives one. On TripAdvisor a review in another language comes only as the site's machine translation: it is here, and `text` is empty |

<details><summary>Full review row (JSON)</summary>

```json
{
  "rowType": "review",
  "source": "booking",
  "via": "agoda",
  "hotelId": "1234567",
  "hotelName": "Example Marina Hotel",
  "hotelUrl": "https://www.agoda.com/example-marina-hotel/hotel/dubai-ae.html",
  "reviewId": "889900112",
  "rating": 9,
  "ratingScale": 10,
  "rating10": 9,
  "title": "Great location, friendly staff",
  "text": "Room was spotless and the breakfast had lots of choice. Check-in took a while.",
  "positives": "Location, staff, breakfast",
  "negatives": "Slow check-in",
  "language": "en",
  "reviewDate": "2026-11-28T00:00:00.000Z",
  "stayDate": "2026-11-01T00:00:00.000Z",
  "travelerType": "Family with young children",
  "roomType": "Deluxe King Room",
  "reviewerName": "Mohammed",
  "reviewerCountry": "Saudi Arabia",
  "hotelReply": "Thank you for your stay, we hope to welcome you back soon.",
  "hotelReplyDate": "2026-11-30T00:00:00.000Z",
  "subRatings": { "cleanliness": 9.4, "location": 9.6, "staff": 9.2, "valueForMoney": 8.5 },
  "input": "Example Marina Hotel Dubai",
  "scrapedAt": "2026-12-13T09:15:02.311Z"
}
```
</details>

In the second table, each hotel and site gets a free **summary row** (`rowType: "hotelSummary"`: matched hotel with its city, state, country and address where the site gives them, what the match rests on (`matchEvidence`: same place on the map, street, city or only the name), reviews returned, average /10; with `matchOnly` it is a `hotelMatch` row) and, when something could not be read, a free **error row** that explains why.

## Pricing

**Pay per event: $1.50 per 1,000 reviews.** Reviews are charged, whether they have a text or are a score only (turn on **Only reviews with text** to skip those). Summaries, error notes and filtered-out reviews are free; Apify adds its own start fee of $0.00005 per run. The run stops at the maximum charge you set, and a hotel given twice is charged once.

**The limit counts per hotel and per site.** A hotel name is found on about 7 sites on average, so 100 reviews per hotel can mean about 700 reviews. For a fixed budget set **Max reviews in total** or the run's maximum charge.

| Job | Reviews | Price |
|---|---|---|
| Try it: 2 hotels × 7 sites × 10 reviews | ~140 | ~$0.21 |
| One hotel by name, 100 reviews per site, ~7 sites | up to ~700 | up to ~$1.05 |
| One hotel link (one site), 500 reviews | 500 | $0.75 |
| 20 hotels by name, 100 reviews per site, ~7 sites | up to ~14,000 | up to ~$21 |
| Daily monitor, ~5 new reviews a day (after the first run) | ~150 / month | ~$0.23 / month |

## Integrations

- **Apify API, JavaScript and Python clients:** start runs and read results from your own code.
- **Make, Zapier, n8n:** send new reviews to Google Sheets, Slack, a CRM or a BI tool.
- **AI agents (MCP):** call this Actor from Claude, ChatGPT or any MCP client through the Apify MCP server.
- **Schedules and webhooks:** run daily or weekly with `onlyNew: true`. Add `includeUpdates: true` to get a delivered review once more, free, when the hotel replies later or its text or rating changes (`changeType: "updated"`).

## Supported sites

| Channel | How it is read | Status |
|---|---|---|
| Booking.com | Booking.com's own review feed (all reviews, newest first) for Booking.com hotel URLs, `booking:<hotel id>` and hotel names | Supported |
| Booking.com via Agoda | Booking.com reviews as published on Agoda, used only when Booking.com's own search does not find the hotel | Fallback |
| Agoda | Agoda public review pages | Supported |
| Trip.com | Ctrip's public review feed (same review pool as Trip.com) | Supported |
| Airbnb | Airbnb's public listing reviews | Supported |
| HolidayCheck | HolidayCheck's public review feed (ratings 1–6, kept as `rating` / `ratingScale: 6`) | Supported |
| Hostelworld | Hostelworld public review pages | Supported |
| Rakuten Travel (Japan) | Rakuten Travel public review pages (Japanese, ratings 1–5 with category scores) | Supported |
| Vrbo (and Abritel, Fewo-direkt, Stayz, Bookabach) | Vacation-rental reviews read through the Expedia Group review base (same listing). Use the Vrbo link with `?expediaPropertyId=<id>` (Share → Copy link) or `vrbo:<id>`; plain vrbo.com/<number> links can't be read (bot protection) | Supported |
| Jalan (Japan) | jalan.net public review pages, all years (Japanese, ratings 1–5 with room/bath/breakfast/dinner/service/cleanliness scores, hotel replies). Input `jalan:<id>`, a jalan.net/yad<id>/ URL or an English Jalan hotel page | Supported |
| Traveloka (Southeast Asia) | Traveloka guest reviews in all languages, newest first (original text + Traveloka's English translation, ratings /10 with cleanliness/comfort/service/food/location scores, travel purpose, hotel replies). Input `traveloka:<hotel id>` or a traveloka.com hotel URL ending in the id. Read through residential proxies. `totalReviewsOnChannel` counts written reviews; Traveloka's headline count also includes rating-only stays | Supported |
| Naver Place (Korea) | Naver Map visitor reviews (`naver:<place id>` or a map.naver.com / place.naver.com URL; Korean, ratings 1–5) | Supported |
| Yanolja / NOL (Korea) | Yanolja domestic stay reviews (`yanolja:<id>` or a nol.yanolja.com/stay/domestic/<id> URL; Korean, ratings 1–5, hotel replies) | Supported |
| Ostrovok (Russia / ETG) | Ostrovok guest reviews in all languages (`ostrovok:<hotel slug>` or an ostrovok.ru hotel URL; ratings /10 with category scores) | Supported |
| Expedia / Hotels.com / Orbitz / Wotif | Expedia group guest reviews (one shared review base for Expedia, Hotels.com, Orbitz, Travelocity, Wotif, ebookers, CheapTickets). Use any of these hotel URLs with `h<id>.Hotel-Information`, `expedia:<id>`, or a Hotels.com link (`/ho<id>/<hotel-name>/`, matched to Expedia by the hotel name in the link, or exact with `?expediaPropertyId=<id>`). Rows from a sister-site link carry `inputSite` (e.g. `orbitz.com`). Read through residential proxies | Supported |
| HRS (Germany) | HRS guest reviews as shown on the hotel page (about the last 2 years): overall /10, up to 12 category scores, likes / dislikes, hotel replies, `recommend`, business or leisure. Input `hrs:<id>` or an hrs.de / hrs.com hotel URL | Supported |
| TopHotels (Russia) | TopHotels.ru reviews, newest first: score /5 with accommodation / service / food scores, `recommend`, trip month and type, `stayVerified`, `reviewKind` (review, claim, thanks, mini review, rating only). The list shows shortened text; turn on `tophotelsFullText` for full text and pros / cons. Input `tophotels:<id>` or a tophotels.ru/hotel/al<id> URL | Supported |
| Votpusk (Russia) | Votpusk.ru hotel reviews (ETG content), newest first: score /10 with up to 8 category scores, pros / cons, room, nights, guests. Input a votpusk.ru/hotels/<country>/<city>/<hotel> URL | Supported |
| TripAdvisor | TripAdvisor's public review feed (ratings 1–5) | Supported |
| Google | Google reviews of the hotel, read through Google Travel (a Google Maps place URL, a google.com/travel/hotels/entity/… URL, a maps.app.goo.gl link or `google:<Maps CID>`). Read through residential proxies. Ratings 1–5 with rooms / service / location scores and hotel replies. Google shows only relative dates ("3 weeks ago"), so `reviewDate` is an estimate to that precision | Supported |
| MakeMyTrip / Goibibo | – | Not supported yet (bot protection) |
| obnovlenie.ru | – | Not a hotel review site (tour-agency reviews of trips), so not included |

**Proxy note:** Booking.com direct, TripAdvisor, HolidayCheck, Expedia, Google and Traveloka are read through residential proxies, included in the price. `maxProxyMB` caps proxy traffic per run (1 MB ≈ 1,000 reviews).

**Booking.com note:** a normal Booking.com hotel URL, `booking:<id>` or a hotel name all give the full Booking.com feed (`via: "booking"`). Only when Booking.com's own search cannot find the hotel (for example a very old page address) are the Booking.com reviews published on Agoda used (`via: "agoda"`).

**Google note:** Google shows review dates only as "3 weeks ago" or "a year ago", so `reviewDate` for Google is an estimate (exact for recent reviews, month-level for older ones).

### How much of each site do you get?

Hotels read to the end, December 2026: reviews returned against the number the site itself announces. Small samples, so read them as a guide and not as a promise. Every summary row shows both numbers for your own hotels (`reviewsReturned`, `totalReviewsOnChannel`).

| Site | Returned / announced | Hotels |
|---|---|---|
| Booking.com | 1,539 / 1,539 | 2 |
| Google | 1,302 / 1,302 | 2 |
| TripAdvisor | 254 / 254 | 1 |
| Expedia | 3,319 / 3,415 (97%) | 3 |
| Agoda | 627 / 628 | 3 |
| HolidayCheck | 189 / 189 | 3 |
| Rakuten Travel | 1,756 / 1,756 | 2 |
| Naver, Airbnb, Yanolja, Hostelworld | 981 / 981, 342 / 342, 190 / 190, 131 / 131 | 1 each |
| Vrbo, HRS (reviews shown on the page) | 41 / 42, 49 / 49 | 1 each |
| **Trip.com** | **1,538 / 5,527 (28%)** | 52 |

Trip.com announces many reviews that its list does not hand out. The summary row then says so, for example `tripcom_gave_34_of_138`. Agoda sometimes answers with empty pages; that hotel is marked `agoda_no_response` and is free.

## FAQ

**Is it legal to scrape hotel reviews?**
The Actor collects only publicly visible reviews. It never logs in and never gets past paywalls. Make sure your use complies with each site's terms and the laws that apply to you.

**What about GDPR and personal data?**
Reviewer names and countries can be personal data under GDPR and similar laws. You are responsible for having a lawful basis to process them. If you don't need names, turn off **Include reviewer names**.

**How do I get the best match from a hotel name?**
Add the city ("Marina Bay Sands Singapore"), and for chains in the USA and Canada the state or province too ("Hampton Inn Springfield, Ohio"). When several hotels fit, none is read and none is charged: the free row `SEVERAL_HOTELS_FIT` lists them as lines you can paste. If no site lists the name clearly enough, you get one free row that says so, with the closest names when there are any (`suggestions`). A suggested hotel is never read by itself: put its name in the list and run again.

**What happens when I type something wrong?**
A link without `https://`, extra quotes or `Booking.com: 263509` are understood. A link that is not a hotel page (a restaurant, a search page) gets a free row that says what to paste. A setting that would give a wrong or a dearer run (a field name we do not know such as `maxReviews`, a date such as "last week") stops the run at once, before anything is read or charged, and the run's status says how to fix it.

**How many hotels can one run take?**
Up to 50 is what we test. For longer lists start several runs.

**How do I get only new reviews?**
Set **Only new reviews** on, give the task its own **Memory name** (`stateKey`) and schedule it. The first run is the starting point: it returns the latest reviews up to your limit. Each later run returns what was published since. If a run is cut short by your limit or a site does not answer, the next run goes back and fetches what was missed. To start again, run once with **Reset remembered reviews**.

**Why are Google review dates approximate?**
Google shows only "2 days ago", "a year ago". The Actor turns that into a date at run time. Use `reviewId` for de-duplication.

**What does `partial: true` mean?**
The site gave fewer reviews than it announces, or some pages could not be read (Agoda often answers with an empty page, so the Actor asks again for up to 2 minutes first). `partialReason` says which (`run_limit_reached`: the run's own limit or maximum charge came first). You pay only for the reviews returned. Tasks with `onlyNew` fetch the missing ones in the next run.

**Coming from another hotel review aggregator?**
Paste the same hotel names or URLs. You get more sites per hotel, one schema and strict hotel matching. If anything is missing, open an issue and we usually answer within a day.

**Which error codes can I get?** (error rows are free)

| errorCode | Meaning |
|---|---|
| `CHANNEL_NOT_SUPPORTED` | The site is not supported yet (e.g. MakeMyTrip, Yelp) |
| `CHANNEL_BLOCKED_THIS_RUN` | A proxy channel blocked most hotels in this run, so the rest were skipped (free) |
| `PROXY_BUDGET_REACHED` | `maxProxyMB` was used up (free) |
| `NOT_FOUND_ON_CHANNEL` | The hotel name was not found on that site |
| `HOTEL_NOT_FOUND` | No site lists the name clearly enough; `suggestions` holds the closest names |
| `SEVERAL_HOTELS_FIT` | More than one hotel fits the name; `suggestions` holds them as lines to paste |
| `NOT_A_HOTEL_PAGE`, `BAD_URL`, `BAD_ID`, `BAD_INPUT` | The line is not a hotel link, id or name we can read; the message says what to put instead |
| `INVALID_INPUT` | A setting is wrong, so the run stopped before reading anything |
| `MATCH_FAILED` | The search for the name did not answer; run the hotel again |
| `LOW_MATCH_CONFIDENCE` | The best match was not close enough to your name, so it was skipped; add the city or paste the hotel URL |
| `NO_BOOKING_REVIEWS_ON_AGODA` | Booking.com URL matched a hotel on Agoda, but Agoda shows no Booking.com reviews for it |
| `HOTEL_NOT_FOUND_OR_INACTIVE` | The channel says the property does not exist or is inactive |
| `BLOCKED` | The channel refused the request (proxy channels: after 3 sessions) |
| `FETCH_FAILED` | The site answered with an error |
| `SAME_HOTEL_ALREADY_READ` | Two lines of your list are the same hotel; it was read and charged once |
| `NOT_READ_LIMIT_REACHED` | Max reviews in total or the run's maximum charge was reached before this hotel or site |
| `CHANNEL_DISABLED` | The hotel's channel is not selected in `channels` |

## Limitations

- Each site controls how many reviews it shows and which fields it publishes, so some fields can be `null`.
- Airbnb, Vrbo, Naver, Yanolja, HRS, TopHotels and Votpusk need a URL or `channel:id` (no name search).
- HRS shows only its recent reviews (about 2 years) on the hotel page, so older HRS reviews are not available.
- Rakuten Travel and Jalan are found by name for hotels in Japan (through Google's Japanese partner offers). Traveloka is found by name only when Google lists a Traveloka offer for the hotel (some hotels in Japan); otherwise add its URL or `traveloka:<id>`.
- Trip.com often shows fewer written reviews than the total it announces (for example 594 of 711).
- Google review dates are estimates from "x weeks ago" text (Google shows no exact date).
- `searchLocation` lists hotels from Booking.com, so a hotel not on Booking.com is not found by place (add it to `hotels` by name).
- MakeMyTrip / Goibibo is not supported (its bot protection blocks every request; this Actor never solves CAPTCHAs).

## Support

Found a bug or need a site? Open an issue on the **Issues** tab; we read every one. If the Actor saves you time, ⭐ **save it** and leave an honest rating after a few runs; it helps other hotel teams find it.

## Disclaimer

This Actor is an independent tool. It is not affiliated with, endorsed by, or sponsored by Google, Booking.com, Expedia Group, TripAdvisor, Agoda, Trip.com, Airbnb or any other site listed. Brand names are used only to describe compatibility.
