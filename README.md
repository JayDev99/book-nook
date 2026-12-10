# Book Nook

A pink and white reading tracker made for Sujey, built as an installable web app (PWA).

- **Reading:** a bookshelf of what you're reading, a progress ring, and an "I left off on page ___" box that saves your place.
- **Did you read today?** a daily check-in with a weekly heart streak, an adjustable reminder time, phone notifications where the browser allows, and a daily calendar reminder that works everywhere.
- **Reviews:** rate books in hearts and pin a review to the wall. Each review counts toward the yearly reading goal.
- **To Be Read:** a shelf of books waiting their turn, with "Start reading" and "Surprise me".
- **Accounts:** sign up, sign in, password reset, profile, sign out. Data syncs through Supabase and is also kept on the phone so it works offline.

## Turning on accounts

1. Create a free project at https://supabase.com.
2. In the project, open **SQL Editor**, paste `supabase-setup.sql`, and press **Run**.
3. Open **Authentication > URL Configuration** and set **Site URL** to the app's link.
4. Open **Project Settings > API Keys** and copy the **Project URL** and the **publishable** key into `config.js`.

Without those values the app still works, saving to the phone only.

## Files

`index.html`, `app.css`, `app.js` (the app), `sw.js` (offline + reminders), `manifest.webmanifest` and `icons/` (install), `vendor/supabase.js` (supabase-js 2.119.2), `config.js` (account settings).
