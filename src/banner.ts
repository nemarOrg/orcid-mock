// The banner that says a page is a test mock and not the Open Researcher and Contributor ID (ORCID)
// service (risk R13): the hosted landing page (Architecture Decision Record (ADR) 0028,
// src/hosted/landing.ts), the hosted policy page (src/hosted/policy.ts), and the sign-in page
// (src/oauth/consent-page.ts), in every mode, show the same markup and wording.
// It lives apart from the hosted modules so that paths 1 to 3 never load them.
import { escapeHtml } from "./html";

/** The banner's wording; the first use of ORCID on a page, so it spells the name out. */
export const POLICY_BANNER =
  "This is a test service: orcid-mock, a mock of the Open Researcher and Contributor ID (ORCID) " +
  "service. It is not ORCID, and it is not affiliated with, endorsed by, or run by ORCID.";

/** The banner's style rule, which the sign-in page shares (risk R13). */
export const BANNER_STYLE =
  ".banner { border: 2px solid currentColor; padding: 0.75rem 1rem; font-weight: bold; }";

/**
 * The banner's markup, which the sign-in page opens with too, in every mode (risk R13): the same
 * wording on both pages, so neither can be taken for ORCID's.
 */
export const BANNER_HTML = `<p class="banner" role="note">${escapeHtml(POLICY_BANNER)}</p>`;
