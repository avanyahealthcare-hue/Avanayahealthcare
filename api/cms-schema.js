// GET /api/cms-schema — the list of editable fields, images and lists, used by the admin dashboard.
const SCHEMA = require("./_cms/schema.json");
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=60");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(SCHEMA));
};
