/* Runtime config. Safe to be public: the publishable key only works through RLS.
   mode 'stub'     → no network, uses js/data.js + localStorage (this prototype)
   mode 'supabase' → magic-link/OTP login + PostgREST (fill the two values after the project exists) */
window.APP_CONFIG = {
  mode: 'supabase',
  supabaseUrl: 'https://tjrhyhybotnjbljrukrk.supabase.co',
  supabaseKey: 'sb_publishable_zXhkoSiIhcw1plK7lDvc9Q_Z-QZ3xZl',   // publishable only (NEVER the secret / service_role key)
  loginEmail: 'n.zherdin@gmail.com'   // the only address the backend accepts (DB trigger rejects any other)
};
