

# Next: Learning Path (break the song into parts, then build it back up)

Thanks for 2e103c8. Quick answers before the new work:

- **IAC replay script:** yes, add a MIDI package. Use a maintained one with prebuilt Apple Silicon binaries (for example `@julusian/midi`). Keep it in dev dependencies and use it only for tests and the replay script.
- **Cadenza readings (m. 36 E/E♯ group, final chord D F A D):** keep your readings for now and mark both as flagged in Score Check. I'll confirm them when I review.
- **GX49 testing:** I'll run your test list and report back separately. Don't block on it.

The full song is too hard to learn in one go. Build a **Learning Path** that splits it into short parts, teaches each hand alone, then hands together, then links the parts back into the whole piece. This replaces "pick a mode and a measure range" as the default way into a song. The existing modes stay available under a Free Practice option.

**Order of work:** do Milestone 7's octave zones first, because parts must be chosen to fit the GX49's range. Then build this. Reuse the existing game screen, modes, attempt recording, and Closeness grading. Don't build a second game screen.

---

## 1. Teaching principles to build in

These come from research on how skilled pianists practice, notably Duke, Simmons & Cash (2009) and the motor-learning work on part-whole practice, contextual interference, and spacing. Apply them through app behavior, not by showing them to me as text.

1. **Small chunks first.** Learn a short passage until it's solid before adding more.
2. **Hands separately, then together.** Each hand alone in Wait mode, then each hand in time, then both hands.
3. **Accuracy before speed.** Start slow and raise tempo only after clean runs. Never let me practice a passage I keep getting wrong at a speed where I'll keep getting it wrong.
4. **Fix errors at the spot, immediately.** When the same place keeps failing, isolate it, slow it, loop it, then put it back in context.
5. **Overlap when linking.** Join parts by including the end of the previous part, so the transitions get practiced, not just the parts.
6. **Spaced review and mixing.** Bring back earlier parts on later days, and mix review with new material instead of repeating one part all session.
7. **Test from memory.** Finish each part by playing it with the tiles hidden.

---

## 2. Splitting the song into parts

- Propose parts automatically from the score: phrase boundaries (rests, long notes, cadences, repeated material), aiming for 2 to 8 measures each. The cadenza (mm. 36–38) is its own part and may be split further into runs.
- **Each part must fit the GX49 for each hand at one octave setting.** If a hand's notes in a part exceed 49 keys, split the part at a sensible point. Store the required octave setting per part and per hand.
- Name parts plainly: "Part 1 · mm. 1–4," "Part 9 · Cadenza run 1."
- Show the proposal on a Parts Editor screen (score image with part boundaries drawn) where I can drag boundaries, merge, or split, then save. Save as `assets/songs/mia-sebastian/parts.json`.
- Mark repeated material (parts that are identical or nearly identical to an earlier one) so the plan can treat the repeat as review instead of new learning.

---

## 3. Stages for each part

Each part moves through a ladder. Recommended order is enforced by the "Continue" button only. **Nothing is locked:** I can jump to any part and any stage at any time.

| Stage | Mode | Hand | Tempo | Passes when |
|---|---|---|---|---|
| 1. Listen | Listen | Both, then each hand | 100% | Played once through |
| 2. RH notes | Wait | Right | n/a | 2 runs in a row with no wrong notes |
| 3. RH in time | Flow | Right | Tempo ladder | Closeness ≥ 90 at 80% tempo |
| 4. LH notes | Wait | Left | n/a | 2 runs in a row with no wrong notes |
| 5. LH in time | Flow | Left | Tempo ladder | Closeness ≥ 90 at 80% tempo |
| 6. Together notes | Wait | Both | n/a | 2 runs in a row with no wrong notes |
| 7. Together in time | Flow | Both | Tempo ladder | Closeness ≥ 90 at 100% tempo |
| 8. Memory | Blind | Both | 80%, then 100% | Closeness ≥ 85 at 100% tempo |

**Tempo ladder:** start at 50%. After a run with Closeness ≥ 90 and Notes ≥ 95, go up 10%. After two runs in a row below 75, go down 10% (never below 40%). Show the ladder as a row of steps with my current step highlighted.

**One-hand practice display:** only the active hand's tiles are solid. The other hand's tiles appear as faint outlines (option: hide). Option to let the app play the other hand softly in a different timbre as accompaniment. This is the one exception to "tiles never make sound," it is off by default, it's allowed only in one-hand stages, and it's never graded.

Put every threshold in one `learning.config.ts`.

---

## 4. Trouble-spot drill (automatic error fixing)

- During any Flow run, track errors per beat position. If the same spot (within one measure) produces an error in 3 of the last 4 runs, offer a **Spot Drill** in a non-blocking banner after the run.
- Spot Drill: loop only the problem measure (or the 2–4 notes around the error) at 20% below the current ladder tempo, starting in Wait mode for one clean pass, then in Flow.
- After 3 clean loops, **reinsert with overlap:** play one measure before through one measure after, then return to the full part.
- Log drills in the part's history so the report can show which spots needed work.

---

## 5. Linking parts into the whole song

After a part reaches Stage 7, add **Link** steps:

- **Pair link:** last 2 measures of the previous part + the whole new part, both hands, Flow, tempo ladder to 100%.
- **Cumulative run:** Part 1 through the new part. Required to pass at 90% tempo before the plan moves to the next new part; 100% is the goal, not a gate.
- **Order option:** forward chaining (Part 1 first) is the default. Offer backward chaining (last part first, each new part added in front) as a per-song option, and suggest it for the cadenza.
- Show on the Learning Path how much of the song is "connected" (the longest run from measure 1 that passes cumulatively).

**Final goal:** when every part has reached Stage 7 and the full cumulative run passes at 100%, unlock the **Full Performance** stage: the whole song in Flow at 100%, then Blind at 100%. Mastered = Closeness ≥ 90 in Blind at 100%, twice on different days.

---

## 6. Daily sessions and spaced review

- **Session builder:** I pick a session length (15, 30, or 45 minutes). The app builds a plan in this order: warm-up review of 1 to 2 earlier parts that are due, then new work on the current part, then a cumulative run, then one quick Blind check on something already learned.
- **Review schedule:** each part completed at Stage 7 gets review dates at 1, 3, 7, 14, and 30 days. A review scoring ≥ 90 moves it to the next interval; below 75 resets it to 1 day and drops it back to Stage 7 at 80% tempo.
- Mix review across parts instead of stacking all repetitions of one part together.
- Session timer in the top bar, and a short end-of-session summary: what moved up a stage, tempo gains, spots drilled, what's due tomorrow.
- I can always ignore the session and use Free Practice.

---

## 7. Screens

- **Learning Path (new home for a song):** the song as a horizontal timeline of parts, sized by length. Each part shows a column of stage dots (Listen, RH, LH, Together, Memory) colored by status, its octave setting, and its review status. A large **Continue** button runs the recommended next step. Clicking any part opens its detail.
- **Part detail:** the part's score image, stage list with best Closeness per stage, the tempo ladder, trouble spots with "Drill" buttons, and a short coaching card.
- **Coaching card:** written from the score data only: measures, which hand does what, range and octave setting, largest leaps, densest beat, repeated patterns, fingerings if printed. Don't invent fingerings or interpretation that isn't in the score.
- **Pre-run card:** before each step, one line telling me what to do and what passes ("Right hand only, Wait mode. Play every note correctly twice in a row."), plus the octave setting to check on the GX49.
- **After-run:** the existing Closeness report, with a stage result banner on top ("Passed: moving to 60%" or "Try again at 50%"), then a button for the next step.
- Visual style matches the existing app. Calm, no confetti. A small, brief accent when a stage passes is enough.

---

## 8. Data

```ts
type LearningPlan = {
  songId: string;
  chaining: "forward" | "backward";
  parts: { id: string; name: string; startMeasure: number; endMeasure: number;
           octaveSetting: { L: number; R: number }; repeatOf?: string }[];
};
type PartProgress = {
  partId: string;
  stage: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  ladderTempoPct: { R: number; L: number; both: number };
  bestCloseness: Record<string, number>;   // keyed by stage
  troubleSpots: { measure: number; beat: number; errorRuns: number }[];
  review: { intervalDays: number; dueAt?: string };
  attemptIds: string[];                    // links to existing Attempt records
};
```

Persist alongside existing attempts. Attempts made in the Learning Path also count in the existing progress chart.

---

## 9. Acceptance checks

1. The auto-proposed parts cover every measure exactly once, and each part fits 49 keys per hand at its stored octave setting (unit test).
2. Tempo ladder rules move up, down, and floor correctly (unit tests with fake attempts).
3. A spot failing 3 of 4 runs triggers a Spot Drill offer; a clean drill ends with the overlap reinsertion step.
4. Pair link and cumulative run steps appear only after Stage 7, and Full Performance unlocks only when all parts pass.
5. Review scheduling moves intervals forward and resets correctly (unit tests with a fake clock).
6. Any part and stage can be opened directly, regardless of recommended order.
7. Accompaniment for the other hand works only in one-hand stages and is excluded from grading.

When done, stop and tell me how to walk through Part 1 on the GX49 from Listen to Together in time.
