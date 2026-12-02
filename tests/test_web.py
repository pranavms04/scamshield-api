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
