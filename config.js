/* Configuración pública (segura para el frontend).
   - SUPABASE_URL y SUPABASE_ANON_KEY son públicas por diseño.
   - La seguridad real está en las reglas RLS de Supabase (ya creadas).
   - NUNCA poner acá la clave service_role (secreta). */
window.TITI_CONFIG = {
  SUPABASE_URL: "https://uvnucedjwlvkyrlpslvf.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_tjoNREXre9mlSGckCD1JEg_IOMtYLfn",
  // URL pública donde se publica la web de reservas (para previsualizar fotos iniciales relativas en la galería)
  BOOKING_PUBLIC_URL: "https://peluqueria-titi-formental.vercel.app/",
  BUSINESS: {
    name: "Peluquería Titi Formental Unisex",
    address: "Ciudad Nueva 1222, Asunción, Paraguay",
    whatsapp: "+595 991 534837",
    whatsappNumber: "595991534837",
    mapUrl: "https://www.google.com/maps/search/?api=1&query=Peluquer%C3%ADa+Titi+Formental+Unisex%2C+Asunci%C3%B3n%2C+Ciudad+Nueva%2C+1222"
  }
};
