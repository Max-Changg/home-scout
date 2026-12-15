# Home Scout

Explore historical South Bay home sales in a conversation. Choose a price pin, ask about nearby courts, save a shortlist and temporarily change the budget or distance from a freeway.

The demo includes 56 recorded transactions across Palo Alto, Mountain View, Sunnyvale, Cupertino, Santa Clara and San Jose. It cannot establish current availability, value or public access to a court. Inventory is a deliberately small sample. See [data sources, licenses and refresh](ingestion/README.md).

## Run locally

Use Node.js 22.13+ or 24. Run these commands from this directory.

```sh
npm ci
npm run build
npm start
```

[Open the widget](http://127.0.0.1:8787) to interact with the real data without a host. The browser preview has no chatbot. Map tiles require network access. No OpenAI API key, paid feed or database is needed.

The Streamable HTTP MCP endpoint is at `http://127.0.0.1:8787/mcp`. To try it in ChatGPT, the running service needs an approved HTTPS deployment or a tunnel to this port. Connect the HTTPS URL ending in `/mcp` using [OpenAI's custom MCP setup](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt). Access depends on the account and workspace. Test the connection, tile loading, selection context and fullscreen in the real host before relying on it for a live demo.

## Walkthrough

1. Ask “Which South Bay homes sold for up to $2M with at least three bedrooms and a tennis court within half a mile?” Expect eight matches in the included snapshot. These distances use map geometry, not walking routes.
2. Select a pin. Ask “Why this one?” Check the address, price, distance and source. Open a second home and save both.
3. Ask “What if I want at least one mile from freeways?” The result set shrinks. Open Compare to see both saved homes against the trial filter.
4. Ask “Go back.” Both saves survive. Ask “Does either have a downstairs bedroom?” The sample has no verified floor plans. Treat this as unknown.
5. Ask for the same three-bedroom search with an unrealistic price cap. Try a single relaxation and check that the resulting count matches the suggestion.

## Technical walkthrough

- **Conversation.** [server.ts](server.ts) exposes one MCP tool, `home_search`, and a bundled MCP Apps resource. ChatGPT translates requests into explicit actions. The tool sends the model a compact ranked list of every match, confirmed and unverified counts, selected home, saved homes and comparison. Coordinates stay in the widget metadata. The tool asks ChatGPT to explain a tradeoff and leave mapping to the widget.
- **Memory.** [session.ts](session.ts) validates input, issues opaque search IDs and checks revisions. [search/index.ts](search/index.ts) separates hard constraints, preferences, unconfirmed observations and temporary changes. Only explicit requirements can exclude homes. Saved IDs outlive reranking. Inferences are recorded only when provided and never silently become requirements.
- **Data.** [ingestion/refresh.ts](ingestion/refresh.ts) parses sales and municipal pages, joins location evidence and calculates distances to road segments. A refresh reports changed IDs. A source failure preserves the previous sample. Named places are checked against the larger local catalog even when another amenity is closer.
- **Interaction.** [widget/main.tsx](widget/main.tsx) connects the React widget through the MCP Apps bridge. Pin and card actions update the model context, including selected ID. [HomeMap](widget/HomeMap.tsx) renders MapLibre with OpenFreeMap tiles. Buttons and tokens use @openai/apps-sdk-ui.
- **Scope.** Each search is private to whoever has its random ID. The demo holds up to 500 searches in a single Node process, expires inactive searches after two hours and clears them on restart. No account persistence or cross-device sync. Use one running server for the demo. A distributed deployment requires shared session storage or sticky routing. Avoid sensitive data in this unauthenticated test service.

## Verification

```sh
npm test
npm run build
# With npm start running in another terminal
npm run test:ui
```

Set BRAVE to your Brave executable on other platforms. URL overrides the local base URL. The browser suite exercises the bundled widget and an MCP Apps test host in headless Brave. It sends scripted tool requests, so it does not evaluate natural-language tool choice or live ChatGPT permissions.

## Attribution

Historical sales © [RealEstateDataset.com](https://realestatedataset.com), filtered and enriched for this noncommercial demonstration under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Map features © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. Tiles provided by [OpenFreeMap](https://openfreemap.org/). See the [provenance notes](ingestion/README.md) for the independent layers, Census roads and municipal sources.
