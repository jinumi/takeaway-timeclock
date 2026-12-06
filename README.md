# Shiftline — Takeaway Timeclock

A responsive timeclock and payroll dashboard. It can run as a local sample-data demo or connect to Supabase for live records.

## Demo mode

Open `index.html` in a browser. Demo changes stay in that browser's local storage.

- Ahmed Hassan: `618427`
- Sara Khan: `729064`
- Bilal Ahmed: `835712`
- Amina Yusuf: `946285`
- Omar Ali: `551308`
- Demo manager: `246810`

## Live mode setup

1. Create a Supabase project and copy its project URL and publishable (anon) key into `config.js`. Never put a service-role key in this website.
2. Run `supabase/schema.sql` in the project's SQL Editor. It creates the employee roster, terminal registry, immutable clock records, manager corrections, row-level security, and server-side clock functions.
3. In Supabase Auth, turn off public sign-ups and create one user per employee plus a manager. Use addresses such as `ahmed@staff.shiftline.test` and six-digit passwords/PINs. Mark these accounts as confirmed. The address prefix must match each employee's `login_name`.
4. Add each Auth user's UUID to `public.employees` with their name, login name, role, and hourly rate. Set only the manager account's role to `manager`. Example:

   `insert into public.employees(user_id, login_name, display_name, role, hourly_rate) select id, 'ahmed', 'Ahmed Hassan', 'employee', 12 from auth.users where email = 'ahmed@staff.shiftline.test';`

5. Generate a long random terminal key. Insert its bcrypt hash in `public.clock_terminals` (store the raw key securely for entry on the shop computer):

   `insert into public.clock_terminals(name, token_hash) values ('Takeaway terminal', extensions.crypt('PASTE-LONG-RANDOM-KEY-HERE', extensions.gen_salt('bf')));`

6. Create a GitHub repository and upload the contents of this project folder to the repository root (so `index.html` is at the root). In the repository, open **Settings → Pages**, select deployment from the `main` branch and `/ (root)`, then save. Enter the resulting HTTPS site URL in Supabase Auth's allowed URL settings.
7. Enter the terminal key once on the takeaway computer. Do not put the terminal key in `config.js` or GitHub.

The terminal key is stored in that computer's browser storage. Keep the computer in kiosk mode and do not let staff use developer tools. The manager account uses its own email and password.

## Live security model

- Supabase Auth identifies each staff member and manager.
- The PIN/password is checked by Supabase Auth, not by the website.
- Clock actions run in Postgres and use server time.
- Only a paired terminal can clock in or out; no browser client can directly edit or delete shifts.
- Managers can append a correction with a required reason. Original clock records remain stored, and a manager-only audit report records each correction.
- Row-level security limits staff to their own records and managers to team records.

The live database cannot be connected until the project URL/key, staff accounts, manager account, and terminal key are set up.