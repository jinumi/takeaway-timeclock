import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!url || !anonKey || !serviceKey || !authorization?.startsWith('Bearer ')) {
    return respond({ error: 'Server configuration or manager sign-in is missing.' }, 401);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const caller = createClient(url, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: userError } = await caller.auth.getUser();
  if (userError || !user) return respond({ error: 'Manager sign-in is required.' }, 401);
  const { data: manager, error: managerError } = await admin.from('employees')
    .select('role,active').eq('user_id', user.id).maybeSingle();
  if (managerError || !manager || manager.role !== 'manager' || !manager.active) {
    return respond({ error: 'Manager access is required.' }, 403);
  }
  let input: { name?: string; login_name?: string; pin?: string; hourly_rate?: number };
  try { input = await request.json(); } catch { return respond({ error: 'Invalid request.' }, 400); }
  const name = String(input.name || '').trim();
  const login = String(input.login_name || '').trim().toLowerCase();
  const pin = String(input.pin || '');
  const rate = Number(input.hourly_rate);
  if (name.length < 2 || name.length > 80 || !/^[a-z0-9._-]{2,30}$/.test(login) ||
      !/^\d{6}$/.test(pin) || !Number.isFinite(rate) || rate < 0 || rate > 1000) {
    return respond({ error: 'Check the name, login name, six-digit PIN, and hourly rate.' }, 400);
  }
  const { data: existing } = await admin.from('employees').select('user_id')
    .eq('login_name', login).maybeSingle();
  if (existing) return respond({ error: 'That login name is already in use.' }, 409);
  const domain = Deno.env.get('SHIFTLINE_LOGIN_DOMAIN') || 'staff.shiftline.test';
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: login + '@' + domain,
    password: pin,
    email_confirm: true,
  });
  if (createError || !created.user) return respond({ error: createError?.message || 'Could not create sign-in.' }, 400);
  const { error: insertError } = await admin.from('employees').insert({
    user_id: created.user.id,
    login_name: login,
    display_name: name,
    role: 'employee',
    hourly_rate: rate,
    active: true,
  });
  if (insertError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return respond({ error: insertError.message }, 400);
  }
  return respond({ ok: true });
});
