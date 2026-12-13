"""The unsigned Zen Board TV package: from a GitHub release, or a file the user uploaded."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import aiohttp

from . import APP_ID
from .errors import InstallerError
from .vendor.samstream.signing import SigningError, package_app_id, package_version

ASSET_NAME = "zenboard-tv.wgt"
_TIMEOUT = aiohttp.ClientTimeout(total=60)
_HEADERS = {"Accept": "application/vnd.github+json", "User-Agent": "zenboard-installer"}


@dataclass
class Release:
    tag: str
    prerelease: bool
    url: str

    @property
    def version(self) -> str:
        return self.tag.removeprefix("v")


def pick_release(releases: list[dict], channel: str) -> Release | None:
    """The newest published release (pre-releases only on the beta channel) with the app package."""
    for item in releases:
        if item.get("draft") or (item.get("prerelease") and channel != "beta"):
            continue
        for asset in item.get("assets", []):
            if asset.get("name") == ASSET_NAME:
                return Release(item["tag_name"], bool(item.get("prerelease")), asset["browser_download_url"])
    return None


async def latest(session: aiohttp.ClientSession, repo: str, channel: str) -> Release:
    url = f"https://api.github.com/repos/{repo}/releases?per_page=20"
    try:
        async with session.get(url, headers=_HEADERS, timeout=_TIMEOUT) as response:
            if response.status != 200:
                raise InstallerError("no_release", f"GitHub answered {response.status} for {repo}'s releases")
            releases = await response.json()
    except (aiohttp.ClientError, TimeoutError) as err:
        raise InstallerError("no_release", f"Cannot reach GitHub: {err}") from err
    release = pick_release(releases, channel)
    if release is None:
        raise InstallerError("no_release", f"{repo} has no release with {ASSET_NAME}")
    return release


def check_package(wgt: bytes) -> str:
    """Validate a Zen Board package and return its version."""
    try:
        app_id = package_app_id(wgt)
        version = package_version(wgt)
    except SigningError as err:
        raise InstallerError("bad_package", str(err)) from err
    if app_id != APP_ID:
        raise InstallerError("bad_package", f"This package is {app_id}, not Zen Board ({APP_ID})")
    return version


async def download(session: aiohttp.ClientSession, release: Release, cache: Path) -> bytes:
    """The release's package, from the cache when already downloaded."""
    name = re.sub(r"[^A-Za-z0-9._-]", "_", release.tag)
    path = cache / f"{name}.wgt"
    if path.exists():
        return path.read_bytes()
    try:
        async with session.get(release.url, headers={"User-Agent": "zenboard-installer"}, timeout=_TIMEOUT) as response:
            if response.status != 200:
                raise InstallerError("no_release", f"Download of {release.url} answered {response.status}")
            data = await response.read()
    except (aiohttp.ClientError, TimeoutError) as err:
        raise InstallerError("no_release", f"Cannot download the app: {err}") from err
    check_package(data)
    cache.mkdir(parents=True, exist_ok=True)
    for old in cache.glob("*.wgt"):  # keep only the newest download
        old.unlink()
    path.write_bytes(data)
    return data


def version_tuple(version: str | None) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", version or "")[:3])
