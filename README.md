# Tenurage

The AI-run estate and letting agency, part of Aultrum.

- **Today**: the day at a glance, and what needs you.
- **Platform**: what everything else works from.
  - **Properties**: every property on the books. **Listings**: the ones on the market, and what each advert still lacks. Nothing is sent to the portals yet.
  - **Teamline**: the agency's own staff, what each has on, and (for admins) who can sign in.
  - **Partners**: people outside the agency: contractors, solicitors, referencing firms.
  - **Calendar**: viewings, appointments, repair visits, and compliance, tenancy and offer deadlines in one month view. A feature with dates of its own adds a source in `lib/calendar.ts`. `/viewings`, where viewings are marked, opens from it.
- **Applicants**: who's looking, and how far along they are.
- **Reception**: where enquiries land. Texts from people the agency doesn't know and anything Swarmp Push passes on arrive by themselves; calls, emails and portal enquiries are added by hand. Each is triaged by plain rules (`lib/reception/triage.ts`) and sent to Swarmp, which drafts a reply for someone to check, or to Teamline. A new source only has to call `receiveEnquiry`.
- **Teamline inbox and chat**: what needs a person lands in the inbox, for one of the staff or whoever's free, and colleagues chat with the whole office, one to one or in groups. Anything that hands work to a person calls `sendToInbox` in `lib/teamline/inbox.ts`.
- **Swarmp Push** (once Linkbot; the code still says `linkbot`): texts and calls people for the office: Teamline, applicants, partners or any UK number (`lib/push`). A call says it's automated, waits for 1, reads the office's message, and takes an answer in words or puts them through to the office phone. A colleague's answer goes back to whoever asked; anyone else's lands in Reception. It also texts matched applicants about viewings in waves, books the first to reply YES, sends reminders and asks how it went. The office can text it too; anything that changes something waits for YES and a code.
- **Swarmp**: ask about the agency in plain English; changes it proposes wait for your approval.
- **Docs**: everything the agency keeps: photos, tour videos, certificates, files from Swarmp, and documents written here. Drafts particulars, viewing confirmations and letters. What Tenurage doesn't hold is left as `[add …]`, never guessed. No tenancy agreements or legal notices.
- **Compliance**: for properties to let in England: gas, electrical, EPC, alarms, licences, the rental register, and the agency's own memberships. Opens on what's due. The rules and their GOV.UK and HSE sources are in `lib/compliance.ts`; a date or rule that changes is changed there. Anything that belongs to a tenancy is in Legals.
- **Maintenance**: repairs, from the report to fixed, each with a history. Opened by hand or from a repair in Reception, then given to a partner or someone in Teamline and booked in. The targets (1, 7 and 28 days) are Tenurage's own, in `lib/maintenance/rules.ts`, not the law.
- **Legals**: tenancies in England and what each still needs: right to rent, written terms, the deposit, and the dates on rent increases, notices to leave and tenants' notices. Its own pages: **Landlords** (and sellers), **Ownerships** (who owns each property, their shares and the consents to let), **Agreements** (tenancies, and the agency's terms and fees with landlords, one at a time on a property), **Notices** and **Other** (disputes, court cases and anything else with a date). It keeps dates and refuses ones that are too soon; it doesn't write notices or give advice. The rules and their GOV.UK sources are in `lib/legals/rules.ts` and `lib/legals/owners.ts`.
- **Payments**: the rent each tenancy in Legals owes, and whether it has come in. It reads the agency's bank account through Yapily, or statements uploaded as CSV, keeps only money coming in, and never moves any. Swarmp matches a payment by itself when the amount and something else fit one tenancy (`lib/payments/match.ts`) and leaves the rest to a person. It writes texts to late tenants, and to landlords from the second one, which wait for approval unless an admin switches that off. Rent is never called late until the bank has been read past the day it was due. The rules are in `lib/payments/rules.ts`.
- **Disposition**: offers on sales and lets, through to sold or let. Accepting one takes the property off the market; if it falls through, it goes back on. An offer over the advertised rent is refused. A finished let starts its tenancy in Legals. The steps are in `lib/disposition/rules.ts`.
- **Import**: properties, applicants and certificate expiry dates from a CSV file.
- **Integrations**: Reapit (imports properties and applicants), Gateway in Aultrum Elements, Aultrum ID (next).

Swarmp Push invites and reminds people, and rings anyone outside Teamline, between 8am and 8pm UK time only; it answers people who text it at any time. Days and times are always UK time (`lib/time.ts`).

## Run it locally

```bash
npm install
cp .env.example .env    # DATABASE_URL for a local Postgres
npx prisma migrate deploy && npm run db:seed
npm run dev             # sign in as admin@tenurage.demo / tenurage123
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:contract` (needs the database), `npm run db:check-migrations`.

## Settings (Vercel)

| Setting | Needed for |
| --- | --- |
| `DATABASE_URL` | Everything. Migrations run on each deploy. |
| `AUTH_SECRET` | Sign-in sessions and sealing integration secrets. 32+ random characters. |
| `APP_URL` | Links and Twilio webhooks, e.g. `https://app.tenurage.com`. When it starts with `app.`, the same domain without it (tenurage.com, www.tenurage.com) serves the landing page and sends sign-in and the app to APP_URL. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Swarmp Push's texts and calls. Tenurage buys each agency's UK mobile number itself, under the account's approved UK mobile regulatory bundle, which it finds through Twilio's API. |
| `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET` | Recommended: a Twilio API key (Console → Account → API keys & tokens → Create API key, Standard). Requests to Twilio use it instead of the auth token, which then only checks incoming texts. |
| `TWILIO_FROM` | Optional: a shared number to text from until an agency's own number is bought. |
| `ANTHROPIC_API_KEY` | Swarmp, Swarmp Push's replies, and AI-written Docs. Without it, the rest still works. |
| `BLOB_READ_WRITE_TOKEN` | Files in Docs. Vercel adds it when a **private** Blob store is connected to the project. Without it, uploads are off in production; in development, files go in `.files` (or `FILES_DIR`). |
| `FILES_LIMIT_GB` | Optional: the most all agencies' files can take up together. It's 0.9 unless set, because Vercel's free plan locks every file for 30 days past 1 GB. Raise it on a paid plan. Each agency can have 5 GB. |
| `YAPILY_APP_ID`, `YAPILY_APP_SECRET` | Linking agencies' banks in Payments, from the application in the Yapily Console. Without them, agencies upload statements. |
| `CRON_SECRET` | Runs `/api/cron/linkbot` on the schedule in `vercel.json`: once a day, the most Vercel's Hobby plan allows. On Pro, change it to `*/5 * * * *`, so waves and reminders go out on time when nobody has Tenurage open. The same run does the daily Reapit sync and reads linked banks. |
| `LINKBOT_NUMBERS_PER_DAY` | Optional: the most phone numbers bought in a day, across all agencies (20). |
| `PUSH_PER_DAY` | Optional: the most calls an agency can have made in a day, and the most texts to people who aren't in Teamline or applicants (50 each). |
| `PREVIEW_MIGRATIONS` | Previews never migrate the database, because Vercel gives them the production one. Set to `true` only once previews have a database of their own. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Password links by email, and emailing the office when an applicant asks for them. Without them, an admin copies a password link from Settings, and messages show on Today. |

When you delete an agency by hand, delete its files too: they're in the Blob store, in the folder named with the agency's id.

Reapit credentials are per agency, entered by an admin under Integrations, and stored encrypted.
