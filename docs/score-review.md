# Score review: Mia & Sebastian's Theme

Second, independent pass over the chart (parsed MusicXML + `corrections.json`) against the
printed score (arr. Joachim Valente), measure by measure at high zoom, for v1.0.0.

Measure numbers are the printed ones. The unmetered cadenza is one printed bar split across
systems, so the chart numbers its segments: 36·1 to 36·6, 37·1 to 37·3, 38·1 and 38·2.

## Result

| Area | Measures | Result |
| --- | --- | --- |
| Main theme | 1 to 35 | Matches the print, apart from the fixes already in `corrections.json`: ♩ = 80, m. 33 F♮ in the bass, m. 34 A♯, m. 35 G𝄪. |
| Cadenza | 36·1 to 38·2 | Matches the hand transcription, apart from the two flags below. |
| Automatic checks | all | No open findings. See below. |

Two readings stay doubtful. Neither can be settled from the print alone, so both are in the
**Review queue** in Score Check with a playable alternative. The app works fully before
they are decided; the Learning Path shows a small "Chart not yet approved" badge until then.

Expected differences that aren't errors:

- **mm. 22, 33, 34, 35**: one lower-voice note is shortened so the left hand can strike the
  same key again. The parser reports this as "Shortened 4 held note(s)".
- **m. 18**: an F♯4 shared by two voices is played once ("Merged 2 unison note(s)").

## Flag A: m. 36·1, first note under the 8va bracket

![m. 36·1, the arpeggio's last two groups and the 8va bracket](score-review/m36-1-8va-group.png)

- **Chart plays**: E♮. The written group under the bracket is E5 E♯5 B5 C♯6, sounding
  E6 F6 B6 C♯7.
- **Why it's doubtful**: an E♯5 is printed earlier in the same bar, and by the strict rule an
  accidental lasts until the barline. On that rule the first E5 under the bracket is E♯
  (sounding F6, so F6 is struck twice).
- **For the chart's reading**: the group repeats the shape of the one below it (E E♯ B C♯),
  and the very next E5 carries its own printed ♯. That sharp would be redundant if the
  earlier one had carried.
- **Alternative** (`cadenza-8va-e`): E♯, the strict carry. Changes one note: beat 10.5 of
  internal measure 36, E6 (MIDI 88) becomes F6 (MIDI 89).

## Flag B: m. 38·2, final chord

![m. 38·2, the final chord](score-review/m38-2-final-chord.png)

- **Chart plays**: D6 F6 A6 D7 over D2 D3, a D minor chord. The cadenza has no key
  signature, and no sharp is printed on the F.
- **Why it's doubtful**: the piece is in A major, and the bars just before it spell an A major
  arpeggio (A C♯ E♯ A). A D major ending (F♯) would fit the harmony just as well, and a
  missing accidental in an arrangement is a common slip.
- **Alternative** (`final-chord-f`): F♯6, a D major chord. Changes one note: F6 (MIDI 89)
  becomes F♯6 (MIDI 90).

## Checked and confirmed

![m. 36·2, start of the descending run](score-review/m36-2-run-start.png)

- **m. 36·2**: the first note of the second group, after the ♮, sits on the third ledger line
  above the staff. That makes it **E6**, not C6: the C♯6 at the start sits on the second
  ledger line. The ♭ is on B5 (the chart's A♯5) and carries through the run. The chart is
  right.
- **mm. 36·3 to 36·6**: the E♭ carries through each segment (chart D♯). The left-hand
  chords are B1 B2, A3 D♭4 E4 G4, B2 E♯3 F♯3 and E2 E3, as charted.
- **m. 37·1**: the 7-tuplet bass (F4 D4 E4 C4 D4 E4 C4) is right. The 8va over the last
  group puts it at G6 C6 D6 E6 F6 G6 A♭6 B♭6. A♭ and B♭ carry inside each group.
- **m. 37·2**: octave dyads C, B♭, A♭, G, F, E, D, C, B♭ under 8va. The last dyad is outside
  the bracket (B♭4 B♭5), as charted.
- **mm. 37·3 to 38·1**: A C♯ E♯ A chords and arpeggios crossing the hands, as charted.

## Automatic checks

Run `node scripts/score-check.ts`. The code is in `src/songs/score-checks.ts`; the tests are in
`tests/score-checks.test.ts`.

| Check | What it looks for | Result |
| --- | --- | --- |
| Durations | Each voice in each metered bar adds up to the time signature. The cadenza is skipped: its segments are given a length in `corrections.json`. | 0 findings |
| Ties | A tie joins two notes of the same pitch on the same staff, and every tie lands. | 0 findings |
| Hand spans | A chord struck by one hand spans no more than a tenth (16 semitones). | 0 findings |
| Accidentals | Each note's pitch agrees with the key signature and any accidental earlier in the bar. Tied notes are exempt. | 0 findings |
| Ottava | Every 8va or 8vb bracket starts and stops. | 2 brackets ignored on purpose (m. 1: the tempo mark was read as 8va; m. 33: no 8vb in the score) |

The accidental check reads the MusicXML. The hand-transcribed cadenza is written in
`corrections.json` as sounding pitches, so the check can't see a written-pitch question like
Flag A. That one came from the visual pass.
