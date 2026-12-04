# ScamPattern UI

Angular 20 client for the ScamPattern FastAPI service. The interface is an evidence-led
community signal desk: public users can check content and browse verified intelligence;
signed-in users can report incidents and manage their submissions; staff receive a
role-aware moderation and administration workspace.

## Run locally

1. Start the backend using the instructions in `../ScamPatternSVC/backend/README.md`.
   The API should be available at `http://127.0.0.1:8000`.
2. For local HTTP development, set `COOKIE_SECURE=false` in the backend `.env`.
   Restore `COOKIE_SECURE=true` when using HTTPS.
3. From this folder, install and start the Angular app:

   ```powershell
   npm install
   npm start
   ```

4. Open `http://localhost:4200`.

The Angular dev-server proxy forwards `/api/*` and `/health/*` to the FastAPI
service. API errors are shown in the UI; public pages remain usable when no account
is signed in. Access tokens are held in memory, and refresh sessions use the backend's
HttpOnly cookie and CSRF header contract.

## UI coverage

- Sign up, sign in/out, email verification links, password reset and profile/account controls.
- Public content checking, verified pattern search, exact URL/domain/phone/UPI lookup,
  and approved public report evidence.
- Anonymous or authenticated report submission, private report history, analysis,
  withdrawal and correction feedback.
- In-app alerts and category/region preferences.
- Role-aware staff review, report approval/rejection, analysis corrections, pattern
  verification, and indicator verification.
- Administrator dashboard and audited account-role management.

The UI deliberately follows the routes currently implemented by the backend rather
than treating the SRS proposal as an existing API. Report submissions run SLM analysis
inside the request, then remain private and pending human moderation. Structured
indicators and under-review candidate patterns are created from submitted evidence;
they are not publicly searchable until authorized staff approve the source reports and
verify the pattern or indicator. An empty public intelligence library is expected until
real reports complete that review workflow. The asynchronous worker lifecycle in the
SRS is not implemented by those routes yet.

Screenshot ingestion and feedback resolution are not exposed as complete API
workflows. Candidate edit/merge/dispute actions are available to moderators, but
candidate membership retrieval is not exposed, so the UI cannot safely select
candidate reports for a split operation.

## Build

```powershell
npm run build
```