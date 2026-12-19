# Private Clermont studio

Use Node 24 and a Cloudflare account with **Workers Free**. From the repository root run

```sh
bash station/cloudflare/deploy.sh
```

For the prebuilt archive, unpack it and run `bash deploy.sh` inside its folder.
The script prompts for the station password without displaying it. Wrangler will
open Cloudflare authorization on first use. Select the intended account and
register its free workers.dev subdomain if prompted. The script publishes
`weatherdash-studio` and prints its HTTPS address. It replaces an existing
Worker of that name. Each deployment rotates the session key and signs out
previous browsers. The script never upgrades the account.

Open the address in a private tab. Check that `/player.js` and `/music/0` require
sign-in. Enter the password at the root, press **P** for radio, then **B** for
weather. See the [station controls](../README.md) for the schedule and mobile
layout. Speech loads a 21 MB Flite module on the first bulletin. The device
needs to keep the tab active for scheduled reports. The station clock and
forecast follow Eastern time wherever the listener is.

## Privacy and costs

The Worker checks a signed, twelve-hour, secure HttpOnly cookie before every
asset and feed request. It rejects requests when either secret is missing.
Cloudflare limits login attempts to five per minute per IP per location,
approximately. A shared short password is only useful for casual privacy.
The source repository and any files already published elsewhere retain their
existing visibility. Never upload `dist` alone to a public host.

Every tab polls a fixed list of public feeds. The Worker caches responses
per location, but tab requests still count against the account's
[Workers Free allowance](https://developers.cloudflare.com/workers/platform/limits/)
of 100,000 requests per day. With `run_worker_first` enabled, the Free plan
rejects requests after the quota is exhausted. A paid account may incur
usage charges. Keep this for a few listeners. Use the [broadcast page](../HOSTING.md)
for a public audience. Weather, news, alerts and other providers may limit or
block requests from Cloudflare independently.

## Local checks from this folder

```sh
(cd ../.. && npm ci)
npm ci
npm run build
npm test
npm run deploy -- --dry-run
```

The dry run prompts for a test password. For interactive local development,
set PREVIEW_PASSWORD and SESSION_KEY (at least 32 random characters) in an
ignored `.dev.vars` file, then use `npm run dev`. Keep secrets outside the
build output and version control. The build derives the feed list offline
from the same dashboard modules and packages all 15 tracks. The Worker
accepts only numeric feed IDs. No visitor-supplied URL is fetched.
