# TV power: on, off and keys without other integrations

Each linked TV gets a **Power** switch (`switch.<tv>_power`, on the TV's Zen Board device). The tab's power button,
Calling Dashboards and your automations use it. Zen Board talks to the TV itself, so the Samsung TV and Wake-on-LAN
integrations are not needed.

| What | How |
| --- | --- |
| State | `GET http://<tv>:8001/api/v2/`, every 10 s: on when it answers with `PowerState` `on` (or no `PowerState`). No answer, or `standby`, is off |
| Turn on | Wake-on-LAN magic packet to every MAC the TV has (cable and Wi-Fi), to the broadcast address of each HA network, every 3 s until the TV answers (up to 60 s) |
| Turn off | `KEY_POWER` over the remote channel (`wss://<tv>:8002/api/v2/channels/samsung.remote.control`), only when the TV is on (the key toggles) |
| Remote keys, open the app | the same channel (`remote.send_command`, see [remote.md](remote.md); `ed.apps.launch` for Calling Dashboards) |

## What Zen Board learns, and when

- **IP**: the address the TV paired from, and the one the TV app reports on every connect (`zenboard/net`). The last
  four are kept and tried together, so a TV that moves between cable and Wi-Fi is found on either.
- **MACs**: the TV app reports both (Tizen `ETHERNET_NETWORK` and `WIFI_NETWORK`); the TV's API adds the Wi-Fi one.
- **Remote token**: right after linking, Zen Board opens the remote channel once. Some TVs ask "Allow?" then: accept
  it. If the TV later refuses (the device was removed in its **Device Connection Manager**), the token is dropped and
  the next key asks again.

## Limits

- A TV in deep standby only wakes with **Settings > General > Network > Expert Settings > Power On with Mobile** on.
  On a 2019 Samsung on Wi-Fi this worked; with the network cable the packet was ignored.
- HA must be on the same network (broadcast) as the TV.
