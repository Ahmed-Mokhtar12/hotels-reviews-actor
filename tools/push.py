"""Send the committed files to one Apify version and build it: python3 tools/push.py <version> <tag>  (0.10 beta, 0.8 latest).
Publishing to `latest` needs the owner's OK every time."""
import json, os, subprocess, sys, time, urllib.request as u

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
ver, tag = sys.argv[1], sys.argv[2]
API = 'https://api.apify.com/v2/'
ACT = API + 'acts/pzqeBqboL7YKscNSf/'


def call(method, url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = u.Request(url, method=method, data=data, headers={'content-type': 'application/json', 'authorization': 'Bearer x'})
    return json.load(u.urlopen(req, timeout=90))['data']


if subprocess.check_output(['git', 'status', '--porcelain'], text=True).strip():
    sys.exit('Commit first: a build must match a commit.')
names = [n for n in subprocess.check_output(['git', 'ls-files'], text=True).split() if not n.startswith(('test/', 'tools/', '.github/'))]
files = [{'name': n, 'format': 'TEXT', 'content': open(n, encoding='utf-8').read()} for n in names]
cur = call('GET', ACT + 'versions/' + ver)
print('env', [e['name'] for e in cur.get('envVars') or []], 'tag', cur.get('buildTag'))
call('PUT', ACT + 'versions/' + ver, {'sourceType': 'SOURCE_FILES', 'buildTag': tag, 'sourceFiles': files})
b = call('POST', ACT + f'builds?version={ver}&tag={tag}', {})
while b['status'] in ('READY', 'RUNNING'):
    time.sleep(3)
    b = call('GET', API + 'actor-builds/' + b['id'])
print(b['id'], b['buildNumber'], b['status'])
