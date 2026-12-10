undefined
## Offline cutover rehearsal

The [webhook CI run](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48358111909) and [activation-gates CI run](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48358111430) passed on `21ccb3e0`. The local cutover fixture used the repository receiver, synthetic signing keys and the actual archive migration in memory. It verified that only the active key is accepted, duplicates remain suppressed across the cutover, archive failure returns 503, and restoring the previous key does not rewind archive rows. This rehearses receiver behavior and does not establish Guesty's replacement timing, key availability, or delivery and replay behavior.
