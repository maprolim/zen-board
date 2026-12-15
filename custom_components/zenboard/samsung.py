"""A Samsung Tizen TV on the local network, without Home Assistant's samsungtv: REST info and the remote WebSocket."""

from __future__ import annotations

import asyncio
import base64

import aiohttp

NAME = base64.b64encode(b"Zen Board").decode()  # how Zen Board shows in the TV's Device Connection Manager
INFO_TIMEOUT = 2  # seconds: a TV that is on answers at once
ALLOW_TIMEOUT = 35  # seconds: the TV's "Allow Zen Board?" prompt waits 30 s on the first connect


class Unauthorized(Exception):
    """The TV refused the remote (the user denied it, or removed Zen Board from the TV's device list)."""


async def info(session: aiohttp.ClientSession, ip: str) -> dict | None:
    """The `device` part of the TV's REST info, or None when nothing answers at that address (TV off, or moved)."""
    try:
        async with asyncio.timeout(INFO_TIMEOUT), session.get(f"http://{ip}:8001/api/v2/") as resp:
            device = (await resp.json(content_type=None)).get("device")
    except (aiohttp.ClientError, TimeoutError, ValueError, AttributeError):
        return None
    return device if isinstance(device, dict) else None


async def send(session: aiohttp.ClientSession, ip: str, token: str | None, messages: list[dict]) -> str | None:
    """Sends `messages` on the TV's remote channel. Returns the token to keep: the TV gives one on the first connect."""
    url = f"wss://{ip}:8002/api/v2/channels/samsung.remote.control?name={NAME}" + (f"&token={token}" if token else "")
    async with asyncio.timeout(ALLOW_TIMEOUT), session.ws_connect(url, ssl=False) as ws:  # the TV's certificate is self-signed
        while True:
            msg = await ws.receive_json()  # TypeError when the TV closes instead
            if msg.get("event") == "ms.channel.unauthorized":
                raise Unauthorized
            if msg.get("event") == "ms.channel.connect":
                break
        for m in messages:
            await ws.send_json(m)
        await asyncio.sleep(0.5)  # closing at once can drop the last key
    return (msg.get("data") or {}).get("token") or token
