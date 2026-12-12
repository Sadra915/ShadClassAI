# ShadClass AI

A minimal Persian-language attendance assistant dashboard for Shad groups.

## Current capabilities
- Supabase email/password sign-up and sign-in.
- Per-user selected Shad group and monitoring preference.
- Per-user attendance event history.
- Row-level security keeps student data isolated.
- Responsive, lightweight web panel.

## Shad integration status
No official, publicly verifiable Shad API for reading group polls and voting in existing polls has been confirmed. The dashboard therefore does not pretend to be connected. The adapter boundary is documented in `docs/shad-integration.md`; implement it only after an authorized API and its authentication flow are verified.

## Attendance integrity
A configured automation preference is not proof of physical attendance. Do not use the system to misrepresent attendance or bypass a school's attendance controls. The current dashboard stores preferences and events; it does not cast votes.

## Setup
1. Open `dashboard/index.html` through a static host.
2. Configure Supabase Auth email/password in the Supabase project.
3. The public publishable key and project URL are configured in `dashboard/config.js`.
4. Deploy the static site from the `dashboard` directory.

Never put a Supabase service-role key, Shad password, OTP, or session token in frontend code.

## Deployment
- Render static site: `https://shadclass-panel.onrender.com`
- Production source: `main` branch, published from the `dashboard/` directory.
- Git commits to `main` are configured to trigger automatic deployment on Render.
- After a deployment, verify the live site before announcing the release.
