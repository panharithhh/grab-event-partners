# Event Partner

Built for the Grab Cambodia event partnership challenge (Dichi Academy Techpreneur). Not an official Grab product.

**The problem:** Grab's small partnerships team can't review every event request, and many organizers don't know Grab supports events. Grab also wants to fund only the events that bring new riders.

**The idea:** every organizer gets an instant answer, and Grab's team only reviews the few events worth funding.

## How it works

1. **The organizer sends one short form**: the event, one section for each scored question with an optional free-text box, and what they ask for (ride discounts, the booth fee, app promotion; never cash). Organizers never see the score or the points.
2. **Instant check.** Four must-pass rules: at least 4 weeks' notice, inside Grab's area, no rival ride app sponsor, enough people after Grab plans for half the promised crowd.
3. **Score out of 100** from four weighted questions: audience fit 30, likely mobility demand 25, measurable value 20, brand visibility 25. Only Grab staff see it.
4. **Level.** A score at or above the review line (60) goes to Grab's weekly review. Below it, the organizer gets the free kit (ride link, QR code, poster) and can buy vouchers. A failed check gets the free kit automatically.
5. **Grab decides.** Staff see a ranked queue with a suggested amount that follows the monthly budget. They approve, ask for details, or decline, and verify new organizers.
6. **Chat.** After Grab approves a request, Grab and the organizer can message each other on that request. New messages appear live.
7. **Share and measure.** Each request has a public ride link and QR code. After the event, staff enter rides, new users and spend, and the Results tab shows cost per new user above and below the review line.

## Accounts

- **Organizers** create their own account on the sign-in page.
- **Grab staff** accounts are added by an admin (see the end of `supabase/schema.sql`).
- Demo accounts use `@example.com` emails: `reviewer@example.com` (Grab staff) and `riverside@example.com`, `techclub@example.com`, `english@example.com` and others (organizers). The demo password is shared privately. Change it before you show the app in public.

## Tech

- Static site: `index.html`, `styles.css`, `app.js`, `config.js`. No build step.
- Supabase: Postgres with row-level security, email and password sign-in, and one Edge Function (`register`) that creates organizer accounts that can sign in right away.
- Libraries from jsDelivr: `@supabase/supabase-js` 2.45.4 and `qrcode-generator` 1.4.4.

## Security in short

- The anon key in `config.js` is public by design. Row-level security decides what each account can read and change.
- Organizers see only their own account and requests. They can't verify themselves, approve requests, change the rules or make themselves staff. Database triggers enforce this.
- Staff status lives in a table that only an admin can change.
- The public ride page reads a few safe fields through `ride_info(code)`.

## Set it up from scratch

1. Create a Supabase project. Run `supabase/schema.sql` in the SQL editor.
2. Deploy the function: `supabase functions deploy register --no-verify-jwt`.
3. Put your project URL and anon key in `config.js`.
4. Deploy the folder as a static site. On Render: New Static Site, build command `echo "No build step"`, publish directory `.` (or use `render.yaml`).
5. Optional: in Supabase Authentication settings, turn on leaked password protection.

## Working as a team

See [CONTRIBUTING.md](CONTRIBUTING.md): how to run the site locally, how to ship a feature through a pull request, and the rules that keep the live site working. Run `npm test` before every pull request. GitHub runs the same tests on every push.

## Languages

The EN / ខ្មែរ switch in the top bar changes every page, including the rider page, between English and Khmer. Each phone or browser remembers its choice. A phone set to Khmer starts in Khmer.

All Khmer text is in `i18n.js`, one line per sentence: `"English": "Khmer"`. To fix a word, change only the Khmer side. Keep `{braces}` and tags like `<b>` as they are. A line that is missing shows the English text.

## Current limits

- The ride link opens a public event page. It does not connect to the real Grab app or apply real discounts.
- Ride costs are estimates from the rules: people expected × share Grab plans for × share who use the link × rides per guest × max discount per ride, plus the booth fee.
- The four past events and their results are sample data.
