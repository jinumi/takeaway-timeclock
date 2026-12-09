# Shiftline — Takeaway Timeclock

A responsive timeclock and payroll dashboard. It can run as a local sample-data demo or connect to Supabase for shared cloud records. Supabase is the database service used here, similar to Firebase, with relational tables and manager-controlled access.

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
3. In Supabase Auth, turn off public sign-ups and create a manager account. In `public.employees`, add its user UUID, login name, display name and hourly rate with `role = 'manager'`. Use an address such as `manager@staff.shiftline.test`; set the same domain in `config.js` if you choose a different one.
4. Deploy the employee creation function from this folder with the Supabase CLI after linking the project: `supabase functions deploy create-employee --project-ref YOUR_PROJECT_REF`. Supabase supplies the service-role key to the function server-side. The website never receives it.
5. Sign in with the manager account and add employees from **Team overview → Manage employees**. Enter a unique login name, a six-digit PIN, and hourly rate. Give each employee their login and PIN privately. Removing an employee deactivates their roster access while retaining payroll history. An employee must be clocked out before removal.
6. Generate a long random terminal key. Insert its bcrypt hash in `public.clock_terminals` (store the raw key securely for entry on the shop computer):

   `insert into public.employees(user_id, login_name, display_name, role, hourly_rate) select id, 'ahmed', 'Ahmed Hassan', 'employee', 12 from auth.users where email = 'ahmed@staff.shiftline.test';`

   `insert into public.clock_terminals(name, token_hash) values ('Takeaway terminal', extensions.crypt('PASTE-LONG-RANDOM-KEY-HERE', extensions.gen_salt('bf')));`

7. Enter the terminal key once on the takeaway computer. Do not put the terminal key in `config.js` or GitHub.

The terminal key is stored in that computer's browser storage. Keep the computer in kiosk mode and do not let staff use developer tools. The manager account uses its own email and password.

## Live security model

- Supabase Auth identifies each staff member and manager.
- The PIN/password is checked by Supabase Auth, not by the website.
- Clock actions run in Postgres and use server time.
- Only a paired terminal can clock in or out; no browser client can directly edit or delete shifts.
- Managers can append a correction with a required reason. Original clock records remain stored, and a manager-only audit report records each correction.
- Manager-only employee creation runs in a Supabase Edge Function; removal deactivates the employee without deleting attendance records.
- Row-level security limits staff to their own records and managers to team records.

The live database becomes available after a Supabase project is created, its URL/key and manager login are entered, the schema and Edge Function are deployed, and the shop terminal is paired.
