# SIET LMS — Full-Stack Student Portal

Express + SQLite backend serving the SIET LMS frontend. Deployable anywhere (Render, Railway, Fly.io, Docker, VPS).

## Run locally
```
npm install
npm run init-db
npm start
```
Open http://localhost:3000. Demo login: `714024104034` / `rahul123`.

## API
- POST /api/auth/login { regNo, password } -> { token, user }
- GET /api/profile (Bearer)
- GET /api/assignments (Bearer)
- POST /api/assignments/:id/submit (Bearer)
- GET /api/fees (Bearer)
- POST /api/fees/:id/pay (Bearer)

## Deploy
- Docker: `docker build -t siet-lms . && docker run -p 3000:3000 siet-lms`
- Render: uses render.yaml
- Set JWT_SECRET and DB_PATH env vars in production.
