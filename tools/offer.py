"""Free offer list (read by src/offer.js at the start of every run; no new build needed).
  offer.py list
  offer.py add <apify username> [days=30] [maxReviews=20000]
  offer.py remove <apify username>
If the username is not found (hidden profile), use id:<user id>; the hotel sees it in Apify Console, Settings, Account.
Needs access to the owner's Apify account (APIFY_TOKEN, or a proxy that adds it)."""
import datetime, hashlib, json, os, re, sys, urllib.request as u
A = 'https://api.apify.com/v2/'
STORE = re.search(r'key-value-stores/(\w+)/', open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../src/offer.js')).read()).group(1)
REC = f'key-value-stores/{STORE}/records/offers'

def call(method, path, body=None):
    h = {'content-type': 'application/json'}
    if os.environ.get('APIFY_TOKEN'): h['authorization'] = 'Bearer ' + os.environ['APIFY_TOKEN']
    r = u.urlopen(u.Request(A + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode()), timeout=60).read()
    return json.loads(r) if r else None

def main():
    cmd, args = sys.argv[1], sys.argv[2:]
    offers = call('GET', REC)
    if cmd != 'list':
        user = {'id': args[0][3:], 'username': args[0]} if args[0].startswith('id:') else call('GET', 'users/' + args[0])['data']
        key = hashlib.sha256(f"hotel-reviews-offer:{user['id']}".encode()).hexdigest()
        if cmd == 'add':
            days = int(args[1]) if len(args) > 1 else 30
            until = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=days)
            offers[key] = {'maxReviews': int(args[2]) if len(args) > 2 else 20000, 'until': until.strftime('%Y-%m-%dT%H:%M:%SZ')}
        elif cmd == 'remove': offers.pop(key, None)
        else: sys.exit(__doc__)
        call('PUT', REC, offers)
        print(cmd, user['username'], key[:12])
    for k, v in call('GET', REC).items(): print(k[:12], v)

main()
