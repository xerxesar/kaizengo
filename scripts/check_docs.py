#!/usr/bin/env python3
"""Validate KaizenGo docs navigation and relative links.

Checks:
- every file listed in zensical.toml nav exists, is unique, and is not a stub;
- every Markdown page under docs/ is in nav unless it is a legacy redirect stub
  or a workspace README;
- every non-stub Markdown page has exactly one top-level heading;
- every relative Markdown link resolves to an existing file;
- anchor links to Markdown pages match a heading slug.

Skips fenced code blocks and inline code spans. Exits non-zero on errors.
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
NAV_FILE = ROOT / "zensical.toml"
STUB_MARKER = "legacy redirect stub"
ALLOWED_UNLINKED = {"README.md", "assets/README.md"}


def slugify(text: str) -> str:
    text = text.strip().lower()
    text = re.sub(r"[`*_~]", "", text)
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"\s+", "-", text)
    return text


def is_stub(text: str) -> bool:
    for line in text.splitlines():
        if line.strip():
            return STUB_MARKER in line.strip()
    return False


def strip_code(text: str) -> str:
    text = re.sub(r"```.*?```", "", text, flags=re.S)
    text = re.sub(r"~~~.*?~~~", "", text, flags=re.S)
    # Inline code spans (handles single and double backticks).
    text = re.sub(r"`+[^`\n]*`+", "", text)
    return text


def headings(text: str) -> set[str]:
    result: set[str] = set()
    in_fence = False
    for line in text.splitlines():
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        match = re.match(r"^(#{1,6})\s+(.*)$", line)
        if match:
            result.add(slugify(match.group(2)))
    return result


def h1_count(text: str) -> int:
    count = 0
    in_fence = False
    for line in text.splitlines():
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        if re.match(r"^#\s+\S", line):
            count += 1
    return count


def main() -> int:
    errors: list[str] = []

    nav_text = NAV_FILE.read_text(encoding="utf-8")
    nav_files = re.findall(r'"([^"]+\.md)"', nav_text)
    seen_nav: set[str] = set()
    for rel in nav_files:
        if rel in seen_nav:
            errors.append(f"duplicate nav entry: docs/{rel}")
        seen_nav.add(rel)
        if not (DOCS / rel).is_file():
            errors.append(f"nav entry missing file: docs/{rel}")

    markdown: dict[str, str] = {}
    for path in sorted(DOCS.rglob("*.md")):
        rel = path.relative_to(DOCS).as_posix()
        markdown[rel] = path.read_text(encoding="utf-8")

    nav_set = set(nav_files)
    for rel in nav_files:
        if rel in markdown and is_stub(markdown[rel]):
            errors.append(f"legacy redirect stub listed in nav: docs/{rel}")

    for rel, text in markdown.items():
        if is_stub(text):
            continue
        count = h1_count(text)
        if count != 1:
            errors.append(
                f"page must have exactly one # heading (found {count}): docs/{rel}"
            )

    anchors = {rel: headings(text) for rel, text in markdown.items()}

    for rel, text in markdown.items():
        if rel in nav_set or rel in ALLOWED_UNLINKED:
            continue
        if is_stub(text):
            continue
        errors.append(f"page not in zensical.toml nav: docs/{rel}")

    link_re = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")
    for rel, raw in sorted(markdown.items()):
        text = strip_code(raw)
        for match in link_re.finditer(text):
            raw_target = match.group(1).strip()
            if not raw_target:
                continue
            target = raw_target.split()[0]
            if target.startswith(("http://", "https://", "mailto:", "#")):
                continue
            if "#" in target:
                link_path, anchor = target.split("#", 1)
            else:
                link_path, anchor = target, ""
            link_path = link_path.split("?", 1)[0]
            if not link_path:
                resolved = rel
            elif link_path.startswith("/"):
                resolved = link_path.lstrip("/")
            else:
                resolved = os.path.normpath(
                    os.path.join(os.path.dirname(rel), link_path)
                ).replace(os.sep, "/")
            if resolved not in markdown and not (DOCS / resolved).is_file():
                errors.append(f"broken link: docs/{rel} -> {raw_target}")
                continue
            if anchor and resolved in markdown:
                if anchor.lower() not in anchors[resolved]:
                    errors.append(
                        f"missing anchor: docs/{rel} -> {raw_target}"
                    )

    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        print(f"\n{len(errors)} documentation issue(s) found.", file=sys.stderr)
        return 1

    print(
        f"Documentation checks passed: {len(nav_files)} nav pages, "
        f"{len(markdown)} Markdown files."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
