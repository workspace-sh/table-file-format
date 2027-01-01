#!/usr/bin/env python3
"""Writes crates/table/src/phones.txt: how each country's phone numbers are written, cut down from
libphonenumber's metadata to what phones.rs reads.

    python3 edn/scripts/phone-numbers.py v9.0.46

One line a country, its columns set apart by tabs: its code (ISO 3166-1, or 001 for a number of no
country), the calling code, what's dialled before an international number (nothing: 00), what's
dialled before a national one, what that's rewritten as, and how a whole number is written without
its calling code. The main country of a shared calling code is first of it.
"""
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

version = sys.argv[1]
source = f"https://raw.githubusercontent.com/google/libphonenumber/{version}/resources/PhoneNumberMetadata.xml"
with urllib.request.urlopen(source) as page:
    root = ET.fromstring(page.read())

bare = lambda text: re.sub(r"\s+", "", text or "")
rows = []
for t in root.iter("territory"):
    dialled = bare(t.get("nationalPrefixForParsing")) or bare(t.get("nationalPrefix"))
    abroad = bare(t.get("internationalPrefix"))
    pattern = bare(t.find("generalDesc/nationalNumberPattern").text)
    row = [t.get("id"), t.get("countryCode"), "" if abroad == "00" else abroad, dialled, bare(t.get("nationalPrefixTransformRule")), pattern]
    rows.append((int(row[1]), t.get("mainCountryForCode") != "true", row[0], row))

out = Path(__file__).parent.parent / "crates/table/src/phones.txt"
head = [
    f"# From libphonenumber {version}: resources/PhoneNumberMetadata.xml, cut down by edn/scripts/phone-numbers.py.",
    "# Copyright The Libphonenumber Authors. Licensed under the Apache License, Version 2.0:",
    "# https://www.apache.org/licenses/LICENSE-2.0",
]
out.write_text("\n".join(head + ["\t".join(r[3]) for r in sorted(rows)]) + "\n")
print(f"{len(rows)} countries, {out.stat().st_size} bytes")
