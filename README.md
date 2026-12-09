# Shiftline — Takeaway Timeclock

A staff timeclock and payroll dashboard for one takeaway location. The live site uses GitHub Pages for the app and Supabase for shared accounts, attendance records, and payroll data.

## Live site

Open [Shiftline](https://jinumi.github.io/takeaway-timeclock/).

Supabase project: `atagkpzuuvmkxskocsho`

The database schema and security policies are installed. The manager account is linked to the manager role, the `create-employee` Edge Function is deployed, and one shop terminal is registered. The shop computer still needs the terminal key entered once before it can show the employee roster or record clock-ins.

## First-time shop setup

1. Open the live site on the dedicated shop computer.
2. Enter the terminal key provided privately by the project owner, then select **Connect terminal**. The key is saved in that computer's browser storage.
3. Select **Manager access** and sign in with the manager email below and the password chosen when the manager Auth account was created.
4. Open **Team overview → Manage employees → Add employee**. Create a unique login name, a six-digit PIN, and the agreed hourly rate for each person. Share their login and PIN privately.
5. Use **Team overview** to review attendance. Use **Payroll report** to review monthly totals and export a CSV.
6. To remove an employee, use **Manage employees**. Removal deactivates their roster access while preserving payroll history. They must be clocked out first.

Manager email: `manager@staff.shiftline.test`

## Keep credentials private

This repository is public. Do not add the manager password, employee PINs, terminal key, or Supabase service-role key to this README, website files, commit history, or GitHub. The terminal key authorizes a computer to record attendance; keep it only with the project owner and enter it on the dedicated shop device. If a credential is exposed, rotate it in Supabase and re-pair the terminal as needed.

The browser configuration contains only the Supabase publishable key. Row-level security protects database records, and the service-role key is used only by the server-side employee-creation function.

## Local demo

Open `index.html` directly to try the offline sample-data demo. Demo changes stay in that browser's local storage and are not sent to Supabase. These sample PINs work only in demo mode:

- Ahmed Hassan: `618427`
- Sara Khan: `729064`
- Bilal Ahmed: `835712`
- Amina Yusuf: `946285`
- Omar Ali: `551308`
- Demo manager: `246810`

## Live security model

- Supabase Auth verifies employee PINs and the manager password.
- Only the paired terminal can request employee roster data or submit clock actions.
- Clock-in and clock-out timestamps come from the database server.
- Clients cannot directly edit or delete attendance records.
- Managers can append corrections with a required reason; the original record remains available in the audit history.
- Employees can be added through the manager-only Edge Function and removed by deactivating their account.
- Row-level security limits employees to their own records and managers to team records.

## Project files

- `supabase/schema.sql`: database tables, row-level security, clock RPCs, correction audit, and employee deactivation.
- `supabase/functions/create-employee/index.ts`: manager-only employee account creation.
- `config.js`: public Supabase URL and publishable key. Never put a service-role key here.
