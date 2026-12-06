// Creates (or resets the password of) the single owner account. Sign-ups are disabled,
// so this is the only way an account comes to exist.
//   OWNER_PASSWORD='…' npm run owner:create            (local, reads .env.local)
//   node --env-file=.env.production scripts/create-owner.mjs   (cloud project)
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.OWNER_EMAIL?.toLowerCase();
const password = process.env.OWNER_PASSWORD;
if (!url || !key || !email) throw new Error("Need NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OWNER_EMAIL");
if (!password || password.length < 10) throw new Error("Set OWNER_PASSWORD (min 10 chars)");

const admin = createClient(url, key, { auth: { persistSession: false } });
const { data: list, error: listErr } = await admin.auth.admin.listUsers({ perPage: 1000 });
if (listErr) throw listErr;
const existing = list.users.find((u) => u.email?.toLowerCase() === email);

if (existing) {
  const { error } = await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
  if (error) throw error;
  console.log(`Updated password for ${email}`);
} else {
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  console.log(`Created owner ${email}`);
}
