# ShadClass AI

A minimal attendance assistant for Shad groups.

## Consent model

- A student selects the Shad group to monitor.
- The app detects attendance polls in that selected group.
- The app must ask the student to confirm each individual vote.
- The app may submit the **Present** vote only after explicit confirmation for that poll.
- No automatic voting, standing consent, or pre-authorized unattended voting is supported.
- If the student does not confirm, no vote is submitted.

## Backend

Supabase stores per-user group preferences and attendance events with row-level security. Shad connectivity is not yet implemented; it requires a verified, authorized integration method.
