from html import escape
from html.parser import HTMLParser
import re
from typing import List, Set, Tuple


ALLOWED_TAGS: Set[str] = {
    "section",
    "article",
    "header",
    "div",
    "span",
    "h1",
    "h2",
    "h3",
    "h4",
    "p",
    "ul",
    "ol",
    "li",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "strong",
    "b",
    "em",
    "i",
    "mark",
    "code",
    "hr",
    "br",
    "small",
    "blockquote",
}

VOID_TAGS: Set[str] = {"hr", "br"}
BLOCKED_CONTENT_TAGS: Set[str] = {"script", "style", "iframe", "object", "embed", "svg", "math"}
ALLOWED_ATTRS: Set[str] = {"class", "colspan", "rowspan"}


class _ClinicalHTMLSanitizer(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self._chunks: List[str] = []
        self._skip_depth: int = 0

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        if tag_lower in BLOCKED_CONTENT_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth > 0 or tag_lower not in ALLOWED_TAGS:
            return
        safe_attrs: List[str] = []
        for name, value in attrs:
            attr_lower = name.lower()
            if attr_lower.startswith("on") or attr_lower not in ALLOWED_ATTRS:
                continue
            if value is not None:
                clean_val = re.sub(r"(?i)javascript:|data:|expression\(", "", value)
                safe_attrs.append(f'{attr_lower}="{escape(clean_val, quote=True)}"')
        attr_str = f" {' '.join(safe_attrs)}" if safe_attrs else ""
        self._chunks.append(f"<{tag_lower}{attr_str}>")

    def handle_endtag(self, tag: str) -> None:
        tag_lower = tag.lower()
        if tag_lower in BLOCKED_CONTENT_TAGS:
            if self._skip_depth > 0:
                self._skip_depth -= 1
            return
        if self._skip_depth > 0 or tag_lower not in ALLOWED_TAGS or tag_lower in VOID_TAGS:
            return
        self._chunks.append(f"</{tag_lower}>")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(escape(data, quote=False))

    def handle_entityref(self, name: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(f"&#{name};")

    def get_html(self) -> str:
        return "".join(self._chunks).strip()


def sanitize_clinical_html(raw_html: str) -> str:
    cleaned = (raw_html or "").strip()
    fence_match = re.match(r"^```(?:html)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    if "<" not in cleaned or ">" not in cleaned:
        paragraphs = [f"<p>{escape(line.strip())}</p>" for line in cleaned.splitlines() if line.strip()]
        return "<section class=\"brief-section\">" + "".join(paragraphs) + "</section>"
    parser = _ClinicalHTMLSanitizer()
    parser.feed(cleaned)
    parser.close()
    result = parser.get_html()
    return result or "<section class=\"brief-section\"><p>No clinical brief generated.</p></section>"
