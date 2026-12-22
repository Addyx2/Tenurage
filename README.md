# Tenurage

The AI-run estate and letting agency, part of Aultrum.

- **Today**: the day at a glance, and what needs you.
- **Cornerstone**: what everything else works from, and what comes out of it.
  - **Properties**: the units the agency manages: who lives in each, whose it is and the service (`lib/managed.ts`). A home for sale is only here if it has a tenant or a management agreement. **Listings**: the units being offered out, for sale and to let, and what each advert still lacks. Nothing is sent to the portals yet. **Applicants** are under Listings: who's interested in each published one, and how far along they are (`lib/listing-applicants.ts`). Anyone who enquired about it, viewed it or offered is on it by themselves, and the office can put people on by hand. Every applicant is for a listing, so adding one asks which; anyone imported without one waits under "Needs a listing".
  - **Teamline**: the agency's own staff, what each has on, and (for admins) who can sign in.
  - **Partners**: people outside the agency: contractors, solicitors, referencing firms.
  - **Calendar**: viewings, appointments, repair visits, and compliance, tenancy and offer deadlines in one month view. A feature with dates of its own adds a source in `lib/calendar.ts`. Viewings are a category here: booked, moved, cancelled and marked on their day.
  - **Disposition**: what comes out of it all. **Offers** go through to sold or let: accepting one takes the property off the market; if it falls through, it goes back on. An offer over the advertised rent is refused. The steps are in `lib/disposition/rules.ts`. **Sales** and **Lettings** are the records of what was made, with the dates and links to the docs, walkthroughs and agreements that go with each (`lib/disposition/records-store.ts`). A finished let starts its tenancy in Legals, and a tenancy added there without an offer is a letting too.
  - **Docs**: the same files as Docs below, stored once (`components/docs/DocsLibrary.tsx`). Cornerstone is for every product, so when there's a second one its files show here and not in Tenurage's Docs.
- **Reception**: where enquiries land. Texts from people the agency doesn't know and anything Swarmp Push passes on arrive by themselves; calls, emails and portal enquiries are added by hand. Each is triaged by plain rules (`lib/reception/triage.ts`). Swarmp picks up what it can: it texts the person back, books a viewing, a repair visit at the home on their tenancy, a valuation or a call into the Calendar (`lib/reception/book.ts`), and hands over anything it can't finish (`lib/reception/auto.ts`). Urgent things, offers, complaints and legal matters go straight to Teamline. That happens while the Auto-Swarmp switch at the top of Reception is on. It starts off: then someone triages each enquiry, and Swarmp only drafts replies for them to send. A new source only has to call `receiveEnquiry`, then `pickUp`.
- **Teamline inbox and chat**: what needs a person lands in the inbox, for one of the staff or whoever's free, and colleagues chat with the whole office, one to one or in groups. Anything that hands work to a person calls `sendToInbox` in `lib/teamline/inbox.ts`.
- **Swarmp Push** (once Linkbot; the code still says `linkbot`): texts and calls people for the office: Teamline, applicants, partners or any UK number (`lib/push`). A call says it's automated, waits for 1, reads the office's message, and takes an answer in words or puts them through to the office phone. A colleague's answer goes back to whoever asked; anyone else's lands in Reception. It also texts matched applicants about viewings in waves, books the first to reply YES, sends reminders and asks how it went. The office can text it too; anything that changes something waits for YES and a code.
- **Swarmp**: the assistant, on every page (the button or `/`) and on a page of its own with past chats and files. It knows which page you're on, looks things up, and can do what the office can, within that person's own permissions; every change waits for their approval. What it can do is in `lib/swarmp/actions`, and the forms use the same functions, so a feature adds its own there. It runs on Claude, OpenAI, Gemini or any OpenAI-style AI (`lib/ai`). Each person can connect their own Gmail or Outlook, and its calendar, under Integrations (`lib/apps`), for Swarmp to use for them alone.
- **Walkthroughs**: rooms photographed live on a phone and turned into 3D, for tours, move-in checks and a record of what's in a home. Someone stands in the middle of a room and turns round; Tenurage takes 30 photos and joins them up on the phone (`lib/walkthroughs/align.ts`), with no outside 3D service. Tapping the corners gives a room its real shape, about right but not a survey, and marking a doorway from both sides joins two rooms. Swarmp suggests what's in the photos and a person confirms it. A price only counts as checked when Tenurage read it itself, from a shop's page or a price search, with the shop and the day; a typed price or a receipt says so. Once locked, nothing can be changed, and a tour can be shared by link without its items or prices. Each tenant gets a link of their own to a locked move-in check, to say what isn't right and sign (`lib/walkthroughs/sign.ts`); it's kept with their tenancy, under Agreements. A move-out check opens beside the move-in one, turned the same way, and Swarmp suggests what has changed (`lib/walkthroughs/compare.ts`). Only changes a person confirms count, and Swarmp never says whether something is fair wear and tear. Other features read all of it through `lib/walkthroughs/record.ts`.
- **Skills**: jobs written down the way the agency wants them done, for Swarmp to follow on any page and in connected apps. Six come ready-made (`lib/skills/ready-made.ts`: add one there for every agency); admins change those, turn them off, write their own or load one from a file (`lib/skills/file.ts`), from the chat or `/skills`. A skill adds no powers: changes still wait for approval. The deposit scheme report is one, made as a PDF by `make_report` (`lib/reports`).
- **Docs**: everything the agency keeps: photos, tour videos, certificates, files from Swarmp, and documents written here. Drafts particulars, viewing confirmations and letters. What Tenurage doesn't hold is left as `[add …]`, never guessed. No tenancy agreements or legal notices.
- **Compliance**: for properties to let in England: gas, electrical, EPC, alarms, licences, the rental register, and the agency's own memberships. Opens on what's due. The rules and their GOV.UK and HSE sources are in `lib/compliance.ts`; a date or rule that changes is changed there. Anything that belongs to a tenancy is in Legals.
- **Maintenance**: repairs, from the report to fixed, each with a history. Opened by hand or from a repair in Reception, then given to a partner or someone in Teamline and booked in. The targets (1, 7 and 28 days) are Tenurage's own, in `lib/maintenance/rules.ts`, not the law.
- **Legals**: tenancies in England and what each still needs: right to rent, written terms, the deposit, and the dates on rent increases, notices to leave and tenants' notices. Its own pages: **Landlords** (and sellers), **Ownerships** (who owns each property, their shares and the consents to let), **Agreements** (tenancies, and the agency's terms and fees with landlords, one at a time on a property), **Notices** and **Other** (disputes, court cases and anything else with a date). It keeps dates and refuses ones that are too soon; it doesn't write notices or give advice. The rules and their GOV.UK sources are in `lib/legals/rules.ts` and `lib/legals/owners.ts`.
- **Payments**: the rent each tenancy in Legals owes, and whether it has come in. It reads the agency's bank account through Yapily, or statements uploaded as CSV, keeps only money coming in, and never moves any. Swarmp matches a payment by itself when the amount and something else fit one tenancy (`lib/payments/match.ts`) and leaves the rest to a person. It writes texts to late tenants, and to landlords from the second one, which wait for approval unless an admin switches that off. Rent is never called late until the bank has been read past the day it was due. The rules are in `lib/payments/rules.ts`.
- **Accounts**: the agency's plan, credits and meter, under Billing, for admins. See Plans below.
- **Import**: properties, applicants and certificate expiry dates from a CSV file.
- **Integrations**: Reapit (imports properties and applicants), Gateway in Aultrum Elements, Aultrum ID (next).

Walkthrough photos can only come from the camera inside Tenurage: there's no upload, the server picks which way round and two extra checks at random, each photo has to match its place and arrive in order, and its fingerprint (SHA-256) is sent the moment it's taken. That's strong evidence, not proof. A web page can't rule out someone who sets out to fake a camera or a phone's movement or location, or who photographs a screen; only a native app, with Apple's and Google's own checks on the phone, gets closer. A tenant's signature is the same: it shows that whoever had the link signed that exact record, not who they were.

Swarmp Push invites and reminds people, and rings anyone outside Teamline, between 8am and 8pm UK time only; it answers people who text it at any time. Days and times are always UK time (`lib/time.ts`).

### Swarmp on the phone

`lib/live` lets Swarmp answer an agency's Swarmp Push number, and talk to people outside Teamline after Swarmp Push has read them a message. An admin chooses who answers in Swarmp Push settings; it starts as the office. Twilio says who's speaking and that it's an AI, then connects the call to OpenAI's GPT-Live, which does the talking. When something has to be looked up or booked, OpenAI asks Tenurage, and Claude works it out with the same bookings Reception uses. Each call is an enquiry in Reception, with what was said; anything left to do goes to Teamline. If OpenAI doesn't pick up, the office is rung as before.

To switch it on: give the OpenAI project access to GPT-Live over SIP, add a webhook in its settings for `live.transport.incoming` to `<APP_URL>/api/webhooks/openai`, and set the project's id and the webhook's secret above. A server listens in for the whole call. Vercel's Hobby plan stops a function after five minutes, so it hands over to a fresh one before then.

### Plans

Cornerstone Solo, Mega, Ultra and Enterprise, at `/pricing` and in Accounts, Billing. What each costs and includes is in `lib/plans/plans.ts`, and nowhere else. Each has limits on people, properties and storage, and some Swarmp credits. Sold and withdrawn properties don't count. Agencies here before plans are on Ultra; new ones start on Solo, or the one they chose. Enterprise is set on an agency by hand (`plan` = `enterprise`).

Credits pay for AI, texts, calls and price searches, at twice what each costs us. The costs and where they came from are in `lib/plans/rates.ts`; check them now and then, and when adding an AI model (its price goes beside it in `lib/ai`). Anything new that spends money calls `spend()` in `lib/plans/usage.ts`, and asks `spent()` first; `aiTurn` does both. Past its credits an agency's use goes on its meter, up to a monthly limit an admin sets. At the limit, Swarmp stops starting things, Reception gives enquiries to Teamline, and confirmations, reminders and safety texts still go.

Nobody is charged yet. Until `CHARGE_AGENCIES` is `1`, any plan can be chosen for nothing, every plan stops at £10 of credits and 5 GB, and the meter stays at nothing. Before setting it: build taking payment (`choosePlan` in `lib/plans/change.ts` refuses until then), give everyone the 30 days' notice the terms promise, and move Vercel to a paid plan, because the free one is for non-commercial use.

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
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | Swarmp, Swarmp Push's replies, and AI-written Docs. One is enough; with more, people can choose, and another takes over when one isn't answering. Without any, the rest still works. |
| `OPENAI_PROJECT_ID`, `OPENAI_WEBHOOK_SECRET` | Swarmp talking on the phone, with `OPENAI_API_KEY` and Twilio. See below. |
| `OPENAI_LIVE_MODEL`, `OPENAI_LIVE_VOICE`, `OPENAI_SIP_HOST` | Optional: the phone voice's model (`gpt-live-1.2`), its voice (`marin`) and where calls go (`sip.api.openai.com`). |
| `AI_CALL_MODEL` | Optional: who does the thinking on calls. Otherwise Claude Sonnet, or whichever AI has a key. |
| `LIVE_CALLS_PER_DAY` | Optional: calls Swarmp talks on for one agency in a day. 50 unless set. |
| `AI_COMPATIBLE_URL`, `AI_COMPATIBLE_KEY`, `AI_COMPATIBLE_MODEL`, `AI_COMPATIBLE_NAME` | Optional: any other AI with an OpenAI-style "chat completions" address. |
| `AI_COMPATIBLE_PRICE` | Optional: what that AI costs, in dollars per million tokens read and written, e.g. `2/10`. Without it, it's counted as dearly as the dearest. |
| `AI_MODEL` | Optional: the usual model, e.g. `openai:gpt-6.3-astra`. Otherwise it's the first with a key. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | People connecting their own Gmail and Google Calendar. From a Google Cloud OAuth client (web application) with the Gmail and Calendar APIs on, and `APP_URL` + `/api/apps/google/callback` as a redirect address. Google has to verify the app before people outside its test list can use it freely. |
| `GOOGLE_READ_MAIL` | Set to `1` to let Swarmp read Gmail too, once Google has approved the app for it, which takes a security assessment. Until then it sends, but doesn't read. |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | The same for Outlook. From an app registration in Microsoft Entra, for any organisation and personal accounts, with `APP_URL` + `/api/apps/microsoft/callback` as a web redirect address. An agency's Microsoft admin may have to allow it. |
| `BLOB_READ_WRITE_TOKEN` | Files in Docs. Vercel adds it when a **private** Blob store is connected to the project. Without it, uploads are off in production; in development, files go in `.files` (or `FILES_DIR`). |
| `SERPAPI_KEY` | Optional. Searches Google Shopping for the price of things in a walkthrough, through [SerpApi](https://serpapi.com/pricing). Without it, people paste a shop's page for Tenurage to check. |
| `FILES_LIMIT_GB` | Optional: the most all agencies' files can take up together. It's 0.9 unless set, because Vercel's free plan locks every file for 30 days past 1 GB. Raise it on a paid plan. How much each agency can have is in its plan, and one Solo plan alone comes with 5 GB. |
| `YAPILY_APP_ID`, `YAPILY_APP_SECRET` | Linking agencies' banks in Payments, from the application in the Yapily Console. Without them, agencies upload statements. |
| `CRON_SECRET` | Runs `/api/cron/linkbot` on the schedule in `vercel.json`: once a day, the most Vercel's Hobby plan allows. On Pro, change it to `*/5 * * * *`, so waves and reminders go out on time when nobody has Tenurage open. The same run does the daily Reapit sync and reads linked banks. |
| `LINKBOT_NUMBERS_PER_DAY` | Optional: the most phone numbers bought in a day, across all agencies (20). |
| `CHARGE_AGENCIES` | Leave unset. `1` starts plans' own credits and the meter. See Plans above. |
| `SALES_EMAIL` | Optional: where the pricing page sends Enterprise enquiries. Without it, the page doesn't offer an email. |
| `PUSH_PER_DAY` | Optional: the most calls an agency can have made in a day, and the most texts to people who aren't in Teamline or applicants (50 each). |
| `PREVIEW_MIGRATIONS` | Previews never migrate the database, because Vercel gives them the production one. Set to `true` only once previews have a database of their own. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Password links by email, and emailing the office when an applicant asks for them. Without them, an admin copies a password link from Settings, and messages show on Today. |

When you delete an agency by hand, delete its files too: they're in the Blob store, in the folder named with the agency's id.

Reapit credentials are per agency, entered by an admin under Integrations, and stored encrypted.
