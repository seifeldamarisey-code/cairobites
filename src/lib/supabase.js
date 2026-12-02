import { createClient } from '@supabase/supabase-js';

// The publishable (anon) key is designed to be public; security comes from the
// Row Level Security policies in supabase/migrations. Override these in Netlify
// (Site configuration -> Environment variables) to point at another project.
const url = import.meta.env.VITE_SUPABASE_URL || 'https://dbpmpnlipvazsvmdteav.supabase.co';
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_Tqbpk_s70D250Yy10S5SJQ_NZnsxSKN';

export const supabase = createClient(url, key);
