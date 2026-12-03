#!/usr/bin/env bash
# The hosted service's probe, for one hosted Worker, as .github/workflows/probe-hosted.yml runs it:
#
#   HOSTED_HOSTNAME=host scripts/probe-hosted.sh production|staging
#
# in a GitHub Actions job with `id-token: write`. It creates a tenant the way any job does, with a
# GitHub Actions OpenID Connect token whose audience is the Worker's name and no stored credential
# (Architecture Decision Record (ADR) 0015), loads the starter fixture, runs the conformance suite
# against the tenant as the README's "Against the mock" section does, and checks that a made-up
# tenant id answers 404. It leaves the tenant's base URL and admin token in a file under
# RUNNER_TEMP, readable by the job's user only, for the job's last step,
# scripts/probe-hosted-delete.sh, which deletes the tenant whether or not this script passed
# (step C12). The token, the tenant's admin token, and its id are masked before anything can print
# them, each after its form is checked, and nothing after the token request can mint another one.
set -euo pipefail

fail() {
  echo "::error title=Hosted probe failed::$1"
  exit 1
}

case "${1:-}" in
  production) variable=HOSTED_HOSTNAME_PRODUCTION audience=orcid-mock-hosted ;;
  staging) variable=HOSTED_HOSTNAME_STAGING audience=orcid-mock-hosted-staging ;;
  *) fail "Usage: scripts/probe-hosted.sh production|staging" ;;
esac
hostname="${HOSTED_HOSTNAME:-}"
[ -n "${hostname}" ] || fail "The repository variable ${variable} is not set."
[[ "${hostname}" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] ||
  fail "${variable} must be a lowercase hostname, with no scheme, port, or path."
if [ -z "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ] || [ -z "${ACTIONS_ID_TOKEN_REQUEST_TOKEN:-}" ]; then
  fail "No OpenID Connect token on offer: the job needs id-token: write."
fi

user_agent="orcid-mock-probe (+https://github.com/nemarOrg/orcid-mock)"
umask 077
work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/probe.XXXXXX")"
trap 'rm -rf "${work}"' EXIT
reply="${work}/reply.json"

# A refusal's body, without a token or a tenant URL (such a body holds neither), on one line of
# printable characters after a fixed prefix, so a reply can never start a workflow command ("::")
# in the log.
shown() {
  printf 'Reply: '
  {
    jq -c 'if type == "object" then del(.admin_token, .base_url) else . end' "${reply}" 2> /dev/null ||
      head -c 300 "${reply}"
  } | tr -c '[:print:]' ' '
  echo
}

# GitHub's OpenID Connect token for this Worker's audience, the one credential the probe uses.
oidc="$(curl -sS --fail --max-time 30 -A "${user_agent}" \
  -H "Authorization: Bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}" \
  "${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${audience}" | jq -er .value)" ||
  fail "GitHub issued no OpenID Connect token for the audience ${audience}."
[[ "${oidc}" =~ ^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$ ]] ||
  fail "GitHub's OpenID Connect reply is not a JSON Web Token."
echo "::add-mask::${oidc}"
unset ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL

status="$(curl -sS --max-time 30 -o "${reply}" -w '%{http_code}' -A "${user_agent}" \
  -X POST -H "Authorization: Bearer ${oidc}" "https://${hostname}/tenants")" ||
  fail "POST /tenants got no answer from https://${hostname}."
[ "${status}" = 201 ] || {
  shown
  fail "POST /tenants answered ${status}, not 201."
}
# The admin token opens the tenant's admin API and the tenant id is a bearer secret (ADR 0015).
token="$(jq -er .admin_token "${reply}")" || fail "The 201 reply has no admin_token."
[[ "${token}" =~ ^[A-Za-z0-9_-]{43}$ ]] || fail "The 201 reply's admin_token is not 32 bytes in base64url."
echo "::add-mask::${token}"
base_url="$(jq -er .base_url "${reply}")" || fail "The 201 reply has no base_url."
tenant_id="${base_url#"https://${hostname}/t/"}"
[[ "${tenant_id}" =~ ^[0-9a-f]{64}$ ]] ||
  fail "The 201 reply's base_url is not a tenant of https://${hostname}."
echo "::add-mask::${tenant_id}"
# For the job's last step, which deletes the tenant; RUNNER_TEMP goes with the job, and umask 077
# keeps the file to the job's user.
jq -n --arg base_url "${base_url}" --arg admin_token "${token}" \
  '{base_url: $base_url, admin_token: $admin_token}' > "${RUNNER_TEMP:-/tmp}/orcid-mock-probe-tenant.json" ||
  fail "Could not keep the tenant for the last step, which deletes it."
expires_at="$(jq -er .expires_at "${reply}")" || fail "The 201 reply has no expires_at."
[[ "${expires_at}" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$ ]] ||
  fail "The 201 reply's expires_at is not an ISO 8601 time."
echo "Created a tenant of https://${hostname}, expiring at ${expires_at}."

status="$(curl -sS --max-time 30 -o "${reply}" -w '%{http_code}' -A "${user_agent}" \
  -X PUT -H "Authorization: Bearer ${token}" -H "Content-Type: application/json" \
  --data-binary @fixtures/users.example.json "${base_url}/__admin/baseline")" ||
  fail "PUT /__admin/baseline got no answer."
[ "${status}" = 200 ] || {
  shown
  fail "PUT /__admin/baseline answered ${status}, not 200."
}
users="$(jq '.users | length' fixtures/users.example.json)"
clients="$(jq '.clients | length' fixtures/users.example.json)"
jq -e --argjson users "${users}" --argjson clients "${clients}" \
  '.status == "ok" and .users == $users and .clients == $clients' "${reply}" > /dev/null || {
  shown
  fail "The baseline did not load the starter's ${users} users and ${clients} clients."
}

# A user with a public name and at least one public work, employment, and email, which
# CONFORMANCE_REQUIRE_ITEMS needs, as the e2e job in ci.yml chooses it.
public_id="$(curl -sS --fail --max-time 30 -A "${user_agent}" \
  -H "Authorization: Bearer ${token}" "${base_url}/__admin/users" | jq -er '
  [.[] | select(.name.visibility == "public"
    and any(.works[]?; .visibility == "public")
    and any(.employments[]?; .visibility == "public")
    and any(.emails[]?; .visibility == "public"))][0].orcid')" ||
  fail "GET /__admin/users failed, or no user has a public name, work, employment, and email."
[[ "${public_id}" =~ ^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$ ]] ||
  fail "The chosen user's iD is not an ORCID iD."
echo "ORCID_PUBLIC_ID=${public_id}"

# The starter's public client. The admin token reaches the suite through the environment, never as
# an argument, and the suite cannot mint an OpenID Connect token.
export CONFORMANCE_TARGET=mock CONFORMANCE_REQUIRE_ITEMS=1
export ORCID_API_BASE="${base_url}" ORCID_PUB_API_BASE="${base_url}"
export ORCID_CLIENT_ID=APP-ORCIDMOCK000001 ORCID_CLIENT_SECRET=orcid-mock-secret
export ORCID_PUBLIC_ID="${public_id}" ORCID_MOCK_ADMIN_TOKEN="${token}"
env -u ACTIONS_ID_TOKEN_REQUEST_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_URL bun run conformance ||
  fail "The conformance suite failed against the tenant."

status="$(curl -sS --max-time 30 -o /dev/null -w '%{http_code}' -A "${user_agent}" \
  "https://${hostname}/t/$(openssl rand -hex 32)/")" || fail "A made-up tenant id got no answer."
echo "A made-up tenant id answered ${status}."
[ "${status}" = 404 ] || fail "A made-up tenant id answered ${status}, not 404."
