# STEA Master API (foundation)

This service contains the Phase 0.5 admin authentication foundation. It does not provision VPN clients.

## Local configuration

1. Copy placeholder keys from `.env.example` into the existing local `.env` as appropriate.
2. Set a random `AUTH_SECRET` of at least 32 characters.
3. Set `NEXT_PUBLIC_MASTER_API_URL=http://localhost:5000` for the local frontend.
4. Do not run the bootstrap command against an uninspected database.

Commands:

```bash
npm run master:dev
npm run admin:bootstrap
npm test
```

The browser API uses a short-lived, signed, HttpOnly, SameSite=Lax cookie. Password changes increment `auth_version`, invalidating previous sessions. Production cookies are Secure.

The service intentionally exposes only the Phase 0.5 health and authentication/access endpoints. Legacy order/plan/server endpoints have not been copied from `server.js`.

