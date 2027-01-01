# tlv-apartments sync service

Small server that lets the site delete leads for **all devices**. The GitHub token lives only in this
service's environment; the browser never sees it.

## Endpoints
- `POST /remove` body `{ "password": "<site password>", "ids": ["lead-004"] }`
  Verifies the password, decrypts `data.enc.js` with `SITE_PASSWORD`, drops those lead ids, re-encrypts with a
  fresh salt/iv and commits it. Responds `{ ok, removed, remaining, commit }`.
- `GET /log` — last 20 commits that touched `data.enc.js`, so the deletion history is readable.

## Environment variables
| name | value |
|---|---|
| `GH_TOKEN` | fine-grained GitHub token, **Contents: read and write** on `raz-zeevy/tlv-apartments` |
| `SITE_PASSWORD` | the site password, used to re-encrypt (`Watermark2!`) |
| `ALLOWED_ORIGIN` | `https://raz-zeevy.github.io` |

## Run
```
npm start          # node server.js, listens on $PORT (default 8080)
```
