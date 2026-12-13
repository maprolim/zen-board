# Zen Board

Home Assistant on Samsung (Tizen) TVs. The user designs the TV's dashboard in their own Home Assistant, from the PC,
and the TV shows it and obeys.

- **Zen Board TV**: Tizen web app that runs on the TV.
- **Zen Board HA**: integration (HACS) with a sidebar tab, plus an add-on that installs the app on the TV over the network.

Status: MVP working on a real TV; the road to v1 is in [docs/base-plan.md](docs/base-plan.md).

## Folders

| Folder | What it is |
|---|---|
| [`custom_components/zenboard/`](custom_components/zenboard/) | HA integration (HACS): tab, link by code, TV profiles and dashboards |
| [`integration/`](integration/) | Integration tests and tools |
| [`core/`](core/) | Card renderer (TypeScript), used by the TV app |
| [`tv/`](tv/) | Tizen web app |
| [`docs/`](docs/) | Plan, protocol and reports |
| [`spikes/`](spikes/) | Feasibility tests (history) |
| [`scripts/`](scripts/) | Repository checks |

CI (GitHub Actions) runs `tsc`, the core tests, the unsigned `.wgt` build, the integration pytest against HA,
hassfest, the HACS validation and an English-only check (`scripts/check_english.py`).

## License and notice

Apache-2.0, see [LICENSE](LICENSE). Independent project, not affiliated with the Open Home Foundation, Home Assistant or Samsung.
