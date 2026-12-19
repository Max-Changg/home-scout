# Demo data

This personal, noncommercial demo uses 11,838 historical sale records from 45 ZIP codes in six California cities. The bundled sample was retrieved on December 15, 2026. Sale dates run from January 1, 2025 through June 3, 2026. A sale is a past transaction. It says nothing about current availability or current market value.

## Refresh

The checked-in snapshot works offline. From the project root, run `npm run refresh` to download 45 ZIP-specific CSV files and six municipal park pages. No account or API key is required. Use `npx vitest run tests/data.test.ts` to test the importer offline. Restart the app after changing the snapshot.

The importer validates each source before replacing files. A fetch failure leaves the prior snapshot intact. It reports additions, changes and removals by provider ID. An address leaving this limited sample does not imply a listing was taken down.

## Listing photos

Run `npm run refresh:photos -- 94303 94306` for specific ZIP codes or `npm run refresh:photos` for all covered ZIPs. Restart the local server to load the result. The collector reads public [MLSListings](https://www.mlslistings.com/) sold results for the last two years. It keeps the listing and cover URLs in the checked-in `ingestion/listing-photos.json`. It matches a unique address including unit, city, ZIP, sale price and date. Each page is saved atomically. If interrupted, start again with the unfinished ZIPs. A repeat pass retains prior matches and checks their transaction details at startup.

A separate optional `ingestion/archived-galleries.json` contains manually checked galleries. Each array item uses the same fields as `record_home_photos` without `searchId`, with a confirmed listing year. Put the exterior first when available. The widget uses it as the cover only when the matching sale has none. A custom `SCOUT_SNAPSHOT` disables both supplements.

These files contain links, not image files. Listing hosts can change or remove images. The source listing may show shared areas or a model unit. Keep source attribution visible and review provider permissions before distributing photos.

## Sources and reuse

- **Sales** in `homes.json` are a filtered, geographically enriched extract of [RealEstateDataset.com](https://realestatedataset.com/california/santa-clara-county), release 2026-12, under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Retain attribution. Use a separately licensed source for commercial use. Each record includes its ZIP source and stable ID. Source sales lag by 180 days per the [provider FAQ](https://realestatedataset.com/faq).
- **Municipal facilities** in `parks.json` come from six [City of Palo Alto park pages](https://www.paloalto.gov/Departments/Community-Services/Parks-Open-Space-Golf-Division/Neighborhood-Parks). The scraper reads the marker, name and listed amenities. Each feature links to its source. A park marker represents a park, not a precise court entrance.
- **Map features** in `places.json` and linked OpenStreetMap features within `homes.json` are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The separate layer is distributed here along with the transformation. Ways and relations use bounding-box centers. Court access is unverified. No crossing, access, routing or walking-time claims are made.
- **Freeways** in `freeways.json` are extracted from the [U.S. Census Bureau TIGER/Line 2025 primary roads file](https://www2.census.gov/geo/tiger/TIGER2025/PRIMARYROADS/tl_2025_us_primaryroads.zip). Retain consecutive runs of at least two points for state, US and interstate routes (RTTYP S, U, I) within 37.14–37.57° N and 122.30–121.65° W. Coordinates are [longitude, latitude] rounded to five decimal places. Distances approximate the shortest straight line to those road segments, not traffic or noise levels.

## Scope

The importer retains every qualifying provider ID in the covered ZIPs. Multiple units at one coordinate stay separate. Different source IDs can share an address, so totals describe records. No owner information, listing descriptions or photos are included.

| City | Sale records |
|---|---:|
| San Jose | 7,529 |
| Sunnyvale | 1,326 |
| Santa Clara | 1,036 |
| Mountain View | 769 |
| Palo Alto | 717 |
| Cupertino | 461 |

The snapshot covers sales in 2025–26 between $350,000 and $6 million for single-family homes, townhouses and condos with 1–8 bedrooms, 1–8 baths and 400–8,000 square feet. The importer requires an address beginning with a street number and a location inside the map bounds below. These criteria exclude some homes, especially near city boundaries. Do not interpret the results as complete housing stock or representative market trends.

The snapshot stores each shared place once. Each home's `places` array contains indices into that snapshot's own place list. Use `decodeSnapshot` from [snapshot.ts](snapshot.ts) to reconstruct home records. Self-contained fixtures in the original array format remain supported.

Each home carries its nearest sampled amenity of each type within roughly three miles, plus the nearest city-confirmed tennis park in range. Absence means unknown. Trails, pools and playgrounds are limited to the six municipal pages. Named destinations may be resolved separately.

## Repeat the benchmark

Run `npx vitest run tests/data.test.ts` against the included release. The original seven ZIPs are 94301, 94306, 94040, 94086, 95050, 95014 and 95125. The check compares straight-line miles to mapped tennis features. A newer release with later sale dates requires new expected counts.

| Filter | Original seven ZIPs | All 45 ZIPs |
|---|---:|---:|
| Qualifying sale records | 2,710 | 11,838 |
| At least three bedrooms and sold for up to $2M | 688 | 5,704 |
| Also within half a mile of a mapped tennis court | 473 | 3,121 |

## Rebuild the optional map layer

The December 15, 2026 OpenStreetMap extract and Census geometry are pinned for reproducible enrichment. The ordinary refresh does not query Overpass. To replace the map layer, save a JSON response from [Overpass](https://overpass-turbo.eu/) using the query below, then run `node ingestion/places.mjs path/to/export.json` followed by `npm run refresh`. Use the raw JSON response, not a GeoJSON conversion.

```overpass
[out:json][timeout:35];
(
  nwr["sport"~"^(tennis|pickleball)$"]["access"!~"private|customers|members"](37.23,-122.2,37.47,-121.75);
  nwr["leisure"="park"]["name"](37.23,-122.2,37.47,-121.75);
  nwr["shop"="supermarket"]["name"](37.23,-122.2,37.47,-121.75);
);
out center;
```

## Public schools

The December 17, 2026 extract of the [California Department of Education public schools directory](https://www.cde.ca.gov/ds/si/ds/pubschls.asp) contains 347 active, nonvirtual public elementary, middle and high school locations in the sample region. Rebuild with `node ingestion/schools.mjs path/to/downloaded-file.txt` using the tab-delimited Public Schools and Districts file. Only name, level, coordinates and directory link are retained. The app matches the nearest campus per level within three miles, or an explicitly named campus. Nearby schools may be in other districts. Proximity does not establish eligibility, a school assignment, or a walking route.

## Palo Alto tennis evidence

Run `npx tsx ingestion/evidence.ts` to rebuild `tennis.json` after updating the park list. It fetches each city park page that lists tennis and the shared [municipal reservation policy](https://www.paloalto.gov/Departments/Community-Services/Facility-Rentals/Field-and-Tennis-Court-Reservations). A missing court label, unexpected policy wording or network failure leaves the previous file in place. Restart the app to load the updated snapshot.

Ordinary searches read these dated facts locally. A court must match the city page URL, park name and tennis designation. A city park label such as wheelchair access describes the park as a whole. Court-specific access, closures and current availability remain unknown. Other mapped courts retain their existing uncertainty.

An explicit lookup refreshes missing or older-than-30-day evidence from fixed city URLs only. Concurrent requests share each fetch, with a four-second deadline and a one-minute pause after failure. The server reuses successful updates in memory until expiry or restart. A failed check returns dated, stale evidence when available or an unknown result.

## Local property details

To enrich the bundled demo without replacing the shared snapshot, run `npm run details -- /path/to/zip-csv-folder "/path/to/fees.csv"` before starting the server. The first folder contains the original 45 sales files named by ZIP. The optional second argument is the [historical HOA export](hoa.md). The command validates the sales against the snapshot and writes an ignored local supplement. Restart the server after regenerating it. A custom `SCOUT_SNAPSHOT` skips the supplement.

Sales files provide parcel size, heating, cooling, pool, garage, fireplace, basement and waterfront information. Garage shows capacity and configuration when available, otherwise Yes or No for explicit flags. Blank flags stay unknown and are omitted. Other parking details such as covered spaces appear separately. Monthly fees require a confirmed period and a matching transaction. Manually reviewed facts use the linked MLS listing or dated Redfin record. Photos load from the external source when displayed. A gallery can predate the sale. These historical claims do not establish current condition or step-free access. Keep the supplement local and check source rights before distribution.


The Monthly HOA filter (`maxMonthlyHoa` in chat tools) is an inclusive cap in USD. It compares confirmed monthly dues and one third of a quarterly quote. Listings show the original amount and billing period. Unknown fees or periods remain unconfirmed under a cap. A missing fee never establishes that a property has no HOA. The sale price filter is independent of dues. Reported coverage is partial and historical.
