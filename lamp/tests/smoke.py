"""Exercise the real Apache/PHP/MariaDB stack; create and remove only test records."""
import http.cookiejar
import os
import re
import urllib.error
import urllib.parse
import urllib.request

base = os.environ.get("APP_URL", "http://127.0.0.1:8004").rstrip("/")
client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

def request(path="/", **fields):
    data = urllib.parse.urlencode(fields).encode() if fields else None
    with client.open(base + path, data=data, timeout=15) as response:
        return response.geturl(), response.read().decode()

_, page = request()
token = re.search(r'name="csrf" value="([a-f0-9]{64})"', page).group(1)
ids = []
try:
    for _ in range(2):
        url, page = request(action="create", csrf=token)
        event_id = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["id"][0]
        ids.append(event_id)
        assert f"EVENT #{event_id}" in page
        assert "完整时间戳" in page
    _, page = request()
    assert page.index(f"事件 #{ids[1]}") < page.index(f"事件 #{ids[0]}")
    _, detail = request("/?id=" + ids[0])
    assert f"EVENT #{ids[0]}" in detail
    request(action="delete", csrf=token, id=ids[0])
    _, page = request()
    assert f'href="/?id={ids[0]}"' not in page
    assert f'href="/?id={ids[1]}"' in page
    print("PASS: creation, newest-first listing, detail, deletion and database persistence across requests")
finally:
    for event_id in ids:
        request(action="delete", csrf=token, id=event_id)
