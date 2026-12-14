# Chrome Web Store listing (draft)

Paste these into the Developer Dashboard. Not part of the extension package.

## Store listing tab

**Name** (from manifest): Whence: Country of Origin Filter for Amazon

**Summary** (from manifest description, max 132 characters):
Filter Amazon search results and category pages by country of origin. Not affiliated with Amazon.

**Category:** Shopping

**Language:** English

**Detailed description** (plain text):

Whence shows where Amazon products are made and lets you filter by it.

Pick countries and choose:
• Only show products from those countries, or
• Hide products from those countries.
A separate switch decides whether products whose origin isn't listed are shown or hidden.

Works on search results, category pages and Best Sellers lists on Amazon marketplaces worldwide (amazon.com, .co.uk, .de, .fr, .it, .es, .nl, .se, .pl, .co.jp, .ca, .com.au and more), in their local languages. Each product gets a small flag badge with its country of origin.

How it works
Amazon lists the country of origin on product pages, not in search results. When a filter is on, Whence reads that line from each product page on the Amazon site you're browsing, slowly and politely: requests are spaced out with random delays, it backs off automatically if Amazon asks it to slow down, and results are remembered so pages you've seen load instantly next time. With the filter off it does nothing at all. A new search starts with the filter off; other pages of the same search keep it.

Privacy
No data is sent anywhere except to the Amazon site you are browsing. No accounts, no analytics, no third-party servers. Settings and the lookup cache stay in your browser.

Whence is an independent project and is not affiliated with, endorsed by or sponsored by Amazon. Amazon is a trademark of Amazon.com, Inc. or its affiliates.

Source code: https://github.com/tew42/amazon-country-extension

**Graphics:**
- Icon: icons/icon128.png (already in the package)
- Screenshot (required, at least 1): 1280x800 or 640x400, e.g. a search page with badges and the popup open
- Small promo tile (optional, 440x280): listings without one are shown after those with one

## Privacy tab

**Single purpose:**
Filter Amazon search and category results by the products' country of origin.

**Permission justifications:**
- storage: Saves the user's filter settings and a local cache of looked-up countries of origin, so products aren't looked up repeatedly.
- Host access (content script on Amazon sites): Reads the product listings on Amazon search/category pages and fetches each listed product's page on the same Amazon site to read its "Country of origin" field.

**Remote code:** No, I am not using remote code.

**Data usage:** No user data is collected or transmitted to the developer or any third party; the extension only makes requests to the Amazon site the user is browsing and stores settings and a cache locally. (Check the User Data FAQ to confirm whether anything should be ticked.)
Certify the three statements (no selling, no unrelated use, no creditworthiness use).

**Privacy policy URL:** https://github.com/tew42/amazon-country-extension#privacy

## Distribution tab

Free. Visibility: Public, or Unlisted to start with a link-only release.

## Test instructions tab

No login needed. Open https://www.amazon.com/s?k=water+bottle, click the Whence icon, select China under Countries and choose "Hide". Products show flag badges as their origin is looked up (about one per second); products made in China disappear. A new search starts with the filter off.
