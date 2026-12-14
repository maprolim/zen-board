# HAT distribution research

> Background document (history or research), not user instructions. Current docs: [README](../README.md), [docs index](README.md).

Session C of wave 1. Web research on 2026-12-13, no code. Legend: **[confirmed]** comes from an official page or source code I read; **[report]** comes from a forum/user; **[uncertain]** no source found, it is inference.

(HAT, "HA Tizen", was the project's working name; it is now Zen Board.)

## Summary

- It is **feasible** to sign and install a `.wgt` from a Linux add-on without Tizen Studio. The Samstream project already does it (`sdb` client and signing in pure Python, certificate issued by Samsung's server). The only human step is **one Samsung login in the browser**.
- The **Samsung store** does not work for Brazil as a regular individual: a public seller only publishes in the US. It stays a nice-to-have, depending on a contract with Samsung.
- The **trademark**: no clear naming policy published. "HA Tizen" is the riskiest name; "HAT" alone is safer. Ask the Open Home Foundation.
- **There is no** other HA dashboard web app for Tizen TVs (that I found). Samstream is the closest neighbor (camera, notification, remote control), and the main source of lessons.

---

## 1. Samsung developer certificate

**Validity.** Samsung does not state the term on the certificate creation page ([official doc](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html)). Samstream documents that the certificate "lasts one year" and warns before it expires ([repo](https://github.com/Mrslimon/samstream), setup docs) **[project report, not Samsung's]**. A forum user also mentions a certificate with DUID and a 1-year expiry ([Samsung forum](https://forum.developer.samsung.com/t/smart-tv-certificaate-issue/22914?page=2)) **[report]**. Working conclusion: **~1 year [uncertain, not official]**. Samstream's code (`samsung_cert.py`) fixes no term, it only reads `not_after` from the issued certificate.

**Two certificates.** The *author* one (the developer's identity, the key that must stay the same across updates: "must be signed with the same author certificate as the original application") and the *distributor* one (lists the DUIDs of the authorized TVs). A Samsung TV needs the Samsung certificate, not Tizen's generic one ([forum](https://forum.developer.samsung.com/t/smart-tv-certificaate-issue/22914?page=2)) **[report]**. But Jellyfin's guide says a plain Tizen certificate works in some cases and Samsung's is plan B ([jellyfin-tizen](https://github.com/jellyfin/jellyfin-tizen)); on recent TVs, TizenBrew requires the Samsung login from Tizen 7 on ([docs](https://github.com/reisxd/TizenBrew/blob/main/docs/README.md)). The author's TV (Tizen 5) is old; **which path works on it only the TV spike can tell**.

**DUID limit.** Not in the official docs I read. Reports conflict: "up to 10 devices per profile" ([issue tizen-docs#1695](https://github.com/Samsung/tizen-docs/issues/1695)) and "max. 50 DUIDs per list file" (an answer attributed to Samsung on a forum, seen only in a search summary). **[uncertain]** For HAT: a home has few TVs; the limit only matters if one certificate is shared by many users (it will not be, see item 2).

**What happens on expiry / when developer mode is turned off.** **No source I read answers it.** The question is in issue [tizen-docs#1695](https://github.com/Samsung/tizen-docs/issues/1695) without an answer; Samstream does not document it either. **[uncertain]** What is known:
- Even without a valid certificate, the installed app carries an embedded signature; whether the app *stops opening* on expiry is the point to test. I claim nothing.
- A factory reset of the TV deletes developer apps and developer mode **[reasonable inference]**; the plan already has the add-on reinstall.
- TizenBrew reports: installing through the device manager lasts only 30 days ("30-day install") while the CLI one is permanent (search summary; the docs I read do not explain why) **[uncertain]**.

**Action for spike A:** record the real certificate's issue and expiry dates and, after it expires (or by moving the TV's clock forward, if possible), watch whether the app opens. That settles the question.

## 2. Signing and installing a `.wgt` from an add-on (Linux, no GUI)

**Answer: yes, with a single human Samsung login.**

### Path A: official Tizen CLI (`tizen`, `sdb`)
- Works on Linux without a GUI: `tizen package -t wgt -s <profile> -- <folder>`, `tizen security-profiles add` (imports a `.p12`), `tizen install -n app.wgt -t <TV>`, `sdb connect <ip>` ([Tizen CLI docs](https://docs.tizen.org/application/tizen-studio/common-tools/command-line-interface/), [usage gist](https://gist.github.com/joselcvarela/0f3f2d27fdd2b61f0f2285f0b1f31eca)). Jellyfin uses exactly that ([jellyfin-tizen](https://github.com/jellyfin/jellyfin-tizen)).
- **Creating** the Samsung certificate is a GUI flow (Certificate Manager) with a Samsung account login ([doc](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html)). I found no 100% CLI Samsung creation. But once created, the `.p12` can be **imported** into the headless profile.
- Cons for an add-on: Tizen Studio/CLI is heavy (Java, several hundred MB), its own installer, and there are reports of author password errors in Docker ([forum](https://forum.developer.samsung.com/t/solved-cant-package-tv-app-using-docker/22987)) **[report]**.

### Path B: our own reimplementation (proven by Samstream)
[Samstream](https://github.com/Mrslimon/samstream) (Apache-2.0) shows Tizen Studio can be avoided entirely. Read in the code (`lib/aiosamstream/src/aiosamstream/`, **[confirmed in the code, not tested by me]**; the lib's README says "skeleton", but the modules have logic):
- **Samsung login:** the add-on generates a code; the user runs `npx samstream-signin <HA-url> <code>` on the PC, which opens `account.samsung.com` in the browser and gets the callback on `http://localhost:4794/signin/callback` (Samsung only accepts that redirect), relaying the token to HA. That is why a step on the PC is needed.
- **Certificates:** with the token, the code calls Samsung's CA server (`svdca.samsungqbe.com`: `/apis/v3/authors`, `/apis/v1/distributors`, `/apis/v3/distributors`) with `developer_type=Individual`, `public` level, and locally generated CSRs. The TV's DUID goes into the distributor certificate.
- **Signing:** `signing.py` rewrites the zip with `author-signature.xml` and `signature1.xml` (W3C widget signature, SHA-512, RSA). No `tizen` CLI.
- **Install:** `sdb.py` is an `sdb` client in Python (TCP port 26101, ADB-style framing); gets the DUID (`getduid`), sends the `.wgt` through `sync:` and installs with `vd_appinstall`.
- **Risk:** these are **undocumented** Samsung endpoints; they may change. The values (client id etc.) come from Apps2Samsung/Tizen Studio's behavior.

### What needs a Samsung login and what is automated
| Step | Samsung login? | Automatable in the add-on? |
|---|---|---|
| Issue author/distributor certificate | **Yes, once** (the user's browser) | Only the relay/callback; the click is human |
| Keep `.p12`/keys | No | Yes (the add-on's persistent storage, with export/import) |
| Get the TV's DUID | No | Yes (`getduid` over sdb) |
| Sign the `.wgt` | No | Yes (Tizen CLI or our own code) |
| Install/update on the TV | No | Yes (sdb, with developer mode on) |
| New TV | **Yes, a new distributor certificate** (Samstream says "sign in again") | Partial |

**Network and TV requirements** (from Samstream, **[project report]**): developer mode on; the developer host IP on the TV must be the **add-on host's** (a single IP, and the TV needs a full restart when it changes); add-on with host networking; correct TV clock (the error "Invalid format of certificate in signature" may be a clock in 1970 because of blocked time DNS); HA's native Samsung integration causes "Allow?" pop-ups. Samstream reports working on a 2019 Q80 and an RU7020 (Tizen 5), "not everything was tested".

**Recommendation for this item:** for the MVP, Tizen Studio by hand (as in the plan). For the v1 add-on, **copy Samstream's approach (path B)** or, if we do not want to depend on undocumented endpoints, package the Tizen CLI and have the user generate and import the `.p12`. Before reusing code, read the license (Apache-2.0, requires notice) and the `tizen-sdb` (MIT) it cites.

## 3. Community tools

| Tool | How it works | Useful for HAT? |
|---|---|---|
| **Jellyfin Tizen** ([repo](https://github.com/jellyfin/jellyfin-tizen)) | Not in the store. Everyone builds it, signs it with their own certificate and installs it with `tizen install`/`sdb`. | The "manual" model. Useful as fallback documentation (HA without add-ons). |
| **Samsung-Jellyfin-Installer** ([repo](https://github.com/skelzer/Samsung-Jellyfin-Installer)) | Desktop app (Win/Linux/macOS), based on Apps2Samsung: detects the TV, handles the certificate, installs. I did not read the wiki; whether it asks for a Samsung account is **[uncertain]**. | UX reference. Runs on the PC, not in HA. |
| **Jellyfin-for-Tizen-installer in Docker** ([Docker Hub](https://hub.docker.com/r/e7db/jellyfin-for-tizen-installer)) | `docker run --network=host ... TV_IP`. How it signs is **[uncertain, undocumented]**; image ~4 years old, probably pre-Tizen 7. | Proof of concept of an installer in a container, but outdated. |
| **TizenBrew** ([docs](https://github.com/reisxd/TizenBrew/blob/main/docs/README.md)) | Tizen app that runs "modules" (sites/mods) on the TV. Installed by a desktop installer or CLI; Tizen 7+ asks for a Samsung login to create the certificate; 2024+ TVs (Tizen 8+) may require rebuilding. | **Little.** Runs remote sites, does not solve distributing our `.wgt`. Could be a fallback for whoever does not want the add-on (open HA as a site in a module), but loses full `tvinputdevice`/AVPlay **[uncertain]**. |
| **AeroTizen** ([repo](https://github.com/helalaou/AeroTizen), MIT) | Desktop CLI: `certs` (opens the Samsung login in the browser), `install` (downloads, signs, installs; takes a local `.wgt`). Tizen 5+. | Shows that the "browser login + sign + sdb" flow is standard in the community. Reference for keeping certificates to update. |
| **Samstream** | See items 2 and 6. | **The best model for the add-on.** |

**General lesson:** there is no path without developer mode + a Samsung certificate. The tools only differ in how much they hide it. HAT should hide everything behind the tab/add-on, leaving the user: turn on developer mode with HA's IP, and one Samsung login.

## 4. Samsung store (TV Seller Office)

Sources: [becoming a member](https://developer.samsung.com/tv-seller-office/guides/membership/becoming-seller-office-member.html), [membership FAQ](https://developer.samsung.com/tv-seller-office/faq/tv-seller-office-membership.html), [publication process](https://developer.samsung.com/tv-seller-office/guides/applications/tv-app-publication-process.html), [certification FAQ](https://developer.samsung.com/tv-seller-office/faq/certification-process.html), [age rating](https://developer.samsung.com/tv-seller-office/checklists-for-distribution/age-rating.html).

- **Individual:** there is an "Individual" account type, without a registration number **[confirmed]**. Signup uses a Samsung account, e-mail, country. Nothing requires a company ID.
- **Brazil:** a new seller is a **Public Seller** and "can only release in the United States" ([guide](https://developer.samsung.com/tv-seller-office/guides/membership/becoming-seller-office-member.html)). For other countries one must become a **Partner**, with an **offline contract** with Samsung ([FAQ](https://developer.samsung.com/tv-seller-office/faq/tv-seller-office-membership.html)). Brazil is not mentioned anywhere on these pages. **So, for a Brazilian individual, the store in Brazil depends on a contract with Samsung [my conclusion; no specific confirmation found]**.
- **Cost:** no fee mentioned on the pages read **[not stated, which is no proof it is free]**. Commercial terms: talk to Samsung's Content Manager.
- **Review:** upload the package (WGT), app details, pick TV model groups, Samsung's test, notification. **Timeline not stated**; depends on testers and fix rounds; expediting can be requested through a "1:1 Q&A" ticket.
- **Requirements relevant to HAT:**
  - The app must reach content on a **real** server; do not submit an app that only reaches test servers.
  - An app with login must provide test credentials; missing ones or an untestable feature is a **critical failure**.
  - **Local server (LAN):** not covered on the pages **[uncertain]**. Inference: the reviewer cannot reach the user's HA. A public demo HA would be needed for Samsung to test. Real risk of rejection.
  - Age rating: self-assessment subject to approval. The MJ/DEJUS certificate mentioned refers to **games**; for regular apps the page does not mention it.
  - Updating an app requires the same author key.
- **Conclusion:** the store is a long, bureaucratic path with a chance of rejection because of the local server. It stays a **nice-to-have**; open a 1:1 ticket only when there is interest.

## 5. The "Home Assistant" trademark

Sources: [Name and logo (contributors)](https://contributors.home-assistant.io/brand/name-and-logo/), [logo README](https://github.com/home-assistant/assets/blob/master/logo/README.md), [US trademark application, Justia](https://trademarks.justia.com/794/32/home-79432098.html), [brands repo](https://github.com/home-assistant/brands), [Works with HA guide](https://works-with.home-assistant.io/resources/wwha-compliance-guide/).

- **Owner:** the Open Home Foundation (OHF) owns the name and the logo; there is a trademark application for "HOME ASSISTANT" ([Justia](https://trademarks.justia.com/794/32/home-79432098.html)).
- **Logo:** an OHF trademark, "not available for commercial use without written permission". Commercial use = promoting a product/service **for sale** (logo README). The brands repo says custom integrations should **not** use HA-branded images, to avoid confusing users.
- **Name:** **I found no published rule** about using "Home Assistant" in a third-party project's name **[uncertain]**. The page `home-assistant.io/trademark-policy/` does not exist (404). HA's Apache-2.0 license grants no trademark use.
- **Community practice [observation, not policy]:** there are many free projects "for Home Assistant"; the OHF reacts to commercial cases (there is a discussion about an ESPHome product in a crowdfunding campaign, [forum](https://community.home-assistant.io/t/esphome-studio-on-kickstarter-in-violation-of-open-home-foundation-trademark-rights/977029)).
- **"HA Tizen" / "HAT":**
  - "HA" alone is not the trademark, but "HA Tizen" reads as "Home Assistant Tizen" and suggests an official project. **Medium risk.**
  - "HAT" is neutral, but people will explain it as "Home Assistant Tizen". The name itself does not mention the trademark.
  - Descriptive phrases ("dashboard for Home Assistant on Samsung TVs") are the most defensible use. Avoid the house logo and avoid suggesting endorsement.
- **Recommendation:** adopt a distinct name of our own (or just "HAT") with the description "for Home Assistant"; do not use the logo; include a notice "not affiliated with the Open Home Foundation or Samsung"; and **ask the OHF by e-mail** (general contact listed: `hello@openhomefoundation.org`, [OHF's GitHub](https://github.com/OpenHomeFoundation); a specific trademark contact is **not confirmed**) before a public launch. Free and open source use lowers the risk; charging raises it.
- **Samsung:** "Samsung" and "Tizen" are trademarks too. Avoid "Samsung" in the app's name; use it only descriptively ("for Samsung Tizen TVs") **[good practice, no source read]**.

## 6. Existing projects

No project I found delivers an **HA dashboard as a `.wgt` web app on the TV**. The closest:

- **Samstream** ([repo](https://github.com/Mrslimon/samstream), Apache-2.0; [community post](https://community.home-assistant.io/t/i-made-a-samsung-tv-integration-that-knock-off-smartthing-and-control-it-fully-local-puts-your-cameras-and-alerts-on-the-screen-with-reverse-engineered-local-control/1036593)): an HA integration (HACS/Marketplace) that installs a Tizen app on the TV, shows **cameras**, full-screen messages, notifications, remote control. Needs HA 2026.5+. Same design as HAT (integration + install over the network). Tested on a 2023 QN800C and a 2024 Frame (Tizen 9), reports on 2019 (Tizen 5). No camera audio during Netflix/YouTube. **Not a user-designable dashboard**, and the local integration may fight the SmartThings app ("while on, SmartThings does not control this TV").
- **ha-samsungtv-smart / official Samsung integration:** control the TV from HA; they put no panel on the TV.
- **HAGearS3 / Tizen-HA:** HA on Tizen watches; not TVs.

**What to learn from Samstream:**
1. A Samsung login flow by code + a relay on the PC is acceptable for end users.
2. Keep the certificate and keys persisted, with export/import; warn before expiry.
3. A distributor certificate only covers the TVs it was issued for; a new TV asks for a new login.
4. Common errors to document from the start: developer mode with the right IP, a full TV restart, the TV's clock, `118` on install.
5. Host networking in the add-on; the TV should only be able to call back HA's IP.
6. Reuse, or at least compare with, `aiosamstream` before writing our installer. Ask its author whether they would like to collaborate, instead of duplicating (HAT's difference: designable dashboard, TV profile, cards).
7. I did not read the `ca/`, `tv.py`, `ocf/` folders and the CHANGELOG; and tested nothing **[gap]**.

---

## Recommendation (short)

1. **MVP:** install by hand with Tizen Studio, the author's Samsung certificate. Record the certificate's issue and expiry dates and test what happens on expiry.
2. **v1 / add-on:** follow the Samstream model: one Samsung login on the PC (relay), certificates kept in the add-on (with backup), signing and `sdb` inside the add-on. Consider using/contributing to `aiosamstream` (Apache-2.0) instead of rewriting. Plan B: the official Tizen CLI with a `.p12` imported by the user.
3. **Outside the add-on (Core/Docker):** document the manual path (Tizen CLI, like Jellyfin). TizenBrew only as a mention, not as a target.
4. **Samsung store:** postpone. As an individual, one can only publish in the US; Brazil requires a contract; an app that talks to a local server risks rejection. Reassess in wave 4.
5. **Name:** do not use "Home Assistant" or the logo in the name; "HAT" with the description "for Home Assistant" and a non-affiliation notice. E-mail the OHF before publishing the repository.
6. **Open risks to validate:** (a) what happens to the app when the certificate expires; (b) the DUID limit; (c) whether the Samsung CA endpoints used by Samstream stay stable and allowed; (d) behavior on Tizen 5 (the author's TV).
