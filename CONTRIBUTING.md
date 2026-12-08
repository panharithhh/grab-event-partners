# Working on Event Partner as a team

## Run it on your computer

```
git clone https://github.com/panharithhh/grab-event-partners.git
cd grab-event-partners
npm install        # once, for the tests
npm start          # opens the site at http://localhost:8000
```

There is no build step. The page talks to the live Supabase database, so the demo logins work locally.
Anything you approve, edit or delete while testing changes the real demo data. Ask Rith for the demo logins.

## Ship a feature

1. Start from the latest code: `git checkout main && git pull`
2. Make a branch: `git checkout -b my-feature`
3. Change the code. Run `npm test` before you commit.
4. Push the branch: `git push -u origin my-feature`
5. Open a pull request on GitHub. The tests run on it automatically.
   A green check means it is safe to merge. A red X means: fix it first.
6. Merge into `main`. Render puts the new version live in about one minute.

Never push unfinished work straight to `main`, because `main` is the live site.

## Rules that keep the site working

- **Every text on screen goes through `T()`.** Write `T('Save rules')`, not `'Save rules'`.
  Then add a Khmer line for it in `i18n.js`. The tests fail if a Khmer line is missing.
- **Change the version after you edit `styles.css` or `app.js`.** In `index.html`, raise the `?v=` number
  for that file (for example `app.js?v=4` to `app.js?v=5`). Otherwise phones keep the old file.
- **No secret keys in the code.** `config.js` holds only the public Supabase key, and anyone can read it.
  Secret keys (for example an AI model key) go in Supabase, under Edge Functions, then Secrets.
- **Database changes** need access to the Supabase project. Write the SQL in `supabase/schema.sql` too,
  so the file always matches the real database.

## Where things are

| File | What it does |
|---|---|
| `index.html` | Page shell, top bar, language switch |
| `app.js` | All screens and logic: organizer, Grab staff, rider page, scoring |
| `styles.css` | The look |
| `i18n.js` | Khmer text, one line per English string |
| `config.js` | Supabase address and public key |
| `supabase/` | Database setup (`schema.sql`) and the sign-up function |
| `tests/` | `npm test` runs all of them |

## Where it runs

- **Website:** Render, deployed from `main` automatically. https://grab-event-partners.onrender.com
- **Database, logins and the sign-up function:** Supabase
- **Code:** GitHub. To push, you must be added as a collaborator on the repo.
