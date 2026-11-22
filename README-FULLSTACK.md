# CodePulse Full-Stack Edition

This ZIP upgrades the supplied CodePulse project with a Node/Express API, SQLite persistence, password hashing, HttpOnly-cookie sessions, role checks, manager permissions, project/task workflows, client file submissions and feedback, meetings, attendance, leave and payroll records.

## Requirements

- Node.js and npm
- VS Code
- No MySQL installation required

## 1. Install backend packages

Open PowerShell in the project folder:

```powershell
cd "$env:USERPROFILE\Desktop\CodePulse\backend"
npm install
```

## 2. Start the API

```powershell
npm run dev
```

Expected: `CodePulse API running at http://localhost:3000`

Check:
Open `http://localhost:3000/api/health`

## 3. Create the first Owner

For local development only, send a POST request to `http://localhost:3000/api/setup/owner` using Thunder Client or Postman:

```json
{
  "setupKey": "codepulse-local-setup-2026",
  "name": "CodePulse Owner",
  "email": "owner@example.com",
  "password": "Use-A-Long-Unique-Password"
}
```

Choose your own email and a unique password. Do not share passwords in chat. Change `OWNER_SETUP_KEY` and `JWT_SECRET` in `.env` before use. Never deploy with the sample keys.

## 4. Open the frontend

Use VS Code Live Server and open `login.html` through `http://127.0.0.1:5500/login.html`.
Log in with the owner account created above.

## Included API groups

- `/api/auth/*` login, current user and logout
- `/api/setup/owner` one-time first-owner setup
- `/api/users` owner-created manager/employee/client accounts
- `/api/managers/:id/permissions` owner-managed manager permissions
- `/api/projects`, `/api/tasks`
- `/api/projects/:id/submissions`, `/api/submissions`
- `/api/submissions/:id/feedback`
- `/api/meetings`
- `/api/attendance`, `/api/leave`
- `/api/payroll`

## Important scope and production checklist

This is a functional full-stack starter, not a finished, production-audited SaaS. Email delivery for invitations and password resets is not yet connected; the starter does not pretend emails were sent. Payroll is recordkeeping and approval only, not real bank transfers. Before real company/client data is used, add a verified email provider, one-time invitation/reset flows, CSRF protection, audit logs, stricter manager-to-project scoping, secure upload type scanning, automated tests, backups, HTTPS, and a production deployment review.
