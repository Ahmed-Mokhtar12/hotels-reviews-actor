import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../src/channels/vrbo.js';
import { isNameInput } from '../src/resolve.js';

test('vrbo parseTarget', () => {
    assert.equal(v.parseTarget('vrbo:63066336').hotelId, '63066336');
    assert.equal(v.parseTarget('https://www.vrbo.com/2165911?expediaPropertyId=63066336&chkin=2027-01-01').hotelId, '63066336');
    assert.equal(v.parseTarget('https://www.fewo-direkt.de/ferienwohnung/p123?expediaPropertyId=42').hotelId, '42');
    const bare = v.parseTarget('https://www.vrbo.com/2165911');
    assert.equal(bare.hotelId, null); assert.ok(bare.extra.missingExpediaId);
    assert.equal(v.parseTarget('https://www.expedia.com/h1.Hotel-Information'), null);
    assert.equal(isNameInput('https://www.vrbo.com/2165911'), false);
});
