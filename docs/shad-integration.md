# Shad integration

The adapter uses the unofficial `maxrubika` package and its Shad `Shad(string_session=..., password=..., platform="web")` client. It exposes authenticated endpoints for listing groups, reading poll messages, reading poll status, and explicitly confirmed poll voting.

## Security
- The browser sends the encrypted StringSession and its separate decryption password over HTTPS only for the current request.
- The adapter does not persist Shad credentials or write them to Supabase/logs.
- Each request validates the user's Supabase access token against the Supabase Auth `/user` endpoint.
- Never put a Shad session, its password, OTP, or Supabase service-role key in GitHub or frontend config.
- Poll voting requires a fresh explicit confirmation in the UI. Do not use this to misrepresent physical attendance.

## Deploy
A Render Python web service is defined in `shad_adapter/render.yaml`. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY` (the project's public publishable key is accepted for Auth user validation), and `ALLOWED_ORIGINS=https://shadclass-panel.onrender.com`.

## API maturity
This uses an unofficial library and undocumented platform behavior may change without notice. Group/poll object shapes vary by library version; verify with a real test account before production use. `get_messages(..., types="poll")` returns the library's poll message objects. `vote_poll` acts on the logged-in Shad account and is only exposed behind a fresh user confirmation.
