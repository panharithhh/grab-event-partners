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

- **Organizers use Event Partner inside Telegram as a Mini App.** In a normal browser, the first page has a button that opens the bot. On a computer, organizers use Telegram Desktop, or send `/link` to the bot.
- **Grab staff can also use the website** in any browser: open https://grab-event-partners.onrender.com/#grab (or tap Sign in under Grab staff on the first page) and sign in with email and password. The browser stays signed in until Sign out. An organizer account that signs in there is sent to Telegram.
- **One-time browser link.** `/link` sends a link that opens Event Partner in a normal browser, signed in to the person's account. The link works once, within 15 minutes, and a new `/link` stops the older one. The database keeps only a hash of each link, and the `portal` function turns a link into a sign-in. The browser stays signed in until Sign out.
- **Sign out.** The top bar has a Sign out button, and the bot has `/logout` (in Khmer: `/jenh`, or type ចាកចេញ). In Telegram, the person then sees the accounts linked to their Telegram (for example an organizer account and a staff account) and taps one to open it, or signs in with email. This also ends an email or demo session in the Mini App. Telegram stays linked, so bot messages still arrive. The account picked last opens next time.
- **Organizers** open the bot, tap Open, and fill in a short form once (organization, contact name, phone). After that, Telegram signs them in every time. Telegram signs the launch data with the bot token, and the `tma` function checks that signature.
- **Grab staff** open the same bot. The first time, they sign in with email and password inside the Mini App, and their Telegram is linked to their staff account. After that, Telegram signs them in.
- **The bot speaks English and Khmer.** `/start` is English and `/khmer` is Khmer (Telegram commands can only use English letters). Every message has a button for the other language, and a `t.me/<bot>?start=km` link starts in Khmer. New people get two buttons: one for organizers, one for Grab staff (it opens the email sign-in). Chat notifications come in both languages.
- **Grab staff** accounts are added by an admin (see the end of `supabase/schema.sql`). Organizers who joined with email before also sign in with email once.
- Chat messages reach people through the bot, with a button that opens that chat. Staff who have not linked Telegram yet get an email.
- The public ride page for event guests (`<site>/?ride=<code>`) opens in any browser. Organizers print their poster there: Print poster in the Mini App opens it.
- Demo data uses `@example.com` emails: `reviewer@example.com` (Grab staff) and `riverside@example.com`, `techclub@example.com`, `english@example.com` and others (organizers).
- **Two demo accounts work every time,** with email and password, inside Telegram or in any browser: `riverside@example.com` (organizer) and `reviewer@example.com` (Grab staff). In a browser, use Sign in with a demo account on the first page. They stay signed in until Sign out, and they are never linked to anyone's Telegram. The server marks them with `app_metadata.demo` (see the end of `supabase/schema.sql`). The passwords are shared privately.

## Tech

- Static site: `index.html`, `styles.css`, `app.js`, `config.js`. No build step.
- Supabase: Postgres with row-level security, and Edge Functions: `tg-bot` (the Telegram bot), `tma` (sign-in and sign-out inside the Mini App), `portal` (the one-time browser links) and `notify` (chat messages by Telegram or email). `register` is an old endpoint that now only answers that the app opens in Telegram.
- The same site is the Mini App. When Telegram opens it, the app loads `telegram-web-app.js` from telegram.org and uses Telegram's back button, haptics and colors.
- Libraries from jsDelivr: `@supabase/supabase-js` 2.45.4 and `qrcode-generator` 1.4.4.

## Security in short

- The anon key in `config.js` is public by design. Row-level security decides what each account can read and change.
- Organizers see only their own account and requests. They can't verify themselves, approve requests, change the rules or make themselves staff. Database triggers enforce this.
- Staff status lives in a table that only an admin can change.
- The public ride page reads a few safe fields through `ride_info(code)`.

## Set it up from scratch

1. Create a Supabase project. Run `supabase/schema.sql` in the SQL editor.
2. Deploy the functions: `supabase functions deploy tg-bot --no-verify-jwt`, `supabase functions deploy tma --no-verify-jwt`, `supabase functions deploy portal --no-verify-jwt` and `supabase functions deploy notify`.
3. Put your project URL and anon key in `config.js`.
4. Deploy the folder as a static site. On Render: New Static Site, build command `echo "No build step"`, publish directory `.` (or use `render.yaml`).
5. The Telegram bot: create it with @BotFather and copy its token. Add it as the Edge Function secret `TELEGRAM_BOT_TOKEN`. Then open `<project URL>/functions/v1/tg-bot?setup=1` once in a browser. It connects the bot, sets the Open button that starts the Mini App, and shows the bot's name on the website. Run it again after you change `APP_URL` or the bot.
6. Optional: in Supabase Authentication settings, turn on leaked password protection.
7. Optional, for chat emails: add an Edge Function secret `RESEND_API_KEY` (or `BREVO_API_KEY`), and `MAIL_FROM` if you have your own sender. Without a key, the chat works but sends no email. Resend without your own domain only delivers to the email you signed up with.

## Working as a team

See [CONTRIBUTING.md](CONTRIBUTING.md): how to run the site locally, how to ship a feature through a pull request, and the rules that keep the live site working. Run `npm test` before every pull request. GitHub runs the same tests on every push.

## Languages

The EN / ខ្មែរ switch in the top bar changes every page, including the rider page, between English and Khmer. Each phone remembers its choice. The first time, the Mini App uses the language Telegram uses.

All Khmer text is in `i18n.js`, one line per sentence: `"English": "Khmer"`. To fix a word, change only the Khmer side. Keep `{braces}` and tags like `<b>` as they are. A line that is missing shows the English text.

## Current limits

- The ride link opens a public event page. It does not connect to the real Grab app or apply real discounts.
- Ride costs are estimates from the rules: people expected × share Grab plans for × share who use the link × rides per guest × max discount per ride, plus the booth fee.
- The four past events and their results are sample data.
