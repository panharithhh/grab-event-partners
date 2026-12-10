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
6. **Chat.** After Grab approves a request, Grab and the organizer can message each other on that request, in a Telegram-style chat screen. New messages appear live. Organizers who joined through Telegram get each message from Grab in the bot. Everyone else gets an email (at most one per chat every 10 minutes).
7. **Share and measure.** Each request has a public ride link and QR code. After the event, staff enter rides, new users and spend, and the Results tab shows cost per new user above and below the review line.

## Accounts

Everything happens on the website. The Telegram bot only sends link buttons and messages. There is no Mini App.

- **Organizers** open the Telegram bot and tap Start, or send `/link`. The bot sends an Open button that opens Event Partner, signed in. Telegram opens it in its own browser. Each button is a one-time link: it works once, within 15 minutes, and a new one stops the older ones.
- **New organizers** tap Start too. The first button opens a short sign-up form on the website (organization, contact name, phone). The account is linked to their Telegram, so Grab's messages come to the bot.
- **Messages.** When Grab writes (or approves, declines, or asks for details), the organizer gets it in the bot, with an Open the chat button. The button opens that chat on the website, signed in, with a new one-time link. Grab staff whose Telegram is linked get the organizer's replies the same way.
- **Grab staff** sign in on the website with email and password: https://grab-event-partners.onrender.com/#grab (or Sign in under Grab staff on the first page). Grab staff cannot make accounts.
- **The Event Partner team (admins)** make the Grab accounts. Sign in at the same page with the admin account. The Admin page has three tabs: Grab accounts (add an account, set a new password, turn an account off or on), History, and Your password. A turned-off account cannot sign in, and its sign-in ends.
- **History.** Grab staff and admins see who did what, and when: each approve, decline, question, amount change, results, verification, budget and rule change, and each account change. Database triggers write it, so the app cannot skip or change it.
- **Sign out.** The top bar has Sign out. In Telegram, `/logout` (Khmer: `/jenh`, or type ចាកចេញ) shows the accounts linked to that Telegram as buttons, and the person taps one. Telegram stays linked, so bot messages still arrive.
- A button in an old bot message can still open the website inside Telegram. The page then says: send `/link` to the bot.
- **The bot speaks English and Khmer.** `/start` is English and `/khmer` is Khmer. Every message has a button for the other language, and a `t.me/<bot>?start=km` link starts in Khmer.
- **Two demo accounts work every time** with email and password in any browser: `riverside@example.com` (organizer) and `reviewer@example.com` (Grab staff). Use Sign in with a demo account on the first page. The server marks them with `app_metadata.demo`. The passwords are shared privately.
- Demo data uses `@example.com` emails. The public ride page for event guests (`<site>/?ride=<code>`) opens in any browser.

## Tech

- Static site: `index.html`, `styles.css`, `app.js`, `config.js`. No build step.
- Supabase: Postgres with row-level security, and Edge Functions: `tg-bot` (the Telegram bot: link buttons), `portal` (turns a link into a sign-in, and makes new organizer accounts), `admin` (the Admin page: Grab accounts) and `notify` (chat messages by Telegram or email). `register` is an old endpoint that now only answers that organizers start in Telegram.
- Libraries from jsDelivr: `@supabase/supabase-js` 2.45.4 and `qrcode-generator` 1.4.4.

## Security in short

- The anon key in `config.js` is public by design. Row-level security decides what each account can read and change.
- Organizers see only their own account and requests. They can't verify themselves, approve requests, change the rules or make themselves staff. Database triggers enforce this.
- Staff status lives in a table that only an admin can change. Only an admin (`app_metadata.admin`, which the server sets) can call the `admin` function.
- Each one-time link works once, within 15 minutes. The database keeps only a SHA-256 hash of it.
- The public ride page reads a few safe fields through `ride_info(code)`.

## Set it up from scratch

1. Create a Supabase project. Run `supabase/schema.sql` in the SQL editor.
2. Deploy the functions: `supabase functions deploy tg-bot --no-verify-jwt`, `supabase functions deploy portal --no-verify-jwt`, `supabase functions deploy admin` and `supabase functions deploy notify`.
3. Put your project URL and anon key in `config.js`.
4. Deploy the folder as a static site. On Render: New Static Site, build command `echo "No build step"`, publish directory `.` (or use `render.yaml`).
5. The Telegram bot: create it with @BotFather and copy its token. Add it as the Edge Function secret `TELEGRAM_BOT_TOKEN`. Then open `<project URL>/functions/v1/tg-bot?setup=1` once in a browser. It connects the bot, sets the commands and the normal menu button (no Mini App), and shows the bot's name on the website. Run it again after you change `APP_URL` or the bot.
6. The first admin: make an account in Supabase Authentication, then mark it as admin with the SQL at the end of `supabase/schema.sql`. Sign in with it on the website and add the Grab accounts on the Admin page.
7. Optional: in Supabase Authentication settings, turn on leaked password protection.
8. Optional, for chat emails: add an Edge Function secret `RESEND_API_KEY` (or `BREVO_API_KEY`), and `MAIL_FROM` if you have your own sender. Without a key, the chat works but sends no email. Resend without your own domain only delivers to the email you signed up with.

## Working as a team

See [CONTRIBUTING.md](CONTRIBUTING.md): how to run the site locally, how to ship a feature through a pull request, and the rules that keep the live site working. Run `npm test` before every pull request. GitHub runs the same tests on every push.

## Languages

The EN / ខ្មែរ switch in the top bar changes every page, including the rider page, between English and Khmer. Each phone remembers its choice. The bot's Khmer link buttons open the website in Khmer.

All Khmer text is in `i18n.js`, one line per sentence: `"English": "Khmer"`. To fix a word, change only the Khmer side. Keep `{braces}` and tags like `<b>` as they are. A line that is missing shows the English text.

## Current limits

- The ride link opens a public event page. It does not connect to the real Grab app or apply real discounts.
- Ride costs are estimates from the rules: people expected × share Grab plans for × share who use the link × rides per guest × max discount per ride, plus the booth fee.
- The four past events and their results are sample data.
