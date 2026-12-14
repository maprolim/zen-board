"""Fake Zen Board TV: does the TV side of docs/link-protocol.md.

    python integration/tools/tv_sim.py http://192.168.68.250:8123 [--name "Living room"] [--device sim-1]

Shows the code, waits for it to be typed in the Zen Board panel, then connects to the HA
WebSocket with the token it got and prints its profile. It stays connected so you can see
the connection drop when the link is undone. The token lives only in memory.
"""

import argparse
import asyncio
import json
import time
import urllib.request

import websockets

PROFILE = {  # what the QN55Q80R reported in the TV spike
    "model": "QN55Q80R (simulated)", "tizen": "5.0", "chromium": 63,
    "resolution": [1920, 1080], "memory_mb": 2560, "max_live_video": 1,
    "codecs": ["h264", "hevc", "mjpeg"],
}


def post(url, body):
    # text/plain keeps it a "simple" request: no CORS preflight on the real TV.
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "text/plain"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r)


async def ws_session(ha, token):
    async with websockets.connect(ha.replace("http", "ws", 1) + "/api/websocket") as ws:
        await ws.recv()
        await ws.send(json.dumps({"type": "auth", "access_token": token}))
        print("auth:", json.loads(await ws.recv())["type"])
        # Live profile: the first event is the profile now, then one per change. Holding it marks the TV connected.
        await ws.send(json.dumps({"id": 1, "type": "zenboard/profile/subscribe"}))
        print("subscribe:", json.loads(await ws.recv()).get("success"))
        prof = json.loads(await ws.recv())["event"]
        print("my profile:", json.dumps(prof, ensure_ascii=False))
        if prof.get("dashboard"):
            await ws.send(json.dumps({"id": 2, "type": "lovelace/config", "url_path": prof["dashboard"]}))
            views = (json.loads(await ws.recv()).get("result") or {}).get("views", [])
            print(f"dashboard /{prof['dashboard']}:", [(v.get("type"), v.get("zenboard")) for v in views])
        print("connected; change the profile or unlink it in the tab (Ctrl+C quits)")
        try:
            async for raw in ws:
                ev = json.loads(raw).get("event")
                if ev:
                    print("profile changed:", {k: ev.get(k) for k in ("name", "zoom", "safe_area", "fill_width", "connected")})
        except websockets.ConnectionClosed as e:
            print("connection closed by HA:", e.code, e.reason or "")
        else:
            print("connection closed by HA")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ha")
    ap.add_argument("--name", default="Living room")
    ap.add_argument("--device", default="sim-qn55q80r")
    a = ap.parse_args()
    ha = a.ha.rstrip("/")
    p = post(f"{ha}/api/zenboard/pair", {"device_id": a.device, "name": a.name, "protocol": 1, "profile": PROFILE})
    print(f"\n   CODE ON THE TV:  {p['code'][:3]}-{p['code'][3:]}   (valid for {p['expires_in'] // 60} min)\n")
    while True:
        time.sleep(p["poll_interval"])
        s = post(f"{ha}/api/zenboard/pair/status", {"pair_id": p["pair_id"], "secret": p["secret"]})
        if s["status"] != "pending":
            break
    if s["status"] != "linked":
        print("code expired")
        return
    print("linked as", s["tv_id"])
    asyncio.run(ws_session(ha, s["access_token"]))


if __name__ == "__main__":
    main()
