"""The Testcontainers module against real containers."""

from __future__ import annotations

import json
import re
import stat
from pathlib import Path

import docker
import httpx
import pytest
from docker.errors import NotFound

from orcid_mock import OrcidMockClient, OrcidMockContainer, OrcidMockError, OrcidMockStartError
from orcid_mock._shared import resolve_image


def user(given: str, email: str, orcid: str | None = None) -> dict:
    body: dict = {
        "name": {"given_names": given, "family_name": "Tester", "visibility": "public"},
        "emails": [{"email": email, "primary": True, "verified": True, "visibility": "public"}],
    }
    if orcid is not None:
        body["orcid"] = orcid
    return body


def test_starts_on_a_published_port_with_its_base_url_and_a_ready_client(
    container: OrcidMockContainer,
) -> None:
    assert container.base_url.startswith("http://localhost:")
    assert container.client.base_url == container.base_url
    assert container.client.health() == {"status": "ok", "users": 3, "clients": 2}
    port = int(container.base_url.rsplit(":", 1)[1])
    assert container.get_exposed_port(9700) == port


def test_the_mock_believes_it_is_at_the_published_address(container: OrcidMockContainer) -> None:
    # The consent page's form posts back to a URL built from PUBLIC_BASE_URL.
    page = httpx.get(
        f"{container.base_url}/oauth/authorize",
        params={
            "client_id": "APP-ORCIDMOCK000001",
            "response_type": "code",
            "scope": "/authenticate",
            "redirect_uri": "http://localhost:3000/callback",
        },
    )
    assert page.status_code == 200
    assert f'action="{container.base_url}/oauth/authorize"' in page.text


def test_an_admin_token_is_required_by_the_container_and_sent_by_its_client(
    admin_token: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("ORCID_MOCK_ADMIN_TOKEN", raising=False)
    with OrcidMockContainer(admin_token=admin_token) as guarded:
        assert guarded.client.reset() == {"status": "ok", "users": 3, "clients": 2}
        alder = guarded.client.users()[0]
        assert guarded.client.sign_in(alder["orcid"])["orcid"] == alder["orcid"]
        with OrcidMockClient(guarded.base_url) as bare, pytest.raises(OrcidMockError) as refused:
            bare.users()
        assert refused.value.status == 401
        assert "ORCID_MOCK_ADMIN_TOKEN" in str(refused.value)


def test_the_container_takes_the_admin_token_from_the_environment(
    admin_token: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ORCID_MOCK_ADMIN_TOKEN", admin_token)
    # An empty token counts as not given, here as everywhere, so the variable still applies.
    with OrcidMockContainer().with_admin_token("") as guarded:
        assert len(guarded.client.users()) == 3
        monkeypatch.delenv("ORCID_MOCK_ADMIN_TOKEN")
        with OrcidMockClient(guarded.base_url) as bare, pytest.raises(OrcidMockError) as refused:
            bare.users()
        assert refused.value.status == 401


def test_a_container_token_with_whitespace_is_refused_without_the_token(
    admin_token: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("ORCID_MOCK_ADMIN_TOKEN", raising=False)
    with pytest.raises(OrcidMockStartError) as refused:
        OrcidMockContainer(admin_token=f"{admin_token}\n")
    assert "ORCID_MOCK_ADMIN_TOKEN" in str(refused.value)
    assert admin_token not in str(refused.value)


def test_the_base_url_is_unavailable_before_start() -> None:
    container = OrcidMockContainer()
    with pytest.raises(OrcidMockStartError, match="has not started"):
        _ = container.base_url


def test_serves_a_users_object_given_to_the_constructor() -> None:
    users = {"clients": [], "users": [user("Only", "only@example.test", "0000-0002-1825-0097")]}
    with OrcidMockContainer(users=users) as custom:
        assert custom.client.health() == {"status": "ok", "users": 1, "clients": 0}
        assert custom.client.user("0000-0002-1825-0097")["name"]["given_names"] == "Only"


def test_serves_a_users_file_given_by_path_whatever_its_permissions(tmp_path: Path) -> None:
    path = tmp_path / "users.json"
    path.write_text(
        json.dumps(
            {"clients": [], "users": [user("Filed", "filed@example.test", "0000-0001-5109-3700")]}
        )
    )
    path.chmod(0o600)
    assert stat.S_IMODE(path.stat().st_mode) == 0o600

    with OrcidMockContainer().with_users(path) as custom:
        assert [u["orcid"] for u in custom.client.users()] == ["0000-0001-5109-3700"]


def test_a_users_file_the_server_rejects_fails_start_with_the_servers_own_message() -> None:
    bad = {"clients": [], "users": [user("Bad", "bad@example.test", "0000-0002-1825-0098")]}
    with pytest.raises(OrcidMockStartError) as failed:
        OrcidMockContainer(users=bad).start()
    assert "did not start" in str(failed.value)
    assert "check character" in str(failed.value)


def test_a_users_file_that_does_not_exist_fails_naming_the_path() -> None:
    with pytest.raises(OrcidMockStartError, match=re.escape("/no/such/users.json")):
        OrcidMockContainer(users="/no/such/users.json")


def test_a_missing_image_fails_start_naming_it() -> None:
    with pytest.raises(OrcidMockStartError, match="orcid-mock-does-not-exist:0"):
        OrcidMockContainer("orcid-mock-does-not-exist:0").start()


class _FirstPortTaken(OrcidMockContainer):
    """Offers a taken port first, then the operating system's."""

    def __init__(self, taken: int) -> None:
        super().__init__()
        self._taken = taken
        self._asked = 0

    def _pick_port(self) -> int:
        self._asked += 1
        return self._taken if self._asked == 1 else super()._pick_port()


class _AlwaysTaken(OrcidMockContainer):
    """Offers the same taken port every time."""

    def __init__(self, taken: int) -> None:
        super().__init__()
        self._taken = taken

    def _pick_port(self) -> int:
        return self._taken


def _port_of(container: OrcidMockContainer) -> int:
    return int(container.base_url.rsplit(":", 1)[1])


def test_a_port_that_docker_finds_taken_is_replaced_by_a_fresh_one(
    container: OrcidMockContainer,
) -> None:
    # The shared container's own published port is a real conflict: Docker refuses to bind it twice.
    with _FirstPortTaken(_port_of(container)) as raced:
        assert raced.base_url != container.base_url
        assert raced.client.health()["status"] == "ok"


def test_a_port_that_stays_taken_fails_start_with_dockers_own_message(
    container: OrcidMockContainer,
) -> None:
    with pytest.raises(
        OrcidMockStartError, match=r"already allocated|already in use|not available"
    ):
        _AlwaysTaken(_port_of(container)).start()


def test_two_containers_at_once_get_different_ports_and_each_knows_its_own_address(
    container: OrcidMockContainer,
) -> None:
    with OrcidMockContainer() as other:
        assert other.base_url != container.base_url
        other.client.create_user(user("Second", "second@example.test"))
        assert len(other.client.users()) == 4
        container.client.reset()
        assert len(container.client.users()) == 3


def test_stop_removes_the_container_and_closes_the_client() -> None:
    started = OrcidMockContainer().start()
    client = started.client
    assert client.health()["status"] == "ok"
    started.stop()
    with pytest.raises(RuntimeError, match="closed"):
        client.health()
    # Nothing answers at the old address any more.
    with pytest.raises(httpx.ConnectError):
        httpx.get(f"{started.base_url}/__admin/health")


def test_the_host_port_is_published_on_loopback_only(container: OrcidMockContainer) -> None:
    wrapped = container.get_wrapped_container()
    wrapped.reload()
    assert wrapped.attrs is not None
    bindings = wrapped.attrs["NetworkSettings"]["Ports"]["9700/tcp"]
    assert [binding["HostIp"] for binding in bindings] == ["127.0.0.1"]
    assert bindings[0]["HostPort"] == container.base_url.rsplit(":", 1)[1]


class _Remembering(OrcidMockContainer):
    """Remembers which container a failed start created, so a test can look for it afterwards."""

    created: str | None = None

    def _discard(self) -> tuple[str, list[str]]:
        if self._container is not None:
            self.created = self._container.id
        return super()._discard()


def test_a_container_that_is_up_but_unreachable_fails_start_and_is_removed() -> None:
    # PORT=9701 makes the server print its readiness line but listen where the published port
    # does not point, so the readiness wait passes and the reachability check fails.
    stuck = _Remembering()
    stuck.with_env("PORT", "9701")
    with pytest.raises(OrcidMockStartError, match="does not answer"):
        stuck.start()
    assert stuck.created is not None
    with pytest.raises(NotFound):
        docker.from_env().containers.get(stuck.created)


def test_a_second_users_file_replaces_the_first() -> None:
    first = {"clients": [], "users": [user("First", "first@example.test", "0000-0002-1825-0097")]}
    second = {
        "clients": [],
        "users": [user("Second", "second@example.test", "0000-0001-5109-3700")],
    }
    with OrcidMockContainer(users=first).with_users(second) as custom:
        assert [u["orcid"] for u in custom.client.users()] == ["0000-0001-5109-3700"]


def test_the_image_argument_wins_over_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    real = resolve_image()
    monkeypatch.setenv("ORCID_MOCK_IMAGE", "orcid-mock-does-not-exist:0")
    # The control: with only the environment to go by, the bogus image is what is started.
    with pytest.raises(OrcidMockStartError, match="orcid-mock-does-not-exist:0"):
        OrcidMockContainer().start()
    with OrcidMockContainer(real) as chosen:
        assert chosen.client.health()["status"] == "ok"
