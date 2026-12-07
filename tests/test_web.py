"""The built web app is served from the API at / (only when frontend/dist exists, e.g. in the Docker image)."""
import pytest

from app.main import WEB_DIST

pytestmark = pytest.mark.skipif(not (WEB_DIST / "index.html").is_file(), reason="frontend not built")


def test_pages_return_the_app(client):
    for path in ["/", "/login", "/app/report", "/app/reports?page=2"]:
        r = client.get(path)
        assert r.status_code == 200 and '<div id="root">' in r.text


def test_api_paths_are_not_swallowed(client):
    assert client.get("/health").json()["status"] == "ok"
    r = client.get("/v1/does-not-exist")
    assert r.status_code == 404 and r.headers["content-type"].startswith("application/json")


def test_no_path_traversal(client):
    assert "root:" not in client.get("/..%2F..%2F..%2Fetc%2Fpasswd").text


def test_security_headers(client):
    r = client.get("/")
    assert r.headers["X-Content-Type-Options"] == "nosniff" and r.headers["X-Frame-Options"] == "DENY"


def test_head_requests_work_for_hosts_and_monitors(client):
    r = client.head("/")
    assert r.status_code == 200 and r.content == b""
    assert client.head("/app/report").status_code == 200


# --- Search engines ---------------------------------------------------------------------------------
import json  # noqa: E402
import re  # noqa: E402

seo_built = pytest.mark.skipif(not (WEB_DIST / "seo.json").is_file(), reason="frontend built without seo.json")


def _head(html: str, pattern: str) -> list[str]:
    return re.findall(pattern, html.split("</head>")[0])


@seo_built
def test_each_public_page_has_its_own_title_description_and_canonical(client):
    pages = json.loads((WEB_DIST / "seo.json").read_text())["pages"]
    titles = set()
    for path, page in pages.items():
        r = client.get(path)
        assert r.status_code == 200, path
        assert _head(r.text, r"<title>(.*?)</title>") == [page["title"].replace("'", "&#x27;")], path
        assert len(_head(r.text, r'<meta name="description"')) == 1, path
        assert _head(r.text, r'<link rel="canonical" href="([^"]+)"')[0].endswith(path if path != "/" else "/")
        assert 'property="og:image"' in r.text and "summary_large_image" in r.text
        assert "noindex" not in r.text
        titles.add(page["title"])
        # readable without JavaScript: the page's heading is in the first HTML
        assert "<h1" in r.text.split('<div id="root">')[1]
    assert len(titles) == len(pages)


@seo_built
def test_home_page_structured_data_is_valid_json(client):
    html = client.get("/").text
    data = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S).group(1))
    types = {n["@type"] for n in data["@graph"]}
    assert {"WebSite", "Organization", "WebApplication", "WebPage"} <= types
    app = next(n for n in data["@graph"] if n["@type"] == "WebApplication")
    assert app["offers"]["price"] == "0" and "hi-IN" in app["inLanguage"]


@seo_built
def test_private_pages_are_noindex_and_unknown_pages_are_real_404s(client):
    for path in ["/login", "/register", "/app/report", "/app/settings"]:
        r = client.get(path)
        assert r.status_code == 200 and 'content="noindex, follow"' in r.text and "canonical" not in r.text
    r = client.get("/this-page-does-not-exist")
    assert r.status_code == 404 and '<div id="root">' in r.text and "noindex" in r.text  # app still shows its page


@seo_built
def test_robots_sitemap_and_llms_txt(client):
    robots = client.get("/robots.txt")
    assert robots.status_code == 200 and robots.headers["content-type"].startswith("text/plain")
    assert "Sitemap: " in robots.text and "Disallow: /v1/" in robots.text
    sm = client.get("/sitemap.xml")
    assert sm.headers["content-type"].startswith("application/xml") and sm.text.count("<url>") == 7
    assert "/login" not in sm.text
    llms = client.get("/llms.txt")
    assert llms.status_code == 200 and llms.text.startswith("# ScamShield") and "1930" in llms.text


def test_text_is_compressed_and_built_files_are_cached(client):
    r = client.get("/", headers={"Accept-Encoding": "gzip"})
    assert r.headers.get("content-encoding") == "gzip" or len(r.content) < 1000
    asset = next((WEB_DIST / "assets").glob("*.js"))
    r = client.get(f"/assets/{asset.name}", headers={"Accept-Encoding": "gzip"})
    assert r.headers["content-encoding"] == "gzip"
    assert "immutable" in r.headers["cache-control"]


def test_hsts_only_over_https(client):
    assert "strict-transport-security" not in client.get("/health").headers
    r = client.get("/health", headers={"X-Forwarded-Proto": "https"})
    assert r.headers["strict-transport-security"].startswith("max-age=31536000")
