// GET /api/config — public Supabase settings for the admin dashboard.
// The publishable key is safe to expose: Row Level Security only lets approved admins read data.
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).json({
    url: process.env.SUPABASE_URL || "https://ycayddbpmbmfmtrxzdyw.supabase.co",
    anonKey: process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "",
  });
};
