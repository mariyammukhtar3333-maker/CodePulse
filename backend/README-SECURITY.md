# CodePulse backend security notes

- Passwords are hashed with bcryptjs (12 rounds).
- Session JWT is stored in an HttpOnly cookie; never put passwords or tokens in frontend localStorage.
- Protected API routes enforce roles on the server.
- Manager permissions are stored in `manager_permissions` and controlled by the owner.
- Uploaded client files are limited to 10 MB. This starter stores files locally in `backend/uploads`.
- SQLite database is created automatically at `backend/data/codepulse.sqlite`.
- The first owner is created through `/api/setup/owner`; protect the setup key and remove/disable setup access after initialization in a production deployment.
- Use HTTPS, a strong random JWT_SECRET, a real email provider, backups, CSRF protection, audit logging, and a reviewed deployment configuration before production use.
- Email invitations and password-reset email delivery are not connected in this starter. Do not send passwords by email.
