# tlv-apartments sync service

Small server that lets the site delete leads for **all devices**. The GitHub token lives only in this
service's environment; the browser never sees it.

## Endpoints
- `POST /remove` body `{ "key": "<SYNC_KEY>", "ids": ["lead-004"] }`
  Verifies the key, decrypts `data.enc.js` with `SITE_PASSWORD`, drops those lead ids, re-encrypts with a
  fresh salt/iv and commits it. Responds `{ ok, removed, remaining, commit }`.
- `GET /log` — last 20 commits that touched `data.enc.js`, so the deletion history is readable.

## Environment variables
| name | value |
|---|---|
| `GH_TOKEN` | fine-grained GitHub token, **Contents: read and write** on `raz-zeevy/tlv-apartments` |
| `SITE_PASSWORD` | the site password, used to re-encrypt (`Watermark2!`) |
| `SYNC_KEY` | a new random string you choose; the browser sends this, never the site password |
| `ALLOWED_ORIGIN` | `https://raz-zeevy.github.io` |

## Run
```
npm start          # node server.js, listens on $PORT (default 8080)
```
