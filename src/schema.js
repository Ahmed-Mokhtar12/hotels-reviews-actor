// Normalized row schema (frozen v1, + optional v1.2 fields). Do not add required fields without updating CONTRACT.md.
export const ROW_TYPES = { REVIEW: 'review', SUMMARY: 'hotelSummary', ERROR: 'error' };

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
export function toTen(value, scaleMax) {
    const v = num(value); const m = num(scaleMax);
    if (v === null || !m) return null;
    return Math.round((v / m) * 10 * 100) / 100;
}
const iso = (d) => {
    if (!d) return null;
    const t = new Date(typeof d === 'string' && /^\d{4}-\d{2}-\d{2} \d/.test(d) ? d.replace(' ', 'T') + 'Z' : d);
    return Number.isNaN(t.getTime()) ? null : t.toISOString();
};
const bool = (b) => (b === true || b === false ? b : null);
const month = (m) => (typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : null);
const str = (s) => (s === null || s === undefined ? null : (String(s).trim() || null));

export function makeReview(f, { includeReviewerNames = true } = {}) {
    return {
        rowType: ROW_TYPES.REVIEW,
        source: f.source,                    // 'agoda' | 'booking' | 'tripcom' | 'hostelworld'
        via: f.via || f.source,              // where it was read: e.g. booking via 'agoda', tripcom via 'ctrip'
        hotelId: String(f.hotelId),          // id on the channel we read
        hotelName: str(f.hotelName),
        hotelUrl: str(f.hotelUrl),
        reviewId: String(f.reviewId),
        reviewUrl: str(f.reviewUrl),
        rating: num(f.rating),
        ratingScale: num(f.ratingScale),
        rating10: toTen(f.rating, f.ratingScale),
        title: str(f.title),
        text: str(f.text),
        textTranslated: str(f.textTranslated),
        positives: str(f.positives),
        negatives: str(f.negatives),
        language: str(f.language),
        reviewDate: iso(f.reviewDate),
        stayDate: iso(f.stayDate),
        nights: num(f.nights),
        travelerType: str(f.travelerType),
        roomType: str(f.roomType),
        reviewerName: includeReviewerNames ? str(f.reviewerName) : null,
        reviewerCountry: str(f.reviewerCountry),
        hotelReply: str(f.hotelReply),
        hotelReplyDate: iso(f.hotelReplyDate),
        subRatings: f.subRatings || null,    // { cleanliness: 9.2, ... } on /10 where possible
        helpfulVotes: num(f.helpfulVotes),
        tags: Array.isArray(f.tags) && f.tags.length ? f.tags : null,
        photos: Array.isArray(f.photos) && f.photos.length ? f.photos : null,
        // v1.2 optional fields (null when the site does not give them)
        recommend: bool(f.recommend),        // reviewer recommends the hotel (HRS, TopHotels)
        stayVerified: bool(f.stayVerified),  // site says the stay was confirmed (TopHotels)
        tripMonth: month(f.tripMonth),       // 'YYYY-MM' when only the trip month is known
        reviewKind: str(f.reviewKind),       // site's own review type (e.g. TopHotels 'claim')
        inputSite: str(f.inputSite),         // site of the input link when read from a sister site (orbitz, wotif, hotels.com...)
        input: str(f.input),                 // the hotels line this review came from (set in main.js)
        scrapedAt: new Date().toISOString(),
    };
}

export function makeSummary(f) {
    return {
        rowType: ROW_TYPES.SUMMARY, source: f.source, via: f.via || f.source, hotelId: String(f.hotelId),
        hotelName: str(f.hotelName), hotelUrl: str(f.hotelUrl), input: f.input,
        matchedHotelName: str(f.matchedHotelName), matchConfidence: num(f.matchConfidence),
        totalReviewsOnChannel: num(f.totalReviews), avgRating10: num(f.avgRating10),
        reviewsReturned: f.reviewsReturned || 0, avgRating10Returned: num(f.avgRating10Returned), newestReviewDate: iso(f.newestReviewDate),
        partial: !!f.partial, partialReason: str(f.partialReason),
        subRatings: f.subRatings && Object.keys(f.subRatings).length ? f.subRatings : null,
        matchVia: str(f.matchVia), scanned: f.scanned ?? null, filteredOut: f.filteredOut ?? null, scrapedAt: new Date().toISOString(),
    };
}

export function makeError(f) {
    return { rowType: ROW_TYPES.ERROR, source: f.source || null, input: f.input, hotelId: f.hotelId ? String(f.hotelId) : null,
        errorCode: f.code, message: f.message, supported: f.supported !== false, scrapedAt: new Date().toISOString() };
}
