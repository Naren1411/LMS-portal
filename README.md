# SIET LMS — Full-Stack Student Portal

Express + SQLite backend serving the SIET LMS frontend. Deployable anywhere (Render, Railway, Fly.io, Docker, VPS).

## Run locally
```
npm install
npm run init-db
npm start
```
Open http://localhost:8080. Demo login: `24ECE001` / `naren123`.

## Test Accounts
- **Student 1:** `24ECE001` / `naren123`
- **Student 2:** `24ECE002` / `naren123`
- **Admin:** `ADMIN001` / `Admin@SIET2026`

## API
- POST /api/auth/login { regNo, password } -> { token, user }
- GET /api/profile (Bearer)
- GET /api/assignments (Bearer)
- POST /api/assignments/:id/submit (Bearer)
- GET /api/fees (Bearer)
- POST /api/fees/:id/pay (Bearer)

## Features
- Authentication with JWT + CSRF protection + login lockout
- Student portfolio: projects, achievements, skills, activities
- Academics: timetable, attendance, results, materials, assignments, notices
- Admin dashboard: student/faculty/subject management
- Faculty capabilities: timetable, attendance, results, materials, assignments, notices
- Fee management and payment tracking
- Certificate upload and verification
- Student directory

## Deploy

### Docker
```
docker build -t siet-lms . && docker run -p 8080:8080 siet-lms
```

### Fly.io
```
fly launch --name siet-lms
fly volume create siet_data --region sin --size 1
fly secrets set JWT_SECRET=your-secret-here
fly deploy
```

### Render
Uses render.yaml. Set JWT_SECRET and DB_PATH env vars in production.

## Environment Variables
- `JWT_SECRET` (required) — secret for JWT signing
- `PORT` (default 8080) — server port
- `DB_PATH` (default data/siet.db) — SQLite database path
- `UPLOAD_DIR` (default data/uploads) — file upload directory
- `NODE_ENV` — set to "production" for secure cookies
- `COOKIE_SECURE` — set to "true" to force secure cookies