# Apify Store listing – Hotel Reviews Scraper

**Publisher:** DigitLab

## Title
Hotel Reviews: Google, Booking, Expedia, TripAdvisor & more

## SEO title (≤60)
Hotel Reviews Scraper: Google, Booking, Expedia, TripAdvisor

## SEO description (≤155)
Hotel reviews from Google, Booking, Expedia/Hotels.com, TripAdvisor, Agoda, Trip.com, Airbnb, HolidayCheck & 5 more in one dataset. $1.50 per 1k reviews.

## Short description (≤200)
Hotel reviews from Google, Booking, Expedia/Hotels.com, TripAdvisor, Agoda, Trip.com, Airbnb & 6 more channels in one dataset: /10 ratings, hotel replies, incremental runs.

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
