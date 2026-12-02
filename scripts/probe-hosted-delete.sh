#!/usr/bin/env bash
# The hosted probe's last step, for one hosted Worker, as .github/workflows/probe-hosted.yml runs it
# whether or not the probe passed (`if: always()`):
#
#   HOSTED_HOSTNAME=host scripts/probe-hosted-delete.sh production|staging
#
# It checks that the Worker's policy page answers 200 (the lead's ruling lead-c4-2), and then
# deletes the tenant that scripts/probe-hosted.sh created, if it created one, with
# `DELETE {base URL}/__admin/tenant` and the tenant's own admin token, so the tenant frees its live
# place (the probe pool's when run from `main`) at once instead of holding it until it expires
# (step C12). The base URL and the admin token come from the file that scripts/probe-hosted.sh left
# under RUNNER_TEMP, which this script removes once read; they are checked and masked again before
# anything can print them. A deletion with no answer or a 5xx is retried once, and a 404 on the
# retry counts as done. It fails when the policy page does not answer 200 or the deletion does not
# answer 204, after trying both.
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

# The tenant's deletion; the answer's status, or "no answer".
delete_tenant() {
  local code
  code="$(curl -sS --max-time 30 -o /dev/null -w '%{http_code}' -A "${user_agent}" \
    -X DELETE -H "Authorization: Bearer ${token}" "${base_url}/__admin/tenant")" || code="no answer"
  echo "${code}"
}

if [ ! -f "${state}" ]; then
  echo "The probe created no tenant, so there is none to delete."
else
  # The file is read once and removed on every path, so a later run never finds a stale one.
  token="$(jq -er .admin_token "${state}" 2> /dev/null)" || token=""
  base_url="$(jq -er .base_url "${state}" 2> /dev/null)" || base_url=""
  rm -f "${state}"
  tenant_id="${base_url#"https://${hostname}/t/"}"
  if [[ ! "${token}" =~ ^[A-Za-z0-9_-]{43}$ ]]; then
    failures+=("The kept admin_token is missing or not 32 bytes in base64url; the tenant expires on its own.")
  elif [[ ! "${tenant_id}" =~ ^[0-9a-f]{64}$ ]]; then
    failures+=("The kept base_url is missing or not a tenant of https://${hostname}; the tenant expires on its own.")
  else
    echo "::add-mask::${token}"
    echo "::add-mask::${tenant_id}"
    status="$(delete_tenant)"
    echo "DELETE /__admin/tenant answered ${status}."
    # No answer or a server error may have deleted the tenant all the same, so one retry, a few
    # seconds later, counts a 404 as done: the tenant is gone either way.
    if [ "${status}" = "no answer" ] || [[ "${status}" =~ ^5[0-9][0-9]$ ]]; then
      sleep 5
      status="$(delete_tenant)"
      echo "The retried DELETE /__admin/tenant answered ${status}."
      [ "${status}" != 404 ] || status=204
    fi
    [ "${status}" = 204 ] ||
      failures+=("DELETE /__admin/tenant answered ${status}, not 204; the tenant expires on its own.")
  fi
fi

if [ "${#failures[@]}" -gt 0 ]; then
  for failure in "${failures[@]}"; do echo "::error title=Hosted probe failed::${failure}"; done
  exit 1
fi
