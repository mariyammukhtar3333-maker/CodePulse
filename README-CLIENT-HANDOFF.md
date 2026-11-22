\

# CodePulse — Full-Stack Client Handoff Package

## What is included

- Existing CodePulse public website pages and visual assets/styles
- Node.js + Express REST API
- SQLite database (no MySQL Server required)
- SQL schema file: `backend/schema.sql`
- Password hashing using bcryptjs
- JWT session in HttpOnly cookie
- Owner, manager, employee and client roles
- Owner-controlled manager permissions
- User/client account creation endpoints
- Projects, tasks, client file submissions and manager feedback
- Meetings, attendance, leave and payroll record/approval APIs
- Owner setup page and login page

## Local requirements

- Node.js LTS (recommended)
- npm
- VS Code
- VS Code Live Server extension (or another static frontend server)

No MySQL installation is required. SQLite creates `backend/data/codepulse.sqlite` automatically.

## Run the backend

Open PowerShell in the extracted project:

```powershell
cd .\backend
npm install
npm run dev
```

API health check: `http://127.0.0.1:3000/api/health`

## Create the first Owner

Open `setup-owner.html` using Live Server. For this local starter, the setup key is:
`codepulse-local-setup-2026`

Create a unique owner email and a strong password of at least 10 characters. Do not reuse a personal password. The setup endpoint refuses to create a second owner.

Before sharing or deploying:

1. Change `OWNER_SETUP_KEY` and `JWT_SECRET` in `backend/.env`.
2. Keep `.env`, `backend/data`, and `backend/uploads` private and out of source control.
3. Disable or remove the first-owner setup endpoint after the owner account is created.
4. Configure HTTPS and a trusted production frontend origin.
5. Configure a real email provider and one-time invitation/password-reset delivery.
6. Add CSRF protection, audit logs, automated tests, upload type scanning, backups and restore testing.
7. Review all role and tenant-level data access with a security professional before using real client data.

## Login

Open `login.html` via Live Server and sign in with the Owner credentials created above.

## API overview

- `GET /api/health`
- `POST /api/setup/owner`
- `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
- `POST /api/auth/change-password`
- `GET/POST /api/users` (owner creates manager, employee, client accounts)
- `POST /api/clients` (owner or manager with permission)
- `PUT /api/managers/:id/permissions`
- `GET/POST /api/projects`
- `GET/POST/PATCH /api/tasks`
- `POST /api/projects/:id/submissions`, `GET /api/submissions`
- `POST /api/submissions/:id/feedback`
- `GET/POST /api/meetings`
- `GET/POST /api/attendance`
- `GET/POST/PATCH /api/leave`
- `GET/POST/PATCH /api/payroll`

## Honest delivery status

This is a full-stack implementation starter with persistent storage and real server-side authorization checks, but it is **not yet a production-certified commercial system**. The visual portal pages are starter workspaces, and some management workflows still need complete UI forms and end-to-end tests. Email invitation and password-reset delivery are not configured. Payroll is recordkeeping and owner approval, not actual bank transfers. Before commercial client handoff, finish UI workflows, run acceptance tests, configure hosting/domain/HTTPS/email/backups, and obtain a security review.
