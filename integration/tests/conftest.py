from pathlib import Path

import pytest

try:
    # The test plugin imports its own `custom_components` package first; HA looks for ours inside it.
    import custom_components

    custom_components.__path__.insert(0, str(Path(__file__).parents[2] / "custom_components"))
except ImportError:
    pass


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(request):
    # Only the HA tests need the fixture; test_logic.py runs without Home Assistant installed.
    if "hass" in request.fixturenames:
        request.getfixturevalue("enable_custom_integrations")
