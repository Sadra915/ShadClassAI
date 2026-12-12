# Auth and deployment setup
Production site: https://shadclass-panel.onrender.com
Supabase project: jtvwfwhrelsgdkrhnopt

The browser client now:
- sends signup confirmation to the production site URL;
- handles the implicit email-confirmation callback in the URL fragment;
- supports resend confirmation;
- supports password recovery and password update;
- keeps email confirmation enabled (do not disable it to hide a broken redirect).

Required one-time Supabase Dashboard configuration:
1. Authentication -> URL Configuration
2. Set Site URL to https://shadclass-panel.onrender.com
3. Add https://shadclass-panel.onrender.com/** to Redirect URLs (or the exact URL without wildcard if preferred).
4. Authentication -> Providers -> Email: keep email/password enabled and Confirm email enabled.
5. For reliable production email delivery, configure a custom SMTP provider and verify its sender domain. Supabase default mail service is rate-limited and intended for testing.

No service_role key belongs in this static frontend. No Shad credentials or session tokens are collected.
