# Home Scout | Product overview

Home Scout helps a buyer explore historical South Bay home sales through conversation. The buyer describes a tradeoff in chat, checks locations and prices on the map, then saves homes to compare. The [demo dataset](ingestion/README.md#scope) contains 11,838 sales across six California cities from January 2025 through June 3, 2026. It cannot tell a buyer which homes are available today.

## A two-minute walkthrough

1. Ask for Palo Alto sales up to $2 million with at least three bedrooms within half a mile of a public school. Zoom in to see school names alongside home numbers and sale prices.
2. Select a home and hover over or focus a school icon. The distance is measured directly between coordinates. School assignment and a safe walking route require separate checks.
3. Open **Filters → Nearby places** to see all eight categories. Choose groceries and parks together to look for both. Specify a distance in chat when a hard cutoff matters. The picker preserves existing distances and ranks newly selected places by proximity without adding a cutoff.
4. Start a fresh search for Palo Alto sales within half a mile of a swimming pool. Inspect the place names. Why do the results cluster around one park?

## Why the pool results cluster

The December 2026 snapshot lists a pool at **Rinconada Park**. That is the only pool in this dataset. The search therefore answers “Which sales are near Rinconada Park’s mapped location?” A buyer asking about all pools in Palo Alto could miss homes near facilities outside the sample.

The eight choices share a search interface, but their sources cover different areas.

| Amenity | Evidence in this snapshot | What a buyer still needs to verify |
| --- | --- | --- |
| Public schools | 347 school records in the [California public school extract](ingestion/README.md#public-schools) | Attendance boundaries, eligibility and the route to campus |
| Groceries and parks | Named supermarkets and parks in [OpenStreetMap](ingestion/README.md#rebuild-the-optional-map-layer), plus six Palo Alto park pages | Smaller shops, missing features and the nearest entrance |
| Tennis and pickleball | Mapped courts and municipal park listings | Public access, reservations and closures. [Additional tennis evidence](ingestion/README.md#palo-alto-tennis-evidence) covers selected Palo Alto parks. |
| Pools, trails and playgrounds | Only [six City of Palo Alto park pages](ingestion/parks.json). One lists a pool, five list trails and six list playgrounds. | Facilities beyond those parks, exact entrances and whether the amenity is open |

## How to interpret a missing match

A missing record means **unknown**. A mapped facility outside the requested radius can also leave a home out of the results even if a closer facility is missing from the dataset. Comparing match counts across cities would conflate differences in coverage with differences in neighborhood amenities.

Home Scout stores the nearest sampled place of each kind within roughly three miles for most searches. That keeps the local search small, but the map cannot serve as a directory of every nearby facility. A named destination can be resolved separately. The [ingestion notes](ingestion/README.md) describe the sources, refresh process and licensing.

## What to improve next

Measure coverage by city and category against municipal inventories. Start with pools, where one missing facility can change the apparent geography of the whole search. Show the source and coverage limit alongside sparse results so buyers can judge when to check another source.
