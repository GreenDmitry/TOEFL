---
version: 2
---
# Review: Build a Sentence
- blind: give best_order (tile ids) for speaker B's reply, the ids of any tiles that do not belong, and EVERY other ordering of the same tiles that is fully grammatical and natural as a reply ([] if none).
- The reply must be one natural sentence that fits speaker A's line, testing a clear grammar point at the target level.
- The reply must use ALL tiles except at most ONE distractor. A sentence that leaves out other tiles is NOT a valid alternative.
- Report as an issue if the "unused" tile could also be used correctly in a full arrangement, or if several orders of all the needed tiles are equally natural.
