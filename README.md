# Home Scout

Explore historical South Bay home sales in a conversation. Ask for homes near a tennis court, narrow the map and compare the tradeoffs between your favorites. Answer one optional question at a time with presets or a custom value. Filters apply by default. For a narrow search, compare specific filter changes and apply one with **Make flexible**.

The demo includes 11,838 recorded transactions from 45 ZIP codes across Palo Alto, Mountain View, Sunnyvale, Cupertino, Santa Clara and San Jose. It cannot establish current availability, value or public access to a court. This sample spans January 1, 2025 through June 3, 2026. Several sales can share a map location. See [data sources, licenses and refresh](ingestion/README.md).

See the [product overview](PRODUCT_OVERVIEW.md) for the buyer walkthrough, product decisions, memory behavior and data limits.

## Run locally

Use Node.js 22.13+ or 24. Run these commands from this directory.

```sh
npm ci
npm run build
npm start
```

[Open the widget](http://127.0.0.1:8787) to interact with the real data without a host. The browser preview has no chatbot. Map tiles require network access. No API key, paid feed or database service is needed. Analytics uses Node’s built-in SQLite in memory. Node 22 may print an experimental warning.

The Streamable HTTP MCP endpoint is at `http://127.0.0.1:8787/mcp`. To try it in ChatGPT, the running service needs an approved HTTPS deployment or a tunnel to this port. Connect the HTTPS URL ending in `/mcp` using [OpenAI's custom MCP setup](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt). Access depends on the account and workspace. Test the connection, tile loading, selection context and fullscreen in the real host before relying on it for a live demo.

## Open the dashboard in ChatGPT

Ask “I’m looking for homes in Palo Alto.” For a broad city search with more than 24 confirmed matches and fewer than two constraints, Home Scout asks up to two questions in chat. Budget choices come from local sale prices. Choose a preset, enter your own answer, skip, or select **Show homes now**. ChatGPT controls tool calls and dashboard placement.

Ask “Show me Palo Alto sales up to $2M with 3+ bedrooms within half a mile of a public school.” A specific search or explicit map request goes straight to the dashboard. Chat and dashboard share the same search.

- **Try a choice.** Of 43 matching sales, 24 are condos. Answer **No** to condos and the dashboard shows 19. Select both single-family homes and townhouses, then apply them together. Dismissing that follow-up leaves condos excluded. Touch devices use a native HTML multi-select. Desktop shows checkboxes. A dismissal lasts until you change cities or the confirmed count changes by at least 25%.
- **Try a lifestyle request.** Add “I want a quiet neighborhood and a walkable lifestyle.” ChatGPT passes short phrases as separate keywords. [The YAML guide](search/lifestyle.yaml) matches whole phrases and offers one question at a time. When both come up, select any combination of highway distance (0–1, 1–2 or 2–5 miles), groceries nearby and parks nearby. A home exactly 1 or 2 miles away falls in the farther range. See the [road data and coverage](ingestion/README.md). Preview the count before applying, explain another meaning in chat, or dismiss the card. Only confirmed choices filter the search. Straight-line distances cannot establish noise levels, sidewalks or walking times.
- **Try a change.** From the original 43, ask “What if I cap the price at $1.5M?” Check the dashboard for the updated limit and 17 matches. Ask chat to go back to the previous search.
- **Edit the search.** Choose **Edit filters** to see active filters, or tap a chip to edit it directly. In **Beds & baths**, choose either minimum or both, then select **Apply**. Use × to remove a chip. Ask for new filters in chat.
- **Explore the map.** Match each home’s number to the same number in the list. Hover over a number or focus it with the keyboard to see the price at any zoom. At zoom level 12 and closer, prices appear automatically where they fit. Prices within 5% of the median for matching sales in that city are orange. Lower prices are green and higher prices are red. Tap a number to open that property, even on another page. Nearby places use letters. Pan or zoom, then choose **Search this area** to change the search. **Map & list** returns to results from a property tab.
- **Inspect a home.** Select a result or map pin, then choose **Ask about this home**. Home Scout sends ChatGPT the address and asks about the sale, how it fits your search, and what to verify. The map and side panel stay open. In the standalone preview, copy the suggested question into chat.
- **Compare.** Go to **Saved → Compare**. Select at least two homes, edit the question, then send it to chat. Tap a home again or remove its address from the draft to deselect it. The dashboard stays on Saved. Chat shows a table with available listing photos.

The `home_dashboard` tool accepts initial criteria or an existing search ID. Opening the [conversation panel](https://developers.openai.com/plugins/build/extensions) with empty arguments starts a new search. To resume, ask ChatGPT to reopen the dashboard for the current search. The visible dashboard checks `dashboard_status` every 2.5 seconds and refreshes only on a newer revision. Sessions expire after two hours of inactivity or a server restart. For local development, open [the standalone dashboard](http://127.0.0.1:8787/?dashboard).

## Optional cross-chat memory

Run `npm run build` and `npm run demo` to try cross-chat memory without signing in to Home Scout. In ChatGPT, save a Palo Alto home under $2M with 2+ bedrooms. In a new chat, ask “Show me homes in Palo Alto.” You can **Restore filters**, **Edit filters** or **Start fresh**. A new city can borrow filters if there are matches. Unsaving a home updates the same shortlist across chats.

This demo sets `SCOUT_DEMO_MEMORY=1`. It groups searches by a keyed hash of `openai/subject` and uses SQLite in RAM. A server restart clears it. Missing subjects stay in the current search. Anyone who knows the subject can supply it, so use sample searches only. The standalone widget has no ChatGPT subject.

### Optional linked accounts

For durable storage, use `npm start` with the settings below. Demo mode refuses a persistent memory path. Without either configuration, searches are independent.

- `SCOUT_MEMORY_PATH` points to a new SQLite file in a private directory outside the repository.
- `SCOUT_RESOURCE` is the canonical HTTPS URL ending in `/mcp`.
- `SCOUT_ISSUER` and `SCOUT_JWKS_URL` identify the trusted OAuth issuer and its HTTPS signing keys. Configure [ChatGPT account linking](https://developers.openai.com/plugins/build/auth) with that provider. Access tokens must use RS256 and include an expiration, subject, the resource audience and the `scout:memory` scope.

Keep the OAuth discovery endpoint at `/.well-known/oauth-protected-resource/mcp` reachable on the same HTTPS host. In ChatGPT, ask to review Home Scout memory to initiate linking. After linking, save a home, then start a new chat with only the city. Check the shortlist and the filter offer.

Only authenticated MCP calls use durable memory. The store keys records by issuer and subject. It retains saved home IDs, city, numeric filters, home types and supported amenity categories. It excludes transcripts, arbitrary keywords, coordinates, named places and inferences. The standalone preview always uses guest sessions.

## Walkthrough

1. Ask “Which South Bay homes sold for up to $2M with at least three bedrooms and a tennis court within half a mile?” Expect 3,121 matches in the included snapshot. These distances use map geometry, not walking routes.
2. Open a home by its number on the map or in the list. Ask “Why this one?” Check the address, price, distance and source. Check comparable sales and city medians. Save two homes.
3. Ask “What if I want at least one mile from freeways?” The result set shrinks. Open **Saved → Compare**, select both homes and send the question to check them against the updated filter.
4. Ask “Go back.” Both saves survive. Ask “Does either have a downstairs bedroom?” The sample has no verified floor plans. Treat this as unknown.
5. Ask for the same three-bedroom search with an unrealistic price cap. Try a single relaxation and check that the resulting count matches the suggestion.

## Try the buyer profile and analysis

1. Ask “Show me Palo Alto sales with at least two bedrooms.” Then say “Being near a school is very important, but I can be flexible.” Expand **What matters to you**. The bedroom filter stays in place and school proximity appears as a preference. Ask chat to undo the change. Unconfirmed suggestions and skipped prompts are separate.
2. Ask “Of those matches, which two sales had the lowest price per square foot for each home type?” ChatGPT can call `analyze_homes` with the current search ID, revision and this plan.

   ```json
   { "operation": "rank", "metric": "pricePerSqft", "direction": "asc", "groupBy": "type", "limit": 2 }
   ```

   The server checks the plan against a fixed schema and calculates over all confirmed matches before pagination. Only known operations generate SQL. Values are bound into a disposable, query-only SQLite connection. Use `scope: "saved"` to limit analysis to saved sales meeting the current requirements. The result reports how many observations were usable. It cannot establish current market value.
3. Ask “Compare the tennis facilities at Rinconada Park and Peers Park. Can individuals use them?” The research tool compares [dated municipal evidence](ingestion/README.md) in parallel. It fetches missing or stale facts only for supported parks. Ordinary searches make no research requests. Run `npm run refresh:tennis` and restart the server to replace the shared snapshot.

[Home Scout’s YAML guide](analytics/homes.yaml) describes the meaning of each field and when to ask a question. The [paired model evaluation](eval/README.md) scored 99/100 with the schema alone and 100/100 with the guide. Both scored 20/20 on a separate challenge. Replay the saved predictions offline with `npx tsx eval/pilot.ts --replay all`. These scores cover calculation plans over prefiltered synthetic sales. Live ChatGPT routing and natural-language filter accuracy require separate checks.

### When the search is narrow

With fewer than five confirmed matches, **Want more matches?** shows concrete changes that add at least one confirmed sale. Choose **Make flexible** to update that filter in the current search. The other filters stay in place. Ask chat to restore the previous search.

For example, two sales in Palo Alto meet a $1.5M cap, four or more bedrooms and a public school within half a mile. Moving to three or more bedrooms adds 15 sales. Keeping four bedrooms and raising the cap to $1.85M adds one.

The price suggestion rounds the next qualifying sale up to a $50,000 step. It says nothing about affordability. When adding a city, Home Scout finds the otherwise qualifying sale nearest the average coordinates of sales in the selected cities and offers to include its city.

## Technical walkthrough

- **Conversation.** [server.ts](server.ts) opens the dashboard via `home_dashboard`. The `home_search` tool updates the search without embedding a map in chat. The `home_question` tool renders a compact card. [Question selection](search/questions.ts) uses all confirmed matches before pagination. ChatGPT translates requests into explicit actions. The search tool sends the model a ranked page of up to 12 matches, confirmed and unverified counts, selected home, saved homes and comparison. Coordinates stay in the widget metadata. The tool asks ChatGPT to explain a tradeoff and leave mapping to the widget.
- **Memory.** [session.ts](session.ts) validates input, issues opaque search IDs and checks revisions. [search/index.ts](search/index.ts) separates hard constraints, preferences, unconfirmed observations and search history. Only explicit requirements can exclude homes. Saved IDs outlive reranking. Inferences are recorded only when provided and never silently become requirements.
- **Data.** [ingestion/refresh.ts](ingestion/refresh.ts) parses sales and municipal pages, joins location evidence and calculates distances to road segments. A refresh reports changed IDs. A source failure preserves the previous sample. Named places are checked against the larger local catalog even when another amenity is closer.
- **Interaction.** [widget/main.tsx](widget/main.tsx) connects the React widget through the MCP Apps bridge. Pin and card actions update the model context, including selected ID. [HomeMap](widget/HomeMap.tsx) renders MapLibre with OpenFreeMap tiles. Buttons and tokens use @openai/apps-sdk-ui.
- **Scope.** Guest sessions rely on a random search ID. Linked searches also require the same verified account. The demo holds up to 500 searches in a single Node process, expires inactive searches after two hours and clears them on restart. An open widget can restart with the original filters, preferences and saved IDs that still exist in the inventory. Use one running server for the demo. A distributed deployment requires shared session storage or sticky routing. Avoid sensitive data in guest searches.

## What to check in ChatGPT

- Start broad. Try a custom budget and dismiss the bedroom question. Look for one map in the dashboard. Ask for tennis and groceries together.
- Pick the second result and ask “How does this one compare with sales nearby?” Verify that the address follows the selection and each comparison links to a recorded sale. Sparse results should explain missing evidence.
- Ask for similar sales, pan the map, search this area, then go back. Verify the original filters and saves.
- Try a search outside coverage and a question about walking time. Neither should produce invented results.

The tool returns a page of 12 detailed rows plus any selected home, with totals and confirmed counts for the whole search. The map shows up to four consecutive pages at once (48 homes). Numbers follow the current search order, continue across pages and can change after filtering or sorting. A saved home outside the search gets an S prefix. Lines connect displaced labels to their recorded coordinates. City medians use confirmed matches only. Comparable sales use the same home type, at most 25% difference in square footage, at most one bedroom and one bathroom difference, within three miles and up to 365 days before the reference sale. These are historical comparisons, not appraisals.

## Find photos in ChatGPT

With the [listing photo index](ingestion/README.md#listing-photos), a matching sale shows its cover directly in the row and when selected from the map. Select the caption to open the listing. The cover can show an interior or shared grounds. Older gallery photos carry their listing year. If the cover is missing or fails, the widget tries the available gallery photos for that home.

Choose **Find photos** on an open home to send its address and unit to ChatGPT for web and image search. Ask for the original gallery, check that photos depict the correct property, and distinguish the gallery year from the sale date. If the host cannot send the request, the widget shows the prompt to copy.

ChatGPT can call `record_home_photos` to keep up to three gallery links per viewed or saved home. Home Scout checks supported listing URL patterns and accepts up to six direct image links per gallery when the filename contains the supplied MLS ID or address. These checks cannot verify the contents or future availability of a third-party page. Home Scout displays accepted images in an inline ChatGPT card and the home’s details. Each thumbnail opens the original photo. If a preview fails, the link stays available. The widget stores links, never downloaded files. They share the search's lifetime, including when opened again from Saved, and expire after two hours of inactivity or a server restart.

The photo journey in `tests/conversation.e2e.mjs` simulates the model’s callback against the real server. Set `SCOUT_CHECK_PHOTO_LINKS=1` to also open and decode the two example photo links in Brave. To check native search in ChatGPT, try 3477 South Ct, Palo Alto and 1945 Mount Vernon Ct #14, Mountain View. Verify the first gallery’s year and reject units 3 and 4 for the second address.

## Optional Street View

Set the two keys in the environment or in a private, Git-ignored `.env.street-view` file at the project root. Both `npm start` and `npm run street-view` load this file when present. Keep `STREET_VIEW_METADATA_KEY` server-side and restrict it to the Street View Static API. Restrict the browser-visible `STREET_VIEW_EMBED_KEY` to the Maps Embed API and the widget’s allowed referrers. Both APIs require a billing-enabled Google project. This feature requests only [metadata](https://developers.google.com/maps/documentation/streetview/metadata) and [interactive embeds](https://developers.google.com/maps/documentation/embed/usage-and-billing). It never requests static images.

Selecting **Street View** sends the home coordinates or a saved panorama ID to Google. The viewer covers the map and aims toward the recorded coordinates from an outdoor camera 1–50 meters away. If no usable camera is found, Home Scout retries within 150 meters and shows the approximate camera distance. Trees, adjacent homes and shared unit coordinates can obscure the actual property. Closing the viewer returns to the same home.

Optional coverage check: run `npm run street-view` with the metadata key to check distinct coordinates in the bundled snapshot. The command writes only home ID to panorama ID pairs to ignored `ingestion/street-view-ids.json` after a complete run. Restart the server to use them. The widget checks metadata again on demand for the current camera position and retries expired IDs by location.

## Verification

```sh
npm test
npm run build
# With npm start running in another terminal
npm run test:ui
```

Set BRAVE to your Brave executable on other platforms. URL overrides the local base URL. The browser suite exercises the bundled widget and an MCP Apps test host in headless Brave. It sends scripted tool requests, so it does not evaluate natural-language tool choice or live ChatGPT permissions.

## Attribution

The sales snapshot has no listing photos or active inventory. An asking-price search needs an active source. Optional photo previews load directly from the listing providers. They are separate from the sales dataset and its license.

Historical sales © [RealEstateDataset.com](https://realestatedataset.com), filtered and enriched for this noncommercial demonstration under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Map features © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. Tiles provided by [OpenFreeMap](https://openfreemap.org/). See the [provenance notes](ingestion/README.md) for the independent layers, Census roads and municipal sources.

### Returning to a search

Ask chat to restore an earlier search. This keeps the current shortlist. The three most recently selected distinct homes are supplied to chat, newest first. A selection or save from an older widget uses its home ID against current filters. When chat updates the search, the dashboard closes any open filter editor. A conflicting edit leaves the newer search in place. Inactive sessions expire after two hours. Restarting from a widget restores filters and available saves. Views and earlier searches expire with the session.

### Flexible searches

“Three bedrooms, up to $2M, or $2.3M for four bedrooms” combines `minBeds: 3` with `budget: {target: 2000000, ceiling: 2300000, minBeds: 4}`. A budget without the bedroom condition favors sales below target, with the ceiling as the limit. Use `excludeTypes` for unwanted property types, `proximity` for all requested places and `anyProximity` for alternatives. Use `relativeTo` with a home ID and a minimum saving or extra floor area. Preference weights run from 1 to 5. Open Edit filters to change conditions.

### Comparing options

Expand City medians to compare qualifying sales and the median of their individual sale prices per square foot. Suggested filter changes show the new confirmed total and net increase. Applying one immediately updates the search. A selected home has a verification checklist for unsupported details. Saving homes with shared characteristics can prompt a preference suggestion. Only accepting the suggestion changes ranking.

### Coverage and priorities

The widget lists the six covered cities, shows sale dates, and flags unsupported locations. Map position is retained when returning from a property. Ask in chat to prioritize lower prices, more space, newer homes or distance from freeways. A custom sort preference uses a property keyword. A keyword with no matching evidence cannot meaningfully change the ranking.

### Scouting near schools

Try “Palo Alto near a school, 2+ bedrooms. What did homes sell for?” Home Scout can show the middle 50% of confirmed historical sale prices for a city with at least eight matching sales. Choose a home type and school level, type a custom answer in Other, or dismiss a question with ×. Exact campus names use the [CDE directory extract](ingestion/README.md#public-schools). Check routes and district boundaries separately.
