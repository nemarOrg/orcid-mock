"""The admin token: a mock started with ``ADMIN_TOKEN`` and the helpers that send it.

The mock is this repository's server, started with the token (``token_server``); the container
case is in ``test_container.py``.
"""

from __future__ import annotations

import pytest

from orcid_mock import OrcidMockClient, OrcidMockError
from orcid_mock._shared import resolve_admin_token


def new_user(given: str, email: str) -> dict:
    return {
        "name": {"given_names": given, "family_name": "Tester", "visibility": "public"},
        "emails": [{"email": email, "primary": True, "verified": True, "visibility": "public"}],
    }


def every_action(client: OrcidMockClient) -> None:
    """Each admin call the client has, and the headless sign-in, against a token-guarded mock."""
    assert client.reset()["status"] == "ok"
    assert client.health() == {"status": "ok", "users": 3, "clients": 2}
    first = client.users()[0]
    assert client.user(first["orcid"]) == first
    created = client.create_user(new_user("Token", "token@example.test"))
    replaced = client.put_user(created["orcid"], new_user("Replaced", "token@example.test"))
    assert replaced["name"]["given_names"] == "Replaced"
    client.delete_user(created["orcid"])
    client.put_client(
        "APP-TOKEN", {"client_secret": "s", "redirect_uris": ["http://localhost:4000/cb"]}
    )
    assert client.advance_clock(1) == 1_000
    assert client.sign_in(first["orcid"])["orcid"] == first["orcid"]
    assert client.reset() == {"status": "ok", "users": 3, "clients": 2}


def test_every_action_works_with_the_token_as_an_option(
    token_server: str, admin_token: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("ORCID_MOCK_ADMIN_TOKEN", raising=False)
    with OrcidMockClient(token_server, admin_token=admin_token) as client:
        every_action(client)


def test_every_action_works_with_the_token_from_the_environment(
    token_server: str, admin_token: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ORCID_MOCK_ADMIN_TOKEN", admin_token)
    with OrcidMockClient(token_server) as client:
        every_action(client)


def test_without_the_token_an_admin_call_raises_naming_the_variable(
    token_server: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("ORCID_MOCK_ADMIN_TOKEN", raising=False)
    with OrcidMockClient(token_server) as client:
        # Health is exempt from the token, so a fixture can still tell the mock is up.
        assert client.health()["status"] == "ok"
        with pytest.raises(OrcidMockError) as refused:
            client.users()
    assert refused.value.status == 401
    assert "ORCID_MOCK_ADMIN_TOKEN" in str(refused.value)
    assert "requires an admin token" in str(refused.value)
    assert refused.value.body == '{"error":"unauthorized"}'


def test_a_wrong_token_raises_naming_the_variable_and_never_the_token(
    token_server: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    wrong = "w" * 64
    monkeypatch.setenv("ORCID_MOCK_ADMIN_TOKEN", wrong)
    with OrcidMockClient(token_server) as client, pytest.raises(OrcidMockError) as refused:
        client.reset()
    assert refused.value.status == 401
    assert "ORCID_MOCK_ADMIN_TOKEN" in str(refused.value)
    assert "refused the admin token" in str(refused.value)
    assert wrong not in str(refused.value)
    assert wrong not in refused.value.body


@pytest.mark.parametrize("where", ["option", "variable"])
@pytest.mark.parametrize("padding", [" {} ", "{}\n"], ids=["spaces", "newline"])
def test_a_token_with_whitespace_is_refused_naming_the_variable_and_never_the_token(
    token_server: str, admin_token: str, monkeypatch: pytest.MonkeyPatch, where: str, padding: str
) -> None:
    padded = padding.format(admin_token)
    monkeypatch.delenv("ORCID_MOCK_ADMIN_TOKEN", raising=False)
    if where == "variable":
        monkeypatch.setenv("ORCID_MOCK_ADMIN_TOKEN", padded)
    with pytest.raises(OrcidMockError) as refused:
        OrcidMockClient(token_server, admin_token=padded if where == "option" else None)
    assert "ORCID_MOCK_ADMIN_TOKEN" in str(refused.value)
    assert "not visible ASCII" in str(refused.value)
    assert admin_token not in str(refused.value)
    assert admin_token not in repr(refused.value)


def test_an_empty_option_counts_as_not_given_so_the_variable_applies(
    token_server: str, admin_token: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ORCID_MOCK_ADMIN_TOKEN", admin_token)
    with OrcidMockClient(token_server, admin_token="") as client:
        assert len(client.users()) == 3


def test_the_plugin_fails_at_setup_without_the_token_naming_the_variable(
    pytester: pytest.Pytester, token_server: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ORCID_MOCK_URL", token_server)
    monkeypatch.delenv("ORCID_MOCK_ADMIN_TOKEN", raising=False)
    pytester.makepyfile("def test_x(orcid_mock):\n    pass\n")
    result = pytester.runpytest_inprocess()
    result.assert_outcomes(errors=1)
    result.stdout.fnmatch_lines(
        [f"*ORCID_MOCK_URL is set ({token_server})*401*ORCID_MOCK_ADMIN_TOKEN*"]
    )


def test_an_option_wins_over_the_variable_and_an_empty_value_is_none(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ORCID_MOCK_ADMIN_TOKEN", "from-env")
    assert resolve_admin_token("mine") == "mine"
    assert resolve_admin_token() == "from-env"
    assert resolve_admin_token("") == "from-env"
    monkeypatch.setenv("ORCID_MOCK_ADMIN_TOKEN", "")
    assert resolve_admin_token() is None
    monkeypatch.delenv("ORCID_MOCK_ADMIN_TOKEN")
    assert resolve_admin_token() is None


def test_the_plugin_sends_the_token_from_the_environment(
    pytester: pytest.Pytester,
    token_server: str,
    admin_token: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ORCID_MOCK_URL", token_server)
    monkeypatch.setenv("ORCID_MOCK_ADMIN_TOKEN", admin_token)
    pytester.makepyfile(
        """
        def test_reset_and_sign_in(orcid_mock_reset):
            alder = orcid_mock_reset.users()[0]
            assert orcid_mock_reset.sign_in(alder["orcid"])["orcid"] == alder["orcid"]
        """
    )
    pytester.runpytest_inprocess().assert_outcomes(passed=1)
