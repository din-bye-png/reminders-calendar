/* Runtime config. Safe to be public: the publishable key only works through
   token-gated RPCs and RLS. The viewer token is never stored here; it arrives
   in the URL fragment (#k=...) and is kept in localStorage on the device.
   mode 'stub'     → no network, uses js/data.js + localStorage (local prototype)
   mode 'supabase' → secret-link access via viewer RPCs */
window.APP_CONFIG = {
  mode: 'supabase',
  supabaseUrl: 'https://tjrhyhybotnjbljrukrk.supabase.co',
  supabaseKey: 'sb_publishable_zXhkoSiIhcw1plK7lDvc9Q_Z-QZ3xZl'   // publishable only (NEVER the secret / service_role key)
};
