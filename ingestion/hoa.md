# Historical HOA collection

This is a local research export for the [Home Scout sales snapshot](README.md). The [property details importer](README.md#local-property-details) joins the export to the local snapshot. The server loads the resulting supplement at startup. It costs no API credits and uses no Redfin requests, logins or API keys. Keep the evidence and results outside the repository. Review [MLSListings terms](https://www.mlslistings.com/more/terms/) and obtain the necessary rights before redistributing data or integrating it into a product.

## Read the results

Open `~/Documents/Home Scout HOA/fees.csv`. Join on `home_scout_id` and verify the transaction date and price again after any snapshot change. A fee describes a historical listing. It may have changed since the sale.

- The optional `garage_detail` column records a capacity only when the structured space count agrees with the Garage/Parking description on the matched listing. Explicit “No Garage” conflicts suppress that description. Attached, detached and tandem labels require corresponding text. The December import reused available archived search results. Older lookup files without these fields still work.
- Use `monthly_hoa_usd` only when populated. A blank amount means unknown. A quoted fee without a confirmed period stays in `listed_hoa_usd` with a blank monthly value.
- `reported_inclusions_partial` contains selected items explicitly described by the source. A missing item says nothing about coverage. No repair bills, reserve balances or special assessment amounts were inferred.
- `home_scout_sale_date` comes from Home Scout. A blank `additional_sale_date_source` means the date was not independently corroborated in the saved record. The direct collector checks the date on the sold results card and links to its listing. A listing's modification date is never used as its sale date.
- `unmatched.csv` lists condo and townhouse IDs without accepted fees, including pending work. It is not a list of properties without HOAs. `conflicts.txt` holds IDs with contradictory evidence removed from the export.
- `run.log` tracks pages, totals and HTTP failures. A completed pass may have gaps. Counts in the CSV are authoritative for the last completed page. The sample is biased toward properties with available archives.

## How the December 18, 2026 collection works

1. Started with 110 previously sourced sales in `~/Documents/Home Scout HOA fees 2026-12-18.csv`. Validated each ID, address, city, price, square footage, date and MLS URL against the local snapshot and the row's listing ID. Kept the original CSV intact.
2. Used web search to find indexed closed listings. The main query was `"<address including unit>" <city> sold HOA fee site:mlslistings.com/property`. Older searches also included the sale price or ZIP. Extracted selected structured fields from individual results, excluding contact information and photos. Saved the query's home ID and candidate URL and fields under `results` in `lookup.jsonl`. Any candidate has to independently match a unique sale, even if it was the top result. These searches are a one-time input. The command below can collect directly without a search API.
3. Searched for missing periods and inclusions with `"<MLS ID>" "$<amount>" HOA fee monthly -site:redfin.com`. Secondary evidence had to mention the MLS ID, address prefix and matching amount. Looked for explicit monthly fee wording and fee-inclusion lists. Retained source links and selected categories in `supplement.jsonl`. These are search-derived leads for review. The script applies them only to the same ID, listing and amount. It does not repeat the secondary searches.
4. The direct collector visits the public Recently Sold form for each ZIP with a condo or townhouse in the snapshot (42 of 45 ZIPs). It selects Last 2 Years, Condominium and Townhouse, follows the Next link and saves matching sold cards in `pages.jsonl`. The two-year window rolls forward. Repeating the search later may miss expired listings.
5. For an exact address, city, ZIP, sale date and price match, fetch the property using the [documented markdown view](https://www.mlslistings.com/llms.txt). The parser requires Closed status, a matching MLS ID in the URL, a positive fee and an exact match on address, city, ZIP, sale price and square footage. It ignores punctuation, case and unit labels while retaining unit numbers and letters. It rejects ambiguous matches. Search-only candidates use the same checks except for the separate sold-card date check.
6. Keep only one row per sale. Preserve an established frequency over an empty one. Quarantine conflicting listing IDs, amounts or nonempty periods. Save results after each page and append property evidence as it arrives. No addresses are assigned fees from neighbors.

## Run or resume

From the repository root with dependencies installed, check for an existing collector before starting a second writer.

```sh
dir="$HOME/Documents/Home Scout HOA"
seed="$HOME/Documents/Home Scout HOA fees 2026-12-18.csv"
pgrep -fl 'node ingestion/hoa.mjs'
tail "$dir/run.log"
```

When idle, rebuild from local evidence without contacting any site.

```sh
node ingestion/hoa.mjs "$dir" "$seed"
```

To continue a collection, run the following once. The process makes sequential requests with a one-second pause before each, skips completed pages and processed property URLs, and stops on HTTP 403 or 429. A failed results page skips the rest of that ZIP for this pass. Property errors are logged. Inspect failures before resuming. Do not retry removed pages in a loop.

```sh
node ingestion/hoa.mjs "$dir" "$seed" --collect >> "$dir/run.log" 2>&1
```

For a new snapshot use a new output directory and a seed CSV with only the original header. Old page numbers and IDs may no longer describe the same sales. Keep the previous files for provenance.

## Checks

Run `npx vitest run tests/hoa.test.mjs tests/data.test.ts` and `npm run build`. For an offline replay, copy the JSONL inputs into a fresh directory and run the offline command twice. The two exports should be identical. Check that every monthly value equals its quoted amount, that each listing URL has the expected ID, and that every condo and townhouse appears exactly once across the matched and unmatched files.
