"""Search-engine basics for the single-page app, served by this server.

The React app renders in the browser, so every URL used to get the same empty page. Here each public page gets its
own title, description, canonical link, social-preview tags and structured data in the first HTML response, plus a
short readable version of the page inside #root (React replaces it as soon as it starts, and it shows during a cold
start). Unknown URLs get a real 404, private pages get noindex, and robots.txt / sitemap.xml / llms.txt are generated
from the same page list the React app uses for its titles (frontend/public/seo.json).
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from html import escape
from pathlib import Path

LANGS = ["en-IN", "hi-IN", "ml-IN", "ta-IN", "te-IN", "bn-IN", "mr-IN"]


@dataclass
class WebSeo:
    dist: Path
    base_url: str

    def __post_init__(self) -> None:
        self.base_url = self.base_url.rstrip("/")
        self.template = (self.dist / "index.html").read_text(encoding="utf-8")
        cfg = json.loads((self.dist / "seo.json").read_text(encoding="utf-8"))
        self.site = cfg["site"]
        self.pages: dict[str, dict] = cfg["pages"]
        self.noindex: set[str] = set(cfg["noindex"])

    def url(self, path: str) -> str:
        return self.base_url + (path if path != "/" else "/")

    # --- HTML pages -------------------------------------------------------------------------------
    def page(self, path: str) -> tuple[str, int]:
        """The HTML for a page path ("/", "/app/lookup", ...) and its status code."""
        path = "/" + path.strip("/")
        if path in self.pages:
            return self._render(path, self.pages[path], index=True), 200
        if path in self.noindex:
            return self._render(path, None, index=False), 200
        return self._render(path, None, index=False, title="Page not found · ScamShield"), 404

    def _render(self, path: str, page: dict | None, *, index: bool, title: str | None = None) -> str:
        site = self.site
        title = (page or {}).get("title") or title or f"{site['name']}: {site['tagline']}"
        desc = (page or {}).get("description") or self.pages["/"]["description"]
        image = self.base_url + site["image"]
        head = [
            f"<title>{escape(title)}</title>",
            f'<meta name="description" content="{escape(desc)}" />',
        ]
        if index:
            head += [
                f'<link rel="canonical" href="{escape(self.url(path))}" />',
                '<meta name="robots" content="index, follow, max-image-preview:large" />',
                '<meta property="og:type" content="website" />',
                f'<meta property="og:site_name" content="{escape(site["name"])}" />',
                f'<meta property="og:title" content="{escape(title)}" />',
                f'<meta property="og:description" content="{escape(desc)}" />',
                f'<meta property="og:url" content="{escape(self.url(path))}" />',
                f'<meta property="og:image" content="{escape(image)}" />',
                '<meta property="og:image:width" content="1200" />',
                '<meta property="og:image:height" content="630" />',
                '<meta property="og:locale" content="en_IN" />',
                '<meta name="twitter:card" content="summary_large_image" />',
                f'<meta name="twitter:title" content="{escape(title)}" />',
                f'<meta name="twitter:description" content="{escape(desc)}" />',
                f'<meta name="twitter:image" content="{escape(image)}" />',
                f'<script type="application/ld+json">{self._jsonld(path, page)}</script>',
            ]
        else:
            head.append('<meta name="robots" content="noindex, follow" />')

        html = self.template
        # Replace the static title/description from index.html with this page's
        html = _drop_tag(html, "<title>", "</title>")
        html = _drop_tag(html, '<meta name="description"', "/>")
        html = html.replace("</head>", "    " + "\n    ".join(head) + "\n  </head>", 1)
        if page:
            html = html.replace('<div id="root"></div>', f'<div id="root">{self._fallback(page)}</div>', 1)
        return html

    def _fallback(self, page: dict) -> str:
        """A plain, readable version of the page for crawlers that don't run JavaScript (same words as the app)."""
        links = "".join(
            f'<li><a href="{escape(p)}">{escape(self.pages[p]["h1"])}</a></li>'
            for p in ("/app", "/app/lookup", "/help", "/accuracy")
        )
        return (
            '<main style="max-width:42rem;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,sans-serif;'
            'line-height:1.55;color:#14213d">'
            f'<p style="font-weight:600;color:#1A4FD6">{escape(self.site["name"])}</p>'
            f'<h1 style="font-size:1.75rem;line-height:1.2">{escape(page["h1"])}</h1>'
            f'<p>{escape(page["intro"])}</p>'
            f'<ul>{links}</ul>'
            "</main>"
        )

    def _jsonld(self, path: str, page: dict | None) -> str:
        site_id = self.base_url + "/#website"
        org_id = self.base_url + "/#organization"
        graph: list[dict] = [{
            "@type": "WebPage", "@id": self.url(path) + "#webpage", "url": self.url(path),
            "name": (page or {}).get("title"), "description": (page or {}).get("description"),
            "isPartOf": {"@id": site_id}, "inLanguage": "en-IN",
        }]
        if path == "/":
            graph += [
                {"@type": "Organization", "@id": org_id, "name": self.site["name"], "url": self.url("/"),
                 "logo": self.base_url + "/favicon.svg"},
                {"@type": "WebSite", "@id": site_id, "name": self.site["name"], "url": self.url("/"),
                 "publisher": {"@id": org_id}, "inLanguage": LANGS},
                {"@type": "WebApplication", "name": self.site["name"], "url": self.url("/app"),
                 "description": self.pages["/"]["description"], "applicationCategory": "SecurityApplication",
                 "operatingSystem": "Any (web browser)", "inLanguage": LANGS, "isAccessibleForFree": True,
                 "offers": {"@type": "Offer", "price": "0", "priceCurrency": "INR"},
                 "publisher": {"@id": org_id}},
            ]
        # "</" can't appear inside a <script>; JSON allows escaping the slash
        return json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False).replace("</", "<\\/")

    # --- Crawler files ----------------------------------------------------------------------------
    def robots_txt(self) -> str:
        lines = ["# ScamShield", "User-agent: *", "Allow: /"]
        lines += [f"Disallow: {p}" for p in ("/v1/", "/app/reports", "/app/settings")]
        lines += ["", f"Sitemap: {self.base_url}/sitemap.xml", ""]
        return "\n".join(lines)

    def sitemap_xml(self) -> str:
        urls = "".join(
            f"<url><loc>{escape(self.url(p))}</loc><changefreq>{v['sitemap']['changefreq']}</changefreq>"
            f"<priority>{v['sitemap']['priority']}</priority></url>"
            for p, v in self.pages.items()
        )
        return ('<?xml version="1.0" encoding="UTF-8"?>\n'
                f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n')

    def llms_txt(self) -> str:
        """A short Markdown summary for AI assistants (llmstxt.org)."""
        out = [f"# {self.site['name']}", "", f"> {self.pages['/']['description']}", "",
               "ScamShield is free and needs no account to check. Messages you check are not saved.",
               "If someone in India lost money to a scam: call 1930 or report at https://cybercrime.gov.in.", "",
               "## Pages", ""]
        out += [f"- [{v['h1']}]({self.url(p)}): {v['description']}" for p, v in self.pages.items()]
        return "\n".join(out) + "\n"


def _drop_tag(html: str, start: str, end: str) -> str:
    i = html.find(start)
    if i < 0:
        return html
    j = html.find(end, i)
    if j < 0:
        return html
    # also drop the line's leading spaces and newline
    k = html.rfind("\n", 0, i)
    return html[: k if k >= 0 else i] + html[j + len(end):]
