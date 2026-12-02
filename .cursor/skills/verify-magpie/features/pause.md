# Pause

Pause holds a live run. Flaps do nothing while the pause menu is up. CONTINUE counts down from 3 and the run goes live without an extra flap. QUIT returns to the menu.

## Sub-features

- `pause-open` opens the pause menu from P and from the PAUSE button.
- `pause-flap` ignores a flap while the menu is up.
- `pause-countdown` counts down after CONTINUE and ignores flaps during the count.
- `pause-cancel` returns to the pause menu when P is pressed during the countdown.
- `pause-quit` leaves the run for the menu.

## How to get to it (user POV)

- Start NEW GAME, flap to leave JUMP TO BEGIN, then press P or Escape, or choose PAUSE at the top left.
- Choose CONTINUE, or press P or Escape again, for the 3-2-1 count.
- Choose QUIT to return to the menu.

## Driving it with magpie-verify

Preconditions:

- `doctor` is healthy and `expect menu` passes.
- The run is a NEW GAME. Tutorial's Esc leaves the tutorial instead of pausing; that path is in `tutorial.md`.
- PAUSE is hidden during JUMP TO BEGIN. The run has to be live first.

- **Start.** Choose NEW GAME. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#menu button[data-item="new"]'` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect jump-to-begin --mode run`.
- **Go live and pause.** The NEW GAME row still has focus, so Space would not flap. Blur, then flap. P has to go out on that same command, the moment the PAUSE button is showing. A later `press` can miss, and the card is REBOOT. Do not screenshot on this press. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs blur` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs press --key Space --wait-field pauseBtnHidden --wait-equals false --timeout 5000 --then-key p`, then `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`.
- **Pause proof.** The run is held, so this shot cannot crash it. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs screenshot --path pause/01-menu.png` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs snapshot --path pause/01-menu.txt`. The card reads PAUSED, with CONTINUE and QUIT.
- **Flap ignored.** Blur, then press W. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs blur` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs press --key w`, then `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`.
- **CONTINUE.** Choose CONTINUE and catch the digit in that same command. The digit 3 lasts about a second. Do not pass `--screenshot` here: the frame is read after the digit matches and before the command returns, and that uses up the count. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#btnContinue' --wait-field pausedTitle --wait-equals 3 --timeout 2000 --snapshot pause/02-countdown.txt`. The snapshot has `pausedTitle: 3` and `pausedSub: RESUMING`.
- **Cancel the count.** Press P before the count runs out. This has to be the next command. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs press --key p` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`.
- **Count out and pause again.** Choose CONTINUE. The wait that sees the card disappear also presses P, on that same connection, before it returns. A later `press` starts after the drone has hit the floor. Do not pass `--screenshot` on this wait. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#btnContinue'` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs wait --field pausedHidden --equals true --timeout 5000 --then-key p`, then `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`.
- **QUIT.** Choose QUIT. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#btnQuit'` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect menu`.
- **Menu proof.** Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs screenshot --path pause/04-quit.png` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs snapshot --path pause/04-quit.txt`.
- **PAUSE button.** Start another NEW GAME. Flap and choose PAUSE on that same command, the moment the button is showing. Do not screenshot before the click: the frame read spends the fall and the button is gone. Then quit. Do not count this hold out. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#menu button[data-item="new"]'`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect jump-to-begin --mode run`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs blur`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs press --key Space --wait-field pauseBtnHidden --wait-equals false --timeout 5000 --then-click '#pause'`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#btnQuit'`, and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect menu`.
- **Live frame.** Start another NEW GAME. Flap and take the frame on that same command when PAUSE is showing. The capture spends the fall, so this run hits the floor. Do not click PAUSE after the shot. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#menu button[data-item="new"]'`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect jump-to-begin --mode run`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs blur`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs press --key Space --wait-field pauseBtnHidden --wait-equals false --timeout 5000 --screenshot pause/03-live.png`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs wait --field prompt --equals 'RUN 0' --timeout 15000`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect dead`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs wait --ms 800`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs blur`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs press --key Space`, and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect menu`. The shot shows PAUSE and no centre card.

## Gotchas

- CONTINUE is focused when the pause menu opens. Space activates CONTINUE instead of proving a flap. Blur, then press W.
- The countdown is about 3 seconds of wall clock. Digit 3 is gone by the time a following command connects. Trust `pausedTitle` in the snapshot taken when the field matches. Do not treat the digit 3 as the run being live. A `--screenshot` on that click reads the frame before the command returns and can use up the count, so the following P misses it.
- A screenshot before the PAUSE click spends the fall, and the button is hidden by the time the pointer arrives. Click PAUSE with `--then-click` on the flap command, the moment the button is showing, and QUIT. Take the live frame on its own flap command and let that run hit the floor. Open the hold you resume with `--then-key p` on the flap command.
- After the countdown the drone falls from where it was held. P has to go out on the `wait` that sees `pausedHidden` become true (`--then-key p`). A following command, a PAUSE click, or a frame capture lets it hit the floor, and PAUSE is hidden on the reboot card.
- P during the countdown returns to the pause menu. A second flap does not skip the count.
- Escape on a NEW GAME run pauses. Escape in the tutorial leaves to the menu. Do not reuse this recipe there.
- QUIT is the only return to the menu from the pause card. Cleanup is not a substitute for proving QUIT if the recipe is in progress; if you abort, run cleanup only after you have saved the screenshots.
