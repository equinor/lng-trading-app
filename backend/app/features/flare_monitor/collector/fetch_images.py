"""Download the tracked cameras' images to the cache folder, for labelling.

    cd backend
    # the last 12 hours, through the WoodMac page (needs the Edge profile sign-in)
    uv run --group collector python -m app.features.flare_monitor.collector.fetch_images --hours 12
    # every frame of one day (or a range), through the camera API (no browser, no sign-in)
    uv run --group collector python -m app.features.flare_monitor.collector.fetch_images \\
        --date 2026-10-07 --camera 1093
    # every frame since a time (with its time zone) up to now, the same way
    uv run --group collector python -m app.features.flare_monitor.collector.fetch_images \\
        --since 2026-12-06T23:00-06:00 --camera 1577 --camera 1571

No Databricks and nothing classified. The by-hours route signs in, makes sure the cameras are on
the dashboard, and saves the images under FLARE_CACHE_DIR/<camera id>/. The by-date route calls
the camera API with the login token stored in Databricks (or WOODMAC_ACCESS_TOKEN), so it needs
neither a browser nor your WoodMac dashboard, and WoodMac keeps months of history. Only the
cameras in FLARE_CAMERAS (or the ones named with --camera) are kept. The labelling tool reads
that folder.

A date is the date in the image file names. WoodMac stamps them with a fixed UTC-5 clock all
year (no daylight saving), so 2026-10-07 means 05:00 UTC on 7 Oct to 05:00 UTC on 8 Oct.
"""

from __future__ import annotations

import argparse
import asyncio
import datetime as dt
import logging
import re
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

from app.features.flare_monitor.collector.api_source import (
    ApiCamera,
    ApiImage,
    WoodMacApi,
    token_expiry,
)
from app.features.flare_monitor.collector.api_worker import match_cameras
from app.features.flare_monitor.collector.cache import ImageCache
from app.features.flare_monitor.collector.filenames import parse_image_name
from app.features.flare_monitor.collector.settings import CollectorSettings
from app.features.flare_monitor.repository import FlareMonitorRepository

logger = logging.getLogger(__name__)

_NAME_DATE = re.compile(r"_(\d{8})_")
# WoodMac's file-name clock: UTC-5 all year, with no daylight saving.
_FILE_CLOCK = ZoneInfo("Etc/GMT+5")
_DOWNLOADS = 8
_DAY = dt.timedelta(days=1)


def fetch_days(
    api: WoodMacApi,
    token: str,
    targets: dict[str, ApiCamera],
    cache: ImageCache,
    first: dt.date,
    last: dt.date,
    since: dt.datetime | None = None,
) -> dict[str, int]:
    """Save every frame whose file name is dated from `first` to `last`. Returns new files per camera.

    With `since` (a timezone-aware time), frames taken before it are left out, so a run can start
    part-way through a day.

    The camera API answers with up to 24 hours from a start time. The file-name clock is UTC-5
    (or UTC-4 if WoodMac ever follows daylight saving), so the days are asked for from 03:00 UTC
    on the first date, in 24-hour steps, until 05:00 UTC the day after the last date.
    """
    wanted = {
        (first + dt.timedelta(days=n)).strftime("%Y%m%d")
        for n in range((last - first).days + 1)
    }
    begin = dt.datetime.combine(first, dt.time(3), tzinfo=dt.timezone.utc)
    end = dt.datetime.combine(last + _DAY, dt.time(5), tzinfo=dt.timezone.utc)
    saved: dict[str, int] = {}
    for file_id, camera in targets.items():
        frames = {}
        start = begin
        while start < end:
            for image in api.images(token, camera.api_id, start):
                match = _NAME_DATE.search(image.file_name)
                parsed = parse_image_name(image.file_name, _FILE_CLOCK)
                if (
                    match
                    and match[1] in wanted
                    and parsed
                    and parsed.camera_id == file_id
                    and (since is None or parsed.taken_at >= since)
                ):
                    frames[image.file_name] = image
            start += _DAY
        new = [
            image
            for name, image in sorted(frames.items())
            if not (cache.root / file_id / name).exists()
        ]
        with ThreadPoolExecutor(_DOWNLOADS) as pool:
            downloads = list(pool.map(_downloader(api), new))
        count = 0
        for image, data in zip(new, downloads, strict=True):
            if data:
                cache.save(file_id, image.file_name, data)
                count += 1
        saved[file_id] = count
        logger.info(
            "Camera %s: %s frame(s) dated %s to %s, %s new",
            file_id,
            len(frames),
            first,
            last,
            count,
        )
    return saved


def _downloader(api: WoodMacApi) -> Callable[[ApiImage], bytes | None]:
    def get(image: ApiImage) -> bytes | None:
        try:
            return api.download(image.url)
        except Exception as error:
            logger.warning("Could not download %s: %s", image.file_name, error)
            return None

    return get


def _stored_token(settings: CollectorSettings) -> str:
    if settings.WOODMAC_ACCESS_TOKEN:
        return settings.WOODMAC_ACCESS_TOKEN
    row = FlareMonitorRepository().load_token()
    if row is None:
        raise SystemExit(
            "No WoodMac login token is stored yet: run publish_token on a signed-in machine."
        )
    expires = row["expires_at"] or token_expiry(row["access_token"])
    if expires is not None and expires.tzinfo is None:
        expires = expires.replace(tzinfo=dt.timezone.utc)
    if expires is not None and expires <= dt.datetime.now(dt.timezone.utc):
        raise SystemExit(
            f"The stored WoodMac token expired at {expires:%Y-%m-%d %H:%M} UTC: run publish_token."
        )
    return str(row["access_token"])


def fetch_by_date(
    first: dt.date,
    last: dt.date,
    only: list[str],
    since: dt.datetime | None = None,
) -> None:
    settings = CollectorSettings()
    configured = settings.cameras()
    token = _stored_token(settings)
    api = WoodMacApi(settings.WOODMAC_API_BASE)
    listed = api.cameras(token)
    if only:
        tracked = {
            camera_id: configured[camera_id]
            for camera_id in only
            if camera_id in configured
        }
        unknown = [camera_id for camera_id in only if camera_id not in configured]
        if unknown:
            raise SystemExit(
                f"Not in FLARE_CAMERAS: {', '.join(unknown)}. Add them there first."
            )
    else:
        tracked = configured
    targets = match_cameras(listed, tracked)
    if not targets:
        raise SystemExit("No cameras to fetch.")
    cache = ImageCache(settings.cache_dir, settings.FLARE_CACHE_HOURS)
    saved = fetch_days(api, token, targets, cache, first, last, since)
    print(  # noqa: T201
        f"Saved {sum(saved.values())} new image(s) to {settings.cache_dir.resolve()} "
        f"for {first} to {last}"
        + (f", from {since.isoformat(timespec='minutes')}" if since else "")
    )
    for camera_id, count in sorted(saved.items(), key=lambda item: int(item[0])):
        plant = configured[camera_id].plant if camera_id in configured else ""
        print(f"  {camera_id:>5}  {count:>4}  {plant}")  # noqa: T201


async def fetch(hours: int, max_seconds: int) -> None:
    # Imported here so the by-date route works without Playwright installed.
    from playwright.async_api import async_playwright

    from app.features.flare_monitor.collector.cameras import (
        ensure_cameras,
        limit_history,
    )
    from app.features.flare_monitor.collector.session import (
        remember_session,
        sign_in,
    )
    from app.features.flare_monitor.collector.worker import MapReader

    settings = CollectorSettings()
    cameras = settings.cameras()
    cache = ImageCache(settings.cache_dir, settings.FLARE_CACHE_HOURS)
    async with async_playwright() as playwright:
        session = await sign_in(playwright, settings)
        try:
            await limit_history(session.context, hours)
            await ensure_cameras(
                session.page, [c.plant for c in cameras.values() if c.plant]
            )
            reader = MapReader(session, settings)
            images = await reader.read_until_idle(max_seconds)
            await remember_session(session, settings)
        finally:
            await session.close()

    saved = 0
    per_camera: dict[str, int] = {}
    for name, data in images:
        parsed = parse_image_name(name, settings.image_timezone)
        if parsed is None or (cameras and parsed.camera_id not in cameras):
            continue
        path = settings.cache_dir / parsed.camera_id / parsed.file_name
        if not path.exists():
            cache.save(parsed.camera_id, parsed.file_name, data)
            saved += 1
        per_camera[parsed.camera_id] = per_camera.get(parsed.camera_id, 0) + 1
    print(  # noqa: T201
        f"Saved {saved} new image(s) to {settings.cache_dir.resolve()} "
        f"({len(per_camera)} camera(s), {len(images)} loaded in total)"
    )
    for camera_id, count in sorted(per_camera.items(), key=lambda item: int(item[0])):
        label = cameras[camera_id].plant if camera_id in cameras else ""
        print(f"  {camera_id:>5}  {count:>4}  {label}")  # noqa: T201


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--hours", type=int, default=12, help="hours of history to load"
    )
    parser.add_argument(
        "--max-seconds", type=int, default=300, help="longest wait for images"
    )
    parser.add_argument(
        "--date",
        type=dt.date.fromisoformat,
        help="fetch every frame dated this day (YYYY-MM-DD) from the camera API instead",
    )
    parser.add_argument(
        "--since",
        type=dt.datetime.fromisoformat,
        help=(
            "fetch every frame taken at or after this time, up to now, from the camera API, "
            "for example 2026-12-06T23:00-06:00 (the time zone is required)"
        ),
    )
    parser.add_argument(
        "--to",
        type=dt.date.fromisoformat,
        help="with --date, the last day to fetch (default: the same day)",
    )
    parser.add_argument(
        "--camera",
        action="append",
        default=[],
        help="with --date or --since, only this camera id (repeat for several; default: all in FLARE_CAMERAS)",
    )
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    # The image links are signed, so keep the HTTP client from logging them.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    if args.since is not None:
        if args.date is not None:
            raise SystemExit("Use --date or --since, not both")
        if args.since.tzinfo is None:
            raise SystemExit(
                "--since needs a time zone, for example 2026-12-06T23:00-06:00"
            )
        first = args.since.astimezone(_FILE_CLOCK).date()
        today = dt.datetime.now(dt.timezone.utc).astimezone(_FILE_CLOCK).date()
        fetch_by_date(first, max(args.to or today, first), args.camera, args.since)
        return
    if args.date is not None:
        last = args.to or args.date
        if last < args.date:
            raise SystemExit("--to must not be before --date")
        fetch_by_date(args.date, last, args.camera)
        return
    asyncio.run(fetch(args.hours, args.max_seconds))


if __name__ == "__main__":
    main()
