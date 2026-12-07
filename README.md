# Workout Generator: JS edition

The code in this repo deploys a serverless React website into AWS S3.

## Potential features

Deferred ideas and design notes live in [potential features](potential_features/README.md).
Start there when revisiting a proposal or recording a new idea.

## Plan calendar estimates

Today shows the calendar **Week of MM/DD/YY** beside the cycle and week number,
plus the estimated end date and weeks remaining. Upcoming workouts, workout
details, and active workouts use the same dates. In **Plans**, each plan shows
its start and end dates; expand **Week-by-week dates** to see later cycles.

Estimates assume one plan week per Monday–Sunday calendar week, without assigning
workouts to specific days. An unstarted plan begins in the current week. Dates
shift with progress: an unfinished week moves forward when you fall behind;
finishing a week puts the next one on the following Monday unless you have
already started it. Recorded start and finish dates come from workout history.
Dates are calculated locally from existing records and need no backup migration.

## Shortening an existing cycle

Open **Plans → Update plan → Cycle length** to change a 5-week cycle to
3 weeks, including a partly completed final cycle. Review the affected workout
counts and the remaining week-by-week workout list, then choose **Save update**.
The review shows the estimated end before and after the change. Saving updates
the estimate on both Plans and Today immediately. If no remaining weeks can be
combined, the review explains why the estimated end stays the same.
Only untouched weeks after your latest recorded or started workout are combined
in pairs. Earlier weeks keep their original schedule. This preserves the five
lifting stages, so a cycle shortened midway can span more than three calendar
weeks.

With dedicated Strongman days enabled, each combined pair becomes **Squat,
Press, Deadlift, Squat, Press, Strongman**: it keeps the first week's Deadlift
and the second week's Strongman day. After three completed weeks, weeks 4 and 5
become one six-day Week 4. After two completed weeks, the remaining weeks have
six and four days. A final unpaired week keeps Squat, Press, Deadlift, and
Strongman. Without dedicated Strongman days, a combined week keeps all six
lifting days.

Completed and skipped workouts, started sessions, and workouts with Strongman
logs retain their history and original week labels. Remaining workouts retain
their IDs, queue order, and exercise edits. The review explicitly warns if a
removed future workout contains exercise customizations. Manually deleted
workouts stay deleted during later plan edits. Later max updates use the correct lifting
stage. A 3-week cycle cannot be expanded back to 5 weeks with this editor.

The update also repairs recognizable plans affected by the earlier shortening
bug once, when the app upgrades its saved database to version 22. Reloading the
app or editing plans does not repeat this repair. Importing a backup from before
version 22 applies the same compatibility migration to that file; backups
exported after this update skip it, preserving later manual deletions. The repair
restores missing generated future days and corrects future week grouping while
preserving recorded workouts, surviving exercise edits, and unknown records.
Exercise customizations on days already deleted by the old version cannot be
recovered.

## Progression by lift

When building a mesocycle, **Max progression** sets the shared strategy for all
lifts. Each lift can keep that shared setting or use its own fixed increase,
adaptive progression from completed sets, or unchanged max.

For adaptive Squat and Press with a fixed Deadlift target, choose **Adapt from
completed sets**, then set **Deadlift progression** to **Fixed increase** and
enter **25**. Fixed amounts increase the training max once per microcycle, not
once per week: cycle 2 adds 25 lb to the cycle 1 baseline, cycle 3 adds 50 lb.
Adaptive maxes stay the same when estimates are lower or missing, and retain
maxes already used in started workouts when changing strategies midway through.

For an existing plan, open **Plans → Update plan → Weights and progression**.
Review and save the new settings to recalculate unstarted workouts. Completed
workouts, started or paused sessions, and individual exercise edits are kept.
Existing plans retain their shared strategy; per-lift choices are included in
templates, copies, and backups.

## Optional workout set timer

During a workout, **Start set timer** opens an optional repeating countdown.
Choose a preset of 1, 1.5, 2, or 3 minutes, or enter a custom interval. Your
profile remembers the last choice. A 10-second preparation countdown precedes
the start cue, then a cue sounds at each interval; the large display always
shows the time remaining in the current interval.

Weight and reps remain editable, including the existing plus/minus controls.
**Complete set**, **Skip this set**, and **Undo latest action** record changes
manually without changing the timer's cadence while the exercise continues.
Weight and rep edits continue to apply to later unfinished sets of the same
exercise. A timer cue never records a set.

**Pause timer** freezes the interval countdown; **Resume timer** continues from
the remaining time. The workout clock keeps measuring total workout time,
including these pauses. Completing or skipping the last remaining set stops the
timer immediately and opens the normal next-exercise screen. Skipping the
exercise or using the exercise arrows also stops its timer. Undo restores sets
without restarting a timer that has ended. Start another timer when you want
one: choose the interval again, prefilled with your last choice, and get a fresh
10-second preparation countdown. Tabata keeps its own separate timer.
**Stop timer** returns to the workout with edits and progress intact; starting again uses a fresh
preparation countdown. Change the interval while paused to restart preparation.
Switching apps and reloading preserve the timer's running clock. On reopening,
**Enable sound** restores future buzzers without restarting the countdown.
Only **Pause timer** freezes the clock. Set your phone's media volume to hear
the cues. Audio repeats on the browser's audio clock, with wall-clock alignment
and output-latency compensation, rather than waiting for each display update.

**Show timer notification** asks for notification permission and displays one
quiet notification with the remaining time at its last update and the next
buzzer's clock time. Pause clears the notification; Resume restores it while
the feature is enabled. **Hide timer notification** turns it off. This choice
is per open timer and does not change profile or backup data.

The installed website cannot guarantee background sound or a live notification
countdown if Android suspends the browser. Its saved clock still catches up
correctly when reopened; notification snapshots include their update time so
a suspended update is not presented as live. A guaranteed OS-updated tray
countdown and background alarm service require a native Android implementation.
See the [web notification options](https://notifications.spec.whatwg.org/) and
[Chrome's background timer limits](https://developer.chrome.com/blog/timer-throttling-in-chrome-88/).

## Tabata sprint finishers

In **Build your routine**, select Squat, Press, or Deadlift days under **Tabata
sprints**. Each selected day includes eight rounds of 20 seconds sprinting and
10 seconds rest. Optional **Biceps curls** follow Strongman work. Tabata always
comes last, after the main lift, back-off sets, accessories, Strongman work, and
biceps curls when both are selected.

The installed tracker treats the whole finisher as one set. **Start timer** runs
a one-minute warm-up, then the sprints and rests automatically, completing the
set after the last sprint. Eight sprints take 4:50 including warm-up; there is no
rest after the final sprint. The timer fills the screen with green for warm-up,
red for sprinting, and blue for rest, with sprint count, elapsed time, and a
countdown. Distinct buzzers announce each transition. Keep the app open and set
your phone's media volume before starting. Pause, resume, and reset are available;
after a reload, tap Resume to re-enable sound and continue the saved timer.
**Complete without timer** records the whole finisher as complete without starting
the clock. In the timer, **Next interval** advances to the next sprint or rest,
or completes the set after the final sprint. A paused timer stays paused when
advancing; a running timer cues the new phase immediately.
Selections and timer progress are included in backups. Existing saved plans keep
their prescriptions and default to Tabata off.

## Backups and device transfers

In the installed app, Settings provides **Export backup** and **Restore backup**
for a complete JSON backup of profiles, routines, workout history, and templates.
Restore previews additions and merges before saving. Older transfer files can
also be opened through Restore backup.

To transfer without files, connect both devices to the same Wi-Fi. Choose
**Send full backup** or **Send one routine** on the source, and **Receive with QR**
on the destination. Scan the source's pairing code(s) inside the receiving app,
then scan the receiver's reply code(s) inside the sending app. Confirm **Send data**
and review the import on the destination. The source keeps its data.
When more than one QR code is needed, the display cycles automatically; hold the
camera steady until the scan completes.

Pairing uses compressed, paged QR codes to exchange complete WebRTC descriptions.
There is no signaling service, STUN server, TURN relay, account, or cloud storage.
The reliable, ordered data channel carries the existing encrypted transfer
envelope in bounded chunks, with flow control and a receipt acknowledgement.
Pairing sessions expire after five minutes; transfers are limited to 32 MiB of
encoded data. QR and camera libraries load only when opening a device transfer
and are included in the offline application shell.

Both apps must stay open. Camera scanning requires HTTPS (or localhost during
development) and camera permission. Guest-network isolation, VPNs, or networks
that block local peer connections can prevent a connection even on the same
Wi-Fi. Use another shared network or a backup file in that case. Internet access
is not required once the app and its offline assets are installed.

Automated PWA smoke tests exercise actual WebRTC connections and QR decoding
between isolated browser contexts using canvas camera frames. Physical camera
focus, scanning across two phones, and Android installation/offline behavior
should also be checked on devices before release.
