# Dev deploy: test a branch on the maintainer's Home Assistant

`scripts/dev-deploy.ps1` puts the branch you have checked out on a real Home Assistant (and TV) over SSH.
No GitHub release, no pre-release, no tag, no files copied by hand.

```powershell
scripts/dev-deploy.ps1                 # integration + TV app (+ the installer add-on if addon/ changed)
scripts/dev-deploy.ps1 -Only integration|tv|addon
scripts/dev-deploy.ps1 -Restore        # back to the released versions, and release the lock
scripts/dev-deploy.ps1 -Status         # who holds the lock and what is deployed
```

## One session at a time

The Home Assistant (and the TV) are shared, so a deploy takes a lock: `/share/zenboard/dev/lock.json` on the host,
with the owner (the branch name), the parts deployed and a timestamp.

- A deploy or `-Restore` from another branch refuses and names the owner. Wait for that session, or ask the user.
  Never restore over someone else's deploy: it wipes their test.
- The same branch can redeploy. `-Restore` is for the owner and removes the lock (`-Restore -Only x` keeps it).
- `-Force` is for the user only, to take over a stale lock; it prints the old owner.
- The lock only guards the shared target. Builds still run on your own PC, so avoid running several at once.

What each part does:

- **integration**: copies `custom_components/zenboard/` to `/config/custom_components/zenboard/`, stamps the
  version `<manifest version>-dev.<short sha>` into `manifest.json` and every `www/` import `?v=` (the same
  rewrite as the release workflow), restarts Home Assistant and waits until it answers.
- **tv**: builds the `.wgt` (`tv/build.mjs`), uploads it to the installer add-on's existing upload API
  (loopback only, from the SSH add-on) and installs it on the TV, signed with the certificates already in the add-on.
- **addon**: only when `addon/` differs from `origin/main`. Runs a copy as the local add-on
  `zenboard_installer_dev` (the public one is stopped while it runs: both use port 8737).
- **-Restore**: downloads the latest release `zenboard.zip` into `/config/custom_components/zenboard/`, restarts
  Home Assistant, removes the dev add-on, drops the uploaded package and reinstalls the released app on the TV.

The script prints the branch, the commit and the parts it deployed. The TV must be on (wake it with
`wake_on_lan.send_magic_packet`) and its developer host IP must be the Home Assistant host. Turn the TV off when done.

## Settings (nothing private lives in the repo)

Parameter, then environment variable, then `scripts/dev-deploy.local.json` (git-ignored):

| Parameter | Variable | JSON key | Default |
| --- | --- | --- | --- |
| `-HaHost` | `ZENBOARD_HA_HOST` | `haHost` | none |
| `-TvIp` | `ZENBOARD_TV_IP` | `tvIp` | none (only the tv part) |
| `-KeyFile` | `ZENBOARD_SSH_KEY` | `keyFile` | `~/.ssh/zenboard_dev` |
| `-SshUser` | `ZENBOARD_SSH_USER` | `sshUser` | `hassio` |

## One-time setup

1. `ssh-keygen -t ed25519 -N "" -f $HOME\.ssh\zenboard_dev` (the key never goes in the repo).
2. In the *Advanced SSH & Web Terminal* add-on, add the `.pub` line to `ssh.authorized_keys` and restart it.
   The `hassio` user has passwordless `sudo`; protection mode can stay as it is.
3. Create `scripts/dev-deploy.local.json` with `haHost` and `tvIp`.

## Notes

- The script pins the SSH cipher to `aes256-gcm@openssh.com`: Windows OpenSSH 9.5 gets a corrupted MAC with the default.
- SFTP is disabled on the host, so files travel with `scp -O` (legacy mode).
- Home Assistant restarts for a few minutes. Nothing else on the host is touched.
