// Plugin catalog for Customize → Plugins. Each plugin is an MCP server Kestrel can connect to.
//
// kind 'http'  — a remote (or local) MCP server over Streamable HTTP.
// kind 'stdio' — a local MCP server Kestrel starts itself (usually with npx; needs Node.js installed).
// kind 'native' — built into Kestrel Code: talks to the service's own API (Vercel only lets approved apps use its MCP server).
// auth 'oauth' — sign in through the browser (OAuth with dynamic client registration).
// auth 'token' — paste an access token; it is sent as Authorization: Bearer.
// auth 'url'   — paste your personal server URL (it carries its own secret).
// auth 'none'  — nothing to set up.
const CATALOG = [
  {
    id: 'canva', name: 'Canva', category: 'Design', icon: 'canva', kind: 'http', url: 'https://mcp.canva.com/mcp', auth: 'oauth',
    desc: 'Create designs, presentations and social posts, and find or export anything in your Canva account.',
    docs: 'https://www.canva.dev/docs/connect/canva-mcp-server-setup/',
    suggestion: { t: 'Design a social post', d: 'Make it in Canva from a short brief', prompt: 'Use Canva to design an Instagram post announcing ' },
  },
  {
    id: 'gmail', name: 'Gmail', category: 'Communication', icon: 'gmail', kind: 'stdio', command: 'npx', args: ['-y', '@gongrzhe/server-gmail-autoauth-mcp'], auth: 'none', community: true,
    desc: 'Search, read, label, draft and send email from your Gmail account.',
    setup: 'Runs on this PC and needs Node.js. One-time setup: create a Google Cloud OAuth client (Desktop app), save it as gcp-oauth.keys.json in a .gmail-mcp folder in your user folder, then run “npx @gongrzhe/server-gmail-autoauth-mcp auth” in a terminal and sign in.',
    docs: 'https://github.com/GongRzhe/Gmail-MCP-Server',
    suggestion: { t: 'Summarize my inbox', d: 'What came in today and what needs a reply', prompt: 'Look at my Gmail inbox from today and summarize what needs a reply.' },
  },
  {
    id: 'github', name: 'GitHub', category: 'Developer', icon: 'github', kind: 'http', url: 'https://api.githubcopilot.com/mcp/', auth: 'token',
    tokenLabel: 'Personal access token', tokenUrl: 'https://github.com/settings/personal-access-tokens/new', tokenHint: 'github_pat_…',
    desc: 'Issues, pull requests, code search, Actions runs and repositories.',
    docs: 'https://github.com/github/github-mcp-server',
    suggestion: { t: 'Triage my issues', d: 'Sort open GitHub issues by priority', prompt: 'Go through the open GitHub issues for this repository and group them by priority with a one-line summary each.' },
  },
  {
    id: 'notion', name: 'Notion', category: 'Productivity', icon: 'notion', kind: 'http', url: 'https://mcp.notion.com/mcp', auth: 'oauth',
    desc: 'Search, read and write pages and databases in your Notion workspace.',
    docs: 'https://developers.notion.com/docs/mcp',
    suggestion: { t: 'Write the spec in Notion', d: 'Turn this project into a Notion doc', prompt: 'Write a short technical overview of this project and save it as a new Notion page.' },
  },
  {
    id: 'linear', name: 'Linear', category: 'Productivity', icon: 'linear', kind: 'http', url: 'https://mcp.linear.app/mcp', auth: 'oauth',
    desc: 'Find, create and update issues, projects and comments.',
    docs: 'https://linear.app/docs/mcp',
    suggestion: { t: 'Work on my next issue', d: 'Pick up the top Linear issue assigned to you', prompt: 'Find the highest-priority Linear issue assigned to me and start working on it.' },
  },
  {
    id: 'figma', name: 'Figma', category: 'Design', icon: 'figma', kind: 'http', url: 'http://127.0.0.1:3845/mcp', auth: 'none',
    desc: 'Turn the frame you have selected in Figma into code, with its variables and components.',
    setup: 'Uses the Figma desktop app: open it, then Preferences → Enable Dev Mode MCP Server.',
    docs: 'https://help.figma.com/hc/en-us/articles/32132100833559',
    suggestion: { t: 'Build my Figma design', d: 'Code the frame selected in Figma', prompt: 'Build the frame I have selected in Figma as a component in this project.' },
  },
  {
    id: 'vercel', name: 'Vercel', category: 'Deploy', icon: 'vercel', kind: 'native', native: 'vercel', auth: 'token',
    tokenLabel: 'Access token', tokenUrl: 'https://vercel.com/account/settings/tokens', tokenHint: 'Vercel access token',
    desc: 'Deploy the open project to a live link, check deployments and build logs, and list projects and domains.',
    docs: 'https://vercel.com/docs/rest-api',
    suggestion: { t: 'Deploy my prototype', d: 'Put a project on a shareable live link', prompt: 'Deploy this project to Vercel and give me the live link.' },
  },
  {
    id: 'supabase', name: 'Supabase', category: 'Database', icon: 'supabase', kind: 'http', url: 'https://mcp.supabase.com/mcp', auth: 'oauth',
    desc: 'Design tables, run SQL, manage migrations and read logs.',
    docs: 'https://supabase.com/docs/guides/getting-started/mcp',
    suggestion: { t: 'Review my database', d: 'Check schema, indexes, and risky access rules', prompt: 'Review my Supabase database: the schema, missing indexes and any risky row-level security rules.' },
  },
  {
    id: 'stripe', name: 'Stripe', category: 'Payments', icon: 'stripe', kind: 'http', url: 'https://mcp.stripe.com', auth: 'oauth',
    desc: 'Customers, payments, products, subscriptions and the Stripe docs.',
    docs: 'https://docs.stripe.com/mcp',
  },
  {
    id: 'sentry', name: 'Sentry', category: 'Developer', icon: 'sentry', kind: 'http', url: 'https://mcp.sentry.dev/mcp', auth: 'oauth',
    desc: 'Look up errors and stack traces, and find the issues hurting users most.',
    docs: 'https://docs.sentry.io/product/sentry-mcp/',
    suggestion: { t: 'Fix my top error', d: 'Find the worst Sentry issue and fix it', prompt: 'Find the Sentry issue affecting the most users in this project and fix it.' },
  },
  {
    id: 'context7', name: 'Context7', category: 'Developer', icon: 'context7', kind: 'http', url: 'https://mcp.context7.com/mcp', auth: 'none',
    desc: 'Up-to-date documentation and examples for thousands of libraries, so Kestrel doesn’t guess at APIs.',
    docs: 'https://github.com/upstash/context7',
  },
  {
    id: 'huggingface', name: 'Hugging Face', category: 'AI', icon: 'huggingface', kind: 'http', url: 'https://huggingface.co/mcp', auth: 'token',
    tokenLabel: 'Access token', tokenUrl: 'https://huggingface.co/settings/tokens', tokenHint: 'hf_…',
    desc: 'Search models, datasets, Spaces and papers.',
    docs: 'https://huggingface.co/settings/mcp',
  },
  {
    id: 'playwright', name: 'Playwright', category: 'Developer', icon: 'playwright', kind: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'], auth: 'none',
    desc: 'Let Kestrel open your app in a real browser, click through it and check that it works.',
    setup: 'Runs on this PC and needs Node.js.',
    docs: 'https://github.com/microsoft/playwright-mcp',
    suggestion: { t: 'Test my app in a browser', d: 'Click through it and report what breaks', prompt: 'Start the app, open it in the browser and test the main flows. Tell me what is broken.' },
  },
  {
    id: 'zapier', name: 'Zapier', category: 'Automation', icon: 'zapier', kind: 'http', url: '', auth: 'url',
    urlLabel: 'Your Zapier MCP server URL', urlHint: 'https://mcp.zapier.com/api/mcp/s/…', tokenUrl: 'https://mcp.zapier.com',
    desc: 'Reach 8,000+ apps — Google Calendar, Sheets, Slack, Outlook and more — through the actions you pick in Zapier.',
    docs: 'https://zapier.com/mcp',
  },
];

module.exports = { CATALOG };
