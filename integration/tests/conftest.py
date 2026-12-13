import pytest


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(request):
    # Only the HA tests need the fixture; test_logic.py runs without Home Assistant installed.
    if "hass" in request.fixturenames:
        request.getfixturevalue("enable_custom_integrations")
