# Home Scout

Home Scout is a ChatGPT app for exploring past home sales in the South Bay. I wanted to keep most of the search in chat, but when I tried looking for homes in ChatGPT, I had a hard time getting a feel for the area. So I built a map that stays in sync with the conversation.

**[Watch the demo on Loom](https://www.loom.com/share/9bc3f59e7d1142d4849ffd607016726c)** · [Run locally](#run-locally) · [How it works](GUIDE.md#technical-walkthrough)

## From a question to a map

> Show me homes in Cupertino up to $2 million with at least two bedrooms, within half a mile of both a school and a grocery store.

That search turns up **56 sales**. The map shows the schools and supermarkets alongside the homes. Before I change a filter, I can see what I’d gain. Dropping the school requirement would add **25 more sales**.

[![Home Scout showing 56 Cupertino sales, nearby schools and supermarkets, and the effect of changing each filter](https://raw.githubusercontent.com/Max-Changg/home-scout/3c0311abecf2b850e8064c2e562c6cffb3976aff/restore-after.png)](https://www.loom.com/share/9bc3f59e7d1142d4849ffd607016726c)

Select a home and ask “What did similar homes nearby sell for?” ChatGPT knows which home you mean. You can also save a few and compare them side by side in chat. Street View looks for an outdoor camera within 50 meters, then tries up to 150 meters away. The viewer shows the distance because the house itself may be out of sight.

## How I handle search

I built Home Scout in TypeScript. ChatGPT calls a [Model Context Protocol (MCP) server](server.ts) to update the search. The [React dashboard](widget/Dashboard.tsx) uses the same search ID, so you can switch between typing in chat and clicking on the map without starting over.

**Turning a preference into a question.** If you ask for a quiet neighborhood, I don’t have noise measurements. I do know how far each home is from a highway. A [YAML file](search/lifestyle.yaml) maps “quiet” to a question about highway distance. You can pick a distance, type your own answer or skip it. The filter only applies if you choose it.

**Answering questions about the results.** You can ask “Which two homes had the lowest price per square foot in each city?” ChatGPT uses [metric definitions](analytics/homes.yaml) to propose a calculation. The server [validates the plan](analytics/tool.ts) and generates SQL over all confirmed matches, including homes outside the current page. In [120 paired examples](eval/README.md), adding the YAML guide changed just one answer. It helped on that example, but I’d need more evidence to claim a general improvement.

**Remembering a search.** I kept budgets and filters separate by city because what I’d spend in Cupertino might differ from what I’d spend in Palo Alto. Saved homes share one shortlist. In demo mode, both carry over to new chats until the server restarts.

## Data

I chose past sales because I could build the search and comparison experience without paying for a live feed. I filtered 45 ZIP codes from [RealEstateDataset.com](https://realestatedataset.com/california/santa-clara-county) down to **11,838 sales** across six South Bay cities from January 1, 2025 through June 3, 2026. The results don’t tell you what’s for sale today.

I found photo links for **9,600 sales** through MLSListings and two Redfin galleries. I also kept lot size, parking, heating and cooling details in an [optional local supplement](ingestion/README.md#local-property-details), along with historical HOA dues from MLSListings. I converted quarterly dues to monthly amounts so you can compare them. If you set a cap, only sales with verified dues and a known billing period count as confirmed matches.

## Run locally

Use Node.js 22.13+ or 24. The standalone map works without API keys.

```sh
npm ci
npm run build
npm start
```

Open [the dashboard](http://127.0.0.1:8787/?dashboard) to explore the data. The local preview has no chatbot. See the [product overview](PRODUCT_OVERVIEW.md) for a two-minute tour or the [setup guide](GUIDE.md) for ChatGPT, Street View, memory and tests.

## What I’d improve

- **Live listings.** I’d put homes you can buy alongside comparable past sales so you can judge an asking price in context.
- **Monthly costs.** I’d estimate taxes, insurance, maintenance and HOA dues alongside the mortgage. I’d also put “What do these dues cover?” next to the HOA amount.
- **Walking routes.** Today you can filter by straight-line distance to eight types of places. I’d add cafés, transit stops and actual walking times while keeping the map focused on the places you ask about.
- **More analytical questions.** I’d expand the YAML definitions and test how accurately the app translates questions into SQL. That would let buyers combine measures without a custom filter for every combination.
- **Reliable memory.** ChatGPT’s pseudonymous identifier stayed consistent in my tests, but I wouldn’t rely on it for long-term storage. For a hosted version, I’d enable the existing [OAuth and persistent storage setup](GUIDE.md#optional-linked-accounts).

## Sources

Historical sales © RealEstateDataset.com, filtered and enriched under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. Tiles by [OpenFreeMap](https://openfreemap.org/). See [data sources and reuse](ingestion/README.md#sources-and-reuse) for attribution and coverage limits.
