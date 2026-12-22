import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGoogleSearch, pickLocalPartners, isJapan } from '../src/match.js';
import { cidFromEntity } from '../src/channels/google.js';

const E = 'ChgImobC3dOKzeuxARoLL2cvMTIxZzZzNWQQAQ';
const page = (extra) => `<a aria-label="Open Hilton Osaka in a new tab." href="/travel/hotels/entity/${E}">x</a> Back to list of all results
<div aria-label="Hilton Osaka's address is 1 Chome-8-8 Umeda, Kita Ward, Osaka, 530-0001, Japan">` + extra;

test('Japanese partner ids from Google (gl=jp) page', () => {
    const html = page(`"https://travel.rakuten.co.jp/hotelinfo/plan/1215?f_teikei=x" "https://www.jalan.net/yad328881/?x" "https://www.jalan.net/yad328881/plan"
 "https://www.traveloka.com/en-jp/hotel/search?spec%3D21-12-2026.22-12-2026.1.1.HOTEL_GEO.20002126.Kansai.2%26hotelId%3D1000000115094%26contexts%3D"`);
    const pg = parseGoogleSearch(html);
    assert.equal(pg.address, '1 Chome-8-8 Umeda, Kita Ward, Osaka, 530-0001, Japan');
    assert.ok(isJapan(pg.address));
    assert.deepEqual(pickLocalPartners(pg, cidFromEntity(E)), { rakuten: '1215', jalan: '328881', traveloka: '1000000115094' });
});

test('Japanese partner ids are ignored when Google opened another hotel or ids are ambiguous', () => {
    const pg = parseGoogleSearch(page(`"rakuten.co.jp/hotelinfo/plan/1" "rakuten.co.jp/hotelinfo/plan/2"`));
    assert.equal(pickLocalPartners(pg, 'other-cid'), null);
    assert.deepEqual(pickLocalPartners(pg, cidFromEntity(E)), { rakuten: null, jalan: null, traveloka: null });
    assert.equal(isJapan('10 Bayfront Ave, Singapore 018956'), false);
});
