const axios = require("axios");
const credentials = require("./credentials");

const BACKEND_URL = process.env.INSIGHTA_API_URL || "https://YOUR_BACKEND.up.railway.app";

const client = axios.create({ baseURL: BACKEND_URL });

// Attach access token to every request
client.interceptors.request.use((config) => {
  const creds = credentials.load();
  if (creds?.access_token) {
    config.headers["Authorization"] = `Bearer ${creds.access_token}`;
  }
  config.headers["X-API-Version"] = "1";
  return config;
});

// Auto-refresh on 401
client.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    if (err.response?.status === 401 && !original._retry) {
      original._retry = true;
      const creds = credentials.load();
      if (!creds?.refresh_token) throw err;

      try {
        const refresh = await axios.post(`${BACKEND_URL}/auth/refresh`, {
          refresh_token: creds.refresh_token,
        });
        const { access_token, refresh_token } = refresh.data;
        credentials.save({ ...creds, access_token, refresh_token });
        original.headers["Authorization"] = `Bearer ${access_token}`;
        return client(original);
      } catch {
        credentials.clear();
        console.error("\nSession expired. Please run: insighta login");
        process.exit(1);
      }
    }
    throw err;
  }
);

module.exports = { client, BACKEND_URL };
