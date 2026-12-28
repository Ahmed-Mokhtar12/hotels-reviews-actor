// Keeps what the sites answered while a hotel name was looked up, so that new matching rules can be tried on the same answers
// for free (tools/replay.mjs). Only for our own tests: hidden input "recordAnswers".
export function createTape(saved = {}) {
    const names = saved;
    return {
        names,
        of(name) {
            const answers = (names[name] ||= {}); const asked = new Map();
            return {
                next(key) { const n = (asked.get(key) || 0) + 1; asked.set(key, n); return n > 1 ? `${key} #${n}` : key; },
                get: (k) => answers[k],
                set(k, v) { answers[k] = v === undefined ? null : v; },
            };
        },
    };
}
