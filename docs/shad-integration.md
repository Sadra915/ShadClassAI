# Shad integration

This project currently uses the third-party `maxrubika==1.22.1` package. It is not an official Shad SDK and can break when the platform changes.

## Authentication
The panel supports two flows:
1. Phone + one-time code: backend requests a code, verifies it using the package `sign_in` call, then exports an encrypted StringSession with `get_string_session(password=...)`.
2. Existing encrypted StringSession: the browser sends it with its decryption passphrase to the backend for each action.

The OTP challenge is held only in server process memory for at most ten minutes, linked to the signed-in Supabase user, limited to 3 code requests per 10 minutes and 5 verification attempts. Restarting the backend invalidates pending challenges. The StringSession is stored in browser localStorage in encrypted form; its decryption password is not stored.

## Messaging
The adapter calls `Shad.send_message(group_guid, text=..., schedule_time=...)`. Scheduled messages are registered with Shad's own scheduled-message facility; the dashboard does not need to remain open. Immediate and scheduled sends require a fresh confirmation and are rate-limited to five sends per user per minute, with at least three seconds between sends.

## API endpoints
- `POST /api/shad/auth/send-code`
- `POST /api/shad/auth/verify-code`
- `POST /api/shad/connect`
- `POST /api/shad/chats`
- `POST /api/shad/messages`
- `POST /api/shad/send`
- `POST /api/shad/poll-status`
- `POST /api/shad/vote`
- `GET /health`

All API actions except the health endpoint validate the Supabase bearer token. No Supabase service-role key is used by this service.

## Deployment
The existing Render backend service uses root-level `main.py` which imports `backend.main:app`, installs `backend/requirements.txt`, and starts `uvicorn main:app --host 0.0.0.0 --port $PORT`. Required environment variables:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `PANEL_ORIGIN=https://shadclass-panel.onrender.com`

## Security notes
Never commit Shad credentials, OTPs, raw session tokens, or service-role keys. Use this only for opted-in messaging to groups where the account is allowed to post. Do not send unsolicited bulk messages or misrepresent physical attendance.
