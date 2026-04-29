# Insighta CLI

Globally installable CLI for the Insighta Labs+ platform.

## Installation

```bash
npm install -g .
```

## Usage

### Auth
```bash
insighta login        # GitHub OAuth login (opens browser)
insighta logout       # Logout and clear credentials
insighta whoami       # Show current user
```

### Profiles
```bash
insighta profiles list
insighta profiles list --gender male
insighta profiles list --country NG --age-group adult
insighta profiles list --min-age 25 --max-age 40
insighta profiles list --sort-by age --order desc
insighta profiles list --page 2 --limit 20
insighta profiles get <id>
insighta profiles search "young males from nigeria"
insighta profiles create --name "Harriet Tubman"   # admin only
insighta profiles export --format csv
insighta profiles export --format csv --gender male --country NG
```

## Credentials
Stored at `~/.insighta/credentials.json`

## Token Handling
- Access token attached to every request via `Authorization: Bearer`
- Auto-refreshes on 401 using stored refresh token
- Re-prompts login if refresh also fails

## Environment
Set `INSIGHTA_API_URL` to point to a custom backend (default: production URL).
