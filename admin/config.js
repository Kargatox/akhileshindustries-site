// Public settings for the admin panel. These are safe to publish: the publishable (anon) key
// can only do what the database security rules allow (nothing, until an admin signs in).
// Never put the secret / service_role key here.
window.ADMIN_CONFIG = {
    supabaseUrl: 'https://viwuyznewtpvrzddowsq.supabase.co',
    supabaseKey: 'sb_publishable_yUmrpP5H-csQGFDm1wWIbQ_Ag9urHU_', // Supabase → Project Settings → API Keys → Publishable key (sb_publishable_…) or legacy anon key
};
