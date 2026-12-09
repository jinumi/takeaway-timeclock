// Supabase's publishable/anon key is designed for browser use; database access is
// restricted by the row-level security policies in supabase/schema.sql.
window.SHIFTLINE_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  loginDomain: "staff.shiftline.test",
  managerLogin: "manager@staff.shiftline.test",
  employeeFunctionName: "create-employee"
};
