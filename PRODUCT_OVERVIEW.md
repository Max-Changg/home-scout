# Home Scout | Product overview

A buyer can ask ChatGPT for “a quiet neighborhood where I can walk to groceries” before they know which streets or prices to consider. Home Scout helps them translate that goal into a search, compare past sales and build a shortlist.

## A two-minute walkthrough

1. Ask “Show me Palo Alto homes sold for up to $2 million with 3+ bedrooms within half a mile of a public school.” The snapshot has **43 matches**. Select a numbered pin and ask “How does this home compare with similar sales nearby?”
2. Save a home. Start a new chat in [demo mode](README.md#optional-cross-chat-memory) and say “I’m looking for houses in Palo Alto.” Try **Edit filters** to remove just the school requirement, or **Restore filters** to return to the 43 sales. Check **Saved** for the same home.
3. Ask for a quiet, walkable neighborhood. Preview highway distance and nearby groceries or parks. The buyer decides which measures to use.

## Product decisions

- **Ask one question at a time.** Broad city searches can start with up to two optional questions. Buyers can choose, type, skip or show homes now. [Detailed searches](README.md#open-the-dashboard-in-chatgpt) and direct map requests open the dashboard immediately.
- **Keep one map.** Chat handles questions and changes. The dashboard shows editable filters, previews and comparisons. Numbers link pins to results. Opening a home leaves the shortlist alone.
- **Keep requirements firm.** Below five confirmed matches, show how many sales a specific change adds. **Make flexible** applies that change. “Go back” restores the prior search and keeps saves.
- **Use YAML for two jobs.** [Lifestyle phrases](search/lifestyle.yaml) trigger questions. [Analytics definitions](analytics/homes.yaml) guide ChatGPT’s calculation plan. The server validates it and generates constrained SQL. Only one of [120 paired predictions](eval/README.md) changed with YAML, too little to claim a general accuracy gain.

## What carries over to a new chat

One shortlist spans cities. Home Scout remembers successful filters by city. It offers only missing criteria that still yield matches, even when borrowing from another city. New instructions take priority. Starting fresh skips the suggestion and keeps saves.

In three chats, the [ChatGPT subject](https://developers.openai.com/plugins/reference) stayed the same even after we reopened the web app and reconnected the plugin. Each chat had a different session ID. A separate live test restored all 43 Palo Alto matches and the saved home.

Demo subjects are unverified and can change. A new or missing subject starts fresh. Use sample data because callers can supply the identifier. Restarting the Home Scout server clears demo memory.

## What the data supports

The brief allows off-market homes, so buyers can compare recorded prices without a paid listing feed. The original 45 RealEstateDataset.com ZIP files held 427,677 rows. [Filtering](ingestion/README.md#scope) left **11,838 sales** across six South Bay cities from January 1, 2025 through June 3, 2026. Multiple records can share an address. Current availability and value are unknown.

| Buyer question | Evidence and limits |
| --- | --- |
| What did it look like? | [9,598 MLSListings cover links and two archived galleries](ingestion/README.md#listing-photos) provide images for 9,600 sales. Photos may predate the sale, show shared areas or stop loading. |
| What were the dues? | [Optional local details](ingestion/README.md#local-property-details) include garages and historical HOA fees. Monthly comparisons require a known billing period. Missing dues stay unknown. |
| Is it near a school or highway? | [347 public school records](ingestion/README.md#public-schools) and [Census road segments](ingestion/README.md#sources-and-reuse) support straight-line distances. Assignment, walking routes and noise remain unverified. |
| Can I walk to groceries or play tennis? | [OpenStreetMap](ingestion/README.md#rebuild-the-optional-map-layer) covers sampled supermarkets, parks and courts. [City evidence](ingestion/README.md#palo-alto-tennis-evidence) adds detail for selected tennis parks. Check entrances, access and reservations. |
| Why do pool results cluster? | [Six Palo Alto park pages](ingestion/parks.json) supply one pool at Rinconada Park, five parks with trails and six with playgrounds. Distances use park markers. A missing facility can change the apparent geography of a search. |

**Zero confirmed matches** means we couldn’t verify a sale that met every requirement. **Unsupported** means a check is unavailable. A request for a basketball court and a lower budget leaves the whole search unchanged. Chat can offer the budget change separately. Compare amenity counts cautiously because coverage varies by city.

## What to test next

Watch whether a first-time buyer can explain a match and change one filter without help. Check sparse amenity coverage against municipal inventories. Then test whether buyers want alternatives such as a lower price in a nearby city. Show a real example and ask before changing the search.
