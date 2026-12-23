// Supabase Edge Function: checks a Payhip license key and switches the signed-in user to Pro.
// Secrets needed: PAYHIP_PRODUCT_SECRET. (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided automatically.)
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const GRACE_DAYS = 35;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
  const { data: u, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !u.user) return json({ error: 'Please sign in again.' }, 401);
  const uid = u.user.id;

  const body = await req.json().catch(() => ({}));
  const { data: profile } = await admin.from('profiles').select('license_key').eq('user_id', uid).maybeSingle();
  const key = String(body.license_key ?? profile?.license_key ?? '').trim();
  if (!key) return json({ error: 'Enter your Pro license key.' }, 400);

  const res = await fetch(`https://payhip.com/api/v2/license/verify?license_key=${encodeURIComponent(key)}`, {
    headers: { 'product-secret-key': Deno.env.get('PAYHIP_PRODUCT_SECRET')! },
  });
  const text = await res.text();
  const info = text ? JSON.parse(text)?.data : null;

  if (!info?.enabled) {
    if (profile?.license_key === key) await admin.from('profiles').update({ pro_until: null }).eq('user_id', uid);
    return json({ error: 'That license key is not valid or is no longer active.' }, 400);
  }

  const { data: other } = await admin.from('profiles').select('user_id').eq('license_key', key).neq('user_id', uid).maybeSingle();
  if (other) return json({ error: 'That license key is already used by another account.' }, 400);

  const proUntil = new Date(Date.now() + GRACE_DAYS * 86_400_000).toISOString();
  const { error } = await admin.from('profiles').upsert({ user_id: uid, license_key: key, pro_until: proUntil });
  if (error) return json({ error: error.message }, 500);
  return json({ pro: true, pro_until: proUntil });
});
