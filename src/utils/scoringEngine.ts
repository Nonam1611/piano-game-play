import {
  EvaluationReport,
  GradeThresholds,
  NoteEvent,
  PlayedNote,
  SegmentErrorStat,
  TimingTolerances,
} from '../types/piano';

export function evaluatePerformance(
  referenceNotes: NoteEvent[],
  playedNotes: PlayedNote[],
  songDuration: number,
  maxCombo: number,
  tolerances: TimingTolerances,
  thresholds: GradeThresholds
): EvaluationReport {
  const totalNotes = referenceNotes.length;
  const maxWindowSec = Math.max(0.15, tolerances.okMs / 1000);

  // Match played notes against reference notes (greedy closest-in-time matching per pitch)
  const usedRefIds = new Set<string>();
  const matchedTimingErrorsMs: number[] = [];
  const matchedDurationScores: number[] = [];
  const wrongPlayedNotes: PlayedNote[] = [];

  for (const played of playedNotes) {
    let bestRef: NoteEvent | null = null;
    let bestAbsDt = Infinity;

    for (const ref of referenceNotes) {
      if (usedRefIds.has(ref.id) || ref.pitch !== played.pitch) continue;
      const absDt = Math.abs(played.startTime - ref.startTime);
      if (absDt <= maxWindowSec && absDt < bestAbsDt) {
        bestAbsDt = absDt;
        bestRef = ref;
      }
    }

    if (bestRef) {
      usedRefIds.add(bestRef.id);
      const signedErrMs = (played.startTime - bestRef.startTime) * 1000;
      matchedTimingErrorsMs.push(signedErrMs);

      const durDenom = Math.max(0.25, bestRef.duration);
      const durDiff = Math.abs(played.duration - bestRef.duration);
      const durScore = Math.max(0, 1 - durDiff / (durDenom * 1.35));
      matchedDurationScores.push(durScore * 100);
    } else {
      wrongPlayedNotes.push(played);
    }
  }

  const correctNotes = usedRefIds.size;
  const missedNotes = Math.max(0, totalNotes - correctNotes);
  const wrongNotes = wrongPlayedNotes.length;

  // A. Pitch Accuracy
  const pitchDenom = Math.max(1, correctNotes + wrongNotes);
  const pitchAccuracy =
    playedNotes.length === 0 ? 0 : Math.round((correctNotes / pitchDenom) * 100);

  // B. Timing Accuracy
  let timingAccuracy = 0;
  let avgTimingOffsetMs = 0;
  if (matchedTimingErrorsMs.length > 0) {
    const sumSigned = matchedTimingErrorsMs.reduce((a, b) => a + b, 0);
    avgTimingOffsetMs = Math.round(sumSigned / matchedTimingErrorsMs.length);
    const sumScore = matchedTimingErrorsMs.reduce((acc, err) => {
      const absMs = Math.abs(err);
      const score = Math.max(0, 100 * (1 - absMs / (tolerances.okMs * 1.15)));
      return acc + score;
    }, 0);
    timingAccuracy = Math.round(sumScore / matchedTimingErrorsMs.length);
  }

  // C. Rhythm Accuracy (duration & release accuracy)
  const rhythmAccuracy =
    matchedDurationScores.length > 0
      ? Math.round(
          matchedDurationScores.reduce((a, b) => a + b, 0) / matchedDurationScores.length
        )
      : 0;

  // D. Note Completion
  const noteCompletion =
    totalNotes > 0 ? Math.round((correctNotes / totalNotes) * 100) : 0;

  // E. Consistency (inverse of timing standard deviation)
  let consistency = 0;
  if (matchedTimingErrorsMs.length >= 2) {
    const mean =
      matchedTimingErrorsMs.reduce((a, b) => a + b, 0) / matchedTimingErrorsMs.length;
    const variance =
      matchedTimingErrorsMs.reduce((a, b) => a + (b - mean) ** 2, 0) /
      matchedTimingErrorsMs.length;
    const stdDev = Math.sqrt(variance);
    consistency = Math.round(Math.max(0, Math.min(100, 100 - Math.max(0, stdDev - 12) * 0.75)));
  } else if (matchedTimingErrorsMs.length === 1) {
    consistency = timingAccuracy;
  }

  // Weighted Overall Score (/100)
  const rawOverall =
    pitchAccuracy * 0.3 +
    timingAccuracy * 0.25 +
    rhythmAccuracy * 0.15 +
    noteCompletion * 0.2 +
    consistency * 0.1;
  const overallScore = Math.max(0, Math.min(100, Math.round(rawOverall)));

  let grade: 'S' | 'A' | 'B' | 'C' | 'D' = 'D';
  if (overallScore >= thresholds.S) grade = 'S';
  else if (overallScore >= thresholds.A) grade = 'A';
  else if (overallScore >= thresholds.B) grade = 'B';
  else if (overallScore >= thresholds.C) grade = 'C';

  // Segment Error Breakdown (8 segments across song duration)
  const segCount = Math.min(10, Math.max(4, Math.ceil(songDuration / 6)));
  const minTime = referenceNotes.length > 0 ? referenceNotes[0].startTime : 0;
  const maxTime = Math.max(minTime + 2, songDuration);
  const segSpan = (maxTime - minTime) / segCount;

  const segments: SegmentErrorStat[] = [];
  for (let i = 0; i < segCount; i++) {
    const sStart = minTime + i * segSpan;
    const sEnd = minTime + (i + 1) * segSpan;
    const refsInSeg = referenceNotes.filter(
      (n) => n.startTime >= sStart && (i === segCount - 1 ? n.startTime <= sEnd : n.startTime < sEnd)
    );
    const correctInSeg = refsInSeg.filter((n) => usedRefIds.has(n.id)).length;
    const missedInSeg = refsInSeg.length - correctInSeg;
    const wrongInSeg = wrongPlayedNotes.filter(
      (p) => p.startTime >= sStart && (i === segCount - 1 ? p.startTime <= sEnd : p.startTime < sEnd)
    ).length;

    const errorCount = missedInSeg + wrongInSeg;
    const denom = Math.max(1, refsInSeg.length + wrongInSeg);
    const accuracy =
      refsInSeg.length === 0 && wrongInSeg === 0
        ? 100
        : Math.round((correctInSeg / denom) * 100);

    segments.push({
      segmentIndex: i,
      startTime: Number(sStart.toFixed(1)),
      endTime: Number(sEnd.toFixed(1)),
      totalNotes: refsInSeg.length,
      correctNotes: correctInSeg,
      errorCount,
      accuracy,
    });
  }

  const nonEmptySegments = segments.filter((s) => s.totalNotes > 0);
  let weakestSegment: SegmentErrorStat | undefined;
  if (nonEmptySegments.length > 0) {
    weakestSegment = [...nonEmptySegments].sort(
      (a, b) => a.accuracy - b.accuracy || b.errorCount - a.errorCount
    )[0];
    if (weakestSegment.accuracy === 100 && weakestSegment.errorCount === 0) {
      weakestSegment = undefined;
    }
  }

  return {
    totalNotes,
    correctNotes,
    wrongNotes,
    missedNotes,
    pitchAccuracy,
    timingAccuracy,
    rhythmAccuracy,
    noteCompletion,
    consistency,
    overallScore,
    grade,
    avgTimingOffsetMs,
    maxCombo,
    segments,
    weakestSegment,
  };
}
