# Security

Report vulnerabilities privately to the repository owner (do not open a
public issue).

## Controls in place

- **Authentication:** bcrypt password hashes; constant-work check for unknown
  emails; PyJWT with an allow-listed HMAC algorithm; tokens carry `iat`, `jti`
  and a version, checked against the database on every protected request
  (logout or deactivation takes effect immediately); unique email index.
- **Authorization:** `customer`/`admin` roles read from the database, never
  from the token; admin routes behind `require_admin`; roles granted only by
  CLI (`scripts/grant_admin.py`). Orders and carts are per user.
- **Commerce:** demo only, no payment data is handled. Prices and
  availability are always taken from the server.
- **Abuse protection:** per-IP (and per-email for login) sliding-window rate
  limits with `429` + `Retry-After`; request body and input bounds; visual
  search caps image size, pixel count, outbound fetches and time.
- **Headers:** `nosniff`, `Referrer-Policy`, `X-Frame-Options` (API),
  HSTS outside development, `no-store` on auth responses; baseline headers on
  SSR responses.
- **CORS:** explicit origins only (`*` refused in production), no credentials,
  limited methods and headers.
- **Errors and logs:** unhandled errors return a generic body with a request
  ID; logs never contain query strings, bodies, passwords or tokens.
- **Supply chain:** gitleaks over full history and GitGuardian on every PR;
  `npm audit` and `pip-audit` reported in CI.

## Secrets

`backend/.env` holds all secrets and is git-ignored. Use `backend/.env.example`
as the template. Rotate `JWT_SECRET` to revoke every session.

## Known limitations

- Rate limits are per process; with several replicas put a shared limiter
  (gateway or Redis) in front.
- No CSP is set by the app; set it at the host where origins are known.
- Search, recommendations and the copilot are anonymous by design.
