#!/usr/bin/env python3
"""
Polite, resumable scraper for the Ancient Greek-Lithuanian Dictionary
("Senosios graikų–lietuvių kalbų žodynas", VU_senoves_Graiku-Lietuviu_zodynas)
hosted on ekalba.lt.

Uses only the Python standard library and stores results in SQLite (with
optional JSONL export).
"""

import argparse
import concurrent.futures
import html
import http.cookiejar
import json
import re
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

BASE_URL = "https://ekalba.lt"
VOCAB_NAME = "VU_senoves_Graiku-Lietuviu_zodynas"
USER_AGENT = "Mozilla/5.0 (compatible; EkalbaResearchScraper/1.0)"


class EkalbaClient:
    """Thread-safe HTTP client managing ekalba.lt session and XSRF cookies."""

    def __init__(self, timeout: float = 30.0) -> None:
        self.timeout = timeout
        self._lock = threading.Lock()
        self._cj = http.cookiejar.CookieJar()
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self._cj)
        )
        self._xsrf_token: Optional[str] = None
        self.refresh_session()

    def refresh_session(self) -> None:
        with self._lock:
            self._cj.clear()
            try:
                req = urllib.request.Request(
                    f"{BASE_URL}/action/vocabulary/structures",
                    headers={"User-Agent": USER_AGENT},
                )
                self._opener.open(req, timeout=self.timeout).read()
            except urllib.error.HTTPError:
                # 405 is expected on GET; it still sets SESSION and XSRF-TOKEN cookies.
                pass
            tokens = [c.value for c in self._cj if c.name == "XSRF-TOKEN"]
            if not tokens:
                raise RuntimeError("Failed to obtain XSRF-TOKEN cookie from ekalba.lt")
            self._xsrf_token = tokens[0]

    def post_json(self, path: str, payload: Dict[str, Any], retries: int = 4) -> Dict[str, Any]:
        url = f"{BASE_URL}{path}"
        body = json.dumps(payload).encode("utf-8")
        for attempt in range(retries):
            with self._lock:
                token = self._xsrf_token or ""
            req = urllib.request.Request(
                url,
                data=body,
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "X-XSRF-TOKEN": token,
                    "User-Agent": USER_AGENT,
                },
                method="POST",
            )
            try:
                with self._opener.open(req, timeout=self.timeout) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                if e.code in (401, 403, 405) and attempt < retries - 1:
                    self.refresh_session()
                elif attempt < retries - 1:
                    time.sleep(1.5 * (2 ** attempt))
                else:
                    raise
            except (urllib.error.URLError, TimeoutError):
                if attempt < retries - 1:
                    time.sleep(1.5 * (2 ** attempt))
                else:
                    raise
        raise RuntimeError(f"Exhausted retries for POST {path}")

    def get_json(self, path: str, retries: int = 4) -> Dict[str, Any]:
        url = f"{BASE_URL}{path}"
        for attempt in range(retries):
            req = urllib.request.Request(
                url,
                headers={"Accept": "application/json", "User-Agent": USER_AGENT},
                method="GET",
            )
            try:
                with self._opener.open(req, timeout=self.timeout) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                if e.code in (401, 403) and attempt < retries - 1:
                    self.refresh_session()
                elif attempt < retries - 1:
                    time.sleep(1.5 * (2 ** attempt))
                else:
                    raise
            except (urllib.error.URLError, TimeoutError):
                if attempt < retries - 1:
                    time.sleep(1.5 * (2 ** attempt))
                else:
                    raise
        raise RuntimeError(f"Exhausted retries for GET {path}")


def init_db(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS entries (
            uuid TEXT PRIMARY KEY,
            external_id TEXT,
            headword TEXT,
            sort_header TEXT,
            meanings_json TEXT,
            entry_html TEXT,
            entry_text TEXT,
            reference_id TEXT,
            raw_xml TEXT,
            fetched_at INTEGER
        )
        """
    )
    conn.commit()
    return conn


def strip_html(raw_html: str) -> str:
    text = re.sub(r"<[^>]+>", "", raw_html)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def parse_record_xml(raw_xml: str) -> Tuple[str, List[str], str, str, str]:
    headword = ""
    meanings: List[str] = []
    entry_html = ""
    reference_id = ""

    if not raw_xml or not raw_xml.strip():
        return headword, meanings, entry_html, "", reference_id

    root = ET.fromstring(raw_xml.strip())
    for el in root.findall("el"):
        name = el.attrib.get("name", "")
        val = el.attrib.get("value", "")
        if name == "AntrastinisZodis" and not headword:
            headword = val
        elif name == "Reiksme" and val:
            meanings.append(val)
        elif name == "Straipsnelis":
            entry_html = val
        elif name == "NuorodosId":
            reference_id = val

    entry_text = strip_html(entry_html)
    return headword, meanings, entry_html, entry_text, reference_id


def sync_index(
    client: EkalbaClient,
    conn: sqlite3.Connection,
    page_size: int = 200,
    delay: float = 0.05,
) -> int:
    struct_res = client.post_json(
        "/action/vocabulary/structures", {"name": VOCAB_NAME, "full": True}
    )
    vocab_list = struct_res.get("details", {}).get("list", [])
    if not vocab_list:
        raise RuntimeError(f"Vocabulary '{VOCAB_NAME}' not found on ekalba.lt")
    vocab_uuid = vocab_list[0]["uuid"]

    first_page = client.post_json(
        "/action/vocabulary/records/public",
        {
            "vocabularyUuid": vocab_uuid,
            "page": 1,
            "pageSize": page_size,
        },
    )
    details = first_page["details"]
    total = details["totalElements"]
    page_count = details["pageCount"]

    existing_count = conn.execute("SELECT COUNT(*) FROM entries").fetchone()[0]
    if existing_count >= total:
        print(f"Index already complete ({existing_count}/{total} records).")
        return total

    print(f"Indexing {total} records across {page_count} pages (pageSize={page_size})...")

    def upsert_rows(items: List[Dict[str, Any]]) -> None:
        rows = []
        for item in items:
            m = item.get("map") or {}
            rows.append(
                (
                    item["uuid"],
                    item.get("externalId"),
                    item.get("header") or m.get("header_original"),
                    m.get("sortHeader_original") or m.get("sortHeader"),
                )
            )
        conn.executemany(
            """
            INSERT INTO entries (uuid, external_id, headword, sort_header)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(uuid) DO NOTHING
            """,
            rows,
        )
        conn.commit()

    upsert_rows(details.get("list", []))

    for page in range(2, page_count + 1):
        res = client.post_json(
            "/action/vocabulary/records/public",
            {
                "vocabularyUuid": vocab_uuid,
                "page": page,
                "pageSize": page_size,
            },
        )
        upsert_rows(res["details"].get("list", []))
        if page % 10 == 0 or page == page_count:
            print(f"  Indexed page {page}/{page_count}")
        if delay > 0:
            time.sleep(delay)

    return total


def fetch_details(
    client: EkalbaClient,
    conn: sqlite3.Connection,
    workers: int = 4,
    delay: float = 0.05,
    limit: Optional[int] = None,
) -> None:
    query = "SELECT uuid FROM entries WHERE fetched_at IS NULL"
    if limit is not None:
        query += f" LIMIT {int(limit)}"
    pending = [row[0] for row in conn.execute(query).fetchall()]

    if not pending:
        print("All indexed records have already been fetched.")
        return

    print(f"Fetching full entries for {len(pending)} records (workers={workers})...")

    def worker(rec_uuid: str) -> Tuple[str, Optional[str], str, List[str], str, str, str]:
        res = client.get_json(f"/action/vocabulary/record/{rec_uuid}?viewType=0")
        d = res["details"]
        raw_xml = d.get("content", "")
        hw, meanings, e_html, e_text, ref_id = parse_record_xml(raw_xml)
        if not hw:
            hw = d.get("header", "")
        if delay > 0:
            time.sleep(delay)
        return (
            rec_uuid,
            d.get("externalId"),
            hw,
            meanings,
            e_html,
            e_text,
            ref_id,
            raw_xml,
        )

    completed = 0
    batch: List[Tuple[Any, ...]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(worker, u): u for u in pending}
        for fut in concurrent.futures.as_completed(futures):
            u = futures[fut]
            try:
                rec_uuid, ext_id, hw, meanings, e_html, e_text, ref_id, raw_xml = fut.result()
                batch.append(
                    (
                        ext_id,
                        hw,
                        json.dumps(meanings, ensure_ascii=False),
                        e_html,
                        e_text,
                        ref_id,
                        raw_xml,
                        int(time.time()),
                        rec_uuid,
                    )
                )
                completed += 1
                if len(batch) >= 50:
                    conn.executemany(
                        """
                        UPDATE entries
                        SET external_id = COALESCE(?, external_id),
                            headword = ?,
                            meanings_json = ?,
                            entry_html = ?,
                            entry_text = ?,
                            reference_id = ?,
                            raw_xml = ?,
                            fetched_at = ?
                        WHERE uuid = ?
                        """,
                        batch,
                    )
                    conn.commit()
                    batch.clear()
                    print(f"  Fetched {completed}/{len(pending)} entries")
            except Exception as exc:
                print(f"  [WARN] Failed to fetch {u}: {exc}", file=sys.stderr)

    if batch:
        conn.executemany(
            """
            UPDATE entries
            SET external_id = COALESCE(?, external_id),
                headword = ?,
                meanings_json = ?,
                entry_html = ?,
                entry_text = ?,
                reference_id = ?,
                raw_xml = ?,
                fetched_at = ?
            WHERE uuid = ?
            """,
            batch,
        )
        conn.commit()
        print(f"  Fetched {completed}/{len(pending)} entries")


def export_jsonl(conn: sqlite3.Connection, out_path: Path) -> int:
    cursor = conn.execute(
        """
        SELECT uuid, external_id, headword, sort_header, meanings_json,
               entry_html, entry_text, reference_id
        FROM entries
        WHERE fetched_at IS NOT NULL
        ORDER BY sort_header, headword
        """
    )
    count = 0
    with out_path.open("w", encoding="utf-8") as f:
        for row in cursor:
            obj = {
                "uuid": row[0],
                "external_id": row[1],
                "headword": row[2],
                "sort_header": row[3],
                "meanings": json.loads(row[4]) if row[4] else [],
                "entry_html": row[5],
                "entry_text": row[6],
                "reference_id": row[7],
            }
            f.write(json.dumps(obj, ensure_ascii=False) + "\n")
            count += 1
    return count


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Scrape Ancient Greek-Lithuanian dictionary from ekalba.lt"
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("ekalba_gr_lt.sqlite"),
        help="Output SQLite database path (default: ekalba_gr_lt.sqlite)",
    )
    parser.add_argument(
        "--export-jsonl",
        type=Path,
        default=None,
        help="Optional path to export fetched entries as JSONL",
    )
    parser.add_argument(
        "--export-only",
        action="store_true",
        help="Skip scraping and only export existing SQLite entries to --export-jsonl",
    )
    parser.add_argument(
        "--page-size",
        type=int,
        default=200,
        help="Page size for listing records (default: 200)",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=4,
        help="Concurrent worker threads for detail requests (default: 4)",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=0.05,
        help="Polite delay in seconds per request (default: 0.05)",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Limit number of detail records to fetch (useful for testing)",
    )
    args = parser.parse_args()

    conn = init_db(args.out)
    try:
        if not args.export_only:
            client = EkalbaClient()
            sync_index(client, conn, page_size=args.page_size, delay=args.delay)
            fetch_details(
                client, conn, workers=args.workers, delay=args.delay, limit=args.limit
            )

        if args.export_jsonl is not None:
            exported = export_jsonl(conn, args.export_jsonl)
            print(f"Exported {exported} entries to {args.export_jsonl}")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
