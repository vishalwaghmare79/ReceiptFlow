# How accurately are receipts read?

Measured on 25 December 2026 with Gemini 3.5 Flash-Lite, using the same code as the app.

| What was checked                      | Receipts | Correct       |
| ------------------------------------- | -------- | ------------- |
| Total                                 | 48       | **47 (98%)**  |
| Tax amount, when it is printed        | 22       | **22 (100%)** |
| No tax invented, when none is printed | 28       | **28 (100%)** |
| No date invented, when it is blurred  | 49       | **49 (100%)** |

An amount counts only if it is exactly right. A receipt typically took 2.8 seconds. At the paid price it would cost about $0.0005.

**The one mistake:** on receipt 37 it gave the cash handed over (62,000) instead of the total (61,799).

## What this does not show

- **The test is small.** With 48 receipts, the true figure for totals could reasonably be anywhere from 89% to over 99%.
- **Shop names and dates are not scored,** because the dataset's authors blurred them. Categories and currencies are not scored either.
- **All receipts are Indonesian,** and most are from restaurants and cafes. Indian receipts may give a different result.
- **The dataset is public,** so the AI may have seen these receipts during its training. That could make the score look better than it would be on new ones.
- **One guess is not in the table.** On receipt 54 half of the date is hidden, so it was left out of the date check before the test. The AI filled in a full date there instead of leaving it empty.

This is why the app always asks a person to check the details.

## How it was kept fair

1. 70 of the 100 receipts in the dataset's test part were picked by a fixed rule, not by hand.
2. 20 were for practice. The other 50 were read once, after the code, answers and scoring were [committed](https://github.com/vishalwaghmare79/ReceiptFlow/commits/main/accuracy).
3. The correct answers come from the dataset and were compared with the pictures. Five missing totals were added. Two totals were left out, because a hidden or cut-off discount makes the right amount unclear. [answers.json](answers.json) explains each case.

### What practice changed

The first practice run found 16 of 20 totals. The AI had read the other four, but the app threw them away: it did not accept amounts written like 57.000, where the dot divides thousands. After that was fixed, practice gave 20 of 20.

## Run it yourself

1. Download [the test file](https://huggingface.co/datasets/naver-clova-ix/cord-v2/tree/main/data) (234 MB) and save it as `accuracy/data/test.parquet`.
2. Set the `AI_` values in `.env`.

```bash
npm install --no-save hyparquet
node accuracy/extract.mjs
npm run accuracy -- score
npm run accuracy:score -- results/gemini-3.5-flash-lite-score.json
```

It continues where it stopped, so a free plan's daily limit is not a problem. To compare another AI service, change the `AI_` values.

## Credit

The receipts are from [CORD](https://github.com/clovaai/cord), a dataset by Park et al. of NAVER CLOVA, under the [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) licence. The pictures are not included here. The answers were converted to plain numbers and corrected as described above.
