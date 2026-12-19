# Hosting weatherDash without a per-viewer server bill

## Private Cloudflare studio

For a personal test of the full interactive board on a phone or laptop, run
the [gated Worker](cloudflare/README.md). It serves the music and station
behind one password. The terminal and speech engine run in each browser.
Keep the public viewing page below for large audiences.

## Keep one studio and one outgoing stream

Run one copy of the [interactive studio](README.md) privately. The server binds
to loopback. Leave it there. The studio sends terminal updates eight times per
second and serves audio to each browser. Exposing that port through a tunnel
would make bandwidth grow with the audience, even though polling is shared.

For a first live rehearsal, use the existing computer, capture the browser window
and system audio with OBS, and send **one** RTMPS feed to YouTube. Enable Live on
the channel first. Use OBS account linking or enter a stream key in the encoder.
Keep that key off GitHub, out of static files and out of command lines. This path
needs no YouTube Data API key or viewer authentication in weatherDash.
The repository records local takes. It does not provision an encoder or a VM.

For unattended hosting, benchmark the same scene on an available Oracle Always
Free instance before retiring the local encoder. [Oracle's resource list](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
lists 10 TB outbound per month and a total Ampere A1 allowance equivalent to
2 OCPUs and 12 GB RAM. Capacity varies. Hardware video acceleration is not assumed.
Using [YouTube's H.264 guidance](https://support.google.com/youtube/answer/2853702)
and 128 kbps audio, one 30-day continuous upload uses approximately

| Video | Total before protocol overhead |
| --- | ---: |
| 720p30 at 4 Mbps | 1.34 TB |
| 1080p30 at 10 Mbps | 3.28 TB |

This is bitrate × seconds ÷ 8, independent of audience size. Allow margin for
other tenancy traffic. Verify current allowances in the account. For a strict
zero usage bill, stay on an [unupgraded Free Tier tenancy](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm)
and use only Always Free resources. On a paid account [budgets are soft limits](https://docs.oracle.com/en-us/iaas/Content/Billing/Concepts/budgetsoverview.htm).
Use the local encoder if the tenancy is paid and a hard zero is required.

## Publish only the viewing page

1. Copy the public video ID from a YouTube watch URL into `stream` in
   [site/station.js](site/station.js). Optionally set `replay` to a second
   public recording ID. Both take 11-character video IDs. Enable embedding.
2. Use [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
   with only the `station/site` folder on the Free plan. No build step, API
   token, domain purchase, Worker, Function, R2 bucket or Stream subscription
   is needed. For Git integration, set the output directory to `station/site`
   and choose the desired production branch.
3. Test Stream, Replay and Studio still. If YouTube is unavailable, visitors
   can select the still and follow the official weather link. The page never
   claims the broadcast is live based on a configured ID. It starts on the
   replay when only that ID is set, or on a labeled historical screen if
   neither is configured. Update the static file and redeploy when IDs change.

The viewing page has no connection to the studio. It gives up per-listener
controls and independent mobile panels in exchange for predictable load.
[Static asset requests are free and unlimited](https://developers.cloudflare.com/pages/functions/pricing/)
under current Pages pricing. Free accounts have [500 builds per month](https://developers.cloudflare.com/pages/platform/limits/).
A Pages outage still leaves the direct YouTube watch link. Keep it handy.

## Request budget for one running studio

These are nominal outbound HTTP requests, not guarantees of provider access.
Each extra server or separate Mac app polls independently. Restarts add startup
requests. Additional viewers of the static page add zero requests to these feeds.

| Provider | Polling | Requests per day |
| --- | --- | ---: |
| [Open-Meteo](https://open-meteo.com/en/pricing) | 23 cities + 1 local forecast + 5 voice weather and marine requests every 10 minutes | 4,176 |
| ADSB.lol / airplanes.live | One source per minute, backs off and switches on failure | Up to 1,440 |
| NWS alerts | Every 2 minutes | 720 |
| [CoinGecko](https://docs.coingecko.com/reference/common-errors-rate-limit) | Every 5 minutes | 288 |
| [USGS](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) | Every 10 minutes | 144 |
| [RSS2JSON](https://rss2json.com/pricing) | Every 15 minutes | 96 |

Open-Meteo's [free terms](https://open-meteo.com/en/terms) require noncommercial
use and attribution. Stay below 600 calls/minute, 5,000/hour, 10,000/day and
300,000/month. Long forecasts and requests with many variables can count as
multiple calls. Review licensing before enabling ads, sponsorships or paid access.

CoinGecko keyless limits are shared by IP. RSS2JSON lists 30,000 requests per
day, 20 feeds and a 24-hour refresh on its free plan. Anonymous access can vary.
Polling every 15 minutes cannot guarantee fresh headlines. No fixed anonymous
quota is assumed for radar, NWS or USGS. A network rejection does not prove a
missing credential. The NWS panel shows unknown status after a failed check.
The secondary aircraft provider may require an API key. The app uses ADSB.lol
first and does not currently send any paid provider credentials.
