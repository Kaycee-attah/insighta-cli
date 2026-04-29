#!/usr/bin/env node

const { program } = require("commander");
const chalk = require("chalk");
const ora = require("ora");
const Table = require("cli-table3");
const http = require("http");
const crypto = require("crypto");
const open = require("open");
const axios = require("axios");
const credentials = require("../lib/credentials");
const { client, BACKEND_URL } = require("../lib/api");

// ── PKCE helpers ──────────────────────────────────────────────────────────────
function base64URLEncode(buf) {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
function generateCodeVerifier() { return base64URLEncode(crypto.randomBytes(32)); }
function generateCodeChallenge(verifier) {
  return base64URLEncode(crypto.createHash("sha256").update(verifier).digest());
}

// ── Table helpers ─────────────────────────────────────────────────────────────
function printTable(data, columns) {
  if (!data || data.length === 0) { console.log(chalk.yellow("No results found.")); return; }
  const table = new Table({ head: columns.map(c => chalk.cyan(c)), style: { head: [] } });
  data.forEach(row => table.push(columns.map(c => String(row[c] ?? ""))));
  console.log(table.toString());
}

function printPagination(res) {
  console.log(chalk.gray(`\nPage ${res.page}/${res.total_pages} — ${res.total} total results`));
}

// ── AUTH commands ─────────────────────────────────────────────────────────────
program
  .command("login")
  .description("Login with GitHub OAuth")
  .action(async () => {
    const state = crypto.randomBytes(16).toString("hex");
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);

    let resolve;
    const authPromise = new Promise(r => { resolve = r; });

    // Start local callback server
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname !== "/callback") { res.end("Not found"); return; }

      const code = url.searchParams.get("code");
      const returnedState = url.searchParams.get("state");

      if (returnedState !== state) {
        res.end("<h1>State mismatch — possible CSRF attack</h1>");
        resolve(null);
        return;
      }

      try {
        const tokenRes = await axios.get(
          `${BACKEND_URL}/auth/github/callback?code=${code}&state=${state}&code_verifier=${codeVerifier}&cli=true`
        );
        const { access_token, refresh_token, user } = tokenRes.data;
        credentials.save({ access_token, refresh_token, user });
        res.end("<h1>Login successful! You can close this tab.</h1>");
        resolve(user);
      } catch (err) {
        res.end("<h1>Login failed. Please try again.</h1>");
        resolve(null);
      }
    });

    // Find available port
    const port = await new Promise(r => {
      server.listen(0, "127.0.0.1", () => r(server.address().port));
    });

    const params = new URLSearchParams({
      client_id: "Ov23liWnnXP5nmyxZv0N",
      redirect_uri: `http://127.0.0.1:${port}/callback`,
      scope: "read:user user:email",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    const authUrl = `https://github.com/login/oauth/authorize?${params}`;
    console.log(chalk.blue("Opening GitHub OAuth in your browser..."));
    console.log(chalk.gray("If it doesn't open, visit: " + authUrl));
    await open(authUrl);

    const spinner = ora("Waiting for authentication...").start();
    const user = await authPromise;
    server.close();

    if (user) {
      spinner.succeed(chalk.green(`Logged in as @${user.username} (${user.role})`));
    } else {
      spinner.fail(chalk.red("Login failed."));
    }
  });

program
  .command("logout")
  .description("Logout and clear credentials")
  .action(async () => {
    const creds = credentials.load();
    if (!creds) { console.log(chalk.yellow("Not logged in.")); return; }
    try {
      await client.post("/auth/logout", { refresh_token: creds.refresh_token });
    } catch {}
    credentials.clear();
    console.log(chalk.green("Logged out successfully."));
  });

program
  .command("whoami")
  .description("Show current user info")
  .action(async () => {
    const creds = credentials.load();
    if (!creds) { console.log(chalk.red("Not logged in. Run: insighta login")); return; }
    const spinner = ora("Fetching user info...").start();
    try {
      const res = await client.get("/auth/me");
      spinner.stop();
      const u = res.data.data;
      console.log(chalk.bold("\nCurrent User"));
      console.log(`Username  : ${chalk.cyan("@" + u.username)}`);
      console.log(`Email     : ${u.email || "—"}`);
      console.log(`Role      : ${chalk.yellow(u.role)}`);
      console.log(`Last login: ${new Date(u.last_login_at).toLocaleString()}`);
    } catch (err) {
      spinner.fail(chalk.red(err.response?.data?.message || "Failed to fetch user info"));
    }
  });

// ── PROFILES commands ─────────────────────────────────────────────────────────
const profiles = program.command("profiles").description("Manage profiles");

profiles
  .command("list")
  .description("List profiles with optional filters")
  .option("--gender <gender>")
  .option("--country <country_id>")
  .option("--age-group <age_group>")
  .option("--min-age <n>")
  .option("--max-age <n>")
  .option("--sort-by <field>", "age | created_at | gender_probability")
  .option("--order <order>", "asc | desc")
  .option("--page <n>", "Page number", "1")
  .option("--limit <n>", "Results per page", "10")
  .action(async (opts) => {
    const spinner = ora("Fetching profiles...").start();
    try {
      const params = {};
      if (opts.gender) params.gender = opts.gender;
      if (opts.country) params.country_id = opts.country;
      if (opts.ageGroup) params.age_group = opts.ageGroup;
      if (opts.minAge) params.min_age = opts.minAge;
      if (opts.maxAge) params.max_age = opts.maxAge;
      if (opts.sortBy) params.sort_by = opts.sortBy;
      if (opts.order) params.order = opts.order;
      params.page = opts.page;
      params.limit = opts.limit;

      const res = await client.get("/api/profiles", { params });
      spinner.stop();
      printTable(res.data.data, ["id", "name", "gender", "age", "age_group", "country_id", "country_name"]);
      printPagination(res.data);
    } catch (err) {
      spinner.fail(chalk.red(err.response?.data?.message || "Failed to fetch profiles"));
    }
  });

profiles
  .command("get <id>")
  .description("Get a profile by ID")
  .action(async (id) => {
    const spinner = ora("Fetching profile...").start();
    try {
      const res = await client.get(`/api/profiles/${id}`);
      spinner.stop();
      const p = res.data.data;
      console.log(chalk.bold("\nProfile Details"));
      Object.entries(p).forEach(([k, v]) => console.log(`${k.padEnd(22)}: ${v}`));
    } catch (err) {
      spinner.fail(chalk.red(err.response?.data?.message || "Profile not found"));
    }
  });

profiles
  .command("search <query>")
  .description("Search profiles with natural language")
  .option("--page <n>", "Page number", "1")
  .option("--limit <n>", "Results per page", "10")
  .action(async (query, opts) => {
    const spinner = ora("Searching...").start();
    try {
      const res = await client.get("/api/profiles/search", {
        params: { q: query, page: opts.page, limit: opts.limit },
      });
      spinner.stop();
      printTable(res.data.data, ["id", "name", "gender", "age", "age_group", "country_id", "country_name"]);
      printPagination(res.data);
    } catch (err) {
      spinner.fail(chalk.red(err.response?.data?.message || "Search failed"));
    }
  });

profiles
  .command("create")
  .description("Create a new profile (admin only)")
  .requiredOption("--name <name>", "Name to classify")
  .action(async (opts) => {
    const spinner = ora(`Creating profile for "${opts.name}"...`).start();
    try {
      const res = await client.post("/api/profiles", { name: opts.name });
      spinner.succeed(chalk.green("Profile created!"));
      const p = res.data.data;
      Object.entries(p).forEach(([k, v]) => console.log(`${k.padEnd(22)}: ${v}`));
    } catch (err) {
      spinner.fail(chalk.red(err.response?.data?.message || "Failed to create profile"));
    }
  });

profiles
  .command("export")
  .description("Export profiles as CSV")
  .option("--format <format>", "Export format (csv)", "csv")
  .option("--gender <gender>")
  .option("--country <country_id>")
  .option("--age-group <age_group>")
  .action(async (opts) => {
    const spinner = ora("Exporting profiles...").start();
    try {
      const params = { format: opts.format };
      if (opts.gender) params.gender = opts.gender;
      if (opts.country) params.country_id = opts.country;
      if (opts.ageGroup) params.age_group = opts.ageGroup;

      const res = await client.get("/api/profiles/export", { params, responseType: "text" });
      const fs = require("fs");
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filename = `profiles_${timestamp}.csv`;
      fs.writeFileSync(filename, res.data);
      spinner.succeed(chalk.green(`Exported to ${filename}`));
    } catch (err) {
      spinner.fail(chalk.red(err.response?.data?.message || "Export failed"));
    }
  });

program.parse(process.argv);
