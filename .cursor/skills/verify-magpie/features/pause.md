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

- **Start.** Choose NEW GAME. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#menu button[data-item="new"]'`, `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect jump-to-begin --mode run`, and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs blur`.
- **Flap and pause.** Flap, and choose PAUSE before that command returns. A second process starts after the drone has hit the floor. The command waits until PAUSE is showing, writes a screencast frame, then presses. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs press --key Space --wait-field pauseBtnHidden --wait-equals false --timeout 5000 --screenshot pause/03-live.png --then-click '#pause'` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`. The shot shows the conduit and the PAUSE button, with no centre card.
- **Pause proof.** The run is held, so this shot cannot crash it. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs screenshot --path pause/01-menu.png` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs snapshot --path pause/01-menu.txt`. The card reads PAUSED, with CONTINUE and QUIT.
- **Flap ignored.** Blur, then press W. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs blur` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs press --key w`, then `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`.
- **CONTINUE.** Choose CONTINUE, catch the digit, and press P before that command returns. The digit 3 lasts about a second, and the count is wall-clock, so a following process starts after the drone is already falling. Do not pass `--screenshot`. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#btnContinue' --wait-field pausedTitle --wait-equals 3 --timeout 2000 --snapshot pause/02-countdown.txt --then-key p` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`. The snapshot has `pausedTitle: 3` and `pausedSub: RESUMING`. The pause menu is back.
- **Count out.** Choose CONTINUE again. The same command waits until the card is gone and presses P on that connection, before the drone can fall out of the conduit. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#btnContinue' --wait-field pausedHidden --wait-equals true --timeout 5000 --then-key p` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect pause-menu`.
- **QUIT.** Choose QUIT. Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs click --selector '#btnQuit'` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs expect menu`.
- **Menu proof.** Run `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs screenshot --path pause/04-quit.png` and `node .cursor/skills/verify-magpie/scripts/magpie-verify.mjs snapshot --path pause/04-quit.txt`.

## Gotchas

- CONTINUE is focused when the pause menu opens. Space activates CONTINUE instead of proving a flap. Blur, then press W.
- The countdown is about 3 seconds of wall clock. Digit 3 is gone by the time a following command connects. `--then-key p` is sent on the click that saw the digit, before the snapshot is written and before the socket closes. Trust `pausedTitle` in that snapshot. Do not treat the digit 3 as the run being live. A `--screenshot` on that click reads the frame before the command returns and can use up the count.
- After the countdown the drone falls from where it was held. `--then-key p` on the same click that waits for `pausedHidden` pauses before this command returns. A later `press --key p`, or a screenshot first, lets the drone hit the floor, and PAUSE is hidden on the reboot card. Take the live PAUSE shot on the flap command, while the drone is still high. That shot is a screencast frame, then the PAUSE press, on the same connection.
- P during the countdown returns to the pause menu. A second flap does not skip the count.
- Escape on a NEW GAME run pauses. Escape in the tutorial leaves to the menu. Do not reuse this recipe there.
- QUIT is the only return to the menu from the pause card. Cleanup is not a substitute for proving QUIT if the recipe is in progress; if you abort, run cleanup only after you have saved the screenshots.
