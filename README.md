# Whence: Country of Origin Filter for Amazon

Chrome extension (Manifest V3) that filters Amazon search results and category pages by country of origin.
Independent project; not affiliated with Amazon.

- **Only show** or **Hide** a list of countries, with a separate toggle for products whose origin is unknown.
- Works on search results, category pages and Best Sellers / New Releases lists (carousels are left alone).
- The filter applies to the search (or category, or list) it was switched on for, across all its pages; a new
  search or a different category starts with the filter off (your country list is kept).
- Small origin badge on each result (the flag, or the ISO code where the browser can't draw flag emoji, e.g. on
  Windows); can be turned off.
- Works on all major Amazon marketplaces (.se, .de, .com, .co.uk, .fr, .it, .es, .nl, .pl, .co.jp, …) and their languages.

## Install (unpacked)

1. `chrome://extensions` → enable **Developer mode**.
2. **Load unpacked** → select this folder.
3. Click the extension icon, pick countries (search the list, Enter adds the first match) and a filter mode.

## How it works

Amazon does not put the country of origin in listings, so each listed product's page (`/dp/ASIN`) is fetched
on the current marketplace and scanned for the "Country of origin" row (English, Swedish, German, French, Italian,
Spanish, Dutch, Polish, Turkish, Portuguese, Japanese, Arabic labels).

Resource use is kept low:

- Nothing is fetched unless a filter is active. With the mode on *Off*, the content script only reads settings.
- Responses are streamed and the download is cancelled as soon as the origin has been found.
- Results are cached locally (known: 180 days, "not listed": 14 days and only for the marketplace that said so),
  so revisiting a page or paging through overlapping results costs no requests. Each page of results is filtered
  as you page through. Expired entries are pruned when the browser starts.
- Background tabs don't start new lookups.

Amazon rate limits are handled like this:

- A background "gate" spaces out request *starts* across **all** tabs, with a random 0.7 to 1.8 s gap
  (`GAP_MIN`/`GAP_MAX` in `background.js`). At most 2 requests per tab are in flight.
- On HTTP 503/429 or a captcha page, all lookups pause for about 60 s, doubling on each repeat (up to 15 min).
  The toolbar icon shows `!` while paused.
- A failed lookup (network error, timeout, throttling) is retried up to 3 times. If it still fails, the product
  gets a `!` badge and is left visible: the extension never hides a product it couldn't check.
- Only plain `/dp/ASIN` URLs are fetched, never the result links, because sponsored results link through
  ad-click redirects.

Country names are matched to ISO codes with the browser's built-in `Intl.DisplayNames` data, plus a few aliases
(USA, UK, PRC, …), so no country list is bundled. Values naming several countries ("Designed in Sweden, made in
China", "Made in USA or imported") count as unknown; hover the `?` badge to see the original text.

## Privacy

- No data is sent anywhere except to the Amazon site you are browsing. No analytics, no third-party servers.
- Lookups are ordinary requests to that Amazon site from your browser, so they carry your Amazon cookies (login
  session, language). Amazon may treat them like product page views, e.g. in your browsing history.
- Preferences (countries, toggles) are stored with `chrome.storage.sync` (synced by Chrome if you use Chrome
  sync). The filter mode, the keywords of the search it applies to, and the lookup cache are stored locally
  (`chrome.storage.local`); the cache can be cleared from the popup.

## Files

| File | Purpose |
| --- | --- |
| `content.js` | Finds results, looks up origins, hides/dims and badges results |
| `countries.js` | Name ↔ ISO code matching (shared with the popup) |
| `background.js` | Global request spacing and throttling backoff |
| `popup.html/js` | Settings |
| `content.css` | Hide/dim/badge styles |
| `icons/` | Extension icons |
| `store/listing.md` | Chrome Web Store listing and privacy-tab texts (not packaged) |

## Packaging

```bash
git archive --format=zip -o whence-$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])").zip HEAD
```

Builds the upload ZIP from the last commit; `.gitattributes` keeps `store/` and this README out of it. Bump
`version` in `manifest.json` for every store upload.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free to use, modify and share for any noncommercial purpose;
commercial use is not permitted. Copyright 2026 Thomas Winkler.
