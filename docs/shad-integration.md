# Shad integration boundary

The current repository has no verified Shad API adapter. Third-party unofficial libraries are not proof of an official or authorized API.

Before implementing an adapter, verify:
- documented authorization and permitted use;
- supported methods for listing groups and reading existing polls;
- whether voting in an existing poll is explicitly supported;
- token/session storage and revocation requirements;
- platform terms and account-owner consent.

Never request passwords, SMS OTPs, or raw browser session tokens through this dashboard. Do not claim a successful Shad connection until a real authorized integration has passed an end-to-end test.
