#!/usr/bin/env bash
# The hosted probe's last step, for one hosted Worker, as .github/workflows/probe-hosted.yml runs it
# whether or not the probe passed (`if: always()`):
#
#   HOSTED_HOSTNAME=host scripts/probe-hosted-delete.sh production|staging
#
# It checks that the Worker's policy page answers 200 (the lead's ruling lead-c4-2), and then
# deletes the tenant that scripts/probe-hosted.sh created, if it created one, with
# `DELETE {base URL}/__admin/tenant` and the tenant's own admin token, so the tenant frees its
# place in the probe's pool at once instead of holding it until it expires (step C12). The base URL
# and the admin token come from the file that scripts/probe-hosted.sh left under RUNNER_TEMP; they
# are checked and masked again before anything can print them. It fails when the policy page does
# not answer 200 or the deletion does not answer 204, after trying both.
set -euo pipefail

fail() {
  echo "::error title=Hosted probe failed::$1"
  exit 1
}

case "${1:-}" in
  production) variable=HOSTED_HOSTNAME_PRODUCTION ;;
  staging) variable=HOSTED_HOSTNAME_STAGING ;;
  *) fail "Usage: scripts/probe-hosted-delete.sh production|staging" ;;
esac
hostname="${HOSTED_HOSTNAME:-}"
[ -n "${hostname}" ] || fail "The repository variable ${variable} is not set."
[[ "${hostname}" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] ||
  fail "${variable} must be a lowercase hostname, with no scheme, port, or path."

user_agent="orcid-mock-probe (+https://github.com/nemarOrg/orcid-mock)"
state="${RUNNER_TEMP:-/tmp}/orcid-mock-probe-tenant.json"
failures=()

status="$(curl -sS --max-time 30 -o /dev/null -w '%{http_code}' -A "${user_agent}" \
  "https://${hostname}/policy")" || status="no answer"
echo "GET /policy answered ${status}."
[ "${status}" = 200 ] || failures+=("GET /policy answered ${status}, not 200.")

if [ ! -f "${state}" ]; then
  echo "The probe created no tenant, so there is none to delete."
else
  token="$(jq -er .admin_token "${state}")" || fail "The kept tenant has no admin_token."
  [[ "${token}" =~ ^[A-Za-z0-9_-]{43}$ ]] || fail "The kept admin_token is not 32 bytes in base64url."
  echo "::add-mask::${token}"
  base_url="$(jq -er .base_url "${state}")" || fail "The kept tenant has no base_url."
  tenant_id="${base_url#"https://${hostname}/t/"}"
  [[ "${tenant_id}" =~ ^[0-9a-f]{64}$ ]] || fail "The kept base_url is not a tenant of https://${hostname}."
  echo "::add-mask::${tenant_id}"
  status="$(curl -sS --max-time 30 -o /dev/null -w '%{http_code}' -A "${user_agent}" \
    -X DELETE -H "Authorization: Bearer ${token}" "${base_url}/__admin/tenant")" ||
    status="no answer"
  echo "DELETE /__admin/tenant answered ${status}."
  if [ "${status}" = 204 ]; then
    rm -f "${state}"
  else
    failures+=("DELETE /__admin/tenant answered ${status}, not 204; the tenant expires on its own.")
  fi
fi

if [ "${#failures[@]}" -gt 0 ]; then
  for failure in "${failures[@]}"; do echo "::error title=Hosted probe failed::${failure}"; done
  exit 1
fi
