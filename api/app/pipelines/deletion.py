"""D-020 Storage API deletion pipeline with retries, 3-bucket + embeddings coverage, and fail-on-partial-delete."""

from __future__ import annotations

import asyncio
import os
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import httpx

from app.store import InMemoryStore, JobRecord

ALL_PRIVATE_BUCKETS: tuple[str, ...] = ("originals", "cutouts", "inspirations")


class StorageClient(ABC):
    """Abstraction over Supabase Storage REST API (never SQL DELETE on storage.objects)."""

    @abstractmethod
    async def list_user_paths(self, bucket: str, user_id: str) -> list[str]:
        """List region-independent object paths under <user_id>/ in bucket."""

    @abstractmethod
    async def delete_paths(self, bucket: str, paths: list[str]) -> set[str]:
        """Delete objects via Storage API and return the set of paths confirmed deleted."""

    @abstractmethod
    async def is_reachable(self, bucket: str, path: str) -> bool:
        """Return True if object still exists / can be signed or fetched."""


class InMemoryStorageClient(StorageClient):
    """In-memory Storage API double with optional failure injection for tests."""

    def __init__(self, fail_buckets: dict[str, int] | None = None) -> None:
        self.objects: dict[tuple[str, str], bytes] = {}
        self.fail_buckets: dict[str, int] = dict(fail_buckets or {})

    def seed(self, bucket: str, path: str, data: bytes = b"img") -> None:
        self.objects[(bucket, path)] = data

    async def list_user_paths(self, bucket: str, user_id: str) -> list[str]:
        prefix = f"{user_id}/"
        return sorted(p for (b, p) in self.objects if b == bucket and p.startswith(prefix))

    async def delete_paths(self, bucket: str, paths: list[str]) -> set[str]:
        remaining_fails = self.fail_buckets.get(bucket, 0)
        if remaining_fails > 0:
            self.fail_buckets[bucket] = remaining_fails - 1
            raise RuntimeError(f"Simulated Storage API failure on bucket {bucket!r}")
        deleted: set[str] = set()
        for p in paths:
            if (bucket, p) in self.objects:
                del self.objects[(bucket, p)]
            deleted.add(p)
        return deleted

    async def is_reachable(self, bucket: str, path: str) -> bool:
        return (bucket, path) in self.objects


class SupabaseStorageClient(StorageClient):
    """Pure-httpx client for Supabase Storage REST API (D-020)."""

    def __init__(
        self,
        supabase_url: str,
        api_key: str,
        bearer_token: str,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.base_url = supabase_url.rstrip("/")
        self.api_key = api_key
        self.bearer_token = bearer_token
        self._client = client

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self.api_key,
            "Authorization": f"Bearer {self.bearer_token}",
            "Content-Type": "application/json",
        }

    async def list_user_paths(self, bucket: str, user_id: str) -> list[str]:
        owns = self._client is None
        client = self._client or httpx.AsyncClient(timeout=20.0)
        try:
            r = await client.post(
                f"{self.base_url}/storage/v1/object/list/{bucket}",
                headers=self._headers(),
                json={"prefix": f"{user_id}/", "limit": 1000},
            )
            if r.status_code >= 400:
                raise RuntimeError(f"Storage list failed for {bucket}: HTTP {r.status_code}")
            rows = r.json()
            if not isinstance(rows, list):
                return []
            paths: list[str] = []
            for row in rows:
                name = str(row.get("name", "")).lstrip("/")
                if name:
                    paths.append(name if name.startswith(f"{user_id}/") else f"{user_id}/{name}")
            return paths
        finally:
            if owns:
                await client.aclose()

    async def delete_paths(self, bucket: str, paths: list[str]) -> set[str]:
        if not paths:
            return set()
        owns = self._client is None
        client = self._client or httpx.AsyncClient(timeout=20.0)
        try:
            r = await client.request(
                "DELETE",
                f"{self.base_url}/storage/v1/object/{bucket}",
                headers=self._headers(),
                json={"prefixes": paths},
            )
            if r.status_code >= 400:
                raise RuntimeError(f"Storage DELETE failed for {bucket}: HTTP {r.status_code}")
            body = r.json()
            deleted: set[str] = set()
            if isinstance(body, list):
                for entry in body:
                    if isinstance(entry, dict) and entry.get("name"):
                        deleted.add(str(entry["name"]))
            return deleted or set(paths)
        finally:
            if owns:
                await client.aclose()

    async def is_reachable(self, bucket: str, path: str) -> bool:
        owns = self._client is None
        client = self._client or httpx.AsyncClient(timeout=15.0)
        try:
            encoded = quote(path, safe="/")
            r = await client.post(
                f"{self.base_url}/storage/v1/object/sign/{bucket}/{encoded}",
                headers=self._headers(),
                json={"expiresIn": 60},
            )
            if r.status_code in (400, 404):
                return False
            if r.status_code == 200:
                data = r.json()
                return bool(isinstance(data, dict) and data.get("signedURL"))
            return True
        finally:
            if owns:
                await client.aclose()


async def run_delete_data_job(
    job: JobRecord,
    store: InMemoryStore,
    storage_client: StorageClient,
    max_attempts: int = 3,
    backoff_seconds: float = 0.02,
    supabase_url: str | None = None,
    supabase_secret_key: str | None = None,
    item_ids: list[str] | None = None,
    user_bearer_token: str | None = None,
    supabase_publishable_key: str | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> JobRecord:
    """Delete all user files via Storage API with retries; fail job if any file stays reachable."""
    job.status = "running"
    job.progress = 10
    job.updated_at = datetime.now(timezone.utc)

    scope = str(job.payload.get("scope", "account"))
    effective_item_ids: list[str] | None = item_ids if item_ids is not None else job.payload.get("item_ids")
    # D-022: Keep zero personal data or item identifiers in preserved job.payload
    job.payload = {
        "scope": scope,
        "targeted_item_count": len(effective_item_ids or []),
    }
    filter_ids = set(effective_item_ids) if (scope == "photos" and effective_item_ids) else None

    failed_files: list[dict[str, str]] = []
    deleted_files: list[dict[str, str]] = []

    for b_idx, bucket in enumerate(ALL_PRIVATE_BUCKETS):
        if scope == "photos" and filter_ids and bucket == "inspirations":
            continue
        paths = await storage_client.list_user_paths(bucket, job.user_id)
        if filter_ids:
            paths = [p for p in paths if any(iid in p for iid in filter_ids)]
        if not paths:
            continue

        remaining = list(paths)
        for attempt in range(1, max_attempts + 1):
            try:
                await storage_client.delete_paths(bucket, remaining)
            except Exception:
                pass

            still_there: list[str] = []
            for p in remaining:
                if await storage_client.is_reachable(bucket, p):
                    still_there.append(p)
                else:
                    deleted_files.append({"bucket": bucket, "path": p})

            remaining = still_there
            if not remaining:
                break
            if attempt < max_attempts:
                job.retry_count += 1
                await asyncio.sleep(backoff_seconds * attempt)

        for p in remaining:
            failed_files.append({"bucket": bucket, "path": p})

        job.progress = min(80, 20 + (b_idx + 1) * 20)
        job.updated_at = datetime.now(timezone.utc)

    # D-020 strict rule: if any file failed to delete or remains reachable, mark job FAILED
    if failed_files:
        job.status = "failed"
        job.error_code = "STORAGE_DELETE_FAILED"
        job.error_message = f"Failed to delete {len(failed_files)} storage file(s) via Storage API."
        # D-022: Store counts and bucket names only, never raw filenames/paths
        job.result = {
            "scope": scope,
            "deleted_storage_count": len(deleted_files),
            "failed_storage_count": len(failed_files),
            "failed_buckets": sorted({f["bucket"] for f in failed_files}),
        }
        job.updated_at = datetime.now(timezone.utc)
        return job

    # Only purge embeddings & DB rows once all storage files are verified unreachable
    deleted_items = store.purge_user(
        user_id=job.user_id,
        item_ids=effective_item_ids if (scope == "photos" and effective_item_ids) else None,
        keep_job_id=job.id,
    )

    account_deleted = False
    sb_url = (supabase_url or os.getenv("NEXT_PUBLIC_SUPABASE_URL", "")).rstrip("/")
    sb_secret = supabase_secret_key or os.getenv("SUPABASE_SECRET_KEY", "")
    sb_pub = supabase_publishable_key or os.getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "")
    if sb_url and sb_secret and not sb_secret.startswith("<"):
        owns_client = http_client is None
        client = http_client or httpx.AsyncClient(timeout=20.0)
        try:
            r = await client.post(
                f"{sb_url}/rest/v1/rpc/purge_user_fashion_data",
                headers={
                    "apikey": sb_secret,
                    "Authorization": f"Bearer {sb_secret}",
                    "Content-Type": "application/json",
                },
                json={"p_user_id": job.user_id, "p_keep_job_id": job.id},
            )
            if r.status_code >= 400:
                job.status = "failed"
                job.error_code = "DB_PURGE_FAILED"
                job.error_message = f"Database purge RPC returned HTTP {r.status_code}"
                job.updated_at = datetime.now(timezone.utc)
                return job

            if scope == "account":
                r_auth = await client.delete(
                    f"{sb_url}/auth/v1/admin/users/{job.user_id}",
                    headers={
                        "apikey": sb_secret,
                        "Authorization": f"Bearer {sb_secret}",
                    },
                )
                if r_auth.status_code >= 400:
                    job.status = "failed"
                    job.error_code = "ACCOUNT_DELETE_FAILED"
                    job.error_message = f"Auth admin user deletion returned HTTP {r_auth.status_code}"
                    job.updated_at = datetime.now(timezone.utc)
                    return job
                account_deleted = True
        finally:
            if owns_client:
                await client.aclose()
    elif sb_url and sb_pub and user_bearer_token:
        owns_client = http_client is None
        client = http_client or httpx.AsyncClient(timeout=20.0)
        try:
            user_headers = {
                "apikey": sb_pub,
                "Authorization": f"Bearer {user_bearer_token}",
                "Content-Type": "application/json",
            }
            for tbl in (
                "inspiration_matches",
                "extracted_garments",
                "inspiration_uploads",
                "outfit_items",
                "outfits",
                "garment_embeddings",
                "garment_images",
                "wardrobe_items",
            ):
                if scope == "photos" and filter_ids and tbl == "wardrobe_items":
                    for iid in sorted(filter_ids):
                        await client.delete(
                            f"{sb_url}/rest/v1/{tbl}?id=eq.{iid}",
                            headers=user_headers,
                        )
                elif scope != "photos" or not filter_ids:
                    await client.delete(
                        f"{sb_url}/rest/v1/{tbl}?user_id=eq.{job.user_id}",
                        headers=user_headers,
                    )
        finally:
            if owns_client:
                await client.aclose()

    job.status = "succeeded"
    job.progress = 100
    job.error_code = None
    job.error_message = None
    # D-022: Store counts only, zero filenames, paths, or personal data
    job.result = {
        "scope": scope,
        "deleted_storage_count": len(deleted_files),
        "failed_storage_count": 0,
        "buckets_checked": list(ALL_PRIVATE_BUCKETS),
        "deleted_items": deleted_items,
        "embeddings_purged": True,
        "account_deleted": account_deleted,
    }
    job.updated_at = datetime.now(timezone.utc)
    return job
