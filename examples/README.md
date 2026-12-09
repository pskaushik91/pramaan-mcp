# Examples

Try Pramaan in a minute. The same eight orders are here as a **Reference** (the trusted ledger) and as a **Comparison**
(the file being checked), in three formats each:

| Format | Reference | Comparison |
|---|---|---|
| CSV | `orders-reference.csv` | `orders-comparison.csv` |
| Excel (sheet `Orders`) | `orders-reference.xlsx` | `orders-comparison.xlsx` |
| JSON | `orders-reference.json` | `orders-comparison.json` |

The key is `order_id`. The Comparison differs from the Reference in four known ways:

| Order | Difference |
|---|---|
| 1002 | `amount` is 845 in the Reference and 854 in the Comparison (two digits swapped) |
| 1005 | `status` is `cancelled` in the Reference and `canceled` in the Comparison |
| 1006 | only in the Reference (missing from the Comparison) |
| 1009 | only in the Comparison (new) |

So Pramaan finds 7 keys on both sides, 1 key Only in the Comparison, 1 key Only in the Reference and 2 FALSE results
(one in `amount`, one in `status`), and the verdict is `different`. The same result comes from any pair of formats: try
the Excel Reference with the JSON Comparison.

## Try it with an agent

Allow this folder (or the folder of the repository you cloned) and ask:

- "Compare `orders-comparison.csv` with `orders-reference.csv` and tell me which orders don't match."
- "Which orders are missing from the Comparison, and which are new?"
- "Compare `orders-comparison.xlsx` with `orders-reference.json` and export the results to Excel."
- "Save this setup so CI can run it."

## Try it without an agent

`orders.pramaan-mcp.json` is a saved setup for the JSON pair. From this folder:

```bash
npx pramaan-mcp@1 compare --setup orders.pramaan-mcp.json
```

It prints the verdict and the differences, and its exit code is 1 because the files differ (0 would mean the same).
