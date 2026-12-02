# CairoBites

Food-ordering site for Cairo. **Frontend:** Vite + vanilla JS (menu, cart, checkout, orders, login, staff dashboard).
**Backend:** Supabase (Postgres + Auth + Row Level Security + a `place_order()` function). There are no Netlify
Functions: Netlify only hosts the built frontend, and Supabase is the backend.

## 1. Set up Supabase (once)
1. Open your Supabase project -> **SQL Editor** -> **New query**.
2. Paste the whole of `supabase/migrations/202611250001_cairobites.sql` and click **Run**.
   The script is safe to run again later (it will not duplicate the menu or fail on existing policies).
3. The app points at the project in `src/lib/supabase.js`. To use a different project, set
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (see `.env.example`) instead of editing code.
4. After the first deploy: **Authentication -> URL Configuration** -> set **Site URL** to your Netlify URL and add it
   under **Redirect URLs** (needed for email-confirmation links).
5. Optional: **Authentication -> Providers -> Email** -> turn "Confirm email" off if you want customers to be
   signed in right after registering. The app handles both settings.

## 2. Deploy to Netlify
Netlify must run the build (`vite build`), so deploy from source, not by dropping this zip on the site:

**Option A: Git (recommended)**
1. Unzip, push the folder to a GitHub/GitLab repo.
2. Netlify -> **Add new site -> Import an existing project** -> pick the repo.
3. Settings are read from `netlify.toml` (build `npm run build`, publish `dist`, Node 22). Click **Deploy**.

**Option B: Netlify CLI (no Git)**
```bash
npm install
npx netlify-cli deploy --build --prod
```

**Option C: Drag-and-drop a built folder**
```bash
npm install && npm run build
```
Then drag the generated `dist/` folder (not the zip) onto https://app.netlify.com/drop.

## 3. Make a staff account
Sign up in the app first, then run this in the Supabase SQL Editor (replace the email):
```sql
update public.profiles p
set role = 'staff'
from auth.users u
where p.id = u.id and u.email = 'staff@example.com';
```
Log out and in again; a **Staff** link appears where staff can see all orders and change their status.
Staff can also add/edit menu items in the Supabase Table Editor (`menu_items`).

## Run locally
```bash
npm install
npm run dev
```

## How it is secured
- The browser only holds the Supabase *publishable* key; all access is limited by Row Level Security.
- Customers can read the menu and **only their own** orders. Orders are created only through `place_order()`,
  which re-reads prices from the database, validates input and adds the 25 EGP delivery fee.
- Nobody can change roles from the browser; staff can change only an order's `status`.
- Names/addresses typed by customers are HTML-escaped before display (including on the staff dashboard).

## Notes
- Delivery fee: `DELIVERY_FEE` in `src/main.js` and `delivery_fee` in `place_order()` must stay equal.
- If the database can't be reached the site shows a demo menu with checkout disabled.
- Menu photos are Unsplash links: replace `image_url` values with your own photos when you have them.
