# Apify Store listing – Hotel Reviews Scraper

**Publisher:** DigitLab

## Title
Hotel Reviews Scraper – Agoda, Booking.com, Trip.com, Hostelworld

## SEO title (≤60)
Hotel Reviews Scraper: Agoda, Booking.com, Trip.com & more

## SEO description (≤155)
Scrape hotel reviews from Agoda, Booking.com, Trip.com and Hostelworld into one normalized dataset with /10 ratings. $1.50 per 1,000 reviews.

## Short description (≤200)
Hotel reviews from Agoda, Booking.com (via Agoda), Trip.com and Hostelworld in one normalized format: ratings on /10, hotel replies, free hotel summaries, incremental runs.

## Categories
- Travel (primary)
- E-commerce
- Automation

## Example inputs

### 1. Competitor benchmark by hotel name
```json
{
  "hotels": ["Atlantis The Palm Dubai", "Jumeirah Beach Hotel Dubai", "Address Beach Resort Dubai"],
  "channels": ["agoda", "booking", "tripcom"],
  "maxReviewsPerHotel": 200,
  "sinceDate": "2026-06-01",
  "language": "en"
}
```

### 2. Daily monitoring of your own hotel (schedule this)
```json
{
  "hotels": ["https://www.agoda.com/example-marina-hotel/hotel/dubai-ae.html"],
  "channels": ["agoda", "booking"],
  "onlyNew": true,
  "maxReviewsPerHotel": 1000
}
```

### 3. Hostel review export without reviewer names
```json
{
  "hotels": ["hostelworld:12345", "tripcom:678901"],
  "channels": ["hostelworld", "tripcom"],
  "maxReviewsPerHotel": 500,
  "includeReviewerNames": false
}
```
