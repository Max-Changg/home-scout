# Demo data

This personal, noncommercial demo uses 56 historical home sales in six California cities. The bundled sample was retrieved on December 15, 2026. Sale dates run from May 1 through June 3, 2026. A sale is a past transaction. It says nothing about current availability or current market value.

## Refresh

The checked-in snapshot works offline. From the project root, run `npm run refresh` to download seven ZIP files and six municipal park pages. No account or API key is required. Use `npx vitest run tests/data.test.ts` to test the importer offline. Restart the app after changing the snapshot.

The importer validates each source before replacing files. A fetch failure leaves the prior snapshot intact. It reports additions, changes and removals by provider ID. An address leaving this limited sample does not imply a listing was taken down.

## Sources and reuse

- **Sales** in `homes.json` are a filtered, geographically enriched extract of [RealEstateDataset.com](https://realestatedataset.com/california/santa-clara-county), release 2026-12, under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Retain attribution. Use a separately licensed source for commercial use. Each record includes its ZIP source and stable ID. Source sales lag by 180 days per the [provider FAQ](https://realestatedataset.com/faq).
- **Municipal facilities** in `parks.json` come from six [City of Palo Alto park pages](https://www.paloalto.gov/Departments/Community-Services/Parks-Open-Space-Golf-Division/Neighborhood-Parks). The scraper reads the marker, name and listed amenities. Each feature links to its source. A park marker represents a park, not a precise court entrance.
- **Map features** in `places.json` and linked OpenStreetMap features within `homes.json` are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The separate layer is distributed here along with the transformation. Ways and relations use bounding-box centers. Court access is unverified. No crossing, access, routing or walking-time claims are made.
- **Freeways** in `freeways.json` are extracted from the [U.S. Census Bureau TIGER/Line 2025 primary roads file](https://www2.census.gov/geo/tiger/TIGER2025/PRIMARYROADS/tl_2025_us_primaryroads.zip). Retain consecutive runs of at least two points for state, US and interstate routes (RTTYP S, U, I) within 37.14–37.57° N and 122.30–121.65° W. Coordinates are [longitude, latitude] rounded to five decimal places. Distances approximate the shortest straight line to those road segments, not traffic or noise levels.

## Scope

The sample favors recent records and reserves up to four of eight slots per ZIP for sales at or below $2 million. It covers single-family homes, townhouses and condos with basic attributes and distinct pin coordinates. It is unsuitable for estimating population-level prices or market trends. No owner information, listing descriptions or photos are included.

Each home carries its nearest sampled amenity of each type within roughly three miles, plus the nearest city-confirmed tennis park in range. Absence means unknown. Trails, pools and playgrounds are limited to the six municipal pages. Named destinations may be resolved separately.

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
