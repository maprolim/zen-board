"""Certificates, packages, releases, TV parsing and the sign-in bookkeeping."""

from datetime import UTC, datetime, timedelta

import pytest
from conftest import make_p12, make_wgt

from installer import certs, release, signin, tv
from installer.errors import InstallerError
from installer.vendor.samstream.signing import SigningIdentity, sign_wgt


def test_import_summary_and_check(data):
    store = certs.CertStore(data / "certs")
    store.import_p12("author", make_p12(), "secret")
    store.import_p12("distributor", make_p12(duids=["DUID1"]), "secret")
    summary = store.summary()
    assert summary["author"]["source"] == "import"
    assert summary["distributor"]["duids"] == ["DUID1"]
    assert not summary["author"]["expiring"]
    loaded = store.load()
    certs.check_usable(loaded, "DUID1")
    with pytest.raises(InstallerError) as err:
        certs.check_usable(loaded, "OTHER")
    assert err.value.code == "duid_not_covered"
    # The stored identities still sign a package.
    assert b"author-signature.xml" in sign_wgt(make_wgt(), loaded.author, loaded.distributor)


def test_import_rejects_wrong_password_and_swapped_roles(data):
    store = certs.CertStore(data / "certs")
    with pytest.raises(InstallerError, match="password") as err:
        store.import_p12("author", make_p12(), "nope")
    assert err.value.code == "bad_p12"
    with pytest.raises(InstallerError) as err:
        store.import_p12("author", make_p12(duids=["D"]), "secret")
    assert err.value.code == "not_author"
    with pytest.raises(InstallerError) as err:
        store.import_p12("distributor", make_p12(), "secret")
    assert err.value.code == "not_distributor"


def test_expired_and_expiring(data):
    store = certs.CertStore(data / "certs")
    store.import_p12("author", make_p12(days=10), "secret")
    store.import_p12("distributor", make_p12(duids=["D"], days=10), "secret")
    assert store.summary()["author"]["expiring"]
    later = datetime.now(UTC) + timedelta(days=11)
    assert store.summary(later)["distributor"]["expired"]
    with pytest.raises(InstallerError) as err:
        certs.check_usable(store.load(), "D", later)
    assert err.value.code == "cert_expired"


def test_export_roundtrip(data):
    store = certs.CertStore(data / "certs")
    store.import_p12("author", make_p12(), "secret")
    exported = store.export_p12("author", "newpass")
    assert SigningIdentity.from_p12(exported, "newpass").chain
    with pytest.raises(InstallerError):
        store.export_p12("author", "x")
    with pytest.raises(InstallerError):
        store.export_p12("distributor", "longenough")


def test_no_certificates():
    with pytest.raises(InstallerError) as err:
        certs.check_usable(certs.Certificates(None, None, None), "D")
    assert err.value.code == "no_cert"


def test_package_checks():
    assert release.check_package(make_wgt("1.2.3")) == "1.2.3"
    with pytest.raises(InstallerError, match="not Zen Board"):
        release.check_package(make_wgt(app_id="Other.App"))
    with pytest.raises(InstallerError):
        release.check_package(b"not a zip")


def test_pick_release():
    asset = {"name": release.ASSET_NAME, "browser_download_url": "https://x/zenboard-tv.wgt"}
    releases = [
        {"tag_name": "v0.3.0-beta.1", "prerelease": True, "assets": [asset]},
        {"tag_name": "v0.2.1", "draft": True, "assets": [asset]},
        {"tag_name": "v0.2.0", "assets": [{"name": "other.zip"}]},
        {"tag_name": "v0.1.0", "assets": [asset]},
    ]
    assert release.pick_release(releases, "stable").tag == "v0.1.0"
    beta = release.pick_release(releases, "beta")
    assert beta.tag == "v0.3.0-beta.1" and beta.prerelease and beta.version == "0.3.0-beta.1"
    assert release.pick_release([], "stable") is None
    assert release.version_tuple("v0.10.2-test.1") == (0, 10, 2)


APPLIST = """get app list...
apps count: 2
-----------------------------------------------------------------------------
--------------app_tizen_id                          =9Ur5IzDKqV.TizenYouTube-------------
--------------app_id                                =111299001912-------------
--------------app_version                           =2.1.527-------------
--------------is_hidden                             =0-------------
-----------------------------------------------------------------------------
--------------app_tizen_id                          =ZenBoardTV.ZenBoard-------------
--------------app_id                                =ZenBoardTV.ZenBoard-------------
--------------app_title                             =Zen Board-------------
--------------app_version                           =0.1.0-------------
--------------is_hidden                             =0-------------
-----------------------------------------------------------------------------
"""


def test_installed_version():
    assert tv._installed_version(APPLIST) == "0.1.0"
    assert tv._installed_version("get app list...\napps count: 0\n") is None


def test_ssdp_reply_filter():
    assert tv.parse_ssdp_reply(b"HTTP/1.1 200 OK\r\nST: urn:samsung.com:device:RemoteControlReceiver:1\r\n")
    assert not tv.parse_ssdp_reply(b"HTTP/1.1 200 OK\r\nSERVER: Linux UPnP/1.0 Sonos/63\r\n")


def test_developer_ip_check():
    info = tv.TvInfo(ip="1.2.3.4", developer_mode=True, developer_ip="10.0.0.2", host_ip="10.0.0.2")
    assert info.as_json()["developer_ip_ok"]
    info.developer_ip = "10.0.0.9"
    assert not info.developer_ip_ok


async def test_signin_codes(data):
    signins = signin.SignIns(certs.CertStore(data / "certs"))
    with pytest.raises(InstallerError) as err:
        signins.start([])
    assert err.value.code == "no_tv"
    item = signins.start(["B", "A", "A"])
    assert item.duids == ["A", "B"]
    assert signins.waiting(item.code, "10.0.0.5") is item
    assert "signInGate" in signins.url(item)
    for _ in range(signin.MAX_WRONG_CODES):
        with pytest.raises(InstallerError):
            signins.waiting("wrong", "10.0.0.6")
    with pytest.raises(InstallerError) as err:
        signins.waiting(item.code, "10.0.0.6")
    assert err.value.code == "too_many_tries"


async def test_signin_bad_callback(data):
    signins = signin.SignIns(certs.CertStore(data / "certs"))
    item = signins.start(["A"])
    with pytest.raises(InstallerError):
        signins.accept_callback(item, "code=not-json", session=None)
    assert item.status == "error"


def test_helpers_embed_the_url():
    url = "http://192.168.1.2:8737/signin/abc"
    assert f"$base = '{url}'" in signin.powershell_helper(url)
    assert f'BASE = "{url}"' in signin.python_helper(url)
    compile(signin.python_helper(url), "helper.py", "exec")
