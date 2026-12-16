# Hotel Reviews Scraper – Booking.com, TripAdvisor, Agoda, Trip.com, Airbnb, HolidayCheck, Hostelworld, Rakuten, Jalan, Vrbo, Traveloka, Naver, Yanolja, Ostrovok, Expedia

Get hotel reviews from **Google, Booking.com, Expedia, TripAdvisor, Agoda, Trip.com, Airbnb and 6 more channels in one normalized dataset**: same fields for every channel, every rating on a /10 scale with the original kept, plus a free summary row for each hotel. Built by **DigitLab**.

## What does it do?

You give it hotels as URLs, channel IDs or plain hotel names. It collects the public reviews from each supported channel and writes them all to one dataset with the same columns, so you can compare channels without writing a separate parser for each site.

**Type a hotel name, get every channel.** `"Atlantis The Palm Dubai"` is matched on Google, TripAdvisor, Trip.com, Expedia/Hotels.com, Agoda, Booking.com (via Agoda), HolidayCheck, Ostrovok and Hostelworld in one go. No URL hunting.

| Channel | How it is read | Status |
|---|---|---|
| Booking.com | Booking.com's own review feed, for `booking:<hotel id>` inputs (all reviews, newest first) | Supported |
| Booking.com via Agoda | Booking.com reviews as published on Agoda, for Booking.com page URLs and hotel names | Supported for hotels listed on Agoda |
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
| Expedia / Hotels.com | Expedia group guest reviews (shared by Expedia, Hotels.com, Orbitz, Travelocity, Wotif, ebookers). Use an Expedia or Hotels.com URL with `h<id>.Hotel-Information`, or `expedia:<id>`. Read through residential proxies. Old Hotels.com links (`/ho<id>`) are not supported | Supported |
| TripAdvisor | TripAdvisor's public review feed (ratings 1–5) | Supported |
| Google | Google reviews of the hotel, read through Google Travel (a Google Maps place URL, a google.com/travel/hotels/entity/… URL, a maps.app.goo.gl link or `google:<Maps CID>`). Read through residential proxies. Ratings 1–5 with rooms / service / location scores and hotel replies. Google shows only relative dates ("3 weeks ago"), so `reviewDate` is an estimate to that precision | Supported |
| MakeMyTrip / Goibibo | – | Not supported yet (bot protection) |

**Booking.com note:** for all Booking.com reviews give the numeric hotel id as `booking:<id>` (or a Booking.com URL that contains `hotel_id=`). A Booking.com page URL without the id, or a hotel name, is read from the Booking.com reviews that Agoda publishes; those rows have `source: "booking"`, `via: "agoda"`.

**Proxy note:** Booking.com direct, TripAdvisor, HolidayCheck, Expedia, Google and Traveloka are read through residential proxies. This is included in the price. `maxProxyMB` caps proxy traffic per run (1 MB covers about 1,000 reviews).

## Features

- **One schema for every channel.** It always includes `rating10` (0–10), and also keeps the original `rating` and `ratingScale`.
- **Three row types** marked by `rowType`:
  - `review`: one per review, and the only charged row.
  - `hotelSummary`: free. One per hotel per source, with review count, average rating, match confidence and a `partial` flag.
  - `error`: free. Explains why a hotel or channel produced nothing.
- **Auto-match by name on 9 channels.** A hotel name is looked up on Google Travel (Google's own hotel panel gives the canonical name and Google's partner links to TripAdvisor and Trip.com), and on the search of Expedia, Agoda, HolidayCheck, Ostrovok and Hostelworld. Matching is strict: a channel is used only at `matchConfidence` 0.7 or more, and a different hotel of the same brand or area ("Atlantis The Royal" for "Atlantis The Palm", serviced apartments next to the hotel) is rejected. Each summary row shows `matchedHotelName`, `matchConfidence` and `matchVia`. Channels where nothing safe was found get a free error row instead of a guess.
- **Channels in parallel.** All channels of a hotel are read at the same time (`channelConcurrency`, default 4): 12 hotels × 9 channels in about a minute.
- **Incremental runs** with `onlyNew`. The Actor remembers the last reviews it saw for each hotel and source, so scheduled runs return (and charge for) only new reviews.
- **Filters:** `minRating` / `maxRating` (on the /10 scale), `languages`, `keywords`, `sinceDate`, `maxReviewsPerHotel`, `maxReviewsTotal`. Filtered-out reviews are never charged; summary rows show `scanned` and `filteredOut`.
- **Monitor mode for schedules:** `onlyNew` + `stateKey` (separate memory per task) + a free run digest (new reviews per hotel and channel, average /10, reviews below `alertBelowRating`) saved as `DIGEST` and posted to Slack (`slackWebhookUrl`) or any webhook (`webhookUrl`: Make, Zapier, n8n).
- **AI summary (optional):** `aiSummary: true` + your Anthropic API key adds one `aiSummary` row per hotel: summary, strengths, weaknesses, recurring topics with counts, suggested actions.
- **Language on every review:** when a channel gives no language (e.g. Google), it is detected from the text (`languageDetected: true`), so the `languages` filter works everywhere.
- **Privacy switch:** `includeReviewerNames` is on by default. Set it to `false` to blank out reviewer names.
- **Hotel replies:** management responses are included with their dates when the channel publishes them.

## Use cases

- **Revenue and reputation managers:** watch every channel's reviews in one feed.
- **Competitor benchmarking:** compare average /10 scores and review volume across a competitive set.
- **Sentiment analysis:** send clean `text`, `positives` and `negatives` fields to an LLM or NLP pipeline.
- **Review response tracking:** see which reviews have a `hotelReply` and how quickly replies come.
- **OTA comparison:** see how the same hotel scores on Agoda, Booking.com, Trip.com and Hostelworld.

## How it works

1. Each `hotels` entry is resolved to a channel and hotel ID. A name is auto-matched on every selected channel that has a name search (set `autoMatch: false` to match names on Agoda only).
2. For each requested channel, reviews are fetched newest first over plain HTTP, using only public pages and feeds with no login.
3. Fetching stops when it reaches `maxReviewsPerHotel`, a review older than `sinceDate`, or (with `onlyNew`) a review it has already seen.
4. Rows are normalized and pushed to the dataset. Each hotel then gets a summary row.

## Input

| Field | Type | Description |
|---|---|---|
| `hotels` | array | Hotel URLs, `channel:id` strings (e.g. `agoda:123456`), or hotel names |
| `channels` | array | `agoda`, `booking`, `tripcom`, `hostelworld`, `airbnb`, `holidaycheck`, `tripadvisor`, `rakuten`, `jalan`, `vrbo`, `traveloka`, `naver`, `expedia`, `yanolja`, `ostrovok`, `google`. Leave empty to use every channel the hotel supports |
| `maxProxyMB` | integer | Proxy traffic limit per run for Booking.com direct, TripAdvisor and HolidayCheck (default 300) |
| `maxReviewsPerHotel` | integer | Cap on reviews per hotel per source |
| `sinceDate` | string | Only reviews on or after this date (YYYY-MM-DD) |
| `onlyNew` | boolean | Return only reviews newer than the last run (per hotel and source), never duplicates |
| `resetState` | boolean | Forget the remembered reviews and start fresh |
| `includeReviewerNames` | boolean | Default `true`. Set `false` to output `reviewerName: null` |
| `autoMatch` | boolean | Default `true`. Match a hotel name on every channel |
| `minRating` / `maxRating` | integer | Keep only reviews with `rating10` in this range (e.g. `maxRating: 4` for bad reviews) |
| `languages` | array | Keep only these languages (`en`, `de`, …). Reviews with no language tag on the channel (e.g. Google) are kept |
| `keywords` | array | Keep only reviews that mention any of these words |
| `filterScanFactor` | integer | With filters on, read up to this × `maxReviewsPerHotel` per channel (default 20) |
| `maxReviewsTotal` | integer | Stop the run after this many reviews in total |
| `channelConcurrency` | integer | Channels read in parallel per hotel (default 4) |
| `stateKey` | string | Separate `onlyNew` memory per task (e.g. one per client) |
| `alertBelowRating` | integer | Reviews below this /10 rating are listed as alerts in the digest |
| `slackWebhookUrl` / `webhookUrl` | string | Post the run digest to Slack / as JSON to a webhook |
| `aiSummary` / `anthropicApiKey` | boolean / string | AI summary row per hotel, with your own Anthropic API key |

```json
{
  "hotels": [
    "https://www.agoda.com/hotel-example-dubai/hotel/dubai-ae.html",
    "hostelworld:12345",
    "Atlantis The Palm Dubai"
  ],
  "channels": ["agoda", "booking", "tripcom", "hostelworld"],
  "maxReviewsPerHotel": 500,
  "sinceDate": "2026-01-01",
  "onlyNew": false,
  "includeReviewerNames": true,
  "languages": ["en"],
  "maxRating": 4,
  "keywords": ["breakfast", "noise"]
}
```

## Output

Results are in the dataset, which has two ready-made views: **Reviews** and **Hotel summaries**. You can download it as JSON, CSV, Excel, XML or HTML.

**Review row**

```json
{
  "rowType": "review",
  "source": "booking",
  "via": "agoda",
  "hotelId": "1234567",
  "hotelName": "Example Marina Hotel",
  "hotelUrl": "https://www.agoda.com/example-marina-hotel/hotel/dubai-ae.html",
  "reviewId": "889900112",
  "reviewUrl": null,
  "rating": 9,
  "ratingScale": 10,
  "rating10": 9,
  "title": "Great location, friendly staff",
  "text": "Room was spotless and the breakfast had lots of choice. Check-in took a while.",
  "textTranslated": null,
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
  "helpfulVotes": null,
  "scrapedAt": "2026-12-13T09:15:02.311Z"
}
```

**Hotel summary row (free)**

```json
{
  "rowType": "hotelSummary",
  "source": "agoda",
  "via": "agoda",
  "hotelId": "1234567",
  "hotelName": "Example Marina Hotel",
  "hotelUrl": "https://www.agoda.com/example-marina-hotel/hotel/dubai-ae.html",
  "input": "Example Marina Hotel Dubai",
  "matchedHotelName": "Example Marina Hotel",
  "matchConfidence": 0.93,
  "totalReviewsOnChannel": 4812,
  "avgRating10": 8.7,
  "reviewsReturned": 500,
  "newestReviewDate": "2026-12-11T00:00:00.000Z",
  "partial": false,
  "partialReason": null,
  "scrapedAt": "2026-12-13T09:15:40.020Z"
}
```

**Error row (free)**

```json
{
  "rowType": "error",
  "source": null,
  "input": "Grand Hotel",
  "hotelId": null,
  "errorCode": "LOW_MATCH_CONFIDENCE",
  "message": "Hotel name matched with low confidence; add a city or use a URL.",
  "supported": true,
  "scrapedAt": "2026-12-13T09:15:03.100Z"
}
```

## Pricing

**Pay per event: $1.50 per 1,000 reviews.** You pay only for `review` rows. Summary and error rows are free, and the Actor stops once it reaches the maximum charge you set for the run.

| Reviews | Price |
|---|---|
| 1,000 | $1.50 |
| 10,000 | $15.00 |
| 100,000 | $150.00 |

With `onlyNew` turned on, a daily monitoring run for a hotel that gets 5 new reviews a day costs less than $0.01.

## Integrations

- **API:** start runs and read datasets through the Apify API or the JS/Python clients.
- **Make, Zapier, n8n:** use the Apify apps or nodes to send new reviews to Sheets, Slack, a CRM or a BI tool.
- **Schedules and webhooks:** run on a schedule with `onlyNew: true` and get a webhook when each run finishes.

## FAQ

**Is it legal to scrape hotel reviews?**
The Actor collects only publicly visible reviews. It never logs in and never gets past paywalls. Check that your use complies with the channels' terms and the laws that apply to you.

**What about GDPR and personal data?**
Reviewer names and countries can count as personal data under GDPR (the EU General Data Protection Regulation) and similar laws. You are responsible for having a lawful basis to process them. If you do not need names, set `includeReviewerNames: false`.

**Why are Google review dates approximate?**
Google itself shows only "2 days ago", "3 weeks ago", "a year ago". The Actor turns that into a date at run time, so a review from "a year ago" gets a date about 12 months back. Use `reviewId` (stable) for de-duplication; `onlyNew` uses it too.

**What does `partial: true` mean?**
Some review pages for that hotel could not be fetched. Agoda sometimes returns an empty page for a page that should have reviews; the Actor re-asks politely a few times, then skips that page and continues. `partialReason` lists the missing pages (for example `agoda_pages_missing:10,12`). The reviews that were fetched are correct; run again later (with `onlyNew`) to fill gaps.

**How do I monitor reviews on a schedule?**
Create a schedule with `onlyNew: true`. Each run returns only reviews that are new since the last run, for each hotel and source. To re-fetch everything, run once with `resetState: true`.

**Why did a hotel name return an error row?**
The search match was not confident enough. To avoid returning reviews for the wrong hotel, the Actor skips it. Add the city to the name, or pass the hotel URL instead.

**Which error codes can I get?** (error rows are free)

| errorCode | Meaning |
|---|---|
| `CHANNEL_NOT_SUPPORTED` | The site is not supported yet (Vrbo, Yelp…) |
| `CHANNEL_BLOCKED_THIS_RUN` | A proxy channel blocked most hotels in this run, so the rest were skipped (free) |
| `PROXY_BUDGET_REACHED` | `maxProxyMB` was used up (free) |
| `HOTEL_NOT_FOUND` | A hotel name gave no Agoda match |
| `LOW_MATCH_CONFIDENCE` | The best Agoda match was not close enough to your name; use an Agoda URL or `agoda:<id>` |
| `NO_BOOKING_REVIEWS_ON_AGODA` | Booking.com URL matched a hotel on Agoda, but Agoda shows no Booking.com reviews for it |
| `HOTEL_NOT_FOUND_OR_INACTIVE` | The channel says the property does not exist or is inactive |
| `BLOCKED` | The channel refused the request (proxy channels: after 3 sessions) |
| `CHANNEL_DISABLED` | The hotel's channel is not selected in `channels` |

**How do I get the best hotel match from a name?** Add the city ("Marina Bay Sands Singapore"). Brand suffixes can lower the match score ("Bellagio" is listed as "Bellagio by MGM"); for exact results paste the Agoda, Trip.com or Hostelworld URL.

## Limitations

- Booking.com reviews are available only for hotels listed on Agoda.
- Each channel controls how many reviews it exposes and which fields it publishes, so some fields can be `null`.
- `language` filtering and translations depend on what each channel provides.
- Hotel name matching uses Agoda search, so hotels that are not on Agoda need a URL or a `channel:id` string.

## Disclaimer

This Actor is an independent tool. It is not affiliated with, endorsed by, or sponsored by Agoda, Booking.com, Trip.com, Ctrip or Hostelworld. Brand names are used only to describe compatibility.
