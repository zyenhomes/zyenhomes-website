# Controlled website inquiry and email test

The fixture is pinned to 109 Plater Street, January 13–15, 2027, for six guests, the configured Zyen Test contact, and the staff mailbox info@zyenhomes.com. The fixture uses a synthetic contact address and calls the real browser transport with an in-process fetch substitute. The pull request workflow runs fixtures only and has no dispatch trigger, protected environment, credentials, or delivery adapter.

The public intake Worker currently stores the booking request plus pending Guesty and staff email delivery rows. A receipt is evidence of intake only. It does not verify an inquiry or a delivered email. The [successful quote check](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48221598027) covered the quote contract.

## Required before live approval

- Build and pin an isolated website intake target that invokes the website transport contract while production booking requests stay disabled. Review the exact commit, build digest, target URL, and recovery plan.
- Verify the isolated datastore and durable per-request claims for intake, inquiry, and notification. Exercise concurrent claims, ambiguous delivery, and recovery against the actual adapters. The fixture's in-memory claim demonstrates the expected behavior.
- Wire and review the inquiry delivery adapter and a staff-only email adapter. Pin the sender, the recipient allowlist, and a delivery evidence source. Keep the production Guesty webhook subscription disabled. If verification would depend on enabling it, stop and resolve that separately.
- Confirm availability, the configured test contact, a fresh quote or quote-on-intake scope, and a short Toronto-time test window. Require a separate approval for the exact target and all side effects.
- Submit once with a unique marker and stable request key. Verify one matching inquiry in Guesty Inbox and one received email in the staff mailbox, correlated to the same request and inquiry reference. Report missing, duplicate, or uncertain evidence without logging provider payloads or retrying.
